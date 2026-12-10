// compile/betting-kiyohime.ts — 清姬 (SR 260, Global "Kiyohime") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 260_01..260_03 (+ upgrade lines), buffs 99_1 中毒 (Poison) / 2603_1 焚火 (Burn,
// "回合后造成间接伤害"), tips_2 基础概率 / tips_5 间接伤害; data/kb/en-text.json (Global: Serpent Strike / Venom Tempering /
// Self-Immolating Flame, same meaning); data/kb/ai.json row 260 (cast 3技能 whenever possible; 1技能 targets an enemy
// below 20% HP first). Before this module the compiled IR (skill-patches.gen.ts overrides) dealt the right direct damage
// but ran Burn as an immediate indirect hit, put inert (effect-less) Poison / Burn statuses, and Venom Tempering — a
// passive — did nothing.
//   蛇行击 Serpent Strike (260_01) · 102% (L5) ATK on the target, 100% base chance (effect hit / RES contest) of a Lv.3
//        Poison for 5 bearer turns; then Burn on it for 1 bearer turn: at the end of its turn 33% (L6) of her ATK as
//        indirect damage.
//   淬毒 Venom Tempering (260_02, passive, sealed by passive suppression) · each Poison she lands: −20 DEF on the target
//        until the end of the battle (uncontested, undispellable), at most −300 per target shared by every Kiyohime.
//   焚身之火 Self-Immolating Flame (260_03, 3 onibi) · 3 × 42% (L4) ATK on every enemy, each hit 100% base chance of a
//        Lv.3 Poison (5 bearer turns); then Burn on every enemy for 1 bearer turn: 99% (L5) of her ATK as indirect damage
//        at the end of its turn.
//   中毒 Poison (99_1, Lv.3) · −10% SPD; indirect damage taken counts as −30 DEF per Poison.
//   AI (KB) · Self-Immolating Flame whenever affordable, else Serpent Strike (compiled, kept); Serpent Strike target:
//        below 20% HP first (compiled, kept).
// Readings (unverified — listed in the coverage note):
//   · Poison stacking: each landed Poison is one more stack (max 3 from one Kiyohime, a landing refreshes the 5 turns);
//     the −30 DEF counts per stack, the −10% SPD once. Venom Tempering counts every landed Poison (also at the stack
//     cap), not resisted ones.
//   · Burn has no written chance: contested by effect RES like every enemy debuff (betting resist policy). "回合后" =
//     at the end of the bearer's own turn (not pseudo turns), from her current ATK, also after her death (Shiro Mujou's
//     Life Taker precedent). Serpent Strike's and the ultimate's Burns are separate statuses (both tick); each recast
//     refreshes its own.
//   · Poison / Burn durations count the bearer's turns (+1 when landing in its own turn).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, ensureGlobalHandler, applyContested, setStackedStatus,
  entityById, passiveSuppressed, untargetableInBetting, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const KIYOHIME = Object.freeze({
  basicRatio: 102, basicBurn: 33, flameRatio: 42, flameHits: 3, flameBurn: 99, burnTurns: 1,
  poisonP: 1, poisonTurns: 5, poisonLevel: 3, poisonDefPerLevel: 10, poisonSpd: -0.1, poisonCap: 3,
  venomDef: 20, venomCap: 300,
});
export const POISON_ID = "bet:260_poison", VENOM_ID = "bet:260_venom";
export const BURN_BASIC_ID = "bet:2603_1:basic", BURN_FLAME_ID = "bet:2603_1:flame";
const DEF_CONSTANT = 300;
const VENOM_STACKS = KIYOHIME.venomCap / KIYOHIME.venomDef;

const poisonDef = () => markDef({ id: POISON_ID, name: "中毒", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】3级中毒：降低10%速度，受到间接伤害时，视同降低30点防御，多个中毒可叠加计算。" } as any, StatusBook);
const venomDef = () => markDef({ id: VENOM_ID, name: "淬毒·减防", category: StatusCategory.DEBUFF_MARK, durationPolicy: "GLOBAL",
  desc: "淬毒：每被清姬附加中毒，降低20点防御，直到战斗结束（多个清姬共用上限300点）。" } as any, StatusBook);
const burnDef = (id: string, pct: number) => markDef({ id, name: "焚火", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: `【减益、状态】回合后受到清姬攻击${pct}%的间接伤害。` } as any, StatusBook);

export const isKiyohime = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "260_02") && !!skillById(e, "260_03");
export const poisonsOn = (e: Entity): number => e.statuses.filter(s => s.def.id === POISON_ID).reduce((n, s) => n + (s.stacks ?? 1), 0);
/** Venom Tempering stacks on `e` from every Kiyohime (shared cap). */
export const venomOn = (e: Entity): number => e.statuses.filter(s => s.def.id === VENOM_ID).reduce((n, s) => n + (s.stacks ?? 1), 0);

const foesOf = (battle: any, k: Entity): Entity[] =>
  (battle.enemiesOf(k.teamId) as Entity[]).filter(v => v.alive && !untargetableInBetting(v));
const turnsFor = (battle: any, v: Entity, n: number): number => (inOwnTurn(battle, v) ? n + 1 : n);
const ratioOf = (slot: any, fallback: number): number => Number(slot?.ratioMax ?? slot?.ratio ?? fallback);

// ───────────────────────── Poison + Venom Tempering ─────────────────────────

/** Venom Tempering: −20 DEF until the end of battle, shared −300 cap. Returns true when a stack was added. */
export function venomTempering(battle: any, k: Entity, v: Entity, skill: string): boolean {
  if (!v?.alive || passiveSuppressed(k) || venomOn(v) >= VENOM_STACKS) return false;
  const mine = v.statuses.find(s => s.def.id === VENOM_ID && s.sourceId === k.id)?.stacks ?? 0;
  const n = setStackedStatus(v, venomDef(), mine + 1, VENOM_STACKS, k.id, [{ prop: "def", value: -KIYOHIME.venomDef, mode: "FIXED" }]);
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "淬毒", effect: "附加中毒时降低20点防御（共用上限300点）", target: v.id, stacks: n, total: -KIYOHIME.venomDef * venomOn(v), via: skill });
  return true;
}

/** Lv.3 Poison (100% base, contested, max 3 per Kiyohime); a landed Poison triggers Venom Tempering. */
export async function poison(battle: any, k: Entity, v: Entity, skill: string): Promise<boolean> {
  if (!v?.alive || !k.alive) return false;
  const had = v.statuses.some(s => s.def.id === POISON_ID && s.sourceId === k.id);
  const landed = await applyContested(battle, k, v, poisonDef(), KIYOHIME.poisonP, turnsFor(battle, v, KIYOHIME.poisonTurns),
    had ? [] : [{ prop: "spd", value: KIYOHIME.poisonSpd, mode: "ADD_RATE" }], { skill, ref: "buff_99_1", cap: KIYOHIME.poisonCap });
  if (landed) venomTempering(battle, k, v, skill);
  return landed;
}

const burn = (battle: any, k: Entity, v: Entity, id: string, pct: number, skill: string): Promise<boolean> =>
  applyContested(battle, k, v, burnDef(id, pct), null, turnsFor(battle, v, KIYOHIME.burnTurns), [], { skill, ref: "buff_2603_1" });

// ───────────────────────── damage hooks ─────────────────────────

const hitOnce = (battle: any, k: Entity, v: Entity, ratio: number, name: string, h: number): Promise<unknown> =>
  battle.withinResolution({ id: "HIT:" + name + "#" + h, type: "HIT" },
    () => battle.damage(k, v, k.prop("atk") * ratio / 100, DamageType.NORMAL, 1, null));

function serpentStrike(x: any): Hook {
  const name = x.name ?? "蛇行击";
  return {
    kind: "KIYO260_SERPENT_STRIKE",
    run: async (battle, k, hurt, primary) => {
      const v = primary?.alive && primary.teamId !== k.teamId ? primary : foesOf(battle, k)[0];
      if (!v) return;
      if (!hurt.includes(v)) hurt.push(v);
      await hitOnce(battle, k, v, ratioOf(x.damage?.[0], KIYOHIME.basicRatio), name, 1);
      if (!isKiyohime(k) || !v.alive || !k.alive) return;
      await poison(battle, k, v, name);
      if (v.alive) await burn(battle, k, v, BURN_BASIC_ID, ratioOf(x.damage?.[1], KIYOHIME.basicBurn), name);
    },
  };
}

function selfImmolatingFlame(x: any): Hook {
  const name = x.name ?? "焚身之火";
  return {
    kind: "KIYO260_FLAME",
    run: async (battle, k, hurt) => {
      const ratio = ratioOf(x.damage?.[0], KIYOHIME.flameRatio);
      const mine = isKiyohime(k);
      for (let h = 1; h <= KIYOHIME.flameHits && k.alive; h++) {
        for (const v of foesOf(battle, k)) {
          if (!hurt.includes(v)) hurt.push(v);
          await hitOnce(battle, k, v, ratio, name, h);
          if (mine && v.alive && k.alive) await poison(battle, k, v, name);
        }
      }
      if (!mine || !k.alive) return;
      const pct = ratioOf(x.damage?.[1], KIYOHIME.flameBurn);
      for (const v of foesOf(battle, k)) await burn(battle, k, v, BURN_FLAME_ID, pct, name);
    },
  };
}

function damageHook(x: any): Hook | null {
  if (!bettingActive()) return null;
  if (x?.id === "260_01") return serpentStrike(x);
  if (x?.id === "260_03") return selfImmolatingFlame(x);
  return null;
}

// ───────────────────────── Burn tick / Poison DEF ─────────────────────────

/** Burn ratio (%) of a status from its source's IR at max level, else the constant. */
function burnPct(src: Entity, id: string): number {
  return id === BURN_BASIC_ID
    ? ratioOf(skillById(src, "260_01")?.ir?.damage?.[1], KIYOHIME.basicBurn)
    : ratioOf(skillById(src, "260_03")?.ir?.damage?.[1], KIYOHIME.flameBurn);
}

/** Indirect damage on a poisoned unit: −30 DEF per Poison (betting-shiro-mujou.ts recompute). */
function onPoisonedIndirect(ctx: any): void {
  const dst: Entity | undefined = ctx?.input?.target;
  const res = ctx?.result;
  if (!dst || !res || res.type !== DamageType.INDIRECT || res.ignoresModifiers) return;
  const n = poisonsOn(dst);
  const old = Number(res.defenseMultiplier);
  if (!(n > 0) || !(old > 0)) return;
  const next = DEF_CONSTANT / (DEF_CONSTANT + Math.max(0, dst.prop("def") - KIYOHIME.poisonDefPerLevel * KIYOHIME.poisonLevel * n));
  res.final *= next / old;
  res.defenseMultiplier = next;
}

const realTurn = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isKiyohime);
  if (!units.length) return out;
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:260:poison-def", EV.BEFORE_DAMAGE, (ctx: any) => onPoisonedIndirect(ctx));
  // Burn: end of each of the bearer's own turns (outlives Kiyohime: the status keeps its source).
  ensureGlobalHandler(battle, "betting:260:burn", EV.TURN_END, async (ctx: any) => {
    const v: Entity | undefined = ctx?.actor;
    if (!v?.alive || !realTurn(ctx)) return;
    for (const st of v.statuses.filter(s => s.def.id === BURN_BASIC_ID || s.def.id === BURN_FLAME_ID)) {
      const src = entityById(battle, st.sourceId);
      if (!src || !v.alive) continue;
      await dealDamage(battle, { source: src, target: v, base: src.prop("atk") * burnPct(src, st.def.id) / 100, rate: 1, type: DamageType.INDIRECT, skillTag: STATUS_TICK_TAG + "260" } as any);
    }
  });
  for (const k of units) {
    out.push({ entityId: k.id, mechanic: "蛇行击 102% + Lv.3 Poison 5 turns + Burn 33% · 淬毒 −20 DEF per landed Poison (shared cap −300, passive) · 焚身之火 3 × 42% all + per-hit Poison, Burn 99% indirect at the bearer's turn end · KB AI (compiled)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "260_01": { note: "蛇行击: Poison and the Burn DoT run in betting-kiyohime.ts (compiled immediate 33% indirect hit replaced by the damage hook; inert 99_1 / 2603_1 slots removed)", patch: { statusRefConditionOnly: [0, 1] } },
    "260_02": { note: "淬毒: the −20 DEF per landed Poison runs in betting-kiyohime.ts (inert 99_1 slot of the passive removed)", patch: { statusRefConditionOnly: [0] } },
    "260_03": { note: "焚身之火: 3 × 42% hits, per-hit Poison and the Burn DoT run in betting-kiyohime.ts (compiled immediate 99% hit replaced by the damage hook; inert 99_1 / 2603_1 slots removed)", patch: { statusRefConditionOnly: [0, 1] } },
  }),
  damageHook,
  install,
};
