// compile/betting-ame-onna224.ts — 雨女 (R 224, Ame Onna) at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 224_01..224_03 (+ upgrade lines), buff 2243_1 泪之绊, tips_1 解除 / tips_3 控制效果 / tips_8 驱散;
// data/kb/ai.json row 224 (duel note: empty); vdlonmyoji hero/224 (user-trusted): same text. onmyojicltl.wordpress.com (page of
// 2025-12-10): same numbers; it counts 霜冻 (Frost) among the controls that 解除 takes off.
// Before this module: 净化之雨 did nothing; 天之泪 dispelled EVERY debuff of the allies and EVERY buff of the enemies (limits of 4 and
// 2 lost), marks included, slowed only the first enemy by 10, and removed no control from the chosen ally, nor +80% effect RES.
//   泪珠 (224_01) · 125% ATK (L5, compiled and kept).
//   净化之雨 (224_02, passive, sealed by passive suppression) · own turn start: removes all controls (undispellable ones too), dispels all
//        debuff states, so Ame Onna acts normally. A debuff state or control lands: +40 SPD for 1 turn, once until the own turn starts.
//   天之泪 (224_03, 2 onibi) · the chosen ally: all controls removed, +80% effect RES for 1 turn (L2). Every ally: up to 4 debuff
//        states / controls dispelled. Every enemy: 2 buff states dispelled (L3), then 100% base chance (contested) of 泪之绊:
//        -20 SPD (L4) for 2 turns.
// AI: compiled KB rows kept: 天之泪 whenever affordable, else 泪珠 on an enemy below 20% HP first. No source says which ally is chosen:
//        the one with the most undispellable controls, then the most controls, else the engine default (first other ally).
// Readings (unverified — listed in the coverage note):
//   · Order as written: the removal on the chosen ally comes first and does not use up its 4 dispels. Controls are dispelled first,
//     then the oldest debuff; enemy buffs in the order they were gained. "状态" = states: marks (印记) are never dispelled.
//   · Dispels are not contested by effect RES. Ame Onna and allied summons are among "全体友方".
//   · Turns are the bearer's; an effect landing in the bearer's own turn gets that turn on top. A new cast refreshes, never adds up.
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { ActiveStatus, StatusDef } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  applyContested, bettingActive, clearControls, controlsOn, isControlDef, isSummonUnit, markDef, noteValue, registerOwnerHandler,
  setNote, skillById, targetableFoes,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const AME_ONNA = Object.freeze({
  haste: 40, hasteTurns: 1, allyDispels: 4, foeDispels: 2, res: 0.8, resTurns: 1, slowP: 1, slow: -20, slowTurns: 2,
});
export const HASTE_ID = "bet:224_haste", RES_ID = "bet:224_res", BOND_ID = "bet:2243_1";
const PASSIVE_ID = "224_02", TEARS_ID = "224_03", RAIN = "净化之雨", TEARS = "天之泪";
/** The +40 SPD already came since the last own turn start. */
const N_USED = "ameonna224:haste=";

const hasteDef = (): StatusDef => markDef({ id: HASTE_ID, name: "净化之雨·加速", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "受到减益状态或控制效果时，提升40点速度，持续1回合。" }, StatusBook);
const resDef = (): StatusDef => markDef({ id: RES_ID, name: "天之泪·效果抵抗", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "天之泪 L2：提升80%效果抵抗，持续1回合。" }, StatusBook);
const bondDef = (): StatusDef => markDef({ id: BOND_ID, name: "泪之绊", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】减速-20点（L4）。" }, StatusBook);

export const isAmeOnna = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE_ID) && !!skillById(e, TEARS_ID);

const turnsOn = (battle: any, e: Entity, n: number): number => n + (inOwnTurn(battle, e) ? 1 : 0);
const isDebuffState = (d: StatusDef): boolean => d.category === StatusCategory.DEBUFF_STATE || isControlDef(d);
const isBuffState = (d: StatusDef): boolean => d.category === StatusCategory.BUFF_STATE;

function dropOwn(e: Entity, id: string, src: number): void {
  for (const st of e.statuses.filter(s => s.def.id === id && s.sourceId === src)) e.expireStatus(st);
}

/** A buff of the kit: a new one replaces the old one. */
function giveBuff(battle: any, k: Entity, e: Entity, def: StatusDef, turns: number, prop: string, value: number, skill: string): void {
  dropOwn(e, def.id, k.id);
  const duration = turnsOn(battle, e, turns);
  e.addStatus(def, k.id, 1, duration, [{ prop, value, mode: "FIXED" }], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: e.id, status: def.id, name: def.name, category: def.category, duration, ref: def.id, known: true, skill });
}

/** Dispels the statuses in `list` (already chosen and ordered) from `e`. */
function dispelAll(battle: any, k: Entity, e: Entity, list: readonly ActiveStatus[], side: "ALLY" | "ENEMY", skill: string): void {
  for (const st of list) {
    if (!st.def.dispellable || !e.expireStatus(st)) continue;
    const what = side === "ENEMY" ? "BUFF" : isControlDef(st.def) ? "CONTROL" : "DEBUFF";
    const row = { status: st.def.id, name: st.def.name, by: "DISPEL", side, what, src: k.id, skill };
    battle.trace.push({ t: "STATUS_REMOVE", id: e.id, ...row });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: e, ...row }, e.id, e.teamId);
  }
}

/** Dispellable debuff states and controls: controls first, then the oldest. */
function debuffsOf(e: Entity): ActiveStatus[] {
  const all = e.statuses.filter(s => s.def.dispellable && isDebuffState(s.def));
  return [...all.filter(s => isControlDef(s.def)), ...all.filter(s => !isControlDef(s.def))];
}

// ───────────────────────── 净化之雨 ─────────────────────────

const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;

function onTurnStart(battle: any, k: Entity, ctx: any): void {
  if (ctx?.actor !== k || !isRealTurn(ctx.type)) return;
  setNote(k, N_USED, null);
  clearControls(battle, k, k, RAIN);
  dispelAll(battle, k, k, debuffsOf(k), "ALLY", RAIN);
}

function onStatusAdd(battle: any, k: Entity, ctx: any): void {
  if (ctx?.entity !== k || !k.alive || noteValue(k, N_USED) !== null) return;
  // The status may be gone again by now (queued event): the book still knows it.
  const def = k.statuses.find(s => s.def.id === ctx.status)?.def ?? StatusBook.get(String(ctx.status ?? ""));
  if (!def || !isDebuffState(def)) return;
  setNote(k, N_USED, 1);
  giveBuff(battle, k, k, hasteDef(), AME_ONNA.hasteTurns, "spd", AME_ONNA.haste, RAIN);
}

// ───────────────────────── 天之泪 ─────────────────────────

async function slow(battle: any, k: Entity, v: Entity): Promise<void> {
  const old = v.statuses.find(s => s.def.id === BOND_ID && s.sourceId === k.id);
  // addStatus on a running one refreshes its turns; its -20 must not be added a second time.
  await applyContested(battle, k, v, bondDef(), AME_ONNA.slowP, turnsOn(battle, v, AME_ONNA.slowTurns),
    old ? [] : [{ prop: "spd", value: AME_ONNA.slow, mode: "FIXED" }], { skill: TEARS, ref: "buff_2243_1" });
}

async function tears(battle: any, k: Entity, chosen: Entity | undefined): Promise<void> {
  if (chosen?.alive && chosen.teamId === k.teamId) {
    clearControls(battle, chosen, k, TEARS);
    giveBuff(battle, k, chosen, resDef(), AME_ONNA.resTurns, "efr", AME_ONNA.res, TEARS);
  }
  for (const a of battle.teams[k.teamId].aliveAll() as Entity[]) dispelAll(battle, k, a, debuffsOf(a).slice(0, AME_ONNA.allyDispels), "ALLY", TEARS);
  const foes = targetableFoes(battle, k);
  for (const v of foes) {
    dispelAll(battle, k, v, v.statuses.filter(s => s.def.dispellable && isBuffState(s.def)).slice(0, AME_ONNA.foeDispels), "ENEMY", TEARS);
  }
  for (const v of foes) if (v.alive) await slow(battle, k, v);
}

async function afterCast(battle: any, k: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || x?.id !== TEARS_ID || !isAmeOnna(k)) return false;
  await tears(battle, k, target);
  return true;
}

/** Undispellable controls weigh most: only the choice of 天之泪 takes them off. Null = the engine default. */
function target(k: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== TEARS_ID || !isAmeOnna(k)) return null;
  const score = (e: Entity): readonly [number, number] =>
    [controlsOn(e).filter(s => !s.def.dispellable).length, controlsOn(e).length];
  const controlled = cands.filter(e => e.alive && e.teamId === k.teamId && controlsOn(e).length > 0);
  if (!controlled.length) return null;
  const best = controlled.reduce((a, b) => {
    const [ha, na] = score(a), [hb, nb] = score(b);
    return hb > ha || (hb === ha && nb > na) ? b : a;
  });
  return { target: best, rule: "雨女: 天之泪选择带有控制效果的友方（无法驱散的控制优先）" };
}

function install(battle: any, entities: Entity[]): Installed {
  const units = bettingActive() ? entities.filter(isAmeOnna) : [];
  if (!units.length) return [];
  installTurnTracker(battle);
  return units.map(k => {
    registerOwnerHandler(battle, "betting:224:turn:" + k.id, k.id, EV.TURN_START, ctx => onTurnStart(battle, k, ctx));
    registerOwnerHandler(battle, "betting:224:haste:" + k.id, k.id, EV.STATUS_ADD, ctx => onStatusAdd(battle, k, ctx));
    return { entityId: k.id, mechanic: "净化之雨: own turn start cleanse, +40 SPD on a debuff / control (once per window) · 天之泪: chosen ally freed of all controls and +80% effect RES, 4 dispels per ally, 2 buffs per enemy, -20 SPD 2 turns" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [PASSIVE_ID]: { note: "净化之雨: the cleanse and the SPD run in betting-ame-onna224.ts", patch: { purge: [] } },
    [TEARS_ID]: { note: "天之泪: removal, dispel limits, 泪之绊 -20 on every enemy and the effect RES run in betting-ame-onna224.ts", patch: { purge: [], statusRefConditionOnly: [0] } },
  }),
  afterCast,
  target,
  install,
};
