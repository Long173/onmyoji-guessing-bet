// compile/betting-itsumade286.ts — 以津真天 (SR 286, Global "Itsumade") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 286_01..286_03 (+ upgrade lines), buffs 2862_1 黄金羽, tips_9 协战; vdlonmyoji
// hero/286.json (user-trusted; its awakened 黄金羽 text is the KB text); KB AI row 286. For two caps the text leaves open:
// kamigame.jp (以津真天 page) and 17173.com (2017-04-26 guide), see "Readings".
// Before this module: the basic attack always hit 4 times, 千羽风之舞 hit twice and put a Golden Feather without numbers on
// every enemy, and the passive had no feather count, no healing reduction / Vulnerability, no assist and no death effect.
//   风之舞 (286_01) · 85% ATK (L5) per hit; 1 hit, +1 per own Golden Feather (not on a counterattack), +1 per Golden Feather
//        on the target, at most 4 hits.
//   黄金羽 (286_02, passive, sealed by passive suppression)
//        · turn start: +1 to 3 (random) Golden Feathers.
//        · each time she takes damage from an enemy, 1 own feather moves to him (max 3): healing received -10% / -30% / -60%
//          and damage taken +10% / +30% / +60% at 1 / 2 / 3 stacks (L5), no duration.
//        · an ally's basic attack on an enemy with feathers: 50% to assist with 风之舞 (tips_9; awakened line).
//        · when she dies: 40% ATK per stack to every enemy with feathers, then those stacks are consumed.
//   千羽风之舞 (286_03, 3 onibi) · 72% ATK (L5) on all enemies, 36% on all enemies per own feather, then 40% per stack on each
//        enemy with feathers; then those stacks and her own feathers are consumed.
// AI (KB, compiled): 千羽风之舞 with 2+ enemies left, else the basic attack; basic target below 30% HP first.
// Readings (unverified):
//   · Own feathers cap at 3 and the basic at 4 hits in all, not 4 extra: kamigame "最大で7回攻撃（自身で1+3回、敵で3回）",
//     "最大4回攻撃"; 17173 "普攻至多4段".
//   · "消耗所有层数" of 千羽风之舞 = the feathers of the enemies and her own ones (user ruling 2026-12-30).
//   · Moving a feather is contested by effect RES like other debuffs without a written chance; a resisted feather is lost.
//     At 3 stacks on the attacker, or when she has none, nothing moves. Indirect damage from an enemy counts as damage.
//   · Assist: allied shikigami's basics in real turns only (not their counters / assists, not summons), target still alive.
//   · Own and enemy feathers can be dispelled (状态, not 印记); the own ones count as a buff.
//   · Feathers are counted when an attack starts; the per-feather hits on enemies read each stack count when they land.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus, stacksOn,
  applyContested, passiveSuppressed, targetableFoes, foeUnits, untargetableInBetting, PERSIST,
} from "./betting-shared.ts";
import { castRecordOf } from "./cast-record.ts";

export const ITSUMADE = Object.freeze({
  basicRatio: 85, basicMaxHits: 4,
  gainMin: 1, gainMax: 3, cap: 3, perStack: Object.freeze([0, 0.1, 0.3, 0.6]),
  assist: 0.5, burstRatio: 40,
  danceRatio: 72, danceFeatherRatio: 36,
});
export const OWN_ID = "bet:2862_1_own", FEATHER_ID = "bet:2862_1";
const FEATHER = "黄金羽";

const ownDef = () => markDef({ id: OWN_ID, name: FEATHER, category: StatusCategory.BUFF_STATE, dispellable: true, removable: true,
  desc: "【状态】以津真天持有的黄金羽，上限3层。普攻每层增加1次攻击次数；受到伤害时，将1层转为附加至伤害者。" }, StatusBook);
const featherDef = () => markDef({ id: FEATHER_ID, name: FEATHER, category: StatusCategory.DEBUFF_STATE, dispellable: true, removable: true,
  desc: "【减益、状态】上限3层。造成减疗、易伤效果，根据层数为10%、30%、60%。" }, StatusBook);

export const isItsumade = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "286_01") && !!skillById(e, "286_02");
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;

// ───────────────────────── Golden Feathers ─────────────────────────

export const ownFeathers = (k: Entity): number => stacksOn(k, OWN_ID, k.id);
export const feathersOn = (v: Entity, k: Entity): number => stacksOn(v, FEATHER_ID, k.id);

function setOwn(battle: any, k: Entity, n: number, why: string): void {
  const before = ownFeathers(k);
  const stacks = setStackedStatus(k, ownDef(), n, ITSUMADE.cap, k.id, []);
  battle.trace.push({ t: "STACKS", id: k.id, status: OWN_ID, name: FEATHER, before, stacks, skill: FEATHER, reason: why });
}

/** Healing reduction and Vulnerability follow the stack count (10 / 30 / 60%, not linear). */
function setFeathers(battle: any, k: Entity, v: Entity, n: number, why: string): void {
  const before = feathersOn(v, k);
  const next = Math.max(0, Math.min(ITSUMADE.cap, n));
  const each = next > 0 ? ITSUMADE.perStack[next] / next : 0;
  const stacks = setStackedStatus(v, featherDef(), next, ITSUMADE.cap, k.id,
    [{ prop: "dmgTakenD", value: each, mode: "FIXED" }, { prop: "healDown", value: each, mode: "FIXED" }]);
  battle.trace.push({ t: "STACKS", id: v.id, src: k.id, status: FEATHER_ID, name: FEATHER, before, stacks, skill: FEATHER, reason: why });
}

function onTurnStart(battle: any, k: Entity, ctx: any): void {
  if (!bettingActive() || ctx?.actor?.id !== k.id || !isRealTurn(ctx.type)) return;
  battle.rng.expect("itsumade286_feathers");
  setOwn(battle, k, ownFeathers(k) + battle.rng.int(ITSUMADE.gainMin, ITSUMADE.gainMax), "回合开始时，获得随机1-3层");
}

/** She takes damage: 1 own feather moves to the damage dealer. */
async function onDamaged(battle: any, k: Entity, ctx: any): Promise<void> {
  const src: Entity | undefined = ctx?.input?.source;
  if (!bettingActive() || ctx?.input?.target?.id !== k.id || !(ctx.result?.final > 0)) return;
  if (!src?.alive || !(src.hp > 0) || src.teamId === k.teamId) return;
  const own = ownFeathers(k), before = feathersOn(src, k);
  if (own < 1 || before >= ITSUMADE.cap) return;
  setOwn(battle, k, own - 1, "受到伤害：1层转为附加至伤害者");
  const landed = await applyContested(battle, k, src, featherDef(), null, PERSIST, [], { skill: FEATHER, ref: "buff_2862_1", cap: ITSUMADE.cap });
  if (landed) setFeathers(battle, k, src, before + 1, "受到伤害：1层转为附加至伤害者");
}

// ───────────────────────── attacks ─────────────────────────

const strike = (battle: any, k: Entity, v: Entity, ratio: number, name: string, n: number): Promise<any> =>
  battle.withinResolution({ id: "HIT:" + name + "#" + n, type: "HIT" }, () =>
    dealDamage(battle, { source: k, target: v, base: k.prop("atk") * ratio / 100, rate: 1, type: DamageType.NORMAL }));

/** 40% ATK per stack on every enemy with feathers, then the stacks are consumed. Works for a defeated Itsumade too. */
async function burst(battle: any, k: Entity, name: string, canGoOn: () => boolean): Promise<void> {
  for (const v of foeUnits(battle, k)) {
    const stacks = feathersOn(v, k);
    for (let h = 1; h <= stacks && v.alive && canGoOn(); h++) await strike(battle, k, v, ITSUMADE.burstRatio, name, h);
    if (stacks > 0 && v.alive) setFeathers(battle, k, v, 0, "消耗所有层数");
  }
}

/** Itsumades counterattacking through battle.counterAttack right now, per battle. */
const countering = new WeakMap<object, Set<number>>();

/** Counterattacks are remembered while they run (own feathers then add no hit). */
function trackCounters(battle: any): void {
  if (countering.has(battle) || typeof battle.counterAttack !== "function") return;
  const running = new Set<number>();
  countering.set(battle, running);
  const original = battle.counterAttack.bind(battle);
  battle.counterAttack = async (defender: Entity, attackerId: number): Promise<boolean> => {
    if (!bettingActive() || !defender || !isItsumade(defender) || running.has(defender.id)) return original(defender, attackerId);
    running.add(defender.id);
    try { return await original(defender, attackerId); } finally { running.delete(defender.id); }
  };
}

export function basicHits(battle: any, k: Entity, v: Entity): number {
  const own = countering.get(battle)?.has(k.id) ? 0 : ownFeathers(k);
  return Math.min(ITSUMADE.basicMaxHits, 1 + own + feathersOn(v, k));
}

async function claws(battle: any, k: Entity, v: Entity, name: string): Promise<void> {
  const hits = basicHits(battle, k, v);
  for (let h = 1; h <= hits && k.alive && v.alive; h++) await strike(battle, k, v, ITSUMADE.basicRatio, name, h);
}

async function dance(battle: any, k: Entity, foes: readonly Entity[], name: string): Promise<void> {
  const ratios = [ITSUMADE.danceRatio, ...Array(ownFeathers(k)).fill(ITSUMADE.danceFeatherRatio)];
  for (const [i, ratio] of ratios.entries()) {
    for (const v of foes) if (k.alive && v.alive) await strike(battle, k, v, ratio, name, i + 1);
  }
  await burst(battle, k, name, () => k.alive);
  if (k.alive && ownFeathers(k) > 0) setOwn(battle, k, 0, "消耗所有层数");
}

function damageHook(x: any): Hook | null {
  if (!bettingActive()) return null;
  if (x?.id === "286_01") return {
    kind: "ITSUMADE286_CLAWS",
    run: async (battle, k, hurt, primary) => {
      if (!primary) return;
      hurt.push(primary);
      await claws(battle, k, primary, x.name);
    },
  };
  if (x?.id === "286_03") return {
    kind: "ITSUMADE286_DANCE",
    run: async (battle, k, hurt) => {
      const foes = targetableFoes(battle, k);
      hurt.push(...foes);
      await dance(battle, k, foes, x.name);
    },
  };
  return null;
}

// ───────────────────────── assist and death ─────────────────────────

/** The skill that ended was a normal attack (an onibi-short skill falls back to one). */
const wasBasic = (actor: Entity, sk: any): boolean =>
  /_01s?$/.test(String(sk?.ir?.id ?? "")) || !!castRecordOf(actor, sk?.name)?.fellBack;

async function onAllyBasic(battle: any, k: Entity, ctx: any): Promise<void> {
  const { actor, skill, target, type } = ctx ?? {};
  if (!bettingActive() || !actor || actor.id === k.id || actor.teamId !== k.teamId || isSummonUnit(actor) || !isRealTurn(type)) return;
  if (!target?.alive || target.teamId === k.teamId || untargetableInBetting(target) || feathersOn(target, k) < 1) return;
  if (!wasBasic(actor, skill) || isActionPrevented(k.statusDefs())) return;
  const basic = skillById(k, "286_01");
  if (!basic) return;
  battle.rng.expect("itsumade286_assist");
  if (!battle.rng.testHit(ITSUMADE.assist)) return;
  battle.trace.push({ t: "ASSIST", actor: k.id, ally: actor.id, target: target.id, skill: basic.name, chance: ITSUMADE.assist, clause: "带有黄金羽的敌方被普攻时，以津真天有50%概率协战" });
  await battle.runPseudoTurn(k, TurnType.PSEUDO_TURN, { skill: basic, target });
}

async function onDeath(battle: any, ctx: any): Promise<void> {
  const k: Entity | undefined = ctx?.target;
  if (!bettingActive() || !k?.dead || !isItsumade(k) || passiveSuppressed(k)) return;
  if (!foeUnits(battle, k).some(v => feathersOn(v, k) > 0)) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: FEATHER, effect: "阵亡时，对带有黄金羽的敌人造成层数次攻击40%伤害" });
  await burst(battle, k, FEATHER, () => true);
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isItsumade);
  if (!units.length) return [];
  ownDef(); featherDef();
  trackCounters(battle);
  ensureGlobalHandler(battle, "betting:286:death", EV.DEATH, (ctx: any) => onDeath(battle, ctx));
  return units.map(k => {
    const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void) =>
      registerOwnerHandler(battle, "betting:286:" + id + ":" + k.id, k.id, code, fn, "ALL");
    reg("turn", EV.TURN_START, ctx => onTurnStart(battle, k, ctx));
    reg("damaged", EV.AFTER_DAMAGE, ctx => onDamaged(battle, k, ctx));
    reg("assist", EV.SKILL_END, ctx => onAllyBasic(battle, k, ctx));
    return { entityId: k.id, mechanic: "黄金羽: +1-3 per turn (max 3), 1 moves to whoever damages her (healing -10/30/60%, Vulnerability +10/30/60%), 50% assist on allied basics against a bearer, 40% ATK per stack at death · 风之舞 85% x up to 4 · 千羽风之舞 72% + 36% per own feather on all, 40% per enemy stack" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "286_01": { note: "风之舞: the number of hits (1 to 4) comes from the feathers, counted by betting-itsumade286.ts", patch: { hits: 1 } },
    "286_02": { note: "黄金羽: feathers, assist and death effect run in betting-itsumade286.ts", patch: { statusRefConditionOnly: [0, 1, 2, 3, 4] } },
    "286_03": { note: "千羽风之舞: hits run by betting-itsumade286.ts damageHook; the feathers are a condition, never applied by the cast", patch: { statusRefConditionOnly: [0, 1, 2], targeting: ["敌方全体"] } },
  }),
  damageHook,
  install,
};
