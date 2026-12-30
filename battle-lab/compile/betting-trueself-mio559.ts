// compile/betting-trueself-mio559.ts — 本真三尾狐 (SP 559, Global "Trueself Mio") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 559_01..559_03 (+ upgrade lines), buffs 5592_1 灵狐守护 / 5593_1 心焰 / 5594_1 狐印,
// tips_11 唯一效果; vdlonmyoji hero/559.json (user-trusted) for the sub-skill 55921 汲魄; KB AI row 559.
// Before this module: the basic attack hit for 125% but gave no lifesteal and no Fox Mark; the passive did nothing;
// 狐惑魅影 hit one enemy once for 145%. The compiled KB AI and target rule were right and are kept.
//   摄心 (559_01) · 125% ATK (L5, compiled), 20% lifesteal, then a Fox Mark on the target.
//   灵合 (559_02, passive, one per team: tips_11) · at battle start (L5) and at each of her turn ends: Spirit Fox Guard, a shield
//        of 140% ATK (L2, undispellable, control / banish immunity while it holds) until her next turn end, and 3 Heart Flames.
//        When it ends with shield left she recovers 80% of the rest (L4).
//   心焰 Heart Flame · max 3, +15% DEF each. After any unit's turn action, unless she is controlled: each enemy shikigami that
//        lost more than 25% of its HP (and at least 10% of max HP) is attacked with 汲魄 for 1 stack.
//   汲魄 (55921) · 168% ATK, each further 汲魄 in a row on the same target 30% less; +10% own action bar per target (L3);
//        a single-target skill, so 20% lifesteal and a Fox Mark.
//   狐惑魅影 (559_03, 3 onibi) · 145% ATK (L4) on the target, 1 more hit per 25% of its HP missing, with 20% lifesteal and a Fox
//        Mark; then 145% once on every other enemy; then the target's Fox Mark triggers at once (L5).
//   狐印 Fox Mark · max 1, no duration; at the bearer's turn start indirect damage of 50% of its lost HP (at most 1000% of
//        Mio's initial ATK), removed when it deals damage.
// Readings (unverified):
//   · "降低超过当前值的25%" compares with the HP at the start of that turn (turn-start damage, counters and assists included, net of
//     healing). Counters / assists are not actions of their own, and 汲魄's own damage does not trigger another 汲魄.
//   · Targets are answered in lineup order. "递减30%" is additive in points (100%, 70%, 40%), as for Tamamo no Mae; the
//     row is broken by another 汲魄 target and by the refill of Heart Flames.
//   · 狐惑魅影: its hits on the selected target count as single-target (lifesteal, Fox Mark), those on the other enemies do not
//     (user ruling 2026-12-30). Its extra hits are counted once, from the target's HP when the attack starts (0 to 3). The Fox
//     Mark triggers after all hits.
//   · The Fox Mark is contested by effect RES like other debuffs, and stays when Mio dies.
//   · "初始攻击" = the panel ATK (e.base.atk). Passive suppression stops the refill and 汲魄, not the shield she already has.
// Not modelled: 汲魄's monster-only line (free casts against monsters).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import { dealDamage, healTarget } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus, stacksOn,
  applyContested, controlsOn, passiveSuppressed, shiftBar, targetableFoes, untargetableInBetting, entityById,
  PERSIST, STATUS_TICK_TAG,
} from "./betting-shared.ts";

export const MIO = Object.freeze({
  basicRatio: 125, lifesteal: 0.2,
  guardRatio: 1.4, guardHeal: 0.8,
  flameCap: 3, flameDef: 0.15, dropOfCurrent: 0.25, dropOfMax: 0.1,
  soulRatio: 168, soulDecay: 0.3, soulBar: 0.1,
  charmRatio: 145, charmStep: 0.25, charmMaxExtra: 3,
  markLost: 0.5, markCap: 10,
});
export const WARD_ID = "bet:5592_1", FLAME_ID = "bet:5593_1", FOX_MARK_ID = "bet:5594_1", SKIP_ID = "bet:559_fallen";
const PASSIVE = "灵合", SOUL = "汲魄", FOX_MARK = "狐印", GUARD_TAG = "559guard";
const EPS = 1e-9;
/** The HP snapshot must run before every other turn-start rule. */
const SNAPSHOT_PRIORITY = 1000;

const wardDef = () => markDef({ id: WARD_ID, name: "灵狐守护", category: StatusCategory.BUFF_MARK, immuneTo: ["CONTROL", "BANISH"],
  desc: "【增益、印记】护盾，可吸收一定量伤害，不可驱散。存在时，免疫控制效果与放逐。" }, StatusBook);
const flameDef = () => markDef({ id: FLAME_ID, name: "心焰", category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】上限3层，每层提高15%防御。任意目标行动后，若自身未受到控制效果，且敌方非召唤物目标的生命降低超过当前值的25%时（降低值需达到最大生命的10%），施放「汲魄」。" }, StatusBook);
const foxMarkDef = () => markDef({ id: FOX_MARK_ID, name: FOX_MARK, category: StatusCategory.DEBUFF_MARK,
  desc: "【减益、印记】上限1层，造成伤害时移除。回合开始时触发，造成目标已损失最大生命50%的间接伤害（最高不超过施加者初始攻击的1000%）。" }, StatusBook);
/** A unit defeated by the mark at its own turn start does not act any more. */
const fallenDef = () => markDef({ id: SKIP_ID, name: "狐印·已被击败", category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  preventsAction: true, desc: "回合开始时被狐印击败，本回合不再行动。" }, StatusBook);

export const isMio = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "559_02") && !!skillById(e, "559_03");
const realTurn = (ctx: any): boolean => ctx?.type === TurnType.NORMAL || ctx?.type === TurnType.NEW_TURN;

// ───────────────────────── Spirit Fox Guard and Heart Flames ─────────────────────────

export const guardOf = (m: Entity): any => (m.shields ?? []).find((s: any) => !s.broken && s.value > 0 && String(s.id).startsWith("sh_" + GUARD_TAG + "_")) ?? null;
export const flamesOf = (m: Entity): number => stacksOn(m, FLAME_ID, m.id);

function setFlames(battle: any, m: Entity, n: number, why: string): void {
  const before = flamesOf(m);
  const stacks = setStackedStatus(m, flameDef(), n, MIO.flameCap, m.id, [{ prop: "def", value: MIO.flameDef, mode: "ADD_RATE" }]);
  battle.trace.push({ t: "STACKS", id: m.id, status: FLAME_ID, name: "心焰", before, stacks, skill: PASSIVE, reason: why });
}

/** The immunity lives exactly as long as the shield. */
function syncWard(m: Entity): void {
  const st = m.statuses.find(s => s.def.id === WARD_ID);
  if (st && !guardOf(m)) m.expireStatus(st);
}

/** The guard runs out: she recovers 80% of the shield that is left. */
async function endGuard(battle: any, m: Entity): Promise<void> {
  const guard = guardOf(m);
  if (guard) {
    const left = guard.value;
    guard.broken = true;
    battle.trace.push({ t: "SHIELD_EXPIRE", id: m.id, shield: guard.id, remaining: GameMath.display(left) });
    if (m.alive) await healTarget(battle, m, m, left * MIO.guardHeal, { recover: true });
  }
  syncWard(m);
}

/** Last target of 汲魄 and how many times in a row it was attacked, per Mio. */
const rows = new WeakMap<Entity, { targetId: number; count: number }>();

function refill(battle: any, m: Entity, why: string): void {
  if (!m.alive || passiveSuppressed(m)) return;
  const value = m.prop("atk") * MIO.guardRatio;
  m.addShield({ value, sourceId: m.id, dispellable: false, tag: GUARD_TAG });
  battle.trace.push({ t: "SHIELD_APPLY", src: m.id, dst: m.id, value: GameMath.display(value), base: "atk", ratio: MIO.guardRatio, skill: PASSIVE, reason: why, duration: 1 });
  m.addStatus(wardDef(), m.id, 1, PERSIST, [], 1);
  setFlames(battle, m, MIO.flameCap, why);
  rows.delete(m);
}

// ───────────────────────── Fox Mark ─────────────────────────

const foxMarksOn = (v: Entity): any[] => v.statuses.filter(s => s.def.id === FOX_MARK_ID);

async function applyFoxMark(battle: any, m: Entity, v: Entity | undefined, skill: string): Promise<void> {
  if (!v?.alive || !(v.hp > 0) || v.teamId === m.teamId || foxMarksOn(v).some(s => s.sourceId === m.id)) return;
  await applyContested(battle, m, v, foxMarkDef(), null, PERSIST, [], { skill, ref: "buff_5594_1" });
}

/** Indirect damage of 50% of the lost HP; the mark goes once it dealt damage. */
async function triggerFoxMark(battle: any, v: Entity, st: any): Promise<void> {
  const m = entityById(battle, st.sourceId);
  const base = m ? Math.min(Math.max(0, v.maxHp - v.hp) * MIO.markLost, Number(m.base.atk ?? 0) * MIO.markCap) : 0;
  if (!m || !v.alive || !(base > 0)) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: m.id, skill: FOX_MARK, target: v.id, effect: "已损失生命50%的间接伤害" });
  const res = await dealDamage(battle, { source: m, target: v, base, rate: 1, type: DamageType.INDIRECT, skillTag: STATUS_TICK_TAG + FOX_MARK });
  if (!(res.final > 0) || !v.expireStatus(st)) return;
  battle.trace.push({ t: "STATUS_EXPIRE", id: v.id, status: FOX_MARK_ID, name: FOX_MARK, reason: "造成伤害时移除" });
}

async function onBearerTurnStart(battle: any, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.actor;
  if (!bettingActive() || !v?.alive || !realTurn(ctx)) return;
  for (const st of foxMarksOn(v)) await triggerFoxMark(battle, v, st);
  if (!v.alive) v.addStatus(fallenDef(), v.id, 1, 1, [], 1);
}

// ───────────────────────── attacks ─────────────────────────

const strike = (battle: any, m: Entity, v: Entity, ratio: number, name: string, n: number, lifesteal: { ratio: number } | null): Promise<any> =>
  battle.withinResolution({ id: "HIT:" + name + "#" + n, type: "HIT" }, () =>
    battle.damage(m, v, m.prop("atk") * ratio / 100, DamageType.NORMAL, 1, lifesteal));

/** Extra hits of 狐惑魅影: one per full 25% of HP missing. */
export const extraHits = (v: Entity): number =>
  Math.min(MIO.charmMaxExtra, Math.max(0, Math.floor((1 - v.hp / v.maxHp) / MIO.charmStep + EPS)));

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "559_03") return null;
  return {
    kind: "MIO559_CHARM",
    run: async (battle, m, hurt, primary) => {
      if (!primary) return;
      const others = targetableFoes(battle, m).filter(v => v.id !== primary.id);
      hurt.push(primary, ...others);
      const hits = 1 + extraHits(primary);
      for (let h = 1; h <= hits && m.alive && primary.alive; h++) await strike(battle, m, primary, MIO.charmRatio, x.name, h, { ratio: MIO.lifesteal });
      if (m.alive) await applyFoxMark(battle, m, primary, x.name);
      for (const v of others) if (m.alive && v.alive) await strike(battle, m, v, MIO.charmRatio, x.name, hits + 1, null);
      for (const st of foxMarksOn(primary).filter(s => s.sourceId === m.id)) await triggerFoxMark(battle, primary, st);
    },
  };
}

async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || x?.id !== "559_01" || !isMio(self)) return false;
  await applyFoxMark(battle, self, target, x.name);
  return false;
}

/** Ratio of the next 汲魄 on `v`: 168%, 30 points of it less for every one before it in a row. */
function nextSoulRatio(m: Entity, v: Entity): number {
  const row = rows.get(m);
  const count = row?.targetId === v.id ? row.count : 0;
  rows.set(m, { targetId: v.id, count: count + 1 });
  return MIO.soulRatio * Math.max(0, 1 - MIO.soulDecay * count);
}

const soulSkill = Object.freeze({
  name: SOUL, cost: 0, selectable: false, index: -1,
  ir: Object.freeze({ id: "559_02c", charId: 559, name: SOUL, cost: 0, hits: 1, targeting: ["敌方目标"],
    damage: [{ ratio: MIO.soulRatio, type: DamageType.NORMAL, base: "atk" }] }),
  execute: async (battle: any, m: Entity, v: Entity): Promise<void> => {
    if (!bettingActive() || !v?.alive) return;
    battle.trace.push({ t: "SKILL_CAST", actor: m.id, skill: SOUL, cost: 0, target: v.id, hits: 1 });
    await strike(battle, m, v, nextSoulRatio(m, v), SOUL, 1, { ratio: MIO.lifesteal });
    await applyFoxMark(battle, m, v, SOUL);
    if (m.alive) shiftBar(battle, m, MIO.soulBar, SOUL);
  },
});

/** HP of every unit at the start of the running turn, per battle. */
const turnStartHp = new WeakMap<object, Map<number, number>>();

function snapshotHp(battle: any, ctx: any): void {
  if (realTurn(ctx)) turnStartHp.set(battle, new Map((battle.allEntities() as Entity[]).map(e => [e.id, e.hp])));
}

export function lostEnough(battle: any, v: Entity): boolean {
  const before = turnStartHp.get(battle)?.get(v.id);
  if (before === undefined) return false;
  const lost = before - v.hp;
  return lost > before * MIO.dropOfCurrent && lost >= v.maxHp * MIO.dropOfMax;
}

async function onActionEnd(battle: any, m: Entity, ctx: any): Promise<void> {
  if (!bettingActive() || !realTurn(ctx)) return;
  const targets = targetableFoes(battle, m).filter(v => !isSummonUnit(v) && lostEnough(battle, v));
  for (const v of targets) {
    if (!m.alive || !(flamesOf(m) > 0) || controlsOn(m).length) return;
    if (!v.alive || !(v.hp > 0) || untargetableInBetting(v)) continue;
    setFlames(battle, m, flamesOf(m) - 1, "施放汲魄");
    battle.trace.push({ t: "PASSIVE_PROC", actor: m.id, skill: SOUL, target: v.id, effect: "生命降低超过25%：消耗1层心焰施放汲魄" });
    await battle.runPseudoTurn(m, TurnType.PSEUDO_TURN, { skill: soulSkill, target: v, free: true });
  }
}

// ───────────────────────── installation ─────────────────────────

/** Mios whose passive runs, per battle (tips_11: one per team). */
const passiveOwners = new WeakMap<object, Entity[]>();

function installPassive(battle: any, m: Entity): void {
  const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive: boolean) =>
    registerOwnerHandler(battle, "betting:559:" + id + ":" + m.id, m.id, code, fn, range, { passive });
  reg("opening", EV.BATTLE_START, () => { if (!guardOf(m)) refill(battle, m, "先机"); }, "SELF", true);
  reg("turn-end", EV.TURN_END, async ctx => {
    if (ctx?.actor?.id !== m.id || !realTurn(ctx)) return;
    await endGuard(battle, m);
    refill(battle, m, "回合结束");
  }, "SELF", false);
  reg("soul", EV.ACTION_END, ctx => onActionEnd(battle, m, ctx), "ALL", true);
  for (const code of [EV.AFTER_DAMAGE, EV.SKILL_END, EV.ACTION_END, EV.TURN_START]) reg("ward:" + code, code, () => syncWard(m), "ALL", false);
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isMio);
  if (!units.length) return [];
  wardDef(); flameDef(); foxMarkDef(); fallenDef();
  if (!battle.bus.hasHandler("betting:559:snapshot")) {
    battle.bus.register({ id: "betting:559:snapshot", ownerId: 0, code: EV.TURN_START, range: "ALL", priority: SNAPSHOT_PRIORITY, passive: false,
      fn: async (ctx: any) => { snapshotHp(battle, ctx); } });
  }
  ensureGlobalHandler(battle, "betting:559:fox-mark", EV.TURN_START, (ctx: any) => onBearerTurnStart(battle, ctx));
  const owners = passiveOwners.get(battle) ?? [];
  return units.map(m => {
    const runs = !owners.some(o => o.teamId === m.teamId && o.id !== m.id);
    if (runs && !owners.includes(m)) {
      owners.push(m);
      passiveOwners.set(battle, owners);
      installPassive(battle, m);
    }
    return { entityId: m.id, mechanic: "摄心 / 汲魄 20% lifesteal + Fox Mark (50% lost HP indirect at turn start) · 狐惑魅影 145% x (1 + 1 per 25% HP missing), 20% lifesteal + Fox Mark on the target, 145% on the others, triggers the target's mark"
      + (runs ? " · 灵合 140% ATK shield (control / banish immunity) + 3 Heart Flames (+15% DEF, 汲魄 168% on enemies that lost > 25% HP)" : " · 灵合: tips_11, another Mio of the team runs it") };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "559_01": { note: "摄心: 20% lifesteal (line of 狐惑魅影); the Fox Mark is applied by betting-trueself-mio559.ts", patch: { lifesteal: { ratio: MIO.lifesteal, evidence: "使用普攻或单体技能时，附带20%吸血" } } },
    "559_02": { note: "灵合: shield, immunity, Heart Flames and 汲魄 run in betting-trueself-mio559.ts", patch: { shield: [], statusRefConditionOnly: [0, 1] } },
    "559_03": { note: "狐惑魅影: hits and Fox Mark trigger run by betting-trueself-mio559.ts damageHook (compiled mark slot removed)", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  afterCast,
  install,
};
