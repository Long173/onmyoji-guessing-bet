// compile/betting-shakubana-momo598.ts — 灼华桃花妖 (SP 598, Global "Shakubana Momo no Sei") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 598_01..598_03 (+ upgrade lines), buffs 5981_1 新蕊 (New Bud) / 5982_1 盛放 (Full Bloom), tips_7 先机,
// tips_11 唯一效果; vdlonmyoji hero/598.json (user-trusted; same words, an SP has no awakened lines); onmyojicltl.wordpress.com page; KB AI row 598.
// Before this module: 携芳意 healed 15% of MOMO's max HP and never crit; New Bud and Full Bloom did nothing useful (no trigger, 1 / 2 turns);
// no lethal immunity, no damage cut, no free cast. AI: the "fallen ally" row looked at living allies only, so Momo never revived.
//   回春舞 (598_01) · 125% ATK (L5, compiled).
//   携芳意 (598_02, 2 onibi) · heals an ally for 15% of its max HP (can crit) and gives it New Bud; a crit also heals the non-summon ally with
//        the lowest HP ratio (L4). Battle start: New Bud on the ally with the lowest HP (L5).
//   新蕊 New Bud · at the start of the bearer's turn: heal of 10% of Momo's max HP; a crit heals every ally. After 3 triggers it is removed and
//        the bearer gains Full Bloom for 3 turns. Removed: Momo +30% bar (L2). Lethal damage to Momo while an ally bears one: nullified, all
//        New Buds removed (L3).
//   盛放 Full Bloom · +50% ATK, DEF and SPD.
//   醒时花 (598_03, 3 onibi) · revives an ally at 1 HP, New Bud, +50% bar (L3). Passive: any revived ally is healed 10% of Momo's max HP (L2) and
//        gains Full Bloom for 3 turns (L4); initial crit at 100%: damage taken -35%; after an enemy action that defeated an ally: free cast,
//        max 3 per battle (L5).
// AI (hand-written) · KB rows: a revivable fallen ally => 醒时花 on the highest ATK; else 携芳意 on the lowest HP ratio (Momo included); basic when
//   short of onibi (compiled target row: below 20% HP first).
// Readings (unverified):
//   · 携芳意: "生命上限15%" is the target's (the other lines name 灼华桃花妖's max HP explicitly), as ruled for Ebisu and Sakura.
//   · Every heal rolls Momo's crit. The extra heals of a crit use the same crit and do not roll again; L4 is for 携芳意 only and picks another ally.
//   · New Bud given again restarts the 3 triggers (no removal). Each New Bud removed gives its own +30% bar. A defeated bearer loses it without the
//     bar gain. A New Bud outlives Momo.
//   · The free cast answers allies defeated during that enemy action: one cast per action, highest ATK first, not while Momo is unable to
//     cast. One that revives nobody is not counted.
//   · The passive lines stop under passive suppression; New Bud's own trigger does not. Two Momos in one team: only the first living one's work.
// Not modelled: a 1-turn cooldown of 醒时花, written only on the wordpress page.
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, canCastSkill } from "../kernel/status.ts";
import type { ActiveStatus, StatusDef } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  atkForTargeting, bettingActive, ensureGlobalHandler, entityById, isSummonUnit, markDef, noteValue, passiveSuppressed,
  registerOwnerHandler, setNote, setStackedStatus, shiftBar, skillById, stacksOn, PERSIST,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

/** Event priority behind the other turn-end handlers. */
const LAST = -1000;

export const MOMO598 = Object.freeze({
  heal: 0.15, budHeal: 0.1, budTriggers: 3, removedBar: 0.3, reviveHeal: 0.1, reviveBar: 0.5,
  bloom: 0.5, bloomTurns: 3, critGate: 1, cut: 0.35, freeCasts: 3,
});
export const BUD_ID = "bet:5981_1", BLOOM_ID = "bet:5982_1";
const HEAL = "598_02", REVIVE = "598_03", BUD = "新蕊", BLOOM = "盛放";
const N_FREE = "momo598:free=";

/** Stacks = triggers left. */
const budDef = (): StatusDef => markDef({ id: BUD_ID, name: BUD, category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】携带者行动开始时为其治疗灼华桃花妖生命上限10%的生命，治疗暴击时将治疗全体友方。触发3次后移除并使携带者获得盛放，持续3回合。" }, StatusBook);
const bloomDef = (): StatusDef => markDef({ id: BLOOM_ID, name: BLOOM, category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  desc: "【增益、印记】攻击、防御与速度提升50%。" }, StatusBook);

export const isMomo598 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, HEAL) && !!skillById(e, REVIVE);
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;
const budStatus = (e: Entity): ActiveStatus | undefined => e.statuses.find(s => s.def.id === BUD_ID);
/** Triggers left of the New Bud on `e` (0 = none). */
export const budOn = (e: Entity): number => stacksOn(e, BUD_ID);
const membersOf = (battle: any, teamId: number): Entity[] => battle.teams[teamId].members as Entity[];
const isOnField = (e: Entity): boolean => e.alive && !(e.notes ?? []).some(n => n.startsWith("offField:"));
const ratioOf = (e: Entity): number => (e.maxHp > 0 ? e.hp / e.maxHp : 1);
const lowestBy = (list: Entity[], key: (e: Entity) => number): Entity | null =>
  list.reduce<Entity | null>((a, b) => (!a || key(b) < key(a) ? b : a), null);
const livingAllies = (battle: any, m: Entity): Entity[] => membersOf(battle, m.teamId).filter(a => isOnField(a) && !isSummonUnit(a));
const revivable = (battle: any, m: Entity): Entity[] =>
  membersOf(battle, m.teamId).filter(a => a.id !== m.id && a.dead && !isSummonUnit(a) && !a.reviveBlocked && !a.transformed);
/** The Momo whose passive lines work for a team (tips_11), or null: none alive, or sealed. */
function passiveOwner(battle: any, teamId: number): Entity | null {
  const m = membersOf(battle, teamId).find(e => e.alive && isMomo598(e));
  return m && !passiveSuppressed(m) ? m : null;
}

// ───────────────────────── healing and marks ─────────────────────────

/** Heal that rolls Momo's crit; returns the crit multiplier (1 = no crit). */
async function critHeal(battle: any, m: Entity, v: Entity, amount: number): Promise<number> {
  let mul = 1;
  await battle.heal(m, v, amount, { crit: true, onRequested: (_requested: number, crit: number) => { mul = crit; } });
  return mul;
}

function giveBud(battle: any, m: Entity, v: Entity, skill: string): void {
  if (!isOnField(v)) return;
  setStackedStatus(v, budDef(), MOMO598.budTriggers, MOMO598.budTriggers, budStatus(v)?.sourceId ?? m.id, []);
  battle.trace.push({ t: "STATUS_APPLY", src: m.id, dst: v.id, status: BUD_ID, name: BUD, category: StatusCategory.COMMON_MARK, duration: PERSIST, ref: "buff_5981_1", known: true, skill });
}

function giveBloom(battle: any, m: Entity, v: Entity, skill: string): void {
  if (!v.alive) return;
  const turns = MOMO598.bloomTurns + (inOwnTurn(battle, v) ? 1 : 0), sourceId = v.statuses.find(s => s.def.id === BLOOM_ID)?.sourceId ?? m.id;
  setStackedStatus(v, bloomDef(), 1, 1, sourceId, ["atk", "def", "spd"].map(prop => ({ prop, value: MOMO598.bloom, mode: "ADD_RATE" as const })), turns);
  battle.trace.push({ t: "STATUS_APPLY", src: m.id, dst: v.id, status: BLOOM_ID, name: BLOOM, category: StatusCategory.BUFF_MARK, duration: turns, ref: "buff_5982_1", known: true, skill });
}

/** L2: a New Bud of the team was removed. */
function onBudRemoved(battle: any, teamId: number): void {
  const m = passiveOwner(battle, teamId);
  if (m) shiftBar(battle, m, MOMO598.removedBar, BUD);
}

function dropBud(battle: any, v: Entity, why: string): void {
  const st = budStatus(v);
  if (!st || !v.expireStatus(st)) return;
  battle.trace.push({ t: "STATUS_EXPIRE", id: v.id, status: BUD_ID, name: BUD, reason: why });
  if (v.alive) onBudRemoved(battle, v.teamId);
}

async function onBearerTurnStart(battle: any, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.actor, st = v ? budStatus(v) : undefined;
  if (!bettingActive() || !v?.alive || !st || !isRealTurn(ctx.type)) return;
  const m = entityById(battle, st.sourceId);
  if (!m) return;
  const amount = m.maxHp * MOMO598.budHeal, crit = await critHeal(battle, m, v, amount);
  if (crit > 1) for (const a of (battle.teams[v.teamId].aliveAll() as Entity[]).filter(a => a.id !== v.id)) await battle.heal(m, a, amount * crit, { crit: false });
  st.stacks--;
  if (st.stacks > 0) return;
  dropBud(battle, v, "触发3次");
  giveBloom(battle, m, v, BUD);
}

// ───────────────────────── skills ─────────────────────────

async function bringFragrance(battle: any, m: Entity, target: Entity | undefined, skill: string): Promise<void> {
  const v = target?.alive && target.teamId === m.teamId ? target : m;
  const crit = await critHeal(battle, m, v, v.maxHp * MOMO598.heal);
  if (crit > 1) {
    const other = lowestBy(livingAllies(battle, m).filter(a => a.id !== v.id), ratioOf);
    if (other) await battle.heal(m, other, other.maxHp * MOMO598.heal * crit, { crit: false });
  }
  giveBud(battle, m, v, skill);
}

/** Unit revived last in the battle: tells afterCast whom the running 醒时花 revived. */
const lastRevived = new WeakMap<object, number>();

/** Any ally revived, whoever did it: 10% of Momo's max HP and Full Bloom. */
async function onRevive(battle: any, v: Entity | undefined): Promise<void> {
  if (!bettingActive() || !v?.alive) return;
  lastRevived.set(battle, v.id);
  const m = passiveOwner(battle, v.teamId);
  if (!m) return;
  await critHeal(battle, m, v, m.maxHp * MOMO598.reviveHeal);
  giveBloom(battle, m, v, "醒时花");
}

async function afterCast(battle: any, m: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || (x?.id !== HEAL && x?.id !== REVIVE) || !isMomo598(m)) return false;
  if (x.id === HEAL) {
    await bringFragrance(battle, m, target, x.name);
    return true;
  }
  const v = entityById(battle, lastRevived.get(battle) ?? null);
  lastRevived.delete(battle);
  if (!v?.alive || v.teamId !== m.teamId) return true;
  giveBud(battle, m, v, x.name);
  shiftBar(battle, v, MOMO598.reviveBar, x.name);
  return true;
}

// ───────────────────────── passive lines ─────────────────────────

/** HP of each Momo just before the damage that brought it to 0 (absent otherwise: other defeats are not lethal damage). */
const hpBeforeHit = new WeakMap<Entity, number>();

function onLethal(battle: any, m: Entity, hook: any): void {
  const hp = hpBeforeHit.get(m);
  if (hook?.target?.id !== m.id || hook.prevented || hp === undefined || passiveOwner(battle, m.teamId) !== m) return;
  const bearers = membersOf(battle, m.teamId).filter(a => a.alive && budOn(a) > 0);
  if (!bearers.length) return;
  hook.prevented = true;
  hpBeforeHit.delete(m);
  m.hp = hp;
  m.hpZero = false;
  battle.trace.push({ t: "PASSIVE_PROC", actor: m.id, skill: "携芳意", effect: "免疫致命伤害并移除所有新蕊", target: m.id });
  bearers.forEach(a => dropBud(battle, a, "致命伤害"));
}

function cutDamage(battle: any, m: Entity, ctx: any): void {
  if (ctx?.input?.target?.id !== m.id || !ctx.result || ctx.result.ignoresModifiers) return;
  if (Number(m.base.cri ?? 0) >= MOMO598.critGate && passiveOwner(battle, m.teamId) === m) ctx.result.final *= 1 - MOMO598.cut;
}

/** Units defeated since the running turn began. */
const fallenThisTurn = new WeakMap<object, readonly Entity[]>();

function onDeath(battle: any, dead: Entity | undefined): void {
  if (!dead || dead.alive) return;
  dropBud(battle, dead, "DEFEATED");
  fallenThisTurn.set(battle, [...(fallenThisTurn.get(battle) ?? []), dead]);
}

const strongest = (list: Entity[]): Entity | null => lowestBy(list, e => -atkForTargeting(e));

/** L5: an enemy action defeated an ally. */
async function onEnemyActionEnd(battle: any, m: Entity, ctx: any): Promise<void> {
  if (!bettingActive() || !ctx?.actor || ctx.actor.teamId === m.teamId || !isRealTurn(ctx.type) || passiveOwner(battle, m.teamId) !== m) return;
  const used = Number(noteValue(m, N_FREE) ?? 0), fallen = fallenThisTurn.get(battle) ?? [];
  const v = strongest(revivable(battle, m).filter(a => fallen.includes(a)));
  if (!v || used >= MOMO598.freeCasts || !canCastSkill(m.statusDefs())) return;
  const skill = skillById(m, REVIVE);
  battle.trace.push({ t: "SUBCAST", actor: m.id, ref: REVIVE, skill: skill.name, target: v.id, clause: "敌方行动结束后，若友方目标被击败，无消耗施放（单次战斗至多触发3次）", used: used + 1 });
  await battle.runPseudoTurn(m, TurnType.PSEUDO_TURN, { skill, target: v, free: true });
  if (v.alive) setNote(m, N_FREE, used + 1);
}

// ───────────────────────── AI ─────────────────────────

const battleOf = new WeakMap<Entity, any>();

function ruleSkill(battle: any, m: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isMomo598(m)) return null;
  const can = (sk: any): boolean => { const c = costOf(sk); return !(c > 0) || battle.teams[m.teamId].orbs.canPay(c); };
  const revive = skillById(m, REVIVE), heal = skillById(m, HEAL);
  if (revivable(battle, m).length && can(revive)) return { skill: revive, rule: "灼华桃花妖: 我方有可复活目标 → 3技能 (KB AI)" };
  if (can(heal)) return { skill: heal, rule: "灼华桃花妖: 否则 → 2技能 (KB AI)" };
  return { skill: skillById(m, "598_01"), rule: "灼华桃花妖: 鬼火不足 → 1技能" };
}

function gate(battle: any, m: Entity, sk: any): string | null {
  if (!bettingActive() || sk?.ir?.id !== REVIVE || !isMomo598(m)) return null;
  return revivable(battle, m).length ? null : "NO_REVIVABLE_ALLY";
}

function target(m: Entity, x: any): { target: Entity; rule: string } | null {
  const battle = battleOf.get(m);
  if (!bettingActive() || !battle || !isMomo598(m) || (x?.id !== HEAL && x?.id !== REVIVE)) return null;
  const v = x.id === HEAL ? lowestBy(livingAllies(battle, m), ratioOf) : strongest(revivable(battle, m));
  return v ? { target: v, rule: x.id === HEAL ? "灼华桃花妖: 优先选择血量低的友方单位 (KB AI)" : "灼华桃花妖: 优先选择攻击高的友方单位 (KB AI)" } : null;
}

// ───────────────────────── installation ─────────────────────────

function installGlobal(battle: any): void {
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:598:turn", EV.TURN_START, async ctx => {
    if (isRealTurn(ctx?.type)) fallenThisTurn.set(battle, []);
    await onBearerTurnStart(battle, ctx);
  });
  ensureGlobalHandler(battle, "betting:598:revive", EV.REVIVE, ctx => onRevive(battle, ctx?.target));
  ensureGlobalHandler(battle, "betting:598:death", EV.DEATH, ctx => onDeath(battle, ctx?.target));
  // Removed by another kit's effect (dropBud itself sends no event).
  ensureGlobalHandler(battle, "betting:598:bud-removed", EV.STATUS_REMOVE, ctx => { if (ctx?.status === BUD_ID && ctx.entity?.alive) onBudRemoved(battle, ctx.entity.teamId); });
}

function installOn(battle: any, m: Entity): void {
  battleOf.set(m, battle);
  const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive = true): void =>
    registerOwnerHandler(battle, "betting:598:" + id + ":" + m.id, m.id, code, fn, range, { passive });
  reg("opening", EV.BATTLE_START, () => {
    const v = passiveOwner(battle, m.teamId) === m ? lowestBy(livingAllies(battle, m), a => a.hp) : null;
    if (v) giveBud(battle, m, v, "携芳意");
  }, "SELF");
  reg("cut", EV.BEFORE_DAMAGE, ctx => cutDamage(battle, m, ctx), "ALL");
  reg("hp-before", EV.DAMAGE, ctx => { if (ctx?.input?.target?.id === m.id && !m.hpZero) hpBeforeHit.set(m, m.hp); }, "ALL", false);
  reg("hp-after", EV.AFTER_DAMAGE, ctx => { if (ctx?.input?.target?.id === m.id && !m.hpZero) hpBeforeHit.delete(m); }, "ALL", false);
  reg("lethal", EV.DEATH_PREVENTION, hook => onLethal(battle, m, hook), "SELF");
  // After every other turn-end effect, so that an ally defeated by one of them counts.
  const id = "betting:598:free:" + m.id;
  if (!battle.bus.hasHandler(id)) battle.bus.register({ id, ownerId: m.id, code: EV.TURN_END, range: "ALL", priority: LAST, passive: true, source: "PASSIVE",
    fn: async (ctx: any) => { await onEnemyActionEnd(battle, m, ctx); } });
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isMomo598);
  if (!units.length) return [];
  budDef(); bloomDef();
  installGlobal(battle);
  return units.map(m => {
    installOn(battle, m);
    return { entityId: m.id, mechanic: "携芳意 15% heal + New Bud (10% per turn start, 3 times, then Full Bloom +50% ATK / DEF / SPD) · lethal damage nullified while an ally bears New Bud · 醒时花 revive, +50% bar, 3 free casts · -35% damage taken at 100% initial crit" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [HEAL]: { note: "携芳意: the heal (15% of the target's max HP, crit) and New Bud run in betting-shakubana-momo598.ts (compiled: 15% of Momo's own)", patch: { heal: [], statusRefConditionOnly: [0] } },
    [REVIVE]: { note: "醒时花: the engine revives the ally at 1 HP; heal, Full Bloom, New Bud and action bar run in betting-shakubana-momo598.ts", patch: { heal: [], statusRefConditionOnly: [0, 1], targeting: ["友方目标"] } },
  }),
  afterCast,
  ruleSkill,
  gate,
  target,
  install,
};
