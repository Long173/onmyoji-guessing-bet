// compile/betting-loongjue573.ts — 龙珏 (SSR 573, Global "Loongjue") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 573_01..573_03 (+ upgrade lines), tips_5731 玄血 (Dark Blood: counts as HP, offsets
// an equal amount of HP gains, damage it takes when attacked counts as ruin damage), tips_5732 形毁伤害 (ruin damage: ignores
// DEF and damage reduction), tips_11 唯一效果; data/kb/en-text.json (same meaning); vdlonmyoji hero/573.json (awakened
// 573_02 = the KB text, nothing missing); data/kb/ai.json row 573. duiyi.json has no AI note for her.
// Before this module: 573_01 (3 x 100%) and 573_03 (588% all, then 3 x 198%) were right; Dark Blood, Dragon Breath, the
// automatic cast and its +50% bar did not exist.
//   龙叱 Dragon Rebuke (573_01) · 3 hits of 100% ATK (L5) — compiled, kept; KB target rule (below 20% HP first) kept.
//   龙息之力 Dragon Breath (573_02, passive sealed by passive suppression; tips_11: one per side) ·
//        damage she deals or takes first turns the normal HP of its target into Dark Blood 1:1 (total HP unchanged); what is
//        left of the hit is lost as ruin damage. After a hit of her skills on a target with only Dark Blood left: ruin
//        damage of 30% of that hit's coefficient (L5's 100% is for monsters only).
//        Dark Blood (note "573:blood=", stays on the unit after she falls): part of the HP; healing / recovery first turns
//        it back into normal HP and only the rest raises HP; damage of any unit that reaches it ignores DEF and
//        damage reduction.
//        Cast (automatic when she has only Dark Blood left, L4): recovers 50% of max HP (L3), turns her Dark Blood into
//        normal HP, dispels 2 random debuffs from the allies, action bar +50% (L2).
//   飞龙行道 Dragon Soars the Way (573_03, 3 onibi) · 588% ATK (L4) to every enemy, then 3 hits of 198% (L5) on the
//        target — compiled, kept.
//   AI   · KB row 573 (573_03 whenever affordable, target: highest HP) compiled correctly, kept; 573_02 is never picked.
// Readings (unverified — listed in the coverage note):
//   · Damage that is not converted (another unit hits a carrier) takes the normal HP first, Dark Blood last.
//   · The recovery runs before the purification, as written, so Dark Blood offsets it: a cast ends at
//     max(current HP, 50% max HP), all of it normal HP.
//   · The automatic cast runs at the end of the running skill / action / turn, not between two hits; it needs her to be able
//     to cast (no hard control, silence or forced basic attack), costs no onibi, is not an action and has no limit.
//   · Only "damage reduction" stored as unit modifiers is ignored; reductions made by event handlers still apply.
//   · Dragon Breath cannot crit (kernel ruin damage); damage of her souls converts HP but does not trigger it; it does
//     not turn against herself when she is the one hit.
// Not modelled: the monster-only coefficient (L5).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, HpMutation } from "../kernel/types.ts";
import { canCastSkill } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { DamageResult } from "../kernel/damage.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, ensureGlobalHandler, isControlDef, isDebuffOrControl, isSummonUnit, noteValue, passiveSuppressed,
  registerOwnerHandler, setNote, shiftBar, skillById,
} from "./betting-shared.ts";

export const LOONGJUE = Object.freeze({ breath: 0.3, recover: 0.5, bar: 0.5, dispels: 2 });
const PASSIVE = "龙息之力";
const N_BLOOD = "573:blood=";
const EPS = 1e-6;

export const isLoongjue = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "573_02") && !!skillById(e, "573_03");

/** tips_11: only the first living Loongjue of a side uses the skill. */
const isActive = (battle: any, l: Entity): boolean => l.alive && !passiveSuppressed(l)
  && (battle.teams[l.teamId].members as Entity[]).find(m => m.alive && isLoongjue(m))?.id === l.id;

// ───────────────────────── Dark Blood ─────────────────────────

/** Dark Blood of `e`: part of its current HP. */
export const bloodOf = (e: Entity): number => Math.min(Math.max(0, e.hp), Number(noteValue(e, N_BLOOD) ?? 0));
export const onlyBlood = (e: Entity): boolean => e.alive && e.hp > 0 && e.hp - bloodOf(e) <= EPS;

function setBlood(battle: any, e: Entity, n: number, reason: string): void {
  const before = bloodOf(e);
  const next = Math.max(0, Math.min(e.hp, n));
  setNote(e, N_BLOOD, next > EPS ? next : null);
  if (Math.abs(next - before) > EPS) {
    battle.trace.push({ t: "DARK_BLOOD", id: e.id, before: GameMath.display(before), after: GameMath.display(next), hp: GameMath.display(e.hp), reason });
  }
}

/** What a landing damage does to HP / Dark Blood. `lost` = damage left after the shields. Exported for the tests. */
export function splitDamage(hp: number, blood: number, lost: number, ruin: number, isConverted: boolean): { hp: number; blood: number; converted: number; dealt: number } {
  const onNormal = Math.min(hp - blood, lost);
  const onBlood = (lost - onNormal) * ruin;
  const nextHp = Math.max(0, hp - onBlood - (isConverted ? 0 : onNormal));
  const nextBlood = Math.max(0, blood + (isConverted ? onNormal : 0) - onBlood);
  return { hp: nextHp, blood: Math.min(nextHp, nextBlood), converted: isConverted ? onNormal : 0, dealt: onNormal + onBlood };
}

interface Landing { result: DamageResult; ruin: number; isConverted: boolean }
const landings = new WeakMap<Entity, Landing[]>();
const shimmed = new WeakSet<Entity>();

/** The damage about to be written to `e` (EV.DAMAGE runs right before mutateHp; nested damage resolves first). */
function takeLanding(e: Entity, amount: number): Landing | null {
  const open = landings.get(e) ?? [];
  const at = open.map(l => l.result.final).lastIndexOf(amount);
  if (at < 0) return null;
  landings.set(e, open.slice(0, at));
  return open[at];
}

/**
 * HP writes of `e` go through Dark Blood. The override sits on the unit's prototype chain, not on the unit: kits that
 * replace mutateHp for one write (251, 312, 568) `delete` it afterwards or call the prototype's version.
 */
function routeHp(battle: any, e: Entity): void {
  if (shimmed.has(e)) return;
  shimmed.add(e);
  const proto = Object.getPrototypeOf(e);
  const layer = Object.create(proto);
  layer.mutateHp = function (this: Entity, kind: HpMutation, amount: number, src: string) {
    const blood = bloodOf(this), hpBefore = this.hp;
    if (kind === HpMutation.HEAL || kind === HpMutation.RECOVER) {
      const offset = this.alive ? Math.min(blood, Math.max(0, amount)) : 0;
      if (offset > 0) setBlood(battle, this, blood - offset, "HEAL_OFFSET");
      return proto.mutateHp.call(this, kind, amount - offset, src);
    }
    if (kind !== HpMutation.DAMAGE) return proto.mutateHp.call(this, kind, amount, src);
    const landing = takeLanding(this, amount);
    const r = proto.mutateHp.call(this, kind, amount, src);
    const lost = r.applied + r.overkill;
    if (!(hpBefore > 0) || !(lost > 0) || (!landing?.isConverted && !(blood > 0))) return r;
    const s = splitDamage(hpBefore, blood, lost, landing?.ruin ?? 1, !!landing?.isConverted);
    this.hp = s.hp;
    this.hpZero = s.hp <= 0;
    setBlood(battle, this, s.blood, s.converted > 0 ? "CONVERTED" : "DAMAGE");
    if (landing) landing.result.final = r.absorbed + s.dealt;
    const applied = s.converted + (hpBefore - s.hp);
    return { ...r, applied, overkill: Math.max(0, s.dealt - applied), hpAfter: s.hp };
  };
  Object.setPrototypeOf(e, layer);
}

/** How much more this damage does on Dark Blood: its DEF multiplier and damage reductions undone. */
function ruinFactor(res: DamageResult, target: Entity): number {
  const undo = (m: number) => (m > 0 && m < 1 ? 1 / m : 1);
  const mods = res.ignoresModifiers ? 1 : undo(1 + target.prop("dmgTakenB")) * undo(1 + target.prop("dmgTakenD"));
  return undo(Number(res.defenseMultiplier)) * mods;
}

function onLanding(battle: any, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target;
  if (!bettingActive() || !dst?.alive || !ctx.result) return;
  const isConverted = [src, dst].some(e => !!e && isLoongjue(e) && isActive(battle, e));
  if (!isConverted && !(bloodOf(dst) > 0)) return;
  routeHp(battle, dst);
  landings.set(dst, [...(landings.get(dst) ?? []), { result: ctx.result, ruin: ruinFactor(ctx.result, dst), isConverted }]);
}

/** Dragon Breath: a hit of her skills left (or found) only Dark Blood on the target. */
async function breath(battle: any, l: Entity, ctx: any): Promise<void> {
  const { source, target, base, rate, type, skillTag } = ctx?.input ?? {};
  if (!bettingActive() || source?.id !== l.id || !target || target.id === l.id || type !== DamageType.NORMAL || skillTag) return;
  if (!isActive(battle, l) || target.hpZero || !onlyBlood(target)) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: l.id, skill: PASSIVE, target: target.id, effect: "目标只剩下玄血：原伤害系数30%的形毁伤害" });
  await dealDamage(battle, { source: l, target, base: base * (rate ?? 1) * LOONGJUE.breath, rate: 1, type: DamageType.FORM_DESTROY, skillTag: PASSIVE });
}

// ───────────────────────── cast ─────────────────────────

/** Dispels up to `n` random debuffs / controls among the living allies. */
function dispelAllies(battle: any, l: Entity, n: number): void {
  for (let i = 0; i < n; i++) {
    const pool = (battle.teams[l.teamId].aliveAll() as Entity[])
      .flatMap(a => a.statuses.filter(s => s.def.dispellable && isDebuffOrControl(s.def)).map(st => ({ a, st })));
    if (!pool.length) return;
    battle.rng.expect("loongjue573:dispel");
    const { a, st } = battle.rng.pick(pool) as (typeof pool)[number];
    if (!a.dispel(st.def.id)) continue;
    const row = { status: st.def.id, name: st.def.name, by: "DISPEL", side: "ALLY", what: isControlDef(st.def) ? "CONTROL" : "DEBUFF", src: l.id, skill: PASSIVE };
    battle.trace.push({ t: "STATUS_REMOVE", id: a.id, ...row });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: a, ...row }, a.id, a.teamId);
  }
}

async function purify(battle: any, l: Entity): Promise<void> {
  await battle.heal(l, l, l.maxHp * LOONGJUE.recover, { recover: true });
  setBlood(battle, l, 0, "PURIFIED");
  dispelAllies(battle, l, LOONGJUE.dispels);
  shiftBar(battle, l, LOONGJUE.bar, PASSIVE);
}

async function autoCast(battle: any, l: Entity): Promise<void> {
  if (!bettingActive() || !onlyBlood(l) || !isActive(battle, l)) return;
  const defs = l.statusDefs();
  if (!canCastSkill(defs) || defs.some(d => d.forcesBasicAttack)) return;
  battle.trace.push({ t: "SUBCAST", actor: l.id, ref: "573_02", skill: PASSIVE, target: l.id, clause: "自身仅剩下玄血时，自动施放" });
  await purify(battle, l);
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || x?.id !== "573_02" || !isLoongjue(self)) return false;
  await purify(battle, self);
  return true;
}

// ───────────────────────── install ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isLoongjue);
  if (!units.length) return [];
  for (const e of entities) routeHp(battle, e);
  ensureGlobalHandler(battle, "betting:573:landing", EV.DAMAGE, ctx => onLanding(battle, ctx));
  for (const l of units) {
    registerOwnerHandler(battle, "betting:573:breath:" + l.id, l.id, EV.AFTER_DAMAGE, ctx => breath(battle, l, ctx), "ALL");
    for (const code of [EV.SKILL_END, EV.ACTION_END, EV.TURN_START, EV.TURN_END]) {
      registerOwnerHandler(battle, "betting:573:auto:" + code + ":" + l.id, l.id, code, () => autoCast(battle, l), "ALL");
    }
  }
  return units.map(l => ({ entityId: l.id, mechanic: "龙息之力: damage dealt / taken converts HP to 玄血 (healing offset, ruin damage) · 30% ruin damage on targets with only 玄血 · auto-cast at only 玄血: recover 50%, purify, dispel 2, bar +50%" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "573_02": { note: "龙息之力: recovery, purification, dispel and +50% bar run in betting-loongjue573.ts (compiled heal / dispel slots removed)", patch: { heal: [], purge: [] } },
  }),
  afterCast,
  install,
};
