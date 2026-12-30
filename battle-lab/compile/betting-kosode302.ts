// compile/betting-kosode302.ts — 小袖之手 (R 302, Global "Kosodenote") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 302_01..302_03 (+ upgrade lines), tips_3 control effects, tips_12 传导伤害; data/kb/ai.json
// row 302; vdlonmyoji hero/302.json (awakened 302_02: the 70% damage conduction, absent from the KB; no extra sub-skills).
// Thread behaviour the skill text leaves out:
//   [A] game.xiaomi.com/viewpoint/1359077112_1639037639257_9 (player guide): the needle is a unit of HER side ("针是己方单位"), 60%
//       is the highest conduction chance, 70% of the damage. kamigame.jp (小袖の手) repeats the same 70% / HP / DEF numbers.
//   [B] a 2019 bilibili guide, read only through a search summary: the needle cannot attack; needs 2 or more enemies.
//   绵里藏针 Needle in Cotton (302_01) · 125% ATK (L5): compiled, kept.
//   丝缕相连 Threads Entwined (302_02, 2 onibi) · a Thread on her side links the target and another random enemy. When one of
//        them receives a control effect (not Frostbite / Banish) or takes damage, 60% (L5) for the other one to receive the same
//        effect / 70% of the damage as conduction damage; neither triggers souls or passives. The Thread has 60% (L2) of the
//        target's HP (at most 300% of her max HP) and 80% (L4) of its DEF.
//   穿针引线 Threading the Needle (302_03, 3 onibi) · 125% ATK (L5) to every enemy, 1 onibi back per linked enemy attacked, then
//        125% ATK to the target; +30% damage to linked enemies (L5).
//   AI · KB row: 302_02 first, 302_03 when 302_02 cannot be used, else the basic (compiled); 302_02 aims at the highest current HP.
// Readings (unverified — listed in the coverage note):
//   · The text gives no duration. User ruling 2026-12-24: the Thread lasts 2 turns; counted here on the target's own turns (it is
//     gone after its second turn end). It ends earlier when destroyed or when a linked enemy is defeated, and outlives her.
//   · It cannot act and is not on the action bar; enemies can attack it.
//   · Her side's summon slot is taken, or fewer than 2 enemies ⇒ 302_02 cannot be used (this is the KB's "2技能不可用时").
//   · One roll per damage instance and per control received. The control copy is contested (effect hit vs effect RES) like every
//     enemy debuff of the simulator, keeps its original source (a taunt points at the same unit) and its remaining duration.
//   · "Equal 70%": attacker bonuses, DEF, endgame multiplier and damage-taken modifiers are not applied a second time; damage
//     absorbed by shields and overkill count. Conducted damage / controls are never conducted back.
//   · The refund counts the all-enemy part only (at most 2 onibi); no final hit when the target fell to the first part.
// Engine note: a conducted control raises no STATUS_ADD event, so immunities that a kit implements as a reaction to that event
//   do not stop it (kernel immunities do).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, TurnType } from "../kernel/types.ts";
import type { ActiveStatus, StatusDef } from "../kernel/status.ts";
import { findImmuneStatus } from "../kernel/status.ts";
import { rollStatusContest } from "../kernel/resist.ts";
import { dealDamage } from "../kernel/damage.ts";
import { envDamageMultiplier } from "../kernel/environment.ts";
import { removeSummon } from "../kernel/summon.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, isControlDef, ensureGlobalHandler, targetableFoes, entityById, noteValue, setNote, gainOrbs, isVictim
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const KOSODE302 = Object.freeze({
  chance: 0.6, conduct: 0.7, threadHp: 0.6, threadHpCap: 3, threadDef: 0.8, ultRatio: 125, linkedBonus: 0.3, refund: 1, threadTurns: 2,
});
export const CONDUCT_TAG = "conduct:302";
const LINK_ID = "302_02", ULT_ID = "302_03", LINK_NAME = "丝缕相连";
const N_OWNER = "kosode302:thread-of=", N_A = "kosode302:link-a=", N_B = "kosode302:link-b=", N_TURNS = "kosode302:turns=";
/** After the other handlers: a control another kit removes at once was never received; turn-end damage is still conducted. */
const LATE_PRIORITY = -10;

export const isKosode = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, LINK_ID) && !!skillById(e, ULT_ID);
export const isThread = (e: Entity): boolean => isSummonUnit(e) && noteValue(e, N_A) !== null;
const isLiveThread = (e: Entity): boolean => e.alive && !e.hpZero && isThread(e);
const isOffField = (e: Entity): boolean => (e.notes ?? []).some(n => n.startsWith("offField:form:"));
export const linkIds = (thread: Entity): number[] => [Number(noteValue(thread, N_A)), Number(noteValue(thread, N_B))];
const ownerOf = (battle: any, thread: Entity): Entity | null => entityById(battle, Number(noteValue(thread, N_OWNER)));

/** Live Threads linked to `v`. */
const threadsOn = (battle: any, v: Entity): Entity[] =>
  battle.teams.flatMap((t: any) => (t.summons ?? []) as Entity[]).filter((s: Entity) => s.teamId !== v.teamId && isLiveThread(s) && linkIds(s).includes(v.id));
/** Enemies linked by the Thread of `k`'s side. */
export const linkedFoes = (battle: any, k: Entity): Set<number> =>
  new Set(((battle.teams[k.teamId].summons ?? []) as Entity[]).filter(isLiveThread).flatMap(linkIds));
const slotFull = (battle: any, k: Entity): boolean => {
  const team = battle.teams[k.teamId];
  return (team.summons ?? []).filter((s: Entity) => s.alive && s.caps.occupiesSummonSlot).length >= (team.summonSlots ?? 1);
};
const highestHp = (units: Entity[]): Entity | null =>
  units.filter(v => v.alive).reduce<Entity | null>((best, v) => (!best || v.hp > best.hp ? v : best), null);

// ───────────────────────── Thread ─────────────────────────

/** Links `a` and `b` with a Thread on `k`'s side. */
export function summonThread(battle: any, k: Entity, a: Entity, b: Entity): Entity | null {
  const hp = Math.min(a.maxHp * KOSODE302.threadHp, k.maxHp * KOSODE302.threadHpCap);
  // addSummon reads the panel of its "owner": a template on her side with the numbers taken from the target.
  const template: any = { id: k.id, teamId: k.teamId, base: { atk: 0, hp, def: a.base.def ?? 0, spd: k.base.spd ?? 100 } };
  const thread: Entity | null = battle.addSummon(template, {
    tipsId: "302_thread", name: "针线", hp: { prop: "hp", ratio: 1 }, inheritInitialStats: false,
    noAction: true, suppressSoul: true, suppressPassive: true, immuneTo: [], inherit: [{ prop: "def", ratio: KOSODE302.threadDef }],
    spdBonus: 0, onDefeatRevive: null, victoryRule: null, oncePerTarget: false, maxEntries: null,
    evidence: "302_02：针线继承目标60%生命（L2，不超过小袖之手生命上限300%）、80%防御（L4）",
  }, { hasSkills: false });
  if (!thread) return null;
  setNote(thread, N_OWNER, k.id);
  setNote(thread, N_A, a.id);
  setNote(thread, N_B, b.id);
  setNote(thread, N_TURNS, KOSODE302.threadTurns + (inOwnTurn(battle, a) ? 1 : 0));
  return thread;
}

/** A linked enemy fell: the Thread has nothing left to connect. */
async function linkedDied(battle: any, dead: Entity | undefined): Promise<void> {
  if (!dead?.dead) return;
  for (const thread of threadsOn(battle, dead)) await removeSummon(battle, thread, "THREAD_LINK_DEAD");
}

/** End of a real turn of the target the Thread was cast on. */
async function tickThreads(battle: any, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.actor;
  if (!v || (ctx.type !== TurnType.NORMAL && ctx.type !== TurnType.NEW_TURN)) return;
  for (const thread of threadsOn(battle, v).filter(t => linkIds(t)[0] === v.id)) {
    const left = Number(noteValue(thread, N_TURNS)) - 1;
    setNote(thread, N_TURNS, left);
    if (left <= 0) await removeSummon(battle, thread, "THREAD_EXPIRED");
  }
}

/** The other end of `thread`, when it can receive something. */
function otherEnd(battle: any, thread: Entity, from: Entity): Entity | null {
  const id = linkIds(thread).find(x => x !== from.id);
  const v = id === undefined ? null : entityById(battle, id);
  return v?.alive && !v.hpZero && !isOffField(v) ? v : null;
}

// ───────────────────────── conduction ─────────────────────────

/** Product of the modifiers dealDamage applies to `src` hitting `dst`; they are already in the damage being conducted. */
function modifierProduct(battle: any, src: Entity, dst: Entity): number {
  const def = Math.max(0, Number(dst.prop("def") ?? 0));
  return (300 / (300 + def)) * (1 + src.prop("dmgDealtB")) * (1 + dst.prop("dmgTakenB")) * (1 + dst.prop("dmgTakenD"))
    * envDamageMultiplier(battle.environment);
}

/** "均不触发被动及御魂": souls and passives of both sides are silent while `v` is hit; its death resolves normally. */
async function withoutReactions(battle: any, v: Entity, fn: () => Promise<unknown>): Promise<void> {
  const bus = battle.bus, prev = bus.suppressProvider;
  bus.suppressProvider = (id: number) =>
    id === 0 || v.hpZero || v.dead ? prev?.(id) ?? { passive: false, soul: false } : { passive: true, soul: true };
  try { await fn(); } finally { bus.suppressProvider = prev; }
}

async function conductDamage(battle: any, ctx: any): Promise<void> {
  const hit: Entity | undefined = ctx?.input?.target;
  const amount = Number(ctx?.result?.final ?? 0) * KOSODE302.conduct;
  if (!hit || !(amount > 0) || ctx.input.skillTag === CONDUCT_TAG) return;
  for (const thread of threadsOn(battle, hit)) {
    const k = ownerOf(battle, thread), v = otherEnd(battle, thread, hit);
    if (!k || !v) continue;
    battle.rng.expect("kosode302:damage");
    if (!battle.rng.testHit(KOSODE302.chance)) continue;
    battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: LINK_NAME, effect: "针线：受到等量70%传导伤害", target: v.id, from: hit.id });
    const product = modifierProduct(battle, k, v);
    await withoutReactions(battle, v, () => dealDamage(battle, {
      source: k, target: v, base: product > 0 ? amount / product : amount, rate: 1, type: DamageType.CONDUCTION, skillTag: CONDUCT_TAG,
    }));
  }
}

/** tips_3 control effects without Frostbite; Banish is not one of them. */
const isConducted = (d: StatusDef): boolean => isControlDef(d) && !d.banish && d.id !== "frost" && !/霜冻|放逐/.test(d.name);

/** Remaining duration on `to` for a status counted on `from`'s turns (the running own turn of a bearer uses one up). */
function copiedDuration(battle: any, st: ActiveStatus, from: Entity, to: Entity): number {
  if (st.def.durationPolicy !== "TARGET_TURN") return st.remaining;
  return Math.max(1, st.remaining - (inOwnTurn(battle, from) ? 1 : 0)) + (inOwnTurn(battle, to) ? 1 : 0);
}

function copyControl(battle: any, k: Entity, st: ActiveStatus, from: Entity, v: Entity): void {
  const def = st.def, row = { src: k.id, dst: v.id, status: def.id, name: def.name, skill: LINK_NAME };
  const contest = rollStatusContest(battle, k, v, def, KOSODE302.chance, "kosode302:control", "kosode302:control-resist");
  if (contest.outcome !== "LAND") {
    battle.trace.push({ t: contest.outcome === "RESIST" ? "STATUS_RESIST" : "STATUS_MISS", ...row, probability: KOSODE302.chance, effective: contest.effective });
    return;
  }
  const imm = findImmuneStatus(v, def, battle.policies?.immune?.debuffCoversControl ?? true);
  if (imm) {
    battle.trace.push({ t: "IMMUNE", ...row, by: imm.def.id, kind: imm.kind, consumed: imm.consumed });
    return;
  }
  const duration = copiedDuration(battle, st, from, v);
  const effects = st.effects.filter(e => e.mode !== "SET").map(e => ({ prop: e.prop, value: e.value, mode: e.mode as "FIXED" | "ADD_RATE" }));
  const known = v.statuses.some(s => s.def.id === def.id && s.sourceId === st.sourceId);
  // No STATUS_ADD event: "不触发其御魂及被动".
  const sink = v.eventSink;
  v.eventSink = undefined;
  try { v.addStatus(def, st.sourceId, 1, duration, known ? [] : effects, st.cap ?? 1); } finally { v.eventSink = sink; }
  battle.trace.push({ t: "STATUS_APPLY", ...row, category: def.category, duration, ref: "CONDUCT:" + def.id, known: true, from: from.id });
}

function conductControl(battle: any, ctx: any): void {
  const from: Entity | undefined = ctx?.entity;
  if (!from?.alive) return;
  const same = from.statuses.filter(s => s.def.id === ctx.status && isConducted(s.def));
  const st = same.filter(s => s.remaining === ctx.remaining).pop() ?? same[same.length - 1];
  if (!st) return;
  for (const thread of threadsOn(battle, from)) {
    const k = ownerOf(battle, thread), v = otherEnd(battle, thread, from);
    if (k && v) copyControl(battle, k, st, from, v);
  }
}

// ───────────────────────── casts ─────────────────────────

function afterCast(battle: any, k: Entity, x: any, target?: Entity): boolean {
  if (!bettingActive() || x?.id !== LINK_ID || !isKosode(k)) return false;
  const foes = targetableFoes(battle, k);
  const a = target?.alive && isVictim(k, target) ? target : highestHp(foes);
  const others = foes.filter(v => v.id !== a?.id);
  if (!a || !others.length) return true;
  battle.rng.expect("kosode302:other-end");
  summonThread(battle, k, a, others.length === 1 ? others[0] : battle.rng.pick(others));
  return true;
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== ULT_ID) return null;
  return {
    kind: "KOSODE302_THREADING",
    run: async (battle, k, hurt, primary) => {
      const foes = targetableFoes(battle, k);
      const chosen = primary?.alive && isVictim(k, primary) ? primary : foes[0];
      if (!chosen) return;
      const victims = [chosen, ...foes.filter(f => f.id !== chosen.id)];
      const ratio = Number(x.damage?.[0]?.ratioMax ?? x.damage?.[0]?.ratio ?? KOSODE302.ultRatio) / 100;
      const strike = (v: Entity, linked: Set<number>): Promise<unknown> => battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL,
        linked.has(v.id) ? 1 + KOSODE302.linkedBonus : 1, x.lifesteal ?? null);
      hurt.push(...victims);
      const linked = linkedFoes(battle, k);
      let refund = 0;
      await battle.withinResolution({ id: "HIT:" + x.name + "#1.1", type: "HIT" }, async () => {
        for (const v of victims) {
          if (!v.alive || !k.alive) continue;
          if (linked.has(v.id)) refund += KOSODE302.refund;
          await strike(v, linked);
        }
      });
      if (refund > 0) gainOrbs(battle, k, k.teamId, refund, x.name);
      if (!chosen.alive || !k.alive) return;
      await battle.withinResolution({ id: "HIT:" + x.name + "#2.1", type: "HIT" }, () => strike(chosen, linkedFoes(battle, k)));
    },
  };
}

function gate(battle: any, k: Entity, sk: any): string | null {
  if (!bettingActive() || (sk?.ir ?? sk)?.id !== LINK_ID || !isKosode(k)) return null;
  if (slotFull(battle, k)) return "小袖之手: 针线在场 / 召唤位已满";
  return targetableFoes(battle, k).length < 2 ? "小袖之手: 敌方不足2个单位" : null;
}

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== LINK_ID || !isKosode(self)) return null;
  const v = highestHp(cands);
  return v ? { target: v, rule: "小袖之手: 优先选择绝对血量更高的单位 (KB)" } : null;
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isKosode);
  if (!units.length) return [];
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:302:damage", EV.AFTER_DAMAGE, ctx => conductDamage(battle, ctx));
  ensureGlobalHandler(battle, "betting:302:link-dead", EV.DEATH, ctx => linkedDied(battle, ctx?.target));
  if (!battle.bus.hasHandler("betting:302:control")) {
    battle.bus.register({ id: "betting:302:control", ownerId: 0, code: EV.STATUS_ADD, range: "ALL", priority: LATE_PRIORITY, passive: false,
      fn: async (ctx: any) => { conductControl(battle, ctx); } });
  }
  if (!battle.bus.hasHandler("betting:302:thread-turns")) {
    battle.bus.register({ id: "betting:302:thread-turns", ownerId: 0, code: EV.TURN_END, range: "ALL", priority: LATE_PRIORITY, passive: false,
      fn: async (ctx: any) => { await tickThreads(battle, ctx); } });
  }
  return units.map(k => ({ entityId: k.id, mechanic: "丝缕相连 (Thread on her side, 2 turns: 60% of the target's max HP, 80% DEF; 60% to conduct 70% of damage and controls between 2 enemies) · 穿针引线 (125% to all + 125% on the target, +30% and 1 onibi back per linked enemy)" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "302_03": { note: "穿针引线: the onibi refund is 1 per linked enemy, not a flat 1; both damage parts, the +30% and the refund run in betting-kosode302.ts", patch: { orb: { gain: 0, cost: 3 } } },
  }),
  damageHook,
  afterCast,
  gate,
  target,
  install,
};
