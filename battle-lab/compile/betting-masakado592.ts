// compile/betting-masakado592.ts — 平将门 (SSR 592, Global "Taira no Masakado") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 592_01..03 (+ upgrade lines), tips_5921 攻击架势 / 5922 防守架势 / 5923 布都御魂 / 5832 时之隙 / 11 唯一效果 /
// 28 固定伤害, KB AI row 592; vdlonmyoji hero 592 (its awakened line — +50% action bar on 时隙轮转 — is already in the KB) and the
// onmyojicltl page (2025-10-10, says "500% of the INITIAL DEF, at most 70% of the INITIAL ATK, souls included"): same text.
// Before this module 骄阳长明 gave 3 onibi on every cast (they need a kill) and lacked the fixed hit, the L5 stacks and the +5%
// per enhancement; no stance, divine treasure or time rift; the "short and disarmed" AI row could never fire.
//   凌空一击 (592_01) · 125% ATK (L5, compiled ratio), kept.
//   时隙轮转 (592_02, 1 onibi, unique effect: one per side; reactions sealed by passive suppression) · battle start: initial ATK above
//        700% of DEF => attack stance, else defense stance. [Cast] the other stance, +50% action bar.
//        Attack stance: 骄阳长明 cast in the own turn enhances Futsunomitama once; each enhancement +5% on its AoE hits (max +15%).
//        Defense stance: attacked => recovers 500% of the initial DEF (at most 70% of the initial ATK), the other allies 70% of it
//        (not for conducted damage), 1 enhancement (at most 1 per turn of anybody).
//        Every 3 enhancements: a time rift, an out-of-turn action that is not a turn. In a rift 骄阳长明 costs 2 onibi less; after it
//        the debuffs and controls on Masakado lose 1 turn.
//   骄阳长明 (592_03, 3 onibi) · 3 x 80% ATK on every enemy, then on the target fixed damage equal to 18% of the total just dealt,
//        absorbed part included. Each defeat: +3 onibi and 1 enhancement. Each enemy shikigami defeated by anybody: -7% damage
//        taken and +5% on the 18% (max 5).
//   AI (KB rows, hand-written) · onibi-short and disarmed => 时隙轮转; otherwise 骄阳长明, onibi-short => 凌空一击. Target: the highest HP
//        (compiled row), a straw doll first (note 追草人, betting-ushinotoki228.ts).
// Readings (unverified):
//   · One recovery per attack, on its first hit, not one per hit. Attacks = direct or conducted damage from an enemy.
//   · "造成击败时" = per defeated enemy (user ruling 2026-12-31); a defeated summon counts here, but not for the L5 stacks (敌方式神).
//   · The attack-stance enhancement comes before the hits, so that cast already has its +5%. Only enhancements made in attack stance
//     raise the AoE ratio, and only while in it. +5% are points of the ratio (80 => 85), also for the fixed hit (18 => 23).
//   · Total = HP and shield really taken from all enemies, no overkill. The fixed hit is lost when the target fell to the waves.
//   · A rift starts at the end of the action that brought it (the enemy's in defense stance). Controlled: it is lost, but it still
//     shortens the control. Cast in a rift there is no attack-stance enhancement (not a turn); kills in it do enhance.
//   · A rift given by an ally (Himiko 583) has the same discount and shortening.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  PERSIST, STATUS_TICK_TAG, bettingActive, gainOrbs, isDebuffOrControl, isSummonUnit, markDef, noteValue, passiveSuppressed,
  registerOwnerHandler, setNote, setStackedStatus, shiftBar, skillById, stacksOn, targetableFoes,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { DISARM_ID } from "./betting-disarm.ts";

export const MASAKADO = Object.freeze({
  attackAbove: 7, castBar: 0.5, healDef: 5, healCapAtk: 0.7, allyShare: 0.7, perRift: 3, riftDiscount: 2, riftShorten: 1,
  waves: 3, waveRatio: 80, waveStep: 5, waveSteps: 3, fixed: 0.18, fixedStep: 0.05, killOrbs: 3, fallenCut: 0.07, fallenCap: 5,
});
export type Stance = "ATTACK" | "GUARD";
export const ATTACK_ID = "bet:5921", GUARD_ID = "bet:5922", FALLEN_ID = "bet:592_fallen";
const TURNING_ID = "592_02", SUN_ID = "592_03", TURNING = "时隙轮转", SUN = "骄阳长明", TREASURE = "布都御魂";
const N_ALL = "592:enhanced=", N_ATTACK = "592:attackEnhanced=", N_TURN = "592:guardTurn=", N_PENDING = "592:rifts=";
const LAST = -1000;

const attackDef = () => markDef({ id: ATTACK_ID, name: "攻击架势", category: StatusCategory.COMMON_MARK, desc: "自身回合内施放『骄阳长明』时，强化1次布都御魂。" }, StatusBook);
const guardDef = () => markDef({ id: GUARD_ID, name: "防守架势", category: StatusCategory.COMMON_MARK,
  desc: "受到攻击时，恢复初始防御500%的生命（不超过初始攻击的70%）并强化1次布都御魂（每个回合限强化1次）。" }, StatusBook);
const fallenDef = () => markDef({ id: FALLEN_ID, name: "骄阳长明·击败", category: StatusCategory.COMMON_MARK,
  desc: "每有1位敌方式神被击败，受到伤害降低7%，固定伤害系数提升5%（至多5次）。" }, StatusBook);

export const isMasakado = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, TURNING_ID) && !!skillById(e, SUN_ID);
export const stanceOf = (m: Entity): Stance | null => (m.hasStatus(ATTACK_ID) ? "ATTACK" : m.hasStatus(GUARD_ID) ? "GUARD" : null);
export const enhancements = (m: Entity): number => num(m, N_ALL);
export const fallen = (m: Entity): number => stacksOn(m, FALLEN_ID, m.id);
/** 500% of the initial DEF, at most 70% of the initial ATK. */
export const guardHeal = (m: Entity): number => Math.min(MASAKADO.healDef * Number(m.base.def ?? 0), MASAKADO.healCapAtk * Number(m.base.atk ?? 0));
const num = (e: Entity, note: string): number => Number(noteValue(e, note) ?? 0);
const isUp = (e: Entity): boolean => e.alive && e.hp > 0;
/** Unique effect: only the first copy of a side has a working 时隙轮转. */
const isLead = (battle: any, m: Entity): boolean => (battle.teams[m.teamId].members as Entity[]).find(isMasakado)?.id === m.id;
const isWorking = (battle: any, m: Entity): boolean => isLead(battle, m) && !passiveSuppressed(m);

// ───────────────────────── stances, Futsunomitama ─────────────────────────

function setStance(battle: any, m: Entity, next: Stance): void {
  for (const st of m.statuses.filter(s => s.def.id === ATTACK_ID || s.def.id === GUARD_ID)) m.expireStatus(st);
  const def = next === "ATTACK" ? attackDef() : guardDef();
  m.addStatus(def, m.id, 1, PERSIST, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: m.id, dst: m.id, status: def.id, name: def.name, category: def.category, duration: PERSIST, ref: "tips_" + def.id.slice(4), known: true, tag: null, skill: TURNING });
}

/** Futsunomitama +1; every third one owes Masakado a time rift. */
export function enhance(battle: any, m: Entity, reason: string): void {
  if (!isUp(m) || !isWorking(battle, m)) return;
  const n = enhancements(m) + 1;
  setNote(m, N_ALL, n);
  if (stanceOf(m) === "ATTACK") setNote(m, N_ATTACK, num(m, N_ATTACK) + 1);
  if (n % MASAKADO.perRift === 0) setNote(m, N_PENDING, num(m, N_PENDING) + 1);
  battle.trace.push({ t: "STACKS", id: m.id, status: TREASURE, name: TREASURE, stacks: n, skill: TURNING, reason });
}

/** Attack (its SKILL scope) → "attacker:Masakado" pairs already answered. */
const answered = new WeakMap<object, Set<string>>();

function isFirstHit(battle: any, src: Entity, m: Entity): boolean {
  const scope = [...(battle.resolutionStack ?? [])].reverse().find((s: any) => s?.type === "SKILL");
  if (!scope) return true;
  const seen = answered.get(scope) ?? new Set<string>(), key = src.id + ":" + m.id;
  answered.set(scope, seen);
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
}

const isAttackDamage = (input: any): boolean => {
  const tag = String(input?.skillTag ?? "");
  return input?.type !== DamageType.INDIRECT && !tag.startsWith("soul:") && !tag.startsWith("reflect:") && !tag.startsWith(STATUS_TICK_TAG);
};

async function onAttacked(battle: any, m: Entity, ctx: any): Promise<void> {
  const src: Entity | undefined = ctx?.input?.source;
  if (!src || ctx.input.target?.id !== m.id || src.teamId === m.teamId || !isUp(m) || stanceOf(m) !== "GUARD") return;
  if (!isAttackDamage(ctx.input) || !isFirstHit(battle, src, m)) return;
  const amount = guardHeal(m);
  battle.trace.push({ t: "PASSIVE_PROC", actor: m.id, skill: "防守架势", target: m.id, effect: "受到攻击：恢复生命" });
  await battle.heal(m, m, amount, { recover: true });
  if (ctx.input.type !== DamageType.CONDUCTION) {
    for (const a of (battle.teams[m.teamId].members as Entity[]).filter(e => isUp(e) && e.id !== m.id)) await battle.heal(m, a, amount * MASAKADO.allyShare, { recover: true });
  }
  if (noteValue(m, N_TURN) === String(battle.turn)) return;
  setNote(m, N_TURN, battle.turn);
  enhance(battle, m, "ATTACKED");
}

// ───────────────────────── time rift ─────────────────────────

const inRift = new WeakSet<Entity>(), wrapped = new WeakSet<object>();

/** After a rift: debuffs and controls on Masakado last 1 turn less. */
function shorten(battle: any, m: Entity): void {
  for (const st of m.statuses.filter(s => isDebuffOrControl(s.def) && s.remaining < PERSIST / 2)) {
    st.remaining -= MASAKADO.riftShorten;
    if (st.remaining > 0 || !m.expireStatus(st)) continue;
    battle.trace.push({ t: "STATUS_EXPIRE", id: m.id, status: st.def.id, name: st.def.name, reason: "TIME_RIFT" });
    battle.queueEvent(EV.STATUS_EXPIRE, { battle, entity: m, status: st.def.id, name: st.def.name, reason: "DURATION" }, m.id, m.teamId);
  }
}

/** An ACTION_ONLY action without a forced skill is a time rift (Masakado's own one, or one given by an ally). */
function wrapRifts(battle: any): void {
  if (wrapped.has(battle)) return;
  wrapped.add(battle);
  const runPseudoTurn = battle.runPseudoTurn.bind(battle);
  battle.runPseudoTurn = async (actor: Entity, type?: TurnType, forced?: any): Promise<void> => {
    if (!bettingActive() || type !== TurnType.ACTION_ONLY || forced !== undefined || !isMasakado(actor) || inRift.has(actor)) return runPseudoTurn(actor, type, forced);
    inRift.add(actor);
    try { await runPseudoTurn(actor, type, forced); } finally { inRift.delete(actor); }
    if (isUp(actor) && isWorking(battle, actor)) shorten(battle, actor);
  };
}

/** The rifts owed are played once the running action (not a counterattack inside it) is over. */
async function playRifts(battle: any, m: Entity, ctx: any): Promise<void> {
  if (ctx?.type === TurnType.PSEUDO_TURN || (battle.resolutionStack ?? []).length > 0 || inRift.has(m)) return;
  while (num(m, N_PENDING) > 0 && isUp(m) && targetableFoes(battle, m).length) {
    setNote(m, N_PENDING, num(m, N_PENDING) - 1);
    battle.trace.push({ t: "PASSIVE_PROC", actor: m.id, skill: TREASURE, target: m.id, effect: "每强化3次：进入时之隙" });
    await battle.runPseudoTurn(m, TurnType.ACTION_ONLY);
  }
}

// ───────────────────────── 骄阳长明 ─────────────────────────

/** Masakados whose 骄阳长明 is resolving → enemies it has defeated. */
const sunKills = new WeakMap<Entity, number>();

const waveRatio = (battle: any, m: Entity, x: any): number =>
  Number(x.damage?.[0]?.ratioMax ?? MASAKADO.waveRatio)
  + (stanceOf(m) === "ATTACK" && isWorking(battle, m) ? MASAKADO.waveStep * Math.min(MASAKADO.waveSteps, num(m, N_ATTACK)) : 0);

/** The 3 waves; returns the damage dealt, absorbed part included. */
async function waves(battle: any, m: Entity, hurt: Entity[], x: any): Promise<number> {
  const ratio = waveRatio(battle, m, x) / 100;
  let total = 0;
  for (let n = 1; n <= MASAKADO.waves && isUp(m); n++) {
    await battle.withinResolution({ id: `HIT:${x.name}#${n}`, type: "HIT" }, async () => {
      for (const v of targetableFoes(battle, m)) {
        if (!hurt.includes(v)) hurt.push(v);
        if (!isUp(m) || !v.alive) continue;
        const res = await battle.damage(m, v, m.prop("atk") * ratio, DamageType.NORMAL, 1, x.lifesteal ?? null);
        total += res.applied + res.absorbed;
      }
    });
  }
  return total;
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== SUN_ID) return null;
  return {
    kind: "MASAKADO592_SUN",
    run: async (battle, m, hurt, primary) => {
      if (isMasakado(m) && stanceOf(m) === "ATTACK" && inOwnTurn(battle, m) && !inRift.has(m)) enhance(battle, m, "ATTACK_STANCE_CAST");
      sunKills.set(m, 0);
      const total = await waves(battle, m, hurt, x);
      if (primary && isUp(primary) && primary.teamId !== m.teamId && isUp(m) && total > 0) {
        const rate = MASAKADO.fixed + MASAKADO.fixedStep * fallen(m);
        await battle.withinResolution({ id: `HIT:${x.name}#${MASAKADO.waves + 1}`, type: "HIT" }, () => battle.damage(m, primary, total * rate, DamageType.FIXED, 1, null));
      }
      const kills = sunKills.get(m) ?? 0;
      sunKills.delete(m);
      if (kills === 0 || !isUp(m)) return;
      gainOrbs(battle, m, m.teamId, MASAKADO.killOrbs * kills, SUN);
      for (let n = 0; n < kills; n++) enhance(battle, m, "DEFEAT");
    },
  };
}

function onDeath(m: Entity, ctx: any): void {
  const v: Entity | undefined = ctx?.target;
  if (!v?.dead || v.teamId === m.teamId || !m.alive) return;
  if (ctx.killerId === m.id && sunKills.has(m)) sunKills.set(m, (sunKills.get(m) ?? 0) + 1);
  if (!isSummonUnit(v)) setStackedStatus(m, fallenDef(), fallen(m) + 1, MASAKADO.fallenCap, m.id, [{ prop: "dmgTakenD", value: -MASAKADO.fallenCut, mode: "FIXED" }]);
}

function afterCast(battle: any, m: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== TURNING_ID || !isMasakado(m)) return false;
  if (!isLead(battle, m) || !m.alive) return true;
  setStance(battle, m, stanceOf(m) === "ATTACK" ? "GUARD" : "ATTACK");
  shiftBar(battle, m, MASAKADO.castBar, TURNING);
  return true;
}

// ───────────────────────── AI and cost ─────────────────────────

const cost = (battle: any, m: Entity, sk: any, base: number): number =>
  (bettingActive() && (sk?.ir ?? sk)?.id === SUN_ID && inRift.has(m) && isWorking(battle, m) ? Math.max(0, base - MASAKADO.riftDiscount) : base);

const gate = (battle: any, m: Entity, sk: any): string | null =>
  (bettingActive() && (sk?.ir ?? sk)?.id === TURNING_ID && isMasakado(m) && !isLead(battle, m) ? "UNIQUE_EFFECT" : null);

function ruleSkill(battle: any, m: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isMasakado(m)) return null;
  const canPay = (sk: any): boolean => !(costOf(sk) > 0) || battle.teams[m.teamId].orbs.canPay(costOf(sk));
  const sun = skillById(m, SUN_ID), turning = skillById(m, TURNING_ID);
  if (canPay(sun)) return { skill: sun, rule: "平将门: 鬼火足够 → 骄阳长明 (KB AI)" };
  if (m.hasStatus(DISARM_ID) && !gate(battle, m, turning) && canPay(turning)) return { skill: turning, rule: "平将门: 鬼火不足且被缴械 → 时隙轮转 (KB AI)" };
  return { skill: skillById(m, "592_01"), rule: "平将门: 鬼火不足 → 凌空一击" };
}

// ───────────────────────── installation ─────────────────────────

function installFor(battle: any, m: Entity): Installed[number] {
  const id = (what: string): string => "betting:592:" + what + ":" + m.id;
  /** After every other handler; not stopped by a passive seal. */
  const last = (what: string, code: string, fn: (ctx: any) => Promise<void> | void): void => {
    if (!battle.bus.hasHandler(id(what))) battle.bus.register({ id: id(what), ownerId: m.id, code, range: "ALL", priority: LAST, passive: false, fn: async (ctx: any) => { await fn(ctx); } });
  };
  last("death", EV.DEATH, ctx => onDeath(m, ctx));
  if (!isLead(battle, m)) return { entityId: m.id, mechanic: "骄阳长明 without stance, treasure and time rift (时隙轮转: unique effect, another copy of the side runs it)" };
  registerOwnerHandler(battle, id("start"), m.id, EV.BATTLE_START, () => {
    if (stanceOf(m) === null) setStance(battle, m, Number(m.base.atk ?? 0) > MASAKADO.attackAbove * Number(m.base.def ?? 0) ? "ATTACK" : "GUARD");
  }, "SELF", { passive: false });
  registerOwnerHandler(battle, id("attacked"), m.id, EV.AFTER_DAMAGE, (ctx: any) => onAttacked(battle, m, ctx), "ALL");
  last("rifts", EV.ACTION_END, ctx => playRifts(battle, m, ctx));
  return { entityId: m.id, mechanic: "stances (attack: 骄阳长明 enhances, +5% per enhancement max 15%; defense: recovery when attacked, 70% to allies, enhances once per turn) · every 3 enhancements a time rift · 骄阳长明 3 x 80% on all + 18% of the total as fixed damage, +3 onibi on a defeat" };
}

function install(battle: any, entities: Entity[]): Installed {
  const units = bettingActive() ? entities.filter(isMasakado) : [];
  if (!units.length) return [];
  installTurnTracker(battle);
  wrapRifts(battle);
  return units.map(m => installFor(battle, m));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [TURNING_ID]: { note: "时隙轮转: stance switch and action bar are run by betting-masakado592.ts", patch: { timeline: [] } },
    [SUN_ID]: { note: "骄阳长明: '+3 onibi' needs a defeat; waves, fixed hit and stacks are run by betting-masakado592.ts", patch: { orb: { gain: 0, cost: 3 } } },
  }),
  cost, damageHook, afterCast, ruleSkill, gate, install,
};
