// compile/betting-taki561.ts — 泷 (SSR 561, Global "Taki") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 561_01..561_03 (+ upgrade lines), data/kb/buffs.json 5611_1 戒备 (Vigilance) and
// 5613_1 护航 (Escort), tips_11 唯一效果 (unique per side), data/kb/ai.json row 561, data/kb/en-text.json, vdlonmyoji hero
// 561 (awakened text = KB; its short text of skill 2, "自身获得护盾，降低敌方造成的暴击伤害", shows that the Pact is a shield).
// No source defines the Pact of Taki (泷之契) beyond "absorbs 15% of his initial HP" (L2): not in the KB or vdlonmyoji,
// nor found on onmyojicltl, kamigame or the biligame wiki.
// Before this module the compiled IR: basic 125% (correct); skill 2 only gave himself two inert Vigilance slots; skill 3
// dealt 150% of his ATK (not initial DEF), triggered every soul / passive and gave the inert Escort to himself. Neither KB
// AI row resolved, so he always used the basic attack.
//   湍刃 (561_01) · 125% ATK (L5, compiled, kept).
//   涛泷之佑 (561_02, 2 onibi, unique per side) · +1 Vigilance and +1 per full 40% initial Crit (L3); L4 battle start: 4.
//        Vigilance (mark, max 4): without a Pact of Taki, 1 stack is removed and the Pact opens (shield, 15% of his initial
//        HP, L2). An ally hit by an enemy crit: the attacker's crit damage -40% per stack (at most 80% of the attacker's
//        initial crit damage).
//   泷之决荡 (561_03, 2 onibi) · Escort on 1 ally shikigami other than himself for 2 of its turns (1 bearer at a time),
//        then the Decisive Moment: true damage to every enemy = initial DEF × (150% + 100% per Vigilance stack, 561_02 L5),
//        without his souls, enemy souls (L2) or enemy passives (L4).
//        Escort: the bearer's skills cost 2 less onibi (L5) and give Taki +15% bar (L3); if the bearer used no onibi in its
//        turn and Taki is not controlled, the Decisive Moment triggers again at the end of that turn (once per turn).
// AI (hand-written, KB rows): Vigilance ≥ 3 → 泷之决荡, below 3 → 涛泷之佑, onibi short → basic. Escort: random ally.
// Readings (unverified):
//   · The Pact is a shield on Taki alone, without a duration (until broken). It opens as soon as he has a stack and no
//     Pact, also between two hits of one attack. Not written as undispellable ⇒ a normal dispellable shield.
//   · "戒备小于一定层数" (AI) = below 3, the complement of the other row.
//   · L5 "系数提升100%" = +100 percentage points per stack (4 stacks: 550% of his initial DEF).
//   · Crit-damage reduction in percentage points; a crit never deals less than a non-crit. "友方" includes Taki and summons.
//   · "施放技能" (Escort, L3) excludes the basic attack, a cast that fell back to it included.
//   · "未使用鬼火" = no onibi paid: a skill reduced to 0 onibi, a basic attack or a skipped turn all trigger the damage.
//   · "初始" = the panel at battle start (souls included), like the other kits.
// Not modelled: "对怪物不生效" (monster-only).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus, stacksOn,
  shiftBar, controlsOn, noteValue, setNote, targetableFoes, withEnemiesSuppressed, PERSIST,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const TAKI = Object.freeze({
  vigilanceCap: 4, critPerStack: 0.4, openingStacks: 4,
  pactRatio: 0.15, critCut: 0.4, critCutCap: 0.8,
  momentBase: 1.5, momentPerStack: 1.0,
  escortTurns: 2, escortDiscount: 2, escortBar: 0.15,
  aiUltStacks: 3,
});
export const VIGILANCE_ID = "bet:5611_1", ESCORT_ID = "bet:5613_1";
const PACT_TAG = "bet561pact";
const N_PAID = "bet:561:paid:";
const EPS = 1e-9;   // 1.2 / 0.4 = 2.9999999999999996
const GUARD = "涛泷之佑", ULT = "泷之决荡", MOMENT = "决荡时刻";

const vigilanceDef = () => markDef({ id: VIGILANCE_ID, name: "戒备", category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】上限4层。友方受到暴击时，每层使攻击者的暴击伤害降低40%（不超过其初始暴击伤害的80%）。" } as any, StatusBook);
const escortDef = () => markDef({ id: ESCORT_ID, name: "护航", category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  desc: "【增益、印记】施放技能消耗鬼火减少2点；回合内未使用鬼火且泷未处于控制状态，触发决荡时刻。" } as any, StatusBook);

export const isTaki561 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "561_02") && !!skillById(e, "561_03");
export const vigilance = (t: Entity): number => stacksOn(t, VIGILANCE_ID, t.id);
const pactOf = (t: Entity): any => ((t.shields ?? []) as any[]).find(s => !s.broken && String(s.id).includes(PACT_TAG)) ?? null;
/** tips_11: only the first Taki of a side has a working 涛泷之佑. */
const isLead = (battle: any, t: Entity): boolean => (battle.teams[t.teamId].members as Entity[]).find(isTaki561)?.id === t.id;
const realTurn = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";

// ───────────────────────── Vigilance / Pact of Taki ─────────────────────────

const setVigilance = (t: Entity, n: number): number => setStackedStatus(t, vigilanceDef(), n, TAKI.vigilanceCap, t.id, [], PERSIST);

/** No Pact on him: 1 Vigilance stack becomes a new Pact (shield, 15% of his initial HP). */
export function openPact(battle: any, t: Entity): void {
  if (!t.alive || t.hpZero || vigilance(t) <= 0 || pactOf(t)) return;
  const left = setVigilance(t, vigilance(t) - 1);
  const value = Number(t.base.hp) * TAKI.pactRatio;
  t.addShield({ value, sourceId: t.id, dispellable: true, tag: PACT_TAG });
  battle.trace.push({ t: "SHIELD_APPLY", src: t.id, dst: t.id, value: GameMath.display(value), base: "initialHp", ratio: TAKI.pactRatio * 100, skill: GUARD, reason: "泷之契", stacksLeft: left });
}

function gainVigilance(battle: any, t: Entity, n: number, why: string): void {
  const after = setVigilance(t, vigilance(t) + n);
  battle.trace.push({ t: "STATUS_APPLY", src: t.id, dst: t.id, status: VIGILANCE_ID, name: "戒备", category: StatusCategory.BUFF_MARK, ref: "5611_1", known: true, stacks: after, skill: GUARD, reason: why });
  openPact(battle, t);
}

/** Stacks of one cast: 1 + one per full 40% initial Crit. */
export const castStacks = (t: Entity): number => 1 + Math.floor(Math.max(0, Number(t.base.cri)) / TAKI.critPerStack + EPS);

/** Crit multiplier left after `stacks` of Vigilance (never below a non-crit). */
export function reducedCrit(mult: number, stacks: number, initialCrid: number): number {
  return Math.max(1, mult - Math.min(stacks * TAKI.critCut, initialCrid * TAKI.critCutCap));
}

function softenCrit(t: Entity, ctx: any): void {
  const res = ctx?.result, src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target;
  if (!res?.isCrit || !src || !dst || dst.teamId !== t.teamId || src.teamId === t.teamId || !(res.critMultiplier > 1)) return;
  const n = vigilance(t);
  if (n <= 0) return;
  const next = reducedCrit(res.critMultiplier, n, Number(src.base.crid));
  const k = next / res.critMultiplier;
  res.final *= k;
  res.raw *= k;
  res.critMultiplier = next;
}

function afterCast(battle: any, self: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== "561_02" || !isTaki561(self)) return false;
  if (isLead(battle, self)) gainVigilance(battle, self, castStacks(self), "CAST");
  return true;
}

// ───────────────────────── Escort / Decisive Moment ─────────────────────────

/** Decisive Moment damage per enemy (before modifiers). */
export const momentDamage = (t: Entity): number => Number(t.base.def) * (TAKI.momentBase + TAKI.momentPerStack * vigilance(t));

async function decisiveMoment(battle: any, t: Entity, hurt: Entity[] = []): Promise<void> {
  const base = momentDamage(t);
  await withEnemiesSuppressed(battle, t, { soul: true, passive: true }, () =>
    battle.withinResolution({ id: "HIT:" + ULT + "#1", type: "HIT" }, async () => {
      for (const v of targetableFoes(battle, t)) {
        if (!v.alive) continue;
        if (!hurt.includes(v)) hurt.push(v);
        await dealDamage(battle, { source: t, target: v, base, rate: 1, type: DamageType.TRUE, skillTag: MOMENT, noSoul: true });
      }
    }));
}

const escortOn = (e: Entity): any => e.statuses.find(s => s.def.id === ESCORT_ID) ?? null;

/** Escort on `a` for 2 of its turns; the previous bearer of this Taki loses it. */
export function grantEscort(battle: any, t: Entity, a: Entity): void {
  for (const m of battle.teams[t.teamId].members as Entity[]) {
    const old = m.statuses.find(s => s.def.id === ESCORT_ID && s.sourceId === t.id);
    if (!old || !m.expireStatus(old)) continue;
    if (m.id !== a.id) battle.trace.push({ t: "STATUS_REMOVE", id: m.id, status: ESCORT_ID, name: "护航", by: "MOVE", src: t.id, skill: ULT });
  }
  const turns = TAKI.escortTurns + (inOwnTurn(battle, a) ? 1 : 0);
  a.addStatus(escortDef(), t.id, 1, turns, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: t.id, dst: a.id, status: ESCORT_ID, name: "护航", category: StatusCategory.BUFF_MARK, duration: turns, ref: "5613_1", known: true, skill: ULT });
}

/** KB AI: a random ally shikigami; an eligible ally passed as the cast target is kept. */
function escortTarget(battle: any, t: Entity, primary?: Entity): Entity | null {
  const pool = (battle.teams[t.teamId].aliveMembers() as Entity[]).filter(m => m.id !== t.id && !isSummonUnit(m));
  if (!pool.length) return null;
  if (primary && pool.includes(primary)) return primary;
  battle.rng.expect("taki561_escort");
  return battle.rng.pick(pool) ?? pool[0];
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "561_03") return null;
  return {
    kind: "TAKI561_DECISIVE",
    run: async (battle, t, hurt, primary) => {
      const a = escortTarget(battle, t, primary);
      if (a) grantEscort(battle, t, a);
      await decisiveMoment(battle, t, hurt);
    },
  };
}

function cost(_battle: any, self: Entity, _sk: any, base: number): number {
  if (!bettingActive() || !(base > 0) || !escortOn(self)) return base;
  return Math.max(0, base - TAKI.escortDiscount);
}

const isBasic = (sk: any): boolean => /_01$/.test(String(sk?.ir?.id ?? ""));

type CostFn = (battle: any, self: Entity, sk: any) => number;
let costFn: CostFn | null = null;   // lazy: betting-mechanics.ts imports this module through the pool

/**
 * The cast fell back to the basic attack: nothing paid and its cost still exceeds the onibi. Not read from the trace,
 * which is empty in win-rate runs (traceLevel NONE).
 */
async function fellBack(battle: any, a: Entity, sk: any): Promise<boolean> {
  const queued = (battle.pendingEvents ?? []) as any[];
  if (noteValue(a, N_PAID) !== null || queued.some(e => e.code === EV.ORB_COST && e.ctx?.actor === a.id)) return false;
  costFn ??= (await import("./betting-mechanics.ts")).bettingCostOf as CostFn;
  const c = costFn(battle, a, sk);
  return c > 0 && !battle.teams[a.teamId].orbs.canPay(c);
}

/** Escort given by `t` to the unit of this event, or null. */
function escortedBy(t: Entity, a: Entity | undefined): Entity | null {
  return a?.alive && a.statuses.some(s => s.def.id === ESCORT_ID && s.sourceId === t.id) ? a : null;
}

async function onBearerTurnEnd(battle: any, t: Entity, ctx: any): Promise<void> {
  const a = realTurn(ctx) ? escortedBy(t, ctx?.actor) : null;
  if (!a || !t.alive || noteValue(a, N_PAID) !== null || controlsOn(t).length) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: t.id, skill: MOMENT, target: a.id, effect: "护航者回合内未使用鬼火" });
  await decisiveMoment(battle, t);
}

// ───────────────────────── AI ─────────────────────────

/** KB AI rows of 561. */
function ruleSkill(battle: any, t: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isTaki561(t)) return null;
  const ready = vigilance(t) >= TAKI.aiUltStacks;
  const sk = skillById(t, ready ? "561_03" : "561_02");
  const why = ready ? "戒备层数≥3" : "戒备层数<3";
  const c = costOf(sk);
  if (!(c > 0) || battle.teams[t.teamId].orbs.canPay(c)) return { skill: sk, rule: "泷: " + why + " → " + sk.name + " (KB AI)" };
  const basic = skillById(t, "561_01");
  return basic ? { skill: basic, rule: "泷: " + why + "，鬼火不足 → 湍刃" } : null;
}

// ───────────────────────── install ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isTaki561);
  if (!units.length) return out;
  installTurnTracker(battle);
  // "使用鬼火" of an Escort bearer during its own turn.
  ensureGlobalHandler(battle, "betting:561:turn-start", EV.TURN_START, (ctx: any) => {
    if (ctx?.actor && realTurn(ctx) && noteValue(ctx.actor, N_PAID) !== null) setNote(ctx.actor, N_PAID, null);
  });
  ensureGlobalHandler(battle, "betting:561:paid", EV.ORB_COST, (ctx: any) => {
    const a = entities.find(e => e.id === ctx?.actor);
    if (a && Number(ctx?.amount) > 0 && escortOn(a) && inOwnTurn(battle, a)) setNote(a, N_PAID, 1);
  });
  for (const t of units) {
    // Rules of active skills, not passives: passive suppression does not stop them.
    const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL" = "ALL") =>
      registerOwnerHandler(battle, "betting:561:" + id + ":" + t.id, t.id, code, fn, range, { passive: false });
    if (isLead(battle, t)) {
      reg("opening", EV.BATTLE_START, () => gainVigilance(battle, t, TAKI.openingStacks, "先机"), "SELF");
      reg("crit", EV.BEFORE_DAMAGE, (ctx: any) => softenCrit(t, ctx));
      reg("pact-hit", EV.AFTER_DAMAGE, (ctx: any) => { if (ctx?.input?.target?.id === t.id) openPact(battle, t); });
      reg("pact-action", EV.ACTION_END, () => openPact(battle, t));
    }
    reg("escort-cast", EV.SKILL_END, async (ctx: any) => {
      const a = escortedBy(t, ctx?.actor);
      if (!a || !t.alive || isBasic(ctx.skill) || await fellBack(battle, a, ctx.skill)) return;
      shiftBar(battle, t, TAKI.escortBar, ULT);
    });
    reg("escort-turn", EV.TURN_END, (ctx: any) => onBearerTurnEnd(battle, t, ctx));
    out.push({ entityId: t.id, mechanic: "涛泷之佑 Vigilance (4 at start, 1 + 1 per 40% initial Crit per cast): Pact shield 15% initial HP, enemy crit damage −40% per stack · 泷之决荡 Escort 2 turns (−2 onibi, +15% bar per cast, no-onibi turn ⇒ Decisive Moment) + true damage initial DEF × (150% + 100% per stack), no souls / enemy passives · KB AI (hand-written)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "561_02": { note: "涛泷之佑: Vigilance stacks and the Pact of Taki shield run in betting-taki561.ts (two inert 5611_1 slots removed)", patch: { statusRefConditionOnly: [0, 1] } },
    "561_03": { note: "泷之决荡: Escort on an ally and the Decisive Moment (initial DEF true damage) run in betting-taki561.ts (compiled 150% ATK loop replaced by the damage hook, inert 5613_1 slot on himself removed)", patch: { statusRefConditionOnly: [0] } },
  }),
  cost,
  damageHook,
  afterCast,
  ruleSkill,
  install,
};
