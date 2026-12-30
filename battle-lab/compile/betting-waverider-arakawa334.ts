// compile/betting-waverider-arakawa334.ts — 骁浪荒川之主 (SP 334, Global "Waverider Lord Arakawa") at max skill level.
// MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 334_01..334_03 (+ upgrade lines), buffs 3341_1 屹立不倒 (Unyielding) / 3342_1 海怒
// (Sea Wrath), tips_1 解除 / 3 控制效果 / 11 唯一效果 / 15 维持 / 19 孤立; vdlonmyoji hero 334 (same text, no awakened form);
// data/kb/ai.json row 334 + duel note ("Skill 3 only at 3 stacks"); kamigame.jp page of 驍浪荒川の主 (2026-12-24): its
// "strong points" part says the +50% action bar is Arakawa's own.
// Before this module: Breath of the River and the 335% of skill 3 were right. River Wrath pulled the bar on every cast,
// dispelled an ally on every cast and put compiled marks without the scaling DR; no reaction to big hits, no death
// effects, no spirit; skill 3 had no Isolation, no stack loss, no 3-stack state, no DR for the allies.
//   川息 Breath of the River (334_01) · 125% ATK (L5) — compiled, kept; KB target rule kept.
//   川怒 River Wrath (334_02, 0 onibi) ·
//        cast: +1 Sea Wrath (max 3: +20% damage dealt and +30 SPD per stack; undispellable). Every ally gets the
//          damage reduction of Unyielding, sustained 1 turn (tips_15: counted on HIS turns): 10% + 1% per full 300 of
//          his initial ATK (at most +30%).
//        passive (sealed by passive suppression; one per team, tips_11): an ally (himself included) takes one damage of
//          more than 30% of its max HP => he gains 50% action bar and loses 1 control effect. Once per turn.
//        death (not while his passives are sealed): he cannot be revived; every ally is healed for 125% of his ATK (L4);
//          the damage reduction stays on the team until the battle ends; his spirit stays on the action bar with his
//          SPD and his Sea Wrath (L3). Each spirit turn: every enemy takes 22% (L2) of the allied shikigami's total
//          initial ATK, x1.2 per earlier wave (L5, at most 5 times), at most 120% of his own initial ATK; no souls.
//          The spirit cannot be targeted or damaged and does not count for victory.
//   骁浪海作斩 Skill 3 (334_03, 3 onibi) · 335% ATK (L4, compiled), counts as Isolated (L3: cannot be shared / redirected).
//        An enemy defeated by it: -1 Sea Wrath. Then the allies' damage reduction again, sustained 1 turn (L5).
//        L5: while he has 3 Sea Wrath, -20% DEF and +40% damage dealt.
//   AI   · KB row 334, hand-written (the AI compiler cannot resolve "自身海怒buff＜3时 / =3时": he only used his basic):
//        River Wrath below 3 stacks, skill 3 at 3 stacks, basic when its onibi is short. KB target rules compiled, kept.
// Readings (unverified):
//   · "增加50%行动条并驱散或解除1个控制效果" is for himself (kamigame); the threshold is the damaged ally's max HP; the
//     damage number itself is compared (shields / overkill included). Summoned allies do not trigger it.
//   · Wave: "友方式神总初始攻击" = living allied shikigami + himself; the 120% cap applies to the amount after the L5
//     coefficient and before Sea Wrath; the hit can crit with his initial crit stats.
//   · The 3-stack state of skill 3 (L5) is general (all his damage) while he lives, but does not pass to the spirit.
//   · The spirit only makes waves (no skill, no onibi cost); it starts from 0% of the bar, like any unit put on it.
//   · An initial ATK = panel ATK with souls (base.atk).
// Not modelled: "does not trigger effective-exclusive effects" (唯一效果) of other enemy kits is enforced only for
//   another Arakawa; the engine advances the onibi gauge on every bar turn, the spirit's included.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, controlsOn, ensureGlobalHandler, entityById, isSummonUnit, markDef, noteValue, passiveSuppressed,
  registerOwnerHandler, setNote, setStackedStatus, shiftBar, skillById, stacksOn, targetableFoes, withEnemiesSuppressed,
} from "./betting-shared.ts";
import { currentHit, inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { castRecordOf } from "./cast-record.ts";

export const ARAKAWA334 = Object.freeze({
  wrathCap: 3, wrathDmg: 0.2, wrathSpd: 30,
  drBase: 0.1, drPerStep: 0.01, drStep: 300, drExtraCap: 0.3, drTurns: 1,
  bigHit: 0.3, pull: 0.5,
  deathHeal: 1.25, waveRatio: 0.22, waveGrowth: 1.2, waveGrowthCap: 5, waveCap: 1.2,
  fullDef: 0.2, fullDmg: 0.4,
});
export const WRATH_ID = "bet:3342_1", FULL_ID = "bet:334_full", DR_ID = "bet:3341_dr", AURA_ID = "bet:3341_aura", BODY_ID = "bet:3341_1";
export const WAVE_TAG = "betting-334:wave";
const N_SPIRIT = "334:spirit-of=", N_WAVES = "334:waves=", N_TURN = "334:bigHitTurn=";
const RIVER = "川怒", SLASH = "骁浪海作斩";
/** Before the default handlers: the revive block precedes on-death revives, the Isolation precedes damage sharing. */
const FIRST_PRIORITY = 100;

const wrathDef = () => markDef({ id: WRATH_ID, name: "海怒", category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】每层提高20%伤害和30点速度，上限3层。" }, StatusBook);
const fullDef = () => markDef({ id: FULL_ID, name: "海怒·满", category: StatusCategory.COMMON_MARK,
  desc: "拥有3层海怒时，自身降低20%防御，造成伤害提升40%（骁浪海作斩 L5）。" }, StatusBook);
const drDef = () => markDef({ id: DR_ID, name: "屹立不倒·减伤", category: StatusCategory.COMMON_MARK, durationPolicy: "SOURCE_TURN",
  desc: "屹立不倒的减伤效果：减伤10%，来源每300点初始攻击额外1%（至多30%），维持1回合。" }, StatusBook);
const auraDef = () => markDef({ id: AURA_ID, name: "屹立不倒", category: StatusCategory.COMMON_MARK,
  desc: "屹立不倒（来源已阵亡）：减伤10%，来源每300点初始攻击额外1%（至多30%），直到战斗结束。" }, StatusBook);
const bodyDef = () => markDef({ id: BODY_ID, name: "屹立不倒·灵魂姿态", category: StatusCategory.COMMON_MARK, blocksRevive: true,
  desc: "【通用、印记】无法触发复活效果，无法被复活，无法被占位；死亡后以灵魂姿态继续存在。" }, StatusBook);

export const isArakawa334 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "334_02") && !!skillById(e, "334_03");
const realTurn = (ctx: any): boolean => ctx?.type === TurnType.NORMAL || ctx?.type === TurnType.NEW_TURN;
const initialAtk = (e: Entity): number => Number(e.base.atk ?? 0);

/** Arakawa units whose skill 3 defeated an enemy during the running cast. */
const slashKills = new WeakSet<Entity>();

// ───────────────────────── Sea Wrath / Unyielding ─────────────────────────

export const wrathOf = (e: Entity): number => stacksOn(e, WRATH_ID);
const WRATH_EFFECTS = [
  { prop: "dmgDealtB", value: ARAKAWA334.wrathDmg, mode: "FIXED" as const },
  { prop: "spd", value: ARAKAWA334.wrathSpd, mode: "FIXED" as const },
];

export function setWrath(battle: any, a: Entity, n: number, skill: string): void {
  const before = wrathOf(a);
  const now = setStackedStatus(a, wrathDef(), n, ARAKAWA334.wrathCap, a.id, WRATH_EFFECTS);
  setStackedStatus(a, fullDef(), now >= ARAKAWA334.wrathCap ? 1 : 0, 1, a.id, [
    { prop: "def", value: -ARAKAWA334.fullDef, mode: "ADD_RATE" }, { prop: "dmgDealtB", value: ARAKAWA334.fullDmg, mode: "FIXED" },
  ]);
  battle.trace.push({ t: "STACKS", id: a.id, status: WRATH_ID, name: "海怒", stacks: now, before, skill, ref: "buff_3342_1" });
}

/** 10% + 1% per full 300 initial ATK, at most +30%. */
export const damageCut = (atk: number): number =>
  ARAKAWA334.drBase + Math.min(ARAKAWA334.drExtraCap, Math.floor(atk / ARAKAWA334.drStep) * ARAKAWA334.drPerStep);

const cutEffects = (a: Entity) => [{ prop: "dmgTakenD", value: -damageCut(initialAtk(a)), mode: "FIXED" as const }];

/** Every ally: the damage reduction, sustained 1 turn (his turns; +1 for the casting turn). */
export function guardAllies(battle: any, a: Entity, skill: string): void {
  const turns = ARAKAWA334.drTurns + (inOwnTurn(battle, a) ? 1 : 0);
  for (const m of battle.teams[a.teamId].aliveAll() as Entity[]) {
    setStackedStatus(m, drDef(), 1, 1, a.id, cutEffects(a), turns);
    battle.trace.push({ t: "STATUS_APPLY", src: a.id, dst: m.id, status: DR_ID, name: "屹立不倒·减伤", category: StatusCategory.COMMON_MARK, duration: turns, ref: "buff_3341_1", known: true, skill });
  }
}

/** After his death the reduction stays on the whole team (dead members too: they may be revived). */
function raiseAura(battle: any, a: Entity): void {
  const team = battle.teams[a.teamId];
  for (const m of [...team.members, ...team.summons] as Entity[]) {
    for (const st of [...m.statuses]) if (st.def.id === DR_ID && st.sourceId === a.id) m.expireStatus(st);
    if (stacksOn(m, AURA_ID, a.id) === 0) setStackedStatus(m, auraDef(), 1, 1, a.id, cutEffects(a));
  }
}

// ───────────────────────── big hit on an ally ─────────────────────────

function clearOneControl(battle: any, a: Entity): void {
  const st = controlsOn(a).find(s => s.def.dispellable || s.def.removable);
  if (!st || !a.expireStatus(st)) return;
  const row = { status: st.def.id, name: st.def.name, by: st.def.dispellable ? "DISPEL" : "REMOVE", side: "ALLY", what: "CONTROL", src: a.id, skill: RIVER };
  battle.trace.push({ t: "STATUS_REMOVE", id: a.id, ...row });
  battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: a, ...row }, a.id, a.teamId);
}

function onAllyHit(battle: any, a: Entity, ctx: any): void {
  const v: Entity | undefined = ctx?.input?.target;
  if (!v || v.teamId !== a.teamId || isSummonUnit(v) || !a.alive || a.hpZero || ctx.input.skillTag === WAVE_TAG) return;
  if (!(Number(ctx.result?.final ?? 0) > v.maxHp * ARAKAWA334.bigHit)) return;
  if (noteValue(a, N_TURN) === String(battle.turn)) return;
  setNote(a, N_TURN, battle.turn);
  battle.trace.push({ t: "PASSIVE_PROC", actor: a.id, skill: RIVER, target: v.id, effect: "友方单次受到超过30%生命上限的伤害：自身行动条+50%，驱散或解除1个控制效果" });
  shiftBar(battle, a, ARAKAWA334.pull, RIVER);
  clearOneControl(battle, a);
}

// ───────────────────────── death and spirit ─────────────────────────

export const spiritOf = (battle: any, a: Entity): Entity | null =>
  (battle.teams[a.teamId].summons as Entity[]).find(s => s.alive && s.notes.includes(N_SPIRIT + a.id)) ?? null;

export function summonSpirit(battle: any, a: Entity): Entity | null {
  const existing = spiritOf(battle, a);
  if (existing) return existing;
  const team = battle.teams[a.teamId];
  const slots = team.summonSlots;
  team.summonSlots = Number.MAX_SAFE_INTEGER;   // the spirit does not use the field summon slot
  let s: Entity | null = null;
  try {
    s = battle.addSummon(a, {
      tipsId: "334_spirit", name: "骁浪荒川之主·灵魂", hp: { prop: "hp", ratio: 1 }, inheritInitialStats: true, noAction: false,
      suppressSoul: true, suppressPassive: true, immuneTo: ["DAMAGE", "DEBUFF", "CONTROL"], inherit: [], spdBonus: 0,
      onDefeatRevive: null, victoryRule: null, oncePerTarget: false, maxEntries: null,
      evidence: "buff_3341_1：死亡后以灵魂姿态继续存在，行动时海浪振动",
    }, { hasSkills: false });
  } finally {
    team.summonSlots = slots;
  }
  if (!s) return null;
  s.caps.occupiesSummonSlot = false;
  s.caps.receivesHeal = false;
  s.setTargetable(false, "灵魂姿态");
  s.base.cri = Number(a.base.cri ?? 0);
  s.base.crid = Number(a.base.crid ?? 1.5);
  s.notes.push(N_SPIRIT + a.id);
  setStackedStatus(s, wrathDef(), wrathOf(a), ARAKAWA334.wrathCap, s.id, WRATH_EFFECTS);   // L3
  return s;
}

async function onDeath(battle: any, a: Entity): Promise<void> {
  if (passiveSuppressed(a)) {
    battle.trace.push({ t: "PASSIVE_SKIPPED", actor: a.id, skill: RIVER, reason: "PASSIVE_SUPPRESSED" });
    return;
  }
  setStackedStatus(a, bodyDef(), 1, 1, a.id, []);
  battle.trace.push({ t: "PASSIVE_PROC", actor: a.id, skill: RIVER, effect: "阵亡：屹立不倒，直到战斗结束；为友方全体治疗攻击125%的生命值" });
  raiseAura(battle, a);
  const heal = a.prop("atk") * ARAKAWA334.deathHeal;
  for (const m of battle.teams[a.teamId].members as Entity[]) if (m.alive) await battle.heal(a, m, heal, { crit: true });
  summonSpirit(battle, a);
}

/** Damage of the wave number `waves` + 1 before his damage bonus. */
export function waveBase(totalAtk: number, ownAtk: number, waves: number): number {
  const k = ARAKAWA334.waveRatio * Math.pow(ARAKAWA334.waveGrowth, Math.min(waves, ARAKAWA334.waveGrowthCap));
  return Math.min(totalAtk * k, ownAtk * ARAKAWA334.waveCap);
}

export async function wave(battle: any, s: Entity, a: Entity): Promise<void> {
  const waves = Number(noteValue(s, N_WAVES) ?? 0);
  setNote(s, N_WAVES, waves + 1);
  raiseAura(battle, a);   // units that joined since
  const allies = (battle.teams[a.teamId].members as Entity[]).filter(m => m.alive || m.id === a.id);
  const base = waveBase(allies.reduce((t, m) => t + initialAtk(m), 0), initialAtk(a), waves);
  const foes = targetableFoes(battle, s);
  battle.trace.push({ t: "SUBCAST", actor: s.id, ref: "334_02", skill: "海浪振动", target: foes[0]?.id ?? null, clause: "灵魂姿态行动：第" + (waves + 1) + "次海浪振动" });
  await withEnemiesSuppressed(battle, s, { soul: true, passive: false }, () =>
    battle.withinResolution({ id: "SKILL:海浪振动", type: "SKILL" }, () =>
      battle.withinResolution({ id: "HIT:海浪振动#1", type: "HIT" }, async () => {
        for (const v of foes) {
          if (v.alive) await dealDamage(battle, { source: s, target: v, base, rate: 1, type: DamageType.NORMAL, skillTag: WAVE_TAG, noSoul: true });
        }
      })));
}

// ───────────────────────── casts ─────────────────────────

function afterCast(battle: any, a: Entity, x: any): boolean {
  if (!bettingActive() || !isArakawa334(a)) return false;
  if (x?.id === "334_02") {
    setWrath(battle, a, wrathOf(a) + 1, RIVER);
    guardAllies(battle, a, RIVER);
    return true;
  }
  if (x?.id !== "334_03") return false;
  const killed = slashKills.delete(a);
  if (castRecordOf(a, x.name)?.fellBack) return true;
  if (killed && wrathOf(a) > 0) setWrath(battle, a, wrathOf(a) - 1, SLASH);
  guardAllies(battle, a, SLASH);
  return true;
}

const isSlashHit = (battle: any, src: Entity | null | undefined): boolean =>
  !!src && isArakawa334(src) && currentHit(battle).skill === skillById(src, "334_03")?.name;

// ───────────────────────── AI ─────────────────────────

function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isArakawa334(self)) return null;
  const river = skillById(self, "334_02"), slash = skillById(self, "334_03"), basic = skillById(self, "334_01");
  const can = (sk: any): boolean => !(costOf(sk) > 0) || battle.teams[self.teamId].orbs.canPay(costOf(sk));
  if (wrathOf(self) < ARAKAWA334.wrathCap) return { skill: river, rule: "骁浪荒川之主: 自身海怒＜3 → 川怒 (KB AI)" };
  if (can(slash)) return { skill: slash, rule: "骁浪荒川之主: 自身海怒=3 → 骁浪海作斩 (KB AI)" };
  return basic ? { skill: basic, rule: "骁浪荒川之主: 海怒=3，鬼火不足 → 川息" } : null;
}

// ───────────────────────── installation ─────────────────────────

function installShared(battle: any): void {
  installTurnTracker(battle);
  const first = (id: string, code: string, fn: (ctx: any) => Promise<void> | void): void => {
    if (battle.bus.hasHandler(id)) return;
    battle.bus.register({ id, ownerId: 0, code, range: "ALL", priority: FIRST_PRIORITY, passive: false, fn: async (ctx: any) => { await fn(ctx); } });
  };
  first("betting:334:isolated", EV.BEFORE_DAMAGE, ctx => {
    const src: Entity | undefined = ctx?.input?.source;
    if (ctx?.input?.target?.teamId !== src?.teamId && ctx?.result && isSlashHit(battle, src)) ctx.result.canBeShared = false;
  });
  first("betting:334:death", EV.DEATH, async ctx => {
    const v: Entity | undefined = ctx?.target;
    if (!v) return;
    const killer = entityById(battle, ctx.killerId ?? null);
    if (killer && killer.teamId !== v.teamId && isSlashHit(battle, killer)) slashKills.add(killer);
    if (v.dead && isArakawa334(v)) await onDeath(battle, v);
  });
  ensureGlobalHandler(battle, "betting:334:spirit-turn", EV.TURN_START, async (ctx: any) => {
    const s: Entity | undefined = ctx?.actor;
    const owner = s?.alive && realTurn(ctx) ? noteValue(s, N_SPIRIT) : null;
    const a = owner === null ? null : entityById(battle, Number(owner));
    if (s && a) await wave(battle, s, a);
  });
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isArakawa334);
  if (!units.length) return [];
  wrathDef(); fullDef(); drDef(); auraDef(); bodyDef();
  installShared(battle);
  units.forEach((a, i) => {
    if (units.findIndex(u => u.teamId === a.teamId) !== i) return;   // tips_11: one per team
    registerOwnerHandler(battle, "betting:334:big-hit:" + a.id, a.id, EV.AFTER_DAMAGE, (ctx: any) => onAllyHit(battle, a, ctx), "ALL");
  });
  return units.map(a => ({ entityId: a.id, mechanic: "River Wrath: +1 Sea Wrath (max 3: +20% damage, +30 SPD each), allies' DR 10% + 1% per 300 initial ATK; ally hit > 30% max HP => +50% bar, -1 control (once per turn); death => heal 125% ATK, permanent DR, spirit waves 22% of the team's initial ATK (x1.2 up to 5 times) · skill 3: 335% Isolated, kill -1 Sea Wrath" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "334_02": { note: "川怒: the +50% bar and the control removal belong to the passive (big hit on an ally), Sea Wrath and the damage reduction are applied by betting-waverider-arakawa334.ts (compiled pull / dispel / marks on every cast removed)",
      patch: { timeline: [], purge: [], statusRefConditionOnly: [0, 1, 2] } },
  }),
  afterCast,
  ruleSkill,
  install,
};
