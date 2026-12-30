// compile/betting-yasha276.ts — 夜叉 (SR 276, Yasha) at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 276_01..276_03 (+ upgrade lines); data/kb/ai.json row 276; vdlonmyoji hero/276 (same
// text; the passive is the awakened skill, no extra line). kamigame.jp 陰陽師/式神/夜叉 (JP server, last updated 2022-05, read
// 2026-12-24): same effects, silent on the two readings below that concern the chain and the speed buff.
// Before this module: 鬼魅 did nothing; 黄泉之海 hit a RANDOM enemy instead of the chosen target and never repeated.
//   屠戮 (276_01) · 125% ATK (L5).
//   鬼魅 (276_02, passive, sealed by passive suppression) · each damage he deals: 50% (L5) for +20 SPD, 2 turns.
//   黄泉之海 (276_03, 3 onibi) · 238% ATK (L5) on the target, then 50% to use the skill again for free on a random enemy.
//   AI · compiled KB rows kept: 黄泉之海 whenever affordable; 屠戮 targets a unit below 20% HP first.
// Readings (unverified — listed in the coverage note):
//   · The repeat is a use of the same skill, so it rolls 50% again, until a roll fails.
//   · The random enemy can be the same target again, or a targetable summon; a dead first target does not stop the repeat.
//   · +20 SPD does not stack: a new proc refreshes the 2 turns (+1 when it lands in his own turn). Dispellable buff.
//   · Procs come from hits of his skills (absorbed hits too, immune ones not), not from soul damage.
//   · Repeats belong to the same action: counterattacks answer once. They stop when he can no longer act.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, StatusCategory } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, setStackedStatus, passiveSuppressed, targetableFoes,
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";
import { randomHitTarget } from "./betting-random-hit.ts";

export const YASHA = Object.freeze({
  basicRatio: 125, seaRatio: 238, repeat: 0.5, spdChance: 0.5, spd: 20, spdTurns: 2,
});
/** Safety stop of the endless repeat (uses of the skill in one cast). */
const CHAIN_LIMIT = 60;
export const SPD_ID = "bet:276_spd";
const BASIC = "屠戮", GHOST = "鬼魅", SEA = "黄泉之海";

const spdDef = () => markDef({ id: SPD_ID, name: GHOST, category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】速度提升20点，持续2回合（刷新，不叠加）。" }, StatusBook);

export const isYasha = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "276_01") && !!skillById(e, "276_03");

function rollSpeed(battle: any, y: Entity): void {
  if (!y.alive || !skillById(y, "276_02") || passiveSuppressed(y)) return;
  battle.rng.expect("yasha276_speed");
  if (!battle.rng.testHit(YASHA.spdChance)) return;
  const turns = YASHA.spdTurns + (inOwnTurn(battle, y) ? 1 : 0);
  setStackedStatus(y, spdDef(), 1, 1, y.id, [{ prop: "spd", value: YASHA.spd, mode: "FIXED" }], turns);
  battle.trace.push({ t: "STATUS_APPLY", src: y.id, dst: y.id, status: SPD_ID, name: GHOST, category: StatusCategory.BUFF_STATE,
    duration: turns, ref: SPD_ID, known: true, skill: GHOST, note: "SPD +20" });
}

async function hit(battle: any, y: Entity, v: Entity, name: string, ratio: number, n: number): Promise<void> {
  await battle.withinResolution({ id: "HIT:" + name + "#" + n, type: "HIT" }, async () => {
    const res = await battle.damage(y, v, y.prop("atk") * ratio / 100, DamageType.NORMAL, 1, null);
    if (Number(res?.final ?? 0) > 0) rollSpeed(battle, y);
  });
}

/** 黄泉之海: the chosen target, then a random enemy for as long as the 50% roll succeeds. */
async function seaChain(battle: any, y: Entity, first: Entity): Promise<void> {
  await hit(battle, y, first, SEA, YASHA.seaRatio, 1);
  for (let use = 2; use <= CHAIN_LIMIT && y.alive && !isActionPrevented(y.statusDefs()); use++) {
    const foes = targetableFoes(battle, y);
    if (!foes.length) return;
    battle.rng.expect("yasha276_repeat");
    if (!battle.rng.testHit(YASHA.repeat)) return;
    battle.rng.expect("yasha276_target");
    const v = randomHitTarget(battle, y, battle.rng.pick(foes) as Entity);
    battle.trace.push({ t: "PASSIVE_PROC", actor: y.id, skill: SEA, target: v.id, repeats: use - 1, effect: "50%概率：对随机敌方目标重复施放此技能" });
    await hit(battle, y, v, SEA, YASHA.seaRatio, use);
  }
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || (x?.id !== "276_01" && x?.id !== "276_03")) return null;
  return {
    kind: "YASHA_ATTACK",
    run: async (battle, y, _hurt, primary) => {
      if (!primary?.alive) return;
      if (x.id === "276_03") await seaChain(battle, y, primary);
      else await hit(battle, y, primary, BASIC, YASHA.basicRatio, 1);
    },
  };
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isYasha);
  if (units.length) installTurnTracker(battle);
  return units.map(y => ({
    entityId: y.id,
    mechanic: "鬼魅 50% per damage dealt: +20 SPD 2 turns · 黄泉之海 238% on the target, 50% to repeat for free on a random enemy after every use",
  }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "276_03": { note: "黄泉之海: the first use hits the chosen target; only the 50% repeat (betting-yasha276.ts) is random", patch: { targeting: ["敌方目标"] } },
  }),
  damageHook,
  install,
};
