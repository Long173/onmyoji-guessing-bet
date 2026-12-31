// compile/betting-mio202.ts — 三尾狐 (R 202, Global "Mio") at max skill level. MAX (betting) mode only. Not Trueself Mio 559.
//
// Sources: data/kb/shikigami.full.json 202_01..202_03 (+ upgrade lines), buffs 99_1 中毒 (Poison) / 2024_1 狐袭印记 (Fox
// Strike Mark, "[Debuff, State] deals indirect damage after the turn"), tips_2 基础概率, tips_5 间接伤害; vdlonmyoji
// hero/202.json (same text, no awakened skill line); data/kb/ai.json row 202.
// Before this module the damage ratios were right, but Tail Strike never gave SPD, Allure stole 20% at a 50% chance (level 1)
// without its full-HP bonus, and Beauty's Wrath attached neither Poison nor Fox Strike Mark.
//   尾袭 Tail Strike (202_01) · 120% ATK (compiled); 30% (L4) of +20 SPD (L5) for 2 of Mio's turns (L6).
//   诱惑 Allure (202_02, passive, sealed by passive suppression) · every direct hit of Mio: 40% lifesteal (L4, chance 100%
//        at L3). L5: +15% damage while current HP equals max HP.
//   红颜怒发 Beauty's Wrath (202_03, 3 onibi) · 3 x 106% ATK on one enemy; each hit has a 100% base chance (effect hit / RES
//        contest) of 1 Lv.5 Poison (-10% SPD; indirect damage taken counts as -50 DEF per Poison), then of 1 Fox Strike
//        Mark: 20% ATK (L5) indirect damage per stack at the end of the bearer's turn. Both last 3 turns (L6).
//   AI   · KB row 202 (skill 3 whenever affordable, random target; basic below 30% HP first) compiled correctly, kept.
// Readings (unverified — listed in the coverage note):
//   · Poison and mark are contested separately. No cap is written: stacks add up over casts, a new one refreshes the 3 turns;
//     the -10% SPD counts once, the DEF cut per stack (betting-kiyohime.ts).
//   · Each mark stack ticks on its own at the end of the bearer's own turns (not pseudo turns) with Mio's current ATK, also
//     after Mio's death.
//   · Lifesteal and the full-HP bonus cover the direct hits of Mio's own skills only, not mark ticks or soul damage (user ruling 2026-12-31).
//   · The SPD proc is rolled once per basic attack, after the hit; a new proc refreshes it. The +15% is additive with the
//     other damage bonuses and checked per hit.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import { applyLifesteal, dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, applyContested, entityById,
  setStackedStatus, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { countedDef, registerPierce, setCountedDef } from "./betting-pierce.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const MIO202 = Object.freeze({
  swiftChance: 0.3, swiftSpd: 20, swiftTurns: 2,
  lifesteal: 0.4, fullHpDamage: 0.15,
  wrathRatio: 106, wrathHits: 3,
  chance: 1, turns: 3, tickRatio: 0.2,
  poisonSpd: -0.1, poisonDef: 50,
  noCap: 99,   // no cap in the text
});
export const SWIFT_ID = "bet:202_swift", POISON_ID = "bet:202_poison", MARK_ID = "bet:2024_1";
const BASIC_ID = "202_01", ALLURE_ID = "202_02", WRATH_ID = "202_03";
const ALLURE = "诱惑";

const swiftDef = (): StatusDef => markDef({ id: SWIFT_ID, name: "尾袭·加速", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "尾袭：速度提升20点，持续2回合。" }, StatusBook);
const poisonDef = (): StatusDef => markDef({ id: POISON_ID, name: "中毒", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】5级中毒：降低10%速度，受到间接伤害时，视同降低50点防御，多个中毒可叠加计算。" }, StatusBook);
const markOfFox = (): StatusDef => markDef({ id: MARK_ID, name: "狐袭印记", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】回合后造成间接伤害，每层为三尾狐攻击的20%。" }, StatusBook);

export const isMio = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, ALLURE_ID) && !!skillById(e, WRATH_ID);
const turnsFor = (battle: any, e: Entity, n: number): number => (inOwnTurn(battle, e) ? n + 1 : n);

// ───────────────────────── Beauty's Wrath ─────────────────────────

/** One hit landed: Lv.5 Poison, then Fox Strike Mark, each with its own contest. */
async function attach(battle: any, m: Entity, v: Entity, skill: string): Promise<void> {
  const turns = turnsFor(battle, v, MIO202.turns);
  // addStatus appends the effects it receives: a refresh keeps the single -10% SPD.
  const poisoned = v.statuses.some(s => s.def.id === POISON_ID && s.sourceId === m.id);
  await applyContested(battle, m, v, poisonDef(), MIO202.chance, turns,
    poisoned ? [] : [{ prop: "spd", value: MIO202.poisonSpd, mode: "ADD_RATE" }], { skill, ref: "buff_99_1", cap: MIO202.noCap });
  await applyContested(battle, m, v, markOfFox(), MIO202.chance, turns, [], { skill, ref: "buff_2024_1", cap: MIO202.noCap });
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== WRATH_ID) return null;
  return {
    kind: "MIO202_WRATH",
    run: async (battle, m, hurt, primary) => {
      if (!primary) return;
      if (!hurt.includes(primary)) hurt.push(primary);
      const ratio = Number(x.damage?.[0]?.ratioMax ?? MIO202.wrathRatio) / 100;
      for (let h = 1; h <= MIO202.wrathHits && m.alive && primary.alive; h++) {
        const res = await battle.withinResolution({ id: "HIT:" + x.name + "#" + h, type: "HIT" },
          () => battle.damage(m, primary, m.prop("atk") * ratio, DamageType.NORMAL, 1, x.lifesteal ?? null));
        if (res?.final > 0 && isMio(m) && m.alive && primary.alive) await attach(battle, m, primary, x.name);
      }
    },
  };
}

// ───────────────────────── Tail Strike ─────────────────────────

function afterCast(battle: any, self: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== BASIC_ID || !isMio(self)) return false;
  if (!self.alive) return true;
  battle.rng.expect("mio202:swift");
  if (!battle.rng.testHit(MIO202.swiftChance)) return true;
  const def = swiftDef(), duration = turnsFor(battle, self, MIO202.swiftTurns);
  setStackedStatus(self, def, 1, 1, self.id, [{ prop: "spd", value: MIO202.swiftSpd, mode: "FIXED" }], duration);
  battle.trace.push({ t: "STATUS_APPLY", src: self.id, dst: self.id, status: def.id, name: def.name, category: def.category, duration, ref: BASIC_ID, known: true, skill: x.name });
  return true;
}

// ───────────────────────── Allure / Poison / Fox Strike Mark ─────────────────────────

/** A direct hit of Mio's own skill: mark ticks and soul damage are indirect or carry a skillTag. */
const isDirectHit = (m: Entity, ctx: any): boolean =>
  ctx?.input?.source?.id === m.id && !ctx.input.skillTag && ctx.result?.type === DamageType.NORMAL;

/** L5: +15% damage at full HP, additive with the other damage bonuses. */
function onBeforeDamage(m: Entity, ctx: any): void {
  const res = ctx?.result;
  if (!bettingActive() || !isDirectHit(m, ctx) || ctx.cancelled || res.ignoresModifiers || m.hp < m.maxHp) return;
  const bonus = 1 + m.prop("dmgDealtB");
  if (bonus > 0) res.final *= (bonus + MIO202.fullHpDamage) / bonus;
}

async function onAfterDamage(battle: any, m: Entity, ctx: any): Promise<void> {
  const { input, result } = ctx ?? {};
  if (!bettingActive() || !isDirectHit(m, ctx) || input.target?.id === m.id) return;
  await applyLifesteal(battle, m, MIO202.lifesteal, result, "passive:" + ALLURE);
}

/** Indirect damage on a poisoned unit: -50 DEF per Poison, on top of the cuts already counted in this hit. */
function onPoisonedIndirect(ctx: any): void {
  const v: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!bettingActive() || !v || !res || res.type !== DamageType.INDIRECT || res.ignoresModifiers || !(Number(res.defenseMultiplier) > 0)) return;
  const n = v.statuses.filter(s => s.def.id === POISON_ID).reduce((sum, s) => sum + s.stacks, 0);
  if (n > 0) setCountedDef(ctx, countedDef(res) - MIO202.poisonDef * n);
}

/** End of the bearer's own turn: every mark stack deals 20% of Mio's ATK. */
async function tickMarks(battle: any, v: Entity): Promise<void> {
  const layers = v.statuses.filter(s => s.def.id === MARK_ID).flatMap(s => Array.from({ length: s.stacks }, () => s.sourceId));
  for (const id of layers) {
    const m = entityById(battle, id);
    if (!m || !v.alive) continue;
    await dealDamage(battle, { source: m, target: v, base: m.prop("atk") * MIO202.tickRatio, rate: 1, type: DamageType.INDIRECT, skillTag: STATUS_TICK_TAG + "202" });
  }
}

// ───────────────────────── install ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isMio);
  if (!units.length) return [];
  installTurnTracker(battle);
  // Global: Poison and marks stay on their bearers after Mio's death and while the passive is sealed.
  registerPierce(battle, "betting:202:poison-def", onPoisonedIndirect);
  ensureGlobalHandler(battle, "betting:202:mark", EV.TURN_END, async (ctx: any) => {
    if (ctx?.actor?.alive && (ctx.type === "NORMAL" || ctx.type === "NEW_TURN")) await tickMarks(battle, ctx.actor);
  });
  return units.map(m => {
    registerOwnerHandler(battle, "betting:202:full-hp:" + m.id, m.id, EV.BEFORE_DAMAGE, ctx => onBeforeDamage(m, ctx));
    registerOwnerHandler(battle, "betting:202:lifesteal:" + m.id, m.id, EV.AFTER_DAMAGE, ctx => onAfterDamage(battle, m, ctx), "ALL");
    return { entityId: m.id, mechanic: "尾袭 120%, 30% for +20 SPD 2 turns · 诱惑: 40% lifesteal, +15% damage at full HP · 红颜怒发 3 x 106%, per hit Lv.5 Poison + Fox Strike Mark (20% ATK indirect per stack at the bearer's turn end), 3 turns · KB AI" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "202_02": { note: "诱惑: the 40% lifesteal and the full-HP bonus run in betting-mio202.ts (compiled level-1 lifesteal, 20% at a 50% chance, removed)", patch: { lifesteal: null } },
  }),
  damageHook,
  afterCast,
  install,
};
