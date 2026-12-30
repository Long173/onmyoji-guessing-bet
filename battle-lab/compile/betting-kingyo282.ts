// compile/betting-kingyo282.ts — the Goldfish of 金鱼姬 (SR 282, Global "Kingyo") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.json 282_03 (+ L5 line); vdlonmyoji hero/282.json (user-trusted) skill 2824 鱼之怒 ("向敌方目标
// 喷射水球，造成攻击100%伤害"). The rest of the kit (summon, 扇舞, the 8-turn 金鱼·反击, AI gate) is in betting-mechanics.ts.
//   鱼之怒 Fish Fury (2824) · on its own turns (100% of Kingyo's SPD) the Goldfish deals 100% of its ATK to 1 enemy; L5: 50%
//        to push that enemy back 30%. Before this module the Goldfish never acted and the push was on 金鱼·反击.
//   金鱼·助阵 (282_03) · an attacked ally that takes single-target damage: the Goldfish shares 40% of it, before Soul Edge
//        (薙魂), until the attack ends, at most once per attack (= one protected ally per attack).
// Readings (unverified):
//   · Fish Fury's target is a random enemy (no rule in any source); no immediate use when summoned; not while it is unable to act.
//   · Sharing: "attack" = damage of an enemy's own running skill (no soul, reflected, passive or damage-over-time damage); summons
//     are not protected. The share is fixed damage from the attacker, taken before the target's other reductions run.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, TurnType } from "../kernel/types.ts";
import { isActionPrevented } from "../kernel/status.ts";
import { bettingActive, isSummonUnit, ensureGlobalHandler, shiftBar, targetableFoes, STATUS_TICK_TAG } from "./betting-shared.ts";
import { currentSkillOf, isAoeHit } from "./betting-scope.ts";
import { redirectShare } from "./betting-amezaiku.ts";
import { randomHitTarget } from "./betting-random-hit.ts";

export const KINGYO282 = Object.freeze({ furyRatio: 100, pushChance: 0.5, push: 0.3, share: 0.4 });
/** Above the souls' BEFORE_DAMAGE priority (20, soul/custom-effects.ts): "优先于薙魂触发". */
const BEFORE_SOUL_EDGE = 21;
const NOT_AN_ATTACK = ["soul:", "reflect:", STATUS_TICK_TAG];

/** Fish Fury: 100% of the Goldfish's ATK on a random enemy, then the L5 push. */
export async function fishFury(battle: any, g: Entity): Promise<void> {
  const pool = targetableFoes(battle, g);
  if (!g.alive || !pool.length || isActionPrevented(g.statusDefs())) return;
  battle.rng.expect("kingyo282_fury_target");
  const v: Entity = randomHitTarget(battle, g, pool.length === 1 ? pool[0] : battle.rng.pick(pool));
  battle.trace.push({ t: "SUBCAST", actor: g.id, ref: "282_03", skill: "鱼之怒", target: v.id, clause: "金鱼的回合：使用鱼之怒攻击敌方目标" });
  await battle.withinResolution({ id: "SKILL:鱼之怒", type: "SKILL" }, () =>
    battle.withinResolution({ id: "HIT:鱼之怒#1", type: "HIT" }, () =>
      battle.damage(g, v, g.prop("atk") * KINGYO282.furyRatio / 100, DamageType.NORMAL, 1, null)));
  if (!v.alive) return;
  battle.rng.expect("timeline_prob:鱼之怒:" + v.id);
  if (battle.rng.testHit(KINGYO282.pushChance)) shiftBar(battle, v, -KINGYO282.push, "鱼之怒");
}

/** The running skill of `src` (its innermost SKILL scope), or null: passive damage inside another unit's skill is no attack. */
function attackScope(battle: any, src: Entity): object | null {
  if (!isSummonUnit(src) && !currentSkillOf(battle, src)) return null;
  return [...(battle.resolutionStack ?? [])].reverse().find((s: any) => s?.type === "SKILL") ?? null;
}

/** Installs the Goldfish's turn and its damage sharing for `owner` (registered once per battle). */
export function installKingyo282(battle: any, owner: Entity, goldfish: () => Entity | null): void {
  if (!bettingActive()) return;
  ensureGlobalHandler(battle, "betting:282:fury:" + owner.id, EV.TURN_START, async (ctx: any) => {
    const g = goldfish();
    if (!g || ctx?.actor?.id !== g.id || (ctx.type !== TurnType.NORMAL && ctx.type !== TurnType.NEW_TURN)) return;
    await fishFury(battle, g);
  });
  const shareId = "betting:282:share:" + owner.id;
  if (battle.bus.hasHandler(shareId)) return;
  const protectedIn = new WeakMap<object, number>();
  battle.bus.register({
    id: shareId, ownerId: 0, code: EV.BEFORE_DAMAGE, range: "ALL", priority: BEFORE_SOUL_EDGE, passive: false,
    fn: async (ctx: any) => {
      const v: Entity | undefined = ctx?.input?.target, src: Entity | undefined = ctx?.input?.source;
      if (!v || !src || v.teamId !== owner.teamId || src.teamId === owner.teamId || isSummonUnit(v) || ctx.cancelled) return;
      const g = goldfish(), scope = attackScope(battle, src);
      const tag = String(ctx.input.skillTag ?? "");
      if (!g || !scope || NOT_AN_ATTACK.some(p => tag.startsWith(p)) || isAoeHit(battle, src)) return;
      if (v.statuses.some(s => s.def.name === "孤立") || (protectedIn.get(scope) ?? v.id) !== v.id) return;
      if (await redirectShare(battle, ctx, g, KINGYO282.share, "金鱼·助阵") > 0) protectedIn.set(scope, v.id);
    },
  });
}
