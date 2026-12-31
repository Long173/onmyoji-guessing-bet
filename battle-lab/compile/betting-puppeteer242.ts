// compile/betting-puppeteer242.ts — 傀儡师 (SR 242, Global "Puppeteer") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 242_01..242_03 (+ upgrade lines); data/kb/en-text.json (Global); vdlonmyoji hero/242.json
// (awakening = the passive 傀儡·追击, same text as the KB: no line missing, no sub-skill); kamigame.jp 傀儡師 (same numbers, five
// separate crit rolls for 傀儡·爆发; stops at 2022-05-27); wiki.biligame.com/yys 傀儡师 (same passive text); data/kb/ai.json row 242;
// duiyi.json ("三技能选择生命比例最高者"). The 2016 passive (修复, heal when crit) of old guides no longer exists.
// Before this module: 傀儡·追击 did nothing in a duel (never cast) and was compiled as 10% of ATK instead of the target's max HP;
// 傀儡·爆发 went for the highest HP value instead of the highest HP ratio.
//   傀儡·出击 Puppet: Attack (242_01) · 125% ATK (L5), compiled, kept.
//   傀儡·追击 Puppet: Pursuit (242_02, passive, sealed by passive suppression) · each damage dealt: 20% chance to deal 10% of the
//        target's max HP to it, at most 120% ATK.
//   傀儡·爆发 Puppet: Burst (242_03, 3 onibi) · 5 hits of 67% ATK (L5) on one target, compiled, kept.
//   AI · compiled KB rows kept: 傀儡·爆发 whenever affordable, else 傀儡·出击 on an enemy below 20% HP first. The target of
//        傀儡·爆发 is hand-written: the highest HP ratio (duel note).
// Readings (unverified — listed in the coverage note):
//   · One roll per damage instance: up to 5 for 傀儡·爆发. Only the damage of Puppeteer's own skills rolls (counters and assists included),
//     not soul damage: user ruling 2026-12-24 on the same wording, Jr Ootengu 315.
//   · Pursuit is plain damage ("伤害", no type written): DEF applies, it can crit and trigger souls. It never triggers itself.
//   · The cap is on the damage before DEF and crit, and uses the current ATK.
//   · No pursuit on a target that the hit defeated. Equal HP ratios: the highest HP.
// Not modelled: nothing.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV } from "../kernel/types.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { bettingActive, isSummonUnit, registerOwnerHandler, skillById } from "./betting-shared.ts";

export const PUPPETEER = Object.freeze({ chance: 0.2, hpRatio: 0.1, capAtk: 1.2 });
const PURSUIT = "242_02", BURST = "242_03";
/** skillTag of the extra damage: tagged damage never rolls, so it cannot trigger itself. */
export const PURSUIT_TAG = "傀儡·追击";

export const isPuppeteer = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PURSUIT) && !!skillById(e, BURST);
const isUp = (e: Entity): boolean => e.alive && e.hp > 0;

/** Damage of Puppeteer's own skills: pursuits, souls, reflections and other kits' extra damages carry a skillTag. */
const isSkillDamage = (ctx: any): boolean =>
  !ctx?.input?.skillTag && ctx?.input?.type === DamageType.NORMAL && Number(ctx?.result?.final ?? 0) > 0;

export const pursuitBase = (p: Entity, v: Entity): number => Math.min(v.maxHp * PUPPETEER.hpRatio, p.prop("atk") * PUPPETEER.capAtk);

async function pursue(battle: any, p: Entity, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.input?.target;
  if (!bettingActive() || !v || !isSkillDamage(ctx) || !isUp(p) || !isUp(v)) return;
  battle.rng.expect("puppeteer242:pursuit:" + v.id);
  if (!battle.rng.testHit(PUPPETEER.chance)) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: p.id, skill: PURSUIT_TAG, effect: "20%: 10% of the target's max HP (max 120% ATK)", target: v.id });
  await dealDamage(battle, { source: p, target: v, base: pursuitBase(p, v), rate: 1, type: DamageType.NORMAL, skillTag: PURSUIT_TAG });
}

/** Duel note: 傀儡·爆发 → the enemy with the highest HP ratio. */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== BURST || !isPuppeteer(self)) return null;
  const foes = cands.filter(v => v.alive && v.teamId !== self.teamId);
  if (!foes.length) return null;
  const ratio = (v: Entity) => v.hp / v.maxHp;
  const best = foes.reduce((a, b) => (ratio(b) > ratio(a) || (ratio(b) === ratio(a) && b.hp > a.hp) ? b : a));
  return { target: best, rule: "傀儡师: 三技能选择生命比例最高者 (duel note)" };
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isPuppeteer);
  for (const p of units) registerOwnerHandler(battle, "betting:242:pursuit:" + p.id, p.id, EV.AFTER_DAMAGE, ctx => pursue(battle, p, ctx));
  return units.map(p => ({ entityId: p.id, mechanic: "傀儡·追击: each skill damage 20% ⇒ 10% of the target's max HP (max 120% ATK), up to 5 rolls for 傀儡·爆发" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [PURSUIT]: { note: "傀儡·追击: runs in betting-puppeteer242.ts (compiled slot was 10% of ATK, on a passive that is never cast)", patch: { damage: [] } },
  }),
  target,
  install,
};
