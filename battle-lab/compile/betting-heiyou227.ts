// compile/betting-heiyou227.ts — 兵俑 (R 227, Global "Samurai X", wiki "Heiyou") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 227_01..227_03 (+ upgrade lines), tips_2 基础概率 / tips_11 唯一效果 / tips_17 无法动作 /
// tips_100 嘲讽 / tips_2277 石化; data/kb/ai.json row 227; vdlonmyoji hero/227.json (awakened 挥斩 = the KB text; no extra
// sub-skills); duel notes: no AI entry.
// Before this module: 挥斩 hit for 420% ATK (the text says DEF) with no out-of-turn bonus, cap or taunt; nothing of 坚甲
// existed; 坚不可破 only rolled a taunt that expired too early and did not make the enemy attack him.
//   挥斩 (227_01) · 420% DEF (L4); outside his own turn (counterattack, assist) damage +200% (x3); at most 400% of his
//        initial ATK. In his own turn: 30% base chance to taunt the target for 1 turn (L5).
//   坚甲 (227_02, passive, one per team, sealed by passive suppression) · every 20% of HP missing: +12% DEF (L2) for the whole
//        team (L4). He enters a cannot-act state: Petrify and +100 SPD for 2 turns. First enemy basic attack on him each
//        turn: counterattack (L3). An ally hit by an enemy basic: he takes 65% of that damage, without his souls (L5).
//   坚不可破 (227_03, 2 onibi) · passive: basic-attack damage taken -30%. Cast: Petrify, and 50% base chance to taunt every
//        enemy, 1 turn.
//   石化 Petrify · +150% DEF (L5), cannot crit, action bar locked against changes.
//   嘲讽 from him · the victim's forced basic attack goes to him (the engine only forces the skill).
//   AI (KB) · 坚不可破 whenever affordable, else 挥斩 (KB target rule: a unit below 20% HP first): compiled, kept.
// Readings (unverified — listed in the coverage note):
//   · The 400% cap applies to the hit before crit and the target's DEF; "initial ATK" = the panel ATK (souls included).
//   · "无法暴击" = Petrified Heiyou himself cannot crit (literal text), not "cannot be crit".
//   · The +12% steps are whole (4 at most while alive) and use each ally's own DEF. The bonus ends when he dies or is sealed.
//   · The 150% belongs to Petrify itself, so it also counts for the Petrify of 坚甲. One Petrify only: the longer one stays.
//   · Petrify and the SPD gain are ordinary buffs (dispellable); the current own turn is not counted.
//   · 坚甲 reacts when a tips_17 state lands (Morph seals passives, so it does not), and does not remove the control.
//   · The 65% is taken from the damage computed on the ally (its DEF, before its shields) as fixed damage: not reduced again by
//     the -30%, and not an attack on him (no counterattack). Indirect damage and isolated allies cannot be shared.
//   · "每回合" = each turn of the battle. No counterattack while he cannot act, nor against an out-of-turn basic attack
//     (engine rule); such a hit does not use up the turn's counterattack.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, entityById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus, stacksOn,
  applyContested, targetableFoes, untargetableInBetting, passiveSuppressed, noteValue, setNote, PERSIST, isVictim
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { currentSkillOf, inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { castRecordOf } from "./cast-record.ts";
import { redirectShare } from "./betting-amezaiku.ts";

export const HEIYOU = Object.freeze({
  basicRatio: 4.2, outOfTurnBonus: 2, capAtk: 4, basicTaunt: 0.3,
  hpStep: 0.2, defPerStep: 0.12, maxSteps: 4, stunTurns: 2, stunSpd: 100, share: 0.65,
  basicCut: 0.3, castTaunt: 0.5, castTurns: 1, petrifyDef: 1.5, tauntTurns: 1,
});
export const PETRIFY_ID = "bet:2277", ARMOR_ID = "bet:227_armor", HASTE_ID = "bet:227_spd";
const BASIC = "227_01", ARMOR = "227_02", FORTRESS = "227_03";
const ARMOR_NAME = "坚甲", TAUNT = "taunt";
const N_COUNTER = "bet:227:counter=";
/** tips_17 无法动作. */
const CANNOT_ACT = new Set(["幻化", "放逐", "冰冻", "沉睡", "眩晕", "变形", "深度冰冻", "影缚", "霜冻", "拘魂", "沉沦"]);
/** A crit rate no buff can bring back above 0 (as in betting-ki.ts). */
const NO_CRIT = -10;
/** After every other handler of the same event: the share is made on the final damage. */
const LAST = -1000;
const EPS = 1e-9;

type Fx = Array<{ prop: string; value: number; mode: "FIXED" | "ADD_RATE" }>;

const petrifyDef = (): StatusDef => markDef({ id: PETRIFY_ID, name: "石化", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, locksTimeline: true, desc: "防御提升150%，无法暴击，免疫行动条改变。（betting: 227 L5）" }, StatusBook);
const armorDef = (): StatusDef => markDef({ id: ARMOR_ID, name: "坚甲·防御", category: StatusCategory.BUFF_MARK,
  desc: "兵俑生命比例每降低20%，全体友方防御提升12%。" }, StatusBook);
const hasteDef = (): StatusDef => markDef({ id: HASTE_ID, name: "坚甲·速度", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "处于无法动作：速度提升100点，持续2回合。" }, StatusBook);

export const isHeiyou = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, ARMOR) && !!skillById(e, FORTRESS);
const bearerTurns = (battle: any, e: Entity, n: number): number => n + (inOwnTurn(battle, e) ? 1 : 0);
/** 唯一效果: only the first living Heiyou of a side runs 坚甲. */
const holderOf = (battle: any, teamId: number): Entity | null =>
  (battle.teams[teamId].members as Entity[]).find(m => m.alive && m.hp > 0 && isHeiyou(m)) ?? null;
const isHolder = (battle: any, k: Entity): boolean => holderOf(battle, k.teamId)?.id === k.id;

/** `ctx` (damage event) is a hit of an enemy basic attack; souls, reflected and shared damage are not. */
function isEnemyBasicHit(battle: any, k: Entity, ctx: any): boolean {
  const src: Entity | undefined = ctx?.input?.source;
  if (!bettingActive() || !src || !ctx.result || src.teamId === k.teamId) return false;
  if (ctx.result.type === DamageType.CONDUCTION || /^(soul|reflect|betting)/.test(String(ctx.input.skillTag ?? ""))) return false;
  const sk = currentSkillOf(battle, src);
  return !!sk && (/_01s?$/.test(String(sk.ir?.id ?? "")) || castRecordOf(src, sk.name)?.fellBack === true);
}

// ───────────────────────── statuses ─────────────────────────

function gainBuff(battle: any, k: Entity, def: StatusDef, turns: number, effects: Fx, skill: string): void {
  const duration = bearerTurns(battle, k, turns);
  setStackedStatus(k, def, 1, 1, k.id, effects, duration);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: k.id, status: def.id, name: def.name, category: def.category, duration, known: true, skill });
}

const petrify = (battle: any, k: Entity, turns: number, skill: string): void => gainBuff(battle, k, petrifyDef(), turns, [
  { prop: "def", value: HEIYOU.petrifyDef, mode: "ADD_RATE" }, { prop: "cri", value: NO_CRIT, mode: "FIXED" },
], skill);

const taunt = (battle: any, k: Entity, v: Entity, chance: number, skill: string): Promise<boolean> =>
  applyContested(battle, k, v, bearerTurnControl(TAUNT), chance, bearerTurns(battle, v, HEIYOU.tauntTurns), [], { skill, ref: "CONTROL:" + TAUNT });

/** tips_100: the forced basic attack of a unit he taunted goes to him. */
function forceTarget(battle: any, ctx: any): void {
  const actor: Entity | undefined = ctx?.actor;
  if (!bettingActive() || !actor || ctx.skill || ctx.target || !inOwnTurn(battle, actor)) return;
  const forced = actor.statuses.find(s => s.def.forcesBasicAttack);   // the one the engine obeys
  if (forced?.def.id !== TAUNT) return;
  const k = entityById(battle, forced.sourceId);
  if (k?.alive && k.teamId !== actor.teamId && isHeiyou(k) && !untargetableInBetting(k)) ctx.target = k;
}

// ───────────────────────── 坚甲 (passive) ─────────────────────────

/** Whole 20% steps of missing HP. */
export const armorSteps = (hp: number, maxHp: number): number =>
  (maxHp > 0 ? Math.min(HEIYOU.maxSteps, Math.max(0, Math.floor((1 - hp / maxHp) / HEIYOU.hpStep + EPS))) : 0);

/** Brings the DEF bonus of the whole team in line with the holder's HP. */
function syncArmor(battle: any, teamId: number): void {
  const k = holderOf(battle, teamId);
  const steps = k && !passiveSuppressed(k) ? armorSteps(k.hp, k.maxHp) : 0;
  for (const m of battle.teams[teamId].aliveAll() as Entity[]) {
    for (const st of m.statuses.filter(s => s.def.id === ARMOR_ID && s.sourceId !== k?.id)) m.expireStatus(st);
    if (!k || stacksOn(m, ARMOR_ID, k.id) === steps) continue;
    setStackedStatus(m, armorDef(), steps, HEIYOU.maxSteps, k.id, [{ prop: "def", value: HEIYOU.defPerStep, mode: "ADD_RATE" }], PERSIST);
    battle.trace.push({ t: "STACKS", id: m.id, status: ARMOR_ID, name: "坚甲·防御", stacks: steps, src: k.id, skill: ARMOR_NAME });
  }
}

function onStatusAdd(battle: any, k: Entity, ctx: any): void {
  if (!bettingActive() || ctx?.entity?.id !== k.id || !k.alive || !isHolder(battle, k)) return;
  const landed = k.statuses.find(s => s.def.id === ctx.status);
  if (!landed?.def.preventsAction || !CANNOT_ACT.has(landed.def.name)) return;
  petrify(battle, k, HEIYOU.stunTurns, ARMOR_NAME);
  gainBuff(battle, k, hasteDef(), HEIYOU.stunTurns, [{ prop: "spd", value: HEIYOU.stunSpd, mode: "FIXED" }], ARMOR_NAME);
}

async function shareBasic(battle: any, k: Entity, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.input?.target;
  if (!v || v.id === k.id || v.teamId !== k.teamId || !(k.hp > 0) || !isHolder(battle, k)) return;
  if (!isEnemyBasicHit(battle, k, ctx) || v.statuses.some(s => s.def.name === "孤立")) return;
  await redirectShare(battle, ctx, k, HEIYOU.share, ARMOR_NAME);
}

/** The enemy action is over: strike back once per turn. */
async function counter(battle: any, k: Entity, attacker: Entity | undefined): Promise<void> {
  const turn = String(battle.turn), last = noteValue(k, N_COUNTER);
  if (!attacker?.alive || last === turn || untargetableInBetting(attacker) || !isHolder(battle, k)) return;
  setNote(k, N_COUNTER, turn);
  if (!await battle.counterAttack(k, attacker.id)) setNote(k, N_COUNTER, last);
}

// ───────────────────────── casts ─────────────────────────

/** 挥斩 before crit and the target's DEF. */
export const slashBase = (def: number, initialAtk: number, isOutOfTurn: boolean): number =>
  Math.min(def * HEIYOU.basicRatio * (isOutOfTurn ? 1 + HEIYOU.outOfTurnBonus : 1), initialAtk * HEIYOU.capAtk);

async function castSlash(battle: any, k: Entity, x: any, hurt: Entity[], primary?: Entity): Promise<void> {
  const v = primary?.alive && isVictim(k, primary) ? primary : targetableFoes(battle, k)[0];
  if (!v) return;
  if (!hurt.includes(v)) hurt.push(v);
  const base = slashBase(k.prop("def"), Number(k.base?.atk ?? 0), !inOwnTurn(battle, k));
  await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" },
    () => battle.damage(k, v, base, DamageType.NORMAL, 1, x.lifesteal ?? null));
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== BASIC) return null;
  return { kind: "HEIYOU227_SLASH", run: (battle, k, hurt, primary) => castSlash(battle, k, x, hurt, primary) };
}

async function afterCast(battle: any, k: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || (x?.id !== BASIC && x?.id !== FORTRESS) || !isHeiyou(k)) return false;
  if (!k.alive) return true;
  if (x.id === BASIC) {
    if (target?.alive && target.teamId !== k.teamId && inOwnTurn(battle, k)) await taunt(battle, k, target, HEIYOU.basicTaunt, x.name);
    return true;
  }
  petrify(battle, k, HEIYOU.castTurns, x.name);
  for (const v of targetableFoes(battle, k)) await taunt(battle, k, v, HEIYOU.castTaunt, x.name);
  return true;
}

// ───────────────────────── installation ─────────────────────────

function installUnit(battle: any, k: Entity): void {
  const id = (what: string) => "betting:227:" + what + ":" + k.id;
  const passive = (what: string, code: string, fn: (ctx: any) => Promise<void> | void) => registerOwnerHandler(battle, id(what), k.id, code, fn, "ALL");
  passive("cannot-act", EV.STATUS_ADD, ctx => onStatusAdd(battle, k, ctx));
  passive("basic-cut", EV.BEFORE_DAMAGE, ctx => {
    if (ctx?.input?.target?.id === k.id && isEnemyBasicHit(battle, k, ctx) && !ctx.result.ignoresModifiers) ctx.result.final *= 1 - HEIYOU.basicCut;
  });
  if (!battle.bus.hasHandler(id("share")))
    battle.bus.register({ id: id("share"), ownerId: k.id, code: EV.DAMAGE, range: "ALL", priority: LAST, passive: true, source: "PASSIVE",
      fn: (ctx: any) => shareBasic(battle, k, ctx) });
  /** Enemies whose running basic attack hit him. */
  const attackers = new Set<number>();
  passive("hit", EV.AFTER_DAMAGE, ctx => {
    if (ctx?.input?.target?.id === k.id && isEnemyBasicHit(battle, k, ctx)) attackers.add(ctx.input.source.id);
  });
  passive("counter", EV.SKILL_END, async ctx => {
    if (ctx?.actor && attackers.delete(ctx.actor.id)) await counter(battle, k, ctx.actor);
  });
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isHeiyou);
  if (!units.length) return [];
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:227:forced", EV.SKILL_SELECT, ctx => forceTarget(battle, ctx));
  for (const teamId of new Set(units.map(k => k.teamId)))
    for (const code of [EV.BATTLE_START, EV.TURN_START, EV.AFTER_DAMAGE, EV.HP_LOSS, EV.HEAL, EV.RECOVER, EV.DEATH, EV.STATUS_ADD, EV.STATUS_EXPIRE, EV.STATUS_REMOVE])
      ensureGlobalHandler(battle, "betting:227:armor:" + teamId + ":" + code, code, () => syncArmor(battle, teamId));
  return units.map(k => {
    installUnit(battle, k);
    return { entityId: k.id, mechanic: "坚甲: +12% team DEF per 20% HP missing, Petrify + 100 SPD when unable to act, 1 counterattack per turn on enemy basics, takes 65% of basic damage on allies · basic damage taken -30% · 挥斩 420% DEF (x3 out of turn, cap 400% ATK), 30% taunt · 坚不可破: Petrify (+150% DEF) + 50% taunt on all" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [FORTRESS]: { note: "坚不可破: Petrify and the bearer-turn taunts run in betting-heiyou227.ts (compiled SOURCE_TURN taunt removed)", patch: { controlRefs: [] } },
  }),
  damageHook,
  afterCast,
  install,
};
