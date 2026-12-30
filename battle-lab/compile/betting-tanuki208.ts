// compile/betting-tanuki208.ts — 狸猫 (R 208, Global "Tanuki") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.json 208_01..208_03 (+ upgrade lines), buff 2081_1 酒气, tips_5 间接伤害 / 20 恢复 / 111 挑衅;
// data/kb/ai.json row 208; 式神AI释放逻辑_资料汇总.md l.147 (chance of 208_03 = 12.5% + 25% per 酒气); vdlonmyoji hero/208.json
// (awakened 208_03: 酒气 turns into 酒火, absent from the KB; no sub-skills). Duel notes: no AI entry.
//   妖酒壶 Demon Sake Gourd (208_01) · 120% ATK (L5, compiled, kept), 1 酒气 (max 5, until the end of the battle), then 50%
//        base chance to provoke for 1 turn: a unit he provoked hits him with its forced basic attack.
//   醉倒 Drunken Stupor (208_02, passive, sealed by passive suppression) · end of his turn: 40% (L4) to pass out until his next
//        turn, when he wakes and recovers 8% (L2) of his max HP. Attacked while passed out: 50% to be woken: +30% action bar
//        (L3) and 1 酒气 on every enemy (L5).
//   烈焰之酒 Blazing Sake (208_03, 3 onibi) · heals himself for 18% of his max HP, then 20% (L5) of his current HP as damage to
//        every enemy; each 酒气 on an enemy turns into 1 酒火: 5% of his max HP as indirect damage, 1 turn (awakened).
//   AI · weight of 208_01 drawn in [0.8, 1.2], weight of 208_03 = 0.85 + 0.1 per 酒气 on the enemies; the higher one is cast.
//        KB target rule of 208_01 (an enemy below 20% HP first): compiled, kept.
// Readings (unverified — listed in the coverage note):
//   · Woken by an attack he does not recover HP: the 8% belongs to waking up on his next turn.
//   · The wake-up is rolled once per enemy attack (one skill cast), not per hit; conduction, indirect, soul, reflected and
//     damage-over-time damage is no attack.
//   · Being passed out does not restrict him otherwise (no text): he still counterattacks / assists.
//   · 酒气 is a common mark: no resist roll, not dispellable. 酒火 has no KB entry: handled like every other burn (dispellable
//     debuff, contested by effect RES, damage at the end of the bearer's turn). A resisted conversion keeps the 酒气.
//   · 自身生命上限 = HIS max HP (自身 is him in the whole sentence). All 酒火 of one enemy tick as one damage.
//   · The current HP of 烈焰之酒 is read once, after the heal. The heal cannot crit (compiled rule, kept).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, applyContested, setStackedStatus,
  shiftBar, entityById, targetableFoes, foeUnits, untargetableInBetting, passiveSuppressed, PERSIST, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";

export const TANUKI = Object.freeze({
  fumeCap: 5, provokeChance: 0.5, provokeTurns: 1,
  drunkChance: 0.4, wakeChance: 0.5, wakeRecover: 0.08, wakeBar: 0.3,
  ultHeal: 0.18, ultRatio: 20, fireRatio: 0.05, fireTurns: 1,
  aiBasicMin: 0.8, aiBasicMax: 1.2, aiUlt: 0.85, aiPerFume: 0.1,
});
export const FUME_ID = "bet:2081_1", FIRE_ID = "bet:208_fire", DRUNK_ID = "bet:208_drunk";
const GOURD = "208_01", STUPOR = "208_02", BLAZE = "208_03";
const STUPOR_NAME = "醉倒", PROVOKE = "provoke";

const fumeDef = (): StatusDef => markDef({ id: FUME_ID, name: "酒气", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】醉人的妖酒气息，可以被『烈焰之酒』技能点燃。上限5层。" }, StatusBook);
const fireDef = (): StatusDef => markDef({ id: FIRE_ID, name: "酒火", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】回合后每层造成狸猫生命上限5%的间接伤害。" }, StatusBook);
const drunkDef = (): StatusDef => markDef({ id: DRUNK_ID, name: STUPOR_NAME, category: StatusCategory.COMMON_MARK,
  desc: "下回合醒来并恢复生命上限8%的生命；被攻击时有50%概率被吵醒。" }, StatusBook);

export const isTanuki = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, STUPOR) && !!skillById(e, BLAZE);
const isRealTurn = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";
const bearerTurns = (battle: any, v: Entity, n: number): number => n + (inOwnTurn(battle, v) ? 1 : 0);
export const isDrunk = (k: Entity): boolean => k.statuses.some(s => s.def.id === DRUNK_ID);

// ───────────────────────── 酒气 / 酒火 ─────────────────────────

/** 酒气 layers on `e` (every source). */
export const fumesOn = (e: Entity): number => e.statuses.filter(s => s.def.id === FUME_ID).reduce((n, s) => n + s.stacks, 0);

function addFume(battle: any, k: Entity, v: Entity, skill: string): void {
  if (!v.alive || v.teamId === k.teamId) return;
  const own = v.statuses.find(s => s.def.id === FUME_ID && s.sourceId === k.id)?.stacks ?? 0;
  const stacks = setStackedStatus(v, fumeDef(), own + 1, TANUKI.fumeCap, k.id, []);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: v.id, status: FUME_ID, name: "酒气", category: StatusCategory.COMMON_MARK, stacks, duration: PERSIST, ref: "2081_1", known: true, skill });
}

/** Every 酒气 on `v` turns into 1 酒火. */
async function ignite(battle: any, k: Entity, v: Entity, skill: string): Promise<void> {
  const layers = v.alive ? fumesOn(v) : 0;
  if (!layers) return;
  const landed = await applyContested(battle, k, v, fireDef(), null, bearerTurns(battle, v, TANUKI.fireTurns), [],
    { skill, ref: "208_03", stacks: layers, cap: PERSIST });
  if (!landed) return;
  for (const st of v.statuses.filter(s => s.def.id === FUME_ID)) {
    v.expireStatus(st);
    battle.trace.push({ t: "STATUS_EXPIRE", id: v.id, status: FUME_ID, name: "酒气", stacks: st.stacks, reason: "IGNITED" });
  }
}

/** End of the bearer's own turn (outlives him: the status keeps its source). */
async function fireTick(battle: any, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.actor;
  if (!v?.alive || !isRealTurn(ctx)) return;
  for (const st of v.statuses.filter(s => s.def.id === FIRE_ID)) {
    const src = entityById(battle, st.sourceId);
    if (!src || !v.alive) continue;
    await dealDamage(battle, { source: src, target: v, base: src.maxHp * TANUKI.fireRatio * st.stacks, rate: 1, type: DamageType.INDIRECT, skillTag: STATUS_TICK_TAG + "208" });
  }
}

// ───────────────────────── 妖酒壶 / 烈焰之酒 ─────────────────────────

const afterCast: BettingKit["afterCast"] = async (battle, k, x, target) => {
  if (!bettingActive() || x?.id !== GOURD || !isTanuki(k)) return false;
  if (!target?.alive || target.teamId === k.teamId) return true;
  addFume(battle, k, target, x.name);
  await applyContested(battle, k, target, bearerTurnControl(PROVOKE), TANUKI.provokeChance, bearerTurns(battle, target, TANUKI.provokeTurns), [],
    { skill: x.name, ref: "CONTROL:" + PROVOKE });
  return true;
};

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== BLAZE) return null;
  return {
    kind: "TANUKI208_BLAZE",
    run: async (battle, k, hurt) => {
      await battle.heal(k, k, k.maxHp * TANUKI.ultHeal, { crit: false });
      const base = k.hp * Number(x.damage?.[0]?.ratioMax ?? TANUKI.ultRatio) / 100;
      const victims = targetableFoes(battle, k);
      hurt.push(...victims);
      await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, async () => {
        for (const v of victims) if (v.alive) await battle.damage(k, v, base, DamageType.NORMAL, 1, null);
      });
      for (const v of victims) await ignite(battle, k, v, x.name);
    },
  };
}

/** tips_111: the forced basic attack of a unit he provoked goes to him. */
function forceTarget(battle: any, ctx: any): void {
  const actor: Entity | undefined = ctx?.actor;
  if (!actor || ctx.skill || ctx.target || !inOwnTurn(battle, actor)) return;
  const forced = actor.statuses.find(s => s.def.forcesBasicAttack);   // the one the engine obeys
  if (forced?.def.id !== PROVOKE) return;
  const src = entityById(battle, forced.sourceId);
  if (!src?.alive || src.teamId === actor.teamId || !isTanuki(src) || untargetableInBetting(src)) return;
  ctx.target = src;
}

// ───────────────────────── 醉倒 (passive) ─────────────────────────

function passOut(battle: any, k: Entity, ctx: any): void {
  if (ctx?.actor?.id !== k.id || !isRealTurn(ctx) || !k.alive || isDrunk(k)) return;
  battle.rng.expect("tanuki208_drunk");
  if (!battle.rng.testHit(TANUKI.drunkChance)) return;
  k.addStatus(drunkDef(), k.id, 1, PERSIST, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: k.id, status: DRUNK_ID, name: STUPOR_NAME, category: StatusCategory.COMMON_MARK, duration: PERSIST, ref: STUPOR, known: true, skill: STUPOR_NAME });
}

function wake(battle: any, k: Entity, reason: string): void {
  const st = k.statuses.find(s => s.def.id === DRUNK_ID);
  if (!st) return;
  k.expireStatus(st);
  battle.trace.push({ t: "STATUS_EXPIRE", id: k.id, status: DRUNK_ID, name: STUPOR_NAME, reason });
}

/** He always wakes up on his turn; the recovery is part of the (sealable) passive. */
async function wakeOnTurn(battle: any, k: Entity, ctx: any): Promise<void> {
  if (ctx?.actor?.id !== k.id || !k.alive || !isDrunk(k)) return;
  wake(battle, k, "WOKE_ON_TURN");
  if (!passiveSuppressed(k)) await battle.heal(k, k, k.maxHp * TANUKI.wakeRecover, { recover: true });
}

/** Skill casts that already rolled the wake-up (key = the cast's own resolution scope object). */
const ROLLED = new WeakMap<Entity, WeakSet<object>>();
const NOT_AN_ATTACK = ["soul:", "reflect:", STATUS_TICK_TAG];

function onAttacked(battle: any, k: Entity, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source;
  if (ctx?.input?.target?.id !== k.id || !src || src.teamId === k.teamId || !k.alive || k.hpZero || !isDrunk(k)) return;
  const type = ctx.result?.type ?? ctx.input.type, tag = String(ctx.input.skillTag ?? "");
  if (type === DamageType.CONDUCTION || type === DamageType.INDIRECT || NOT_AN_ATTACK.some(p => tag.startsWith(p))) return;
  const attack: object | undefined = [...(battle.resolutionStack ?? [])].reverse().find((s: any) => s?.type === "SKILL");
  if (!attack) return;
  const rolled = ROLLED.get(k) ?? new WeakSet<object>();
  ROLLED.set(k, rolled);
  if (rolled.has(attack)) return;
  rolled.add(attack);
  battle.rng.expect("tanuki208_wake");
  if (!battle.rng.testHit(TANUKI.wakeChance)) return;
  wake(battle, k, "WOKEN_BY_ATTACK");
  shiftBar(battle, k, TANUKI.wakeBar, STUPOR_NAME);
  for (const v of targetableFoes(battle, k)) addFume(battle, k, v, STUPOR_NAME);
}

// ───────────────────────── AI ─────────────────────────

const ruleSkill: BettingKit["ruleSkill"] = (battle, k, costOf) => {
  if (!bettingActive() || !isTanuki(k)) return null;
  const gourd = skillById(k, GOURD), blaze = skillById(k, BLAZE), cost = costOf(blaze);
  if (cost > 0 && !battle.teams[k.teamId].orbs.canPay(cost)) return { skill: gourd, rule: "狸猫: 鬼火不足 → 妖酒壶 (KB AI)" };
  const fumes = foeUnits(battle, k).reduce((n, v) => n + fumesOn(v), 0);
  battle.rng.expect("tanuki208_ai_weight");
  const isBlaze = TANUKI.aiUlt + TANUKI.aiPerFume * fumes > battle.rng.real(TANUKI.aiBasicMin, TANUKI.aiBasicMax);
  return isBlaze
    ? { skill: blaze, rule: "狸猫: 敌方酒气 " + fumes + "，3技能权重较高 → 烈焰之酒 (KB AI)" }
    : { skill: gourd, rule: "狸猫: 敌方酒气 " + fumes + "，1技能权重较高 → 妖酒壶 (KB AI)" };
};

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isTanuki);
  if (!units.length) return [];
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:208:fire", EV.TURN_END, ctx => fireTick(battle, ctx));
  ensureGlobalHandler(battle, "betting:208:forced", EV.SKILL_SELECT, ctx => forceTarget(battle, ctx));
  return units.map(k => {
    registerOwnerHandler(battle, "betting:208:drunk:" + k.id, k.id, EV.TURN_END, ctx => passOut(battle, k, ctx));
    registerOwnerHandler(battle, "betting:208:wake:" + k.id, k.id, EV.TURN_START, ctx => wakeOnTurn(battle, k, ctx), "SELF", { passive: false });
    registerOwnerHandler(battle, "betting:208:attacked:" + k.id, k.id, EV.AFTER_DAMAGE, ctx => onAttacked(battle, k, ctx), "ALL");
    return { entityId: k.id, mechanic: "妖酒壶 +1 酒气, 50% provoke · 醉倒 40% at turn end: recover 8% max HP next turn; attacked: 50% woken, +30% bar, 1 酒气 on all enemies · 烈焰之酒 heal 18%, 20% current HP on all, 酒气 → 酒火 (5% max HP indirect each)" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [GOURD]: { note: "妖酒壶: 酒气 and the provoke (bearer's turn) run in betting-tanuki208.ts", patch: { statusRefConditionOnly: [0], controlRefs: [] } },
    [STUPOR]: { note: "醉倒: runs in betting-tanuki208.ts (compiled: 酒气 on himself, level-1 numbers, rolled on every unit's turn)", patch: { drunk: null, statusRefConditionOnly: [0], sourceBearerRefs: [] } },
    [BLAZE]: { note: "烈焰之酒: the heal comes first and the damage is a share of his current HP (compiled: of his ATK); 酒火 added (betting-tanuki208.ts)", patch: { heal: [] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  install,
};
