// compile/betting-pierce.ts — DEF left out of one hit ("ignores N DEF", "counts as -N DEF"). MAX (betting) mode only.
// User ruling 2026-12-24: indirect damage (tips_5, "always crits on a target with 0 DEF") also crits when the DEF left after
// ignoring is 0. The kernel only knows the real DEF, so the kits' BEFORE_DAMAGE handlers settle it here.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV } from "../kernel/types.ts";

const DEF_CONSTANT = 300;   // kernel/damage.ts defenseMultiplier = 300 / (300 + def)
/** A counted DEF below this is 0 (it is worked back from the multiplier). */
const ZERO_DEF = 1e-6;
/** Runs before the handlers that read whether the hit crits (priority 0). */
const PIERCE_PRIORITY = 50;

/** DEF still counted in this hit, after the cuts already made. */
export const countedDef = (res: any): number => Math.max(0, DEF_CONSTANT / Number(res.defenseMultiplier) - DEF_CONSTANT);

/** Recomputes the hit with `def` as the target's DEF. */
export function setCountedDef(ctx: any, def: number): void {
  const res = ctx.result, source: Entity = ctx.input.source;
  const next = DEF_CONSTANT / (DEF_CONSTANT + Math.max(0, def));
  res.final *= next / Number(res.defenseMultiplier);
  res.defenseMultiplier = next;
  if (res.type !== DamageType.INDIRECT || res.isCrit || def > ZERO_DEF) return;
  const crid = source.prop("crid");
  res.isCrit = true;
  res.critMultiplier = crid;
  res.raw *= crid;
  res.final *= crid;
}

/** Global BEFORE_DAMAGE handler of a DEF cut. */
export function registerPierce(battle: any, id: string, fn: (ctx: any) => void, priority = PIERCE_PRIORITY): void {
  if (battle.bus.hasHandler(id)) return;
  battle.bus.register({ id, ownerId: 0, code: EV.BEFORE_DAMAGE, range: "ALL", priority, passive: false, fn: async (ctx: any) => { fn(ctx); } });
}
