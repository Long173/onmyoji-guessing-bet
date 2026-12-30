// compile/betting-young-ootengu315.ts — 少羽大天狗 (SP 315, Global: Jr Ootengu) at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 315_01..315_03 (+ upgrade lines), buff_3152_1 穿云 (Cloud Piercer), buff_3153_1 逐风
// (Wind Chaser); data/kb/ai.json and duiyi.json row 315; vdlonmyoji hero/315 (same text, no awakened line, no sub-skill).
// kamigame.jp 陰陽師/式神/少羽大天狗 (JP server, last updated 2024-09-03, read 2026-12-24) for what the KB leaves open: EVERY attack of
// 羽刃之风 sends the small hurricanes (3 enemies: 5 hits on the target + 10 on the others; 9 attacks: 9 + 18), and killing the
// target half-way does not reduce their number.
// Before this module: no small hurricanes, no L5 extra attacks, 逐风 / 穿云 / the onibi discount did nothing, and the "highest HP"
// target rule was not understood (always the first enemy).
//   风缠 (315_01) · 125% ATK (L5), compiled, kept.
//   幼羽 (315_02, passive, sealed by passive suppression) · within one cast, each repeated damage on the same target: +10%.
//        A control effect lands on him: 穿云, +100% SPD for 2 turns. Damage dealt: +1 逐风 (+1 SPD, max 80); 羽刃之风 costs
//        1 onibi less per 40 stacks (3 -> 2 -> 1).
//   羽刃之风 (315_03, 3 onibi) · 5 attacks of 50% ATK (L4) on the target, +2 attacks per defeated non-summon enemy, at most +4 (L5);
//        each attack also sends up to 2 small hurricanes (one per other enemy), 50% ATK (L4) on random other enemies.
//   AI · compiled KB cast row kept: 羽刃之风 whenever affordable, on the enemy with the highest current HP (target() below: KB rule
//        and duel note). 风缠 keeps the compiled KB target rule (below 30% HP first).
// Readings (unverified — listed in the coverage note):
//   · The +10% is additive (+10 / +20 / +30 / +40%), counted per target, small hurricanes included; a negated hit does not count.
//   · 逐风: 1 stack per damage of his skills (absorbed hits too, negated ones not); soul and reflected damage give none.
//   · The hurricanes of one attack hit different enemies; targetable summons count as enemies for them.
//   · Defeated enemies are counted when the skill starts ("初始攻击次数").
//   · Sealed: the stacks and their SPD stay (marks), the discount and the +10% stop. A new control refreshes 穿云.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, setStackedStatus, stacksOn, passiveSuppressed, targetableFoes,
  untargetableInBetting, registerOwnerHandler, isControlDef,
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";
import { isReflectDamage } from "./betting-hitotsume.ts";
import { randomHitTarget } from "./betting-random-hit.ts";

export const JR_OOTENGU = Object.freeze({
  basicRatio: 125, bladeRatio: 50, attacks: 5, extraPerDefeat: 2, extraMax: 4, hurricanes: 2, ramp: 0.1,
  windCap: 80, windSpd: 1, windPerOrb: 40, cloudSpd: 1, cloudTurns: 2,
});
export const WIND_ID = "bet:3153_1";
export const CLOUD_ID = "bet:3152_1";
const PASSIVE = "幼羽", BLADE = "羽刃之风", BLADE_ID = "315_03";

const windDef = () => markDef({ id: WIND_ID, name: "逐风", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】提升1点速度，上限80层。" }, StatusBook);
const cloudDef = () => markDef({ id: CLOUD_ID, name: "穿云", category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  desc: "【增益、印记】提升100%速度。" }, StatusBook);

export const isJrOotengu = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "315_02") && !!skillById(e, BLADE_ID);
export const windStacks = (o: Entity): number => stacksOn(o, WIND_ID, o.id);

// ───────────────────────── 幼羽 ─────────────────────────

/** Damage of his skills: +1 逐风. */
function gainWind(battle: any, o: Entity, ctx: any): void {
  const isSkillDamage = ctx?.input?.source?.id === o.id && !String(ctx.input.skillTag ?? "").startsWith("soul:") && !isReflectDamage(ctx);
  if (!isSkillDamage || !ctx.result?.triggersSoul || !(ctx.result.final > 0)) return;
  const from = windStacks(o);
  if (from >= JR_OOTENGU.windCap) return;
  const stacks = setStackedStatus(o, windDef(), from + 1, JR_OOTENGU.windCap, o.id, [{ prop: "spd", value: JR_OOTENGU.windSpd, mode: "FIXED" }]);
  battle.trace.push({ t: "STACKS", id: o.id, status: WIND_ID, name: "逐风", from, stacks, skill: PASSIVE, ref: "buff_3153_1" });
}

/** A control effect landed on him: 穿云 for 2 of his turns (the running one not counted). */
function gainCloud(battle: any, o: Entity, ctx: any): void {
  const landed = o.statuses.find(s => s.def.id === String(ctx?.status ?? ""));
  if (ctx?.entity?.id !== o.id || !landed || !isControlDef(landed.def)) return;
  const def = cloudDef();
  const turns = JR_OOTENGU.cloudTurns + (inOwnTurn(battle, o) ? 1 : 0);
  // addStatus appends the effects it receives: a refresh keeps the single +100%.
  o.addStatus(def, o.id, 1, turns, o.hasStatus(CLOUD_ID) ? [] : [{ prop: "spd", value: JR_OOTENGU.cloudSpd, mode: "ADD_RATE" }], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: o.id, dst: o.id, status: def.id, name: def.name, category: def.category, duration: turns, ref: "buff_3152_1", known: true, skill: PASSIVE });
}

// ───────────────────────── 羽刃之风 ─────────────────────────

/** 5 attacks, +2 per defeated non-summon enemy (at most +4). */
export function attackCount(battle: any, o: Entity): number {
  const defeated = (battle.teams[1 - o.teamId].members as Entity[]).filter(m => m.dead && !isSummonUnit(m)).length;
  return JR_OOTENGU.attacks + Math.min(JR_OOTENGU.extraMax, defeated * JR_OOTENGU.extraPerDefeat);
}

/** Up to 2 different random enemies other than the target. */
function hurricaneTargets(battle: any, o: Entity, primary: Entity): Entity[] {
  let pool = targetableFoes(battle, o).filter(v => v.id !== primary.id);
  const picked: Entity[] = [];
  while (pool.length && picked.length < JR_OOTENGU.hurricanes) {
    battle.rng.expect("jrootengu315_hurricane");
    const v: Entity = battle.rng.pick(pool) ?? pool[0];
    picked.push(v);
    pool = pool.filter(x => x.id !== v.id);
  }
  return picked;
}

function bladeHook(): Hook {
  return {
    kind: "JR_OOTENGU_BLADES",
    run: async (battle, o, hurt, primary) => {
      if (!primary) return;
      const dealt = new Map<number, number>();
      const strike = async (v: Entity): Promise<void> => {
        if (!o.alive || !v.alive || untargetableInBetting(v)) return;
        const repeats = dealt.get(v.id) ?? 0;
        const ramp = passiveSuppressed(o) ? 1 : 1 + JR_OOTENGU.ramp * repeats;
        const res = await battle.damage(o, v, o.prop("atk") * JR_OOTENGU.bladeRatio / 100 * ramp, DamageType.NORMAL, 1, null);
        if (Number(res?.final ?? 0) > 0) dealt.set(v.id, repeats + 1);
        if (!hurt.includes(v)) hurt.push(v);
      };
      const attacks = attackCount(battle, o);
      for (let n = 1; n <= attacks && o.alive; n++) {
        await battle.withinResolution({ id: "HIT:" + BLADE + "#" + n, type: "HIT" }, async () => {
          await strike(primary);
          for (const v of o.alive ? hurricaneTargets(battle, o, primary) : []) await strike(randomHitTarget(battle, o, v));
        });
      }
    },
  };
}

// ───────────────────────── install ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isJrOotengu);
  if (units.length) installTurnTracker(battle);
  for (const o of units) {
    registerOwnerHandler(battle, "betting:315:wind:" + o.id, o.id, EV.AFTER_DAMAGE, ctx => gainWind(battle, o, ctx));
    registerOwnerHandler(battle, "betting:315:cloud:" + o.id, o.id, EV.STATUS_ADD, ctx => gainCloud(battle, o, ctx));
  }
  return units.map(o => ({
    entityId: o.id,
    mechanic: "幼羽: +10% per repeated damage on the same target in a cast, 逐风 +1 SPD per damage (max 80), 羽刃之风 -1 onibi per 40, 穿云 +100% SPD 2 turns when controlled · 羽刃之风 5 (+2 per defeated enemy, max 9) attacks of 50%, each with up to 2 small hurricanes of 50% on other enemies",
  }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "315_02": { note: "幼羽: 穿云, 逐风, the onibi discount and the +10% ramp run in betting-young-ootengu315.ts", patch: { statusRefConditionOnly: [0, 1, 2] } },
    [BLADE_ID]: { note: "羽刃之风: attacks, ramp and small hurricanes run by betting-young-ootengu315.ts damageHook (one slot of 50% instead of the folded 50/55/60/65/70 segments)",
      patch: { damage: [{ ratio: JR_OOTENGU.bladeRatio, type: "NORMAL", base: "atk" }], damageSegments: null } },
  }),
  cost: (_battle, self, sk, base) => {
    if (!bettingActive() || (sk?.ir ?? sk)?.id !== BLADE_ID || !isJrOotengu(self) || passiveSuppressed(self)) return base;
    return Math.max(0, base - Math.floor(windStacks(self) / JR_OOTENGU.windPerOrb));
  },
  damageHook: x => (bettingActive() && x?.id === BLADE_ID ? bladeHook() : null),
  target: (self, x, cands) => {
    if (!bettingActive() || x?.id !== BLADE_ID || !cands.length || !isJrOotengu(self)) return null;
    return { target: cands.reduce((a, b) => (b.hp > a.hp ? b : a)), rule: "少羽大天狗: 羽刃之风优先选择当前生命最高的单位 (KB AI, duel note)" };
  },
  install,
};
