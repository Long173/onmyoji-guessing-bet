// compile/betting-sesshomaru314.ts — 杀生丸 (collab SSR 314, Global "Sesshomaru") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 314_01..314_03 (+ upgrade lines), buffs.json 3143_1 破碎印记 (Shattered Mark);
// vdlonmyoji hero 314 for the awakened passive (3142 awake: the lethal save, Invincible, Revival Weakness and lifesteal
// lines are missing in the KB); kamigame.jp page of 殺生丸 (read 2026-12-24) for the two terms no local file defines:
// Revival Weakness = damage dealt -40%, Invincible = immune to damage, debuffs and control effects, cannot act. KB AI row and
// duel note 314 ("自带两命": he brings two lives).
// Before this module: the DEF reduction of 毒华爪 was dropped, the Shattered Mark never cut healing and counted down on his
// turns, and the whole passive did nothing.
//   毒华爪 Poison Claw (314_01) · 125% ATK (L5, compiled, kept), then 100% base chance: DEF -20%, 1 bearer turn.
//   天生牙结界 Tenseiga Barrier (314_02, passive, sealed by passive suppression) · each damage taken: 30% of it is blocked, at
//        most 40% of the HP he has lost. Awakened: a lethal hit is negated, every status and mark on him is removed, he is
//        Invincible until his next turn starts, then has Revival Weakness (-40% damage dealt) for 1 turn; once per battle.
//        From then on 30% lifesteal. While Invincible he cannot be Challenged.
//   冥道残月破 Meido Zangetsuha (314_03, 3 onibi) · 182% ATK (L5) on every enemy (compiled, kept), then 100% base chance:
//        Shattered Mark, 2 bearer turns: below 30% HP healing received -100%; cannot revive or be revived.
//   AI (KB, compiled, kept) · Meido Zangetsuha whenever affordable; Poison Claw prefers a unit below 30% HP.
// Readings (unverified — listed in the coverage note):
//   · "每回目仅触发1次" = once per battle (a duel is one 回目; kamigame "once per battle", duel note "two lives").
//   · "抵挡该次伤害": the lethal hit does nothing to his HP (HP as before it); shields it broke stay broken.
//   · 30% is taken from the final damage (after DEF and modifiers, before shields), HP lost as before that hit. A hit is lethal
//     only if it still is after the block.
//   · Invincible, Revival Weakness and the lifesteal cannot be dispelled, removed or resisted (no text says they can).
//   · Invincible ends first thing in his next turn (extra turns included): turn-start damage can hurt him, and that turn is the
//     weakened one. "Cannot act" stops his counters, assists and Challenges meanwhile.
//   · Lifesteal: 30% of the HP removed by any damage he deals to an enemy; not stopped by passive suppression once gained.
//   · The mark lands after the damage: a unit defeated by that cast is not marked. A marked unit that is defeated keeps the mark
//     (its turns no longer pass), so it stays unrevivable. Recovery (恢复) is not healing and is not cut.
// Not modelled: nothing duel-relevant.
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import { applyLifesteal } from "../kernel/damage.ts";
import { GameMath } from "../kernel/gamemath.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import {
  applyContested, bettingActive, ensureGlobalHandler, isSummonUnit, markDef, noteValue, PERSIST, registerOwnerHandler, setNote,
  skillById, targetableFoes,
} from "./betting-shared.ts";

export const SESSHOMARU = Object.freeze({
  defDown: 0.2, defDownTurns: 1, block: 0.3, blockLostCap: 0.4, weakness: 0.4, weaknessTurns: 1, lifesteal: 0.3,
  markTurns: 2, markHpBelow: 0.3,
});
export const DEFDOWN_ID = "bet:314_defdown", SHATTER_ID = "bet:3143_1", GUARD_ID = "bet:314_guard";
export const INVINCIBLE_ID = "bet:314_invincible", WEAKNESS_ID = "bet:314_weakness", LIFESTEAL_ID = "bet:314_lifesteal";
const CLAW_ID = "314_01", BARRIER_ID = "314_02", MEIDO_ID = "314_03";
const BARRIER = "天生牙结界";
const N_SAVED = "314:saved=";
/** Ahead of every other handler of the same event (they all use 20 … -10). */
const FIRST = 1000;

const defDownDef = () => markDef({ id: DEFDOWN_ID, name: "毒华爪·防御降低", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "毒华爪：防御降低20%，持续1回合。" }, StatusBook);
const shatterDef = () => markDef({ id: SHATTER_ID, name: "破碎印记", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, blocksRevive: true,
  desc: "【减益、状态】生命值低于30%时，受到治疗降低100%。死亡时，无法触发复活效果。死亡后，无法被复活。" }, StatusBook);
const guardDef = () => markDef({ id: GUARD_ID, name: "天生牙结界·免死", category: StatusCategory.COMMON_MARK, preventsLethal: "FULL",
  desc: "天生牙结界（觉醒）：受到致命伤害时，抵挡该次伤害。" }, StatusBook);
const invincibleDef = () => markDef({ id: INVINCIBLE_ID, name: "无敌", category: StatusCategory.BUFF_STATE, preventsAction: true,
  immuneTo: ["DAMAGE", "DEBUFF", "CONTROL"], desc: "无敌直到下个回合开始：免疫伤害、减益与控制效果，无法行动、无法被邀战。" }, StatusBook);
const weaknessDef = () => markDef({ id: WEAKNESS_ID, name: "复生虚弱", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  desc: "复生虚弱：造成的伤害降低40%，持续1回合。" }, StatusBook);
const lifestealDef = () => markDef({ id: LIFESTEAL_ID, name: "天生牙·吸血", category: StatusCategory.BUFF_MARK,
  desc: "天生牙结界（觉醒）：触发后获得30%吸血直到回目结束。" }, StatusBook);

export const isSesshomaru = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, BARRIER_ID) && !!skillById(e, MEIDO_ID);
export const isInvincible = (e: Entity): boolean => e.hasStatus(INVINCIBLE_ID);

// ───────────────────────── barrier ─────────────────────────

/** Damage blocked by the barrier: 30% of the hit, at most 40% of the HP already lost. */
export const barrierBlock = (damage: number, lostHp: number): number =>
  Math.max(0, Math.min(damage * SESSHOMARU.block, lostHp * SESSHOMARU.blockLostCap));

function blockDamage(battle: any, s: Entity, ctx: any): void {
  if (!bettingActive() || ctx?.input?.target?.id !== s.id || ctx.cancelled || !(ctx.result?.final > 0) || isInvincible(s)) return;
  const cut = barrierBlock(ctx.result.final, s.maxHp - s.hp);
  if (!(cut > 0)) return;
  ctx.result.final -= cut;
  battle.trace.push({ t: "PASSIVE_PROC", actor: s.id, skill: BARRIER, effect: "抵挡伤害 " + GameMath.display(cut), target: s.id });
}

// ───────────────────────── lethal save ─────────────────────────

function grant(battle: any, s: Entity, def: StatusDef, turns: number, effects: Array<{ prop: string; value: number; mode: "FIXED" | "ADD_RATE" }> = []): void {
  const st = s.addStatus(def, s.id, 1, turns, effects, 1);
  battle.trace.push({ t: "STATUS_APPLY", src: s.id, dst: s.id, status: def.id, name: def.name, category: def.category, duration: turns, ref: def.id, known: true, tag: st.tag, skill: BARRIER });
}

/** Before each damage on him: the kernel guard is up only while the save can work (not spent, passive not sealed). */
function syncGuard(battle: any, s: Entity): void {
  const isSealed = !!battle.bus.suppressProvider?.(s.id)?.passive;
  const isReady = s.alive && !isSealed && noteValue(s, N_SAVED) === null;
  const guard = s.statuses.find(st => st.def.id === GUARD_ID);
  if (isReady && !guard) s.addStatus(guardDef(), s.id, 1, PERSIST, [], 1);
  if (!isReady && guard) s.expireStatus(guard);
}

/** The guard was spent on a lethal hit (HP back to its value before it). */
function onSaved(battle: any, s: Entity): void {
  setNote(s, N_SAVED, "used");
  battle.trace.push({ t: "PASSIVE_PROC", actor: s.id, skill: BARRIER, effect: "受到致命伤害：抵挡该次伤害，移除自身所有状态和印记并获得无敌" });
  for (const st of [...s.statuses]) {
    if (!s.expireStatus(st)) continue;
    const info = { status: st.def.id, name: st.def.name, by: "REMOVE", side: "ALLY", what: "ALL", src: s.id, skill: BARRIER };
    battle.trace.push({ t: "STATUS_REMOVE", id: s.id, ...info });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: s, ...info }, s.id, s.teamId);
  }
  grant(battle, s, invincibleDef(), PERSIST);
  grant(battle, s, lifestealDef(), PERSIST);
}

/** His next turn starts: Invincible ends, the turn is played with Revival Weakness. */
function endInvincible(battle: any, s: Entity): void {
  const st = s.statuses.find(x => x.def.id === INVINCIBLE_ID);
  if (!st || !s.expireStatus(st)) return;
  battle.trace.push({ t: "STATUS_EXPIRE", id: s.id, status: INVINCIBLE_ID, name: "无敌", reason: "OWN_TURN_START" });
  battle.queueEvent(EV.STATUS_EXPIRE, { battle, entity: s, status: INVINCIBLE_ID, name: "无敌", reason: "OWN_TURN_START" }, s.id, s.teamId);
  grant(battle, s, weaknessDef(), SESSHOMARU.weaknessTurns, [{ prop: "dmgDealtB", value: -SESSHOMARU.weakness, mode: "FIXED" }]);
}

function installLethalSave(battle: any, s: Entity): void {
  const reg = (id: string, code: string, fn: (ctx: any) => void) => {
    if (battle.bus.hasHandler(id)) return;
    battle.bus.register({ id, ownerId: 0, code, range: "ALL", priority: FIRST, passive: false, fn: async (ctx: any) => { fn(ctx); } });
  };
  /** Damage instances that met a raised guard (kernel DamageInput). */
  const guarded = new WeakSet<object>();
  reg("betting:314:guard:" + s.id, EV.BEFORE_DAMAGE, ctx => {
    if (ctx?.input?.target?.id !== s.id) return;
    syncGuard(battle, s);
    if (s.hasStatus(GUARD_ID)) guarded.add(ctx.input);
  });
  reg("betting:314:saved:" + s.id, EV.AFTER_DAMAGE, ctx => {
    if (!ctx?.input || !guarded.delete(ctx.input) || !s.alive || s.hpZero) return;
    if (noteValue(s, N_SAVED) === null && !s.hasStatus(GUARD_ID)) onSaved(battle, s);
  });
  reg("betting:314:turn-start:" + s.id, EV.TURN_START, ctx => { if (ctx?.actor?.id === s.id) endInvincible(battle, s); });
}

async function lifesteal(battle: any, s: Entity, ctx: any): Promise<void> {
  const { input, result } = ctx ?? {};
  if (!bettingActive() || input?.source?.id !== s.id || input.target.teamId === s.teamId || !s.hasStatus(LIFESTEAL_ID)) return;
  await applyLifesteal(battle, s, SESSHOMARU.lifesteal, result, input.skillTag ?? String(input.type));
}

// ───────────────────────── debuffs of the two casts ─────────────────────────

/** Debuff counted in the bearer's turns; +1 when it lands during the bearer's own turn (that turn's end does not count). */
async function debuff(battle: any, s: Entity, v: Entity, def: StatusDef, turns: number, effects: Array<{ prop: string; value: number; mode: "ADD_RATE" }>, skill: string): Promise<void> {
  if (!v.alive || !(v.hp > 0)) return;
  // A refresh keeps the effects already there: addStatus would add them a second time.
  const isRefresh = v.statuses.some(st => st.def.id === def.id && st.sourceId === s.id);
  await applyContested(battle, s, v, def, 1, turns + (inOwnTurn(battle, v) ? 1 : 0), isRefresh ? [] : effects, { skill });
}

async function afterCast(battle: any, s: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || !isSesshomaru(s) || (x?.id !== CLAW_ID && x?.id !== MEIDO_ID)) return false;
  if (x.id === CLAW_ID) {
    if (target && target.teamId !== s.teamId) {
      await debuff(battle, s, target, defDownDef(), SESSHOMARU.defDownTurns, [{ prop: "def", value: -SESSHOMARU.defDown, mode: "ADD_RATE" }], x.name);
    }
    return true;
  }
  for (const v of targetableFoes(battle, s)) await debuff(battle, s, v, shatterDef(), SESSHOMARU.markTurns, [], x.name);
  return true;
}

// ───────────────────────── installation ─────────────────────────

const healCutInstalled = new WeakSet<object>();
/** Shattered Mark: healing (not recovery) on a bearer below 30% HP is reduced by 100%. */
function installHealCut(battle: any): void {
  if (healCutInstalled.has(battle)) return;
  healCutInstalled.add(battle);
  (battle.healAmplifiers ??= []).push((_src: Entity, dst: Entity, base: number) =>
    (dst.hasStatus(SHATTER_ID) && dst.hp < dst.maxHp * SESSHOMARU.markHpBelow ? 0 : base));
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isSesshomaru);
  if (!units.length) return [];
  for (const def of [defDownDef, shatterDef, guardDef, invincibleDef, weaknessDef, lifestealDef]) def();
  installTurnTracker(battle);
  installHealCut(battle);
  return units.map(s => {
    installLethalSave(battle, s);
    registerOwnerHandler(battle, "betting:314:barrier:" + s.id, s.id, EV.BEFORE_DAMAGE, ctx => blockDamage(battle, s, ctx), "ALL");
    ensureGlobalHandler(battle, "betting:314:lifesteal:" + s.id, EV.AFTER_DAMAGE, ctx => lifesteal(battle, s, ctx));
    return { entityId: s.id, mechanic: "天生牙结界 blocks 30% of each damage (max 40% of lost HP); first lethal hit negated: statuses removed, Invincible until his turn, then -40% damage for 1 turn, 30% lifesteal · 毒华爪 DEF -20% · 冥道残月破 Shattered Mark (no healing below 30% HP, no revive)" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "314_03": { note: "冥道残月破: the Shattered Mark (bearer turns, healing cut below 30% HP, revive block) is applied by betting-sesshomaru314.ts after the damage", patch: { statusRefConditionOnly: [0] } },
  }),
  afterCast,
  install,
};
