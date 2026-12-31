// compile/betting-onikiri-reforged343.ts — 天剑韧心鬼切 (SP 343, Global "Onikiri Reforged") at max skill level. MAX (betting) mode only.
// Not the SSR 312 (betting-onikiri312.ts).
//
// Sources: data/kb/shikigami.full.json 343_01..03 (+ upgrade lines), buffs 3433_1 心剑 / 3434_1 危 / 3435_1 影切, tips_3433 影之分身 /
// 11 唯一效果 / 17 无法动作, KB AI row 343, duel notes; vdlonmyoji hero 343 and the onmyojicltl page: same text (an SP unit has no
// awakened line). kamigame.jp 天剣刃心鬼切 (read 2026-12-31): same mechanics, "the clone carries no soul effects". wiki.biligame.com: same text.
// Before this module: 真剑·韧心 only moved Onikiri's bar by +60% (three clauses added up) and silenced its target, 天剑·断恶斩 always
// cost 1 onibi. No damage reduction, block, Heart Sword, clone, Peril or lethal rule; the marks were inert.
//   真剑·韧心 (343_02, 0 onibi, unique effect: one per side) · passive part (sealed by passive suppression): -30% damage taken; +10%
//        action bar after each enemy turn until the first Heart Sword; a basic attack is blocked with 80% while able to act: no
//        damage, attacker silenced 1 turn, +10% bar, +20% damage (max 5). First lethal damage: skill 2 on its source, HP to 50%,
//        +30% bar, +100% crit RES for 1 turn, once per battle (user ruling on 回目).
//        [Cast] Heart Sword (control immunity), +40% bar, Shadow Slash and the clone on the target.
//        Shadow Slash: action bar cannot be changed; neither its bearer nor Onikiri counterattacks, assists or is challenged. It
//        leaves when the bearer's basic attack hits Onikiri or its counter reaches 5: +1 per basic attack taken, +3 per own turn
//        end. Heart Sword ends at the next own turn start without a mark.
//        Clone: repeats each attack of Onikiri's own turn on the marked enemy (same numbers, no soul effects).
//   无剑 (343_01) · 125% ATK (L5). 天剑·断恶斩 (343_03, 3 onibi; in Heart Sword 1 onibi and +40% bar after it) · 302% ATK, then Peril. The marked enemy uses a skill
//        => the clone hits it with 天剑·断恶斩 at -30% damage.
//        Peril (1 enemy, effect RES contest): -75% healing, -20 SPD, -20% DEF; the next 3 basic / skill hits it takes from anybody
//        ignore shields, cannot be shared and do not trigger its souls and passives; then it is gone.
//   AI (duel note "2 first, then 3; no unit with Shadow Slash => 2; clone and body pick random targets" + KB rows) · as written; both
//        attacks take an enemy below 20% HP first (KB), otherwise a random one; 真剑·韧心 the lowest HP ratio (compiled row).
// Readings (unverified):
//   · The clone is not a unit: it cannot be targeted, holds no summon slot and goes with Onikiri (as do the marks).
//   · The +3 also comes at the end of the turn that cast 真剑·韧心, so an untouched mark covers exactly one further own turn.
//   · One block roll and one count per basic attack, not per hit; a blocked basic counts and lifts the mark as well.
//   · A new Shadow Slash or Peril takes the place of the old one. "Uses a skill": not a basic, not an onibi-short fallback; the clone
//     answers right after that skill.
//   · Skill hits = direct damage: soul, reflected, indirect and conducted damage neither use nor get Peril. Passives a kit writes
//     as plain rules (not sealed by the event bus) are not stopped by Peril, as for Onikiri 312.
//   · No living enemy source for the lethal damage: the recovery comes without skill 2.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  PERSIST, STATUS_TICK_TAG, applyContested, bettingActive, ensureGlobalHandler, entityById, foeUnits, isSummonUnit, isVictim, markDef,
  noteValue, registerOwnerHandler, setNote, setStackedStatus, shiftBar, skillById, stacksOn, targetableFoes,
} from "./betting-shared.ts";
import { currentSkillOf, inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { castRecordOf } from "./cast-record.ts";

export const REFORGED = Object.freeze({
  basicRatio: 125, slashRatio: 302, cloneAnswer: 0.7, cost: 3, heartDiscount: 2, slashBar: 0.4,
  cut: 0.3, enemyTurnBar: 0.1, block: 0.8, blockBar: 0.1, blockDamage: 0.2, blockCap: 5, silenceTurns: 1,
  castBar: 0.4, countCap: 5, countPerTurn: 3,
  lethalHp: 0.5, lethalBar: 0.3, lethalCritRes: 1, lethalTurns: 1,
  perilHits: 3, perilHeal: 0.75, perilSpd: -20, perilDef: -0.2, aiLow: 0.2,
});
export const HEART_ID = "bet:3433_1", PERIL_ID = "bet:3434_1", SLASH_ID = "bet:3435_1", EDGE_ID = "bet:343_block", FIRM_ID = "bet:343_critRes";
const BASIC_ID = "343_01", HEART_SKILL = "343_02", ULT_ID = "343_03", HEART = "真剑·韧心", ULT = "天剑·断恶斩";
const N_COUNT = "343:count=", N_ENTERED = "343:entered=", N_LETHAL = "343:lethal=";
/** Bus priorities (higher runs first). */
const FIRST = 1000, BLOCK = 900, LAST = -1000;

const heartDef = () => markDef({ id: HEART_ID, name: "心剑", category: StatusCategory.COMMON_MARK, immuneTo: ["CONTROL"],
  desc: "【通用、印记】免疫控制效果，期间与带有「影切」印记的目标都不会发动反击、协战或受到邀战。" }, StatusBook);
const slashDef = () => markDef({ id: SLASH_ID, name: "影切", category: StatusCategory.COMMON_MARK, locksTimeline: true,
  desc: "【通用、印记】被影之分身锁定，无法受到改变行动条的效果。" }, StatusBook);
const perilDef = () => markDef({ id: PERIL_ID, name: "危", category: StatusCategory.DEBUFF_MARK,
  desc: "【减益、印记】减疗75%，减速20点，降低20%防御；接下来受到的3次普攻和技能伤害无视护盾、无法分担、不触发自身的御魂及被动。" }, StatusBook);
const edgeDef = () => markDef({ id: EDGE_ID, name: "真剑·格挡", category: StatusCategory.COMMON_MARK, desc: "每次触发格挡，伤害提升20%，最多叠加5层。" }, StatusBook);
const firmDef = () => markDef({ id: FIRM_ID, name: "真剑·暴击抵抗", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "增加100%暴击抵抗，持续1回合。" }, StatusBook);

export const isReforged = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, HEART_SKILL) && !!skillById(e, ULT_ID);
export const inHeartSword = (o: Entity): boolean => o.hasStatus(HEART_ID);
export const blockStacks = (o: Entity): number => stacksOn(o, EDGE_ID, o.id);
export const perilOn = (v: Entity): number => stacksOn(v, PERIL_ID);
export const slashCount = (o: Entity): number => Number(noteValue(o, N_COUNT) ?? 0);
const isUp = (e: Entity): boolean => e.alive && e.hp > 0;
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;
const hpRatio = (e: Entity): number => e.hp / Math.max(1, e.maxHp);
/** Unique effect: only the first copy of a side has a working 真剑·韧心. */
const isLead = (battle: any, o: Entity): boolean => (battle.teams[o.teamId].members as Entity[]).find(isReforged)?.id === o.id;
const isBasicSkill = (sk: any): boolean => /_01s?$/.test(String(sk?.ir?.id ?? ""));
const isBasicCast = (actor: Entity, sk: any): boolean => isBasicSkill(sk) || castRecordOf(actor, sk?.name)?.fellBack === true;

/** Damage of a basic attack or a skill itself (no soul, reflection, tick, indirect or conducted damage). */
const isDirect = (input: any): boolean => {
  const tag = String(input?.skillTag ?? "");
  return input?.type !== DamageType.INDIRECT && input?.type !== DamageType.CONDUCTION
    && !tag.startsWith("soul:") && !tag.startsWith("reflect:") && !tag.startsWith(STATUS_TICK_TAG);
};
const NOTHING = Object.freeze({ passive: false, soul: false });
/** Runs `fn` with the souls (and passives) of `unit` alone silent. */
async function withSilenced<T>(battle: any, unit: Entity, passive: boolean, fn: () => Promise<T>): Promise<T> {
  const bus = battle.bus, prev = bus.suppressProvider;
  bus.suppressProvider = (id: number) => {
    const base = prev?.(id) ?? NOTHING;
    return id === unit.id ? { passive: base.passive || passive, soul: true } : base;
  };
  try { return await fn(); } finally { bus.suppressProvider = prev; }
}

// ── Shadow Slash, Heart Sword ──
export const markedFoe = (battle: any, o: Entity): Entity | null =>
  foeUnits(battle, o).find(v => v.alive && stacksOn(v, SLASH_ID, o.id) > 0) ?? null;

function drop(battle: any, e: Entity, id: string, src: number, reason: string): void {
  const st = e.statuses.find(s => s.def.id === id && s.sourceId === src);
  if (st && e.expireStatus(st)) battle.trace.push({ t: "STATUS_EXPIRE", id: e.id, status: id, name: st.def.name, reason });
}
const traceApply = (battle: any, o: Entity, dst: Entity, def: any, ref: string, duration: number): void =>
  battle.trace.push({ t: "STATUS_APPLY", src: o.id, dst: dst.id, status: def.id, name: def.name, category: def.category, duration, ref, known: true, tag: null, skill: HEART });

function liftSlash(battle: any, o: Entity, reason: string): void {
  for (const v of battle.allEntities() as Entity[]) drop(battle, v, SLASH_ID, o.id, reason);
}

/** Effect of 真剑·韧心 on `v`. */
function drawTrueBlade(battle: any, o: Entity, v: Entity | null): void {
  setNote(o, N_ENTERED, 1);
  if (!inHeartSword(o)) {
    o.addStatus(heartDef(), o.id, 1, PERSIST, [], 1);
    traceApply(battle, o, o, heartDef(), "3433_1", PERSIST);
  }
  shiftBar(battle, o, REFORGED.castBar, HEART);
  if (!v?.alive || v.teamId === o.teamId) return;
  liftSlash(battle, o, "REPLACED");
  setNote(o, N_COUNT, 0);
  v.addStatus(slashDef(), o.id, 1, PERSIST, [], 1);
  traceApply(battle, o, v, slashDef(), "3435_1", PERSIST);
}

function count(battle: any, o: Entity, n: number, reason: string): void {
  if (!markedFoe(battle, o)) return;
  const next = Math.min(REFORGED.countCap, slashCount(o) + n);
  setNote(o, N_COUNT, next);
  battle.trace.push({ t: "STACKS", id: o.id, status: SLASH_ID, name: "影切计数", stacks: next, skill: HEART, reason });
  if (next >= REFORGED.countCap) liftSlash(battle, o, reason);
}

// ── basic attacks on Onikiri ──
/** Attack (its SKILL scope) → unit ids whose basic-attack rules it already ran → blocked or not. */
const attacks = new WeakMap<object, Map<string, boolean>>();

/** `fn` runs on the first hit of an attack; its later hits get the same answer (isNew = false). */
function oncePerAttack(battle: any, key: string, fn: () => boolean): { isNew: boolean; answer: boolean } {
  const scope = [...(battle.resolutionStack ?? [])].reverse().find((s: any) => s?.type === "SKILL");
  const seen = (scope && attacks.get(scope)) ?? new Map<string, boolean>();
  if (scope) attacks.set(scope, seen);
  const known = seen.get(key);
  if (known !== undefined) return { isNew: false, answer: known };
  const answer = fn();
  seen.set(key, answer);
  return { isNew: true, answer };
}
const isBasicOn = (battle: any, o: Entity, ctx: any): boolean => {
  const src: Entity | undefined = ctx?.input?.source;
  return !!src && ctx.input.target?.id === o.id && src.id !== o.id && isDirect(ctx.input) && isBasicCast(src, currentSkillOf(battle, src));
};

/** The mark: a basic attack of its bearer lifts it, any other one counts 1 of 5. */
function countBasic(battle: any, o: Entity, ctx: any): void {
  if (!isBasicOn(battle, o, ctx)) return;
  const src: Entity = ctx.input.source;
  oncePerAttack(battle, "count:" + src.id + ":" + o.id, () => {
    if (stacksOn(src, SLASH_ID, o.id) > 0) liftSlash(battle, o, "BEARER_BASIC_ATTACK");
    else count(battle, o, 1, "BASIC_ATTACK");
    return true;
  });
}

async function block(battle: any, o: Entity, ctx: any): Promise<void> {
  if (ctx?.cancelled || !isBasicOn(battle, o, ctx)) return;
  const src: Entity = ctx.input.source;
  const roll = oncePerAttack(battle, "block:" + src.id + ":" + o.id, () => {
    if (isActionPrevented(o.statusDefs())) return false;
    battle.rng.expect("reforged343_block");
    return battle.rng.testHit(REFORGED.block);
  });
  if (!roll.answer) return;
  ctx.cancelled = true;
  if (!roll.isNew) return;
  const stacks = setStackedStatus(o, edgeDef(), blockStacks(o) + 1, REFORGED.blockCap, o.id, [{ prop: "dmgDealtB", value: REFORGED.blockDamage, mode: "FIXED" }]);
  battle.trace.push({ t: "BLOCK", id: o.id, src: src.id, skill: HEART, stacks });
  shiftBar(battle, o, REFORGED.blockBar, HEART);
  if (src.teamId === o.teamId) return;
  await applyContested(battle, o, src, bearerTurnControl("silence"), null, REFORGED.silenceTurns + (inOwnTurn(battle, src) ? 1 : 0), [], { skill: HEART, ref: "CONTROL:silence" });
}

// ── Peril ──
const PERIL_EFFECTS: Array<{ prop: string; value: number; mode: "FIXED" | "ADD_RATE" }> = [
  { prop: "healDown", value: REFORGED.perilHeal, mode: "FIXED" }, { prop: "spd", value: REFORGED.perilSpd, mode: "FIXED" }, { prop: "def", value: REFORGED.perilDef, mode: "ADD_RATE" },
];
async function putPeril(battle: any, o: Entity, v: Entity): Promise<void> {
  if (!isUp(v) || v.teamId === o.teamId || perilOn(v) > 0) return;
  if (!await applyContested(battle, o, v, perilDef(), null, PERSIST, PERIL_EFFECTS, { skill: ULT, ref: "3434_1", stacks: REFORGED.perilHits, cap: REFORGED.perilHits })) return;
  for (const e of foeUnits(battle, o)) if (e.id !== v.id) drop(battle, e, PERIL_ID, o.id, "MOVED");
}

/** One of the 3 hits is used. */
function usePeril(battle: any, v: Entity): void {
  const st = v.statuses.find(s => s.def.id === PERIL_ID);
  if (!st) return;
  st.stacks -= 1;
  battle.trace.push({ t: "STACKS", id: v.id, status: PERIL_ID, name: "危", stacks: st.stacks, skill: ULT, reason: "HIT_TAKEN" });
  if (st.stacks <= 0) drop(battle, v, PERIL_ID, st.sourceId, "CONSUMED");
}

/** The very next HP change of `v` skips its shields. */
function skipShields(v: Entity): void {
  const host = v as any;
  if (Object.hasOwn(host, "mutateHp")) return;   // another kit already opened them
  host.mutateHp = (...args: any[]) => {
    delete host.mutateHp;
    const hidden = v.shields.filter(s => !s.broken);
    hidden.forEach(s => { s.broken = true; });
    try { return host.mutateHp(...args); } finally { hidden.forEach(s => { s.broken = false; }); }
  };
}
const perilWrapped = new WeakSet<object>();
const DEFEAT_CODES: ReadonlySet<string> = new Set([EV.LETHAL, EV.DEATH_PREVENTION, EV.DEATH]);

/** Peril covers a whole hit: every event of that damage (and of the defeat it causes) skips the bearer's souls and passives. */
function wrapPeril(battle: any): void {
  if (perilWrapped.has(battle.bus)) return;
  perilWrapped.add(battle.bus);
  const bus = battle.bus, dispatch = bus.dispatch.bind(bus);
  const pierced = new WeakSet<object>(), falling = new WeakSet<Entity>();
  const bearerOf = (code: string, ctx: any): Entity | null => {
    if (DEFEAT_CODES.has(code)) return ctx?.target && falling.has(ctx.target) ? ctx.target : null;
    const input = ctx?.input;
    if (!input?.target) return null;
    if (code === EV.BEFORE_DAMAGE && perilOn(input.target) > 0 && isDirect(input)) {
      pierced.add(input);
      ctx.result.canBeShared = false;
    }
    return pierced.has(input) && (code === EV.BEFORE_DAMAGE || code === EV.DAMAGE || code === EV.AFTER_DAMAGE) ? input.target : null;
  };
  bus.dispatch = async (code: string, ctx: any, ...rest: any[]): Promise<void> => {
    const v = bettingActive() ? bearerOf(code, ctx) : null;
    if (!v) return dispatch(code, ctx, ...rest);
    if (code === EV.AFTER_DAMAGE) { if (v.hpZero) falling.add(v); else falling.delete(v); }
    await withSilenced(battle, v, true, () => dispatch(code, ctx, ...rest));
    if (code === EV.DAMAGE) { usePeril(battle, v); skipShields(v); }
    if (code === EV.DEATH || (code === EV.DEATH_PREVENTION && ctx.prevented)) falling.delete(v);
  };
}

// ── attacks ──
const strike = (battle: any, o: Entity, v: Entity, ratio: number, id: string, lifesteal: any): Promise<any> =>
  battle.withinResolution({ id: "HIT:" + id, type: "HIT" }, () => battle.damage(o, v, o.prop("atk") * ratio / 100, DamageType.NORMAL, 1, lifesteal));

/** The clone's copy of an attack: Onikiri's stats, no soul effects. */
async function cloneStrike(battle: any, o: Entity, v: Entity, ratio: number, id: string, isUlt: boolean): Promise<void> {
  battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: "影之分身", target: v.id, effect: isUlt ? ULT : "无剑" });
  await withSilenced(battle, o, false, () => strike(battle, o, v, ratio, id, null));
  if (isUlt) await putPeril(battle, o, v);
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || (x?.id !== BASIC_ID && x?.id !== ULT_ID)) return null;
  const isUlt = x.id === ULT_ID;
  return {
    kind: isUlt ? "REFORGED343_SLASH" : "REFORGED343_BASIC",
    run: async (battle, o, hurt, primary) => {
      const v = primary?.alive && isVictim(o, primary) ? primary : targetableFoes(battle, o)[0];
      if (!v) return;
      hurt.push(v);
      const ratio = Number(x.damage?.[0]?.ratioMax ?? (isUlt ? REFORGED.slashRatio : REFORGED.basicRatio));
      await strike(battle, o, v, ratio, x.name + "#1", x.lifesteal ?? null);
      if (!isReforged(o)) return;
      if (isUlt) await putPeril(battle, o, v);
      const marked = isUp(o) && inOwnTurn(battle, o) ? markedFoe(battle, o) : null;
      if (!marked || !isUp(marked)) return;
      if (marked !== v) hurt.push(marked);
      await cloneStrike(battle, o, marked, ratio, x.name + "#2", isUlt);
    },
  };
}

function afterCast(battle: any, o: Entity, x: any, target?: Entity): boolean {
  if (!bettingActive() || (x?.id !== HEART_SKILL && x?.id !== ULT_ID) || !isReforged(o)) return false;
  if (x.id === ULT_ID) { if (o.alive && inHeartSword(o)) shiftBar(battle, o, REFORGED.slashBar, ULT); }
  else if (isLead(battle, o)) drawTrueBlade(battle, o, target ?? null);
  return true;
}

/** L4: the marked enemy used a skill. */
async function answerSkill(battle: any, o: Entity, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.actor;
  if (!v || !isUp(v) || !isUp(o) || stacksOn(v, SLASH_ID, o.id) < 1 || isBasicCast(v, ctx.skill)) return;
  await battle.withinResolution({ id: "SKILL:" + ULT, type: "SKILL" }, () =>
    cloneStrike(battle, o, v, Number(skillById(o, ULT_ID)?.ir?.damage?.[0]?.ratioMax ?? REFORGED.slashRatio) * REFORGED.cloneAnswer, ULT + "#1", true));
}

async function onLethal(battle: any, o: Entity, hook: any): Promise<void> {
  if (hook?.target?.id !== o.id || hook.prevented || noteValue(o, N_LETHAL) !== null) return;
  setNote(o, N_LETHAL, "used");
  hook.prevented = true;
  o.hp = 1; o.hpZero = false;
  battle.trace.push({ t: "UNDYING", id: o.id, by: HEART_SKILL, keep: "HALF", skill: HEART });
  const src = entityById(battle, hook.killerId ?? null);
  if (src && isUp(src) && src.teamId !== o.teamId) drawTrueBlade(battle, o, src);
  await battle.heal(o, o, o.maxHp * REFORGED.lethalHp - o.hp, { recover: true });
  shiftBar(battle, o, REFORGED.lethalBar, HEART);
  const turns = REFORGED.lethalTurns + (inOwnTurn(battle, o) ? 1 : 0);
  o.addStatus(firmDef(), o.id, 1, turns, [{ prop: "critRes", value: REFORGED.lethalCritRes, mode: "FIXED" }], 1);
  traceApply(battle, o, o, firmDef(), HEART_SKILL, turns);
}

// ── AI and cost ──
const cost = (_battle: any, o: Entity, sk: any, base: number): number =>
  (bettingActive() && (sk?.ir ?? sk)?.id === ULT_ID && inHeartSword(o) ? Math.max(0, base - REFORGED.heartDiscount) : base);

const gate = (battle: any, o: Entity, sk: any): string | null =>
  (bettingActive() && (sk?.ir ?? sk)?.id === HEART_SKILL && isReforged(o) && !isLead(battle, o) ? "UNIQUE_EFFECT" : null);

function ruleSkill(battle: any, o: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isReforged(o)) return null;
  if (isLead(battle, o) && !markedFoe(battle, o)) return { skill: skillById(o, HEART_SKILL), rule: "天剑韧心鬼切: 无影切单位 → 真剑·韧心 (duel note)" };
  const ult = skillById(o, ULT_ID), price = costOf(ult);
  if (!(price > 0) || battle.teams[o.teamId].orbs.canPay(price)) return { skill: ult, rule: "天剑韧心鬼切: 先二后三 → 天剑·断恶斩 (KB AI)" };
  return { skill: skillById(o, BASIC_ID), rule: "天剑韧心鬼切: 鬼火不足 → 无剑" };
}

/** Battle of each unit: a target rule gets no battle, and the random pick must use its RNG. */
const battleOf = new WeakMap<Entity, any>();

function target(o: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || (x?.id !== BASIC_ID && x?.id !== ULT_ID) || !isReforged(o)) return null;
  const foes = cands.filter(v => v.alive && v.teamId !== o.teamId), battle = battleOf.get(o);
  if (!foes.length || !battle) return null;
  const low = foes.filter(v => hpRatio(v) < REFORGED.aiLow);
  if (low.length) return { target: low.reduce((a, b) => (hpRatio(b) < hpRatio(a) ? b : a)), rule: "天剑韧心鬼切: 优先选择血量低于20%的单位 (KB)" };
  battle.rng.expect("reforged343_target");
  return { target: foes.length === 1 ? foes[0] : battle.rng.pick(foes), rule: "天剑韧心鬼切: 攻击目标随机 (duel note)" };
}

// ── installation ──
const turnsWrapped = new WeakSet<object>();
const isBarred = (e: Entity | null | undefined): boolean => bettingActive() && !!e && (inHeartSword(e) || e.hasStatus(SLASH_ID));

/** Heart Sword and Shadow Slash: no counterattack, assist or challenge (all of them forced out-of-turn basic attacks). */
function wrapTurns(battle: any): void {
  if (turnsWrapped.has(battle)) return;
  turnsWrapped.add(battle);
  const runPseudoTurn = battle.runPseudoTurn.bind(battle), counterAttack = battle.counterAttack.bind(battle);
  battle.counterAttack = async (defender: Entity, attackerId: number): Promise<boolean> => (isBarred(defender) ? false : counterAttack(defender, attackerId));
  battle.runPseudoTurn = async (actor: Entity, type: TurnType = TurnType.PSEUDO_TURN, forced?: any): Promise<void> => {
    if (type !== TurnType.PSEUDO_TURN || !isBasicSkill(forced?.skill) || !isBarred(actor)) return runPseudoTurn(actor, type, forced);
    battle.trace.push({ t: "ACTION_PREVENTED", actor: actor.id, by: [inHeartSword(actor) ? HEART_ID : SLASH_ID] });
  };
}

function installLead(battle: any, o: Entity): void {
  const id = (what: string): string => "betting:343:" + what + ":" + o.id;
  /** Rules of the marks and of the clone (cast effects): a passive seal does not stop them. */
  const rule = (what: string, code: string, range: "SELF" | "ALL", priority: number, fn: (ctx: any) => Promise<void> | void, passive = false): void => {
    if (battle.bus.hasHandler(id(what))) return;
    battle.bus.register({ id: id(what), ownerId: o.id, code, range, priority, passive, ...(passive ? { source: "PASSIVE" as const } : {}), fn: async (ctx: any) => { await fn(ctx); } });
  };
  rule("turn-start", EV.TURN_START, "SELF", FIRST, ctx => { if (isRealTurn(ctx?.type) && !markedFoe(battle, o)) drop(battle, o, HEART_ID, o.id, "NO_SHADOW_SLASH"); });
  rule("turn-end", EV.TURN_END, "SELF", LAST, ctx => { if (isRealTurn(ctx?.type)) count(battle, o, REFORGED.countPerTurn, "OWN_TURN_END"); });
  rule("count", EV.BEFORE_DAMAGE, "ALL", FIRST, ctx => countBasic(battle, o, ctx));
  rule("answer", EV.SKILL_END, "ALL", 0, ctx => answerSkill(battle, o, ctx));
  rule("block", EV.BEFORE_DAMAGE, "ALL", BLOCK, ctx => block(battle, o, ctx), true);
  registerOwnerHandler(battle, id("cut"), o.id, EV.BEFORE_DAMAGE, (ctx: any) => {
    if (ctx?.input?.target?.id === o.id && !ctx.cancelled && !ctx.result.ignoresModifiers) ctx.result.final *= 1 - REFORGED.cut;
  }, "ALL");
  registerOwnerHandler(battle, id("enemy-turn"), o.id, EV.TURN_END, (ctx: any) => {
    if (ctx?.actor && ctx.actor.teamId !== o.teamId && isRealTurn(ctx.type) && noteValue(o, N_ENTERED) === null) shiftBar(battle, o, REFORGED.enemyTurnBar, HEART);
  }, "ALL");
  registerOwnerHandler(battle, id("lethal"), o.id, EV.DEATH_PREVENTION, (ctx: any) => onLethal(battle, o, ctx));
}

function install(battle: any, entities: Entity[]): Installed {
  const units = bettingActive() ? entities.filter(isReforged) : [];
  if (!units.length) return [];
  installTurnTracker(battle);
  wrapTurns(battle);
  wrapPeril(battle);
  units.forEach(o => battleOf.set(o, battle));
  ensureGlobalHandler(battle, "betting:343:defeated", EV.DEATH, (ctx: any) => {
    const dead: Entity | undefined = ctx?.target;
    if (!dead?.dead) return;
    if (isReforged(dead)) { liftSlash(battle, dead, "ONIKIRI_DEFEATED"); drop(battle, dead, HEART_ID, dead.id, "ONIKIRI_DEFEATED"); }
    for (const st of dead.statuses.filter(s => s.def.id === SLASH_ID || s.def.id === PERIL_ID)) dead.expireStatus(st);
  });
  return units.map(o => {
    if (!isLead(battle, o)) return { entityId: o.id, mechanic: "天剑·断恶斩 and Peril only (真剑·韧心: unique effect, another copy of the side runs it)" };
    installLead(battle, o);
    return { entityId: o.id, mechanic: "真剑·韧心: -30% damage, 80% block of basics (silence, +20% damage x5), Heart Sword + Shadow Slash + clone, one lethal hit survived at 50% · 天剑·断恶斩 302% + Peril (3 piercing hits)" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [HEART_SKILL]: { note: "真剑·韧心: only an enemy-target cast; bar changes, block, silence and marks are run by betting-onikiri-reforged343.ts", patch: { targeting: ["敌方目标"], timeline: [], controlRefs: [], statusRefConditionOnly: [0, 1, 2] } },
    [ULT_ID]: { note: "天剑·断恶斩: 3 onibi, the L5 discount only counts in Heart Sword (KIT.cost); Peril and the clone are run by betting-onikiri-reforged343.ts", patch: { cost: REFORGED.cost, orb: { gain: 0, cost: REFORGED.cost }, statusRefConditionOnly: [0, 1] } },
  }),
  cost, damageHook, afterCast, ruleSkill, gate, target, install,
};
