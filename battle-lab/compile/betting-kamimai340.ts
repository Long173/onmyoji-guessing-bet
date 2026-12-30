// compile/betting-kamimai340.ts — 纸舞 (SR 340, Global "Kamimai") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 340_01..340_03 (+ upgrade lines), buffs 3402_1 落纸 (Fallen Paper: "无视30点防御") /
// 3403_1 纸刃 (Paper Blade: "回合后造成间接伤害。带有纸刃的目标施放技能时将引爆纸刃，消耗此状态并造成攻击108%间接伤害"), tips 2 / 3 / 5 /
// 104; data/kb/en-text.json (same meaning); KB AI row 340; vdlonmyoji hero 340 (awakened line: a detonated blade has a
// 100% base chance to silence for 1 turn; the KB text of 340_03 already has it). duiyi.json has no AI note ("——").
// Before this module: the Paper Blade was an inert status, Dance of Paper Blades dealt its damage at once and silenced
// everybody on cast, the passive's upgrades and the detonation by the basic attack were missing.
//   纸燕 Paper Swallow (340_01) · 100% ATK (L4, compiled, kept), then detonates the Paper Blade of the target (L5).
//   落纸 Falling Paper (340_02, passive, sealed by passive suppression) · an enemy casts a skill => +1 Fallen Paper for 1
//        turn, max 3 (L4); each: her damage ignores 30 DEF, +10% DEF (L3), Dance of Paper Blades costs 1 onibi less (L5).
//        Start of her turn: each stack is spent to dispel one debuff / control effect on herself.
//   纸刃翩跹 Dance of Paper Blades (340_03, 3 onibi) · enemies that already have a Paper Blade take 154% ATK indirect damage
//        and its duration is reset (L5); the others get one for 2 bearer turns.
//   纸刃 Paper Blade · 114% ATK (L4) indirect damage at the end of each of the bearer's turns. The bearer casts a skill =>
//        detonation: the blade is consumed, 114% ATK indirect damage ignoring 200 DEF (L4), 100% base chance of Silence for
//        1 bearer turn.
//   AI (KB, compiled, kept) · Dance of Paper Blades whenever affordable, else Paper Swallow.
// Readings (unverified — listed in the coverage note):
//   · "施放技能" = an active skill other than the normal attack (a silenced unit, "无法施放技能", still uses its basic); a cast
//     that fell back to the basic attack does not count, free / assist casts and summons' skills do.
//   · Both reactions come right after the cast, the detonation first. A blade the cast itself removed does not detonate.
//   · "消耗等量层数": one stack per dispelled effect, so at most as many effects as stacks; controls first.
//   · The upgrades of "间接伤害" (114%) cover the end-of-turn damage and the detonation, not the 154%.
//   · The blade has no written chance: contested by effect RES like every enemy debuff; a reset is not contested.
//   · Fallen Paper's DEF ignore covers all her normal and indirect damage and adds up with the 200 of the detonation. It is
//     read when the damage lands. Indirect damage always crits when the DEF left after ignoring is 0 (betting-pierce.ts, user ruling).
//   · The onibi discount belongs to the passive (off while sealed) and does not spend the stacks.
//   · Blades outlive her.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, ensureGlobalHandler, registerOwnerHandler, applyContested, setStackedStatus,
  stacksOn, targetableFoes, entityById, passiveSuppressed, isControlDef, isDebuffOrControl, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { countedDef, registerPierce, setCountedDef } from "./betting-pierce.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { castRecordOf } from "./cast-record.ts";

export const KAMIMAI = Object.freeze({
  basicRatio: 100, bladeRatio: 1.14, bladeTurns: 2, danceRatio: 1.54,
  detonateIgnore: 200, silenceChance: 1, silenceTurns: 1,
  paperCap: 3, paperTurns: 1, paperIgnore: 30, paperDef: 0.1, paperDiscount: 1,
});
export const PAPER_ID = "bet:3402_1", BLADE_ID = "bet:3403_1";
const TICK_TAG = STATUS_TICK_TAG + "340", DETONATE_TAG = TICK_TAG + ":detonate";

const paperDef = () => markDef({ id: PAPER_ID, name: "落纸", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】无视30点防御，提升10%防御，施放『纸刃翩跹』鬼火消耗减少1点。" }, StatusBook);
const bladeDef = () => markDef({ id: BLADE_ID, name: "纸刃", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】回合后造成攻击114%间接伤害。施放技能时引爆，消耗此状态并造成攻击114%间接伤害。" }, StatusBook);

export const isKamimai = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "340_02") && !!skillById(e, "340_03");
export const papersOf = (k: Entity): number => stacksOn(k, PAPER_ID, k.id);
export const bladesOn = (v: Entity) => v.statuses.filter(s => s.def.id === BLADE_ID);
const realTurn = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";
const turnsFor = (battle: any, v: Entity, n: number): number => (inOwnTurn(battle, v) ? n + 1 : n);

/** "施放技能": an active KB skill other than the normal attack that did not fall back to it. */
function isSkillCast(actor: Entity, sk: any): boolean {
  const id = String(sk?.ir?.id ?? "");
  return !!id && !id.endsWith("_01") && Number(sk.cost) >= 0 && !castRecordOf(actor, sk.name)?.fellBack;
}

// ───────────────────────── Paper Blade ─────────────────────────

const bladeDamage = (battle: any, src: Entity, v: Entity, skillTag: string) =>
  dealDamage(battle, { source: src, target: v, base: src.prop("atk") * KAMIMAI.bladeRatio, rate: 1, type: DamageType.INDIRECT, skillTag });

/** Consumes every Paper Blade on `v`: indirect damage, then Silence. */
export async function detonate(battle: any, v: Entity, skill: string): Promise<void> {
  for (const st of bladesOn(v)) {
    const src = entityById(battle, st.sourceId);
    if (!v.alive || !src || !v.expireStatus(st)) continue;
    const row = { status: BLADE_ID, name: st.def.name, by: "CONSUMED", src: src.id, skill };
    battle.trace.push({ t: "STATUS_REMOVE", id: v.id, ...row });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: v, ...row }, v.id, v.teamId);
    battle.trace.push({ t: "PASSIVE_PROC", actor: src.id, skill: "纸刃翩跹", target: v.id, effect: "引爆纸刃" });
    await bladeDamage(battle, src, v, DETONATE_TAG);
    await applyContested(battle, src, v, bearerTurnControl("silence"), KAMIMAI.silenceChance, turnsFor(battle, v, KAMIMAI.silenceTurns), [],
      { skill: "纸刃翩跹", ref: "tips_104" });
  }
}

async function tickBlades(battle: any, v: Entity): Promise<void> {
  for (const st of bladesOn(v)) {
    const src = entityById(battle, st.sourceId);
    if (src && v.alive) await bladeDamage(battle, src, v, TICK_TAG);
  }
}

/** Dance of Paper Blades on one enemy: 154% and a reset when it has a blade, a new blade otherwise. */
async function dance(battle: any, k: Entity, v: Entity, skill: string, hurt: Entity[]): Promise<void> {
  if (!bladesOn(v).length) {
    await applyContested(battle, k, v, bladeDef(), null, KAMIMAI.bladeTurns, [], { skill, ref: BLADE_ID });
    return;
  }
  if (!hurt.includes(v)) hurt.push(v);
  for (const st of bladesOn(v)) st.remaining = KAMIMAI.bladeTurns;
  await battle.damage(k, v, k.prop("atk") * KAMIMAI.danceRatio, DamageType.INDIRECT, 1, null);
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "340_03") return null;
  return {
    kind: "KAMIMAI340_DANCE",
    run: (battle, k, hurt) => battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, async () => {
      for (const v of targetableFoes(battle, k)) if (v.alive && k.alive) await dance(battle, k, v, x.name, hurt);
    }),
  };
}

/** L5 of the basic attack: detonates the target's blade. */
async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || x?.id !== "340_01" || !isKamimai(self)) return false;
  if (target?.alive && target.teamId !== self.teamId) await detonate(battle, target, x.name);
  return true;
}

// ───────────────────────── Falling Paper (passive) ─────────────────────────

/** Fallen Paper to `n` stacks; `turns` 0 = the running duration is kept (spent stacks). */
export function setPapers(battle: any, k: Entity, n: number, why: string, turns = turnsFor(battle, k, KAMIMAI.paperTurns)): void {
  const before = papersOf(k);
  const after = setStackedStatus(k, paperDef(), n, KAMIMAI.paperCap, k.id, [{ prop: "def", value: KAMIMAI.paperDef, mode: "ADD_RATE" }], turns);
  battle.trace.push({ t: "STACKS", id: k.id, status: PAPER_ID, name: "落纸", before, stacks: after, skill: "落纸", reason: why });
}

function onEnemyCast(battle: any, k: Entity, ctx: any): void {
  const a: Entity | undefined = ctx?.actor;
  if (!bettingActive() || !a || a.teamId === k.teamId || !isSkillCast(a, ctx.skill)) return;
  setPapers(battle, k, papersOf(k) + 1, "敌方施放技能");
}

/** Dispels one debuff / control effect of hers (controls first); false = nothing dispellable left. */
function dispelOne(battle: any, k: Entity): boolean {
  const pool = k.statuses.filter(s => s.def.dispellable && isDebuffOrControl(s.def));
  const st = pool.find(s => isControlDef(s.def)) ?? pool[0];
  if (!st || !k.dispel(st.def.id)) return false;
  const row = { status: st.def.id, name: st.def.name, by: "DISPEL", side: "ALLY", what: isControlDef(st.def) ? "CONTROL" : "DEBUFF", src: k.id, skill: "落纸" };
  battle.trace.push({ t: "STATUS_REMOVE", id: k.id, ...row });
  battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: k, ...row }, k.id, k.teamId);
  return true;
}

function onOwnTurnStart(battle: any, k: Entity, ctx: any): void {
  if (!bettingActive() || !realTurn(ctx)) return;
  const stacks = papersOf(k);
  let spent = 0;
  while (spent < stacks && dispelOne(battle, k)) spent++;
  if (spent > 0) setPapers(battle, k, stacks - spent, "驱散" + spent + "个", 0);
}

function cost(_battle: any, self: Entity, sk: any, base: number): number {
  if (!bettingActive() || !(base > 0) || (sk?.ir ?? sk)?.id !== "340_03" || !isKamimai(self) || passiveSuppressed(self)) return base;
  return Math.max(0, base - KAMIMAI.paperDiscount * papersOf(self));
}

/** DEF ignored by her damage: 30 per Fallen Paper, +200 for a detonation. */
function onBeforeDamage(ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!bettingActive() || !src || !dst || !res || src.teamId === dst.teamId || !isKamimai(src)) return;
  if (res.type !== DamageType.NORMAL && res.type !== DamageType.INDIRECT) return;
  const ignore = KAMIMAI.paperIgnore * papersOf(src) + (ctx.input.skillTag === DETONATE_TAG ? KAMIMAI.detonateIgnore : 0);
  const old = Number(res.defenseMultiplier);
  if (!(ignore > 0) || !(old > 0) || !(old < 1)) return;
  // Start from the DEF still counted, so that it adds up with another "ignores DEF" effect.
  setCountedDef(ctx, countedDef(res) - ignore);
}

// ───────────────────────── install ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isKamimai);
  if (!units.length) return [];
  paperDef(); bladeDef();
  installTurnTracker(battle);
  // Global handlers: the blades keep working after her death and while her passive is sealed.
  ensureGlobalHandler(battle, "betting:340:detonate", EV.SKILL_END, async (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (a?.alive && isSkillCast(a, ctx.skill)) await detonate(battle, a, ctx.skill.name);
  });
  ensureGlobalHandler(battle, "betting:340:tick", EV.TURN_END, async (ctx: any) => {
    if (ctx?.actor?.alive && realTurn(ctx)) await tickBlades(battle, ctx.actor);
  });
  registerPierce(battle, "betting:340:pierce", onBeforeDamage);
  return units.map(k => {
    registerOwnerHandler(battle, "betting:340:paper:" + k.id, k.id, EV.SKILL_END, ctx => onEnemyCast(battle, k, ctx), "ALL");
    registerOwnerHandler(battle, "betting:340:cleanse:" + k.id, k.id, EV.TURN_START, ctx => onOwnTurnStart(battle, k, ctx));
    return { entityId: k.id, mechanic: "纸燕 100% + detonates the target's Paper Blade · 落纸 passive: +1 stack per enemy skill cast (max 3, 1 turn: ignore 30 DEF, +10% DEF, −1 onibi each), spent at her turn start to dispel herself · 纸刃翩跹 Paper Blade on all (114% indirect per bearer turn end, 2 turns; bearer casts a skill ⇒ detonation 114% ignoring 200 DEF + Silence 1 turn), 154% on those that have one · KB AI" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "340_02": { note: "落纸: stacks, the turn-start dispel and the onibi discount run in betting-kamimai340.ts (compiled slots and dispel removed)", patch: { statusRefConditionOnly: [0, 1], purge: [] } },
    "340_03": { note: "纸刃翩跹: Paper Blades, their damage and the Silence of a detonation run in betting-kamimai340.ts (compiled immediate 114% hit replaced by the damage hook, Silence on cast removed)", patch: { statusRefConditionOnly: [0], controlRefs: [] } },
  }),
  cost,
  damageHook,
  afterCast,
  install,
};
