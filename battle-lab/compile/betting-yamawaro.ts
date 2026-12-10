// compile/betting-yamawaro.ts — 山童 (R 243, Global "Yamawaro") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 243_01..243_03 (+ upgrade lines), tips_2 基础概率 / tips_108 眩晕 ("无法被驱散，
// 无法动作"); data/kb/en-text.json (Global: Rock Crusher / Monstrous Strength / Mountain Breaker); data/kb/ai.json row 243
// (cast 3技能 whenever possible, 1技能 targets an enemy below 40% HP first — both compiled correctly, kept).
// Before this module: both active skills dealt their compiled max-level damage (correct, kept), but Monstrous Strength
// did nothing — its stun clause compiled as a control slot of the passive, which is never cast.
//   碎岩 Rock Crusher (243_01) · 120% ATK (L5), compiled, kept.
//   怪力 Monstrous Strength (243_02, passive) · each hit of his attacks (Rock Crusher, every one of Mountain Breaker's
//        3 hits on every enemy): 8% base chance (effect hit / RES contest, immunity) to Stun the hit enemy for 1 turn
//        (bearer turns: bearerTurnControl). Sealed by passive suppression. Compiled control slot removed (patch).
//   崩山 Mountain Breaker (243_03, 3 onibi) · every enemy 3 × 43% ATK (L5), compiled, kept.
// Readings (unverified — listed in the coverage note):
//   · "攻击时" rolls once per hit on each enemy hit (Mountain Breaker = up to 3 rolls per enemy), not once per cast.
//     Hits on an enemy already carrying his Stun do not roll again (no refresh).
//   · Only hits of his active skills count (indirect damage, soul damage, support damage never roll); a counter /
//     assist that casts one of his skills counts. The hit enemy must survive the hit.
//   · Stun duration counts on the bearer's turns; landing during the bearer's own turn adds one turn.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV } from "../kernel/types.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { bettingActive, isSummonUnit, skillById, registerOwnerHandler, applyContested } from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { installTurnTracker, inOwnTurn, currentSkillOf, isSupportDamage } from "./betting-scope.ts";

export const YAMAWARO = Object.freeze({ basicRatio: 120, crashRatio: 43, crashHits: 3, stunChance: 0.08, stunTurns: 1 });
const STUN = "stun";
const ATTACK_SKILLS: ReadonlySet<string> = new Set(["243_01", "243_03"]);

export const isYamawaro = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "243_02") && !!skillById(e, "243_03");

const hasHisStun = (v: Entity, y: Entity): boolean => v.statuses.some(s => s.def.id === STUN && s.sourceId === y.id);

/** Monstrous Strength on one hit enemy: 8% base chance (contested) to Stun it for 1 of its turns. */
export async function monstrousStrength(battle: any, y: Entity, v: Entity, skill: string): Promise<boolean> {
  if (!v?.alive || !(v.hp > 0) || v.teamId === y.teamId || hasHisStun(v, y)) return false;
  const turns = YAMAWARO.stunTurns + (inOwnTurn(battle, v) ? 1 : 0);
  return applyContested(battle, y, v, bearerTurnControl(STUN), YAMAWARO.stunChance, turns, [], { skill, ref: "tips_108" });
}

function onHit(battle: any, y: Entity, ctx: any): Promise<boolean> | undefined {
  const v: Entity | undefined = ctx?.input?.target;
  if (!bettingActive() || ctx?.input?.source?.id !== y.id || !v || v.teamId === y.teamId) return;
  if (ctx?.result?.type === DamageType.INDIRECT || isSupportDamage(ctx)) return;
  const sk = currentSkillOf(battle, y);
  if (!sk || !ATTACK_SKILLS.has(String(sk.ir?.id))) return;
  return monstrousStrength(battle, y, v, "怪力");
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isYamawaro);
  if (!units.length) return out;
  installTurnTracker(battle);
  for (const y of units) {
    registerOwnerHandler(battle, "betting:243:" + EV.AFTER_DAMAGE + ":" + y.id, y.id, EV.AFTER_DAMAGE,
      async (ctx: any) => { await onHit(battle, y, ctx); }, "ALL");
    out.push({ entityId: y.id, mechanic: "怪力 8% base Stun 1 bearer turn per hit of 碎岩 / 崩山 (contested, sealed by passive suppression) · 碎岩 120% / 崩山 3 × 43% compiled" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "243_02": { note: "怪力: the per-hit 8% Stun runs from betting-yamawaro.ts (compiled control slot of the never-cast passive removed)", patch: { controlRefs: [] } },
  }),
  install,
};
