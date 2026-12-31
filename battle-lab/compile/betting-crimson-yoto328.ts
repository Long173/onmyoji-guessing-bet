// compile/betting-crimson-yoto328.ts — 赤影妖刀姬 (SP 328, Global "Crimson Yoto") at max skill level. MAX (betting) mode only.
// Not 妖刀姬·绯夜猎刃 593 (betting-yoto.ts) nor 妖刀姬 269 (betting-yoto269.ts).
//
// Sources: data/kb/shikigami.full.json 328_01..328_03 (+ upgrade lines), buffs 3283_1 锁定, tips_2 基础概率 / tips_19 孤立;
// vdlonmyoji hero/328.json (user-trusted; an SP unit has no awakened text); onmyojicltl.wordpress.com; kamigame.jp 赤影妖刀姫 and
// wiki.biligame.com (read 2026-12-30: same skill text, "回数制限無し" on the new turns); KB AI row 328, duel notes.
// The KB writes the cap of 赤影之息 as "0.9%"; vdlonmyoji, wordpress and kamigame all say 90%.
// Before this module only the two plain hits worked (125% and 295%): no Lock, no scaling, no Breath, no new turn.
//   炎刃 Flame Blade (328_01) · 125% ATK (L5, compiled, kept).
//   穷追不舍 Relentless Pursuit (328_02, passive, sealed by passive suppression)
//        · end of each own turn: Lock (general mark, cannot be dispelled) on the non-summon enemy with the lowest HP ratio.
//        · right before the next own turn (extra turns too) the Lock is consumed: 115% ATK (L4) on its bearer, whose souls and
//          passives do not trigger; not shared, not taken over.
//        · L5: damage dealt to the locked enemy has a 100% base chance (effect hit / RES) of Isolation.
//        · +1% damage and +1 SPD per full 1% HP missing on the non-summon enemy with the lowest HP ratio, always up to date.
//   赤影一瞬 Crimson Shadow Instant (328_03, 3 onibi) · 295% ATK. Defeating a non-summon enemy with it: Crimson Shadow Breath
//        (buff state, +15% damage, max 90%) and a new turn, in which 赤影一瞬 is free, deals +30% damage, cannot be shared and does
//        not trigger the target's souls and passives. It chains without a limit.
//   AI · 赤影一瞬 whenever payable, else 炎刃: compile/betting-ai-rules.ts, kept (a free cast costs 0 there). Target of both: the
//        lowest HP ratio (KB row; user ruling 2026-12-31, the duel note "second lowest" is not used); all at full HP => lineup order.
// Readings (unverified):
//   · "不触发锁定": neither the turn of the kill nor the new turn itself places a Lock. Extra turns of another origin (Soultaker) do.
//   · Breath and the new turn come from 赤影一瞬 kills only, not from the basic attack or the Lock; one new turn per cast.
//   · The +30% is added to the other damage bonuses (+x% per missing HP, Breath), not multiplied with them.
//   · Isolation has no written duration: 1 turn of its bearer. An allied-turn hit (counter, assist) on the locked enemy also isolates.
//   · A Lock already placed still strikes while the passive is sealed (user ruling 2026-12-31); no new Lock, no scaling, no Isolation.
//   · The Lock strike is a normal attack: it can crit, DEF applies, Crimson Yoto's own souls trigger.
// Not modelled: an isolated unit cannot be selected by its allies.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { DamageInput } from "../kernel/damage.ts";
import { grantExtraTurn } from "../kernel/extra-turn.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, applyContested, setStackedStatus, stacksOn, noteValue, setNote,
  ensureGlobalHandler, registerOwnerHandler, passiveSuppressed, targetableFoes, foeUnits, isVictim, PERSIST,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const YOTO328 = Object.freeze({
  lockRatio: 115, isolateChance: 1, isolateTurns: 1,
  damagePerPct: 0.01, spdPerPct: 1,
  slashRatio: 295, breath: 0.15, breathCap: 6, newTurnBonus: 0.3,
});
const PURSUIT_ID = "328_02", SLASH_ID = "328_03", BASIC_ID = "328_01";
export const LOCK_ID = "bet:3283_1", ISOLATE_ID = "bet:328_isolate", BREATH_ID = "bet:328_breath";
const LOCK = "锁定", PURSUIT = "穷追不舍", BREATH = "赤影之息", ISOLATION = "孤立";
/** Effects of the live scaling carry this source. */
const SCALING = "betting:328:scaling";
/** Saved notes: a new turn was granted by a kill / that new turn is running. */
const N_GRANTED = "bet:328:granted:", N_NEW_TURN = "bet:328:newTurn:";
/** Bus priorities (higher runs first). */
const FIRST = 1000, LAST = -1000;

const lockDef = () => markDef({ id: LOCK_ID, name: LOCK, category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】赤影妖刀姬下个回合开始前，消耗此印记，造成攻击115%伤害，且不触发目标的御魂、被动、无法分担。" }, StatusBook);
const isolateDef = () => markDef({ id: ISOLATE_ID, name: ISOLATION, category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true,
  desc: "【减益、状态】孤立（tips_19）：最多只有1个敌方目标被孤立；受到的伤害无法被分担、代替承受。" }, StatusBook);
const breathDef = () => markDef({ id: BREATH_ID, name: BREATH, category: StatusCategory.BUFF_STATE, dispellable: true, removable: true,
  desc: "【增益、状态】每层提升15%伤害，上限90%。" }, StatusBook);

export const isCrimsonYoto = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PURSUIT_ID) && !!skillById(e, SLASH_ID);
const hpRatio = (e: Entity): number => (e.maxHp > 0 ? e.hp / e.maxHp : 0);
const isUp = (e: Entity): boolean => e.alive && e.hp > 0;
const isOffField = (e: Entity): boolean => (e.notes ?? []).some(n => n.startsWith("offField:"));
/** Lowest HP ratio; ties go to the lineup order. */
const lowest = (list: readonly Entity[]): Entity | null =>
  list.reduce<Entity | null>((best, v) => (best === null || hpRatio(v) < hpRatio(best) ? v : best), null);

// ───────────────────────── live scaling ─────────────────────────

/** Full percents of HP missing on the lowest non-summon enemy of the field. */
export function missingPercent(battle: any, k: Entity): number {
  const v = lowest(foeUnits(battle, k).filter(e => isUp(e) && !isSummonUnit(e) && !isOffField(e)));
  return v ? Math.max(0, Math.floor((1 - hpRatio(v)) * 100 + 1e-9)) : 0;
}

function refreshScaling(battle: any, k: Entity): void {
  const pct = !k.alive || passiveSuppressed(k) ? 0 : missingPercent(battle, k);
  const spd = pct * YOTO328.spdPerPct;
  if ((k.effects.find(e => e.source === SCALING && e.prop === "spd")?.value ?? 0) === spd) return;
  k.removeModifiersBySource(SCALING);
  if (pct === 0) return;
  k.addModifier({ prop: "dmgDealtB", value: pct * YOTO328.damagePerPct, mode: "FIXED", source: SCALING });
  k.addModifier({ prop: "spd", value: spd, mode: "FIXED", source: SCALING });
}

// ───────────────────────── attacks ─────────────────────────

/** Damage that cannot be shared or taken over. */
const unshared = new WeakSet<DamageInput>();

/** One hit on `v` with its souls and passives silent, not shared. */
async function silentHit(battle: any, k: Entity, v: Entity, ratio: number, rate: number): Promise<void> {
  const input: DamageInput = { source: k, target: v, base: k.prop("atk") * ratio / 100, rate, type: DamageType.NORMAL };
  unshared.add(input);
  const bus = battle.bus, prev = bus.suppressProvider;
  bus.suppressProvider = (id: number) => (id === v.id ? { passive: true, soul: true } : prev?.(id) ?? { passive: false, soul: false });
  try { await dealDamage(battle, input); } finally { bus.suppressProvider = prev; }
}

/** Enemies defeated by the 赤影一瞬 being resolved. */
const slashKills = new WeakMap<Entity, readonly Entity[]>();

/** +30% added to the damage bonuses already on the attacker. */
const bonusRate = (k: Entity): number => {
  const now = 1 + k.prop("dmgDealtB");
  return now > 0 ? (now + YOTO328.newTurnBonus) / now : 1;
};

export function gainBreath(battle: any, k: Entity): void {
  const before = stacksOn(k, BREATH_ID, k.id);
  const stacks = setStackedStatus(k, breathDef(), before + 1, YOTO328.breathCap, k.id, [{ prop: "dmgDealtB", value: YOTO328.breath, mode: "FIXED" }]);
  battle.trace.push({ t: "STACKS", id: k.id, status: BREATH_ID, name: BREATH, before, stacks, skill: "赤影一瞬" });
}

async function slash(battle: any, k: Entity, v: Entity, x: any): Promise<void> {
  const ratio = Number(x.damage?.[0]?.ratioMax ?? x.damage?.[0]?.ratio ?? YOTO328.slashRatio);
  refreshScaling(battle, k);
  slashKills.set(k, []);
  await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, async () => {
    if (inNewTurn(k)) await silentHit(battle, k, v, ratio, bonusRate(k));
    else await battle.damage(k, v, k.prop("atk") * ratio / 100, DamageType.NORMAL, 1, null);
  });
  const kills = slashKills.get(k) ?? [];
  slashKills.delete(k);
  if (!kills.length || !isUp(k)) return;
  kills.forEach(() => gainBreath(battle, k));
  setNote(k, N_GRANTED, 1);
  grantExtraTurn(battle, k, x.name);
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== SLASH_ID) return null;
  return {
    kind: "CRIMSON_YOTO328_SLASH",
    run: async (battle, k, hurt, primary) => {
      const v = primary?.alive && isVictim(k, primary) ? primary : targetableFoes(battle, k)[0];
      if (!v) return;
      hurt.push(v);
      await slash(battle, k, v, x);
    },
  };
}

// ───────────────────────── Lock ─────────────────────────

const lockedBy = (battle: any, k: Entity): Entity[] =>
  foeUnits(battle, k).filter(v => stacksOn(v, LOCK_ID, k.id) > 0);

function dropLock(battle: any, k: Entity, v: Entity): void {
  const st = v.statuses.find(s => s.def.id === LOCK_ID && s.sourceId === k.id);
  if (st && v.expireStatus(st)) battle.trace.push({ t: "STATUS_EXPIRE", id: v.id, status: LOCK_ID, name: LOCK, reason: "CONSUMED" });
}

export function placeLock(battle: any, k: Entity): void {
  const v = lowest(targetableFoes(battle, k).filter(e => isUp(e) && !isSummonUnit(e)));
  lockedBy(battle, k).forEach(o => dropLock(battle, k, o));
  if (!v) return;
  v.addStatus(lockDef(), k.id, 1, PERSIST, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: v.id, status: LOCK_ID, name: LOCK, category: StatusCategory.COMMON_MARK, duration: PERSIST, ref: "3283_1", known: true, skill: PURSUIT });
}

/** The Lock is consumed for 115% ATK. The mark leaves after the hit, which still counts as damage to the locked enemy. */
export async function lockStrike(battle: any, k: Entity): Promise<void> {
  for (const v of lockedBy(battle, k)) {
    if (isUp(k) && isUp(v)) {
      refreshScaling(battle, k);
      battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: PURSUIT, target: v.id, effect: "自身下个回合开始前，消耗锁定，造成攻击115%伤害" });
      await battle.withinResolution({ id: "HIT:" + PURSUIT + "#1", type: "HIT" }, () => silentHit(battle, k, v, YOTO328.lockRatio, 1));
    }
    dropLock(battle, k, v);
  }
}

/** L5: attack damage on the locked enemy (soul damage carries a tag and does not count). */
async function isolate(battle: any, k: Entity, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.input?.target;
  if (!v || !isUp(v) || !isUp(k) || ctx.input.skillTag || !(ctx.result?.final > 0) || stacksOn(v, LOCK_ID, k.id) < 1) return;
  const turns = YOTO328.isolateTurns + (inOwnTurn(battle, v) ? 1 : 0);
  if (!await applyContested(battle, k, v, isolateDef(), YOTO328.isolateChance, turns, [], { skill: PURSUIT, ref: "tips_19" })) return;
  for (const o of foeUnits(battle, k)) {   // at most 1 isolated enemy
    if (o.id !== v.id) o.statuses.filter(s => s.def.name === ISOLATION).forEach(s => o.expireStatus(s));
  }
}

// ───────────────────────── turns ─────────────────────────

const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;
/** The running turn was granted by a 赤影一瞬 kill. */
const inNewTurn = (k: Entity): boolean => noteValue(k, N_NEW_TURN) !== null;

async function onTurnStart(battle: any, k: Entity, ctx: any): Promise<void> {
  if (!bettingActive() || !isRealTurn(ctx?.type)) return;
  const isGranted = ctx.type === TurnType.NEW_TURN && noteValue(k, N_GRANTED) !== null;
  setNote(k, N_GRANTED, null);
  setNote(k, N_NEW_TURN, isGranted ? 1 : null);
  await lockStrike(battle, k);
}

function onTurnEnd(battle: any, k: Entity, ctx: any): void {
  if (!bettingActive() || !isRealTurn(ctx?.type)) return;
  const isLockFree = inNewTurn(k) || noteValue(k, N_GRANTED) !== null;
  setNote(k, N_NEW_TURN, null);
  if (!isLockFree && isUp(k) && !passiveSuppressed(k)) placeLock(battle, k);
}

// ───────────────────────── AI and cost ─────────────────────────

function cost(_battle: any, self: Entity, sk: any, base: number): number {
  return bettingActive() && (sk?.ir ?? sk)?.id === SLASH_ID && isCrimsonYoto(self) && inNewTurn(self) ? 0 : base;
}

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || (x?.id !== BASIC_ID && x?.id !== SLASH_ID) || !isCrimsonYoto(self)) return null;
  const foes = cands.filter(v => v.alive && v.teamId !== self.teamId);
  const v = lowest(foes);   // ties (all at full HP) keep the lineup order
  return v ? { target: v, rule: "赤影妖刀姬: 优先选择敌方生命比例低的单位，均满血时按站位 (KB, user ruling 2026-12-31)" } : null;
}

// ───────────────────────── installation ─────────────────────────

/** Everything that can change an enemy's HP ratio, the field or the seal on the passive. */
const REFRESH_ON = [
  EV.BATTLE_START, EV.TURN_START, EV.SKILL_START, EV.AFTER_DAMAGE, EV.HP_LOSS, EV.HEAL, EV.RECOVER, EV.DEATH, EV.REVIVE,
  EV.STATUS_ADD, EV.STATUS_REMOVE, EV.STATUS_EXPIRE, EV.ACTION_END, EV.TURN_END,
] as const;

function register(battle: any, id: string, ownerId: number, code: string, range: "SELF" | "ALL", priority: number, fn: (ctx: any) => Promise<void> | void): void {
  if (battle.bus.hasHandler(id)) return;
  battle.bus.register({ id, ownerId, code, range, priority, passive: false, fn: async (ctx: any) => { await fn(ctx); } });
}

function installFor(battle: any, k: Entity): void {
  const tag = "betting:328:";
  for (const code of REFRESH_ON) ensureGlobalHandler(battle, tag + "scaling:" + code + ":" + k.id, code, () => { if (bettingActive()) refreshScaling(battle, k); });
  // The turn notes belong to 赤影一瞬: a passive seal only stops the Lock (checked inside).
  register(battle, tag + "turn-start:" + k.id, k.id, EV.TURN_START, "SELF", FIRST, ctx => onTurnStart(battle, k, ctx));
  register(battle, tag + "turn-end:" + k.id, k.id, EV.TURN_END, "SELF", LAST, ctx => onTurnEnd(battle, k, ctx));
  registerOwnerHandler(battle, tag + "isolate:" + k.id, k.id, EV.AFTER_DAMAGE, ctx => isolate(battle, k, ctx));
  registerOwnerHandler(battle, tag + "kill:" + k.id, k.id, EV.DEATH, (ctx: any) => {
    const kills = slashKills.get(k), v: Entity | undefined = ctx?.target;
    if (kills && v && ctx.killerId === k.id && v.teamId !== k.teamId && !isSummonUnit(v)) slashKills.set(k, [...kills, v]);
  }, "ALL", { passive: false });
}

function install(battle: any, entities: Entity[]): Installed {
  const units = bettingActive() ? entities.filter(isCrimsonYoto) : [];
  if (!units.length) return [];
  lockDef(); isolateDef(); breathDef();
  installTurnTracker(battle);
  register(battle, "betting:328:unshared", 0, EV.BEFORE_DAMAGE, "ALL", FIRST, ctx => {
    if (ctx?.result && (unshared.has(ctx.input) || ctx.input?.target?.hasStatus(ISOLATE_ID))) ctx.result.canBeShared = false;
  });
  units.forEach(k => installFor(battle, k));
  return units.map(k => ({ entityId: k.id, mechanic: "穷追不舍: Lock on the lowest HP ratio at turn end, 115% before the next turn (silent, not shared, Isolation), +1% damage / +1 SPD per missing 1% of the lowest enemy · 赤影一瞬 295%, kill => +15% damage (max 90%) and a new turn (free, +30%, silent, no Lock)" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [PURSUIT_ID]: { note: "穷追不舍: Lock, Isolation and scaling run in betting-crimson-yoto328.ts (compiled inert Lock is condition-only)", patch: { statusRefConditionOnly: [0] } },
  }),
  cost, damageHook, target, install,
};
