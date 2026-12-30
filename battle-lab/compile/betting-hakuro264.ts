// compile/betting-hakuro264.ts — 白狼 (SR 264, Global "Hakuro") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.json 264_01..264_03 (+ upgrade lines; no buff entry), data/kb/ai.json row 264, duel notes
// (duiyi.json: "三技能优先选生命比例最高的"); vdlonmyoji hero/264.json (awakened 264_03 = the KB text; no sub-skills).
// Before this module 冥想 did nothing and 无我 always gave him +90% bar, pushed 20% and then 50%, without the crit bonus,
// the 1.5x damage or the recovery state.
//   文射 (264_01) · 125% ATK (L5, compiled, kept; KB target rule: an enemy below 20% HP first).
//   冥想 (264_02, passive, sealed by passive suppression) · at his turn end, unless he is in 回气: 冥想 until the end of his
//        next turn: +20% crit damage, and a shadow clone with a 30% chance to block all the damage of a single-target attack.
//   无我 (264_03, 3 onibi) · 285% ATK (L5) with +30% crit; pushes the target back 20%, 50% while in 冥想; x1.5 damage when
//        that push brings it to the start of the bar; then 回气 for 1 turn: -40% SPD. An enemy defeated: +90% bar.
//   AI · 无我 whenever affordable (KB row, compiled), on the enemy with the highest HP ratio (duel note).
// Readings (unverified — listed in the coverage note):
//   · 回气 follows every 无我 (the short text says "随后自身减速"), not only the 1.5x ones. "1回合" = through the end of his next
//     turn when cast in his own turn, so that turn end gives no 冥想 either.
//   · The push is worked out before the damage. A target already at the start of the bar counts as pushed to it; a target
//     whose bar is locked or that has no bar does not.
//   · The +30% crit is additive. 1.5x multiplies the skill ratio.
//   · The clone exists only during 冥想. One roll per attack, for all its hits; the damage is negated, debuffs still land.
//     Single-target = every direct hit that is not an all-enemy hit; indirect / conduction damage and status ticks pass.
//   · 冥想 and 回气 cannot be dispelled. The +90% bar comes once per cast.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import type { StatusDef } from "../kernel/status.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  STATUS_TICK_TAG, bettingActive, isSummonUnit, markDef, registerOwnerHandler, setStackedStatus, shiftBar, skillById,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker, isAoeHit } from "./betting-scope.ts";

export const HAKURO264 = Object.freeze({
  meditateCrid: 0.2, blockChance: 0.3, ultRatio: 285, ultCrit: 0.3, push: 0.2, pushMeditating: 0.5, endMultiplier: 1.5,
  slow: 0.4, slowTurns: 1, killBar: 0.9,
});
const MEDITATE_SKILL_ID = "264_02", ULT_ID = "264_03", MEDITATE = "冥想";
export const MEDITATE_ID = "bet:264:meditate", RECOVER_ID = "bet:264:recover";
/** Applied at a turn end, before the status tick of that same turn: 2 = until the end of the next one. */
const MEDITATE_TICKS = 2;

const meditateDef = (): StatusDef => markDef({
  id: MEDITATE_ID, name: MEDITATE, category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  desc: "暴击伤害提升20%；影分身有30%概率抵挡全部单体伤害，直至下一回合结束。",
}, StatusBook);
const recoverDef = (): StatusDef => markDef({
  id: RECOVER_ID, name: "回气", category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  desc: "速度降低40%，回合结束时无法进入冥想状态。",
}, StatusBook);

export const isHakuro = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, MEDITATE_SKILL_ID) && !!skillById(e, ULT_ID);
export const isMeditating = (e: Entity): boolean => e.hasStatus(MEDITATE_ID);
export const isRecovering = (e: Entity): boolean => e.hasStatus(RECOVER_ID);
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;

function enterState(battle: any, k: Entity, def: StatusDef, turns: number, effect: { prop: string; value: number; mode: "FIXED" | "ADD_RATE" }, skill: string): void {
  setStackedStatus(k, def, 1, 1, k.id, [effect], turns);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: k.id, status: def.id, name: def.name, category: def.category, duration: turns, ref: def.id, known: true, skill });
}

// ───────────────────────── 冥想 ─────────────────────────

function onTurnEnd(battle: any, k: Entity, ctx: any): void {
  if (ctx?.actor?.id !== k.id || !isRealTurn(ctx.type) || !k.alive || isRecovering(k)) return;
  enterState(battle, k, meditateDef(), MEDITATE_TICKS, { prop: "crid", value: HAKURO264.meditateCrid, mode: "FIXED" }, MEDITATE);
}

/** Clone roll of each running attack: skill scope → "attacker:defender" → blocked. */
const attackRolls = new WeakMap<object, Map<string, boolean>>();

function rollClone(battle: any): boolean {
  battle.rng.expect("hakuro264_clone");
  return battle.rng.testHit(HAKURO264.blockChance);
}

/** One roll per attack: later hits of the same skill resolution reuse it. */
function isBlocked(battle: any, k: Entity, src: Entity): boolean {
  const scope = [...(battle.resolutionStack ?? [])].reverse().find((s: any) => s?.type === "SKILL");
  if (!scope) return rollClone(battle);
  const rolls = attackRolls.get(scope) ?? new Map<string, boolean>();
  attackRolls.set(scope, rolls);
  const key = src.id + ":" + k.id;
  const known = rolls.get(key);
  if (known !== undefined) return known;
  const blocked = rollClone(battle);
  rolls.set(key, blocked);
  return blocked;
}

function onAttacked(battle: any, k: Entity, ctx: any): void {
  const { source: src, target, type, skillTag } = ctx?.input ?? {};
  if (target?.id !== k.id || ctx.cancelled || !src || src.teamId === k.teamId || !isMeditating(k)) return;
  if (type === DamageType.INDIRECT || type === DamageType.CONDUCTION || String(skillTag ?? "").startsWith(STATUS_TICK_TAG)) return;
  if (isAoeHit(battle, src) || !isBlocked(battle, k, src)) return;
  ctx.cancelled = true;
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: MEDITATE, effect: "影分身抵挡全部单体伤害", target: k.id, src: src.id });
}

// ───────────────────────── 无我 ─────────────────────────

/** Units whose 无我 is resolving → whether it has defeated an enemy. */
const ultKills = new WeakMap<Entity, boolean>();

/** Pushes the target back; true = the push brought it to the start of the bar. */
function pushToEnd(battle: any, k: Entity, v: Entity, skill: string): boolean {
  shiftBar(battle, v, -(isMeditating(k) ? HAKURO264.pushMeditating : HAKURO264.push), skill);
  const entry = battle.timeline.get(v.id);
  return !!entry && !battle.timeline.isLocked(v.id) && entry.pos <= 0;
}

async function shoot(battle: any, k: Entity, v: Entity, ratio: number, x: any): Promise<void> {
  const source = "betting:264:ultCrit:" + k.id;
  k.addModifier({ prop: "cri", value: HAKURO264.ultCrit, mode: "FIXED", source });
  try {
    await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" },
      () => battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL, 1, x.lifesteal ?? null));
  } finally { k.removeModifiersBySource(source); }
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== ULT_ID) return null;
  return {
    kind: "HAKURO264_ULT",
    run: async (battle, k, hurt, primary) => {
      if (!primary?.alive || primary.teamId === k.teamId) return;
      if (!hurt.includes(primary)) hurt.push(primary);
      const isAtEnd = pushToEnd(battle, k, primary, x.name);
      if (isAtEnd) battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: x.name, effect: "击退至行动条末端：伤害1.5倍", target: primary.id });
      const ratio = Number(x.damage?.[0]?.ratioMax ?? HAKURO264.ultRatio) / 100 * (isAtEnd ? HAKURO264.endMultiplier : 1);
      ultKills.set(k, false);
      await shoot(battle, k, primary, ratio, x);
      const hasKilled = ultKills.get(k) === true;
      ultKills.delete(k);
      if (!k.alive) return;
      const turns = HAKURO264.slowTurns + (inOwnTurn(battle, k) ? 1 : 0);
      enterState(battle, k, recoverDef(), turns, { prop: "spd", value: -HAKURO264.slow, mode: "ADD_RATE" }, x.name);
      if (hasKilled) shiftBar(battle, k, HAKURO264.killBar, x.name);
    },
  };
}

// ───────────────────────── AI target, installation ─────────────────────────

/** Duel note: 无我 → the enemy with the highest HP ratio (equal ratios: the highest HP). */
const target: BettingKit["target"] = (self, x, cands) => {
  if (!bettingActive() || x?.id !== ULT_ID || !isHakuro(self)) return null;
  const foes = cands.filter(v => v.alive && v.teamId !== self.teamId);
  if (!foes.length) return null;
  const ratio = (v: Entity): number => v.hp / v.maxHp;
  const best = foes.reduce((a, b) => (ratio(b) > ratio(a) || (ratio(b) === ratio(a) && b.hp > a.hp) ? b : a));
  return { target: best, rule: "白狼: 无我 → 生命比例最高的敌方 (duel note)" };
};

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isHakuro);
  if (!units.length) return [];
  installTurnTracker(battle);
  return units.map(k => {
    registerOwnerHandler(battle, "betting:264:meditate:" + k.id, k.id, EV.TURN_END, ctx => onTurnEnd(battle, k, ctx));
    registerOwnerHandler(battle, "betting:264:clone:" + k.id, k.id, EV.BEFORE_DAMAGE, ctx => onAttacked(battle, k, ctx), "ALL");
    registerOwnerHandler(battle, "betting:264:kill:" + k.id, k.id, EV.DEATH, ctx => {
      if (ultKills.has(k) && ctx?.killerId === k.id && ctx.target?.teamId !== k.teamId) ultKills.set(k, true);
    }, "ALL", { passive: false });
    return { entityId: k.id, mechanic: "冥想 at turn end unless recovering (+20% crit damage, 30% to block a single-target attack) · 无我 285% with +30% crit, push 20% / 50% in 冥想, x1.5 when pushed to the start of the bar, -40% SPD for 1 turn, +90% bar on a kill · target: highest HP ratio" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [ULT_ID]: { note: "无我: the push (20% or 50%) and the +90% bar on a kill run in betting-hakuro264.ts (compiled as three unconditional shifts)", patch: { timeline: [] } },
  }),
  damageHook,
  target,
  install,
};
