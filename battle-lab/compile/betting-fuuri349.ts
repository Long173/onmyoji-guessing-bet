// compile/betting-fuuri349.ts — 风狸 (SR 349, Global "Furi", wiki "Fuuri") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 349_01..349_03 (+ upgrade lines), buffs 3491_1 奔袭 (+30 SPD) / 3495_1 雷火弹
// ("引爆后移除。每次引爆后，…忽略防御能力都将提升50点，上限300点"), tips 5 间接伤害 / 17 无法动作 / 24 闪避 / 3492 欺软怕硬;
// vdlonmyoji hero 349 (same text, no awakened line, no sub-skill); KB AI row 349; duel note 349 ("技能优先选择没埋雷的
// 敌方，普攻随机"). No Global text in data/kb/en-text.json.
// Before this module: the 350% detonation hit the attacked target on every cast, even with no bomb on the field; the bomb
// did nothing; the whole passive (dodge, crit RES, DEF ignore, crit cut) was missing.
//   龙卷·手里剑 (349_01) · 125% ATK (L5); 奔袭: +30 SPD for 1 turn.
//   残影·替身术 (349_02, passive, sealed by passive suppression) · hit by a basic attack while able to act: 40% (L4) Dodge
//        (the whole attack: damage, debuffs, controls); dodged => +100% crit RES (L5) for 2 turns.
//        欺软怕硬: his damage (bombs included) ignores 300 DEF of a unit with less ATK than his; any other unit: -80% crit.
//   风车·雷火弹 (349_03, 3 onibi) · 125% ATK (L4), then all his bombs on the field detonate: 350% ATK (L5) indirect
//        damage each, and the bomb is removed; the target gets a new bomb. Each detonation: +50 ignored DEF, at most +300.
//   AI · KB row (compiled, kept): 349_03 whenever affordable, on an enemy without a bomb. Basic: random enemy (duel note).
// Readings (unverified — listed in the coverage note):
//   · "引爆其余雷火弹" = every bomb of his already on the field, the target's own included (user ruling 2026-12-24): a recast
//     on the last enemy detonates its bomb, then attaches a new one. Only his own bombs.
//   · "上限300点" limits the added part: 300 + 300 = 600 ignored DEF at most. The gain comes from the bomb (kept while the
//     passive is sealed); the ignoring itself is the passive's.
//   · "反之" includes equal ATK. Live ATK is compared. -80% crit = 80 percentage points of crit, on his skills and bombs;
//     the DEF ignore covers all his normal and indirect damage.
//   · Indirect damage always crits when the DEF left after ignoring is 0 (betting-pierce.ts, user ruling).
//   · The bomb is a general mark: no effect RES contest, no dispel, no duration; it goes with its bearer's defeat.
//   · One dodge roll per attacker action. SPD and crit RES are dispellable buffs; a new one refreshes the turns.
// Not modelled: nothing duel-relevant.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { DamageResult } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, ensureGlobalHandler, foeUnits, isSummonUnit, markDef, noteValue, passiveSuppressed, PERSIST,
  registerOwnerHandler, setNote, setStackedStatus, skillById, STATUS_TICK_TAG, targetableFoes, untargetableInBetting, isVictim
} from "./betting-shared.ts";
import { countedDef, registerPierce, setCountedDef } from "./betting-pierce.ts";
import { currentSkillOf, inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const FUURI = Object.freeze({
  hit: 125, bomb: 350, spd: 30, spdTurns: 1, dodge: 0.4, critRes: 1, critResTurns: 2,
  ignore: 300, ignorePerBomb: 50, ignoreExtraCap: 300, critCut: 0.8,
});
export const HASTE_ID = "bet:3491_1", BOMB_ID = "bet:3495_1", CRIT_RES_ID = "bet:349_critRes", DODGE_ID = "bet:349_dodge";
export const BOMB_TAG = STATUS_TICK_TAG + "349:bomb";
const BASIC_ID = "349_01", PASSIVE_ID = "349_02", WINDMILL_ID = "349_03";
const PASSIVE = "残影·替身术", BULLY = "欺软怕硬", BOMB = "雷火弹";
const N_EXTRA = "349:ignoreExtra=", CRIT_CUT_SOURCE = "betting:349:critCut";

const hasteDef = () => markDef({ id: HASTE_ID, name: "奔袭", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】提升30点速度。" }, StatusBook);
const critResDef = () => markDef({ id: CRIT_RES_ID, name: "暴击抵抗提升", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "残影·替身术：闪避成功，提升自身100%暴击抵抗，持续2回合。" }, StatusBook);
const bombDef = () => markDef({ id: BOMB_ID, name: BOMB, category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】爆炸后造成间接伤害，引爆后移除。" }, StatusBook);
const dodgeDef = () => markDef({ id: DODGE_ID, name: "闪避", category: StatusCategory.BUFF_STATE,
  immuneTo: ["CONTROL", "DEBUFF"], desc: "残影·替身术闪避了这次普攻（伤害与附带的减益、控制）。" }, StatusBook);

export const isFuuri = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE_ID) && !!skillById(e, WINDMILL_ID);
export const hasBombOf = (v: Entity, f: Entity): boolean => v.statuses.some(s => s.def.id === BOMB_ID && s.sourceId === f.id);
/** DEF he ignores against a weaker unit: 300, +50 per detonation (at most +300). */
export const ignoredDefOf = (f: Entity): number => FUURI.ignore + Number(noteValue(f, N_EXTRA) ?? 0);
const isWeaker = (v: Entity, f: Entity): boolean => v.prop("atk") < f.prop("atk");

/** Battle of each installed Fuuri (the target hook has no battle argument). */
const BATTLE_OF = new WeakMap<Entity, any>();
/** Dodge roll of the running action, per "bearer:attacker". */
const ROLLS = new WeakMap<object, Map<string, boolean>>();
const rollsOf = (battle: any): Map<string, boolean> => {
  const known = ROLLS.get(battle);
  if (known) return known;
  const fresh = new Map<string, boolean>();
  ROLLS.set(battle, fresh);
  return fresh;
};

function gainBuff(battle: any, f: Entity, def: StatusDef, turns: number, prop: string, value: number, skill: string): void {
  const duration = turns + (inOwnTurn(battle, f) ? 1 : 0);
  setStackedStatus(f, def, 1, 1, f.id, [{ prop, value, mode: "FIXED" }], duration);
  battle.trace.push({ t: "STATUS_APPLY", src: f.id, dst: f.id, status: def.id, name: def.name, category: def.category, duration, ref: def.id, known: true, skill });
}

// ───────────────────────── damage ─────────────────────────

/**
 * One damage of his skills. The -80% crit against a unit that is not weaker only covers this damage: the kernel reads the
 * crit rate before its first await, so the modifier is taken back as soon as the call returns its promise.
 */
function strike(battle: any, f: Entity, v: Entity, ratio: number, type: DamageType, skillTag?: string): Promise<DamageResult> {
  const cut = !passiveSuppressed(f) && !isWeaker(v, f);
  if (cut) f.addModifier({ prop: "cri", value: -FUURI.critCut, mode: "FIXED", source: CRIT_CUT_SOURCE });
  try {
    return dealDamage(battle, { source: f, target: v, base: f.prop("atk") * ratio / 100, rate: 1, type, skillTag });
  } finally {
    if (cut) f.removeModifiersBySource(CRIT_CUT_SOURCE);
  }
}

/** 欺软怕硬: DEF ignored on a weaker unit. */
function onBeforeDamage(ctx: any): void {
  const f: Entity | undefined = ctx?.input?.source, v: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!bettingActive() || !f || !v || !res || f.teamId === v.teamId || !isFuuri(f) || passiveSuppressed(f) || !isWeaker(v, f)) return;
  if (res.type !== DamageType.NORMAL && res.type !== DamageType.INDIRECT) return;
  const old = Number(res.defenseMultiplier);
  if (!(old > 0) || !(old < 1)) return;
  // Start from the DEF still counted, so that it adds up with another "ignores DEF" effect.
  setCountedDef(ctx, countedDef(res) - ignoredDefOf(f));
}

/** Detonates all his bombs, the one already on the target included. */
async function detonateBombs(battle: any, f: Entity, name: string): Promise<void> {
  const bearers = foeUnits(battle, f).filter(v => hasBombOf(v, f) && !untargetableInBetting(v));
  for (const v of bearers) {
    const bomb = v.statuses.find(s => s.def.id === BOMB_ID && s.sourceId === f.id);
    if (!f.alive || !v.alive || !bomb) continue;
    v.expireStatus(bomb);
    battle.trace.push({ t: "STATUS_EXPIRE", id: v.id, status: BOMB_ID, name: BOMB, reason: "DETONATED" });
    battle.queueEvent(EV.STATUS_EXPIRE, { battle, entity: v, status: BOMB_ID, name: BOMB, reason: "DETONATED" }, v.id, v.teamId);
    await battle.withinResolution({ id: "HIT:" + name + "#bomb" + v.id, type: "HIT" }, () => strike(battle, f, v, FUURI.bomb, DamageType.INDIRECT, BOMB_TAG));
    const extra = Math.min(FUURI.ignoreExtraCap, Number(noteValue(f, N_EXTRA) ?? 0) + FUURI.ignorePerBomb);
    setNote(f, N_EXTRA, extra);
    battle.trace.push({ t: "PASSIVE_PROC", actor: f.id, skill: BULLY, target: v.id, effect: "引爆" + BOMB + "：忽略防御 " + (FUURI.ignore + extra) });
  }
}

function attachBomb(battle: any, f: Entity, v: Entity, name: string): void {
  if (!v.alive || v.hpZero || hasBombOf(v, f)) return;
  const def = bombDef();
  v.addStatus(def, f.id, 1, PERSIST, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: f.id, dst: v.id, status: def.id, name: def.name, category: def.category, duration: PERSIST, ref: "buff_3495_1", known: true, skill: name });
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || (x?.id !== BASIC_ID && x?.id !== WINDMILL_ID)) return null;
  const name = String(x.name);
  return {
    kind: "FUURI349",
    run: async (battle, f, hurt, primary) => {
      const v = primary?.alive && isVictim(f, primary) ? primary : targetableFoes(battle, f)[0];
      if (!v || !f.alive) return;
      if (!hurt.includes(v)) hurt.push(v);
      await battle.withinResolution({ id: "HIT:" + name + "#1", type: "HIT" }, () => strike(battle, f, v, FUURI.hit, DamageType.NORMAL));
      if (x.id !== WINDMILL_ID || !f.alive) return;
      await detonateBombs(battle, f, name);
      if (f.alive) attachBomb(battle, f, v, name);
    },
  };
}

function afterCast(battle: any, f: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== BASIC_ID || !isFuuri(f)) return false;
  if (f.alive) gainBuff(battle, f, hasteDef(), FUURI.spdTurns, "spd", FUURI.spd, String(x.name));
  return true;
}

// ───────────────────────── dodge ─────────────────────────

function dodgeCheck(battle: any, f: Entity, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source;
  if (ctx?.input?.target?.id !== f.id || !src || src.teamId === f.teamId || currentSkillOf(battle, src)?.cost !== 0) return;
  const rolls = rollsOf(battle), key = f.id + ":" + src.id;
  if (!rolls.has(key)) {
    let dodged = false;
    if (!isActionPrevented(f.statusDefs())) {
      battle.rng.expect("fuuri_dodge:" + src.id);
      dodged = battle.rng.testHit(FUURI.dodge);
    }
    rolls.set(key, dodged);
    if (dodged) {
      f.addStatus(dodgeDef(), src.id, 1, PERSIST, [], 1);
      battle.trace.push({ t: "DODGE", id: f.id, src: src.id, skill: PASSIVE });
      gainBuff(battle, f, critResDef(), FUURI.critResTurns, "critRes", FUURI.critRes, PASSIVE);
    }
  }
  if (rolls.get(key)) ctx.cancelled = true;
}

/** The attacker's action is over: its dodge rolls and the debuff immunity of the dodged attack end. */
function endDodge(battle: any, units: Entity[], ctx: any): void {
  const a: Entity | undefined = ctx?.actor;
  if (!a) return;
  for (const f of units) {
    rollsOf(battle).delete(f.id + ":" + a.id);
    for (const st of f.statuses.filter(s => s.def.id === DODGE_ID && s.sourceId === a.id)) f.expireStatus(st);
  }
}

// ───────────────────────── AI and installation ─────────────────────────

/** Duel note: the basic attack picks a random enemy (349_03 keeps the compiled KB rule). */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== BASIC_ID || !cands.length || !isFuuri(self)) return null;
  const battle = BATTLE_OF.get(self);
  if (!battle) return null;
  battle.rng.expect("fuuri_basic_target");
  return { target: cands.length === 1 ? cands[0] : battle.rng.pick(cands), rule: "风狸: 普攻随机 (duel note)" };
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isFuuri);
  if (!units.length) return [];
  installTurnTracker(battle);
  registerPierce(battle, "betting:349:pierce", onBeforeDamage);
  ensureGlobalHandler(battle, "betting:349:action-end", EV.ACTION_END, (ctx: any) => endDodge(battle, units, ctx));
  return units.map(f => {
    BATTLE_OF.set(f, battle);
    registerOwnerHandler(battle, "betting:349:dodge:" + f.id, f.id, EV.BEFORE_DAMAGE, (ctx: any) => dodgeCheck(battle, f, ctx), "ALL");
    return { entityId: f.id, mechanic: "龙卷·手里剑 125% + 30 SPD 1 turn · 残影·替身术 40% dodge of basic attacks (+100% crit RES 2 turns), ignores 300 DEF of units with less ATK, -80% crit on the others · 风车·雷火弹 125%, bombs on the other enemies detonate (350% indirect, +50 ignored DEF each, max +300), bomb on the target" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "349_01": { note: "龙卷·手里剑: +30 SPD runs in betting-fuuri349.ts (the compiled 1-turn buff ended with the casting turn)", patch: { statusRefConditionOnly: [0] } },
    "349_03": { note: "风车·雷火弹: hit, detonation and bomb run in betting-fuuri349.ts (compiled: 350% on the attacked target every cast, inert bomb)", patch: { statusRefConditionOnly: [0, 1] } },
  }),
  damageHook,
  afterCast,
  target,
  install,
};
