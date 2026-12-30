// compile/betting-disarm.ts — disarm (tips_114): no basic attack; a dispelled disarm leaves -20% basic damage for 1 turn.
// MAX (betting) mode only, every battle. The kernel def only seals the souls; this module adds the rest.
//   · Own action, forced basic, counterattack: the action is lost (forbidBasic, no SKILL_START / SKILL_END).
//   · Assists, follow-ups and the onibi-short fallback: stopped where the skill executes (isBasicForbidden, character.ts).
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { bettingActive, ensureGlobalHandler, markDef } from "./betting-shared.ts";
import { currentSkillOf, inOwnTurn } from "./betting-scope.ts";

export const DISARM_ID = "disarm", WEAK_BASIC_ID = "bet:114_weakBasic";
const WEAK_CUT = 0.2, WEAK_TURNS = 1;

const weakDef = () => markDef({ id: WEAK_BASIC_ID, name: "缴械·余势", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  desc: "缴械被驱散：普攻伤害降低20%，持续1回合。" }, StatusBook);

/** The lost action of a disarmed unit: no execute, so the engine only logs it. */
const NO_BASIC = Object.freeze({ name: "缴械", cost: 0, ir: null });

const basicOf = (e: Entity): any => (e.skills ?? []).find((s: any) => Number(s.cost) === 0) ?? null;

export function isBasicForbidden(e: Entity, skillIndex: number): boolean {
  return bettingActive() && e.hasStatus(DISARM_ID) && basicOf(e)?.index === skillIndex;
}

/**
 * The engine writes the chosen skill to `ctx.skill` in several places (AI, forced basic, counterattack), all after
 * SKILL_SELECT: an accessor on this action's ctx covers them all.
 */
function forbidBasic(ctx: any): void {
  const a: Entity | undefined = ctx?.actor;
  if (!bettingActive() || !a?.hasStatus(DISARM_ID)) return;
  const filter = (sk: any): any => (sk && sk === basicOf(a) && a.hasStatus(DISARM_ID) ? NO_BASIC : sk);
  let chosen = filter(ctx.skill);
  Object.defineProperty(ctx, "skill", { configurable: true, enumerable: true, get: () => chosen, set: (sk: any) => { chosen = filter(sk); } });
}

function onDispelled(battle: any, ctx: any): void {
  const e: Entity | undefined = ctx?.entity;
  if (!bettingActive() || ctx?.status !== DISARM_ID || ctx.by !== "DISPEL" || !e?.alive) return;
  e.addStatus(weakDef(), Number(ctx.src ?? e.id), 1, WEAK_TURNS + (inOwnTurn(battle, e) ? 1 : 0), [], 1);
}

function weakenBasic(battle: any, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source;
  if (!bettingActive() || !src?.hasStatus(WEAK_BASIC_ID) || ctx.result.ignoresModifiers) return;
  const sk = currentSkillOf(battle, src);
  if (sk && sk === basicOf(src)) ctx.result.final *= 1 - WEAK_CUT;
}

/** Installed once per battle (after the turn tracker). */
export function installDisarm(battle: any): void {
  ensureGlobalHandler(battle, "betting:disarm:no-basic", EV.SKILL_SELECT, forbidBasic);
  ensureGlobalHandler(battle, "betting:disarm:dispelled", EV.STATUS_REMOVE, (ctx: any) => onDispelled(battle, ctx));
  ensureGlobalHandler(battle, "betting:disarm:weak-basic", EV.BEFORE_DAMAGE, (ctx: any) => weakenBasic(battle, ctx));
}
