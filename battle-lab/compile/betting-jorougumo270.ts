// compile/betting-jorougumo270.ts — 络新妇 (SR 270, Global "Jorougumo") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 270_01..270_03 (+ upgrade lines), buffs 2702_1 蛛印 (Spider Mark: "施放鬼火技能时，
// 受到络新妇攻击100%间接伤害，并且降低20点速度，持续1回合") / 2703_1 噬心毒液 (Heart-Devouring Venom: "回合后，受到络新妇攻击136%
// 间接伤害"), tips_2 基础概率 / tips_5 间接伤害 / tips_108 眩晕; data/kb/en-text.json (Global, same meaning); data/kb/ai.json
// row 270; vdlonmyoji hero 270 (same text, no sub skills). duiyi.json has no AI note for her ("——").
// Before this module: the Spider Mark passive was never installed (no mark in a whole battle); Heart-Devouring Marrow
// Feast dealt its Venom at once to every enemy (stunned ones included, no SPD bonus), its Stun stayed at 15% base chance
// whatever the SPD difference and was a SOURCE_TURN status (gone at the end of her own turn, so it never stopped anyone).
//   毒针 Poison Needle (270_01) · 125% ATK (L5, compiled, kept).
//   蜘蛛印记 Spider Mark (270_02, passive, sealed by passive suppression) · each attack (either active skill, counters
//        included): 60% base chance per target of a Spider Mark for 2 bearer turns. A bearer that casts an onibi skill
//        takes 100% of her ATK as indirect damage and loses 20 SPD for 1 turn.
//   噬心食髓 Heart-Devouring Marrow Feast (270_03, 3 onibi) · 83% ATK (L4) to every enemy; each: 15% base chance (+1% per
//        full 3 points of SPD below hers) of Stun for 1 bearer turn; L5 an enemy without Stun gets Venom for 1 turn: at the end
//        of its turn 136% of her ATK as indirect damage, +1% per point of SPD below hers (at most +50%).
//   AI (KB, compiled, kept) · skill 3 with >= 2 enemies or more than 5 onibi, else the basic attack (below 20% HP first).
// Readings (unverified — listed in the coverage note):
//   · "鬼火技能" = a cast that really paid onibi (free / zero-cost casts and the onibi-short fallback do not count). The mark
//     must be on the bearer before the action; it triggers once per cast, right after it (before the turn ends), and stays.
//   · The −20 SPD is an enemy debuff (effect-RES contest), does not stack, and covers the bearer's next turn when it lands
//     in its own turn. The Venom has no written chance: contested by effect RES too.
//   · "提升1%间接伤害" multiplies the Venom damage (136% × 1.5 = 204% at most); ATK and SPD are read when it ticks.
//   · "未被眩晕" = without any Stun after the roll (an older Stun counts). Mark and Venom outlive her.
//   · Order of skill 3: damage to all, then per enemy Stun, Spider Mark, Venom.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import type { StatusDef } from "../kernel/status.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, ensureGlobalHandler, applyContested, targetableFoes, entityById,
  passiveSuppressed, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const JOROUGUMO = Object.freeze({
  markChance: 0.6, markTurns: 2, markRatio: 1.0, slowSpd: 20, slowTurns: 1,
  feastRatio: 83, stunChance: 0.15, stunPerStep: 0.01, stunSpdStep: 3, stunTurns: 1,
  venomRatio: 1.36, venomTurns: 1, venomPerSpd: 0.01, venomBonusCap: 0.5,
});
export const MARK_ID = "bet:2702_1", SLOW_ID = "bet:2702_slow", VENOM_ID = "bet:2703_1", STUN_ID = "stun";
const TICK_TAG = STATUS_TICK_TAG + "270";

const debuff = (id: string, name: string, desc: string): StatusDef => markDef({
  id, name, desc, category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN", dispellable: true, removable: true,
}, StatusBook);
const markOf = () => debuff(MARK_ID, "蛛印", "【减益、状态】施放鬼火技能时，受到络新妇攻击100%间接伤害，并且降低20点速度，持续1回合。");
const slowOf = () => debuff(SLOW_ID, "蛛印·减速", "【减益、状态】蛛印：降低20点速度，持续1回合。");
const venomOf = () => debuff(VENOM_ID, "噬心毒液", "【减益、状态】回合后，受到络新妇攻击136%间接伤害（速度每低1点提升1%，最高50%）。");

export const isJorougumo = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "270_02") && !!skillById(e, "270_03");
const realTurn = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";
const turnsFor = (battle: any, v: Entity, n: number): number => (inOwnTurn(battle, v) ? n + 1 : n);

/** Points of SPD `v` is below `j` (0 when it is not slower). */
export const spdGap = (j: Entity, v: Entity): number => Math.max(0, j.prop("spd") - v.prop("spd"));
export const stunChanceFor = (gap: number): number =>
  JOROUGUMO.stunChance + Math.floor(gap / JOROUGUMO.stunSpdStep) * JOROUGUMO.stunPerStep;
export const venomRatioFor = (gap: number): number =>
  JOROUGUMO.venomRatio * (1 + Math.min(JOROUGUMO.venomBonusCap, gap * JOROUGUMO.venomPerSpd));

// ───────────────────────── applications ─────────────────────────

async function rollMark(battle: any, j: Entity, v: Entity): Promise<void> {
  if (!v.alive || passiveSuppressed(j)) return;
  await applyContested(battle, j, v, markOf(), JOROUGUMO.markChance, turnsFor(battle, v, JOROUGUMO.markTurns), [], { skill: "蜘蛛印记", ref: MARK_ID });
}

/** Stun, Spider Mark, then (L5) Venom on whoever is not stunned. */
async function feastEffects(battle: any, j: Entity, v: Entity, skill: string): Promise<void> {
  await applyContested(battle, j, v, bearerTurnControl(STUN_ID), stunChanceFor(spdGap(j, v)), turnsFor(battle, v, JOROUGUMO.stunTurns), [], { skill, ref: "tips_108" });
  await rollMark(battle, j, v);
  if (!v.alive || v.hasStatus(STUN_ID)) return;
  await applyContested(battle, j, v, venomOf(), null, JOROUGUMO.venomTurns, [], { skill, ref: VENOM_ID });
}

async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || !isJorougumo(self)) return false;
  if (x?.id === "270_01") {
    if (target && target.teamId !== self.teamId) await rollMark(battle, self, target);
    return true;
  }
  if (x?.id !== "270_03") return false;
  for (const v of targetableFoes(battle, self)) if (v.alive) await feastEffects(battle, self, v, x.name ?? "噬心食髓");
  return true;
}

// ───────────────────────── status rules ─────────────────────────

const tick = (battle: any, src: Entity, v: Entity, ratio: number) =>
  dealDamage(battle, { source: src, target: v, base: src.prop("atk") * ratio, rate: 1, type: DamageType.INDIRECT, skillTag: TICK_TAG });

/** Per battle: unit id → sources of the Spider Marks it carried when its running action began. */
const carried = new WeakMap<object, Map<number, number[]>>();
const carriedOf = (battle: any): Map<number, number[]> => {
  const known = carried.get(battle);
  if (known) return known;
  const created = new Map<number, number[]>();
  carried.set(battle, created);
  return created;
};

function noteMarks(battle: any, v: Entity | undefined): void {
  if (v) carriedOf(battle).set(v.id, v.statuses.filter(s => s.def.id === MARK_ID).map(s => s.sourceId));
}

/** The bearer paid onibi for one of its skills: each Mark triggers once for that cast. */
async function onOnibiCast(battle: any, ctx: any): Promise<void> {
  const v = entityById(battle, Number(ctx?.actor));
  if (!v || !(Number(ctx?.amount) > 0) || !v.skills.some((s: any) => s.name === ctx?.skill)) return;
  const sources = carriedOf(battle).get(v.id) ?? [];
  carriedOf(battle).delete(v.id);
  for (const id of sources) {
    const src = entityById(battle, id);
    if (!src || !v.alive) continue;
    battle.trace.push({ t: "PASSIVE_PROC", actor: src.id, skill: "蜘蛛印记", target: v.id, effect: "蛛印：施放鬼火技能，受到间接伤害并降低20点速度" });
    await tick(battle, src, v, JOROUGUMO.markRatio);
    if (!v.alive) continue;
    // addStatus appends the effects it receives: a refresh keeps the single −20.
    const has = v.statuses.some(s => s.def.id === SLOW_ID && s.sourceId === src.id);
    await applyContested(battle, src, v, slowOf(), null, turnsFor(battle, v, JOROUGUMO.slowTurns),
      has ? [] : [{ prop: "spd", value: -JOROUGUMO.slowSpd, mode: "FIXED" }], { skill: "蜘蛛印记", ref: MARK_ID });
  }
}

async function tickVenom(battle: any, v: Entity): Promise<void> {
  for (const st of v.statuses.filter(s => s.def.id === VENOM_ID)) {
    const src = entityById(battle, st.sourceId);
    if (src && v.alive) await tick(battle, src, v, venomRatioFor(spdGap(src, v)));
  }
}

// ───────────────────────── install ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isJorougumo);
  if (!units.length) return [];
  markOf(); slowOf(); venomOf();
  installTurnTracker(battle);
  // Global handlers: the statuses keep working after her death and while her passive is sealed.
  ensureGlobalHandler(battle, "betting:270:carried", EV.SKILL_SELECT, (ctx: any) => noteMarks(battle, ctx?.actor));
  ensureGlobalHandler(battle, "betting:270:mark", EV.ORB_COST, (ctx: any) => onOnibiCast(battle, ctx));
  ensureGlobalHandler(battle, "betting:270:venom", EV.TURN_END, async (ctx: any) => {
    if (ctx?.actor?.alive && realTurn(ctx)) await tickVenom(battle, ctx.actor);
  });
  return units.map(j => ({ entityId: j.id, mechanic: "毒针 125% · 蜘蛛印记 passive: 60% Spider Mark per target hit (2 bearer turns; onibi cast ⇒ 100% ATK indirect, −20 SPD 1 turn) · 噬心食髓 83% all, 15% (+1% per 3 SPD) Stun 1 bearer turn, else Venom 136% ATK indirect at its turn end (+1% per SPD, max +50%)" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "270_02": { note: "蜘蛛印记: the Spider Mark is rolled after each attack and run by betting-jorougumo270.ts (compiled slot, never installed, made condition-only)", patch: { statusRefConditionOnly: [0] } },
    "270_03": { note: "噬心食髓: Stun (SPD-scaled chance, bearer turn), Spider Mark and Venom run in betting-jorougumo270.ts (compiled immediate 136% indirect hit and SOURCE_TURN Stun removed)", patch: { damage: [{ ratio: JOROUGUMO.feastRatio, type: "NORMAL", base: "atk" }], damageSegments: [], controlRefs: [] } },
  }),
  afterCast,
  install,
};
