// compile/betting-enenra281.ts — 烟烟罗 (SR 281, Global "Enenra") at max skill level. MAX (betting) mode only.
// (Not 遥念烟烟罗 Nostalgic Enenra 572 — that unit is betting-enenra.ts.)
//
// Sources: data/kb/shikigami.full.json 281_01..281_03 (+ upgrade lines), tips_107 变形 (Morph: undispellable, unable to act,
// passives disabled), tips_2 基础概率; vdlonmyoji hero 281 (awakened passive line: 10% base chance to Morph); data/kb/ai.json
// row 281 (3技能 always; 1技能 targets an enemy below 20% HP first); data/kb/duiyi.json ("技能目标随机").
// Before this module the passive did nothing (no damage cut, no Morph), the crit bonus of 烟之鬼 was missing and its 5
// single hits always landed on the first enemy of the list.
//   蹂躏 (281_01) · 125% ATK (L5) on one enemy (compiled, kept).
//   扑朔迷离 (281_02, passive, sealed by passive suppression) · damage taken: 40% chance (L4) to be cut by 30% (L5).
//        Awakened: each hit of her attacks has a 10% base chance (effect hit / RES contest) to Morph the enemy for 1 turn.
//   烟之鬼 (281_03, 3 onibi) · 5 × 23% ATK on the target, then 53% ATK on every enemy (L5); every crit among the first 5
//        hits raises the last one by 30%.
//   AI · KB rows compiled correctly (kept): 烟之鬼 whenever affordable, else 蹂躏 (below 20% HP first). Target of 烟之鬼:
//        random (duel notes).
// Readings (unverified — listed in the coverage note):
//   · "攻击时" rolls once per hit on each enemy hit that survives it, the Yamawaro 243 / Hannya 271 convention: up to 6
//     rolls on the chosen target of 烟之鬼. Indirect, soul and support damage never roll.
//   · The crit bonuses add up (5 crits = +150%), they do not compound.
//   · "受到伤害时" = every damage instance of any source, indirect included (fixed damage takes no modifiers); one roll each.
//   · If the target dies before the 5th hit the remaining single hits are lost; the last hit still strikes everyone.
//   · Morph lasts 1 of the bearer's turns (+1 when it lands inside the bearer's own turn).
// Not modelled: nothing PvP-relevant (the text has no monster-only lines).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV } from "../kernel/types.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import { applyContested, bettingActive, isSummonUnit, registerOwnerHandler, skillById, untargetableInBetting, isVictim } from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { currentSkillOf, inOwnTurn, installTurnTracker, isSupportDamage } from "./betting-scope.ts";

export const ENENRA281 = Object.freeze({
  cutChance: 0.4, cut: 0.3, morphChance: 0.1, morphTurns: 1,
  hits: 5, hitRatio: 23, finalRatio: 53, critBonus: 0.3,
});
export const MORPH_ID = "morph";
const PASSIVE = "扑朔迷离";
const ATTACK_SKILLS: ReadonlySet<string> = new Set(["281_01", "281_03"]);
/** The target hook receives no battle; its random pick needs the battle RNG. */
const battleOf = new WeakMap<Entity, any>();

export const isEnenra281 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "281_02") && !!skillById(e, "281_03");

const targetable = (battle: any, e: Entity): Entity[] =>
  (battle.enemiesOf(e.teamId) as Entity[]).filter(v => v.alive && !untargetableInBetting(v));

/** Multiplier of the last hit after `crits` crits among the first five. Exported for the tests. */
export const finalMultiplier = (crits: number): number => 1 + ENENRA281.critBonus * crits;

// ───────────────────────── 烟之鬼 ─────────────────────────

/** HIT scope ids follow the compiled segments (#1.n single, #2.1 all): isAoeHit reads them. */
function smokeGhost(x: any): Hook {
  const name = x.name ?? "烟之鬼";
  const ratioOf = (slot: number, fallback: number): number => Number(x.damage?.[slot]?.ratioMax ?? fallback) / 100;
  const strike = (battle: any, e: Entity, v: Entity, ratio: number): Promise<any> =>
    battle.damage(e, v, e.prop("atk") * ratio, DamageType.NORMAL, 1, null);
  return {
    kind: "ENENRA281_SMOKE_GHOST",
    run: async (battle, e, hurt, primary) => {
      const v = primary?.alive && isVictim(e, primary) ? primary : targetable(battle, e)[0];
      if (!v) return;
      if (!hurt.includes(v)) hurt.push(v);
      let crits = 0;
      for (let n = 1; n <= ENENRA281.hits && e.alive && v.alive; n++) {
        await battle.withinResolution({ id: "HIT:" + name + "#1." + n, type: "HIT" }, async () => {
          const res = await strike(battle, e, v, ratioOf(0, ENENRA281.hitRatio));
          if (res?.isCrit) crits++;
        });
      }
      if (!e.alive) return;
      const ratio = ratioOf(1, ENENRA281.finalRatio) * finalMultiplier(crits);
      battle.trace.push({ t: "PASSIVE_PROC", actor: e.id, skill: name, effect: "前5次暴击" + crits + "次：最后的伤害提升" + crits * 30 + "%" });
      await battle.withinResolution({ id: "HIT:" + name + "#2.1", type: "HIT" }, async () => {
        for (const foe of targetable(battle, e)) {
          if (!e.alive) return;
          if (!foe.alive) continue;
          if (!hurt.includes(foe)) hurt.push(foe);
          await strike(battle, e, foe, ratio);
        }
      });
    },
  };
}

// ───────────────────────── 扑朔迷离 ─────────────────────────

/** Damage taken: 40% chance to be cut by 30%. */
function cutDamage(battle: any, e: Entity, ctx: any): void {
  const res = ctx?.result;
  if (!bettingActive() || ctx?.input?.target?.id !== e.id || !res || res.ignoresModifiers || !(res.final > 0)) return;
  battle.rng.expect("enenra281_cut");
  if (!battle.rng.testHit(ENENRA281.cutChance)) return;
  res.final *= 1 - ENENRA281.cut;
  battle.trace.push({ t: "PASSIVE_PROC", actor: e.id, skill: PASSIVE, effect: "该次伤害降低30%" });
}

/** Awakened: each hit of her attacks may Morph the enemy it struck. */
async function morphOnHit(battle: any, e: Entity, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.input?.target;
  if (!bettingActive() || ctx?.input?.source?.id !== e.id || !v || v.teamId === e.teamId || !v.alive || !(v.hp > 0)) return;
  if (ctx.input.skillTag || ctx.result?.type === DamageType.INDIRECT || isSupportDamage(ctx)) return;
  if (!ATTACK_SKILLS.has(String(currentSkillOf(battle, e)?.ir?.id))) return;
  await applyContested(battle, e, v, bearerTurnControl(MORPH_ID), ENENRA281.morphChance,
    ENENRA281.morphTurns + (inOwnTurn(battle, v) ? 1 : 0), [], { skill: PASSIVE, ref: "CONTROL:" + MORPH_ID });
}

// ───────────────────────── AI target / install ─────────────────────────

/** 烟之鬼: random target (duel notes). The basic attack keeps the KB rule. */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "281_03" || !isEnenra281(self)) return null;
  const battle = battleOf.get(self);
  const pool = cands.filter(v => v.alive && v.teamId !== self.teamId && !untargetableInBetting(v));
  if (!battle || !pool.length) return null;
  battle.rng.expect("enenra281_target");
  return { target: battle.rng.pick(pool) ?? pool[0], rule: "烟烟罗: 三技能目标随机 (duiyi)" };
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isEnenra281);
  if (!units.length) return [];
  installTurnTracker(battle);
  return units.map(e => {
    battleOf.set(e, battle);
    registerOwnerHandler(battle, "betting:281:cut:" + e.id, e.id, EV.BEFORE_DAMAGE, (ctx: any) => cutDamage(battle, e, ctx), "ALL");
    registerOwnerHandler(battle, "betting:281:morph:" + e.id, e.id, EV.AFTER_DAMAGE, (ctx: any) => morphOnHit(battle, e, ctx), "ALL");
    return { entityId: e.id, mechanic: "扑朔迷离 40% to cut damage taken by 30%, 10% base Morph (1 bearer turn) per hit · 烟之鬼 5 × 23% + 53% all, +30% per crit, random target" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "281_02": { note: "扑朔迷离: the 40% / -30% damage cut and the per-hit Morph run from betting-enenra281.ts (inert compiled control slot removed)", patch: { controlRefs: [] } },
  }),
  damageHook: (x: any) => (bettingActive() && x?.id === "281_03" ? smokeGhost(x) : null),
  target,
  install,
};
