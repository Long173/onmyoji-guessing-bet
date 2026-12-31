// compile/betting-gaki214.ts — 饿鬼 (R 214, Global "Gaki") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 214_01..214_03 (+ upgrade lines), buffs 2141_1 馒头 (Steamed Bun), tips_2143 吞食 (same words
// as tips_109 放逐), tips_9 协战, tips_2 基础概率; vdlonmyoji hero/214.json (user-trusted; its awakened 饥不择食 adds one line the
// KB lacks: "若击败敌方，则恢复所有生命"); KB AI row 214. For who is "attacked": gameranbu.jp "餓鬼が攻撃を受けるとき、15%で".
// Before this module: the basic stole one buff from EVERY enemy, always (the 20% was lost); the Bun was a 1-turn mark with no
// effect, also given by every 饥不择食; no assist, no swallow, no recovery.
//   臭馒头 (214_01) · 125% ATK (L5); 20% to steal 1 buff of the target; then 30% base chance (x 1 + effect hit) of 1 Bun, max 4.
//   盗窃 (214_02, passive, sealed by passive suppression) · 30% (L5) to assist an ally's basic attack with 臭馒头 (tips_9).
//   饥不择食 (214_03, 3 onibi) · 120% ATK (L5), then 30% base chance +30% per Bun to swallow the target; +1 Bun on a failure.
//        Kill ⇒ Gaki recovers all HP (awakened).
//        Swallowed (tips_2143): cannot act or be picked, bar position frozen, passives and souls off, immune to damage, healing,
//        buffs and debuffs. Spat out at the start of Gaki's next turn, losing all its buffs. Each attack Gaki takes meanwhile
//        has 15% to free it early. It is still alive: it counts for victory.
// AI (KB, compiled and kept): 饥不择食 whenever affordable, first enemy (no target rule); basic target below 20% HP first.
// Readings (unverified):
//   · "此期间被攻击时": Gaki is the one attacked (the swallowed enemy cannot be picked and is immune to damage). One roll per attack.
//   · "1回合后吐出" is counted on Gaki's turns (the enemy's own bar is frozen) and ends at the START of the next one. kamigame.jp (2022) also
//     says Gaki cannot act meanwhile; the current text does not, so Gaki acts normally.
//   · Gaki defeated ⇒ the enemy comes out at once (losing its buffs). Gaki swallowed by another Gaki ⇒ its own prey waits inside.
//   · Buns are not consumed by a swallow. A resisted / immune swallow is a failure (+1 Bun); a defeated target is not.
//   · Swallowing is a banishment, not one of the tips_3 control effects: control cleanses do not free the enemy. It is contested by
//     effect RES like every enemy debuff, and control / debuff / banishment immunity stops it (engine rule for 放逐).
//   · Last enemy swallowed: the battle goes on and its enemies hit an immune target until it is spat out.
//   · "失去所有增益状态" takes the buff states that can be dispelled or removed; marks stay.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, findImmuneStatus, isActionPrevented } from "../kernel/status.ts";
import type { ActiveStatus, StatusDef } from "../kernel/status.ts";
import { reportResist, rollStatusContest } from "../kernel/resist.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, ensureGlobalHandler, isSummonUnit, markDef, noteValue, registerOwnerHandler, setNote, setStackedStatus,
  skillById, stacksOn, untargetableInBetting, PERSIST, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { castRecordOf } from "./cast-record.ts";

export const GAKI = Object.freeze({
  basicRatio: 125, stealP: 0.2, bunP: 0.3, bunCap: 4, assistP: 0.3,
  biteRatio: 120, swallowP: 0.3, swallowPerBun: 0.3, earlyP: 0.15,
});
export const BUN_ID = "bet:2141_1", SWALLOW_ID = "bet:tips_2143";
const BUN = "馒头", SWALLOW = "吞食", BASIC = "214_01", BITE = "214_03";
/** healTarget and the on-field checks of other kits read this prefix. */
const OFF_FIELD = "offField:form:";
/** Bar position the swallowed unit had ("none" = it was not on the bar). */
const N_POS = "gaki214:pos=";

const bunDef = (): StatusDef => markDef({ id: BUN_ID, name: BUN, category: StatusCategory.COMMON_MARK,
  desc: "【通用、状态】提升『饥不择食』吞食概率，上限4层。" }, StatusBook);
const SWALLOW_DESC = "无法动作，不可被选中，行动条位置被锁定，被动技能及配戴御魂效果失效，免疫伤害、治疗、增益及减益效果。";
/** A general mark: neither control cleanses nor debuff dispels of other kits can take it off. */
const swallowDef = (): StatusDef => markDef({ id: SWALLOW_ID, name: SWALLOW, category: StatusCategory.COMMON_MARK, desc: SWALLOW_DESC,
  preventsAction: true, locksTimeline: true, suppressPassive: true, suppressSoul: true, banish: true,
  immuneTo: ["DAMAGE", "DEBUFF", "CONTROL", "BANISH"] }, StatusBook);
/** What the target resists: a banishing debuff (never applied itself). */
const ATTEMPT: StatusDef = Object.freeze({ id: SWALLOW_ID, name: SWALLOW, category: StatusCategory.DEBUFF_STATE, desc: SWALLOW_DESC,
  dispellable: false, removable: false, preventsAction: true, preventsSkill: false, forcesBasicAttack: false, suppressPassive: true,
  suppressSoul: true, locksTimeline: true, durationPolicy: "GLOBAL", banish: true }) as StatusDef;

export const isGaki = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "214_02") && !!skillById(e, BITE);
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;

// ───────────────────────── Buns ─────────────────────────

export const bunsOn = (g: Entity): number => stacksOn(g, BUN_ID, g.id);

export function setBuns(battle: any, g: Entity, n: number, why: string): void {
  const before = bunsOn(g);
  const stacks = setStackedStatus(g, bunDef(), n, GAKI.bunCap, g.id, []);
  if (stacks !== before) battle.trace.push({ t: "STACKS", id: g.id, status: BUN_ID, name: BUN, before, stacks, reason: why });
}

// ───────────────────────── swallow / spit out ─────────────────────────

const swallowOn = (v: Entity): ActiveStatus | undefined => v.statuses.find(s => s.def.id === SWALLOW_ID);
export const isSwallowed = (v: Entity): boolean => !!swallowOn(v);
const preyOf = (battle: any, g: Entity): Entity[] => (battle.allEntities() as Entity[]).filter(v => swallowOn(v)?.sourceId === g.id);

const guarded = new WeakSet<Entity>();
/** Every status goes through Entity.addStatus: buffs and debuffs stop there while the unit is swallowed. */
function guardStatuses(battle: any, v: Entity): void {
  if (guarded.has(v)) return;
  guarded.add(v);
  const add = v.addStatus.bind(v);
  v.addStatus = (def, sourceId, stacks = 1, duration = 1, effects = [], cap = null): ActiveStatus => {
    if (!isSwallowed(v) || !/^(BUFF|DEBUFF)/.test(String(def.category))) return add(def, sourceId, stacks, duration, effects, cap);
    battle.trace.push({ t: "IMMUNE", src: sourceId, dst: v.id, status: def.id, name: def.name, by: SWALLOW_ID, kind: "OFF_FIELD" });
    return { def, sourceId, stacks, cap, remaining: duration, effects: [], tag: "blocked:" + def.id };
  };
}

function swallow(battle: any, g: Entity, v: Entity): void {
  const pos: number | undefined = battle.timeline.get(v.id)?.pos;
  guardStatuses(battle, v);
  v.addStatus(swallowDef(), g.id, 1, PERSIST, [], 1);
  setNote(v, N_POS, pos ?? "none");
  setNote(v, OFF_FIELD, "2143");
  v.setTargetable(false, "SWALLOWED");
  battle.timeline.remove(v.id);   // position frozen: it goes back there when it is spat out
  battle.trace.push({ t: "SWALLOW", src: g.id, dst: v.id, skill: "饥不择食", buns: bunsOn(g) });
}

function loseBuffs(battle: any, v: Entity): void {
  for (const st of v.statuses.filter(s => s.def.category === StatusCategory.BUFF_STATE && (s.def.dispellable || s.def.removable))) {
    if (!v.expireStatus(st)) continue;
    const row = { status: st.def.id, name: st.def.name, by: "REMOVE", side: "ENEMY", what: "BUFF", skill: SWALLOW };
    battle.trace.push({ t: "STATUS_REMOVE", id: v.id, ...row });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: v, ...row }, v.id, v.teamId);
  }
}

/** The swallowed unit is back on the field (a defeated one only drops the off-field flags). */
export function spitOut(battle: any, v: Entity, why: string): boolean {
  const st = swallowOn(v);
  if (!st) return false;
  const pos = noteValue(v, N_POS);
  v.expireStatus(st);
  setNote(v, N_POS, null);
  setNote(v, OFF_FIELD, null);
  v.setTargetable(true, "SPAT_OUT");
  if (!v.alive) return true;
  if (pos !== null && pos !== "none" && !battle.timeline.has(v.id)) battle.timeline.add(v.id, () => v.speed, Number(pos));
  battle.trace.push({ t: "SPIT_OUT", src: st.sourceId, dst: v.id, skill: SWALLOW, reason: why });
  loseBuffs(battle, v);
  return true;
}

/** The base-chance contest; false = missed, resisted or immune. */
async function swallowLands(battle: any, g: Entity, v: Entity, skill: string): Promise<boolean> {
  const p = GAKI.swallowP + GAKI.swallowPerBun * bunsOn(g);
  const contest = rollStatusContest(battle, g, v, ATTEMPT, p, "gaki214_swallow:" + v.id, "gaki214_swallow_resist:" + v.id);
  const row = { src: g.id, dst: v.id, status: SWALLOW_ID, name: SWALLOW, skill };
  if (contest.outcome === "MISS") {
    battle.trace.push({ t: "STATUS_MISS", ...row, probability: p });
    return false;
  }
  if (contest.outcome === "RESIST") {
    await reportResist(battle, g, v, ATTEMPT, contest, { probability: p, duration: 1, ref: "tips_2143", skill });
    return false;
  }
  const imm = findImmuneStatus(v, ATTEMPT, battle.policies?.immune?.debuffCoversControl ?? true);
  if (imm) battle.trace.push({ t: "IMMUNE", ...row, by: imm.def.id, kind: imm.kind, consumed: imm.consumed });
  return !imm;
}

// ───────────────────────── attacks ─────────────────────────

const strike = (battle: any, g: Entity, v: Entity, ratio: number, name: string): Promise<unknown> =>
  battle.withinResolution({ id: "HIT:" + name + "#1", type: "HIT" },
    () => battle.damage(g, v, g.prop("atk") * ratio / 100, DamageType.NORMAL, 1, null));

/** 20%: one buff state moves to Gaki as it is (stacks, turns left, numbers). No roll when there is nothing to take. */
function stealBuffState(battle: any, g: Entity, v: Entity, skill: string): void {
  const st = v.statuses.find(s => s.def.category === StatusCategory.BUFF_STATE && s.def.dispellable);
  if (!st) return;
  battle.rng.expect("gaki214_steal");
  if (!battle.rng.testHit(GAKI.stealP)) return;
  const effects = st.effects.map(({ prop, value, mode }) => ({ prop, value, mode: mode as "FIXED" | "ADD_RATE" }));   // a SET effect is copied as it is
  if (!v.expireStatus(st)) return;
  g.addStatus(st.def, st.sourceId, st.stacks, Math.max(1, st.remaining), effects, st.cap);
  battle.trace.push({ t: "STATUS_STEAL", src: g.id, dst: v.id, count: 1, statuses: [st.def.id], skill });
}

function rollBun(battle: any, g: Entity): void {
  if (bunsOn(g) >= GAKI.bunCap) return;
  battle.rng.expect("gaki214_bun");
  if (battle.rng.testHit(GAKI.bunP * (1 + g.prop("efh")))) setBuns(battle, g, bunsOn(g) + 1, "臭馒头");
}

async function throwBun(battle: any, g: Entity, v: Entity, name: string): Promise<void> {
  await strike(battle, g, v, GAKI.basicRatio, name);
  if (!g.alive || !isGaki(g)) return;
  if (v.alive && !isSwallowed(v)) stealBuffState(battle, g, v, name);
  rollBun(battle, g);
}

async function bite(battle: any, g: Entity, v: Entity, name: string): Promise<void> {
  const wasAlive = v.alive;
  await strike(battle, g, v, GAKI.biteRatio, name);
  if (!g.alive || !(g.hp > 0) || !isGaki(g)) return;
  if (wasAlive && v.dead) {
    battle.trace.push({ t: "PASSIVE_PROC", actor: g.id, skill: name, effect: "若击败敌方，则恢复所有生命", target: v.id });
    await battle.heal(g, g, g.maxHp, { recover: true });
    return;
  }
  if (!v.alive || untargetableInBetting(v)) return;   // already swallowed: only reachable as the last enemy
  if (await swallowLands(battle, g, v, name)) swallow(battle, g, v);
  else setBuns(battle, g, bunsOn(g) + 1, "未成功吞食");
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || (x?.id !== BASIC && x?.id !== BITE)) return null;
  const run = x.id === BASIC ? throwBun : bite;
  return {
    kind: x.id === BASIC ? "GAKI214_BUN" : "GAKI214_BITE",
    run: async (battle, g, hurt, primary) => {
      if (!primary) return;
      hurt.push(primary);
      await run(battle, g, primary, x.name);
    },
  };
}

// ───────────────────────── reactions ─────────────────────────

/** The skill that ended was a normal attack (an onibi-short skill falls back to one). */
const wasBasic = (actor: Entity, sk: any): boolean =>
  /_01s?$/.test(String(sk?.ir?.id ?? "")) || !!castRecordOf(actor, sk?.name)?.fellBack;

async function onAllyBasic(battle: any, g: Entity, ctx: any): Promise<void> {
  const { actor, skill, target, type } = ctx ?? {};
  if (!bettingActive() || !actor || actor.id === g.id || actor.teamId !== g.teamId || !isRealTurn(type)) return;
  if (!target?.alive || target.teamId === g.teamId || untargetableInBetting(target)) return;
  if (!wasBasic(actor, skill) || isActionPrevented(g.statusDefs())) return;
  const basic = skillById(g, BASIC);
  if (!basic) return;
  battle.rng.expect("gaki214_assist");
  if (!battle.rng.testHit(GAKI.assistP)) return;
  battle.trace.push({ t: "ASSIST", actor: g.id, ally: actor.id, target: target.id, skill: basic.name, chance: GAKI.assistP, clause: "协战：友方普攻敌方目标时一起普攻" });
  await battle.runPseudoTurn(g, TurnType.PSEUDO_TURN, { skill: basic, target });
}

/** Attacks (skill casts) => ids of the Gakis that already had their roll for it. */
const rolledAttacks = new WeakMap<object, ReadonlySet<number>>();

/** Gaki is attacked while holding an enemy: 15% to spit it out, once per attack. */
function onAttacked(battle: any, ctx: any): void {
  const g: Entity | undefined = ctx?.input?.target, src: Entity | undefined = ctx?.input?.source;
  if (!bettingActive() || !g || !isGaki(g) || !(g.hp > 0) || !(ctx.result?.final > 0)) return;
  if (!src || src.teamId === g.teamId || String(ctx.input.skillTag ?? "").startsWith(STATUS_TICK_TAG)) return;
  const prey = preyOf(battle, g);
  if (!prey.length) return;
  const attack: object | undefined = [...(battle.resolutionStack ?? [])].reverse().find((s: any) => s?.type === "SKILL");
  const rolled = attack ? rolledAttacks.get(attack) : undefined;
  if (attack ? rolled?.has(g.id) : ctx.result.type !== DamageType.NORMAL) return;
  if (attack) rolledAttacks.set(attack, new Set([...(rolled ?? []), g.id]));
  battle.rng.expect("gaki214_early");
  if (battle.rng.testHit(GAKI.earlyP)) prey.forEach(v => spitOut(battle, v, "被攻击时有15%概率提早吐出"));
}

function onTurnStart(battle: any, ctx: any): void {
  const g: Entity | undefined = ctx?.actor;
  if (!bettingActive() || !g || !isRealTurn(ctx.type) || !isGaki(g)) return;
  preyOf(battle, g).forEach(v => spitOut(battle, v, "1回合后吐出"));
}

/** Gaki defeated: the prey comes out. The prey defeated inside: its flags are cleared. */
function onDeath(battle: any, ctx: any): void {
  const dead: Entity | undefined = ctx?.target;
  if (!bettingActive() || !dead) return;
  if (!dead.alive) spitOut(battle, dead, "DEFEATED");
  if (isGaki(dead)) preyOf(battle, dead).forEach(v => spitOut(battle, v, "饿鬼阵亡"));
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isGaki);
  if (!units.length) return [];
  bunDef(); swallowDef();
  // Global: the swallow comes from an active skill, so sealing Gaki's passives does not keep the enemy inside.
  ensureGlobalHandler(battle, "betting:214:turn", EV.TURN_START, (ctx: any) => onTurnStart(battle, ctx));
  ensureGlobalHandler(battle, "betting:214:attacked", EV.AFTER_DAMAGE, (ctx: any) => onAttacked(battle, ctx));
  ensureGlobalHandler(battle, "betting:214:death", EV.DEATH, (ctx: any) => onDeath(battle, ctx));
  return units.map(g => {
    registerOwnerHandler(battle, "betting:214:assist:" + g.id, g.id, EV.SKILL_END, (ctx: any) => onAllyBasic(battle, g, ctx), "ALL");
    return { entityId: g.id, mechanic: "臭馒头 125%, 20% buff steal, 30% base Bun (max 4) · 30% assist on allied basics · 饥不择食 120%, 30% +30% per Bun to swallow until Gaki's next turn (15% early when attacked, buffs lost), full recovery on a kill" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "214_01": { note: "臭馒头: the 20% steal and the 30% Bun are rolled by betting-gaki214.ts (compiled: a certain steal from every enemy, a 1-turn Bun)", patch: { steals: [], statusRefConditionOnly: [0] } },
    "214_03": { note: "饥不择食: swallow and Buns run in betting-gaki214.ts (compiled: a Bun on every cast)", patch: { statusRefConditionOnly: [0, 1] } },
  }),
  damageHook,
  install,
};
