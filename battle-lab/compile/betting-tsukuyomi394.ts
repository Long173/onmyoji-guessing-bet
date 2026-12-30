// compile/betting-tsukuyomi394.ts — 月读 (SSR 394, Global "Tsukuyomi") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 394_01..394_03 (+ upgrade lines), tips_3942 虚假之月, tips_11 唯一效果, tips_19 孤立,
// buff_3941_1 惑星, data/kb/ai.json row 394, duiyi.json ("无球二有球三"); vdlonmyoji hero 394 (its awakened line — the summon puts
// 2 Planets on every enemy — is already in the KB text). Before this module 惑星 was one inert layer on Tsukuyomi himself for 1 turn,
// the False Moon stood on the field without any effect, and the first-summon action bar did not exist.
//   空亡 (394_01) · 125% ATK (L5), compiled, kept; with his False Moon on the field it recovers 10% of its max HP.
//   虚诞月落 (394_02, 2 onibi) · summons the False Moon and puts 2 Planets on every enemy.
//        False Moon (tips_3942): 45% of his max HP, 100% DEF, 100% SPD, immune to debuffs and controls. Its turn: 2 Planets on
//        every enemy. Damage of transferred attacks and all-enemy attacks on it -50%. Lethal damage: it falls after the action.
//        Transfer: an enemy basic attack / single-target skill on another unit of his side goes to the Moon with its debuffs and
//        controls: 70% (L4) + 10% per full 30% of max HP the Moon has (100% from 90% HP). Also skills without damage.
//        L5 (tips_11): every enemy turn end (summons excluded) => +10% bar until his first summon.
//   月烬天极 (394_03, 3 onibi) · 4 hits of 56% ATK (L5) on every enemy, compiled, kept; then 2 Planets on the chosen target (L5).
//   惑星 Planet (own id bet:3941_1, max 5) · a bearer attacked during a unit's action: after that action 1 Planet detonates (3 for
//        Tsukuyomi's own attack): 55% of his ATK each, enemy souls not triggered, the False Moon recovers 5% of its max HP each.
//   AI (KB rows, hand-written) · no False Moon and the summon slot is free => 虚诞月落, else 月烬天极, else 空亡. The target of
//        月烬天极 (highest current HP) is the compiled KB rule.
// Readings (unverified — listed in the coverage note):
//   · One transfer roll per cast; the whole cast (hits, on-hit effects, debuffs) goes to the Moon. A skill with a single-target
//     and an all-enemy part only moves its single-target part. All-enemy skills are not transferred.
//   · Random-target hits: one roll per hit (user ruling 2026-12-24, betting-random-hit.ts). Only the hit moves, with what it carries.
//   · "每有30%最大血量" = current HP in full steps of 30% of max HP.
//   · An isolated target (孤立) and 骁浪海作斩 (334_03, always isolated) are not transferred.
//   · "最多触发1次" = once per attacked bearer and action, whatever the number of hits. The bearer needs the Planet when it is
//     hit: the 2 Planets of 月烬天极 on a target without any do not detonate in the same action. Allies' attacks count too;
//     indirect damage, status ticks and shared damage are no attacks.
//   · The detonation is normal damage (it can crit). It needs a living Tsukuyomi; the Planets and the Moon outlive him.
//   · Lethal damage leaves the Moon at 1 HP; it falls at the end of the action of the unit that struck it (or of the running
//     turn) and no recovery saves it.
//   · The rules belong to an active skill: passive suppression does not stop them.
// Not modelled: monster-only lines (85% Planet damage, 100 DEF ignored); attacks isolated by a condition (妖刀姬 …) are transferred;
//   kits that choose their own victims whatever the cast target is.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage, healTarget } from "../kernel/damage.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, entityById, noteValue, setNote, setStackedStatus,
  shiftBar, stacksOn, targetableFoes, untargetableInBetting, withEnemiesSuppressed, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { isAoeHit } from "./betting-scope.ts";
import { isShareDamage } from "./betting-amezaiku.ts";
import { targetModeOf } from "./skill-compiler.ts";
import { setRandomHitRule } from "./betting-random-hit.ts";

export const TSUKUYOMI = Object.freeze({
  moonHp: 0.45, moonDef: 1, moonCut: 0.5,
  transferBase: 0.7, transferStep: 0.1, hpStep: 0.3,
  basicRecover: 0.1, preSummonBar: 0.1,
  planetCap: 5, planetsPerGrant: 2, planetRatio: 0.55, planetRecover: 0.05, detonate: 1, detonateOwn: 3,
});
export const PLANET_ID = "bet:3941_1";
export const PLANET_TAG = STATUS_TICK_TAG + "394:planet";
export const MOON_NOTE = "tsukuyomi394:moon-of=";
const N_DYING = "tsukuyomi394:dying=";
const N_SUMMONED = "tsukuyomi394:summoned=";
const BASIC_ID = "394_01", MOONFALL_ID = "394_02", ASHES_ID = "394_03";
const PLANET = "惑星", MOON = "虚假之月", MOONFALL = "虚诞月落", ASHES = "月烬天极";
/** Skills whose attack always counts as isolated ("此次攻击视为孤立"). */
const ISOLATED_SKILLS: ReadonlySet<string> = new Set(["334_03"]);
const FIRST = 1000;
const EPS = 1e-9;

const planetDef = () => markDef({ id: PLANET_ID, name: PLANET, category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  desc: "【通用、印记】上限5层，任意目标行动攻击惑星后，引爆并移除1层，造成月读攻击55%伤害并恢复虚假之月5%的最大生命，不触发敌方御魂效果。月读攻击时，行动后引爆并移除3层。" }, StatusBook);

export const isTsukuyomi = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, MOONFALL_ID) && !!skillById(e, ASHES_ID);
const isMoon = (e: Entity): boolean => isSummonUnit(e) && noteValue(e, MOON_NOTE) !== null;
const summonsOf = (battle: any, teamId: number): Entity[] => (battle.teams[teamId]?.summons ?? []) as Entity[];
/** His False Moon, if on the field. */
export const moonOf = (battle: any, t: Entity): Entity | null =>
  summonsOf(battle, t.teamId).find(s => s.alive && noteValue(s, MOON_NOTE) === String(t.id)) ?? null;
export const planetsOn = (v: Entity, t: Entity): number => stacksOn(v, PLANET_ID, t.id);
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;

/** 70% + 10% per full 30% of max HP. */
export const transferChance = (hp: number, maxHp: number): number =>
  Math.min(1, TSUKUYOMI.transferBase + (maxHp > 0 ? Math.floor(hp / maxHp / TSUKUYOMI.hpStep + EPS) : 0) * TSUKUYOMI.transferStep);

// ───────────────────────── per-battle state of the running action ─────────────────────────

interface Cast { actor: Entity; target: Entity; moon: Entity | null }
interface Flow {
  /** Rolled casts being executed, innermost last. */
  running: readonly Cast[];
  /** Transferred cast waiting for its SKILL_END. */
  ended: { actor: Entity; skill: unknown; moon: Entity } | null;
  /** Last random-target hit, when a False Moon took it. */
  randomHit: { actor: Entity; moon: Entity } | null;
  /** Attacker id => Planet bearers it attacked, per Tsukuyomi. */
  attacked: ReadonlyMap<number, ReadonlyArray<{ owner: Entity; bearer: Entity }>>;
}
const FLOWS = new WeakMap<object, Flow>();
const flowOf = (battle: any): Flow => FLOWS.get(battle) ?? { running: [], ended: null, randomHit: null, attacked: new Map() };
const updateFlow = (battle: any, part: Partial<Flow>): void => { FLOWS.set(battle, { ...flowOf(battle), ...part }); };

// ───────────────────────── Planets ─────────────────────────

export function addPlanets(battle: any, t: Entity, v: Entity, skill: string): void {
  if (!v.alive || v.teamId === t.teamId) return;
  const stacks = setStackedStatus(v, planetDef(), planetsOn(v, t) + TSUKUYOMI.planetsPerGrant, TSUKUYOMI.planetCap, t.id, []);
  battle.trace.push({ t: "STACKS", id: v.id, status: PLANET_ID, name: PLANET, stacks, src: t.id, skill });
}
const planetsOnAll = (battle: any, t: Entity, skill: string): void => {
  for (const v of targetableFoes(battle, t)) addPlanets(battle, t, v, skill);
};

const isAttack = (ctx: any): boolean => {
  const type = ctx.input.type;
  return (type === DamageType.NORMAL || type === DamageType.TRUE)
    && !String(ctx.input.skillTag ?? "").startsWith(STATUS_TICK_TAG) && !isShareDamage(ctx);
};

/** Remembers the Planet bearers `source` attacks; they detonate at the end of its action. */
function noteAttack(battle: any, units: Entity[], ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, v: Entity | undefined = ctx?.input?.target;
  if (!src || !v || !isAttack(ctx)) return;
  const { attacked } = flowOf(battle);
  const known = attacked.get(src.id) ?? [];
  const fresh = units.filter(owner => planetsOn(v, owner) > 0 && !known.some(k => k.owner === owner && k.bearer === v))
    .map(owner => ({ owner, bearer: v }));
  if (fresh.length) updateFlow(battle, { attacked: new Map([...attacked, [src.id, [...known, ...fresh]]]) });
}

/** One Planet: 55% of his ATK (enemy souls not triggered), 5% max HP back to the False Moon. */
async function detonateOne(battle: any, t: Entity, v: Entity): Promise<void> {
  const stacks = setStackedStatus(v, planetDef(), planetsOn(v, t) - 1, TSUKUYOMI.planetCap, t.id, []);
  battle.trace.push({ t: "PASSIVE_PROC", actor: t.id, skill: PLANET, target: v.id, effect: "引爆并移除1层惑星，剩余 " + stacks });
  await withEnemiesSuppressed(battle, t, { soul: true, passive: false }, () =>
    battle.withinResolution({ id: "HIT:" + PLANET + "#1", type: "HIT" }, () => dealDamage(battle, {
      source: t, target: v, base: t.prop("atk") * TSUKUYOMI.planetRatio, rate: 1, type: DamageType.NORMAL, skillTag: PLANET_TAG,
    })));
  await recoverMoon(battle, t, TSUKUYOMI.planetRecover);
}

async function recoverMoon(battle: any, t: Entity, ratio: number): Promise<void> {
  const moon = moonOf(battle, t);
  if (moon && noteValue(moon, N_DYING) === null) await healTarget(battle, t, moon, moon.maxHp * ratio, { recover: true });
}

/** The action of `actor` is over: the Planets it attacked detonate. */
async function detonateAttacked(battle: any, actor: Entity | undefined): Promise<void> {
  const { attacked } = flowOf(battle);
  const hits = actor ? attacked.get(actor.id) : undefined;
  if (!actor || !hits) return;
  updateFlow(battle, { attacked: new Map([...attacked].filter(([id]) => id !== actor.id)) });
  for (const { owner, bearer } of hits) {
    const n = Math.min(planetsOn(bearer, owner), actor.id === owner.id ? TSUKUYOMI.detonateOwn : TSUKUYOMI.detonate);
    for (let i = 0; i < n && owner.alive && bearer.alive; i++) await detonateOne(battle, owner, bearer);
  }
}

// ───────────────────────── False Moon ─────────────────────────

const slotFull = (battle: any, t: Entity): boolean =>
  summonsOf(battle, t.teamId).filter(s => s.alive && s.caps.occupiesSummonSlot).length >= (battle.teams[t.teamId].summonSlots ?? 1);

export function summonMoon(battle: any, t: Entity): Entity | null {
  if (moonOf(battle, t)) return null;
  const moon: Entity | null = battle.addSummon(t, {
    tipsId: "3942", name: MOON, hp: { prop: "hp", ratio: TSUKUYOMI.moonHp }, inheritInitialStats: false,
    noAction: false, suppressSoul: false, suppressPassive: false, immuneTo: ["DEBUFF", "CONTROL"],
    inherit: [{ prop: "def", ratio: TSUKUYOMI.moonDef }],
    spdBonus: 0, onDefeatRevive: null, victoryRule: null, oncePerTarget: false, maxEntries: null,
    evidence: "tips_3942：免疫减益和控制效果，继承月读45%生命值，100%防御和100%速度",
  }, { hasSkills: false });
  if (!moon) return null;
  setNote(moon, MOON_NOTE, t.id);
  setNote(t, N_SUMMONED, 1);
  return moon;
}

function cutMoonDamage(battle: any, ctx: any): void {
  const moon: Entity | undefined = ctx?.input?.target, src: Entity | undefined = ctx?.input?.source;
  if (!moon || !src || !isMoon(moon) || ctx.result.ignoresModifiers) return;
  const { running, randomHit } = flowOf(battle);
  const isTransferred = running.some(c => c.moon === moon && c.actor === src) || (randomHit?.moon === moon && randomHit.actor === src);
  if (isTransferred || isAoeHit(battle, src)) ctx.result.final *= 1 - TSUKUYOMI.moonCut;
}

/** Lethal damage: the Moon stays until the action is over. */
function delayFall(battle: any, hook: any): void {
  const moon: Entity | undefined = hook?.target;
  if (!moon || hook.prevented || !isMoon(moon) || falling.has(moon)) return;
  hook.prevented = true;
  moon.hp = 1;
  moon.hpZero = false;
  if (noteValue(moon, N_DYING) !== null) return;
  setNote(moon, N_DYING, hook.killerId ?? 0);
  battle.trace.push({ t: "PASSIVE_PROC", actor: moon.id, skill: MOON, target: moon.id, effect: "受到致命伤害：目标行动后阵亡" });
}
/** Moons whose delayed defeat is being resolved. */
const falling = new WeakSet<Entity>();

/** `actor` = null: whatever unit struck it (the turn is over). */
async function settleFalls(battle: any, actor: Entity | null): Promise<void> {
  for (const moon of [0, 1].flatMap(team => summonsOf(battle, team))) {
    const killer = moon.alive ? noteValue(moon, N_DYING) : null;
    if (killer === null || (actor && String(actor.id) !== killer)) continue;
    falling.add(moon);
    moon.hp = 0;
    moon.hpZero = true;
    await battle.resolveLethal(moon, Number(killer));
  }
}

// ───────────────────────── transfer ─────────────────────────

/** The skill has a single-target part aimed at an enemy. */
function isSingleTarget(ir: any): boolean {
  if (!ir || ISOLATED_SKILLS.has(String(ir.id))) return false;
  const segments: any[] = Array.isArray(ir.damageSegments) ? ir.damageSegments : [];
  const mode = targetModeOf(ir);
  // An attack compiled as ALLY_ONE (its text also names an ally) is aimed at an enemy here.
  return mode === "ENEMY_ONE" || (mode === "ALLY_ONE" && ir.damage?.length > 0) || (segments.length >= 2 && segments.some(s => s.scope !== "ENEMY_ALL"));
}

/** The False Moon that takes this cast instead of `target`, or null. One roll. */
function rollTransfer(battle: any, actor: Entity, ir: any, target: Entity): Entity | null {
  return isSingleTarget(ir) ? rollMoon(battle, actor, target, ir.name) : null;
}

/** One transfer roll for an attack of `actor` on `target`: the False Moon that takes it, or null. */
function rollMoon(battle: any, actor: Entity, target: Entity, skill: string): Entity | null {
  if (target.teamId === actor.teamId || !target.alive || isMoon(target)) return null;
  if (target.statuses.some(s => s.def.name === "孤立")) return null;
  const moon = summonsOf(battle, target.teamId).find(s => s.alive && isMoon(s) && !untargetableInBetting(s));
  if (!moon) return null;
  battle.rng.expect("tsukuyomi394:transfer");
  if (!battle.rng.testHit(transferChance(moon.hp, moon.maxHp))) return null;
  battle.trace.push({ t: "RETARGET", actor: actor.id, skill, from: target.id, target: moon.id, rule: "虚假之月：单体攻击及其附带的减益和控制效果转移至虚假之月" });
  return moon;
}

/** One hit on a randomly picked unit (betting-random-hit.ts). */
function randomHitRule(battle: any, attacker: Entity, picked: Entity): Entity {
  const moon = rollMoon(battle, attacker, picked, "随机目标");
  updateFlow(battle, { randomHit: moon ? { actor: attacker, moon } : null });
  return moon ?? picked;
}

const wrapped = new WeakSet<object>();
/** Every cast of `e`'s skills may be transferred (counters and assists included: they run through execute as well). */
function wrapSkills(e: Entity): void {
  for (const sk of (e.skills ?? []) as any[]) {
    if (typeof sk?.execute !== "function" || wrapped.has(sk)) continue;
    wrapped.add(sk);
    const execute = sk.execute;
    sk.execute = async (battle: any, self: Entity, target: Entity, ctx?: any, opts?: any) => {
      // Passive triggers run single effect slots through execute: not a cast.
      const isCast = bettingActive() && !!target && !ctx && !opts?.statusOnly && !opts?.onlyStatusSlots && !opts?.onlyEffectSlots;
      const outer = flowOf(battle).running.at(-1);
      // An onibi-short skill calls the basic attack on the same target: the roll is already made.
      const isFallback = outer?.actor === self && (outer.moon ?? outer.target) === target;
      if (!isCast || isFallback) return execute(battle, self, target, ctx, opts);
      const moon = rollTransfer(battle, self, sk.ir, target);
      const cast: Cast = { actor: self, target, moon };
      updateFlow(battle, { running: [...flowOf(battle).running, cast] });
      try { return await execute(battle, self, moon ?? target, ctx, opts); } finally {
        updateFlow(battle, {
          running: flowOf(battle).running.filter(c => c !== cast),
          ended: moon ? { actor: self, skill: sk, moon } : null,
        });
      }
    };
  }
}

/** Rules that read the target at SKILL_END (assists, "attacked by" counters) see the unit that was really hit. */
function retargetSkillEnd(battle: any, ctx: any): void {
  const { ended } = flowOf(battle);
  if (!ended) return;
  updateFlow(battle, { ended: null });
  if (ctx?.actor === ended.actor && ctx.skill === ended.skill) ctx.target = ended.moon;
}

// ───────────────────────── casts, AI ─────────────────────────

async function afterCast(battle: any, t: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || ![BASIC_ID, MOONFALL_ID, ASHES_ID].includes(x?.id) || !isTsukuyomi(t)) return false;
  if (!t.alive) return true;
  if (x.id === BASIC_ID) await recoverMoon(battle, t, TSUKUYOMI.basicRecover);
  else if (x.id === ASHES_ID) { if (target) addPlanets(battle, t, target, ASHES); }
  else if (summonMoon(battle, t)) planetsOnAll(battle, t, MOONFALL);
  return true;
}

function gate(battle: any, t: Entity, sk: any): string | null {
  if (!bettingActive() || (sk?.ir?.id ?? sk?.id) !== MOONFALL_ID || !isTsukuyomi(t)) return null;
  if (moonOf(battle, t)) return "月读: 虚假之月已在场";
  return slotFull(battle, t) ? "月读: 召唤物位已被占用" : null;
}

function ruleSkill(battle: any, t: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isTsukuyomi(t)) return null;
  const canPay = (sk: any): boolean => !!sk && (!(costOf(sk) > 0) || battle.teams[t.teamId].orbs.canPay(costOf(sk)));
  const basic = skillById(t, BASIC_ID), moonfall = skillById(t, MOONFALL_ID), ashes = skillById(t, ASHES_ID);
  const canSummon = !moonOf(battle, t) && !slotFull(battle, t);
  if (canSummon && canPay(moonfall)) return { skill: moonfall, rule: "月读: 不存在虚假之月且召唤物位未被占用 → 虚诞月落 (KB AI)" };
  if (!canSummon && canPay(ashes)) return { skill: ashes, rule: "月读: 否则 → 月烬天极 (KB AI)" };
  return basic ? { skill: basic, rule: "月读: 鬼火不足 → 空亡" } : null;
}

// ───────────────────────── installation ─────────────────────────

function registerRules(battle: any, units: Entity[]): void {
  const reg = (id: string, code: string, priority: number, fn: (ctx: any) => Promise<void> | void): void => {
    if (battle.bus.hasHandler("betting:394:" + id)) return;
    battle.bus.register({ id: "betting:394:" + id, ownerId: 0, code, range: "ALL", priority, passive: false, fn: async (ctx: any) => { await fn(ctx); } });
  };
  reg("wrap", EV.SKILL_SELECT, FIRST, () => { for (const e of battle.allEntities() as Entity[]) wrapSkills(e); });
  reg("skill-end", EV.SKILL_END, FIRST, ctx => retargetSkillEnd(battle, ctx));
  reg("note-attack", EV.BEFORE_DAMAGE, 0, ctx => noteAttack(battle, units, ctx));
  reg("moon-cut", EV.BEFORE_DAMAGE, 0, ctx => cutMoonDamage(battle, ctx));
  reg("moon-lethal", EV.DEATH_PREVENTION, 0, hook => delayFall(battle, hook));
  setRandomHitRule(battle, randomHitRule);
  reg("action-end", EV.ACTION_END, 0, async ctx => {
    updateFlow(battle, { randomHit: null });
    await settleFalls(battle, ctx?.actor ?? null);
    await detonateAttacked(battle, ctx?.actor);
  });
  reg("turn-end", EV.TURN_END, 0, async () => {
    updateFlow(battle, { attacked: new Map() });
    await settleFalls(battle, null);
  });
  reg("turn-start", EV.TURN_START, FIRST, async ctx => {
    await settleFalls(battle, null);
    const moon: Entity | undefined = ctx?.actor;
    if (!moon?.alive || !isMoon(moon) || !isRealTurn(ctx.type)) return;
    const owner = entityById(battle, Number(noteValue(moon, MOON_NOTE)));
    if (owner) planetsOnAll(battle, owner, MOON);
  });
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isTsukuyomi);
  if (!units.length) return [];
  registerRules(battle, units);
  return units.map(t => {
    registerOwnerHandler(battle, "betting:394:pre-summon-bar:" + t.id, t.id, EV.TURN_END, (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (!a || a.teamId === t.teamId || isSummonUnit(a) || !isRealTurn(ctx.type) || noteValue(t, N_SUMMONED) !== null) return;
      shiftBar(battle, t, TSUKUYOMI.preSummonBar, MOONFALL);
    }, "ALL", { passive: false });
    return { entityId: t.id, mechanic: "虚诞月落: False Moon (45% HP, 100% DEF / SPD, takes enemy single-target casts on its side: 70% + 10% per 30% HP, -50% damage from them and from all-enemy attacks, falls after the action), +10% bar per enemy turn until the first summon · 惑星: 55% ATK per detonation after an attack (3 for his own), Moon +5% HP; 2 on all enemies on the summon and on each Moon turn, 2 on the target of 月烬天极 · 空亡: Moon +10% HP" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [MOONFALL_ID]: { note: "虚诞月落: the False Moon and the Planets run in betting-tsukuyomi394.ts (compiled form and self-applied 惑星 removed)", patch: { statusRefConditionOnly: [0], forms: [] } },
    [ASHES_ID]: { note: "月烬天极: the Planets go to the chosen target in betting-tsukuyomi394.ts (compiled slot gave 1 to himself)", patch: { statusRefConditionOnly: [0] } },
  }),
  afterCast, gate, ruleSkill, install,
};
