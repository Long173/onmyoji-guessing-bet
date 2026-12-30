// compile/betting-kikyo319.ts — 桔梗 (collab SSR 319, Global "Kikyo") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 319_01..319_03 (+ upgrade lines), buffs 3192_1 灵魂结界 / 3193_1 破魔 / 3194_1
// 四魂封印, tips 17 (无法动作); vdlonmyoji hero 319 (awakened 灵魂结界: "被击破时，提升30%攻击，持续1回合", missing in the KB);
// KB AI row 319; duiyi.json (AI "——", note "和白狼类似").
// Before this module the shield never appeared, 破魔 blocked nothing (it was rolled twice and had no damage bonus) and
// 四魂封印 did not exist.
//   灵力迸发 (319_01) · 100% ATK (L5), 100% chance (L5) to dispel 1 buff: compiled, kept.
//   灵魂结界 (319_02, passive) · after each of her own turns, unless Unable to Take Actions: barrier of 100% ATK. The hit that
//        breaks it is absorbed whole, excess included. Broken: +30% ATK for 1 turn (awakened).
//   破魔之箭 (319_03, 3 onibi) · 302% ATK (L4, compiled); +100% damage on a target that already has 破魔; then 100% base chance:
//        破魔 for 2 bearer turns: no buff mark or buff status can be gained. L5: 破魔 dispelled => 四魂封印 on that unit,
//        souls and passives disabled for 2 bearer turns.
//   AI  · KB rows compiled, kept: 破魔之箭 when affordable, else 灵力迸发; both aim at a unit below 10% HP first.
// Readings (unverified — listed in the coverage note):
//   · The +100% belongs to 破魔之箭 only and needs a 破魔 from an earlier cast (text order: damage, then 破魔).
//   · The barrier has no duration; a new one replaces the old one (no accumulation).
//   · 破魔 keeps the buffs already there, but they are not refreshed and gain no stacks. It stops everything labelled
//     【增益】 and the unlabelled dispellable buffs of the kits; neutral marks (【通用】) and internal trackers pass. Plain
//     shields without a mark are no 增益印记 and pass.
//   · 四魂封印 has no written chance: contested by effect RES like every such debuff in betting mode. It is a rule of the 破魔
//     itself: it works even when Kikyo is already defeated. 解除 / expiry of 破魔 is not a dispel.
//   · The ATK buff is refreshed, not stacked. Passive suppression stops new barriers and the ATK buff, not a standing barrier.
// Not modelled: a kit that raises the stacks of a buff it already holds without Entity.addStatus is not stopped by 破魔.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import type { ActiveStatus, StatusDef } from "../kernel/status.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  applyContested, bettingActive, ensureGlobalHandler, entityById, isSummonUnit, markDef, noteValue, registerOwnerHandler,
  setNote, setStackedStatus, skillById,
} from "./betting-shared.ts";
import { currentSkillOf, inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { castRecordOf } from "./cast-record.ts";

export const KIKYO = Object.freeze({
  barrierAtk: 1, brokenAtk: 0.3, brokenTurns: 1,
  exorcismChance: 1, exorcismTurns: 2, exorcismBonus: 1, sealTurns: 2,
});
const PASSIVE = "319_02", ARROW = "319_03";
const PASSIVE_NAME = "灵魂结界", ARROW_NAME = "破魔之箭";
/** Own ids: the KB defs 3193_1 / 3194_1 count down on the source's turns. */
export const EXORCISM_ID = "bet:3193_1", SEAL_ID = "bet:3194_1", BROKEN_ID = "bet:319_broken";
const BARRIER_TAG = "bet319barrier";
/** Note on Kikyo: id of her standing barrier. */
const N_BARRIER = "bet319:barrier:";

const exorcismDef = (): StatusDef => markDef({ id: EXORCISM_ID, name: "破魔", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】无法获得增益印记或状态。" }, StatusBook);
const sealDef = (): StatusDef => markDef({ id: SEAL_ID, name: "四魂封印", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, suppressSoul: true, suppressPassive: true,
  desc: "【减益、状态】式神所配戴御魂效果失效，式神被动技能失效。" }, StatusBook);
const brokenDef = (): StatusDef => markDef({ id: BROKEN_ID, name: "灵魂结界·击破", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】灵魂结界被击破：提升30%攻击，持续1回合。" }, StatusBook);

export const isKikyo = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE) && !!skillById(e, ARROW);
export const isExorcised = (e: Entity): boolean => e.statuses.some(s => s.def.id === EXORCISM_ID);
/** `turns` turns of the bearer; the turn it is in right now does not count. */
const bearerTurns = (battle: any, e: Entity, turns: number): number => turns + (inOwnTurn(battle, e) ? 1 : 0);

// ───────────────────────── 破魔 ─────────────────────────

/** 增益印记 / 增益状态: labelled so in its text, or an unlabelled buff its kit declares dispellable. */
export function isGainedBuff(def: StatusDef): boolean {
  if (!String(def.category).startsWith("BUFF")) return false;
  const desc = String(def.desc ?? "").trimStart();
  return desc.startsWith("【") ? desc.startsWith("【增益") : def.dispellable;
}

const guarded = new WeakSet<Entity>();
/** Every way to gain a status goes through Entity.addStatus: 破魔 stops buffs there, before they have any effect. */
export function guardBuffs(battle: any, e: Entity): void {
  if (guarded.has(e)) return;
  guarded.add(e);
  const add = e.addStatus.bind(e);
  e.addStatus = (def, sourceId, stacks = 1, duration = 1, effects = [], cap = null): ActiveStatus => {
    if (!bettingActive() || !isExorcised(e) || !isGainedBuff(def)) return add(def, sourceId, stacks, duration, effects, cap);
    battle.trace.push({ t: "STATUS_BLOCKED", id: e.id, src: sourceId, status: def.id, name: def.name, by: EXORCISM_ID, reason: "破魔" });
    // Callers may read the returned status: the one already there (unchanged), else one attached to nobody.
    return e.statuses.find(s => s.def.id === def.id && s.sourceId === sourceId)
      ?? { def, sourceId, stacks, cap, remaining: duration, effects: [], tag: "blocked:" + def.id };
  };
}

async function exorcise(battle: any, k: Entity, target: Entity | undefined): Promise<void> {
  const record = castRecordOf(k, ARROW_NAME);
  if (record?.fellBack) return;
  const v = target ?? entityById(battle, record?.targetId ?? null);
  if (!v?.alive || v.teamId === k.teamId) return;
  guardBuffs(battle, v);
  await applyContested(battle, k, v, exorcismDef(), KIKYO.exorcismChance, bearerTurns(battle, v, KIKYO.exorcismTurns), [],
    { skill: ARROW_NAME, ref: "buff_3193_1" });
}

function arrowBonus(battle: any, k: Entity, ctx: any): void {
  const input = ctx?.input;
  if (!bettingActive() || input?.source?.id !== k.id || input.type !== DamageType.NORMAL) return;
  if (!isExorcised(input.target) || currentSkillOf(battle, k)?.ir?.id !== ARROW) return;
  if (castRecordOf(k, ARROW_NAME)?.fellBack) return;   // onibi short: this is the basic attack
  ctx.result.final *= 1 + KIKYO.exorcismBonus;
}

/** L5: a dispelled 破魔 turns into 四魂封印. */
async function onDispelled(battle: any, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.entity;
  if (!bettingActive() || ctx?.status !== EXORCISM_ID || ctx.by !== "DISPEL" || !v?.alive) return;
  const k = (battle.teams[1 - v.teamId].members as Entity[]).find(isKikyo);
  if (!k) return;
  await applyContested(battle, k, v, sealDef(), null, bearerTurns(battle, v, KIKYO.sealTurns), [], { skill: ARROW_NAME, ref: "buff_3194_1" });
}

// ───────────────────────── 灵魂结界 ─────────────────────────

const noted = (k: Entity): any => {
  const id = noteValue(k, N_BARRIER);
  return id === null ? null : ((k.shields ?? []) as any[]).find(s => s.id === id) ?? null;
};
export const barrierOf = (k: Entity): any => { const sh = noted(k); return sh && !sh.broken ? sh : null; };

function raiseBarrier(battle: any, k: Entity, ctx: any): void {
  if (!bettingActive() || !k.alive || ctx?.actor?.id !== k.id) return;
  if (ctx.type !== TurnType.NORMAL && ctx.type !== TurnType.NEW_TURN) return;
  if (isActionPrevented(k.statusDefs()) || isExorcised(k)) return;
  const old = barrierOf(k);
  if (old) old.broken = true;   // replaced, not broken by an attack
  const value = k.prop("atk") * KIKYO.barrierAtk;
  const sh = k.addShield({ value, sourceId: k.id, dispellable: true, tag: BARRIER_TAG });
  setNote(k, N_BARRIER, sh.id);
  battle.trace.push({ t: "SHIELD_APPLY", src: k.id, dst: k.id, value: GameMath.display(value), base: "atk", ratio: KIKYO.barrierAtk * 100, skill: PASSIVE_NAME });
}

/** What reaches the barrier once the shields in front of it took their part (same order and caps as Entity.mutateHp). */
function reachingBarrier(k: Entity, barrier: any, damage: number): number {
  let left = damage;
  for (const sh of k.shields as any[]) {
    if (sh === barrier) break;
    if (sh.broken) continue;
    const cap = sh.perHitRatio !== undefined ? damage * sh.perHitRatio : Number.POSITIVE_INFINITY;
    left -= Math.min(sh.value, left, cap);
  }
  return left;
}

/** EV.DAMAGE = the hit is landing (immunity already checked), HP not touched yet: the barrier takes the excess too. */
function absorbExcess(k: Entity, ctx: any): void {
  if (!bettingActive() || ctx?.input?.target?.id !== k.id) return;
  const sh = barrierOf(k);
  if (!sh) return;
  const reaching = reachingBarrier(k, sh, ctx.result.final);
  if (reaching > sh.value) sh.value = reaching;
}

function onBarrierBroken(battle: any, k: Entity, ctx: any): void {
  if (!bettingActive() || ctx?.target?.id !== k.id || !noted(k)?.broken) return;
  setNote(k, N_BARRIER, null);
  if (!k.alive || isExorcised(k)) return;
  const duration = bearerTurns(battle, k, KIKYO.brokenTurns);
  const def = brokenDef();
  setStackedStatus(k, def, 1, 1, k.id, [{ prop: "atk", value: KIKYO.brokenAtk, mode: "ADD_RATE" }], duration);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: k.id, status: def.id, name: def.name, category: def.category, duration, known: true, skill: PASSIVE_NAME });
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isKikyo);
  if (!units.length) return [];
  installTurnTracker(battle);
  // A restored battle brings its statuses back without the guard.
  for (const e of entities) if (isExorcised(e)) guardBuffs(battle, e);
  ensureGlobalHandler(battle, "betting:319:dispelled", EV.STATUS_REMOVE, ctx => onDispelled(battle, ctx));
  return units.map(k => {
    const reg = (what: string, code: string, fn: (ctx: any) => void, passive: boolean) =>
      registerOwnerHandler(battle, "betting:319:" + what + ":" + k.id, k.id, code, fn, "ALL", { passive });
    reg("barrier", EV.TURN_END, ctx => raiseBarrier(battle, k, ctx), true);
    reg("barrier-excess", EV.DAMAGE, ctx => absorbExcess(k, ctx), false);
    reg("barrier-broken", EV.SHIELD_BREAK, ctx => onBarrierBroken(battle, k, ctx), true);
    reg("arrow-bonus", EV.BEFORE_DAMAGE, ctx => arrowBonus(battle, k, ctx), false);
    return { entityId: k.id, mechanic: "灵魂结界: barrier of 100% ATK after her turn, absorbs the excess of the breaking hit, broken => +30% ATK 1 turn · 破魔之箭: +100% on 破魔, 破魔 2 turns (no buffs gained), dispelled => 四魂封印 2 turns" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [PASSIVE]: { note: "灵魂结界: the barrier runs in betting-kikyo319.ts (compiled shield slot and status reference of a passive that was never cast removed)", patch: { shield: [], statusRefConditionOnly: [0] } },
    [ARROW]: { note: "破魔之箭: 破魔 (rolled once, bearer turns), its +100% and 四魂封印 run in betting-kikyo319.ts", patch: { statusRefConditionOnly: [0, 1] } },
  }),
  afterCast: async (battle, self, x, target) => {
    if (!bettingActive() || x?.id !== ARROW || !isKikyo(self)) return false;
    await exorcise(battle, self, target);
    return true;
  },
  install,
};
