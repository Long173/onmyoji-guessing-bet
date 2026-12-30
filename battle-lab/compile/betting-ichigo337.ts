// compile/betting-ichigo337.ts — 黑崎一护 (collab SSR 337, Global "Ichigo Kurosaki") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 337_01..337_03 (+ upgrade lines), buffs 3372_1 / 3374_1 / 3379_1, tips 17, KB AI row 337
// (skill 3, unconditional), duiyi.json (skill target rule), vdlonmyoji hero/337.json (sub-skill 3376, missing from the KB).
// kamigame.jp 陰陽師/式神/黒崎一護 (read 2026-12-24): 天锁斩月 is the awakened name of the basic; the second form counters 4 times
// at most, so counters use up its casts.
// Before this module the compiled IR pulled his own bar 8% on each basic, and had no pressure, Hollow form or final skill.
//   337_01 basic (0 onibi) · 100% ATK (L5, compiled, kept). End of a non-summon enemy's turn: +8% bar.
//   337_02 passive (sealed by passive suppression) · another ally below 40% HP takes damage: basic counter on the source, once per
//        turn. His turn start, unless unable to act: +1 Pressure, +1 per other ally below 40% HP. 4 Pressure = Hollow:
//        +100% damage, -40% damage taken. Cast (0 onibi, Hollow only): second Hollow: -80% damage taken, control immunity,
//        counters with a free 337_03 whatever the ally's HP; ends after 4 basics / 337_03.
//   3376 final skill · unlocked by the first Pressure. Lethal damage: that damage is negated, his statuses and marks are removed, he
//        gets a new turn and uses it: 600% ATK, the target's souls and passives do not trigger, not shared; then he is
//        defeated and cannot be revived.
//   337_03 (3 onibi) · 315% ATK (L5, compiled, kept).
//   AI · KB row compiled, kept (337_02 is never chosen: not in the KB row). 337_03 and the final skill target the highest HP ratio
//        when an enemy is above 40% HP (duel notes). Final skill whenever it is pending.
// Readings (unverified):
//   · "Each turn" = any unit's turn (battle.turn). The ally's HP is read after the damage; a killing blow counts; allies include summons.
//   · Pressure is used up by the Hollow form and none is gained while Hollow (either form). The first form has no end.
//   · Counters in the second form count toward the 4 casts; the 4th still has the bonus.
//   · No limit is written on the lethal immunity: it answers every lethal damage until the final skill is cast (one new turn).
//     HP goes back to its value before the hit; shields stay. HP loss that is not damage does not trigger it.
//   · The new turn is a normal one: its start gives Pressure (possibly Hollow); a control landing after the lethal hit delays the cast.
//   · If the final skill defeats the last enemy, the battle is won before he falls.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { isActionPrevented, StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { DamageInput } from "../kernel/damage.ts";
import { grantExtraTurn } from "../kernel/extra-turn.ts";
import { GameMath } from "../kernel/gamemath.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus, stacksOn,
  noteValue, setNote, shiftBar, untargetableInBetting, PERSIST,
} from "./betting-shared.ts";
import { recordCast } from "./cast-record.ts";

export const ICHIGO = Object.freeze({
  bar: 0.08, lowHp: 0.4, pressureCap: 4, damage: 1, guard: 0.4, guard2: 0.8, form2Casts: 4, final: 600, aiHp: 0.4,
});
const BASIC_ID = "337_01", PASSIVE_ID = "337_02", GETSUGA_ID = "337_03";
export const FINAL_ID = "3376";
export const PRESSURE_ID = "bet:3372_1", HOLLOW_ID = "bet:3374_1", HOLLOW2_ID = "bet:3379_1", FALLEN_ID = "bet:337_fallen";
const PASSIVE = "虚化", FINAL = "最后的月牙天冲";
const N_UNLOCKED = "bet:337:unlocked:", N_FINAL = "bet:337:final:", N_COUNTER = "bet:337:counter:", N_CASTS = "bet:337:casts:";
/** Bus priorities (higher runs first). */
const FIRST = 1000, LAST = -1000;

const mark = (id: string, name: string, desc: string, extra: object = {}) =>
  markDef({ id, name, category: StatusCategory.COMMON_MARK, desc, ...extra }, StatusBook);
const pressureDef = () => mark(PRESSURE_ID, "灵压", "4 stacks: Hollow form.");
const hollowDef = () => mark(HOLLOW_ID, "虚化", "+100% damage dealt, -40% damage taken.");
const hollow2Def = () => mark(HOLLOW2_ID, "二阶虚化", "+100% damage dealt, -80% damage taken, control immunity; 4 casts.", { immuneTo: ["CONTROL"] });
const fallenDef = () => mark(FALLEN_ID, "无法复活", "Defeated by his final skill: cannot be revived.", { blocksRevive: true });

export const isIchigo = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE_ID) && !!skillById(e, GETSUGA_ID);
const has = (e: Entity, id: string): boolean => e.statuses.some(s => s.def.id === id);
export const hollowStage = (e: Entity): 0 | 1 | 2 => (has(e, HOLLOW2_ID) ? 2 : has(e, HOLLOW_ID) ? 1 : 0);
export const pressureOf = (e: Entity): number => stacksOn(e, PRESSURE_ID, e.id);
export const finalPending = (e: Entity): boolean => noteValue(e, N_FINAL) === "pending";
const isLow = (e: Entity): boolean => e.hp / e.maxHp < ICHIGO.lowHp;

function dropStatus(battle: any, k: Entity, id: string, reason: string): void {
  for (const st of k.statuses.filter(s => s.def.id === id)) {
    if (k.expireStatus(st)) battle.trace.push({ t: "STATUS_EXPIRE", id: k.id, status: id, name: st.def.name, reason });
  }
}

// ───────────────────────── Pressure and Hollow forms ─────────────────────────

function enterHollow(battle: any, k: Entity, stage: 1 | 2): void {
  const def = stage === 2 ? hollow2Def() : hollowDef();
  dropStatus(battle, k, stage === 2 ? HOLLOW_ID : PRESSURE_ID, "HOLLOW");
  if (stage === 2) setNote(k, N_CASTS, 0);
  k.addStatus(def, k.id, 1, PERSIST, [
    { prop: "dmgDealtB", value: ICHIGO.damage, mode: "FIXED" },
    { prop: "dmgTakenD", value: -(stage === 2 ? ICHIGO.guard2 : ICHIGO.guard), mode: "FIXED" },
  ], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: k.id, status: def.id, name: def.name, category: def.category, duration: PERSIST, ref: def.id, known: true, skill: PASSIVE });
}

function onTurnStart(battle: any, k: Entity): void {
  if (!k.alive || hollowStage(k) || isActionPrevented(k.statusDefs())) return;
  const low = (battle.teams[k.teamId].aliveAll() as Entity[]).filter(a => a.id !== k.id && isLow(a)).length;
  const before = pressureOf(k);
  const now = setStackedStatus(k, pressureDef(), before + 1 + low, ICHIGO.pressureCap, k.id, []);
  setNote(k, N_UNLOCKED, 1);
  battle.trace.push({ t: "STACKS", id: k.id, status: PRESSURE_ID, name: "灵压", stacks: now, before, skill: PASSIVE });
  if (now >= ICHIGO.pressureCap) enterHollow(battle, k, 1);
}

function countForm2Cast(battle: any, k: Entity): void {
  if (hollowStage(k) !== 2) return;
  const casts = Number(noteValue(k, N_CASTS) ?? 0) + 1;
  setNote(k, N_CASTS, casts);
  if (casts >= ICHIGO.form2Casts) dropStatus(battle, k, HOLLOW2_ID, "CASTS_USED");
}

// ───────────────────────── counter ─────────────────────────

/** Free 337_03 on the attacker, under the same rules as Battle.counterAttack (which only knows the basic). */
async function getsugaCounter(battle: any, k: Entity, foe: Entity): Promise<boolean> {
  const sk = skillById(k, GETSUGA_ID), cur = battle.bus.currentEvent;
  const isChained = cur !== null && (battle.bus.ancestry(cur) as Array<{ code: string }>).some(n => n.code === TurnType.PSEUDO_TURN);
  if (!sk || !foe.alive || !(k.hp > 0) || isChained || isActionPrevented(k.statusDefs())) return false;
  battle.trace.push({ t: "COUNTER", actor: k.id, target: foe.id, skill: sk.name, turn: battle.turn });
  await battle.runPseudoTurn(k, TurnType.PSEUDO_TURN, { skill: sk, target: foe, free: true });
  return true;
}

async function onAllyDamaged(battle: any, k: Entity, ctx: any): Promise<void> {
  const src: Entity | undefined = ctx?.input?.source, ally: Entity | undefined = ctx?.input?.target;
  if (!src || !ally || ally.teamId !== k.teamId || ally.id === k.id || src.teamId === k.teamId || untargetableInBetting(src)) return;
  if (!(Number(ctx.result?.applied ?? 0) + Number(ctx.result?.absorbed ?? 0) > 0)) return;
  const isForm2 = hollowStage(k) === 2;
  const last = noteValue(k, N_COUNTER), turn = String(battle.turn);
  if ((!isForm2 && !isLow(ally)) || last === turn) return;
  setNote(k, N_COUNTER, turn);
  const done = isForm2 ? await getsugaCounter(battle, k, src) : await battle.counterAttack(k, src.id);
  if (!done) setNote(k, N_COUNTER, last);
}

// ───────────────────────── final skill ─────────────────────────

/** HP taken by the damage that brought him to 0 (= his HP before it). */
const lethalLoss = new WeakMap<Entity, number>();
const unshared = new WeakSet<DamageInput>();

function onLethal(battle: any, k: Entity, hook: any): void {
  const before = lethalLoss.get(k);
  lethalLoss.delete(k);
  if (hook.prevented || !before || noteValue(k, N_UNLOCKED) === null || noteValue(k, N_FINAL) === "spent") return;
  hook.prevented = true;
  k.hpZero = false; k.alive = true; k.dead = false; k.hp = before;
  const removed = [...k.statuses].filter(st => k.expireStatus(st)).map(st => st.def.id);
  battle.trace.push({ t: "UNDYING", id: k.id, by: FINAL_ID, keep: "FULL", hpAfter: GameMath.display(k.hp), removed, skill: FINAL });
  if (finalPending(k)) return;
  setNote(k, N_FINAL, "pending");
  grantExtraTurn(battle, k, FINAL);
}

/** Runs `fn` with the souls and passives of `v` alone silenced. */
async function withTargetSuppressed(battle: any, v: Entity, fn: () => Promise<unknown>): Promise<void> {
  const bus = battle.bus, prev = bus.suppressProvider;
  bus.suppressProvider = (id: number) => (id === v.id ? { passive: true, soul: true } : prev?.(id) ?? { passive: false, soul: false });
  try { await fn(); } finally { bus.suppressProvider = prev; }
}

const finalSkill: any = Object.freeze({
  name: FINAL, cost: 0, selectable: false, index: -1,
  ir: Object.freeze({ id: FINAL_ID, charId: 337, name: FINAL, cost: 0, hits: 1, damage: [{ ratio: ICHIGO.final, type: DamageType.NORMAL, base: "atk" }] }),
  pickTarget: (battle: any, self: Entity, enemies: Entity[]): Entity | null => {
    const cands = enemies.filter(v => v.alive && !untargetableInBetting(v));
    const pick = highestHp(cands);
    const chosen = pick?.target ?? cands[0] ?? null;
    battle.trace.push({ t: "AI_TARGET", actor: self.id, skill: FINAL, pool: "ENEMY", rule: pick?.rule ?? null, applied: !!pick, candidates: cands.map(v => v.id), chosen: chosen?.id ?? null });
    return chosen;
  },
  execute: async (battle: any, self: Entity, target: Entity) => {
    self.usedSkills.add(FINAL);
    battle.trace.push({ t: "SKILL_CAST", actor: self.id, skill: FINAL, cost: 0, target: target.id, hits: 1 });
    recordCast(self, FINAL, { targetId: target.id, paid: 0, fellBack: false });
    if (!target.alive) return;
    const input: DamageInput = { source: self, target, base: self.prop("atk") * ICHIGO.final / 100, rate: 1, type: DamageType.NORMAL };
    unshared.add(input);
    await withTargetSuppressed(battle, target, () =>
      battle.withinResolution({ id: "HIT:" + FINAL + "#1", type: "HIT" }, () => dealDamage(battle, input)));
  },
});

/** After the final skill he is defeated for good, unless it already won the battle. */
async function onFinalEnd(battle: any, k: Entity, ctx: any): Promise<void> {
  if (ctx?.actor?.id !== k.id || ctx.skill?.ir?.id !== FINAL_ID || !finalPending(k) || !k.alive) return;
  if (battle.teams[1 - k.teamId].victoryCount() === 0) return;
  setNote(k, N_FINAL, "spent");
  k.addStatus(fallenDef(), k.id, 1, PERSIST, [], 1);
  k.hp = 0;
  k.hpZero = true;
  await battle.resolveLethal(k, null);
}

/** His own defeat cannot be prevented: the effects that check `prevented` stand aside, the others are undone. */
function holdDefeat(k: Entity, hook: any, isLast: boolean): void {
  if (hook?.target?.id !== k.id || noteValue(k, N_FINAL) !== "spent") return;
  hook.prevented = !isLast;
  if (isLast) { k.hp = 0; k.hpZero = true; }
}

// ───────────────────────── hooks ─────────────────────────

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || !isIchigo(self)) return false;
  if (x?.id === PASSIVE_ID) { if (hollowStage(self) === 1) enterHollow(battle, self, 2); return true; }
  if (x?.id !== BASIC_ID && x?.id !== GETSUGA_ID) return false;
  countForm2Cast(battle, self);
  return true;
}

function gate(_battle: any, self: Entity, sk: any): string | null {
  if (!bettingActive() || sk?.ir?.id !== PASSIVE_ID || !self || !isIchigo(self)) return null;
  return hollowStage(self) === 1 ? null : "LOCKED: only castable in the first Hollow form";
}

function highestHp(cands: Entity[]): { target: Entity; rule: string } | null {
  const ratio = (v: Entity) => v.hp / v.maxHp;
  if (!cands.some(v => ratio(v) > ICHIGO.aiHp)) return null;
  return { target: cands.reduce((a, b) => (ratio(b) > ratio(a) ? b : a)), rule: "一护: 有敌方生命高于40% → 生命比例最高 (duel notes)" };
}

const target: BettingKit["target"] = (self, x, cands) =>
  (bettingActive() && x?.id === GETSUGA_ID && isIchigo(self) ? highestHp(cands) : null);

const ruleSkill: BettingKit["ruleSkill"] = (_battle, self) =>
  (bettingActive() && isIchigo(self) && finalPending(self) ? { skill: finalSkill, rule: "一护: 致命伤害后的新回合 → " + FINAL } : null);

function registerFinal(battle: any, k: Entity): void {
  const tag = "betting:337:";
  const reg = (id: string, code: string, priority: number, fn: (ctx: any) => Promise<void> | void) => {
    if (battle.bus.hasHandler(tag + id)) return;
    battle.bus.register({ id: tag + id, ownerId: 0, code, range: "ALL", priority, passive: false, fn: async (ctx: any) => { await fn(ctx); } });
  };
  reg("unshared", EV.BEFORE_DAMAGE, FIRST, ctx => { if (unshared.has(ctx?.input)) ctx.result.canBeShared = false; });
  reg("lethal-loss:" + k.id, EV.AFTER_DAMAGE, FIRST, ctx => {
    if (ctx?.input?.target?.id === k.id && k.hpZero && ctx.result.applied > 0) lethalLoss.set(k, ctx.result.applied);
  });
  reg("defeat-first:" + k.id, EV.DEATH_PREVENTION, FIRST, hook => holdDefeat(k, hook, false));
  reg("defeat-last:" + k.id, EV.DEATH_PREVENTION, LAST, hook => holdDefeat(k, hook, true));
  reg("final-end:" + k.id, EV.SKILL_END, LAST, ctx => onFinalEnd(battle, k, ctx));
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isIchigo);
  for (const k of units) {
    const tag = "betting:337:";
    registerOwnerHandler(battle, tag + "bar:" + k.id, k.id, EV.TURN_END, (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (a && a.teamId !== k.teamId && !isSummonUnit(a)) shiftBar(battle, k, ICHIGO.bar, "天锁斩月");
    }, "ALL");
    registerOwnerHandler(battle, tag + "pressure:" + k.id, k.id, EV.TURN_START, () => onTurnStart(battle, k));
    registerOwnerHandler(battle, tag + "counter:" + k.id, k.id, EV.AFTER_DAMAGE, (ctx: any) => onAllyDamaged(battle, k, ctx), "ALL");
    registerOwnerHandler(battle, tag + "lethal:" + k.id, k.id, EV.DEATH_PREVENTION, (hook: any) => onLethal(battle, k, hook));
    registerFinal(battle, k);
  }
  return units.map(k => ({ entityId: k.id, mechanic: "+8% bar per enemy turn · counter for allies below 40% HP · 4 Pressure => Hollow (+100% damage, -40% taken) · lethal damage => new turn, 600% ATK, then defeated for good" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [BASIC_ID]: { note: "+8% bar at the end of enemy turns runs in betting-ichigo337.ts (compiled pull on the cast removed)", patch: { timeline: [] } },
    [PASSIVE_ID]: { note: "Pressure, Hollow forms and counters run in betting-ichigo337.ts (compiled inert statuses and counter removed)", patch: { statusRefConditionOnly: [0, 1, 2], counter: null } },
  }),
  afterCast, gate, target, ruleSkill, install,
};
