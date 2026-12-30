// compile/betting-jinmenju317.ts — 人面树 (SR 317, Global "Jinmenju") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 317_01..317_03 (+ upgrade lines), buffs 3171_1 祸根之护 (Bane's Protection) /
// 3172_1 灾厄花 (Calamity Flower), tips_5 间接伤害 / tips_11 唯一效果, data/kb/en-text.json (same meaning); vdlonmyoji
// hero/317.json (awakening = the DEF-gap line of 灾厄花, already in the KB text; the "持续2回合" of its L5 line is missing
// from the KB; no sub-skill); data/kb/ai.json row 317; duel notes: no AI entry.
// Before this module: every hit was scaled from ATK instead of DEF, no Calamity Flower ever existed, 祸根 dealt its hit
// once to its target with no flower at all, and the AI never cast it (its KB condition did not resolve).
//   神木 (317_01) · 125% DEF (L5) on the target, KB target rule (a unit below 30% HP first: compiled, kept).
//        唯一效果 (one per side): after each enemy turn, that enemy gets 1 Calamity Flower (max 3); if it already has 3,
//        it takes 90% DEF indirect damage per flower instead (the flowers stay).
//   灾厄花 (317_02, passive) · end of his own turn: every enemy with flowers loses them all, 105% DEF (L4) indirect damage
//        per flower. His damage +1% per 1% his DEF exceeds the target's, up to +100% (awakened). A flower status
//        dispelled: +5% DEF for 2 turns, dispellable (L5).
//   祸根 (317_03, 3 onibi) · Bane's Protection for 3 turns: +20% effect RES, +6% of his battle-start DEF (L5); then every
//        enemy with flowers loses them all, 248% DEF (L4) indirect damage per flower.
//   AI   · an enemy has a flower => 祸根, else 神木 (user ruling 2026-12-24; KB row 317 says the opposite: 祸根 when no enemy
//        has a flower). Hand-written.
// Readings (unverified — listed in the coverage note):
//   · A flower has no written chance: contested by effect RES like every enemy debuff (betting resist policy).
//     It has no written duration: it stays until consumed or dispelled.
//   · One indirect hit per flower (each rolls its own crit). The 90% of 神木 has no upgrade line and stays 90%.
//   · DEF gap = his DEF / the target's DEF - 1, whole percents, live values, on all his damage (indirect included).
//   · The flower planting of 神木 is sealed by passive suppression like 灾厄花.
//   · The dispelled-flower DEF buff does not stack: another dispel resets its 2 turns.
//   · Buffs that land in his own turn do not count that turn.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, applyContested, setStackedStatus, stacksOn,
  foeUnits, untargetableInBetting, PERSIST, STATUS_TICK_TAG, isVictim
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const JINMENJU = Object.freeze({
  basicRatio: 1.25, flowerCap: 3, fullFlowerRatio: 0.9, turnEndRatio: 1.05, castRatio: 2.48,
  gapCap: 100, guardTurns: 3, guardRes: 0.2, guardDef: 0.06, dispelDef: 0.05, dispelTurns: 2,
});
const BASIC = "317_01", PASSIVE = "317_02", BANE = "317_03";
const BASIC_NAME = "神木", PASSIVE_NAME = "灾厄花", BANE_NAME = "祸根";
export const FLOWER_ID = "bet:3172_1", GUARD_ID = "bet:3171_1", DISPEL_DEF_ID = "bet:317_dispelDef";
const FLOWER_TAG = STATUS_TICK_TAG + "317";

const flowerDef = (): StatusDef => markDef({ id: FLOWER_ID, name: "灾厄花", category: StatusCategory.DEBUFF_STATE, dispellable: true, removable: true,
  desc: "【减益、状态】栽种于敌方的妖花，上限3层，由人面树消耗并造成间接伤害。" }, StatusBook);
const guardDef = (): StatusDef => markDef({ id: GUARD_ID, name: "祸根之护", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN", dispellable: true, removable: true,
  desc: "【增益、状态】提升20%效果抵抗与6%战斗初始防御。" }, StatusBook);
const dispelDefDef = (): StatusDef => markDef({ id: DISPEL_DEF_ID, name: "灾厄花·防御", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN", dispellable: true, removable: true,
  desc: "【增益、状态】灾厄花被驱散：提升5%防御，持续2回合。" }, StatusBook);

export const isJinmenju = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE) && !!skillById(e, BANE);
export const flowersOn = (e: Entity): number => stacksOn(e, FLOWER_ID);
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;
const canBeReached = (v: Entity): boolean => v.alive && !untargetableInBetting(v) && !v.statuses.some(s => s.def.banish);
/** 唯一效果: only the first living Jinmenju of a side plants flowers. */
const isPlanter = (battle: any, k: Entity): boolean =>
  (battle.teams[k.teamId].members as Entity[]).find(m => m.alive && isJinmenju(m))?.id === k.id;

/** Damage bonus (whole percents) from his DEF exceeding the target's. */
export function defGapPercent(own: number, target: number): number {
  if (!(own > target)) return 0;
  if (!(target > 0)) return JINMENJU.gapCap;
  return Math.min(JINMENJU.gapCap, Math.floor((own / target - 1) * 100 + 1e-9));
}

// ───────────────────────── flowers ─────────────────────────

/** `layers` indirect hits of `ratio` x his DEF on `v`. */
async function flowerHits(battle: any, k: Entity, v: Entity, layers: number, ratio: number): Promise<void> {
  for (let i = 0; i < layers && v.alive && k.alive; i++)
    await dealDamage(battle, { source: k, target: v, base: k.prop("def") * ratio, rate: 1, type: DamageType.INDIRECT, skillTag: FLOWER_TAG });
}

/** Every enemy with flowers loses them all and takes `ratio` x DEF per flower. */
export async function consumeFlowers(battle: any, k: Entity, ratio: number, skill: string): Promise<void> {
  for (const v of foeUnits(battle, k).filter(f => canBeReached(f) && flowersOn(f) > 0)) {
    const layers = flowersOn(v);
    if (!k.alive || !v.alive || !(layers > 0)) continue;
    for (const st of v.statuses.filter(s => s.def.id === FLOWER_ID)) v.expireStatus(st);
    battle.trace.push({ t: "STACKS_CONSUMED", id: v.id, status: FLOWER_ID, name: "灾厄花", from: layers, to: 0, skill });
    await flowerHits(battle, k, v, layers, ratio);
  }
}

/** After an enemy's turn: +1 flower, or 90% DEF per flower when it already has 3. */
async function afterEnemyTurn(battle: any, k: Entity, v: Entity): Promise<void> {
  if (!canBeReached(v) || !isPlanter(battle, k)) return;
  const layers = flowersOn(v);
  if (layers >= JINMENJU.flowerCap) return flowerHits(battle, k, v, layers, JINMENJU.fullFlowerRatio);
  const planted = v.statuses.find(s => s.def.id === FLOWER_ID);
  // Flowers of a fallen Jinmenju of the same side go on stacking under the living one.
  if (planted && planted.sourceId !== k.id) planted.sourceId = k.id;
  await applyContested(battle, k, v, flowerDef(), null, PERSIST, [], { skill: BASIC_NAME, ref: "buff_3172_1", stacks: 1, cap: JINMENJU.flowerCap });
}

async function onTurnEnd(battle: any, k: Entity, ctx: any): Promise<void> {
  const actor: Entity | undefined = ctx?.actor;
  if (!bettingActive() || !actor || !isRealTurn(ctx.type)) return;
  if (actor.id === k.id) await consumeFlowers(battle, k, JINMENJU.turnEndRatio, PASSIVE_NAME);
  else if (actor.teamId !== k.teamId) await afterEnemyTurn(battle, k, actor);
}

function gapBonus(k: Entity, ctx: any): void {
  if (!bettingActive() || ctx?.input?.source?.id !== k.id || ctx.result.ignoresModifiers) return;
  const pct = defGapPercent(k.prop("def"), ctx.input.target.prop("def"));
  if (pct > 0) ctx.result.final *= 1 + pct / 100;
}

function refreshBuff(battle: any, k: Entity, def: StatusDef, turns: number, effects: Array<{ prop: string; value: number; mode: "FIXED" | "ADD_RATE" }>, skill: string): void {
  const duration = turns + (inOwnTurn(battle, k) ? 1 : 0);
  setStackedStatus(k, def, 1, 1, k.id, effects, duration);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: k.id, status: def.id, name: def.name, category: def.category, duration, known: true, skill });
}

function onDispelled(battle: any, k: Entity, ctx: any): void {
  if (!bettingActive() || ctx?.status !== FLOWER_ID || ctx.by !== "DISPEL" || !ctx.entity || ctx.entity.teamId === k.teamId) return;
  refreshBuff(battle, k, dispelDefDef(), JINMENJU.dispelTurns, [{ prop: "def", value: JINMENJU.dispelDef, mode: "ADD_RATE" }], PASSIVE_NAME);
}

// ───────────────────────── casts and AI ─────────────────────────

async function castBasic(battle: any, k: Entity, hurt: Entity[], primary?: Entity): Promise<void> {
  const v = primary?.alive && isVictim(k, primary) ? primary : (battle.enemiesOf(k.teamId) as Entity[]).find(f => f.alive);
  if (!v) return;
  if (!hurt.includes(v)) hurt.push(v);
  await battle.withinResolution({ id: "HIT:" + BASIC_NAME + "#1", type: "HIT" },
    () => battle.damage(k, v, k.prop("def") * JINMENJU.basicRatio, DamageType.NORMAL, 1, null));
}

async function castBane(battle: any, k: Entity): Promise<void> {
  const initialDef = Number(k.base?.def ?? 0);
  refreshBuff(battle, k, guardDef(), JINMENJU.guardTurns, [
    { prop: "efr", value: JINMENJU.guardRes, mode: "FIXED" },
    { prop: "def", value: initialDef * JINMENJU.guardDef, mode: "FIXED" },
  ], BANE_NAME);
  await consumeFlowers(battle, k, JINMENJU.castRatio, BANE_NAME);
}

function damageHook(x: any): Hook | null {
  if (!bettingActive()) return null;
  if (x?.id === BASIC) return { kind: "JINMENJU317_BASIC", run: (battle, k, hurt, primary) => castBasic(battle, k, hurt, primary) };
  if (x?.id === BANE) return { kind: "JINMENJU317_BANE", run: (battle, k) => castBane(battle, k) };
  return null;
}

function ruleSkill(battle: any, k: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isJinmenju(k)) return null;
  const basic = skillById(k, BASIC), bane = skillById(k, BANE), cost = costOf(bane);
  const hasFlower = foeUnits(battle, k).some(v => v.alive && canBeReached(v) && flowersOn(v) > 0);
  if (hasFlower && (!(cost > 0) || battle.teams[k.teamId].orbs.canPay(cost))) return { skill: bane, rule: "人面树: 敌方带有灾厄花 → 祸根" };
  return basic ? { skill: basic, rule: hasFlower ? "人面树: 鬼火不足 → 神木" : "人面树: 敌方不带有灾厄花 → 神木" } : null;
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isJinmenju);
  if (units.length) installTurnTracker(battle);
  return units.map(k => {
    const reg = (what: string, code: string, fn: (ctx: any) => Promise<void> | void) =>
      registerOwnerHandler(battle, "betting:317:" + what + ":" + k.id, k.id, code, fn, "ALL");
    reg("turn-end", EV.TURN_END, ctx => onTurnEnd(battle, k, ctx));
    reg("def-gap", EV.BEFORE_DAMAGE, ctx => gapBonus(k, ctx));
    reg("dispelled", EV.STATUS_REMOVE, ctx => onDispelled(battle, k, ctx));
    return { entityId: k.id, mechanic: "Calamity Flower: +1 after each enemy turn (max 3, then 90% DEF per flower), all consumed at his turn end (105% DEF each) or by 祸根 (248% each); +1% damage per 1% DEF gap (max 100%); flower dispelled => +5% DEF 2 turns" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "317_02": { note: "灾厄花: runs in betting-jinmenju317.ts (compiled ATK-based slot and inert 3172_1 of the never-cast passive removed)", patch: { damage: [], statusRefConditionOnly: [0] } },
    "317_03": { note: "祸根: Bane's Protection and the per-flower hits run in betting-jinmenju317.ts (compiled one 248% ATK hit on the target and an inert 3172_1 without flowers)", patch: { statusRefConditionOnly: [0, 1] } },
  }),
  damageHook,
  ruleSkill,
  install,
};
