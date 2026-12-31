// compile/betting-ibaraki265.ts — 茨木童子 (SSR 265, Global "Ibaraki Doji") at max skill level. MAX (betting) mode only.
// NOT Inferno Ibaraki Doji 322 (betting-ibaraki.ts).
//
// Sources: data/kb/shikigami.full.json 265_01..265_03 (+ upgrade lines), buffs.json 2652_1 (Fury), tips.json 2653
// (Execution), vdlonmyoji hero 265 (awakened passive: 100% of the excess damage instead of 50%; the KB text already is the
// awakened one, no line missing), KB AI row and duel note 265. Before this module the passive did nothing (no Fury, no
// excess damage) and the Execution was not run.
//   黑焰 Black Flame (265_01) · 125% ATK (L5), +100 points per Fury.
//   迁怒 (265_02, passive, sealed by passive suppression) · each attack: a non-summon enemy defeated ⇒ 100% of the excess
//        damage to every enemy, otherwise +1 Fury. Each 30% of his max HP lost ⇒ +1 Fury.
//        Fury [buff, state], max 3; at 3: immune to the first lethal damage.
//   地狱之手 Hell's Hand (265_03, 3 onibi) · 620% ATK (L5), +100 points per Fury. Lethal on a shikigami ⇒ not defeated,
//        Execution instead: its max HP drops to 1, then 325% ATK that always defeats it and cannot be absorbed, negated or
//        shared.
//   AI (KB, compiled, kept) · Hell's Hand whenever affordable; both skills on the lowest HP ratio (summons included).
// Readings (unverified — listed in the coverage note):
//   · "+100%伤害系数" = +100 percentage points per Fury (125% → 425%, 620% → 920%), not on the Execution's own 325%.
//   · Excess damage = final damage of the defeating hit − HP and shields it removed. After an Execution that is the 325% hit
//     against 1 HP; the first hit defeats nobody, so its own excess is lost.
//   · The excess is dealt as exactly that amount (fixed: no DEF, crit or modifiers a second time), triggers no souls, is
//     not an attack: no Fury and no further excess from it.
//   · One attack = one use of a damage skill, counters and assists included. Defeating a summon gives Fury.
//   · HP lost is cumulative (damage + HP loss; the remainder is kept; healing does not refund it).
//   · Fury is kept until dispelled or he is defeated. The lethal immunity works once per battle and only while at 3 Fury;
//     the hit is negated (HP as before it) and Fury stays.
//   · A status that prevents lethal damage stops the first hit: no Execution. Prevention that would act on the defeat
//     itself (counted stances, ally guards) does not stop an Execution; a transformation at defeat or a revive still works.
//   · The max HP drop ends with the defeat (a revive uses the normal max HP).
// Not modelled: nothing duel-relevant.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { DamageInput, DamageResult } from "../kernel/damage.ts";
import { GameMath } from "../kernel/gamemath.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, ensureGlobalHandler, isSummonUnit, markDef, noteValue, passiveSuppressed, PERSIST, registerOwnerHandler,
  setNote, setStackedStatus, skillById, stacksOn, targetableFoes, isVictim
} from "./betting-shared.ts";

export const IBARAKI265 = Object.freeze({
  basic: 125, hand: 620, execution: 325, perFury: 100, furyCap: 3, hpStep: 0.3, excess: 1,
});
export const FURY_ID = "bet:2652_1", GUARD_ID = "bet:2652_guard";
export const EXCESS_TAG = "betting-265:excess", EXECUTION_TAG = "betting-265:execution";
const BASIC_ID = "265_01", PASSIVE_ID = "265_02", HAND_ID = "265_03";
const PASSIVE = "迁怒", EXECUTION = "处决";
const N_LOST = "265:lost=", N_GUARD = "265:guard=";
const EPS = 1e-9;
/** Priorities around every other handler (they all use 20 … -10). */
const FIRST = 1000, LAST = -1000;

const furyDef = () => markDef({ id: FURY_ID, name: "怒火", category: StatusCategory.BUFF_STATE, dispellable: true, removable: true,
  desc: "【增益、状态】上限3层，每层增加「黑焰」与「地狱之手」100%伤害系数，达到上限后，免疫首次受到的致命伤害" }, StatusBook);
const guardDef = () => markDef({ id: GUARD_ID, name: "怒火·免死", category: StatusCategory.COMMON_MARK, preventsLethal: "FULL",
  desc: "怒火达到上限：免疫首次受到的致命伤害" }, StatusBook);

export const isIbaraki265 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE_ID) && !!skillById(e, HAND_ID);
export const furyOf = (e: Entity): number => stacksOn(e, FURY_ID, e.id);

// ───────────────────────── Fury ─────────────────────────

/** The lethal immunity exists only at 3 Fury and is spent once per battle ("held" and gone = spent). */
function syncGuard(ib: Entity): void {
  const has = ib.statuses.some(s => s.def.id === GUARD_ID);
  if (noteValue(ib, N_GUARD) === "held" && !has) setNote(ib, N_GUARD, "spent");
  if (noteValue(ib, N_GUARD) === "spent") return;
  const wanted = furyOf(ib) >= IBARAKI265.furyCap;
  if (wanted === has) return;
  setNote(ib, N_GUARD, wanted ? "held" : null);
  if (wanted) ib.addStatus(guardDef(), ib.id, 1, PERSIST, [], 1);
  else for (const st of ib.statuses.filter(s => s.def.id === GUARD_ID)) ib.expireStatus(st);
}

function gainFury(battle: any, ib: Entity, n: number, reason: string): void {
  if (!ib.alive || !(ib.hp > 0) || !(n > 0) || passiveSuppressed(ib)) return;
  const before = furyOf(ib);
  const now = setStackedStatus(ib, furyDef(), before + n, IBARAKI265.furyCap, ib.id, []);
  if (now !== before) battle.trace.push({ t: "STACKS", id: ib.id, status: FURY_ID, name: "怒火", stacks: now, before, skill: PASSIVE, reason, ref: "buff_2652_1" });
  syncGuard(ib);
}

/** Every 30% of max HP lost (cumulative) ⇒ +1 Fury. */
function hpLost(battle: any, ib: Entity, amount: number): void {
  if (!bettingActive() || !(amount > 0)) return;
  const lost = Number(noteValue(ib, N_LOST) ?? 0) + amount / ib.maxHp;
  const steps = Math.floor(lost / IBARAKI265.hpStep + EPS);
  setNote(ib, N_LOST, Math.max(0, lost - steps * IBARAKI265.hpStep));
  gainFury(battle, ib, steps, "HP_LOST");
}

// ───────────────────────── strikes ─────────────────────────

/** Hell's Hand hits: a lethal one leaves the shikigami at 1 HP for the Execution (true once that happened). */
const handHits = new WeakMap<DamageInput, { lethal: boolean }>();
/** Execution hits: what is set aside from the target while the damage is written. */
interface Aside { final: number; shields: Entity["shields"] | null; defs: Array<{ st: { def: StatusDef }; def: StatusDef }> }
const executions = new WeakMap<DamageInput, Aside>();
/** Units being executed right now → who executes them. */
const executing = new WeakMap<Entity, { by: number; maxHp: number }>();
/** Attack being resolved: the unit it must defeat. */
const attacks = new WeakMap<Entity, { target: Entity; defeated: boolean }>();

function restoreAside(v: Entity, a: Aside): void {
  if (a.shields) { v.shields = [...a.shields, ...v.shields]; a.shields = null; }
  for (const d of a.defs.splice(0)) d.st.def = d.def;
}

/** Last BEFORE_DAMAGE step of an Execution: no dodge, immunity, shield or lethal prevention holds it. */
function openExecution(ctx: any): void {
  const a = executions.get(ctx?.input);
  if (!a) return;
  const v: Entity = ctx.input.target;
  ctx.cancelled = false;
  if (!(ctx.result.final > 0)) ctx.result.final = a.final;
  ctx.result.final = Math.max(ctx.result.final, v.hp);
  a.shields = v.shields;
  v.shields = [];
  for (const st of v.statuses) {
    if (!st.def.preventsLethal && !(st.def.immuneTo ?? []).includes("DAMAGE")) continue;
    a.defs.push({ st, def: st.def });
    st.def = { ...st.def, preventsLethal: undefined, immuneTo: (st.def.immuneTo ?? []).filter(k => k !== "DAMAGE") } as StatusDef;
  }
}

/** First AFTER_DAMAGE step, before the defeat is resolved. */
function afterHit(ctx: any): void {
  const input: DamageInput | undefined = ctx?.input;
  if (!input) return;
  const v = input.target;
  const a = executions.get(input);
  if (a) {
    a.shields = null;   // the unit is defeated: its shields go with it
    restoreAside(v, a);
    v.hp = 0;
    v.hpZero = true;
    return;
  }
  const hand = handHits.get(input);
  if (!hand || !v.hpZero || v.dead || isSummonUnit(v)) return;
  hand.lethal = true;
  v.hp = 1;
  v.hpZero = false;
}

function registerFlow(battle: any): void {
  const reg = (id: string, code: string, priority: number, fn: (ctx: any) => void) => {
    if (battle.bus.hasHandler(id)) return;
    battle.bus.register({ id, ownerId: 0, code, range: "ALL", priority, passive: false, fn: async (ctx: any) => { fn(ctx); } });
  };
  reg("betting:265:execution:first", EV.BEFORE_DAMAGE, FIRST, ctx => {
    const a = executions.get(ctx?.input);
    if (!a) return;
    ctx.result.canBeShared = false;
    a.final = ctx.result.final;
  });
  reg("betting:265:execution:last", EV.BEFORE_DAMAGE, LAST, openExecution);
  reg("betting:265:after-hit", EV.AFTER_DAMAGE, FIRST, afterHit);
  // "必定击败": the preventions that check `prevented` stand aside, whatever the others did is undone.
  // Ally guards also queue this event as a notice without a target: nothing to decide there.
  reg("betting:265:defeat:first", EV.DEATH_PREVENTION, FIRST, hook => { if (hook?.target && executing.get(hook.target)?.by === hook?.killerId) hook.prevented = true; });
  reg("betting:265:defeat:last", EV.DEATH_PREVENTION, LAST, hook => {
    if (!hook?.target || executing.get(hook.target)?.by !== hook.killerId) return;
    hook.prevented = false;
    hook.target.hp = 0;
    hook.target.hpZero = true;
  });
  reg("betting:265:defeated", EV.DEATH, FIRST, ctx => {
    const v: Entity = ctx.target;
    const ex = executing.get(v);
    if (ex) { v.maxHp = ex.maxHp; executing.delete(v); }   // before any revive reads the max HP
    for (const e of battle.allEntities() as Entity[]) {
      const atk = attacks.get(e);
      if (atk && e.id === ctx.killerId && atk.target === v) atk.defeated = true;
    }
  });
}

const hit = (battle: any, name: string, n: number, input: DamageInput): Promise<DamageResult> =>
  battle.withinResolution({ id: "HIT:" + name + "#" + n, type: "HIT" }, () => dealDamage(battle, input));

async function execute(battle: any, ib: Entity, v: Entity, name: string): Promise<DamageResult> {
  const maxHp = v.maxHp;
  executing.set(v, { by: ib.id, maxHp });
  v.maxHp = 1;
  v.hp = 1;
  battle.trace.push({ t: "MAX_HP_CHANGE", id: v.id, before: GameMath.display(maxHp), after: 1, src: ib.id, skill: EXECUTION });
  const input: DamageInput = { source: ib, target: v, base: ib.prop("atk") * IBARAKI265.execution / 100, rate: 1, type: DamageType.NORMAL, skillTag: EXECUTION_TAG };
  const aside: Aside = { final: 0, shields: null, defs: [] };
  executions.set(input, aside);
  try {
    return await hit(battle, name, 2, input);
  } finally {
    restoreAside(v, aside);
    if (executing.delete(v)) v.maxHp = maxHp;   // it left the field another way (transformed / sealed)
  }
}

/** 迁怒: excess damage to every enemy. */
async function spreadExcess(battle: any, ib: Entity, v: Entity, res: DamageResult): Promise<void> {
  const excess = (res.final - res.applied - res.absorbed) * IBARAKI265.excess;
  if (!(excess > EPS)) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: ib.id, skill: PASSIVE, effect: "过量伤害 " + GameMath.display(excess) + " 对敌方全体", target: v.id });
  for (const foe of targetableFoes(battle, ib)) {
    if (!foe.alive) continue;
    await dealDamage(battle, { source: ib, target: foe, base: excess, rate: 1, type: DamageType.FIXED, skillTag: EXCESS_TAG, noSoul: true });
  }
}

async function attack(battle: any, ib: Entity, v: Entity, x: any): Promise<void> {
  const isHand = x.id === HAND_ID;
  const outer = attacks.get(ib);   // a counter can start inside another attack
  const record = { target: v, defeated: false };
  attacks.set(ib, record);
  try {
    const ratio = (isHand ? IBARAKI265.hand : IBARAKI265.basic) + IBARAKI265.perFury * furyOf(ib);
    const input: DamageInput = { source: ib, target: v, base: ib.prop("atk") * ratio / 100, rate: 1, type: DamageType.NORMAL };
    const hand = { lethal: false };
    if (isHand) handHits.set(input, hand);
    const first = await hit(battle, x.name, 1, input);
    const last = hand.lethal && v.alive ? await execute(battle, ib, v, x.name) : first;
    if (passiveSuppressed(ib)) return;
    if (record.defeated && !isSummonUnit(v)) await spreadExcess(battle, ib, v, last);
    else gainFury(battle, ib, 1, "ATTACK");
  } finally {
    if (outer) attacks.set(ib, outer); else attacks.delete(ib);
  }
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || (x?.id !== BASIC_ID && x?.id !== HAND_ID)) return null;
  return {
    kind: "IBARAKI265",
    run: async (battle, ib, hurt, primary) => {
      const v = primary?.alive && isVictim(ib, primary) ? primary : targetableFoes(battle, ib)[0];
      if (!v || !ib.alive) return;
      if (!hurt.includes(v)) hurt.push(v);
      await attack(battle, ib, v, x);
    },
  };
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isIbaraki265);
  if (units.length) registerFlow(battle);
  return units.map(ib => {
    ensureGlobalHandler(battle, "betting:265:guard:" + ib.id, EV.BEFORE_DAMAGE, (ctx: any) => { if (ctx?.input?.target?.id === ib.id) syncGuard(ib); });
    registerOwnerHandler(battle, "betting:265:damage-taken:" + ib.id, ib.id, EV.AFTER_DAMAGE, (ctx: any) => {
      if (ctx?.input?.target?.id === ib.id) hpLost(battle, ib, Number(ctx.result?.applied ?? 0));
    }, "ALL");
    registerOwnerHandler(battle, "betting:265:hp-loss:" + ib.id, ib.id, EV.HP_LOSS, (ctx: any) => {
      if (ctx?.target?.id === ib.id) hpLost(battle, ib, Number(ctx.amount ?? 0));
    }, "ALL");
    return { entityId: ib.id, mechanic: "迁怒 +1 Fury per attack without a defeat / per 30% max HP lost (max 3: +100 points of ratio each, one lethal immunity at 3), excess damage of a defeat to all enemies · 地狱之手 lethal ⇒ Execution (max HP 1, 325% ATK, always defeats)" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "265_02": { note: "迁怒: Fury and the excess damage run in betting-ibaraki265.ts; the compiled 100% ATK damage slot and Fury references are removed", patch: { damage: [], statusRefConditionOnly: [0, 1] } },
  }),
  damageHook,
  install,
};
