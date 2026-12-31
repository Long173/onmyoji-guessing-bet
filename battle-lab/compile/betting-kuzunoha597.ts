// compile/betting-kuzunoha597.ts — 葛叶 (SSR 597, Global "Kuzunoha") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 597_01..597_03 (+ upgrade lines), buffs 5971_1 九尾之力 (Nine-Tail Power) / 5972_1 狐族庇佑 (Fox Clan
// Protection), glossary 5975 大妖姿态 (Great Demon Form) / 5976 幻化 (Illusion); vdlonmyoji hero/597.json (user-trusted) for the sub-skills the
// KB lacks: 归源术 Return to Origin, 终式·破空 Final Form, 合守 Joint Guard; onmyojicltl.wordpress.com page (same numbers); KB AI row 597; numbers of the
// November 2026 rework from the official patch note of 2026-11-24 (yys.163.com) and the official hero database.
// Before this module: 渡灵 pulled Kuzunoha's own bar, its two marks did nothing, none of the three sub-skills existed; the KB AI rows
// ("enough onibi" read as > 0, "not enough" as 0) left the basic attack for 1 and 2 onibi.
//   狐言 (597_01) · 125% ATK (L5, compiled).
//   渡灵 (597_02, 0 onibi) · target ally +30% bar and 3 stacks (L2) of Fox Clan Protection, Kuzunoha 1 stack (L4), 1 turn. Battle start: 1
//        stack (L5). Every gain of an ally: Kuzunoha +65 SPD, max 3, 1 turn (L3). 渡灵 and skill 3 give 1 Nine-Tail Power each.
//   狐族庇佑 · max 3; a damage, a control effect or a banishment is nullified and costs 1 stack. It absorbs at most
//        225% of Kuzunoha's initial ATK; after the action it was used in, every stack goes. At most 2 allies besides Kuzunoha hold it.
//   狐影阵 (597_03, 3 onibi) · 240% ATK on every enemy (L5).
//   归源术 (0 onibi) · needs and uses up 1 Nine-Tail Power per ally (user ruling), at most 3 allies under Illusion. Removes the ally's debuffs, puts it
//        under Illusion, Kuzunoha enters the Great Demon Form and gains a new turn.
//   幻化 · the ally cannot act or be picked, its bar position is locked; immune to damage, healing, buffs and debuffs;
//        its souls and passives are sealed (user ruling).
//   大妖姿态 · every status except Nine-Tail Power removed; own HP bar of 225% initial ATK; per ally +20% HP / ATK / DEF, +10% crit damage,
//        +15% SPD; above 50% HP immune to controls and banishment; before each action +1 onibi per ally; skill 3 becomes 终式·破空.
//        Lethal damage (or no ally left under Illusion): back to the normal form, the allies return.
//   终式·破空 (3 onibi) · recovers 100% of initial ATK, then 3 attacks of 300% ATK split between all enemies; the last one +100 / 200 / 360 points
//        (400 / 500 / 660%, user ruling) with 1 / 2 / 3 allies; -12% per enemy fewer than the initial size of the own team.
// AI (hand-written) · 归源术 on the ally with the highest ATK while a stack is left (KB note), else skill 3 when affordable, else 渡灵 on a random ally.
// Readings (unverified):
//   · Back in the normal form Kuzunoha has the HP held when the form began (the form is a separate HP bar).
//   · The split and the 12% are counted at each attack on the enemies it hits.
//   · A second or third ally keeps the HP ratio of the form. Shields are kept on entering (user ruling).
//   · Protection: the 225% are shared by all its stacks and full again with each new grant; damage above what is left passes and ends it.
//     A third ally that gets it takes it from the one that has had it longest.
//   · "友方" of L3 includes Kuzunoha (合守 says "other allies" in the same text): one 渡灵 = 2 gains.
//   · Death inside the form (an effect that cannot be prevented): the allies come out.
// Not modelled: 合守 (allies: 3 stacks of Protection; 0 onibi in vdlonmyoji, 1 on the wordpress page) — allies do not pick granted skills in a duel,
//   as ruled for Susanoo's Heavenly Might; releasing an ally with 归源术 (no AI rule).
// Engine limit: a control blocked through a path without EV.IMMUNE books its stack at the next event.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { ActiveStatus, StatusDef } from "../kernel/status.ts";
import { grantExtraTurn } from "../kernel/extra-turn.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  atkForTargeting, bettingActive, ensureGlobalHandler, gainOrbs, isSummonUnit, markDef, noteValue, registerOwnerHandler,
  setNote, setStackedStatus, shiftBar, skillById, stacksOn, targetableFoes, PERSIST,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { recordCast } from "./cast-record.ts";
import { maxHpCutOn, settleCuts } from "./betting-syaoran588.ts";

export const KUZU = Object.freeze({
  pull: 0.3, allyGuard: 3, selfGuard: 1, guardCap: 3, guardTurns: 1, guardAbsorb: 2.25, guardAllies: 2, spd: 65, spdCap: 3, spdTurns: 1, powerCap: 3, maxIllusions: 3,
  aoeRatio: 240, formHp: 2.25, hpPer: 0.2, atkPer: 0.2, defPer: 0.2, cridPer: 0.1, spdPer: 0.15, wardAbove: 0.5,
  finalHeal: 1, finalRatio: 300, finalHits: 3, lastBonus: Object.freeze([0, 100, 200, 360]) as readonly number[], fewerCut: 0.12,
});
export const POWER_ID = "bet:5971_1", GUARD_ID = "bet:5972_1", SPD_ID = "bet:597_spd", FORM_ID = "bet:tips_5975", WARD_ID = "bet:597_ward", ILLUSION_ID = "bet:tips_5976";
const FERRY = "597_02", SHADOW = "597_03";
const POWER = "九尾之力", GUARD = "狐族庇佑", FORM = "大妖姿态", ILLUSION = "幻化", ORIGIN = "归源术", FINAL = "终式·破空";
/** healTarget and the on-field checks of other kits read this prefix. */
const OFF_FIELD = "offField:form:";
/** Bus priority: after every other change of the damage. */
const LAST = -1000;
const N_POS = "kuzu597:pos=", N_HP = "kuzu597:hp=", N_MAX = "kuzu597:maxHp=";

const powerDef = (): StatusDef => markDef({ id: POWER_ID, name: POWER, category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】至多获得3层。携带时解锁「归源术」，每幻化1名友方消耗1层。" }, StatusBook);
const guardDef = (): StatusDef => markDef({ id: GUARD_ID, name: GUARD, category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  immuneTo: ["DAMAGE", "CONTROL", "BANISH"], consumeOnImmune: true, desc: "【增益、印记】上限3层。受到伤害、控制效果或放逐时，免疫并移除1层；最多可吸收等同葛叶初始攻击225%的伤害并在行动后移除所有层数。" }, StatusBook);
const spdDef = (): StatusDef => markDef({ id: SPD_ID, name: "渡灵·速度", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "友方获得狐族庇佑时，提升葛叶65点速度，至多3次。" }, StatusBook);
const formDef = (): StatusDef => markDef({ id: FORM_ID, name: FORM, category: StatusCategory.COMMON_MARK,
  desc: "每幻化1名式神，提升20%生命、攻击、防御，10%暴击伤害与15%速度；「狐影阵」替换为「终式·破空」。" }, StatusBook);
const wardDef = (): StatusDef => markDef({ id: WARD_ID, name: FORM + "·免疫", category: StatusCategory.COMMON_MARK, immuneTo: ["CONTROL", "BANISH"],
  desc: "生命比例高于50%时，免疫控制效果和放逐。" }, StatusBook);
const illusionDef = (): StatusDef => markDef({ id: ILLUSION_ID, name: ILLUSION, category: StatusCategory.COMMON_MARK, preventsAction: true, locksTimeline: true,
  suppressPassive: true, suppressSoul: true,
  immuneTo: ["DAMAGE", "DEBUFF", "CONTROL", "BANISH"], desc: "被葛叶守护。无法动作，不可被选中，行动条位置被锁定；免疫伤害、治疗、增益和减益效果。" }, StatusBook);

export const isKuzunoha = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, FERRY) && !!skillById(e, SHADOW);
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;
const statusOn = (e: Entity, id: string): ActiveStatus | undefined => e.statuses.find(s => s.def.id === id);
const turnsFor = (battle: any, e: Entity, n: number): number => n + (inOwnTurn(battle, e) ? 1 : 0);
const isOffField = (e: Entity): boolean => (e.notes ?? []).some(n => n.startsWith(OFF_FIELD));
export const powerOf = (k: Entity): number => stacksOn(k, POWER_ID, k.id);
export const guardOn = (e: Entity): number => stacksOn(e, GUARD_ID);
export const inForm = (k: Entity): boolean => k.hasStatus(FORM_ID);
export const illusionedBy = (battle: any, k: Entity): Entity[] =>
  (battle.teams[k.teamId].members as Entity[]).filter(v => statusOn(v, ILLUSION_ID)?.sourceId === k.id);
/** tips_11: one Kuzunoha per team gathers Nine-Tail Power. */
const isUniqueOwner = (battle: any, k: Entity): boolean => (battle.teams[k.teamId].members as Entity[]).find(e => e.alive && isKuzunoha(e)) === k;

export function setPower(battle: any, k: Entity, n: number, why: string): void {
  const before = powerOf(k);
  const stacks = setStackedStatus(k, powerDef(), n, KUZU.powerCap, k.id, []);
  if (stacks !== before) battle.trace.push({ t: "STACKS", id: k.id, status: POWER_ID, name: POWER, before, stacks, reason: why });
}

function dropStatus(battle: any, e: Entity, st: ActiveStatus, src: Entity, what: string, skill: string): void {
  if (!e.expireStatus(st)) return;
  const row = { status: st.def.id, name: st.def.name, by: "REMOVE", side: "ALLY", what, src: src.id, skill };
  battle.trace.push({ t: "STATUS_REMOVE", id: e.id, ...row });
  battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: e, ...row }, e.id, e.teamId);
}

// ───────────────────────── Fox Clan Protection ─────────────────────────

/** Per Protection: damage absorbed since the last grant, stacks nobody has touched yet, order of the grants. */
interface GuardUse { absorbed: number; stacks: number; order: number }
const guardUse = new WeakMap<ActiveStatus, GuardUse>();
let guardOrder = 0;

function endGuard(battle: any, e: Entity, st: ActiveStatus, reason: string): void {
  if (!e.expireStatus(st)) return;
  battle.trace.push({ t: "STATUS_EXPIRE", id: e.id, status: GUARD_ID, name: GUARD, reason });
  battle.queueEvent(EV.STATUS_EXPIRE, { battle, entity: e, status: GUARD_ID, name: GUARD, reason }, e.id, e.teamId);
}

/** At most 2 allies besides Kuzunoha hold the Protection: the one with the oldest grant makes room for `v`. */
function makeRoom(battle: any, k: Entity, v: Entity): void {
  if (v === k || guardOn(v) > 0) return;
  const held = (battle.teams[k.teamId].members as Entity[]).filter(e => e !== k)
    .map(e => ({ e, st: e.statuses.find(s => s.def.id === GUARD_ID && s.sourceId === k.id) }))
    .filter((x): x is { e: Entity; st: ActiveStatus } => !!x.st)
    .sort((a, b) => (guardUse.get(a.st)?.order ?? 0) - (guardUse.get(b.st)?.order ?? 0));
  for (const x of held.slice(0, Math.max(0, held.length - KUZU.guardAllies + 1))) endGuard(battle, x.e, x.st, "MAX_ALLIES");
}

/** `n` more stacks on an ally, and the SPD Kuzunoha gains from it (L3). */
function protect(battle: any, k: Entity, v: Entity, n: number, skill: string): void {
  if (!v.alive || isOffField(v)) return;
  makeRoom(battle, k, v);
  const known = statusOn(v, GUARD_ID);
  const turns = turnsFor(battle, v, KUZU.guardTurns);
  const stacks = setStackedStatus(v, guardDef(), guardOn(v) + n, KUZU.guardCap, known?.sourceId ?? k.id, [], turns);
  const st = statusOn(v, GUARD_ID);
  if (st) guardUse.set(st, { absorbed: 0, stacks, order: ++guardOrder });
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: v.id, status: GUARD_ID, name: GUARD, category: StatusCategory.BUFF_MARK, duration: turns, stacks, ref: "buff_5972_1", known: true, skill });
  if (!k.alive) return;
  setStackedStatus(k, spdDef(), stacksOn(k, SPD_ID, k.id) + 1, KUZU.spdCap, k.id, [{ prop: "spd", value: KUZU.spd, mode: "FIXED" }], turnsFor(battle, k, KUZU.spdTurns));
}

/** The kernel only lowers the count when it nullifies something: an empty Protection must go, or it would keep blocking. */
function dropEmptyGuards(battle: any): void {
  for (const e of battle.allEntities() as Entity[]) {
    const st = statusOn(e, GUARD_ID);
    if (st && !(st.stacks > 0)) endGuard(battle, e, st, "CONSUMED");
  }
}

/** Damage the Protection can still take: 225% of its Kuzunoha's initial ATK less what it took. */
function guardLeft(battle: any, st: ActiveStatus): number {
  const k = (battle.allEntities() as Entity[]).find(e => e.id === st.sourceId);
  return Math.max(0, Number(k?.base.atk ?? 0) * KUZU.guardAbsorb - (guardUse.get(st)?.absorbed ?? 0));
}

/** Damage above the rest of the cap passes, and the Protection is used up. Runs after every other change of the damage. */
function capGuard(battle: any, ctx: any): void {
  const v: Entity | undefined = ctx?.input?.target;
  const st = v?.statuses.find(s => (s.def.immuneTo ?? []).includes("DAMAGE"));   // the one the kernel would use
  if (!v || !st || st.def.id !== GUARD_ID || ctx.cancelled || !(st.stacks > 0)) return;
  const left = guardLeft(battle, st);
  if (ctx.result.final <= left) return;
  ctx.result.final -= left;
  battle.trace.push({ t: "PASSIVE_PROC", actor: v.id, skill: GUARD, effect: "吸收" + Math.round(left) + "点伤害后耗尽" });
  endGuard(battle, v, st, "CONSUMED");
}

function countAbsorbed(battle: any, ctx: any): void {
  if (ctx?.by?.id !== GUARD_ID || ctx.kind !== "DAMAGE") return;
  const st = statusOn(ctx.target, GUARD_ID), use = st && guardUse.get(st);
  if (st && use) guardUse.set(st, { ...use, absorbed: use.absorbed + Number(ctx.damage ?? 0) });
}

/** 行动后移除所有层数: a Protection that nullified something in this action is over. */
function dropUsedGuards(battle: any): void {
  dropEmptyGuards(battle);
  for (const e of battle.allEntities() as Entity[]) {
    const st = statusOn(e, GUARD_ID);
    if (st && st.stacks < (guardUse.get(st)?.stacks ?? 0)) endGuard(battle, e, st, "ACTION_END");
  }
}

function ferry(battle: any, k: Entity, target: Entity | undefined, skill: string): void {
  const v = target?.alive && target.teamId === k.teamId && !isOffField(target) ? target : k;
  shiftBar(battle, v, KUZU.pull, skill);
  protect(battle, k, v, KUZU.allyGuard, skill);
  protect(battle, k, k, KUZU.selfGuard, skill);
}

// ───────────────────────── Illusion ─────────────────────────

const guarded = new WeakSet<Entity>();
/** Every status goes through Entity.addStatus: buffs and debuffs stop there under Illusion. */
function guardStatuses(battle: any, v: Entity): void {
  if (guarded.has(v)) return;
  guarded.add(v);
  const add = v.addStatus.bind(v);
  v.addStatus = (def, sourceId, stacks = 1, duration = 1, effects = [], cap = null): ActiveStatus => {
    if (!v.hasStatus(ILLUSION_ID) || !/^(BUFF|DEBUFF)/.test(String(def.category))) return add(def, sourceId, stacks, duration, effects, cap);
    battle.trace.push({ t: "IMMUNE", src: sourceId, dst: v.id, status: def.id, name: def.name, by: ILLUSION_ID, kind: "OFF_FIELD" });
    return { def, sourceId, stacks, cap, remaining: duration, effects: [], tag: "blocked:" + def.id };
  };
}

function hide(battle: any, k: Entity, v: Entity): void {
  for (const st of v.statuses.filter(s => String(s.def.category).startsWith("DEBUFF") && s.def.removable !== false)) dropStatus(battle, v, st, k, "DEBUFF", ORIGIN);
  const pos: number | undefined = battle.timeline.get(v.id)?.pos;
  guardStatuses(battle, v);
  v.addStatus(illusionDef(), k.id, 1, PERSIST, [], 1);
  setNote(v, N_POS, pos ?? "none");
  setNote(v, OFF_FIELD, "5976");
  v.setTargetable(false, "ILLUSION");
  battle.timeline.remove(v.id);   // position locked: it goes back there on release
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: v.id, status: ILLUSION_ID, name: ILLUSION, category: StatusCategory.COMMON_MARK, duration: null, ref: "tips_5976", known: true, skill: ORIGIN });
}

/** The ally is back on the field (a defeated one only drops the off-field flags). */
function release(battle: any, v: Entity, why: string): void {
  const st = statusOn(v, ILLUSION_ID);
  if (!st) return;
  const pos = noteValue(v, N_POS);
  v.expireStatus(st);
  setNote(v, N_POS, null);
  setNote(v, OFF_FIELD, null);
  v.setTargetable(true, "ILLUSION_END");
  if (v.alive && pos !== null && pos !== "none" && !battle.timeline.has(v.id)) battle.timeline.add(v.id, () => v.speed, Number(pos));
  battle.trace.push({ t: "STATUS_EXPIRE", id: v.id, status: ILLUSION_ID, name: ILLUSION, reason: why });
}

// ───────────────────────── Great Demon Form ─────────────────────────

function syncWard(k: Entity): void {
  const isUp = k.alive && inForm(k) && k.hp > k.maxHp * KUZU.wardAbove;
  if (isUp !== k.hasStatus(WARD_ID)) setStackedStatus(k, wardDef(), isUp ? 1 : 0, 1, k.id, []);
}

function enterForm(battle: any, k: Entity): void {
  setNote(k, N_HP, k.hp);
  for (const st of k.statuses.filter(s => s.def.id !== POWER_ID)) dropStatus(battle, k, st, k, "ALL", ORIGIN);
  settleCuts(battle, k);   // a max HP cut leaves with its status, before the real max HP is noted
  setNote(k, N_MAX, k.maxHp);
  k.maxHp = Number(k.base.atk) * KUZU.formHp;
  k.hp = k.maxHp;
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: ORIGIN, effect: "进入" + FORM });
}

/** Back to the normal form with the HP held before (`isDead`: only the bookkeeping). */
function leaveForm(battle: any, k: Entity, why: string, isDead = false): void {
  const hp = Number(noteValue(k, N_HP)), maxHp = Number(noteValue(k, N_MAX));
  if (!(maxHp > 0)) return;
  setNote(k, N_HP, null);
  setNote(k, N_MAX, null);
  for (const id of [FORM_ID, WARD_ID]) { const st = statusOn(k, id); if (st) k.expireStatus(st); }
  k.maxHp = Math.max(1, maxHp - maxHpCutOn(k));   // a cut taken in the form goes on
  if (!isDead) { k.hp = Math.min(k.maxHp, Math.max(1, hp)); k.hpZero = false; }
  battle.trace.push({ t: "FORM_RETURN", id: k.id, name: FORM, reason: why });
  illusionedBy(battle, k).forEach(v => release(battle, v, why));
}

/** Per-ally numbers of the form; the HP ratio is kept when the number of allies changes. */
function syncForm(battle: any, k: Entity): void {
  const n = illusionedBy(battle, k).length;
  if (n === 0) return leaveForm(battle, k, "NO_ILLUSION_LEFT");
  const ratio = k.hp / k.maxHp;
  setStackedStatus(k, formDef(), n, KUZU.powerCap, k.id, [
    { prop: "atk", value: KUZU.atkPer, mode: "ADD_RATE" }, { prop: "def", value: KUZU.defPer, mode: "ADD_RATE" },
    { prop: "spd", value: KUZU.spdPer, mode: "ADD_RATE" }, { prop: "crid", value: KUZU.cridPer, mode: "FIXED" },
  ]);
  k.maxHp = Math.max(1, Number(k.base.atk) * KUZU.formHp * (1 + KUZU.hpPer * n) - maxHpCutOn(k));
  k.hp = k.maxHp * ratio;
  syncWard(k);
}

// ───────────────────────── Return to Origin ─────────────────────────

const candidates = (battle: any, k: Entity): Entity[] => (battle.teams[k.teamId].members as Entity[])
  .filter(v => v.id !== k.id && v.alive && !isSummonUnit(v) && !isOffField(v) && v.caps.canBeTargeted && !inForm(v));
const hasRoom = (battle: any, k: Entity): boolean => powerOf(k) > 0 && illusionedBy(battle, k).length < KUZU.maxIllusions && candidates(battle, k).length > 0;
const strongest = (list: Entity[]): Entity | null => list.reduce<Entity | null>((a, b) => (!a || atkForTargeting(b) > atkForTargeting(a) ? b : a), null);

export const originSkill = Object.freeze({
  name: ORIGIN, cost: 0, selectable: false, index: -1,
  ir: Object.freeze({ id: "597_02o", charId: 597, name: ORIGIN, cost: 0, hits: 1, targeting: ["友方目标"], damage: [] }),
  pickTarget: (battle: any, k: Entity): Entity | null => {
    const list = candidates(battle, k), chosen = strongest(list);
    battle.trace.push({ t: "AI_TARGET", actor: k.id, skill: ORIGIN, pool: "ALLY", rule: "攻击力从高到低依次幻化友方式神", applied: !!chosen, candidates: list.map(v => v.id), chosen: chosen?.id ?? null });
    return chosen;
  },
  execute: async (battle: any, k: Entity, v: Entity): Promise<void> => {
    if (!bettingActive() || !hasRoom(battle, k) || !candidates(battle, k).includes(v)) return;
    k.usedSkills.add(ORIGIN);
    battle.trace.push({ t: "SKILL_CAST", actor: k.id, skill: ORIGIN, cost: 0, target: v.id, hits: 1 });
    recordCast(k, ORIGIN, { targetId: v.id, paid: 0, fellBack: false });
    setPower(battle, k, powerOf(k) - 1, ORIGIN);
    hide(battle, k, v);
    if (!inForm(k)) enterForm(battle, k);
    syncForm(battle, k);
    grantExtraTurn(battle, k, ORIGIN);
  },
});

// ───────────────────────── skill 3 ─────────────────────────

async function strikeAll(battle: any, k: Entity, foes: Entity[], ratio: number, name: string, n: number, hurt: Entity[]): Promise<void> {
  await battle.withinResolution({ id: "HIT:" + name + "#" + n, type: "HIT" }, async () => {
    for (const v of foes) {
      if (!v.alive) continue;
      if (!hurt.includes(v)) hurt.push(v);
      await battle.damage(k, v, k.prop("atk") * ratio / 100, DamageType.NORMAL, 1, null);
    }
  });
}

/** ATK percent each enemy takes from attack `n` of 终式·破空. */
export function finalRatio(n: number, allies: number, enemies: number, ownTeam: number): number {
  const ratio = KUZU.finalRatio + (n === KUZU.finalHits ? KUZU.lastBonus[allies] ?? 0 : 0);
  const fewer = Math.max(0, 1 - KUZU.fewerCut * Math.max(0, ownTeam - enemies));
  return ratio * fewer / Math.max(1, enemies);
}

async function finalForm(battle: any, k: Entity, x: any, hurt: Entity[]): Promise<void> {
  const allies = illusionedBy(battle, k).length;
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: FINAL, effect: "幻化" + allies + "名式神" });
  await battle.heal(k, k, Number(k.base.atk) * KUZU.finalHeal, { recover: true });
  syncWard(k);
  for (let n = 1; n <= KUZU.finalHits && k.alive; n++) {
    const foes = targetableFoes(battle, k);
    if (!foes.length) return;
    await strikeAll(battle, k, foes, finalRatio(n, allies, foes.length, battle.teams[k.teamId].members.length), x.name, n, hurt);
  }
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== SHADOW) return null;
  return {
    kind: "KUZUNOHA597",
    run: async (battle, k, hurt) => {
      if (inForm(k)) await finalForm(battle, k, x, hurt);
      else await strikeAll(battle, k, targetableFoes(battle, k), KUZU.aoeRatio, x.name, 1, hurt);
    },
  };
}

function afterCast(battle: any, k: Entity, x: any, target?: Entity): boolean {
  if (!bettingActive() || (x?.id !== FERRY && x?.id !== SHADOW) || !isKuzunoha(k)) return false;
  if (x.id === FERRY) ferry(battle, k, target, x.name);
  if (k.alive && isUniqueOwner(battle, k)) setPower(battle, k, powerOf(k) + 1, x.name);
  return true;
}

// ───────────────────────── AI ─────────────────────────

function ruleSkill(battle: any, k: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isKuzunoha(k)) return null;
  if (hasRoom(battle, k)) return { skill: originSkill, rule: "葛叶: 可幻化友方 → 归源术 (KB AI note)" };
  const ult = skillById(k, SHADOW), cost = costOf(ult);
  if (!(cost > 0) || battle.teams[k.teamId].orbs.canPay(cost)) return { skill: ult, rule: "葛叶: 鬼火充足时 → 3技能 (KB AI)" };
  return { skill: skillById(k, FERRY), rule: "葛叶: 鬼火不足时 → 2技能 (KB AI)" };
}

const battleOf = new WeakMap<Entity, any>();
function target(k: Entity, x: any): { target: Entity; rule: string } | null {
  const battle = battleOf.get(k);
  if (!bettingActive() || x?.id !== FERRY || !isKuzunoha(k) || !battle) return null;
  const pool = candidates(battle, k);
  if (!pool.length) return { target: k, rule: "葛叶: 无其他友方 → 自身" };
  battle.rng.expect("kuzunoha597_ferry");
  return { target: battle.rng.pick(pool) ?? pool[0], rule: "葛叶: 随机友方 (KB AI)" };
}

// ───────────────────────── installation ─────────────────────────

function onDeath(battle: any, dead: Entity | undefined): void {
  if (!dead || dead.alive) return;
  if (isKuzunoha(dead)) leaveForm(battle, dead, "DEFEATED", true);
  const st = statusOn(dead, ILLUSION_ID);
  if (!st) return;
  release(battle, dead, "DEFEATED");
  const k = (battle.teams[dead.teamId].members as Entity[]).find(e => e.id === st.sourceId);
  if (k?.alive && inForm(k)) syncForm(battle, k);
}

function installOn(battle: any, k: Entity): void {
  battleOf.set(k, battle);
  const own = (id: string, code: string, fn: (ctx: any) => void, passive: boolean): void =>
    registerOwnerHandler(battle, "betting:597:" + id + ":" + k.id, k.id, code, fn, "SELF", { passive });
  own("opening", EV.BATTLE_START, () => protect(battle, k, k, KUZU.selfGuard, "渡灵"), true);
  own("onibi", EV.TURN_START, ctx => {
    const n = illusionedBy(battle, k).length;
    if (isRealTurn(ctx?.type) && n > 0) gainOrbs(battle, k, k.teamId, n, FORM);
  }, false);
  own("lethal", EV.DEATH_PREVENTION, hook => {
    if (hook?.target?.id !== k.id || hook.prevented || !inForm(k)) return;
    hook.prevented = true;
    leaveForm(battle, k, "LETHAL");
  }, false);
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isKuzunoha);
  if (!units.length) return [];
  [powerDef, guardDef, spdDef, formDef, wardDef, illusionDef].forEach(def => def());
  installTurnTracker(battle);
  for (const code of [EV.IMMUNE, EV.BEFORE_DAMAGE, EV.STATUS_ADD, EV.TURN_START, EV.SKILL_END, EV.TURN_END]) {
    ensureGlobalHandler(battle, "betting:597:guard:" + code, code, () => dropEmptyGuards(battle));
  }
  ensureGlobalHandler(battle, "betting:597:guard:used", EV.ACTION_END, () => dropUsedGuards(battle));
  ensureGlobalHandler(battle, "betting:597:guard:absorbed", EV.IMMUNE, ctx => countAbsorbed(battle, ctx));
  if (!battle.bus.hasHandler("betting:597:guard:cap")) {
    battle.bus.register({ id: "betting:597:guard:cap", ownerId: 0, code: EV.BEFORE_DAMAGE, range: "ALL", priority: LAST, passive: false, fn: async (ctx: any) => capGuard(battle, ctx) });
  }
  for (const code of [EV.AFTER_DAMAGE, EV.HEAL, EV.RECOVER, EV.HP_LOSS, EV.SKILL_END, EV.TURN_START]) {
    ensureGlobalHandler(battle, "betting:597:ward:" + code, code, () => units.forEach(syncWard));
  }
  ensureGlobalHandler(battle, "betting:597:death", EV.DEATH, ctx => onDeath(battle, ctx?.target));
  return units.map(k => {
    installOn(battle, k);
    return { entityId: k.id, mechanic: "渡灵 +30% bar, Fox Clan Protection (3 / 1 stacks, 225% initial ATK), +65 SPD per gain · 归源术: allies under Illusion (each uses up 1 Nine-Tail Power), Great Demon Form with its own HP bar, new turn · 终式·破空 3 x 300% split" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [FERRY]: { note: "渡灵: the ally's bar, Protection, SPD and Nine-Tail Power run in betting-kuzunoha597.ts (compiled: Kuzunoha's own bar, two marks without effect)", patch: { timeline: [], statusRefConditionOnly: [0, 1] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  target,
  install,
};
