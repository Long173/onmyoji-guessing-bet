// compile/betting-kagura-sadaharu500.ts — 神乐&定春 (collab SSR 500, Global "Kagura & Sadaharu") at max skill level. MAX (betting) only.
//
// Sources: data/kb/shikigami.full.json 500_01..500_03 (+ upgrade lines), buff_5001_1 定春重击 / buff_5002_1 吐槽, tips_5003
// 伞之盾, tips 9 / 11 / 17; vdlonmyoji hero/500.json (no separate awakened text, no sub-skills: same lines as the KB);
// KB AI row 500 ("3技能" always, target "优先选择没有护盾的友方单位"); duiyi.json ("三技能随机？", with a question mark).
// Before this module both debuffs of the basic did nothing (no effect, no tick, no 3-stack cap) and its dispel was missing;
// the shield was dispellable, endless, piled up, had no indirect damage cut and no refill; the ally got no action bar;
// the passive did not run at all.
//   上吧，定春！ (500_01) · 40% ATK (L4) then 吐槽 on the target, 85% ATK then 定春重击, both 2 turns; then dispels 1 buff
//        status (L5).
//          吐槽 · -20% DEF, -50% effect RES. Does not stack.
//          定春重击 · before the bearer's turn: indirect damage of 33% ATK per stack, max 3 stacks.
//   守护必达 (500_02, passive, Effective Exclusively per side, sealed by passive suppression)
//        · an ally with 伞之盾 used a single-target skill on an enemy in its own turn: she assists with her basic.
//        · an ally with 伞之盾 receives a debuff / control from an enemy: she counterattacks it, max 4 times per turn.
//        · an enemy with 定春重击 takes single-target damage: +5% own bar, once per attack.
//   全力以赴 (500_03, 2 onibi) · 伞之盾 on one ally for 3 turns, +30% bar for that ally and for herself.
//          伞之盾 · undispellable, 220% of her ATK (L3), at most 200% of the bearer's max HP; -60% indirect damage taken.
//        · her damage refills every 伞之盾 of her side by 80% of it, up to 220% ATK, and renews the 3 turns (L4).
//        · end of her own turn, if she is able to act: 伞之盾 on herself (L5).
//   AI · KB skill rule compiled correctly (kept). Target: a random ally among those without a shield (KB + duel note).
// Readings (unverified):
//   · "依次…分别": 吐槽 lands before the second hit, so that hit already meets the lower DEF.
//   · 定春重击 deals 33% per stack. Neither debuff has a written chance: contested by effect RES like every enemy debuff.
//   · A unit holds one 伞之盾: a new one fills it up and renews it, it does not add up.
//   · She counts as an ally for the counterattack and for the refill (her L5 shield), not for the assist.
//   · Assist: resolved after the ally's skill, if the target is still alive. "Single-target" = a damage skill on one enemy.
//   · Counterattack: resolved after the enemy's skill; the ally must still hold its shield then. Each debuff applied is one
//     trigger. As everywhere, no counterattack to a counterattack / assist.
//   · Damage for the +5% bar: skill hits that are not AoE. Ticks, soul damage and other indirect damage do not count.
//   · The refill counts all her damage, the 定春重击 ticks and the part absorbed by shields included.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, ensureShieldTicker,
  grantTimedShield, applyContested, isDebuffOrControl, entityById, shiftBar, noteValue, setNote, untargetableInBetting,
  STATUS_TICK_TAG, isVictim
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn, currentSkillOf, isAoeHit } from "./betting-scope.ts";
import { castRecordOf } from "./cast-record.ts";
import { targetModeOf } from "./skill-compiler.ts";

export const KAGURA = Object.freeze({
  kaguraRatio: 0.4, sadaharuRatio: 0.85, debuffTurns: 2,
  retortDef: 0.2, retortRes: 0.5, strikeTick: 0.33, strikeCap: 3,
  counterCap: 4, markBar: 0.05,
  shieldRatio: 2.2, shieldHpCap: 2, shieldTurns: 3, indirectCut: 0.6, castBar: 0.3, refill: 0.8,
});
export const RETORT_ID = "bet:5002_1", STRIKE_ID = "bet:5001_1", UMBRELLA_TAG = "bet:5003";
const BASIC = "500_01", PASSIVE_ID = "500_02", GUARD = "500_03";
const PASSIVE = "守护必达", GUARD_NAME = "全力以赴", UMBRELLA = "伞之盾";
const N_COUNTERS = "bet:500:counters=";

const retortDef = () => markDef({ id: RETORT_ID, name: "吐槽", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】降低目标20%防御和50%效果抵抗，持续2回合。" }, StatusBook);
const strikeDef = () => markDef({ id: STRIKE_ID, name: "定春重击", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】回合开始前造成攻击33%的间接伤害，上限3层，持续2回合。" }, StatusBook);

export const isKagura = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE_ID) && !!skillById(e, GUARD);
const bearerTurns = (battle: any, e: Entity, n: number): number => n + (inOwnTurn(battle, e) ? 1 : 0);
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;
/** 无法动作 (tips 17). */
const canAct = (e: Entity): boolean => e.alive && !isActionPrevented(e.statusDefs()) && !e.statuses.some(s => s.def.banish);
/** Effective Exclusively: only the living one with the lowest unit id of a side runs the passive. */
const isActiveOwner = (battle: any, k: Entity): boolean =>
  k.alive && !(battle.teams[k.teamId].members as Entity[]).some(m => m.alive && m.id < k.id && isKagura(m));

// ───────────────────────── Umbrella Shield ─────────────────────────

export const umbrellaOf = (e: Entity): any =>
  ((e.shields ?? []) as any[]).find(s => !s.broken && String(s.id).startsWith("sh_" + UMBRELLA_TAG + "_")) ?? null;
const umbrellaCap = (k: Entity, e: Entity): number => Math.min(k.prop("atk") * KAGURA.shieldRatio, e.maxHp * KAGURA.shieldHpCap);

/** Fills a held shield by `add` up to the cap (never below its value) and renews its turns. */
function refillUmbrella(battle: any, k: Entity, e: Entity, add: number, skill: string): void {
  const held = umbrellaOf(e);
  if (!held || !e.alive) return;
  const before = held.value;
  held.value = Math.max(before, Math.min(umbrellaCap(k, e), before + add));
  held.ttl = Math.max(Number(held.ttl ?? 0), bearerTurns(battle, e, KAGURA.shieldTurns));
  battle.trace.push({ t: "SHIELD_REFRESH", src: k.id, dst: e.id, shield: held.id, before, value: held.value, skill, reason: UMBRELLA, duration: held.ttl });
}

export function grantUmbrella(battle: any, k: Entity, e: Entity, skill: string): void {
  const value = umbrellaCap(k, e);
  if (umbrellaOf(e)) { refillUmbrella(battle, k, e, value, skill); return; }
  grantTimedShield(battle, k, e, value, bearerTurns(battle, e, KAGURA.shieldTurns),
    { tag: UMBRELLA_TAG, skill, reason: UMBRELLA, base: "atk", ratio: KAGURA.shieldRatio * 100, dispellable: false });
}

/** L4: her damage refills the shields of her side. */
function onHerDamage(battle: any, k: Entity, ctx: any): void {
  const { source, target } = ctx?.input ?? {};
  const dealt = Number(ctx?.result?.final ?? 0);
  if (source?.id !== k.id || !target || target.teamId === k.teamId || !(dealt > 0)) return;
  for (const e of battle.teams[k.teamId].aliveAll() as Entity[]) refillUmbrella(battle, k, e, dealt * KAGURA.refill, GUARD_NAME);
}

function cutIndirect(ctx: any): void {
  const target: Entity | undefined = ctx?.input?.target;
  const res = ctx?.result;
  if (!target || res?.type !== DamageType.INDIRECT || res.ignoresModifiers || !umbrellaOf(target)) return;
  res.final *= 1 - KAGURA.indirectCut;
}

// ───────────────────────── basic attack ─────────────────────────

const strike = (battle: any, k: Entity, v: Entity, ratio: number, x: any, hit: number): Promise<unknown> =>
  battle.withinResolution({ id: "HIT:" + x.name + "#" + hit, type: "HIT" }, () =>
    battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL, 1, x.lifesteal ?? null));

async function applyRetort(battle: any, k: Entity, v: Entity, skill: string): Promise<void> {
  // addStatus appends the effects again on a refresh: pass them only the first time.
  const held = v.statuses.some(s => s.def.id === RETORT_ID && s.sourceId === k.id);
  await applyContested(battle, k, v, retortDef(), null, bearerTurns(battle, v, KAGURA.debuffTurns), held ? [] : [
    { prop: "def", value: -KAGURA.retortDef, mode: "ADD_RATE" }, { prop: "efr", value: -KAGURA.retortRes, mode: "FIXED" },
  ], { skill, ref: "5002_1" });
}

/** L5: one dispellable buff status (增益状态: marks are not touched), in mount order. */
function dispelBuffState(battle: any, k: Entity, v: Entity, skill: string): void {
  const st = v.statuses.find(s => s.def.category === StatusCategory.BUFF_STATE && s.def.dispellable);
  if (!st || !v.expireStatus(st)) return;
  const row = { status: st.def.id, name: st.def.name, by: "DISPEL", side: "ENEMY", what: "BUFF", src: k.id, skill };
  battle.trace.push({ t: "STATUS_REMOVE", id: v.id, ...row });
  battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: v, ...row }, v.id, v.teamId);
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== BASIC) return null;
  return {
    kind: "KAGURA500_BASIC",
    run: async (battle, k, hurt, primary) => {
      const v = primary;
      if (!v?.alive || !isVictim(k, v)) return;
      hurt.push(v);
      await strike(battle, k, v, KAGURA.kaguraRatio, x, 1);
      if (!k.alive || !v.alive) return;
      await applyRetort(battle, k, v, x.name);
      await strike(battle, k, v, KAGURA.sadaharuRatio, x, 2);
      if (!k.alive || !v.alive) return;
      await applyContested(battle, k, v, strikeDef(), null, bearerTurns(battle, v, KAGURA.debuffTurns), [],
        { skill: x.name, ref: "5001_1", stacks: 1, cap: KAGURA.strikeCap });
      dispelBuffState(battle, k, v, x.name);
    },
  };
}

/** Before the bearer's turn (the debuff outlives her). */
async function tickStrike(battle: any, v: Entity | undefined): Promise<void> {
  if (!v) return;
  for (const st of v.statuses.filter(s => s.def.id === STRIKE_ID)) {
    const k = entityById(battle, st.sourceId);
    if (!k || !v.alive) continue;
    await dealDamage(battle, { source: k, target: v, base: k.prop("atk") * KAGURA.strikeTick * st.stacks, rate: 1,
      type: DamageType.INDIRECT, skillTag: STATUS_TICK_TAG + "500" });
  }
}

// ───────────────────────── passive ─────────────────────────

/** The cast of `sk` ended as a basic attack (onibi short). */
const fellBack = (a: Entity, sk: any): boolean => castRecordOf(a, sk?.name)?.fellBack ?? false;
const isSingleEnemyAttack = (ir: any): boolean => (ir?.damage ?? []).length > 0
  && (targetModeOf(ir) === "ENEMY_ONE" || (ir.targeting ?? []).some((t: string) => /敌方目标|选定目标/.test(t)));

/** An umbrella ally's single-target skill in its own turn: she joins with her basic. */
async function assist(battle: any, k: Entity, ctx: any): Promise<void> {
  const { actor, skill, target, type } = ctx ?? {};
  if (!actor?.alive || actor.id === k.id || actor.teamId !== k.teamId || !isRealTurn(type) || !umbrellaOf(actor)) return;
  if (!target?.alive || target.teamId === k.teamId || untargetableInBetting(target)) return;
  if (!fellBack(actor, skill) && !isSingleEnemyAttack(skill?.ir)) return;
  const basic = skillById(k, BASIC);
  if (!basic || !canAct(k) || !isActiveOwner(battle, k)) return;
  battle.trace.push({ t: "ASSIST", actor: k.id, ally: actor.id, target: target.id, skill: basic.name, clause: "带有伞之盾的友方回合内选择敌方单体目标时，使用普攻进行助战" });
  await battle.runPseudoTurn(k, TurnType.PSEUDO_TURN, { skill: basic, target });
}

const countersThisTurn = (battle: any, k: Entity): number => {
  const [turn, n] = (noteValue(k, N_COUNTERS) ?? "-1:0").split(":").map(Number);
  return turn === battle.turn ? n : 0;
};

/** An umbrella ally received a debuff / control: counterattack its source. */
async function counter(battle: any, k: Entity, ctx: any): Promise<void> {
  const ally: Entity | undefined = ctx?.entity;
  if (!ally?.alive || ally.teamId !== k.teamId || !umbrellaOf(ally)) return;
  const st = ally.statuses.filter(s => s.def.id === ctx.status).at(-1);
  if (!st || !isDebuffOrControl(st.def)) return;
  const source = entityById(battle, st.sourceId);
  if (!source || source.teamId === k.teamId || untargetableInBetting(source)) return;
  const used = countersThisTurn(battle, k);
  if (used >= KAGURA.counterCap || !canAct(k) || !isActiveOwner(battle, k)) return;
  setNote(k, N_COUNTERS, battle.turn + ":" + (used + 1));
  if (!await battle.counterAttack(k, source.id)) setNote(k, N_COUNTERS, battle.turn + ":" + used);
}

const innermostSkillScope = (battle: any): object | null =>
  [...(battle.resolutionStack ?? [])].reverse().find((s: any) => s?.type === "SKILL") ?? null;

/** Single-target skill damage on a 定春重击 bearer: +5% bar, once per attack. */
function onMarkedHit(battle: any, k: Entity, answered: WeakSet<object>, ctx: any): void {
  const { source, target, skillTag } = ctx?.input ?? {};
  const type = ctx?.result?.type;
  if (!source || !target || target.teamId === k.teamId || source.teamId === target.teamId) return;
  if (type === DamageType.INDIRECT || type === DamageType.CONDUCTION || /^(soul|reflect):/.test(String(skillTag ?? ""))) return;
  if (!target.statuses.some((s: any) => s.def.id === STRIKE_ID && s.sourceId === k.id)) return;
  const scope = innermostSkillScope(battle);
  if (!scope || answered.has(scope) || !isActiveOwner(battle, k)) return;
  if (isAoeHit(battle, source) && !fellBack(source, currentSkillOf(battle, source))) return;
  answered.add(scope);
  shiftBar(battle, k, KAGURA.markBar, PASSIVE);
}

// ───────────────────────── 全力以赴, AI, install ─────────────────────────

async function afterCast(battle: any, k: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || x?.id !== GUARD || !isKagura(k)) return false;
  const ally = target?.alive && target.teamId === k.teamId ? target : k;
  grantUmbrella(battle, k, ally, x.name);
  shiftBar(battle, k, KAGURA.castBar, x.name);
  if (ally.id !== k.id) shiftBar(battle, ally, KAGURA.castBar, x.name);
  return true;
}

/** The target hook receives no battle; its random pick needs the battle RNG. */
const battleOf = new WeakMap<Entity, any>();

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== GUARD || !isKagura(self)) return null;
  const allies = cands.filter(c => c.alive && c.teamId === self.teamId);
  const bare = allies.filter(c => (c.shields ?? []).every(s => s.broken));
  const pool = bare.length ? bare : allies;
  const battle = battleOf.get(self);
  if (!pool.length) return null;
  if (pool.length > 1) battle?.rng.expect("kagura500_guard");
  const pick = pool.length > 1 && battle ? battle.rng.pick(pool) : pool[0];
  return { target: pick ?? pool[0], rule: "神乐&定春: 优先选择没有护盾的友方单位，其中随机 (KB AI + duel note)" };
}

function installUnit(battle: any, k: Entity): void {
  const tag = "betting:500:";
  const answered = new WeakSet<object>();
  battleOf.set(k, battle);
  registerOwnerHandler(battle, tag + "assist:" + k.id, k.id, EV.SKILL_END, ctx => assist(battle, k, ctx), "ALL");
  registerOwnerHandler(battle, tag + "counter:" + k.id, k.id, EV.STATUS_ADD, ctx => counter(battle, k, ctx), "ALL");
  registerOwnerHandler(battle, tag + "mark:" + k.id, k.id, EV.AFTER_DAMAGE, ctx => onMarkedHit(battle, k, answered, ctx), "ALL");
  registerOwnerHandler(battle, tag + "refill:" + k.id, k.id, EV.AFTER_DAMAGE, ctx => onHerDamage(battle, k, ctx), "ALL", { passive: false });
  registerOwnerHandler(battle, tag + "self-shield:" + k.id, k.id, EV.TURN_END, ctx => {
    if (ctx?.actor?.id === k.id && isRealTurn(ctx.type) && canAct(k)) grantUmbrella(battle, k, k, GUARD_NAME);
  }, "ALL", { passive: false });
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isKagura);
  if (!units.length) return [];
  installTurnTracker(battle);
  ensureShieldTicker(battle);
  ensureGlobalHandler(battle, "betting:500:indirect-cut", EV.BEFORE_DAMAGE, cutIndirect);
  ensureGlobalHandler(battle, "betting:500:strike-tick", EV.TURN_START, async ctx => {
    if (isRealTurn(ctx?.type)) await tickStrike(battle, ctx.actor);
  });
  return units.map(k => {
    installUnit(battle, k);
    return { entityId: k.id, mechanic: "Umbrella Shield 220% ATK / 3 turns (-60% indirect damage, refilled by 80% of her damage, on herself after her turn) · umbrella ally attacks one enemy: assist · umbrella ally debuffed: counterattack (max 4 / turn) · 定春重击 bearer hit by a single-target attack: +5% bar · basic 40% + 85%, -20% DEF / -50% RES, 33% ATK tick per stack (max 3), dispels 1 buff status" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [BASIC]: { note: "上吧，定春！: both debuffs applied hit by hit by betting-kagura-sadaharu500.ts", patch: { statusRefConditionOnly: [0, 1] } },
    [PASSIVE_ID]: { note: "守护必达: assist, counterattack and bar gain run in betting-kagura-sadaharu500.ts", patch: { timeline: [], counter: null, statusRefConditionOnly: [0] } },
    [GUARD]: { note: "全力以赴: Umbrella Shield and both bar gains run in betting-kagura-sadaharu500.ts", patch: { shield: [], timeline: [] } },
  }),
  damageHook, afterCast, target, install,
};
