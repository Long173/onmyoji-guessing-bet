// compile/betting-okikumushi318.ts — 於菊虫 (SR 318, Global "Okikumushi") at max skill level. MAX mode only (pool kit).
//
// Sources: data/kb/shikigami.full.json 318_01..318_03 (+ upgrade lines), buff 99_1 中毒 (Poison), tips_5 (indirect),
// data/kb/ai.json, vdlonmyoji hero/318.json (same awakened text; the KB already holds the awakened 318_03).
//   中毒 Poison           · -10% SPD; indirect damage taken counts as -10 DEF per Poison level, Poisons add up.
//   吐丝 (318_01, 0)      · 72% ATK (L4), then 100% base chance of a Lv.3 Poison (L5), 2 bearer turns.
//   破茧 (318_02, passive) · a spray hit (basic or 虫之毒) that damages a poisoned target detonates 1 random Poison on it:
//                           16% ATK (L4) x its level, indirect; L3: then a Poison 1 level higher, duration +1.
//                           L5: +10 SPD per enemy that carries a Poison.
//   虫之毒 (318_03, 2)    · 6 shots (L4) of 36% ATK (L3) at random enemies, those not yet hit first, each 100% base chance of a
//                           Lv.3 Poison (L2), 2 turns; then Insect Grudge on the gazed (main) target (105% ATK
//                           indirect at the end of its next turn), and a copy of every
//                           Poison detonated on the OTHER units during the cast: 100% base chance, 2 turns.
//   AI (KB, compiled)     · 虫之毒 whenever affordable; both skills prefer a unit below 10% HP.
// Readings (unverified):
//   · the detonation comes before the shot's own Poison (a clean target is not detonated by the first shot);
//   · the detonated Poison is gone before its damage is computed (its own DEF cut does not count);
//   · upgraded Poison: level + 1 (no cap written), turns left + 1, contested by effect RES (no written chance);
//   · any 中毒 can be detonated, allies' included; not Leaf Ember's bound Poison (388) nor 毒羽 (2852_1), which only count as
//     "poisoned" for the L5 SPD;
//   · -10% SPD applies once however many Poisons she put on the unit (as in the other Poison kits), the DEF cuts add up;
//   · 虫怨: its 105% is dealt when the target's own turn ends (user ruling 2026-12-24; the short text says so). No buff entry,
//     so: a mark that cannot be resisted or dispelled, one hit per cast, still dealt after her defeat (as Sasori's Venom);
//   · the copies keep the level of the detonated Poison, not the upgraded one.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, targetableFoes, foeUnits, applyContested, setStackedStatus,
  ensureGlobalHandler, passiveSuppressed, stacksOn, PERSIST, isVictim
} from "./betting-shared.ts";
import { countedDef, setCountedDef } from "./betting-pierce.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";
import { randomHitTarget } from "./betting-random-hit.ts";

export const OKIKU = Object.freeze({
  basicRatio: 72, shotRatio: 36, shots: 6, grudgeRatio: 105,
  poisonP: 1, poisonLevel: 3, poisonTurns: 2, poisonSpd: -0.1, poisonDefPerLevel: 10,
  detonatePerLevel: 0.16, upgradeLevel: 1, upgradeTurns: 1, speedPerPoisoned: 10,
});
export const POISON_PREFIX = "bet:318_poison:";
export const SPEED_ID = "bet:318_speed";
export const GRUDGE_ID = "bet:318_grudge";
const TAG = "betting-318:";
const PASSIVE = "破茧";
/** Runs after the other kits' DEF cuts (priority 50), so that they add up, and before every other handler (0). */
const DEF_HANDLER_PRIORITY = 40;
/** 毒羽 (Chin): "附加毒羽层数等级的中毒效果": poisoned, but its stacks are not a separate Poison to detonate. */
const POISON_FEATHER_ID = "2852_1";
const LEVEL_RE = /(\d+)级中毒/;

const poisonDef = (level: number, slot: number) => markDef({
  id: `${POISON_PREFIX}${level}:${slot}`, name: "中毒", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true,
  desc: `【减益、状态】${level}级中毒：降低10%速度，受到间接伤害时，视同降低${OKIKU.poisonDefPerLevel * level}点防御，多个中毒可叠加计算。`,
}, StatusBook);
const speedDef = () => markDef({
  id: SPEED_ID, name: "破茧·速度", category: StatusCategory.BUFF_STATE, durationPolicy: "GLOBAL",
  desc: "破茧：敌方每有一个单位有中毒效果，於菊虫速度提高10点。",
}, StatusBook);

const grudgeDef = () => markDef({
  id: GRUDGE_ID, name: "虫怨", category: StatusCategory.DEBUFF_MARK, durationPolicy: "GLOBAL",
  desc: "虫怨：目标回合后受到於菊虫攻击105%的间接伤害。",
}, StatusBook);

export const isOkikumushi = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "318_02") && !!skillById(e, "318_03");
const isOwnPoison = (st: any): boolean => String(st.def.id).startsWith(POISON_PREFIX);
const levelOf = (st: any): number => Number(String(st.def.desc ?? "").match(LEVEL_RE)?.[1] ?? 1);

/** Her Poisons on `e`. */
export const ownPoisons = (e: Entity): any[] => e.statuses.filter(isOwnPoison);
/** Poisons that can be detonated, from any source. */
export const detonable = (e: Entity): any[] => e.statuses.filter(s => s.def.name === "中毒");
export const isPoisoned = (e: Entity): boolean =>
  e.statuses.some(s => String(s.def.name).startsWith("中毒") || s.def.id === POISON_FEATHER_ID);

// ───────────────────────── Poison ─────────────────────────

/** One -10% SPD per source, kept on the Poison that lasts longest so it survives detonations and dispels. */
function syncSlow(v: Entity): void {
  const mine = ownPoisons(v);
  for (const source of new Set(mine.map(s => s.sourceId))) {
    const own = mine.filter(s => s.sourceId === source);
    const holder = own.reduce((a, b) => (b.remaining > a.remaining ? b : a));
    if (own.every(s => (s.effects.length > 0) === (s === holder))) continue;
    const tags = new Set(own.flatMap(s => s.effects.map((x: any) => x.tag)));
    v.effects = v.effects.filter(x => !tags.has(x.source));
    for (const s of own) s.effects = [];
    const slow = { prop: "spd", value: OKIKU.poisonSpd, mode: "ADD_RATE" as const };
    const tag = holder.tag + ":0";
    holder.effects = [{ ...slow, tag }];
    v.effects.push({ ...slow, source: tag });
  }
}

/** L5: +10 SPD per poisoned enemy (nothing while her passive is sealed). */
function syncSpeed(battle: any, k: Entity): void {
  if (!k.alive) return;
  const n = passiveSuppressed(k) ? 0 : foeUnits(battle, k).filter(isPoisoned).length;
  if (n === stacksOn(k, SPEED_ID, k.id)) return;
  setStackedStatus(k, speedDef(), n, Math.max(n, 1), k.id, [{ prop: "spd", value: OKIKU.speedPerPoisoned, mode: "FIXED" }], PERSIST);
}

/** Adds one separate Poison (100% base chance or `p` null = RES contest only). `turns` = bearer turns to store. */
export async function addPoison(battle: any, k: Entity, v: Entity, level: number, turns: number, p: number | null, skill: string): Promise<boolean> {
  if (!v?.alive || !k.alive) return false;
  let slot = 1;
  while (v.statuses.some(s => s.def.id === `${POISON_PREFIX}${level}:${slot}` && s.sourceId === k.id)) slot++;
  const landed = await applyContested(battle, k, v, poisonDef(level, slot), p, turns, [], { skill, ref: "buff_99_1", tag: `318:${skill}:${v.id}` });
  if (landed) {
    syncSlow(v);
    syncSpeed(battle, k);
  }
  return landed;
}
/** Written durations: one more when the Poison lands inside the bearer's own turn. */
const freshTurns = (battle: any, v: Entity): number => OKIKU.poisonTurns + (inOwnTurn(battle, v) ? 1 : 0);

const indirect = (battle: any, k: Entity, v: Entity, base: number, what: string): Promise<unknown> =>
  dealDamage(battle, { source: k, target: v, base, rate: 1, type: DamageType.INDIRECT, skillTag: TAG + what });

/** 破茧: detonates one random Poison on `v`; returns its level (null = nothing detonated). */
async function detonate(battle: any, k: Entity, v: Entity): Promise<number | null> {
  const pool = passiveSuppressed(k) ? [] : detonable(v);
  if (!pool.length) return null;
  const st = pool.length === 1 ? pool[0] : battle.rng.pick(pool);
  const level = levelOf(st), left = Number(st.remaining);
  // Other kits hold several Poisons in one stacked status: take one off.
  if (st.stacks > 1) st.stacks--;
  else v.expireStatus(st);
  syncSlow(v);
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: PASSIVE, effect: "引爆中毒", target: v.id, level });
  await indirect(battle, k, v, k.prop("atk") * OKIKU.detonatePerLevel * level, "detonate");
  await addPoison(battle, k, v, level + OKIKU.upgradeLevel, left + OKIKU.upgradeTurns, null, PASSIVE);
  syncSpeed(battle, k);
  return level;
}

// ───────────────────────── damage hooks ─────────────────────────

const ratioOf = (slot: any, fallback: number): number => Number(slot?.ratioMax ?? slot?.ratio ?? fallback);

/** One spray hit: damage, detonation, then the shot's own Poison. Returns the detonated level or null. */
async function spray(battle: any, k: Entity, v: Entity, ratio: number, name: string, n: number): Promise<number | null> {
  const res: any = await battle.withinResolution({ id: `HIT:${name}#${n}`, type: "HIT" },
    () => battle.damage(k, v, k.prop("atk") * ratio / 100, DamageType.NORMAL, 1, null));
  if (!isOkikumushi(k) || !k.alive || !v.alive) return null;
  const level = Number(res?.final ?? 0) > 0 ? await detonate(battle, k, v) : null;
  await addPoison(battle, k, v, OKIKU.poisonLevel, freshTurns(battle, v), OKIKU.poisonP, name);
  return level;
}

function spit(x: any): Hook {
  return {
    kind: "OKIKU318_SPIT",
    run: async (battle, k, hurt, primary) => {
      const v = primary?.alive && isVictim(k, primary) ? primary : targetableFoes(battle, k)[0];
      if (!v) return;
      if (!hurt.includes(v)) hurt.push(v);
      await spray(battle, k, v, ratioOf(x.damage?.[0], OKIKU.basicRatio), x.name, 1);
    },
  };
}

function wormVenom(x: any): Hook {
  return {
    kind: "OKIKU318_VENOM",
    run: async (battle, k, hurt, primary) => {
      const gazed = primary?.alive && isVictim(k, primary) ? primary : targetableFoes(battle, k)[0];
      if (!gazed) return;
      const hit = new Set<number>();
      const copies: number[] = [];
      for (let n = 1; n <= OKIKU.shots && k.alive; n++) {
        const foes = targetableFoes(battle, k);
        if (!foes.length) return;
        const fresh = foes.filter(f => !hit.has(f.id));
        const v: Entity = randomHitTarget(battle, k, battle.rng.pick(fresh.length ? fresh : foes));
        hit.add(v.id);
        if (!hurt.includes(v)) hurt.push(v);
        const level = await spray(battle, k, v, ratioOf(x.damage?.[0], OKIKU.shotRatio), x.name, n);
        if (level !== null && v.id !== gazed.id) copies.push(level);
      }
      if (!isOkikumushi(k) || !k.alive || !gazed.alive) return;
      const grudges = setStackedStatus(gazed, grudgeDef(), stacksOn(gazed, GRUDGE_ID, k.id) + 1, PERSIST, k.id, []);
      battle.trace.push({ t: "STACKS", id: gazed.id, status: GRUDGE_ID, name: "虫怨", stacks: grudges, src: k.id, skill: x.name });
      for (const level of copies) await addPoison(battle, k, gazed, level, freshTurns(battle, gazed), OKIKU.poisonP, x.name);
    },
  };
}

function damageHook(x: any): Hook | null {
  if (!bettingActive()) return null;
  if (x?.id === "318_01") return spit(x);
  if (x?.id === "318_03") return wormVenom(x);
  return null;
}

// ───────────────────────── installation ─────────────────────────

/** Indirect damage on a unit with her Poisons: -10 DEF per level, on top of any cut already applied to this hit. */
function onPoisonedIndirect(ctx: any): void {
  const dst: Entity | undefined = ctx?.input?.target;
  const res = ctx?.result;
  if (!dst || !res || res.type !== DamageType.INDIRECT || res.ignoresModifiers) return;
  const levels = ownPoisons(dst).reduce((n, s) => n + levelOf(s), 0);
  const old = Number(res.defenseMultiplier);
  if (!(levels > 0) || !(old > 0)) return;
  // DEF already at or below 0 stays as it is.
  if (old >= 1) return;
  setCountedDef(ctx, countedDef(res) - OKIKU.poisonDefPerLevel * levels);
}

/** Insect Grudge goes off when its bearer's own turn (not a counterattack or an assist) ends. */
async function settleGrudges(battle: any, ctx: any, units: readonly Entity[]): Promise<void> {
  const v: Entity | undefined = ctx?.actor;
  if (!v || (ctx.type !== TurnType.NORMAL && ctx.type !== TurnType.NEW_TURN)) return;
  for (const k of units) {
    const n = stacksOn(v, GRUDGE_ID, k.id);
    if (n <= 0) continue;
    setStackedStatus(v, grudgeDef(), 0, PERSIST, k.id, []);
    for (let i = 0; i < n && v.alive; i++) await indirect(battle, k, v, k.prop("atk") * OKIKU.grudgeRatio / 100, "grudge");
  }
}

const SYNC_EVENTS = [EV.STATUS_ADD, EV.STATUS_REMOVE, EV.STATUS_EXPIRE, EV.DEATH, EV.REVIVE, EV.TURN_START, EV.TURN_END] as const;

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isOkikumushi);
  if (!units.length) return out;
  installTurnTracker(battle);
  const defHandler = "betting:318:poison-def";
  if (!battle.bus.hasHandler(defHandler)) {
    battle.bus.register({
      id: defHandler, ownerId: 0, code: EV.BEFORE_DAMAGE, range: "ALL", priority: DEF_HANDLER_PRIORITY, passive: false,
      fn: async (ctx: any) => { onPoisonedIndirect(ctx); },
    });
  }
  ensureGlobalHandler(battle, "betting:318:grudge", EV.TURN_END, ctx => settleGrudges(battle, ctx, units));
  ensureGlobalHandler(battle, "betting:318:grudge-fall", EV.DEATH, ctx => {
    for (const k of units) if (ctx?.target) setStackedStatus(ctx.target, grudgeDef(), 0, PERSIST, k.id, []);
  });
  for (const code of SYNC_EVENTS) {
    ensureGlobalHandler(battle, "betting:318:sync:" + code, code, () => {
      for (const k of units) {
        for (const v of foeUnits(battle, k)) syncSlow(v);
        syncSpeed(battle, k);
      }
    });
  }
  for (const k of units) {
    out.push({ entityId: k.id, mechanic: "吐丝 72% + Lv.3 Poison · 破茧 detonation 16% ATK x level, Poison +1 level / +1 turn, +10 SPD per poisoned enemy (passive) · 虫之毒 6 x 36% random + Lv.3 Poison, 105% indirect and detonated Poisons copied on the main target · KB AI (compiled)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "318_01": { note: "吐丝: the Lv.3 Poison and the detonation run in betting-okikumushi318.ts (inert 99_1 slot removed)", patch: { statusRefConditionOnly: [0] } },
    "318_02": { note: "破茧: detonation, upgraded Poison and SPD run in betting-okikumushi318.ts (inert 99_1 slots of the passive removed)", patch: { statusRefConditionOnly: [0, 1] } },
    "318_03": { note: "虫之毒: 6 random shots, per-shot Poison, 105% indirect and the Poison copies run in betting-okikumushi318.ts (compiled all + single segments replaced by the damage hook; inert 99_1 slot removed)", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  install,
};
