// compile/betting-random-hit.ts — one hit of a skill that picks a random enemy. MAX (betting) mode only.
// User ruling 2026-12-24: Tsukuyomi's False Moon can take each random-target hit, one roll per hit (betting-tsukuyomi394.ts
// installs the rule; nothing changes and nothing is rolled without it).
import type { Entity } from "../kernel/entity.ts";
import { bettingActive } from "./betting-shared.ts";

export type RandomHitRule = (battle: any, attacker: Entity, picked: Entity) => Entity;
const RULES = new WeakMap<object, RandomHitRule>();

export const setRandomHitRule = (battle: any, rule: RandomHitRule): void => { RULES.set(battle, rule); };

/** The unit that really takes a hit aimed at the randomly picked `picked`. */
export function randomHitTarget(battle: any, attacker: Entity, picked: Entity): Entity {
  const rule = bettingActive() ? RULES.get(battle) : undefined;
  return rule ? rule(battle, attacker, picked) : picked;
}
