// compile/betting-confusion.ts — Confusion (tips_103): "forced to basic-attack a random target of the field".
// MAX (betting) mode only, every battle, whatever the source. User ruling 2026-12-24: the unit can hit its own allies.
//   · Own real turn: the target is drawn from every other living, targetable unit of both sides, summons included.
//   · A taunt / provoke on the same unit chooses the target instead.
//   · Target of All (342) is the priority target of Confused units: its own target rule decides then.
import type { Entity } from "../kernel/entity.ts";
import { EV } from "../kernel/types.ts";
import { isActionPrevented } from "../kernel/status.ts";
import { bettingActive, ensureGlobalHandler, stacksOn, untargetableInBetting } from "./betting-shared.ts";
import { DISARM_ID } from "./betting-disarm.ts";

export const CONFUSE_ID = "confuse";
/** 众矢之的 (betting-hoshiguma.ts). */
export const TARGET_OF_ALL_ID = "bet:3423_1";

const isRealTurn = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";
/** Units whose real turn just started: their next SKILL_SELECT belongs to that turn (pseudo turns have no TURN_START). */
const turnOpen = new WeakSet<Entity>();

/** Confused, with no other forced basic attack. */
function isFreelyConfused(a: Entity): boolean {
  const forced = a.statuses.filter(s => s.def.forcesBasicAttack);
  return forced.length > 0 && forced.every(s => s.def.id === CONFUSE_ID);
}

/** Random target of a Confused unit's basic attack; null = the usual target rules decide. */
export function confusedTarget(battle: any, a: Entity): Entity | null {
  if (!bettingActive() || !isFreelyConfused(a) || isActionPrevented(a.statusDefs()) || a.hasStatus(DISARM_ID)) return null;
  const field = (battle.allEntities() as Entity[]).filter(e => e.alive && e.id !== a.id && !untargetableInBetting(e));
  if (!field.length || field.some(e => stacksOn(e, TARGET_OF_ALL_ID) > 0)) return null;
  battle.rng.expect("confused-target:" + a.id);
  const target: Entity = battle.rng.pick(field);
  battle.trace.push({ t: "PASSIVE_PROC", actor: a.id, skill: "混乱", target: target.id, effect: "强制普攻场上随机目标" });
  return target;
}

function onSelect(battle: any, ctx: any): void {
  const a: Entity | undefined = ctx?.actor;
  if (!a || !turnOpen.delete(a) || ctx.target) return;
  ctx.target = confusedTarget(battle, a);
}

/** Installed once per battle. */
export function installConfusion(battle: any): void {
  ensureGlobalHandler(battle, "betting:confusion:turn-start", EV.TURN_START, (ctx: any) => { if (ctx?.actor && isRealTurn(ctx)) turnOpen.add(ctx.actor); });
  ensureGlobalHandler(battle, "betting:confusion:target", EV.SKILL_SELECT, (ctx: any) => onSelect(battle, ctx));
}
