// compile/betting-hoshiguma578.ts — 神酿星熊童子 (SP 578, Global "Ambrosial Hoshiguma Doji") at max skill level. MAX (betting) only.
// Not 星熊童子 342 (betting-hoshiguma.ts).
//
// Sources: data/kb 578_01..578_03 (+ upgrade lines), buff 5784_1 豪胆, tips_2 / tips_3 / tips_11 / tips_103 混乱 / tips_105 封印,
// KB AI row 578; vdlonmyoji hero data (same text, no awakened line, no extra sub-skill).
// Before this module: the basic never confused, 宾主尽欢 only removed every debuff of the team, 饮过三巡 lasted 2 turns of anybody,
// put a SOURCE_TURN Confusion without effect hit / RES on everybody (herself too) and was never cast (KB "没buff" did not compile).
//   小醉怡情 (578_01) · 120% ATK (compiled), then 40% base chance to Confuse the target for 1 turn (L5).
//   宾主尽欢 (578_02, 2 onibi) · every ally: 1 debuff dispelled (controls first) + 豪胆 for 2 turns (L5); the target: 100% base
//        chance of 封印 (souls off) for 2 turns (L2), 2 buffs dispelled (L3); then the highest-ATK other non-summon ally basic-attacks
//        it, then the highest-ATK Confused non-summon enemy too (L4).
//   饮过三巡 (578_03, 3 onibi, tips_11: one barrier per side) · barrier for 2 of her turns, opened for free at battle start (L5).
//        She is immune to Confusion meanwhile. Every non-summon unit of both sides: 40% base chance of Confusion at the end of its
//        turn, at most 3 per unit until her next turn. In the barrier, Confusion from any source: on an ally => 30% less damage
//        taken for 2 turns (L2), removed from an ally => +25% action bar, once per ally until her next turn (L3); on an enemy =>
//        -40 points crit damage for 2 turns (L4).
//   豪胆 (5784_1, buff mark) · used up when its bearer is Confused: that Confusion is dispelled at once.
//   AI (hand-written) · no barrier => 饮过三巡; barrier up => 宾主尽欢; not affordable => 小醉怡情. KB target rows compiled, kept.
// Readings (unverified, listed in the coverage note):
//   · "所有…目标在回合结束时" = each unit at the end of its OWN turn; the limit of 3 counts Confusions that landed.
//   · Barrier turns are her own (a cast in her turn does not count that turn); it closes when she dies.
//   · No duration written for Confusion = 1 turn. The enemy crit-damage debuff has no chance written (effect RES contest only).
//   · "移除" (L3) = dispelled / removed by an effect; Confusion that simply runs out gives no action bar.
//   · 宾主尽欢: a unit that cannot act, or is disarmed, is not driven: the next highest ATK is. A Confused target does not hit itself.
//   · KB AI has a target row for 宾主尽欢 but no cast row: cast whenever the barrier is up and 2 onibi are there.
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { createField, clearField, fieldsOf } from "../kernel/field.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, applyContested, shiftBar,
  noteValue, setNote, isControlDef, isDebuffOrControl, untargetableInBetting, atkForTargeting,
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";
import { DISARM_ID } from "./betting-disarm.ts";
import { CONFUSE_ID } from "./betting-confusion.ts";

export const AMBROSIAL = Object.freeze({
  basicConfuse: 0.4, confuseTurns: 1,
  allyDispels: 1, boldTurns: 2, seal: 1, sealTurns: 2, foeDispels: 2,
  barrierTurns: 2, fieldConfuse: 0.4, fieldCap: 3,
  cut: 0.3, cutTurns: 2, bar: 0.25, critDown: 0.4, critTurns: 2,
});
export { CONFUSE_ID };
export const BOLD_ID = "bet:5784_1", SEAL_ID = "bet:578_seal", CUT_ID = "bet:578_cut", CRIT_ID = "bet:578_crit";
export const BARRIER_NAME = "神饮之宴结界";
const BASIC = "小醉怡情", FEAST = "宾主尽欢", ROUNDS = "饮过三巡", BOLD = "豪胆";

const boldDef = () => markDef({ id: BOLD_ID, name: BOLD, category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  desc: "【增益、印记】被施加混乱时消耗并立即驱散。" }, StatusBook);
const sealDef = () => markDef({ id: SEAL_ID, name: "封印", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  suppressSoul: true, dispellable: true, removable: true, desc: "宾主尽欢：式神所配戴御魂效果失效，持续2回合。" }, StatusBook);
const cutDef = () => markDef({ id: CUT_ID, name: ROUNDS + "·减伤", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "神饮之宴结界：被施加混乱时，提升30%减伤，持续2回合。" }, StatusBook);
const critDef = () => markDef({ id: CRIT_ID, name: ROUNDS + "·暴伤降低", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "神饮之宴结界：被施加混乱时，降低40%暴击伤害，持续2回合。" }, StatusBook);

export const isAmbrosial = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "578_02") && !!skillById(e, "578_03");
export const isConfused = (e: Entity): boolean => e.hasStatus(CONFUSE_ID);
const realTurn = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";
/** `n` turns of the bearer: the running own turn does not count. */
const bearerTurns = (battle: any, e: Entity, n: number): number => n + (inOwnTurn(battle, e) ? 1 : 0);
const basicOf = (e: Entity): any => e.skills.find((s: any) => Number(s.cost) === 0) ?? null;

// ───────────────────────── 神饮之宴结界 (barrier) ─────────────────────────

const N_ROLLS = "578:confused:", N_BAR = "578:bar:";
const noteKey = (prefix: string, ownerId: number): string => prefix + ownerId + "=";

export const barrierOf = (battle: any, teamId: number): any =>
  fieldsOf(battle).find(f => f.kind === "BARRIER" && f.name === BARRIER_NAME && f.teamId === teamId) ?? null;

export function openBarrier(battle: any, h: Entity): void {
  const old = barrierOf(battle, h.teamId);
  if (old) clearField(battle, old, "REPLACED");
  const st: any = createField(battle, h, {
    kind: "BARRIER", name: BARRIER_NAME, duration: AMBROSIAL.barrierTurns, durationSource: "CLAUSE", auras: [],
    evidence: "创造存在2回合的神饮之宴结界（按神酿星熊童子自身回合计）",
  });
  if (!st) return;
  st.id += ":" + h.teamId;                      // both sides may have one
  st.expiresTurn = Number.MAX_SAFE_INTEGER;     // counted on her own turn ends (tickBarrier)
  st.ownerTurnsLeft = bearerTurns(battle, h, AMBROSIAL.barrierTurns);
}

function tickBarrier(battle: any, h: Entity): void {
  const st = barrierOf(battle, h.teamId);
  if (st && st.ownerId === h.id && --st.ownerTurnsLeft <= 0) clearField(battle, st, "EXPIRED");
}

/** She is immune while her own barrier is up. */
const confusionImmune = (battle: any, e: Entity): boolean => barrierOf(battle, e.teamId)?.ownerId === e.id;

function traceImmune(battle: any, e: Entity, src: number): void {
  battle.trace.push({ t: "IMMUNE", src, dst: e.id, status: CONFUSE_ID, name: "混乱", by: ROUNDS, kind: "CONFUSE", consumed: false, ref: "tips_103", skill: ROUNDS });
}

/** End of a real turn: every barrier may Confuse the unit whose turn ends. */
async function rollField(battle: any, a: Entity): Promise<void> {
  for (const st of fieldsOf(battle).filter(f => f.name === BARRIER_NAME)) {
    const h = (battle.allEntities() as Entity[]).find(e => e.id === st.ownerId);
    if (!h || !a.alive || isSummonUnit(a)) continue;
    if (confusionImmune(battle, a)) { traceImmune(battle, a, h.id); continue; }
    const key = noteKey(N_ROLLS, h.id);
    const landed = Number(noteValue(a, key) ?? 0);
    if (landed >= AMBROSIAL.fieldCap) continue;
    // +1: the statuses of the unit whose turn ends tick right after this event.
    const ok = await applyContested(battle, h, a, bearerTurnControl(CONFUSE_ID), AMBROSIAL.fieldConfuse, AMBROSIAL.confuseTurns + 1, [],
      { skill: ROUNDS, ref: "tips_103", tag: CONFUSE_ID + ":" + ROUNDS + ":" + h.id + ":" + a.id });
    if (ok) setNote(a, key, landed + 1);
  }
}

/** Her turn starts: the per-unit limits of her barrier start again. */
function resetLimits(battle: any, h: Entity): void {
  for (const e of battle.allEntities() as Entity[]) {
    setNote(e, noteKey(N_ROLLS, h.id), null);
    setNote(e, noteKey(N_BAR, h.id), null);
  }
}

// ───────────────────────── Confusion received / removed ─────────────────────────

const ownerOf = (battle: any, teamId: number): Entity | null => {
  const st = barrierOf(battle, teamId);
  return st ? (battle.allEntities() as Entity[]).find(e => e.id === st.ownerId) ?? null : null;
};

async function onConfused(battle: any, e: Entity): Promise<void> {
  if (!e.alive || !isConfused(e)) return;
  if (confusionImmune(battle, e)) {
    for (const st of e.statuses.filter(s => s.def.id === CONFUSE_ID)) if (e.expireStatus(st)) traceImmune(battle, e, st.sourceId);
    return;
  }
  const mine = ownerOf(battle, e.teamId), theirs = ownerOf(battle, 1 - e.teamId);
  if (mine) {
    await applyContested(battle, mine, e, cutDef(), null, bearerTurns(battle, e, AMBROSIAL.cutTurns),
      e.hasStatus(CUT_ID) ? [] : [{ prop: "dmgTakenD", value: -AMBROSIAL.cut, mode: "FIXED" }], { skill: ROUNDS });
  }
  if (theirs) {
    await applyContested(battle, theirs, e, critDef(), null, bearerTurns(battle, e, AMBROSIAL.critTurns),
      e.hasStatus(CRIT_ID) ? [] : [{ prop: "crid", value: -AMBROSIAL.critDown, mode: "FIXED" }], { skill: ROUNDS });
  }
  await useBoldness(battle, e);
}

/** 豪胆: used up, the Confusion is dispelled at once. */
async function useBoldness(battle: any, e: Entity): Promise<void> {
  const bold = e.statuses.find(s => s.def.id === BOLD_ID);
  if (!bold || !e.expireStatus(bold)) return;
  battle.trace.push({ t: "STATUS_EXPIRE", id: e.id, status: BOLD_ID, name: BOLD, reason: "CONSUMED" });
  battle.queueEvent(EV.STATUS_EXPIRE, { battle, entity: e, status: BOLD_ID, name: BOLD, reason: "CONSUMED" }, e.id, e.teamId);
  for (const st of e.statuses.filter(s => s.def.id === CONFUSE_ID && s.def.dispellable)) dispelStatus(battle, e, st, bold.sourceId, "ALLY", "CONTROL", BOLD);
  await battle.drainEvents();   // the removal counts now, not at the end of the next unit's cast
}

/** L3: Confusion removed from an ally inside the barrier. */
function onConfusionRemoved(battle: any, e: Entity): void {
  const h = ownerOf(battle, e.teamId);
  if (!h || !e.alive) return;
  const key = noteKey(N_BAR, h.id);
  if (noteValue(e, key) !== null) return;
  setNote(e, key, 1);
  shiftBar(battle, e, AMBROSIAL.bar, ROUNDS);
}

// ───────────────────────── 宾主尽欢 ─────────────────────────

function dispelStatus(battle: any, e: Entity, st: any, src: number, side: "ALLY" | "ENEMY", what: string, skill: string): void {
  if (!e.expireStatus(st)) return;
  const info = { status: st.def.id, name: st.def.name, by: "DISPEL", side, what, src, skill };
  battle.trace.push({ t: "STATUS_REMOVE", id: e.id, ...info });
  battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: e, ...info }, e.id, e.teamId);
}

function treatAllies(battle: any, h: Entity): void {
  for (const a of (battle.teams[h.teamId].aliveAll() as Entity[]).filter(e => !untargetableInBetting(e))) {
    const bad = a.statuses.filter(s => isDebuffOrControl(s.def) && s.def.dispellable);
    const picks = [...bad.filter(s => isControlDef(s.def)), ...bad.filter(s => !isControlDef(s.def))].slice(0, AMBROSIAL.allyDispels);
    for (const st of picks) dispelStatus(battle, a, st, h.id, "ALLY", isControlDef(st.def) ? "CONTROL" : "DEBUFF", FEAST);
    const turns = bearerTurns(battle, a, AMBROSIAL.boldTurns);
    const st = a.addStatus(boldDef(), h.id, 1, turns, [], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: h.id, dst: a.id, status: BOLD_ID, name: BOLD, category: st.def.category, duration: turns, known: true, skill: FEAST, ref: "buff_5784_1" });
  }
}

/** Highest-ATK living non-summon unit of a side that can basic-attack `v`. */
function strongestAttacker(battle: any, teamId: number, v: Entity, accepts: (e: Entity) => boolean): Entity | null {
  const pool = (battle.teams[teamId].members as Entity[]).filter(e => e.alive && e.id !== v.id && !isSummonUnit(e) && !untargetableInBetting(e)
    && !isActionPrevented(e.statusDefs()) && !e.hasStatus(DISARM_ID) && !!basicOf(e) && accepts(e));
  return pool.reduce<Entity | null>((best, e) => (!best || atkForTargeting(e) > atkForTargeting(best) ? e : best), null);
}

async function drive(battle: any, h: Entity, attacker: Entity | null, v: Entity): Promise<void> {
  if (!attacker || !v.alive || !h.alive) return;
  battle.trace.push({ t: "CHALLENGE", src: h.id, actor: attacker.id, target: v.id, skill: FEAST });
  await battle.runPseudoTurn(attacker, TurnType.PSEUDO_TURN, { skill: basicOf(attacker), target: v });
}

async function feast(battle: any, h: Entity, v: Entity | undefined): Promise<void> {
  treatAllies(battle, h);
  if (!v?.alive || v.teamId === h.teamId) return;
  await applyContested(battle, h, v, sealDef(), AMBROSIAL.seal, bearerTurns(battle, v, AMBROSIAL.sealTurns), [], { skill: FEAST, ref: "tips_105" });
  const buffs = v.statuses.filter(s => String(s.def.category).startsWith("BUFF") && s.def.dispellable).slice(0, AMBROSIAL.foeDispels);
  for (const st of buffs) dispelStatus(battle, v, st, h.id, "ENEMY", "BUFF", FEAST);
  await drive(battle, h, strongestAttacker(battle, h.teamId, v, e => e.id !== h.id), v);
  await drive(battle, h, strongestAttacker(battle, v.teamId, v, isConfused), v);
}

// ───────────────────────── hooks ─────────────────────────

async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || !isAmbrosial(self)) return false;
  if (x?.id === "578_01") {
    if (target?.alive) await applyContested(battle, self, target, bearerTurnControl(CONFUSE_ID), AMBROSIAL.basicConfuse,
      bearerTurns(battle, target, AMBROSIAL.confuseTurns), [], { skill: BASIC, ref: "tips_103" });
    return true;
  }
  if (x?.id === "578_02") { await feast(battle, self, target); return true; }
  if (x?.id === "578_03") { openBarrier(battle, self); return true; }
  return false;
}

function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isAmbrosial(self)) return null;
  const orbs = battle.teams[self.teamId].orbs;
  const up = !!barrierOf(battle, self.teamId);
  const sk = skillById(self, up ? "578_02" : "578_03");
  const cost = costOf(sk);
  if (!(cost > 0) || orbs.canPay(cost)) return { skill: sk, rule: up ? "神酿星熊童子: 结界中 → 宾主尽欢" : "神酿星熊童子: 无结界 → 饮过三巡 (KB AI: 没buff)" };
  return { skill: skillById(self, "578_01"), rule: "神酿星熊童子: 鬼火不足 → 小醉怡情" };
}

function installGlobals(battle: any): void {
  ensureGlobalHandler(battle, "betting:578:confused", EV.STATUS_ADD, (ctx: any) =>
    (ctx?.status === CONFUSE_ID && ctx.entity ? onConfused(battle, ctx.entity) : undefined));
  ensureGlobalHandler(battle, "betting:578:removed", EV.STATUS_REMOVE, (ctx: any) => {
    if (ctx?.status === CONFUSE_ID && ctx.entity) onConfusionRemoved(battle, ctx.entity);
  });
  ensureGlobalHandler(battle, "betting:578:turn-end", EV.TURN_END, async (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (!a || !realTurn(ctx)) return;
    await rollField(battle, a);
    if (isAmbrosial(a)) tickBarrier(battle, a);
  });
  ensureGlobalHandler(battle, "betting:578:death", EV.DEATH, (ctx: any) => {
    const h: Entity | undefined = ctx?.target;
    if (!h || h.alive || !isAmbrosial(h)) return;
    const st = barrierOf(battle, h.teamId);
    if (st && st.ownerId === h.id) clearField(battle, st, "OWNER_DEAD");
  });
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isAmbrosial);
  if (!units.length) return [];
  boldDef(); sealDef(); cutDef(); critDef();
  installTurnTracker(battle);
  installGlobals(battle);
  return units.map(h => {
    const own = { passive: false };
    registerOwnerHandler(battle, "betting:578:upper-hand:" + h.id, h.id, EV.BATTLE_START, () => {
      if (!barrierOf(battle, h.teamId)) openBarrier(battle, h);   // tips_11: one per side
    }, "SELF", own);
    registerOwnerHandler(battle, "betting:578:limits:" + h.id, h.id, EV.TURN_START, (ctx: any) => { if (realTurn(ctx)) resetLimits(battle, h); }, "SELF", own);
    return { entityId: h.id, mechanic: "小醉怡情: 40% Confusion · 宾主尽欢: allies dispel 1 + 豪胆, target 封印 + 2 buffs dispelled, basic attacks of the strongest ally and Confused enemy · 饮过三巡 (free at battle start): barrier, 40% Confusion at every unit's turn end, Confused allies -30% damage taken / +25% bar when removed, Confused enemies -40% crit damage" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "578_02": { note: "宾主尽欢: run in afterCast (the compiled purge removed every debuff); aimed at an enemy", patch: { purge: [], targeting: ["敌方目标"] } },
    "578_03": { note: "饮过三巡: the barrier is opened by the kit (the compiled one counted anybody's turns and Confused without a contest)", patch: { field: null } },
  }),
  afterCast,
  ruleSkill,
  install,
};
