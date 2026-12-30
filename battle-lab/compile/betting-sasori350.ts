// compile/betting-sasori350.ts — 蝎女 (SR 350, Global "Sasori") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 350_01..350_03 (+ upgrade lines), buff 3503_1 蝎毒 Scorpion Venom, tips_5 间接伤害 /
// tips_20 恢复; data/kb/en-text.json (3503_1 only); data/kb/ai.json row 350; duiyi.json ("skill 3 takes the highest-HP enemy;
// cast again it takes the same target"); vdlonmyoji hero/350.json (same text as the KB, awakened line included, no sub skill).
// Before this module: every cast of 百蝎之毒 detonated at once (90% indirect without any Venom before it), the Venom was an
// inert mark gone at the end of her own turn (no DEF cut, no healing cut, no stacks), and the turn-end detonation, the
// recovery, the ATK bonus and the splash did not exist.
//   蝎刺 (350_01) · 2 hits of 60% ATK (L5). KB target rule (an enemy below 20% HP first). Compiled, kept.
//   百蝎之毒 (350_03, 2 onibi) · 50% ATK, then 1 蝎毒; on a target that already has it: detonation instead, 90% ATK
//        indirect (L4). At most one enemy carries it: a new bearer frees the old one. L5: the bearer's own turn end
//        detonates it too (90% ATK indirect).
//   蝎毒 (3503_1, debuff mark, max 5) · -80 DEF per stack; each detonation deepens it by 1; one heal of at least 100% of
//        her ATK on the bearer takes 1 stack off. L2 / L4 of 350_02: healing received -40%, -10% more per stack above 1.
//   以毒攻毒 (350_02, passive, sealed by passive suppression) · detonation: she recovers 30% (L3) of the damage; awakened:
//        the overflow is split evenly between the other allies. +20% ATK per 蝎毒 stack on the enemies.
//        L5: indirect damage taken by an enemy at 5 stacks => at the end of that turn 60% of it hits every other enemy as
//        indirect damage (at most 800% of her ATK).
//   AI · KB row (always 百蝎之毒 when affordable): compiled, kept. Target of 百蝎之毒: her current bearer, else the
//        highest-HP enemy (duel notes, hand-written).
// Readings (unverified — listed in the coverage note):
//   · 蝎毒 has no written chance: contested by effect RES when first applied; the deepening is not contested. It has no
//     duration, can be dispelled (no text forbids it) and outlives her (turn-end detonation included); a fallen bearer loses it.
//   · A detonation deals its damage with the stacks present, then deepens.
//   · Recovery = 30% of the HP really removed (engine lifesteal basis: shield-absorbed part and overkill excluded).
//   · Overflow: living allied units, summons included; it is a recovery and is not passed on again.
//   · "单次治疗" compares one heal after healing reduction, overheal included; recoveries are no heals.
//   · Splash: one hit per other enemy with 60% of the turn's sum (damage after all modifiers, any source); it goes through
//     DEF and crit like any indirect damage, still happens when the bearer fell, and needs her alive with her passive.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import type { ActiveStatus, StatusDef } from "../kernel/status.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage, healTarget } from "../kernel/damage.ts";
import { envHealMultiplier } from "../kernel/environment.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, ensureGlobalHandler, applyContested, setStackedStatus, entityById,
  foeUnits, passiveSuppressed, targetableFoes, PERSIST, STATUS_TICK_TAG,
} from "./betting-shared.ts";

export const SASORI = Object.freeze({
  stingRatio: 50, detonate: 0.9, cap: 5, defPerStack: 80, healCut: 0.4, healCutPerStack: 0.1, healBreak: 1,
  recover: 0.3, atkPerStack: 0.2, splash: 0.6, splashCap: 8,
});
export const VENOM_ID = "bet:3503_1";
const PASSIVE = "350_02", VENOM_SKILL = "350_03";
const PASSIVE_NAME = "以毒攻毒", VENOM_NAME = "蝎毒";
const ATK_SOURCE = "betting:350:atk";
const DETONATE_TAG = STATUS_TICK_TAG + "350", SPLASH_TAG = STATUS_TICK_TAG + "350:splash";
const EPS = 1e-6;

const venomDef = (): StatusDef => markDef({
  id: VENOM_ID, name: VENOM_NAME, category: StatusCategory.DEBUFF_MARK, dispellable: true, removable: true,
  desc: "【减益、印记】唯一效果。每层降低80点防御，上限5层；减疗40%，超过1层时每层额外10%。引爆后加深1层。单次受到蝎女攻击100%的治疗效果后减少1层。",
}, StatusBook);

export const isSasori = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE) && !!skillById(e, VENOM_SKILL);
/** The Venom on `v` (唯一效果: at most one, whoever applied it). */
export const venomOn = (v: Entity): ActiveStatus | null => v.statuses.find(s => s.def.id === VENOM_ID) ?? null;
/** Healing reduction of `n` stacks: 40%, +10% per stack above the first. */
export const healCutFor = (n: number): number => (n > 0 ? SASORI.healCut + SASORI.healCutPerStack * (n - 1) : 0);
const passiveOn = (s: Entity): boolean => s.alive && !passiveSuppressed(s);
const realTurn = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";

// ───────────────────────── stacks and the ATK bonus ─────────────────────────

/** Her ATK bonus follows the Venom stacks on the living enemies. */
function syncAtk(battle: any): void {
  for (const s of (battle.allEntities() as Entity[]).filter(isSasori)) {
    s.removeModifiersBySource(ATK_SOURCE);
    const stacks = passiveOn(s) ? foeUnits(battle, s).reduce((n, v) => n + (venomOn(v)?.stacks ?? 0), 0) : 0;
    if (stacks > 0) s.addModifier({ prop: "atk", value: SASORI.atkPerStack * stacks, mode: "ADD_RATE", source: ATK_SOURCE });
  }
}

function setVenom(battle: any, v: Entity, st: ActiveStatus, n: number, reason: string): void {
  const from = st.stacks, next = Math.max(0, Math.min(SASORI.cap, n));
  // setStackedStatus multiplies by the count: the healing cut is not linear, so its per-stack share is passed.
  setStackedStatus(v, st.def, next, SASORI.cap, st.sourceId, next === 0 ? [] : [
    { prop: "def", value: -SASORI.defPerStack, mode: "FIXED" },
    { prop: "healDown", value: healCutFor(next) / next, mode: "FIXED" },
  ]);
  if (next !== from) battle.trace.push({ t: "STACKS_SET", id: v.id, status: VENOM_ID, name: VENOM_NAME, from, to: next, reason, skill: VENOM_NAME });
  syncAtk(battle);
}

async function inflict(battle: any, s: Entity, v: Entity, skill: string): Promise<void> {
  const landed = await applyContested(battle, s, v, venomDef(), null, PERSIST, [
    { prop: "def", value: -SASORI.defPerStack, mode: "FIXED" },
    { prop: "healDown", value: SASORI.healCut, mode: "FIXED" },
  ], { skill, ref: "3503_1", stacks: 1, cap: SASORI.cap });
  if (!landed) return;
  for (const o of battle.allEntities() as Entity[]) {
    const old = o.id === v.id ? null : venomOn(o);
    if (old && old.sourceId === s.id) setVenom(battle, o, old, 0, "NEW_BEARER");
  }
  syncAtk(battle);
}

// ───────────────────────── detonation ─────────────────────────

/** 30% of the damage back to her; what overflows is split between the other allies (awakened). */
async function recoverFrom(battle: any, s: Entity, dealt: number): Promise<void> {
  if (!passiveOn(s) || !(s.hp > 0) || !(dealt > 0)) return;
  let requested = 0;
  const healed = await healTarget(battle, s, s, dealt * SASORI.recover, { recover: true, onRequested: n => { requested = n; } });
  const over = requested - healed;
  const others = ((battle.teams[s.teamId].aliveAll?.() ?? []) as Entity[]).filter(a => a.id !== s.id);
  if (!(over > EPS) || !others.length) return;
  for (const a of others) await healTarget(battle, s, a, over / others.length, { recover: true });
}

/** 90% ATK indirect damage, her recovery, then the Venom deepens by 1. */
async function detonate(battle: any, s: Entity, v: Entity): Promise<void> {
  if (!v.alive || !venomOn(v)) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: s.id, skill: "百蝎之毒", target: v.id, effect: "引爆蝎毒" });
  const res = await dealDamage(battle, { source: s, target: v, base: s.prop("atk") * SASORI.detonate, rate: 1, type: DamageType.INDIRECT, skillTag: DETONATE_TAG });
  await recoverFrom(battle, s, res.applied);
  const st = venomOn(v);
  if (v.alive && st) setVenom(battle, v, st, st.stacks + 1, "DETONATED");
}

async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || !isSasori(self) || x?.id !== VENOM_SKILL) return false;
  if (!target?.alive || target.teamId === self.teamId) return true;
  if (venomOn(target)) await detonate(battle, self, target);
  else await inflict(battle, self, target, x.name);
  return true;
}

async function onBearerTurnEnd(battle: any, v: Entity): Promise<void> {
  const st = v.alive ? venomOn(v) : null;
  const s = st ? entityById(battle, st.sourceId) : null;
  if (s) await detonate(battle, s, v);
}

// ───────────────────────── L5 splash ─────────────────────────

interface Splash { readonly bearerId: number; readonly sourceId: number; readonly damage: number }
/** Indirect damage taken at 5 stacks during the running turn (one entry per bearer). */
const pending = new WeakMap<object, readonly Splash[]>();

function noteIndirect(battle: any, ctx: any): void {
  const v: Entity | undefined = ctx?.input?.target;
  const damage = Number(ctx?.result?.final ?? 0);
  if (!v || ctx.result?.type !== DamageType.INDIRECT || ctx.input.skillTag === SPLASH_TAG || !(damage > 0)) return;
  const st = venomOn(v);
  if (!st || st.stacks < SASORI.cap) return;
  const list = pending.get(battle) ?? [];
  const known = list.find(p => p.bearerId === v.id && p.sourceId === st.sourceId);
  pending.set(battle, [...list.filter(p => p !== known), { bearerId: v.id, sourceId: st.sourceId, damage: damage + (known?.damage ?? 0) }]);
}

async function flushSplash(battle: any): Promise<void> {
  const list = pending.get(battle) ?? [];
  pending.delete(battle);
  for (const p of list) {
    const s = entityById(battle, p.sourceId);
    if (!s || !passiveOn(s)) continue;
    const base = Math.min(p.damage * SASORI.splash, s.prop("atk") * SASORI.splashCap);
    const others = targetableFoes(battle, s).filter(v => v.id !== p.bearerId);
    if (others.length) battle.trace.push({ t: "PASSIVE_PROC", actor: s.id, skill: PASSIVE_NAME, target: p.bearerId, effect: "5层蝎毒：溅射60%间接伤害" });
    for (const v of others) {
      if (v.alive) await dealDamage(battle, { source: s, target: v, base, rate: 1, type: DamageType.INDIRECT, skillTag: SPLASH_TAG });
    }
  }
}

// ───────────────────────── healing takes a stack off ─────────────────────────

function onHeal(battle: any, ctx: any): void {
  const v: Entity | undefined = ctx?.target;
  const st = v?.alive ? venomOn(v) : null;
  const s = st ? entityById(battle, st.sourceId) : null;
  if (!v || !st || !s || ctx.recover) return;
  // The bar was not filled: the applied amount is the whole heal. Otherwise rebuild it with the overheal.
  const isCapped = Number(ctx.hpAfter) >= v.maxHp - EPS;
  const heal = isCapped
    ? Number(ctx.base ?? 0) * Number(ctx.crit ?? 1) * Math.max(0, 1 - v.prop("healDown")) * envHealMultiplier(battle.environment)
    : Number(ctx.amount ?? 0);
  if (heal + EPS >= s.prop("atk") * SASORI.healBreak) setVenom(battle, v, st, st.stacks - 1, "HEALED");
}

// ───────────────────────── AI target, installation ─────────────────────────

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== VENOM_SKILL || !isSasori(self)) return null;
  const foes = cands.filter(v => v.alive && v.teamId !== self.teamId);
  if (!foes.length) return null;
  const bearer = foes.find(v => venomOn(v)?.sourceId === self.id);
  if (bearer) return { target: bearer, rule: "蝎女: 再次施放选择同一目标 (duel notes)" };
  return { target: foes.reduce((a, b) => (b.hp > a.hp ? b : a)), rule: "蝎女: 优先选择生命值最高的敌方 (KB AI)" };
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isSasori);
  if (!units.length) return [];
  venomDef();
  const on = (name: string, code: string, fn: (ctx: any) => Promise<void> | void) => ensureGlobalHandler(battle, "betting:350:" + name, code, fn);
  // Global handlers: the Venom works after her death; each passive part checks her itself (passiveOn).
  on("indirect", EV.AFTER_DAMAGE, ctx => noteIndirect(battle, ctx));
  on("turn-end", EV.TURN_END, async ctx => {
    if (ctx?.actor && realTurn(ctx)) await onBearerTurnEnd(battle, ctx.actor);
    await flushSplash(battle);
    syncAtk(battle);
  });
  on("heal", EV.HEAL, ctx => onHeal(battle, ctx));
  on("death", EV.DEATH, ctx => {
    const v: Entity | undefined = ctx?.target;
    const st = v ? venomOn(v) : null;
    if (v && st) v.expireStatus(st);
    syncAtk(battle);
  });
  // Dispels and passive seals change the bonus without a kit call.
  on("sync-remove", EV.STATUS_REMOVE, () => syncAtk(battle));
  on("sync-start", EV.TURN_START, () => syncAtk(battle));
  on("sync-action", EV.ACTION_END, () => syncAtk(battle));
  return units.map(s => ({ entityId: s.id, mechanic: "百蝎之毒 50% + 蝎毒 (one bearer, max 5: -80 DEF each, healing -40% / -10% more per stack) or detonation 90% indirect (+1 stack), again at the bearer's turn end · 以毒攻毒: 30% recovery (overflow to allies), +20% ATK per stack, 5 stacks => 60% splash of indirect damage" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [PASSIVE]: { note: "以毒攻毒: recovery, ATK bonus, healing cut and splash run in betting-sasori350.ts (compiled: inert references)", patch: { statusRefConditionOnly: [0, 1, 2] } },
    [VENOM_SKILL]: { note: "百蝎之毒: 蝎毒 and its detonation run in betting-sasori350.ts (compiled: detonated on every cast, inert 1-turn mark)", patch: { damage: [{ ratio: SASORI.stingRatio, type: "NORMAL", base: "atk" }], damageSegments: [], statusRefConditionOnly: [0, 1, 2] } },
  }),
  afterCast,
  target,
  install,
};
