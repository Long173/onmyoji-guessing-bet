// compile/betting-nekomata307.ts — 猫掌柜 (SR 307, Global "Nekomata") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 307_01..307_03 (+ upgrade lines), buff 3072_1 骑乘 (【通用、印记】); vdlonmyoji hero/307
// (user-trusted; same text, the +40% effect RES of 猫合战 is its awakened line and is already in the KB); KB AI row 307 and the
// duel note ("所有敌方生命大于70%，先二后三，存在敌方生命小于70%，使用三选择生命比例最低者"); kamigame.jp 猫又 page (last updated
// 2024-09-19, read 2026-12-30): same numbers and the same two AI conditions.
// Before this module: 猫猫召来 always pushed the target 20% and GAVE Nekomata's team 1 onibi (the drain was misread as a gain),
// Yukihime's 40% was missing, 猫合战 applied a mark without any number, 猫猫乱斗 called no cat, and the AI cast 猫合战 again and
// again while every enemy was above 70% HP.
//   猫猫召来 (307_01) · 100% ATK (L5), then one random cat helps:
//        黑之助 Kurosuke 60%: the target's team loses 1 onibi · 雪姬 Yukihime 40% ATK · 茶茶 Chacha: action bar -20%.
//   猫合战 (307_02, 2 onibi) · Riding for 2 turns: +20 SPD, +40% effect RES (awakened), every call brings two cats.
//   猫猫乱斗 (307_03, 3 onibi) · 5 x 50% ATK (L5) on one target, a call after every hit.
//   AI (hand-written) · an enemy at 70% HP or less, or one enemy left => 猫猫乱斗; otherwise 猫合战 when not riding, 猫猫乱斗 when
//        riding; the basic attack when onibi is short. 猫猫乱斗 takes the lowest HP% (compiled KB target rule, kept).
// Readings (unverified):
//   · "其中两只" = two independent draws, the same cat can come twice (user ruling 2026-12-31); each cat is equally likely.
//   · 猫合战 uses up the turn (no source mentions another action); its casting turn is not one of the 2 turns.
//   · Yukihime's hit is Nekomata's own normal damage (can crit, triggers souls: kamigame counts it for Harionna).
//   · Kurosuke's 60% and Chacha's push are not contested by effect hit / RES (as every other kit's drains and pushes).
//   · Once the target is defeated the remaining hits are lost. Of the cats called by the last hit only Kurosuke still helps
//     (user ruling 2026-12-31: it takes the onibi of the target's team).
// Not modelled: the "cooldown 2" kamigame lists for 猫合战 (in no other source; the AI never recasts it while riding).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import { bettingActive, isSummonUnit, skillById, markDef, setStackedStatus, shiftBar, drainOrbs, targetableFoes } from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";

export const NEKOMATA307 = Object.freeze({
  basicRatio: 100, brawlRatio: 50, brawlHits: 5,
  drainChance: 0.6, drain: 1, yukihimeRatio: 40, push: 0.2,
  rideTurns: 2, rideSpd: 20, rideEfr: 0.4, rideCats: 2,
  aiHp: 0.7,
});
export const RIDING_ID = "bet:3072_1";
const BASIC_ID = "307_01", RIDE_ID = "307_02", BRAWL_ID = "307_03", RIDING = "骑乘";

const ridingDef = () => markDef({ id: RIDING_ID, name: RIDING, category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  desc: "【通用、印记】骑上橘乃：提升20点速度、40%效果抵抗，每次呼唤小猫改为其中两只。" }, StatusBook);

export const isNekomata = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, RIDE_ID) && !!skillById(e, BRAWL_ID);
export const isRiding = (n: Entity): boolean => n.hasStatus(RIDING_ID);

// ───────────────────────── the three cats ─────────────────────────

interface Cat { readonly name: string; readonly clause: string; readonly helpsAfterKill?: boolean; readonly help: (battle: any, n: Entity, v: Entity) => Promise<void> | void }

const CATS: readonly Cat[] = Object.freeze([
  { name: "黑之助", clause: "60%概率削减1点鬼火", helpsAfterKill: true, help: (battle, n, v) => {
    battle.rng.expect("nekomata307_drain");
    if (battle.rng.testHit(NEKOMATA307.drainChance)) drainOrbs(battle, n, v.teamId, NEKOMATA307.drain, "黑之助");
  } },
  { name: "雪姬", clause: "造成攻击40%伤害", help: (battle, n, v) => strike(battle, n, v, NEKOMATA307.yukihimeRatio, "HIT:雪姬#1") },
  { name: "茶茶", clause: "击退20%行动条", help: (battle, _n, v) => shiftBar(battle, v, -NEKOMATA307.push, "茶茶") },
]);

async function strike(battle: any, n: Entity, v: Entity, ratio: number, scope: string): Promise<void> {
  await battle.withinResolution({ id: scope, type: "HIT" }, () => battle.damage(n, v, n.prop("atk") * ratio / 100, DamageType.NORMAL, 1, null));
}

/** The cats of one call: one, or two (independent draws) while riding. */
function drawCats(battle: any, n: Entity): Cat[] {
  return Array.from({ length: isRiding(n) ? NEKOMATA307.rideCats : 1 }, (): Cat => {
    battle.rng.expect("nekomata307_cat");
    return battle.rng.pick(CATS);
  });
}

async function callCats(battle: any, n: Entity, v: Entity): Promise<void> {
  for (const cat of drawCats(battle, n)) {
    if (!n.alive) return;
    if (!v.alive && !cat.helpsAfterKill) continue;
    battle.trace.push({ t: "SUBCAST", actor: n.id, ref: BASIC_ID, skill: cat.name, target: v.id, clause: cat.name + "：" + cat.clause });
    await cat.help(battle, n, v);
  }
}

// ───────────────────────── skills ─────────────────────────

const ATTACKS: Readonly<Record<string, { ratio: number; hits: number }>> = Object.freeze({
  [BASIC_ID]: Object.freeze({ ratio: NEKOMATA307.basicRatio, hits: 1 }),
  [BRAWL_ID]: Object.freeze({ ratio: NEKOMATA307.brawlRatio, hits: NEKOMATA307.brawlHits }),
});

function damageHook(x: any): Hook | null {
  const a = ATTACKS[String(x?.id ?? "")];
  if (!bettingActive() || !a) return null;
  return {
    kind: "NEKOMATA307_ATTACK",
    run: async (battle, n, hurt, primary) => {
      if (!primary?.alive) return;
      hurt.push(primary);
      for (let h = 1; h <= a.hits && n.alive && primary.alive; h++) {
        await strike(battle, n, primary, a.ratio, "HIT:" + x.name + "#" + h);
        if (n.alive) await callCats(battle, n, primary);
      }
    },
  };
}

function afterCast(battle: any, n: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== RIDE_ID || !isNekomata(n)) return false;
  const turns = NEKOMATA307.rideTurns + (inOwnTurn(battle, n) ? 1 : 0);
  setStackedStatus(n, ridingDef(), 1, 1, n.id, [
    { prop: "spd", value: NEKOMATA307.rideSpd, mode: "FIXED" },
    { prop: "efr", value: NEKOMATA307.rideEfr, mode: "FIXED" },
  ], turns);
  battle.trace.push({ t: "STATUS_APPLY", src: n.id, dst: n.id, status: RIDING_ID, name: RIDING, category: StatusCategory.COMMON_MARK,
    duration: turns, ref: "buff_3072_1", known: true, skill: x.name });
  return true;
}

// ───────────────────────── AI ─────────────────────────

function ruleSkill(battle: any, n: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isNekomata(n)) return null;
  const foes = targetableFoes(battle, n);
  const healthy = foes.length >= 2 && foes.every(v => v.hp / v.maxHp > NEKOMATA307.aiHp);
  const ride = healthy && !isRiding(n);
  const skill = skillById(n, ride ? RIDE_ID : BRAWL_ID);
  const why = !healthy ? "存在敌方生命不高于70%或仅剩1名敌人 → 猫猫乱斗" : ride ? "所有敌方生命大于70%，未骑乘 → 猫合战" : "所有敌方生命大于70%，骑乘中 → 猫猫乱斗";
  const cost = costOf(skill);
  if (!(cost > 0) || battle.teams[n.teamId].orbs.canPay(cost)) return { skill, rule: "猫掌柜: " + why + " (duel notes / KB AI)" };
  const basic = skillById(n, BASIC_ID);
  return basic ? { skill: basic, rule: "猫掌柜: 鬼火不足 → 猫猫召来" } : null;
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isNekomata);
  if (!units.length) return [];
  installTurnTracker(battle);
  ridingDef();
  return units.map(n => ({
    entityId: n.id,
    mechanic: "one random cat after every hit (60% -1 onibi / 40% ATK / -20% bar) · 猫合战 Riding 2 turns: +20 SPD, +40% RES, two cats per call · 猫猫乱斗 5 x 50%",
  }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [BASIC_ID]: { note: "猫猫召来: the random cat runs in betting-nekomata307.ts (compiled: a sure 20% push and +1 onibi for the own team)", patch: { timeline: [], orb: { gain: 0, cost: 0 } } },
    [RIDE_ID]: { note: "猫合战: Riding with its numbers is applied by betting-nekomata307.ts", patch: { statusRefConditionOnly: [0], targeting: ["自身"] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  install,
};
