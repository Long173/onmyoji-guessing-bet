// compile/betting-juzu301.ts — 数珠 (R 301, Global "Juzu") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 301_01..301_03 (+ upgrade lines); buffs 3010_1 降魔 ("【减益、状态】降低-10%效果命中"),
// 3012_1 佛珠 (Prayer Bead: "【通用、印记】累计6颗时，消耗全部的佛珠来对敌方全体造成攻击136%伤害，并有30%概率击退30%行动条");
// tips_2 基础概率 / tips_3 控制效果 / tips_17 无法动作; KB AI row 301. vdlonmyoji hero/301 has the same skill text and no
// awakened line. No English skill text and no duel note exist for her. Heal base only: news.4399.com/yyssy/xinde/m/801755.html
// (skill rework article, read 2026-12-24): "驱散的每个减益效果会为该友方单位回复数珠生命上限3%的生命".
// Before this module only the 125% basic attack worked: 降魔 had no effect, the beads never came, the AI never cast 禅意
// (both KB conditions unresolved) and a cast would have dispelled at once and pulled herself 30%.
//   降魔杖 (301_01) · 125% ATK (L5, compiled, kept); 降魔: -10% effect hit for 2 bearer turns (100% base, contested, afterCast).
//   轮回 (301_02, passive, sealed by passive suppression) · every enemy action while she can act => +1 Prayer Bead; while
//        meditating with no bead => 1 bead at once. 6 beads => all consumed, 150% ATK (L4) to every enemy, each with a
//        flat 30% chance of -50% bar (L5).
//   禅意 (301_03, 2 onibi) · meditates 2 turns. While she can act, before each ally's turn (her own included): one roll of
//        40% + 10% per bead to dispel up to 3 (L5) debuffs / control effects. Each one dispelled heals the ally for 5% (L4)
//        of Juzu's max HP; a success consumes 1 bead and gives the ally +30% bar after that turn. No dispel (roll failed or
//        nothing to dispel) => +40% effect RES for 1 turn.
//   AI (hand-written, KB rows) · 禅意 while no allied Juzu meditates and the onibi suffices, else 降魔杖 (KB target rule).
// Readings (unverified — listed in the coverage note):
//   · One bead and one +30% per successful turn, not per dispelled effect (the text allows both).
//   · "敌方每次行动" = a real turn (NORMAL / NEW_TURN) in which the enemy used a skill; counters, assists and turns lost to
//     control give none; summons count.
//   · Meditation covers her next 2 own turns after the cast; the RES lasts through the ally's next turn.
//   · 驱散 respects dispellability (stun, morph ... stay); control effects go first.
//   · Meditation cannot be dispelled and pauses, without ending, while she is unable to act.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, applyContested, setStackedStatus,
  stacksOn, shiftBar, targetableFoes, passiveSuppressed, isControlDef, isDebuffOrControl,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const JUZU = Object.freeze({
  hitDown: 0.1, hitDownP: 1, hitDownTurns: 2,
  beadCap: 6, waveRatio: 1.5, pushP: 0.3, push: 0.5,
  zenTurns: 2, zenP: 0.4, zenPerBead: 0.1, dispels: 3, heal: 0.05, bar: 0.3, res: 0.4, resTurns: 1,
});
export const HITDOWN_ID = "bet:3010_1", BEAD_ID = "bet:3012_1", ZEN_ID = "bet:301_zen", RES_ID = "bet:301_res", PULL_ID = "bet:301_pull";
const WAVE = "轮回", ZEN = "禅意";

const hitDownDef = () => markDef({ id: HITDOWN_ID, name: "降魔", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】降低10%效果命中，持续2回合。" }, StatusBook);
const beadDef = () => markDef({ id: BEAD_ID, name: "佛珠", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】累计6颗时，消耗全部的佛珠来对敌方全体造成攻击150%伤害，并有30%概率击退50%行动条。" }, StatusBook);
const zenDef = () => markDef({ id: ZEN_ID, name: "打坐", category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  desc: "禅意：打坐2回合，友方回合开始前有概率驱散减益状态或控制效果。" }, StatusBook);
const resDef = () => markDef({ id: RES_ID, name: "禅意·效果抵抗", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, desc: "禅意未成功驱散：效果抵抗提升40%，持续1回合。" }, StatusBook);
/** Pending "+30% bar after this turn"; removed at the bearer's turn end. */
const pullDef = () => markDef({ id: PULL_ID, name: "禅意·拉条", category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  desc: "禅意成功驱散：本回合后增加30%行动条。" }, StatusBook);

export const isJuzu = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "301_02") && !!skillById(e, "301_03");
export const beadsOf = (j: Entity): number => stacksOn(j, BEAD_ID, j.id);
export const isMeditating = (j: Entity): boolean => j.statuses.some(s => s.def.id === ZEN_ID);
const canAct = (j: Entity): boolean => j.alive && !isActionPrevented(j.statusDefs());
const isRealTurn = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";
const bearerTurns = (battle: any, e: Entity, n: number): number => (inOwnTurn(battle, e) ? n + 1 : n);

// ───────────────────────── Prayer Beads (301_02) ─────────────────────────

function setBeads(battle: any, j: Entity, n: number, reason: string): void {
  const now = setStackedStatus(j, beadDef(), n, JUZU.beadCap, j.id, []);
  battle.trace.push({ t: "STACKS", id: j.id, status: BEAD_ID, name: "佛珠", stacks: now, skill: WAVE, reason });
}

/** Meditating with no bead => 1 bead at once. */
function refillBead(battle: any, j: Entity): void {
  if (j.alive && !passiveSuppressed(j) && isMeditating(j) && beadsOf(j) === 0) setBeads(battle, j, 1, "打坐期间没有佛珠");
}

/** 6 beads consumed: 150% ATK to every enemy, flat 30% chance of -50% bar on each. */
async function releaseBeads(battle: any, j: Entity): Promise<void> {
  setBeads(battle, j, 0, "累计6颗，全部消耗");
  const foes = targetableFoes(battle, j);
  battle.trace.push({ t: "SKILL_CAST", actor: j.id, skill: WAVE, cost: 0, target: foes[0]?.id ?? null, hits: 1, outOfTurn: true });
  await battle.withinResolution({ id: "SKILL:" + WAVE, type: "SKILL" }, async () => {
    for (const v of foes) {
      if (!v.alive || !j.alive) continue;
      await battle.withinResolution({ id: "HIT:" + WAVE + "#1", type: "HIT" }, () =>
        battle.damage(j, v, j.prop("atk") * JUZU.waveRatio, DamageType.NORMAL, 1, null));
      if (!v.alive) continue;
      battle.rng.expect("juzu301:push");
      if (battle.rng.testHit(JUZU.pushP)) shiftBar(battle, v, -JUZU.push, WAVE);
    }
  });
  await battle.drainEvents();
  refillBead(battle, j);
}

/** Enemies that used a skill in the running real turn, per battle. */
const acted = new WeakMap<object, Set<number>>();
const actedOf = (battle: any): Set<number> => {
  const known = acted.get(battle);
  if (known) return known;
  const fresh = new Set<number>();
  acted.set(battle, fresh);
  return fresh;
};

async function onEnemyAction(battle: any, j: Entity, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.actor;
  if (!v || v.teamId === j.teamId || !isRealTurn(ctx) || !actedOf(battle).has(v.id) || !canAct(j)) return;
  setBeads(battle, j, beadsOf(j) + 1, "敌方行动");
  if (beadsOf(j) >= JUZU.beadCap) await releaseBeads(battle, j);
}

// ───────────────────────── 禅意 (301_03) ─────────────────────────

function applySelfTimed(battle: any, j: Entity, dst: Entity, def: any, turns: number,
                        effects: Array<{ prop: string; value: number; mode: "FIXED" | "ADD_RATE" }>): void {
  for (const st of dst.statuses.filter(s => s.def.id === def.id)) dst.expireStatus(st);
  const n = bearerTurns(battle, dst, turns);
  dst.addStatus(def, j.id, 1, n, effects, 1);
  battle.trace.push({ t: "STATUS_APPLY", src: j.id, dst: dst.id, status: def.id, name: def.name, category: def.category, duration: n, ref: def.id, known: true, skill: ZEN });
}

/** Dispels one debuff / control effect (controls first); false = nothing dispellable left. */
function dispelOne(battle: any, j: Entity, a: Entity): boolean {
  const pool = a.statuses.filter(s => s.def.dispellable && isDebuffOrControl(s.def));
  const st = pool.find(s => isControlDef(s.def)) ?? pool[0];
  if (!st || !a.dispel(st.def.id)) return false;
  const what = isControlDef(st.def) ? "CONTROL" : "DEBUFF";
  const row = { status: st.def.id, name: st.def.name, by: "DISPEL", side: "ALLY", what, src: j.id, skill: ZEN };
  battle.trace.push({ t: "STATUS_REMOVE", id: a.id, ...row });
  battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: a, ...row }, a.id, a.teamId);
  return true;
}

async function beforeAllyTurn(battle: any, j: Entity, ctx: any): Promise<void> {
  const a: Entity | undefined = ctx?.actor;
  if (!a?.alive || a.teamId !== j.teamId || !isRealTurn(ctx) || !isMeditating(j) || !canAct(j)) return;
  refillBead(battle, j);
  battle.rng.expect("juzu301:zen");
  const isSuccess = battle.rng.testHit(JUZU.zenP + JUZU.zenPerBead * beadsOf(j));
  let dispelled = 0;
  while (isSuccess && dispelled < JUZU.dispels && dispelOne(battle, j, a)) dispelled++;
  battle.trace.push({ t: "PASSIVE_PROC", actor: j.id, skill: ZEN, target: a.id, beads: beadsOf(j), effect: dispelled ? "驱散" + dispelled + "个" : "未成功驱散：效果抵抗+40%" });
  if (!dispelled) {
    applySelfTimed(battle, j, a, resDef(), JUZU.resTurns, [{ prop: "efr", value: JUZU.res, mode: "FIXED" }]);
    return;
  }
  for (let i = 0; i < dispelled; i++) await battle.heal(j, a, j.maxHp * JUZU.heal, { crit: false });
  if (beadsOf(j) === 0) return;   // only when the passive (bead refill) is suppressed
  setBeads(battle, j, beadsOf(j) - 1, "禅意消耗");
  applySelfTimed(battle, j, a, pullDef(), 1, []);
  refillBead(battle, j);
}

function afterAllyTurn(battle: any, ctx: any): void {
  const a: Entity | undefined = ctx?.actor;
  const st = a?.statuses.find(s => s.def.id === PULL_ID);
  if (!a || !st || !isRealTurn(ctx)) return;
  a.expireStatus(st);
  if (a.alive) shiftBar(battle, a, JUZU.bar, ZEN);
}

// ───────────────────────── casts and AI ─────────────────────────

async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || !isJuzu(self)) return false;
  if (x?.id === "301_01" && target?.alive && target.teamId !== self.teamId) {
    await applyContested(battle, self, target, hitDownDef(), JUZU.hitDownP, bearerTurns(battle, target, JUZU.hitDownTurns),
      [{ prop: "efh", value: -JUZU.hitDown, mode: "FIXED" }], { skill: x.name ?? "降魔杖", ref: "3010_1" });
  }
  if (x?.id === "301_03" && self.alive) {
    applySelfTimed(battle, self, self, zenDef(), JUZU.zenTurns, []);
    refillBead(battle, self);
  }
  return false;
}

/** KB AI: 禅意 while no allied Juzu meditates, 降魔杖 otherwise. */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isJuzu(self)) return null;
  const zen = skillById(self, "301_03"), basic = skillById(self, "301_01");
  const isAnyMeditating = (battle.teams[self.teamId].members as Entity[]).some(m => m.alive && isJuzu(m) && isMeditating(m));
  if (!isAnyMeditating && battle.teams[self.teamId].orbs.canPay(costOf(zen))) return { skill: zen, rule: "数珠: 友方所有的数珠均未打坐 → 禅意 (KB AI)" };
  return basic ? { skill: basic, rule: isAnyMeditating ? "数珠: 友方存在数珠打坐 → 降魔杖 (KB AI)" : "数珠: 鬼火不足以施放禅意 → 降魔杖" } : null;
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isJuzu);
  if (!units.length) return [];
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:301:acted-reset", EV.TURN_START, () => { actedOf(battle).clear(); });
  ensureGlobalHandler(battle, "betting:301:acted", EV.SKILL_END, (ctx: any) => { if (ctx?.actor && isRealTurn(ctx)) actedOf(battle).add(ctx.actor.id); });
  ensureGlobalHandler(battle, "betting:301:pull", EV.TURN_END, (ctx: any) => afterAllyTurn(battle, ctx));
  return units.map(j => {
    registerOwnerHandler(battle, "betting:301:bead:" + j.id, j.id, EV.ACTION_END, (ctx: any) => onEnemyAction(battle, j, ctx), "ALL", { passive: true });
    registerOwnerHandler(battle, "betting:301:zen:" + j.id, j.id, EV.TURN_START, (ctx: any) => beforeAllyTurn(battle, j, ctx), "ALL", { passive: false });
    return { entityId: j.id, mechanic: "降魔 -10% effect hit · 佛珠 +1 per enemy action, 6 => 150% ATK all + 30% chance of -50% bar · 禅意 2 turns: 40% + 10%/bead dispel up to 3 before each ally turn, heal 5% each, +30% bar after the turn, else +40% RES" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "301_01": { note: "降魔 (inert compiled 3010_1) is applied with its -10% effect hit in betting-juzu301.ts", patch: { statusRefConditionOnly: [0] } },
    "301_02": { note: "佛珠 gain, refill and the 6-bead wave run in betting-juzu301.ts (targeting = the wave's: every enemy)", patch: { statusRefConditionOnly: [0, 1], targeting: ["敌方全体"] } },
    "301_03": { note: "禅意: meditation runs in betting-juzu301.ts (compiled immediate dispels, bead statuses and self pull removed)", patch: { statusRefConditionOnly: [0, 1], purge: [], timeline: [], heal: [] } },
  }),
  afterCast,
  ruleSkill,
  install,
};
