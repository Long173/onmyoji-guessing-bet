// compile/betting-inuyasha313.ts — 犬夜叉 (SSR 313, Global "Inuyasha") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 313_01..313_03 (+ upgrade lines), buff_3131_1 风劲, tips_27 可行动状态 (free of control
// effects and banishment), data/kb/ai.json row 313; vdlonmyoji hero 313 (user-trusted): sub-skills 3136, 3136-2, 3136-3,
// 3136-4 = the four evolved Tessaigas, absent from the KB; data/kb/duiyi.json (AI: none; "seven cuts on six targets").
// Before this module the compiled IR: 风之伤 gave 1 Wind Force per cast that expired at once (SOURCE_TURN, 1 turn); 爆流破
// never ran (no counter, no evolution); 铁碎牙 hit 7 random enemies at 50% without the 80% extra attacks.
//   风之伤 (313_01) · 125% ATK (L5, compiled, kept), then 10% chance of 1 Wind Force. Every own turn end: +1 Wind Force.
//        Wind Force: +10 SPD and +5% damage per stack, max 5.
//   爆流破 (313_02, passive, sealed by passive suppression) · an enemy paid onibi while he can act: 10% + 16% per Wind Force
//        to counter it with 176% ATK x (1 + 10% per stack), which uses up every stack. Each counter evolves 铁碎牙 by one stage.
//   铁碎牙 (313_03, 3 onibi) · 7 attacks of 50% ATK (L5) on random enemies, each with 80% for one more on a random enemy.
//        Stage 1 Blood-Red: ignores shields. Stage 2 Adamant: + ignores 40% DEF. Stage 3 Dragon Scale: + dispels 1 buff of the
//        target before each attack, success = +10% Crit DMG (max 70%) for 1 turn. Stage 4 Pitch-Black: + the target's max HP
//        drops by 50% of the damage (never below 20% of the original), and the counter no longer uses up Wind Force.
//   AI (KB, compiled, kept) · 铁碎牙 whenever affordable, else 风之伤; 风之伤 targets a unit below 30% HP first.
// Readings (unverified — listed in the coverage note):
//   · The turn-end Wind Force does not depend on the skill used and is not a passive (passive suppression does not stop it).
//   · "消耗鬼火" = paying a skill's onibi cost; the counter comes after that skill. Counters never chain (as Battle.counterAttack).
//   · The 80% extra attack is rolled after each of the 7 attacks, at the same ratio, and does not roll again.
//   · The evolved effects belong to 铁碎牙 only, not to 风之伤 or the counter; the stage is read when the cast starts.
//   · The counter that reaches stage 4 still uses up the stacks (the evolution comes after it).
//   · Crit DMG "1 turn" = through his next own turn when gained in his own turn (same count as the other kits); a success
//     refreshes it. "Original" max HP = the value before his first cut. The cut counts the damage dealt, overkill included.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { dealDamage, type DamageInput } from "../kernel/damage.ts";
import { GameMath } from "../kernel/gamemath.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import { PERSIST, bettingActive, controlsOn, entityById, isSummonUnit, markDef, noteValue, registerOwnerHandler, setNote,
  setStackedStatus, skillById, stacksOn, targetableFoes, untargetableInBetting } from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { dispelOneBuff } from "./betting-koi.ts";
import { randomHitTarget } from "./betting-random-hit.ts";

export const INUYASHA = Object.freeze({
  basicWind: 0.1, windCap: 5, windSpd: 10, windDmg: 0.05,
  counterRatio: 176, counterBase: 0.1, counterPerWind: 0.16, counterDmgPerWind: 0.1,
  swordRatio: 50, swordHits: 7, extraChance: 0.8,
  defIgnore: 0.4, crid: 0.1, cridCap: 7, cridTurns: 1, maxHpCut: 0.5, maxHpFloor: 0.2,
});
export const STAGE = Object.freeze({ BLOOD: 1, ADAMANT: 2, DRAGON: 3, BLACK: 4 });
const STAGE_NAMES = ["铁碎牙", "血红铁碎牙", "金刚铁碎牙", "龙鳞铁碎牙", "漆黑铁碎牙"];
export const WIND_ID = "3131_1", CRID_ID = "bet:3136_crid";
const BASIC_ID = "313_01", COUNTER_ID = "313_02", SWORD_ID = "313_03";
const N_STAGE = "bet313:stage=", N_ORIGINAL_HP = "bet313:maxHp=";
const DEF_CONSTANT = 300;

const windDef = () => markDef({ id: WIND_ID, name: "风劲", category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】每层提升10点速度、5%伤害。" }, StatusBook);
const cridDef = () => markDef({ id: CRID_ID, name: "龙鳞铁碎牙", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "每层提升10%暴击伤害，上限70%，持续1回合。" }, StatusBook);

export const isInuyasha = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, COUNTER_ID) && !!skillById(e, SWORD_ID);
export const windOf = (k: Entity): number => stacksOn(k, WIND_ID, k.id);
/** Evolution stage of Tessaiga, 0..4. */
export const stageOf = (k: Entity): number => Number(noteValue(k, N_STAGE) ?? 0);
export const counterChance = (wind: number): number => Math.min(1, INUYASHA.counterBase + INUYASHA.counterPerWind * wind);
const ratioOf = (x: any, fallback: number): number => Number(x?.damage?.[0]?.ratioMax ?? x?.damage?.[0]?.ratio ?? fallback) / 100;

// ───────────────────────── Wind Force ─────────────────────────

export function setWind(battle: any, k: Entity, n: number, reason: string): void {
  if (!k.alive) return;
  const before = windOf(k);
  const now = setStackedStatus(k, windDef(), n, INUYASHA.windCap, k.id, [
    { prop: "spd", value: INUYASHA.windSpd, mode: "FIXED" }, { prop: "dmgDealtB", value: INUYASHA.windDmg, mode: "FIXED" },
  ]);
  if (now !== before) battle.trace.push({ t: "STACKS", id: k.id, status: WIND_ID, name: "风劲", stacks: now, reason });
}

function afterCast(battle: any, k: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== BASIC_ID || !isInuyasha(k)) return false;
  if (!k.alive) return true;
  battle.rng.expect("inuyasha313_wind");
  if (battle.rng.testHit(INUYASHA.basicWind)) setWind(battle, k, windOf(k) + 1, "风之伤");
  return true;
}

// ───────────────────────── counter ─────────────────────────

function counterHook(x: any): Hook {
  return {
    kind: "INUYASHA313_COUNTER",
    run: async (battle, k, hurt, primary) => {
      if (!primary?.alive || primary.teamId === k.teamId) return;
      hurt.push(primary);
      const wind = windOf(k);
      const rate = 1 + INUYASHA.counterDmgPerWind * wind;
      await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, () =>
        battle.damage(k, primary, k.prop("atk") * ratioOf(x, INUYASHA.counterRatio), DamageType.NORMAL, rate, x.lifesteal ?? null));
      if (wind > 0 && stageOf(k) < STAGE.BLACK) setWind(battle, k, 0, x.name);
    },
  };
}

function evolve(battle: any, k: Entity): void {
  const stage = stageOf(k);
  if (stage >= STAGE.BLACK) return;
  setNote(k, N_STAGE, stage + 1);
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "爆流破", target: k.id, effect: "铁碎牙进化：" + STAGE_NAMES[stage + 1] });
}

const insidePseudoTurn = (battle: any): boolean => {
  const cur = battle.bus.currentEvent;
  return cur !== null && (battle.bus.ancestry(cur) as Array<{ code: string }>).some(n => n.code === TurnType.PSEUDO_TURN);
};
/** tips_27: no control effect, not banished. */
const canAct = (k: Entity): boolean => k.alive && k.hp > 0 && controlsOn(k).length === 0
  && !isActionPrevented(k.statusDefs()) && !k.statuses.some(s => s.def.banish);

async function onOnibiPaid(battle: any, k: Entity, ctx: any): Promise<void> {
  if (!bettingActive() || !(Number(ctx?.amount) > 0) || ctx.team === k.teamId) return;
  const foe = entityById(battle, Number(ctx.actor)), sk = skillById(k, COUNTER_ID);
  if (!foe?.alive || !sk || foe.teamId === k.teamId || untargetableInBetting(foe) || !canAct(k) || insidePseudoTurn(battle)) return;
  battle.rng.expect("inuyasha313_counter");
  if (!battle.rng.testHit(counterChance(windOf(k)))) return;
  battle.trace.push({ t: "COUNTER", actor: k.id, target: foe.id, skill: sk.name, turn: battle.turn });
  await battle.runPseudoTurn(k, TurnType.PSEUDO_TURN, { skill: sk, target: foe, free: true });
  evolve(battle, k);
}

// ───────────────────────── Tessaiga ─────────────────────────

/** Tessaiga damages that ignore 40% DEF. */
const piercing = new WeakSet<DamageInput>();

function ignoreDef(ctx: any): void {
  const res = ctx?.result, input = ctx?.input;
  if (!input || !piercing.has(input) || !res) return;
  const old = Number(res.defenseMultiplier), def = Math.max(0, input.target.prop("def"));
  if (!(old > 0) || !(old < 1)) return;
  // Start from the DEF still counted, so that it adds up with another "ignores DEF" effect.
  const counted = DEF_CONSTANT / old - DEF_CONSTANT;
  const next = DEF_CONSTANT / (DEF_CONSTANT + Math.max(0, counted - def * INUYASHA.defIgnore));
  res.final *= next / old;
  res.defenseMultiplier = next;
}

/** The next normal damage written to `v` skips its shields. Returns the undo for a damage that never landed. */
function pierceShields(v: Entity): () => void {
  const host = v as any;
  const undo = () => { delete host.mutateHp; };
  host.mutateHp = (kind: any, amount: number, src: string) => {
    if (src !== `dmg:${DamageType.NORMAL}`) return Object.getPrototypeOf(v).mutateHp.call(v, kind, amount, src);
    undo();
    const hidden = (v.shields as any[]).filter(s => !s.broken);
    for (const s of hidden) s.broken = true;
    try { return v.mutateHp(kind, amount, src); } finally { for (const s of hidden) s.broken = false; }
  };
  return undo;
}

function dragonScale(battle: any, k: Entity, v: Entity): void {
  if (!dispelOneBuff(battle, k, v, STAGE_NAMES[STAGE.DRAGON])) return;
  const turns = INUYASHA.cridTurns + (inOwnTurn(battle, k) ? 1 : 0);
  const now = setStackedStatus(k, cridDef(), stacksOn(k, CRID_ID, k.id) + 1, INUYASHA.cridCap, k.id,
    [{ prop: "crid", value: INUYASHA.crid, mode: "FIXED" }], turns);
  battle.trace.push({ t: "STACKS", id: k.id, status: CRID_ID, name: "龙鳞铁碎牙", stacks: now, duration: turns, reason: "驱散成功" });
}

function cutMaxHp(battle: any, k: Entity, v: Entity, dealt: number): void {
  if (!v.alive || !(v.hp > 0) || !(dealt > 0)) return;
  if (noteValue(v, N_ORIGINAL_HP) === null) setNote(v, N_ORIGINAL_HP, v.maxHp);
  const before = v.maxHp, floor = Number(noteValue(v, N_ORIGINAL_HP)) * INUYASHA.maxHpFloor;
  const next = Math.max(floor, before - dealt * INUYASHA.maxHpCut);
  if (!(next < before)) return;
  v.maxHp = next;
  v.hp = Math.min(v.hp, next);
  battle.trace.push({ t: "MAX_HP_CHANGE", id: v.id, before: GameMath.display(before), after: GameMath.display(next), src: k.id, skill: STAGE_NAMES[STAGE.BLACK] });
}

/** One attack on a random enemy. */
async function swordAttack(battle: any, k: Entity, x: any, no: string, stage: number, hurt: Entity[]): Promise<void> {
  const pool = targetableFoes(battle, k);
  if (!pool.length || !k.alive) return;
  battle.rng.expect("hit_target:" + x.name + "#" + no);
  const v: Entity = randomHitTarget(battle, k, battle.rng.pick(pool));
  if (!hurt.includes(v)) hurt.push(v);
  if (stage >= STAGE.DRAGON) dragonScale(battle, k, v);
  const input: DamageInput = { source: k, target: v, base: k.prop("atk") * ratioOf(x, INUYASHA.swordRatio), rate: 1, type: DamageType.NORMAL,
    ...(x.lifesteal ? { lifesteal: x.lifesteal } : {}) };
  if (stage >= STAGE.ADAMANT) piercing.add(input);
  const undo = stage >= STAGE.BLOOD ? pierceShields(v) : null;
  try {
    const res = await battle.withinResolution({ id: "HIT:" + x.name + "#" + no, type: "HIT" }, () => dealDamage(battle, input));
    if (stage >= STAGE.BLACK) cutMaxHp(battle, k, v, Number(res?.final ?? 0));
  } finally { undo?.(); }
}

function swordHook(x: any): Hook {
  return {
    kind: "INUYASHA313_TESSAIGA",
    run: async (battle, k, hurt) => {
      const stage = stageOf(k);
      if (stage > 0) battle.trace.push({ t: "SKILL_VARIANT", actor: k.id, skill: x.name, variant: STAGE_NAMES[stage], reason: "进化" + stage });
      for (let i = 1; i <= INUYASHA.swordHits; i++) {
        if (!k.alive) return;
        await swordAttack(battle, k, x, String(i), stage, hurt);
        battle.rng.expect("inuyasha313_extra#" + i);
        if (battle.rng.testHit(INUYASHA.extraChance)) await swordAttack(battle, k, x, i + "+", stage, hurt);
      }
    },
  };
}

function damageHook(x: any): Hook | null {
  if (!bettingActive()) return null;
  if (x?.id === COUNTER_ID) return counterHook(x);
  return x?.id === SWORD_ID ? swordHook(x) : null;
}

/** 爆流破 is a passive: the AI never picks it. */
const gate = (_battle: any, _self: Entity, sk: any): string | null => ((sk?.ir ?? sk)?.id === COUNTER_ID ? "PASSIVE_COUNTER_ONLY" : null);

// ───────────────────────── install ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const units = bettingActive() ? entities.filter(isInuyasha) : [];
  if (!units.length) return [];
  installTurnTracker(battle);
  return units.map(k => {
    registerOwnerHandler(battle, "betting:313:wind:" + k.id, k.id, EV.TURN_END, (ctx: any) => {
      if (bettingActive() && ctx?.actor?.id === k.id) setWind(battle, k, windOf(k) + 1, "回合结束");
    }, "SELF", { passive: false });
    registerOwnerHandler(battle, "betting:313:counter:" + k.id, k.id, EV.ORB_COST, (ctx: any) => onOnibiPaid(battle, k, ctx), "ALL");
    registerOwnerHandler(battle, "betting:313:pierce:" + k.id, k.id, EV.BEFORE_DAMAGE, ignoreDef, "SELF", { passive: false });
    return { entityId: k.id, mechanic: "风之伤 125%, 10% Wind Force, +1 per own turn end (max 5: +10 SPD, +5% damage each) · 爆流破 enemy pays onibi ⇒ 10% + 16%/stack counter 176% x (1 + 10%/stack), uses the stacks, evolves 铁碎牙 · 铁碎牙 7 x 50% random + 80% extra each; stages: ignore shields / 40% DEF / dispel + Crit DMG / max HP cut" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [BASIC_ID]: { note: "风之伤: Wind Force (10% per cast, +1 per own turn end, no duration) runs in betting-inuyasha313.ts (compiled 1-turn marks made condition-only)", patch: { statusRefConditionOnly: [0, 1] } },
    [COUNTER_ID]: { note: "爆流破: the counter runs in betting-inuyasha313.ts (compiled self target and Wind Force slot removed)", patch: { statusRefConditionOnly: [0], targeting: ["敌方目标"] } },
  }),
  damageHook, afterCast, gate, install,
};
