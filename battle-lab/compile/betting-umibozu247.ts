// compile/betting-umibozu247.ts — 海坊主 (SR 247, Global "Umibozu") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 247_01..247_03 (+ upgrade lines), data/kb/en-text.json (Global: Water Tornado /
// Blessed Water / Huge Wave, same meaning), vdlonmyoji hero 247 (awakened text of the passive: 100% instead of 60%; the
// KB text already is the awakened one), KB AI row 247. Before this module the passive did nothing: "100% of that damage"
// was compiled as a 100% max-HP heal slot of a passive that is never cast, and the 15% decay was unparsed.
//   水龙卷 Water Tornado (247_01) · 125% ATK (L5) on one enemy (compiled, kept).
//   祝福之水 Blessed Water (247_02, passive, sealed by passive suppression) · every damage instance of Umibozu's skill or
//        normal attack heals the non-summon ally with the lowest HP ratio (Umibozu included) for 100% of that damage.
//        Repeated heals on the same ally within one action decrease by 15% each.
//   巨浪 Huge Wave (247_03, 3 onibi) · 3 waves of 45% ATK (L5) on every enemy (compiled, kept) — up to 15 heals.
//   AI (KB) · Huge Wave whenever affordable, otherwise Water Tornado on an enemy below 20% HP first — the compiled rules
//        do exactly that (no ruleSkill / target here).
// Readings (unverified — listed in the coverage note):
//   · "依次递减15%" is additive (100%, 85%, 70% … 0% from the 8th heal), as for Tamamo no Mae and Susabi; it is the lower
//     of the two readings (the other: 0.85^n).
//   · "该次伤害" = HP lost + damage absorbed by shields; overkill is not counted.
//   · Only the damage of the skill / normal attack itself heals; soul damage (Seductress …) does not.
//   · The heal cannot crit (the damage crit is already in the amount); heal modifiers apply as usual.
//   · When every ally is at full HP nothing is healed and the decay does not advance.
//   · "一次行动" = one turn or one counter / assist; the decay starts again with the next one.
// Not modelled: nothing PvP-relevant (the text has no monster-only lines).
import type { Entity } from "../kernel/entity.ts";
import { EV } from "../kernel/types.ts";
import { healTarget } from "../kernel/damage.ts";
import { GameMath } from "../kernel/gamemath.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { bettingActive, ensureGlobalHandler, isSummonUnit, registerOwnerHandler, skillById } from "./betting-shared.ts";
import { currentSkillOf } from "./betting-scope.ts";

export const UMIBOZU247 = Object.freeze({ healRatio: 1, repeatDecay: 0.15 });
const PASSIVE = "祝福之水";
const OFF_FIELD_NOTE = "offField:form:";

export const isUmibozu = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "247_02") && !!skillById(e, "247_03");

const ratioOf = (e: Entity): number => e.hp / Math.max(1, e.maxHp);
const isOnField = (e: Entity): boolean => !(e.notes ?? []).some(n => n.startsWith(OFF_FIELD_NOTE));

/** Heal multiplier of the (n+1)-th heal on the same ally within one action. Exported for the tests. */
export const repeatFactor = (n: number): number => Math.max(0, 1 - UMIBOZU247.repeatDecay * n);

/** Living non-summon ally with the lowest HP ratio (first in team order on a tie), or null when nobody is hurt. */
export function lowestAlly(battle: any, u: Entity): Entity | null {
  const hurt = (battle.teams[u.teamId].members as Entity[])
    .filter(m => m.alive && m.hp > 0 && m.hp < m.maxHp && !isSummonUnit(m) && isOnField(m));
  return hurt.reduce<Entity | null>((low, m) => (!low || ratioOf(m) < ratioOf(low) ? m : low), null);
}

/** Damage of Umibozu's own skill / normal attack: untagged damage inside its SKILL scope (soul and tick damage is tagged). */
const isOwnSkillDamage = (battle: any, u: Entity, ctx: any): boolean =>
  ctx?.input?.source?.id === u.id && !ctx.input.skillTag && !!currentSkillOf(battle, u);

async function blessedWater(battle: any, u: Entity, ctx: any, healed: Map<number, number>): Promise<void> {
  if (!bettingActive() || !u.alive || !isOwnSkillDamage(battle, u, ctx)) return;
  const dealt = Number(ctx.result?.applied ?? 0) + Number(ctx.result?.absorbed ?? 0);
  if (!(dealt > 0)) return;
  const ally = lowestAlly(battle, u);
  if (!ally) return;
  const repeats = healed.get(ally.id) ?? 0;
  const amount = dealt * UMIBOZU247.healRatio * repeatFactor(repeats);
  healed.set(ally.id, repeats + 1);
  if (!(amount > 0)) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: u.id, skill: PASSIVE, effect: "治疗等同该次伤害 " + GameMath.display(amount) + "（第" + (repeats + 1) + "次）", target: ally.id });
  await healTarget(battle, u, ally, amount);
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  return entities.filter(isUmibozu).map(u => {
    const healed = new Map<number, number>();   // ally id → heals received in the running action
    registerOwnerHandler(battle, "betting:247:blessed-water:" + u.id, u.id, EV.AFTER_DAMAGE,
      (ctx: any) => blessedWater(battle, u, ctx, healed));
    ensureGlobalHandler(battle, "betting:247:action-end:" + u.id, EV.ACTION_END, (ctx: any) => {
      if (ctx?.actor?.id === u.id) healed.clear();
    });
    return { entityId: u.id, mechanic: "祝福之水 every skill / basic damage instance heals the lowest-HP-ratio non-summon ally for 100% of it, −15% per repeat on the same ally within one action" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "247_02": { note: "祝福之水: the damage-based heal and its 15% decay run in betting-umibozu247.ts; the compiled 100% max-HP heal slot is removed", patch: { heal: [] } },
  }),
  install,
};
