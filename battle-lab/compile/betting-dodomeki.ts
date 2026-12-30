// compile/betting-dodomeki.ts — 百目鬼 (SR 293, Global "Dodomeki") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.json 293_01..293_03 (+ upgrade lines), buff 2933_1 凝视状态 (Gaze State), tips_2 基础概率;
// data/kb/en-text.json (Global, same meaning); data/kb/ai.json row 293; data/kb/duiyi.json (心得: "the AI uses Evil Light
// by itself, so it is a practical control"); KB extraTags dmgtype 间接伤害 (her damage type is indirect damage — the only
// damage she has besides the basic attack is Evil Light). The Vietnamese translation has no page for her. vdlonmyoji
// hero/293.json (user-trusted) skill 2934 邪光: who deals it, the 8% max-HP part, the 600% cap, the removal of Gaze State.
// Before this module the compiled IR applied nothing useful: Gaze State had no definition (no behaviour), 诅咒之眼
// gained 3 onibi (misparse of Evil Light's cost), Demon Eyes only existed as a compiled counter of the passive runtime
// (off by default, and at 40%: L5 80% skipped) and both KB AI conditions were unresolved (only basic attacks).
//   瞳炎 (293_01) · 120% ATK (compiled). If the target is in Gaze State, the state is extended by 1 turn.
//   鬼眸 (293_02, passive) · each enemy crit damage (any target): 80% (L5) to open one demon eye (GHOST_EYE counter);
//        5 eyes ⇒ free 诅咒之眼 (pseudo turn), then all eyes close. Unable to act / chained pseudo turn ⇒ the eyes stay
//        open and the cast is retried at the next enemy crit. Sealed by passive suppression; stops with her.
//   诅咒之眼 (293_03, 2 onibi: 3, L5 −1) · 100% base chance (effect hit / resist) Gaze State on every enemy for 1 turn
//        (counted on the bearer's turns; 2 when it lands during the bearer's own turn, e.g. a Demon Eyes cast).
//   凝视状态 (Gaze State, dispellable debuff) · all active skills of the bearer are replaced with 「邪光」 Evil Light:
//        in its own turn the bearer, unless unable to act, casts Evil Light: pays 3 onibi and Dodomeki deals to it one
//        indirect hit of 244% (L4) of her ATK + 8% of its max HP per enemy of hers in Gaze State (itself included), at
//        most 600% of her ATK in all; then Gaze State is removed from ALL her enemies. Not enough onibi ⇒ nothing (the
//        action is lost, no removal).
//   AI (KB, hand-written: both conditions were unresolved) · some enemy not in Gaze State and 诅咒之眼 affordable ⇒
//        诅咒之眼; otherwise 瞳炎. Basic-attack target rule (<20% HP first) compiled, kept.
// Readings (unverified — listed in the coverage note):
//   · The 600% cap covers the whole hit ("总共不超过自身攻击600%"), before crit and DEF. Gazed summons count.
//   · Evil Light still happens after she dies (her ATK at that moment).
//   · L5 "消耗鬼火减少1点" lowers 诅咒之眼's own cost (3 → 2); Evil Light stays at 3.
//   · Only the bearer's own turns are replaced: counterattacks / triggered casts of a gazed unit run normally. Evil
//     Light replaces the skill even under Taunt / Silence (its active skills are all Evil Light); a unit unable to act
//     does nothing.
//   · The basic-attack extension adds one bearer turn to the remaining duration (also on a counterattack).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook, isActionPrevented, GHOST_EYE_ID, ghostEyeDef } from "../kernel/status.ts";
import { castTriggeredSkill } from "../kernel/sub-cast.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, entityById,
  untargetableInBetting, applyContested, payOrFallback, setStackedStatus, stacksOn,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const DODOMEKI = Object.freeze({
  eyeP: 80, eyeCap: 5, gazeTurns: 1, extendTurns: 1, gazeP: 100, evilRatio: 244, evilHpRatio: 0.08, evilCapAtk: 6, evilCost: 3,
});
export const GAZE_ID = "2933_1";
export const EVIL_LIGHT = "邪光";
const EVIL_LIGHT_IR_ID = "293_evil";
const EYES_EV = "BET_293_EYES";
const EYES_CLAUSE = "当敌方造成伤害暴击时，百目鬼有80%概率睁开一只鬼眸；当睁开5只鬼眸时，将免消耗施放『[skill_293_03]』，之后闭上所有鬼眸";

export const gazeDef = () => markDef({ id: GAZE_ID, name: "凝视状态", category: StatusCategory.DEBUFF_STATE,
  dispellable: true, removable: true, durationPolicy: "TARGET_TURN",
  desc: "【减益、状态】所有主动技能被替换为邪光。" }, StatusBook);

export const isDodomeki = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "293_02") && !!skillById(e, "293_03");
export const gazeOf = (e: Entity): any => (e?.statuses ?? []).find((s: any) => s.def.id === GAZE_ID) ?? null;
const foesOf = (battle: any, self: Entity): Entity[] =>
  (battle.enemiesOf(self.teamId) as Entity[]).filter(v => v.alive && !untargetableInBetting(v));

// ───────────────────────── Gaze State / Evil Light ─────────────────────────

/** 诅咒之眼: 100% base chance Gaze State on every enemy, 1 bearer turn (2 when it lands in the bearer's own turn). */
async function curseEyes(battle: any, d: Entity, skill: string): Promise<void> {
  for (const v of foesOf(battle, d)) {
    await applyContested(battle, d, v, gazeDef(), DODOMEKI.gazeP, inOwnTurn(battle, v) ? DODOMEKI.gazeTurns + 1 : DODOMEKI.gazeTurns, [],
      { skill, ref: "buff_" + GAZE_ID });
  }
}

/** Living units of the bearer's side (summons included) in Gaze State. */
const gazedUnits = (battle: any, v: Entity): Entity[] => (battle.teams[v.teamId].aliveAll() as Entity[]).filter(e => !!gazeOf(e));

/** Base of one Evil Light hit: 244% ATK + 8% of the target's max HP per gazed enemy, at most 600% ATK in all. */
export const evilLightBase = (atk: number, maxHp: number, gazed: number): number =>
  Math.min(atk * DODOMEKI.evilRatio / 100 + maxHp * DODOMEKI.evilHpRatio * gazed, atk * DODOMEKI.evilCapAtk);

/** Evil Light: 3 onibi, one indirect hit of Dodomeki on the bearer, then Gaze State leaves the whole side; short ⇒ nothing. */
export async function evilLight(battle: any, v: Entity, d: Entity | null): Promise<void> {
  const pool = battle.teams[v.teamId].orbs;
  const sk = evilLightSkill(battle, v);
  battle.trace.push({ t: "SKILL_REPLACED", actor: v.id, skill: "(all active skills)", by: EVIL_LIGHT, reason: "凝视状态" });
  if (!pool.canPay(DODOMEKI.evilCost)) {
    battle.trace.push({ t: "SKILL_FALLBACK", actor: v.id, skill: EVIL_LIGHT, reason: "ORB_SHORT", need: DODOMEKI.evilCost, have: pool.current, fallback: null });
    return;
  }
  battle.trace.push({ t: "SKILL_CAST", actor: v.id, skill: EVIL_LIGHT, cost: DODOMEKI.evilCost, target: v.id, hits: 1 });
  await payOrFallback(battle, v, sk, DODOMEKI.evilCost, v, false);
  const src = d ?? v;
  const base = evilLightBase(src.prop("atk"), v.maxHp, gazedUnits(battle, v).length);
  await battle.withinResolution({ id: "HIT:" + EVIL_LIGHT + "#1", type: "HIT" }, () =>
    battle.damage(src, v, base, DamageType.INDIRECT, 1, null));
  for (const e of gazedUnits(battle, v)) {
    if (!e.expireStatus(gazeOf(e))) continue;
    battle.trace.push({ t: "STATUS_REMOVE", id: e.id, status: GAZE_ID, name: "凝视状态", by: "EVIL_LIGHT", src: src.id, skill: EVIL_LIGHT });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: e, status: GAZE_ID, name: "凝视状态", by: "EVIL_LIGHT", src: src.id, skill: EVIL_LIGHT }, e.id, e.teamId);
  }
}

/** The replacement skill a gazed unit runs in its own turn (not in its skill list: nothing else can pick it). */
function evilLightSkill(battle: any, v: Entity): any {
  return {
    name: EVIL_LIGHT, index: -1, cost: DODOMEKI.evilCost, selectable: false,
    ir: { id: EVIL_LIGHT_IR_ID, name: EVIL_LIGHT, cost: DODOMEKI.evilCost, damage: [] },
    execute: async (b: any, self: Entity) => {
      const st = gazeOf(self);
      await evilLight(b, self, st ? entityById(b, st.sourceId) : null);
    },
  };
}

// ───────────────────────── Demon Eyes ─────────────────────────

export const eyesOf = (d: Entity): number => stacksOn(d, GHOST_EYE_ID, d.id);

/** An enemy crit: 80% to open one eye (5 eyes already open ⇒ no roll, the pending cast is retried). */
function onEnemyCrit(battle: any, d: Entity, src: Entity): void {
  if (eyesOf(d) < DODOMEKI.eyeCap) {
    battle.rng.expect("counter_prob:鬼眸:" + d.id);
    if (!battle.rng.testHit(DODOMEKI.eyeP / 100)) return;
    const prev = eyesOf(d);
    const next = setStackedStatus(d, ghostEyeDef("鬼眸"), prev + 1, DODOMEKI.eyeCap, d.id, []);
    const st: any = d.statuses.find(s => s.def.id === GHOST_EYE_ID);
    battle.trace.push({ t: "STATUS_APPLY", src: d.id, dst: d.id, status: GHOST_EYE_ID, name: "鬼眸", merged: prev > 0, stacks: next,
      threshold: DODOMEKI.eyeCap, ref: GHOST_EYE_ID, tag: st?.tag ?? null, duration: null, known: true, skill: "鬼眸", note: "COUNTER_STACK", by: src.id });
  }
  if (eyesOf(d) >= DODOMEKI.eyeCap) battle.queueEvent(EYES_EV, { battle, owner: d }, d.id, d.teamId);
}

/** 5 eyes: free 诅咒之眼 (pseudo turn), then all eyes close. Unable to act / chained ⇒ eyes stay open. */
async function eyesCast(battle: any, d: Entity): Promise<void> {
  if (!d.alive || eyesOf(d) < DODOMEKI.eyeCap) return;
  if (isActionPrevented(d.statusDefs())) {
    battle.trace.push({ t: "PASSIVE_BLOCKED", actor: d.id, skill: "鬼眸", reason: "无法动作：鬼眸保持5只" });
    return;
  }
  const r = await castTriggeredSkill(battle, d, { ref: "293_03", target: "ENEMY_ONE", free: true, clause: EYES_CLAUSE });
  if (!r.fired) return;
  setStackedStatus(d, ghostEyeDef("鬼眸"), 0, DODOMEKI.eyeCap, d.id, []);
  battle.trace.push({ t: "STATUS_EXPIRE", id: d.id, status: GHOST_EYE_ID, name: "鬼眸", stacks: DODOMEKI.eyeCap, reason: "COUNTER_SPENT" });
}

// ───────────────────────── kit hooks ─────────────────────────

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || !isDodomeki(self) || x?.id !== "293_03") return false;
  await curseEyes(battle, self, x.name ?? "诅咒之眼");
  return true;
}

/** KB AI: an enemy not in Gaze State ⇒ 诅咒之眼 (when affordable); all gazed (or short of onibi) ⇒ 瞳炎. */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isDodomeki(self)) return null;
  const ult = skillById(self, "293_03"), basic = skillById(self, "293_01");
  const someFree = foesOf(battle, self).some(v => !gazeOf(v));
  if (someFree && ult && battle.teams[self.teamId].orbs.canPay(costOf(ult))) {
    return { skill: ult, rule: "百目鬼: 敌方有单位不处于凝视状态 → 诅咒之眼 (KB AI)" };
  }
  if (!basic) return null;
  return { skill: basic, rule: someFree ? "百目鬼: 鬼火不足 → 瞳炎" : "百目鬼: 敌方单位均处于凝视状态 → 瞳炎 (KB AI)" };
}

/** Gazed units: their own-turn action becomes Evil Light (one global handler per battle). */
function installGlobal(battle: any): void {
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:293:evil-light", EV.SKILL_SELECT, (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (!bettingActive() || !a?.alive || ctx.skill || !gazeOf(a) || !inOwnTurn(battle, a)) return;
    if (isActionPrevented(a.statusDefs())) return;
    ctx.skill = evilLightSkill(battle, a);
    ctx.target = a;
  });
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const ds = entities.filter(isDodomeki);
  if (!ds.length) return out;
  gazeDef();
  installGlobal(battle);
  for (const d of ds) {
    // 瞳炎: a target in Gaze State keeps it 1 more (bearer) turn.
    registerOwnerHandler(battle, "betting:293:extend:" + d.id, d.id, EV.SKILL_END, (ctx: any) => {
      if (ctx?.actor?.id !== d.id || ctx?.skill?.ir?.id !== "293_01") return;
      const v: Entity | undefined = ctx?.target;
      const st = v && v.teamId !== d.teamId ? gazeOf(v) : null;
      if (!st) return;
      st.remaining += DODOMEKI.extendTurns;
      battle.trace.push({ t: "STATUS_EXTEND", src: d.id, dst: v!.id, status: GAZE_ID, name: "凝视状态", by: DODOMEKI.extendTurns, remaining: st.remaining, skill: "瞳炎" });
    }, "ALL", { passive: false });
    // 鬼眸 (passive): every enemy crit damage (on any target) may open an eye; 5 ⇒ free 诅咒之眼.
    registerOwnerHandler(battle, "betting:293:eyes:" + d.id, d.id, EV.AFTER_DAMAGE, (ctx: any) => {
      const src: Entity | undefined = ctx?.input?.source;
      if (!src || src.teamId === d.teamId || !ctx?.result?.isCrit || !(Number(ctx.result.final) > 0)) return;
      onEnemyCrit(battle, d, src);
    }, "ALL", { passive: true });
    registerOwnerHandler(battle, "betting:293:eyes-cast:" + d.id, d.id, EYES_EV, (ctx: any) => {
      if (ctx?.owner?.id === d.id) return eyesCast(battle, d);
    }, "ALL", { passive: true });
    out.push({ entityId: d.id, mechanic: "凝视状态 (诅咒之眼 100% base, 1 bearer turn; own-turn actions replaced by 邪光: 3 onibi, she deals 244% ATK + 8% max HP per gazed enemy (cap 600% ATK) indirect, then all Gaze State removed; short ⇒ action lost) · 瞳炎 extends 凝视 by 1 · 鬼眸 80% per enemy crit (5 ⇒ free 诅咒之眼, eyes closed) · KB AI hand-written" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "293_01": { note: "瞳炎: the Gaze State extension runs in betting-dodomeki.ts (compiled status slot removed)", patch: { statusRefConditionOnly: [0] } },
    "293_02": { note: "鬼眸: runs in betting-dodomeki.ts at 80% (compiled counter removed: the passive runtime is off by default and would double it when on)", patch: { counterCast: null } },
    "293_03": { note: "诅咒之眼: Gaze State and Evil Light run in betting-dodomeki.ts (compiled status slot and the '+3 onibi' misparse removed)", patch: { statusRefConditionOnly: [0], orb: { gain: 0, cost: 2 } } },
  }),
  afterCast,
  ruleSkill,
  install,
};
