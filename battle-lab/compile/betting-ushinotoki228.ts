// compile/betting-ushinotoki228.ts — 丑时之女 (R 228, Global "Ushi no Toki") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 228_01..228_03 (+ upgrade lines), buff 2282_1 咒火 (Cursed Fire), tips_2 基础概率,
// tips_12 传导伤害; data/kb/ai.json row 228 and the "追草人" (goes for the straw doll) notes of 389 / 584 / 592 / 608; duel
// notes; vdlonmyoji hero/228.json (awakening = doll DEF 80% -> 50%, the KB already has 50%; no extra sub-skills).
// Doll behaviour the skill text leaves out, from player guides on news.17173.com (2016-10 .. 2017-06, old):
//   [A] z/yys/content/10282016/150835368.shtml · [B] content/11092016/155127911_all.shtml · [C] z/yys/content/06112017/173226652.shtml
//   the doll is a unit of the ENEMY side, hit by her side's attacks; it has an action bar and its statuses tick on it [A]; it
//   takes the enemy side's only summon slot [A]; damage beyond its HP is conducted in full [A][B] (NOT kept: user ruling 2026-12-24,
//   the linked target takes at most the HP the doll had left); the conducted damage ignores
//   DEF [B], is not raised by her passive [A], cannot crit [B][C] and counts as hers [C]; Cursed Fire can land on the doll and is
//   refreshed, never stacked [A].
//   咒锥 Curse Awl (228_01) · 125% ATK (L5), KB target rule (below 20% HP first): compiled, kept.
//   咒火 Cursed Fire (228_02, passive, sealed by passive suppression) · at the end of her action 40% base chance (L5, effect
//        hit vs effect RES) on a random enemy: +15% damage taken (L4) for 2 bearer turns.
//   草人替身 Straw Doll Substitute (228_03, 2 onibi) · a Straw Doll linked to the target: 30% of its max HP (L5), 50% of its
//        DEF. Each damage the doll takes deals the same amount to the linked target as conduction damage. 3 turns.
//   AI · 228_03 whenever castable (compiled) on the enemy with the highest current HP (the KB wording "生命值最高的单位" is not in
//        the compiler's dictionary: hand-written target). Units of her side whose KB row says 追草人 aim their skill 3 at the doll.
// Readings (unverified — listed in the coverage note):
//   · The 3 turns are the doll's own turns; its speed (written nowhere) = the linked target's panel speed, bar from 0.
//   · The enemy summon slot is taken (a doll or another summon is there) ⇒ the skill cannot be used, she uses the basic.
//   · The doll disappears when the linked target is defeated; it stays when Ushi no Toki is defeated.
//   · "Equal amount": attacker bonuses, endgame multiplier and damage-taken modifiers are not applied a second time.
//   · Cursed Fire at the end of her own turns only, not after counters / assists.
// Not modelled: her own damage souls on the conducted damage (claimed by [A][B][C]; tips_12 / the engine: conduction triggers no souls).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import { envDamageMultiplier } from "../kernel/environment.ts";
import { removeSummon } from "../kernel/summon.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, applyContested,
  targetableFoes, entityById, noteValue, setNote, isVictim
} from "./betting-shared.ts";

export const USHI228 = Object.freeze({ fireChance: 0.4, fireTaken: 0.15, fireTurns: 2, dollHp: 0.3, dollDef: 0.5, dollTurns: 3 });
export const FIRE_ID = "bet:2282_1", CONDUCT_TAG = "conduct:228";
const N_OWNER = "ushi228:doll-of=", N_LINK = "ushi228:link=", N_TURNS = "ushi228:turns=";
/** KB AI rows with the note 追草人: the skill 3 of these units goes for the straw doll. */
const DOLL_CHASERS: ReadonlySet<string> = new Set(["389_03", "584_03", "592_03", "608_03"]);

const fireDef = () => markDef({ id: FIRE_ID, name: "咒火", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】15%易伤。（丑时之女·咒火）" }, StatusBook);

export const isUshi = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "228_02") && !!skillById(e, "228_03");
export const isDoll = (e: Entity): boolean => isSummonUnit(e) && noteValue(e, N_LINK) !== null;
export const linkedOf = (battle: any, doll: Entity): Entity | null => entityById(battle, Number(noteValue(doll, N_LINK)));
const ownerOf = (battle: any, doll: Entity): Entity | null => entityById(battle, Number(noteValue(doll, N_OWNER)));
export const dollTurnsLeft = (doll: Entity): number => Number(noteValue(doll, N_TURNS) ?? 0);
const isOwnTurn = (ctx: any): boolean => ctx?.type === TurnType.NORMAL || ctx?.type === TurnType.NEW_TURN;
const isOffField = (e: Entity): boolean => (e.notes ?? []).some(n => n.startsWith("offField:form:"));

/** The summon slot of the enemy side is taken. */
function enemySlotFull(battle: any, u: Entity): boolean {
  const team = battle.teams[1 - u.teamId];
  return (team.summons ?? []).filter((s: Entity) => s.alive && s.caps.occupiesSummonSlot).length >= (team.summonSlots ?? 1);
}
const highestHp = (units: Entity[]): Entity | null =>
  units.filter(v => v.alive && !isDoll(v)).reduce<Entity | null>((best, v) => (!best || v.hp > best.hp ? v : best), null);

// ───────────────────────── Straw Doll ─────────────────────────

/** Puts a Straw Doll linked to `v` on the enemy side. */
export function summonDoll(battle: any, u: Entity, v: Entity): Entity | null {
  // addSummon reads the panel and the side of its "owner": a template on the enemy side, numbers from the linked target.
  const template: any = { id: u.id, teamId: v.teamId, base: { atk: 0, hp: v.maxHp, def: v.base.def ?? 0, spd: v.base.spd ?? 100 } };
  const doll: Entity | null = battle.addSummon(template, {
    tipsId: "228_doll", name: "诅咒草人", hp: { prop: "hp", ratio: USHI228.dollHp }, inheritInitialStats: false,
    noAction: false, suppressSoul: true, suppressPassive: true, immuneTo: [], inherit: [{ prop: "def", ratio: USHI228.dollDef }],
    spdBonus: 0, onDefeatRevive: null, victoryRule: null, oncePerTarget: false, maxEntries: null,
    evidence: "228_03：草人继承目标30%（L5）生命、50%防御，存在3回合",
  }, { hasSkills: false });
  if (!doll) return null;
  setNote(doll, N_OWNER, u.id);
  setNote(doll, N_LINK, v.id);
  setNote(doll, N_TURNS, USHI228.dollTurns);
  return doll;
}

/** Product of the modifiers dealDamage applies to `src` hitting `dst`; they are already in the damage the doll took. */
function modifierProduct(battle: any, src: Entity, dst: Entity): number {
  const def = Math.max(0, Number(dst.prop("def") ?? 0));
  return (300 / (300 + def)) * (1 + src.prop("dmgDealtB")) * (1 + dst.prop("dmgTakenB")) * (1 + dst.prop("dmgTakenD"))
    * envDamageMultiplier(battle.environment);
}

/** The doll took damage: the linked target takes what the doll really lost (HP and shield, no overkill). */
async function conduct(battle: any, ctx: any): Promise<void> {
  const doll: Entity | undefined = ctx?.input?.target;
  if (!doll || !isDoll(doll)) return;
  const lost = Number(ctx.result?.applied ?? 0) + Number(ctx.result?.absorbed ?? 0);
  const amount = Math.min(Number(ctx.result?.final ?? 0), lost);
  const v = linkedOf(battle, doll), u = ownerOf(battle, doll);
  if (!(amount > 0) || !u || !v?.alive || v.hpZero || isOffField(v)) return;
  const product = modifierProduct(battle, u, v);
  battle.trace.push({ t: "PASSIVE_PROC", actor: u.id, skill: "草人替身", effect: "草人受到伤害：对被连接目标造成等量传导伤害", target: v.id, doll: doll.id });
  await dealDamage(battle, { source: u, target: v, base: product > 0 ? amount / product : amount, rate: 1, type: DamageType.CONDUCTION, skillTag: CONDUCT_TAG });
}

/** End of the doll's own turn: one of its 3 turns is used. */
async function dollTurnEnd(battle: any, ctx: any): Promise<void> {
  const doll: Entity | undefined = ctx?.actor;
  if (!doll?.alive || !isOwnTurn(ctx) || !isDoll(doll)) return;
  setNote(doll, N_TURNS, dollTurnsLeft(doll) - 1);
  if (dollTurnsLeft(doll) <= 0) await removeSummon(battle, doll, "DOLL_EXPIRED");
}

/** The linked target fell: its doll goes (a doll already at 0 HP is resolving its own death). */
async function linkedDied(battle: any, dead: Entity | undefined): Promise<void> {
  if (!dead?.dead || isSummonUnit(dead) && isDoll(dead)) return;
  const dolls = (battle.teams[dead.teamId]?.summons ?? []).filter((s: Entity) => s.alive && !s.hpZero && isDoll(s) && linkedOf(battle, s)?.id === dead.id);
  for (const doll of dolls) await removeSummon(battle, doll, "DOLL_LINK_DEAD");
}

function afterCast(battle: any, u: Entity, x: any, target?: Entity): boolean {
  if (!bettingActive() || x?.id !== "228_03" || !isUshi(u)) return false;
  const picked = target?.alive && isVictim(u, target) && !isDoll(target) ? target : highestHp(targetableFoes(battle, u));
  if (picked) summonDoll(battle, u, picked);
  return true;
}

function gate(battle: any, u: Entity, sk: any): string | null {
  if (!bettingActive() || (sk?.ir ?? sk)?.id !== "228_03" || !isUshi(u)) return null;
  return enemySlotFull(battle, u) ? "丑时之女: 敌方召唤位已满" : null;
}

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive()) return null;
  if (x?.id === "228_03" && isUshi(self)) {
    const v = highestHp(cands);
    return v ? { target: v, rule: "丑时之女: 优先选择生命值最高的单位 (KB)" } : null;
  }
  if (!DOLL_CHASERS.has(String(x?.id))) return null;
  const doll = cands.find(v => v.alive && v.teamId !== self.teamId && isDoll(v));
  return doll ? { target: doll, rule: "追草人 (KB)" } : null;
}

// ───────────────────────── Cursed Fire ─────────────────────────

async function cursedFire(battle: any, u: Entity): Promise<void> {
  const foes = targetableFoes(battle, u);
  if (!foes.length) return;
  battle.rng.expect("ushi228:fire-target");
  const v: Entity = foes.length === 1 ? foes[0] : battle.rng.pick(foes);
  const hasOwnFire = v.statuses.some(s => s.def.id === FIRE_ID && s.sourceId === u.id);
  await applyContested(battle, u, v, fireDef(), USHI228.fireChance, USHI228.fireTurns,
    hasOwnFire ? [] : [{ prop: "dmgTakenD", value: USHI228.fireTaken, mode: "FIXED" }], { skill: "咒火", ref: "buff_2282_1" });
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isUshi);
  if (!units.length) return [];
  ensureGlobalHandler(battle, "betting:228:conduct", EV.AFTER_DAMAGE, ctx => conduct(battle, ctx));
  ensureGlobalHandler(battle, "betting:228:doll-turn", EV.TURN_END, ctx => dollTurnEnd(battle, ctx));
  ensureGlobalHandler(battle, "betting:228:link-dead", EV.DEATH, ctx => linkedDied(battle, ctx?.target));
  return units.map(u => {
    registerOwnerHandler(battle, "betting:228:fire:" + u.id, u.id, EV.ACTION_END, async (ctx: any) => {
      if (ctx?.actor?.id === u.id && isOwnTurn(ctx) && u.alive) await cursedFire(battle, u);
    });
    return { entityId: u.id, mechanic: "咒火 (action end: 40% base chance, random enemy +15% damage taken, 2 turns) · 草人替身 (Straw Doll on the enemy side: 30% max HP / 50% DEF of the linked target, damage taken conducted 1:1, 3 doll turns)" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "228_02": { note: "咒火: the 40% roll at the end of her action and the 15% vulnerability run in betting-ushinotoki228.ts (the compiled level-1 slot is off)", patch: { statusRefConditionOnly: [0] } },
  }),
  afterCast,
  gate,
  target,
  install,
};
