// compile/betting-kujira.ts — 久次良 (SR 332, Global "Bake-kujira") at max skill level. MAX mode only (match 13).
//
// Sources: data/kb/shikigami.json 332_01..332_03, tips_3320 骨盾 ("减少单个回合内40%受到的暴击伤害，受到暴击伤害后，于回合结束
// 时消失"), tips_18 真实伤害, tips_9 协战, tips_22 双重暴击 ("暴击时，暴击伤害会结算两次"); vdlonmyoji hero/332.json (user-trusted)
// for the Offense-stance skills 3324 / 3325 / 3326, which the KB lacks; data/kb/ai.json row 332 ("3技能"); data/kb/en-text.json (Global, same meaning). Before this
// module 鲸骨·驻 dealt 80% + a mis-based 10% ATK, 骨盾 / 以守为攻 / the 鱼鳞之备 aura never ran and the stance never changed.
//   骨盾 (tips_3320) · −40% crit damage taken; after taking crit damage it disappears at the end of that turn.
//   Defense stance (start):
//   鲸骨·驻 (332_01) · on his own turn, before attacking: 骨盾 to every ally; then 100% ATK (L5). If every ally already had
//        骨盾 when it was applied: + true damage 10% of the target's max HP (cap 120% of his ATK).
//   以守为攻 (332_02, passive, unique) · an ally without 骨盾 takes non-conducted damage from an enemy ⇒ that ally gets 骨盾 and
//        he counterattacks the source; one per turn.
//   鱼鳞之备 (332_03, passive part, unique) · all allies +20% effect RES, +20% DEF (L2/L3); after each ally's turn: 80% to
//        gain 骨盾 — if it already has one, it heals 15% of its lost HP instead (cap 120% of his ATK).
//   鱼鳞之备 (332_03, 3, cast) · switch to Offense stance; every ally +30% bar (L4), himself +60% (L5).
//   Offense stance (the three skills are replaced, the Defense passive and aura are off):
//   鲸骨·开 (3324) · 100% ATK (L5); a crit is always a Double Crit (L5).
//   协同作战 (3325, passive) · 30% to assist: an ally uses its normal attack on an enemy in its own turn ⇒ he uses 鲸骨·开 on
//        the same target.
//   方圆之备 (3326, passive part, unique) · all allies +30 SPD (L3), +30% crit damage (L5).
//   方圆之备 (3326, 3, cast) · switch to Defense stance; every ally gets an undispellable shield of 108% of his ATK (L4),
//        at most 100% of the ally's max HP, for 2 turns.
//   AI (KB) · "3技能" every turn (the generic KB rule already does this: 鱼鳞之备 / 方圆之备 whenever affordable) — not
//        hand-written. So he alternates stances whenever the team has 3 onibi for him.
// Readings (unverified — noted in the report):
//   · "一回合" for the passive = one battle turn (battle.turn): the first unmarked ally hit in a turn gets the mark and
//     the counter, later ones in the same turn get nothing. Counter = Battle.counterAttack (no chain, not when he cannot
//     act); untargetable sources are not countered; status ticks / soul / reflected damage are not "受到伤害" attacks.
//   · Turn-end rule: the 80% roll comes first; on success an ally that already has 骨盾 heals instead of gaining it.
//     The alternative (already marked ⇒ always heal, no roll) heals a bit more.
//   · 骨盾 never expires on its own (no duration in the text); it is not dispellable (special mechanic).
//   · The auras follow him: removed when he dies or changes stance.
//   · Double Crit = the crit damage multiplier applies twice (150% ⇒ × 2.25).
//   · Assist: allied shikigami's normal attacks in real turns only (not their counters / assists, not summons), target
//     still alive, he is able to act.
//   · The 方圆之备 shield lasts 2 turn ends of its bearer (+1 on himself: cast in his own turn); a new one replaces the old.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, PERSIST, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, noteValue, setNote,
  shiftBar, untargetableInBetting, STATUS_TICK_TAG, passiveSuppressed, grantTimedShield, ensureShieldTicker, isVictim
} from "./betting-shared.ts";
import { inOwnTurn } from "./betting-scope.ts";
import { castRecordOf } from "./cast-record.ts";

export const KUJIRA = Object.freeze({
  basicRatio: 100, trueHpRatio: 0.1, trueCapAtk: 1.2, critCut: 0.4, auraRes: 0.2, auraDef: 0.2, markChance: 0.8,
  healLost: 0.15, healCapAtk: 1.2, allyBar: 0.3, selfBar: 0.6,
  assist: 0.3, offSpd: 30, offCrid: 0.3, shieldAtk: 1.08, shieldCapHp: 1, shieldTurns: 2,
});
export const BONE_ID = "3320_bone", AURA_ID = "332_scale_aura", OFFENSE_AURA_ID = "332_offense_aura";
export const SHIELD_TAG = "332fangyuan";
const N_STANCE = "kuj332:stance=", N_COUNTER = "kuj332:counter=", N_CRIT = "kuj332:crit-hit";

const boneDef = () => markDef({ id: BONE_ID, name: "骨盾", category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL", dispellable: false, removable: false,
  desc: "久次良的特殊机制，减少单个回合内40%受到的暴击伤害，受到暴击伤害后，于回合结束时消失。" }, StatusBook);
const auraDef = () => markDef({ id: AURA_ID, name: "鱼鳞之备·守备", category: StatusCategory.BUFF_STATE, durationPolicy: "GLOBAL", dispellable: false, removable: false,
  desc: "守备姿态下，友方全体提升20%效果抵抗，20%防御。" }, StatusBook);
const offenseAuraDef = () => markDef({ id: OFFENSE_AURA_ID, name: "方圆之备·进攻", category: StatusCategory.BUFF_STATE, durationPolicy: "GLOBAL", dispellable: false, removable: false,
  desc: "进攻姿态下，友方全体提升30点速度，30%暴击伤害。" }, StatusBook);

export const isKujira = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "332_02") && !!skillById(e, "332_03");
export const stanceOf = (e: Entity): "DEFENSE" | "OFFENSE" => (noteValue(e, N_STANCE) === "OFFENSE" ? "OFFENSE" : "DEFENSE");
const defenseOn = (k: Entity): boolean => k.alive && stanceOf(k) === "DEFENSE";
const offenseOn = (k: Entity): boolean => k.alive && stanceOf(k) === "OFFENSE";
export const hasBone = (e: Entity): boolean => e.statuses.some(s => s.def.id === BONE_ID);
const allies = (battle: any, k: Entity): Entity[] => battle.teams[k.teamId].aliveMembers() as Entity[];

/** 骨盾 on `a` (no-op when it already has one). Returns true when newly applied. */
export function giveBone(battle: any, k: Entity, a: Entity, skill: string): boolean {
  if (!a?.alive || hasBone(a)) return false;
  const r = a.addStatus(boneDef(), k.id, 1, PERSIST, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: a.id, status: BONE_ID, name: "骨盾", category: StatusCategory.COMMON_MARK, duration: null, ref: "tips_3320", known: true, tag: (r as any)?.tag ?? null, skill });
  return true;
}

/** The aura of the current stance on every living ally (idempotent), the other one removed; both gone when he dies / is sealed. */
export function syncAura(battle: any, k: Entity): void {
  const sealed = passiveSuppressed(k);
  const auras = [
    { on: defenseOn(k) && !sealed, def: auraDef(), effects: [{ prop: "efr", value: KUJIRA.auraRes, mode: "FIXED" as const }, { prop: "def", value: KUJIRA.auraDef, mode: "ADD_RATE" as const }] },
    { on: offenseOn(k) && !sealed, def: offenseAuraDef(), effects: [{ prop: "spd", value: KUJIRA.offSpd, mode: "FIXED" as const }, { prop: "crid", value: KUJIRA.offCrid, mode: "FIXED" as const }] },
  ];
  for (const a of battle.teams[k.teamId].members as Entity[]) {
    for (const { on, def, effects } of auras) {
      const st = a.statuses.find(s => s.def.id === def.id && s.sourceId === k.id);
      if (on && a.alive && !st) a.addStatus(def, k.id, 1, PERSIST, effects, 1);
      if ((!on || !a.alive) && st) a.expireStatus(st);
    }
  }
}

export function setStance(battle: any, k: Entity, stance: "DEFENSE" | "OFFENSE", skill: string): void {
  if (stanceOf(k) === stance) return;
  setNote(k, N_STANCE, stance);
  battle.trace.push({ t: "FORM_CHANGE", id: k.id, form: stance === "OFFENSE" ? "进攻姿态" : "守备姿态", skill });
  syncAura(battle, k);
}

/** Units whose running hit is 鲸骨·开 (transient): its crit is a Double Crit. */
const openStrike = new WeakSet<object>();

/** 鲸骨·驻 (Defense) / 鲸骨·开 (Offense: Double Crit). */
function whaleboneHook(x: any): Hook | null {
  if (x?.id !== "332_01") return null;
  return {
    kind: "WHALEBONE",
    run: async (battle, k, hurt, primary) => {
      const t = primary?.alive && isVictim(k, primary) ? primary : battle.enemiesOf(k.teamId).find((v: Entity) => v.alive);
      if (!t) return;
      let bonus = false;
      if (isKujira(k) && defenseOn(k) && inOwnTurn(battle, k)) {
        const team = allies(battle, k);
        bonus = team.length > 0 && team.every(hasBone);
        for (const a of team) giveBone(battle, k, a, x.name);
      }
      hurt.push(t);
      await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, async () => {
        if (isKujira(k) && offenseOn(k)) {
          battle.trace.push({ t: "SKILL_FORM", actor: k.id, skill: x.name, as: "鲸骨·开", strikes: 1, ratio: KUJIRA.basicRatio });
          openStrike.add(k);
        }
        try { await battle.damage(k, t, k.prop("atk") * KUJIRA.basicRatio / 100, DamageType.NORMAL, 1, x.lifesteal ?? null); }
        finally { openStrike.delete(k); }
        if (bonus && t.alive) {
          const amt = Math.min(t.maxHp * KUJIRA.trueHpRatio, k.prop("atk") * KUJIRA.trueCapAtk);
          battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: x.name, effect: "友方全体均已拥有骨盾：额外真实伤害", target: t.id });
          await battle.damage(k, t, amt, DamageType.TRUE, 1, null);
        }
      });
    },
  };
}

/** 方圆之备 shield on every ally: 108% of his ATK, at most the ally's max HP, 2 turns, undispellable. */
function grantFormationShields(battle: any, k: Entity): void {
  for (const a of allies(battle, k)) {
    for (const sh of (a.shields ?? []) as any[]) if (!sh.broken && sh.sourceId === k.id && String(sh.id).includes(SHIELD_TAG)) sh.broken = true;
    grantTimedShield(battle, k, a, Math.min(k.prop("atk") * KUJIRA.shieldAtk, a.maxHp * KUJIRA.shieldCapHp), KUJIRA.shieldTurns + (inOwnTurn(battle, a) ? 1 : 0),
      { tag: SHIELD_TAG, skill: "方圆之备", reason: "CAST", base: "atk", ratio: KUJIRA.shieldAtk * 100, dispellable: false });
  }
}

/** 协同作战: 30% to join an ally's normal attack with 鲸骨·开 on the same target. */
async function assist(battle: any, k: Entity, ctx: any): Promise<void> {
  const { actor, skill, target, type } = ctx ?? {};
  if (!offenseOn(k) || !actor || actor.id === k.id || actor.teamId !== k.teamId || isSummonUnit(actor)) return;
  if (type !== TurnType.NORMAL && type !== TurnType.NEW_TURN) return;
  if (!target?.alive || target.teamId === k.teamId || untargetableInBetting(target) || isActionPrevented(k.statusDefs())) return;
  if (!/_01s?$/.test(String(skill?.ir?.id ?? "")) && !castRecordOf(actor, skill?.name)?.fellBack) return;
  const basic = skillById(k, "332_01");
  if (!basic) return;
  battle.rng.expect("kujira332_assist");
  if (!battle.rng.testHit(KUJIRA.assist)) return;
  battle.trace.push({ t: "ASSIST", actor: k.id, ally: actor.id, target: target.id, skill: "协同作战", chance: KUJIRA.assist });
  await battle.runPseudoTurn(k, TurnType.PSEUDO_TURN, { skill: basic, target });
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || x?.id !== "332_03" || !isKujira(self)) return false;
  if (stanceOf(self) === "OFFENSE") {   // 方圆之备: back to Defense stance + shields
    setStance(battle, self, "DEFENSE", "方圆之备");
    grantFormationShields(battle, self);
    return true;
  }
  setStance(battle, self, "OFFENSE", x.name);
  for (const a of allies(battle, self)) shiftBar(battle, a, a.id === self.id ? KUJIRA.selfBar : KUJIRA.allyBar, x.name);
  return true;
}

/** 以守为攻: an unmarked ally takes enemy damage ⇒ mark + counter, once per turn. */
async function onAllyHit(battle: any, k: Entity, ctx: any): Promise<void> {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target;
  if (!src || !dst?.alive || !defenseOn(k) || src.teamId === k.teamId || dst.teamId !== k.teamId) return;
  const t = ctx?.result?.type ?? ctx?.input?.type;
  const tag = String(ctx.input.skillTag ?? "");
  if (t === DamageType.CONDUCTION || tag.startsWith("soul:") || tag.startsWith("reflect:") || tag.startsWith(STATUS_TICK_TAG)) return;
  if (hasBone(dst)) return;
  if (noteValue(k, N_COUNTER) === String(battle.turn)) return;
  setNote(k, N_COUNTER, battle.turn);
  giveBone(battle, k, dst, "以守为攻");
  if (!src.alive || untargetableInBetting(src) || isActionPrevented(k.statusDefs())) return;
  await battle.counterAttack(k, src.id);
}

async function allyTurnEnd(battle: any, k: Entity, a: Entity): Promise<void> {
  if (!defenseOn(k) || !a?.alive || a.teamId !== k.teamId || isSummonUnit(a)) return;
  battle.rng.expect("kujira332_mark");
  if (!battle.rng.testHit(KUJIRA.markChance)) return;
  if (!hasBone(a)) { giveBone(battle, k, a, "鱼鳞之备"); return; }
  const lost = Math.max(0, a.maxHp - a.hp);
  const amt = Math.min(lost * KUJIRA.healLost, k.prop("atk") * KUJIRA.healCapAtk);
  if (amt > 0) await battle.heal(k, a, amt, { crit: false });
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isKujira);
  if (!units.length) return out;
  ensureShieldTicker(battle);
  // 鲸骨·开 L5: Double Crit = the crit multiplier once more.
  ensureGlobalHandler(battle, "betting:332:double-crit", EV.BEFORE_DAMAGE, (ctx: any) => {
    const src: Entity | undefined = ctx?.input?.source, res = ctx?.result;
    if (!src || !openStrike.has(src) || !res?.isCrit || res.type !== DamageType.NORMAL) return;
    res.final *= res.critMultiplier;
    battle.trace.push({ t: "PASSIVE_PROC", actor: src.id, skill: "鲸骨·开", effect: "双重暴击", target: ctx.input.target?.id ?? null });
  });
  // 骨盾: −40% crit damage; a crit-hit bearer loses it at the end of the turn.
  ensureGlobalHandler(battle, "betting:332:bone", EV.BEFORE_DAMAGE, (ctx: any) => {
    const dst: Entity | undefined = ctx?.input?.target, res = ctx?.result;
    if (!dst?.alive || !res?.isCrit || !hasBone(dst) || !(Number(res.final ?? 0) > 0)) return;
    res.final *= 1 - KUJIRA.critCut;
    if (!dst.notes.includes(N_CRIT)) dst.notes.push(N_CRIT);
  });
  ensureGlobalHandler(battle, "betting:332:bone-expire", EV.TURN_END, () => {
    for (const e of battle.allEntities() as Entity[]) {
      if (!e.notes?.includes(N_CRIT)) continue;
      e.notes = e.notes.filter(n => n !== N_CRIT);
      const st = e.statuses.find(s => s.def.id === BONE_ID);
      if (st && e.expireStatus(st)) battle.trace.push({ t: "STATUS_EXPIRE", id: e.id, status: BONE_ID, name: "骨盾", reason: "CRIT_TAKEN" });
    }
  });
  for (const k of units) {
    const reg = (code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL" = "ALL", passive = true) =>
      registerOwnerHandler(battle, "betting:332:" + code + ":" + k.id, k.id, code, fn, range, { passive });
    syncAura(battle, k);
    reg(EV.AFTER_DAMAGE, (ctx: any) => onAllyHit(battle, k, ctx));
    reg(EV.TURN_END, async (ctx: any) => {
      if (ctx?.type && ctx.type !== "NORMAL" && ctx.type !== "NEW_TURN") return;
      await allyTurnEnd(battle, k, ctx?.actor);
    });
    reg(EV.SKILL_END, (ctx: any) => assist(battle, k, ctx));
    // The auras leave with him (death) and follows seals; checked again at every turn start.
    ensureGlobalHandler(battle, "betting:332:aura:" + k.id, EV.TURN_START, () => syncAura(battle, k));
    ensureGlobalHandler(battle, "betting:332:aura-death:" + k.id, EV.DEATH, () => syncAura(battle, k));
    out.push({ entityId: k.id, mechanic: "骨盾 (−40% crit damage) · 鲸骨·驻 (marks, true-damage bonus) · 以守为攻 (mark + counter, 1/turn) · 鱼鳞之备 (aura +20% RES/DEF, turn-end 80% mark / heal; cast: Offense stance, +30%/+60% bar) · Offense stance: 鲸骨·开 (Double Crit), 协同作战 (30% assist), 方圆之备 (+30 SPD, +30% crit damage; cast: Defense stance + 108% ATK shield)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "332_01": { note: "鲸骨·驻: an enemy target; marks, the true-damage bonus and the Offense-stance hit are run by betting-kujira.ts", patch: { targeting: ["敌方目标"] } },
    "332_03": { note: "鱼鳞之备: stance switch and the +30% / +60% bar are run by betting-kujira.ts", patch: { timeline: [] } },
  }),
  damageHook: (x: any) => (bettingActive() ? whaleboneHook(x) : null),
  afterCast,
  install,
};
