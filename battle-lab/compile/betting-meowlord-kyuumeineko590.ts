// compile/betting-meowlord-kyuumeineko590.ts — 妙主九命猫 (SP 590, Global "Meowlord Kyuumei Neko") at max skill level. MAX (betting) only.
//
// Sources: data/kb/shikigami.full.json 590_01..590_03 (+ upgrade lines), buff 5901_1 国王形态, tips 3 控制 / 11 唯一效果 / 15 维持 /
// 5901 阴阳师喵 (guard order Seimei, Hiromasa, Kagura, Yaobikuni); vdlonmyoji hero 590 (same text; sub-skill 5904 速速护驾: 25% ATK,
// no souls); onmyojicltl page (official notes, translated): the four cat effects and 猫妖·报仇; KB AI row 590 (no duel note).
// Before this module King Form had no numbers and lasted 1 turn, no cat ever appeared, 猫的报仇 missed the cats' hits, nothing
// reacted to controls or lethal damage, and the AI recast 国王驾到 again and again without ever using 猫的报仇.
//   毛呼毛呼 (590_01) · 125% ATK (L5): compiled, kept.
//   国王驾到 (590_02, 1 onibi, unique effect per side; free at battle start) · King Form for 4 of Neko's turns: 40% less damage
//        taken, +1% crit damage per 1% effect RES (max +300%); the cats on guard stay 1 turn longer.
//        King Form, an enemy controls a non-summon ally: +1 cat (1 turn) and 速速护驾 on the source, once per turn, lowest HP
//        source first. Neko controlled: 2 cats leave instead and every control is removed.
//        Every 4 debuffs cast by enemies: +1 cat and 速速护驾 on that enemy. 4 cats: +150 SPD, bar cannot be pushed back.
//   速速护驾 · Neko and each cat hit once for 25% x (1 + 8% per cat) (no souls). Seimei: +30% damage taken, 1 turn. Hiromasa: 2 more
//        hits. Kagura: Neko takes 30% less damage, 1 turn. Yaobikuni: dispels 2 debuffs / controls of a random ally.
//   猫的报仇 (590_03, 3 onibi) · 2 x 70% ATK, then Neko and each cat 1 x 135% (L4).
//   猫妖·报仇 · first lethal damage (one more time with 3+ cats, who then leave): 50% HP, controls removed, immune to damage until
//        the attack is over, then a free 猫的报仇 on the damage source.
//   AI   · KB rows: no King Form => 国王驾到, else 猫的报仇 (highest HP enemy), else 毛呼毛呼.
// Readings (unverified — listed in the coverage note):
//   · "伤害系数提升8%" multiplies: 25% x 1.32 with 4 cats (user ruling 2026-12-31). "速度提升150点" (KB) over "+150%" (translation).
//   · Reactions run when the action that caused them is over. An action-prevented Neko without 2 cats does not react.
//   · Refreshed debuffs and controls count as debuffs cast, resisted ones do not. Debuffs on summons count too.
//   · Cat effects belong to 速速护驾 only. Seimei's debuff is contested by effect RES. Yaobikuni picks any non-summon ally.
//   · The second save works once per battle (user ruling 2026-12-31). All reactions are sealed by passive suppression, King Form is not.
// Not modelled: nothing duel-relevant.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  applyContested, bettingActive, clearControls, entityById, isControlDef, isDebuffOrControl, isSummonUnit, isVictim, markDef, noteValue,
  passiveSuppressed, registerOwnerHandler, setNote, setStackedStatus, skillById, targetableFoes, untargetableInBetting,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { onBarAdjust } from "./betting-bar.ts";

export const MEOWLORD = Object.freeze({
  kingTurns: 4, kingDr: 0.4, critPerRes: 1, critCap: 3, catTurns: 1, cleanseCats: 2, debuffsPerCat: 4, allCatsSpd: 150,
  guardRatio: 25, guardPerCat: 0.08, seimeiVuln: 0.3, hiromasaExtra: 2, kaguraDr: 0.3, yaoDispels: 2,
  clawHits: 2, clawRatio: 70, followRatio: 135, saveHp: 0.5, saveCats: 3, saves: 2,
});
const KING_SKILL = "590_02", REVENGE_SKILL = "590_03", TAG = "betting:590:";
export const KING_ID = "bet:5901_1", REVENGE_ID = "bet:5910_1", SWIFT_GUARD = "速速护驾";
const ALL_CATS_ID = "bet:590_all_cats", SEIMEI_ID = "bet:590_seimei", KAGURA_ID = "bet:590_kagura";
const CATS = Object.freeze(["晴明喵", "博雅喵", "神乐喵", "八百比丘尼喵"]);
const [SEIMEI, HIROMASA, KAGURA, YAOBIKUNI] = [0, 1, 2, 3];
export const CAT_IDS: readonly string[] = Object.freeze(CATS.map((_, i) => "bet:590_cat" + (i + 1)));
const N_DEBUFFS = "bet590:debuffs=", N_TURN = "bet590:guard-turn=", N_SAVED = "bet590:saved=";

const kingDef = () => markDef({ id: KING_ID, name: "国王形态", category: StatusCategory.BUFF_STATE, durationPolicy: "SOURCE_TURN", dispellable: true, removable: true,
  desc: "【增益、状态】获得40%减伤，且每有1%效果抵抗，获得1%暴击伤害（至多获得300%暴击伤害）。" }, StatusBook);
const catDef = (i: number) => markDef({ id: CAT_IDS[i], name: CATS[i] + "·护驾", category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  desc: "阴阳师喵护驾。" }, StatusBook);
const allCatsDef = () => markDef({ id: ALL_CATS_ID, name: "阴阳师喵·齐聚", category: StatusCategory.BUFF_MARK,
  desc: "阴阳师喵均处于护驾状态：速度提升150点，免疫行动条击退。" }, StatusBook);
const seimeiDef = () => markDef({ id: SEIMEI_ID, name: "晴明喵·易伤", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN", dispellable: true, removable: true,
  desc: "受到伤害增加30%，持续1回合。" }, StatusBook);
const kaguraDef = () => markDef({ id: KAGURA_ID, name: "神乐喵·减伤", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN", dispellable: true, removable: true,
  desc: "受到伤害减少30%，持续1回合。" }, StatusBook);
const revengeDef = () => markDef({ id: REVENGE_ID, name: "猫妖·报仇", category: StatusCategory.BUFF_MARK, immuneTo: ["DAMAGE"],
  desc: "免疫所有伤害，解除自身所有控制，恢复至50%生命，并对伤害来源施放「猫的报仇」。" }, StatusBook);

export const isMeowlord = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, KING_SKILL) && !!skillById(e, REVENGE_SKILL);
export const inKingForm = (k: Entity): boolean => k.hasStatus(KING_ID);
/** Indexes of the cats on guard, in the fixed order. */
export const catsOf = (k: Entity): number[] => CATS.map((_, i) => i).filter(i => k.hasStatus(CAT_IDS[i]));

/** tips_11: only the first living copy of a side runs 国王驾到. */
const isOwner = (battle: any, k: Entity): boolean =>
  k.alive && !(battle.teams[k.teamId].members as Entity[]).some(m => m.alive && m.id < k.id && isMeowlord(m));

/** Unit whose real turn is closing while reactions run: its durations are counted right after. */
const closing = new WeakMap<object, number>();
const turnsFor = (battle: any, e: Entity, n: number): number => n + (inOwnTurn(battle, e) || closing.get(battle) === e.id ? 1 : 0);

// ───────────────────────── King Form and cats ─────────────────────────

/** Keeps the crit damage equal to the current effect RES and the 4-cat bonus in line with the cats on guard. */
function sync(k: Entity): void {
  const king = k.statuses.find(s => s.def.id === KING_ID);
  if (king) setKing(k, king.remaining);
  const isFull = catsOf(k).length === CATS.length && !passiveSuppressed(k);
  if (isFull !== k.hasStatus(ALL_CATS_ID)) setStackedStatus(k, allCatsDef(), isFull ? 1 : 0, 1, k.id, [{ prop: "spd", value: MEOWLORD.allCatsSpd, mode: "FIXED" }]);
}

function setKing(k: Entity, turns: number): void {
  const crid = Math.min(MEOWLORD.critCap, Math.max(0, k.prop("efr")) * MEOWLORD.critPerRes);
  setStackedStatus(k, kingDef(), 1, 1, k.id, [{ prop: "dmgTakenD", value: -MEOWLORD.kingDr, mode: "FIXED" }, { prop: "crid", value: crid, mode: "FIXED" }], turns);
}

function arrive(battle: any, k: Entity): void {
  const turns = turnsFor(battle, k, MEOWLORD.kingTurns);
  setKing(k, turns);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: k.id, status: KING_ID, name: "国王形态", category: StatusCategory.BUFF_STATE, duration: turns, ref: "5901_1", known: true, skill: "国王驾到" });
  for (const st of k.statuses) if (CAT_IDS.includes(st.def.id)) st.remaining += 1;
}

export function awakenCat(k: Entity, i: number, turns: number): void {
  k.addStatus(catDef(i), k.id, 1, turns, [], 1);
  sync(k);
}

/** Wakes the first cat that is not on guard (nothing when all four are). */
function awakenNext(battle: any, k: Entity, reason: string): void {
  const next = CAT_IDS.findIndex(id => !k.hasStatus(id));
  if (next < 0) return;
  awakenCat(k, next, turnsFor(battle, k, MEOWLORD.catTurns));
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "国王驾到", target: k.id, effect: reason + "：唤醒" + CATS[next] + "护驾" });
}

/** The last cats in the order leave first. */
function dismissCats(battle: any, k: Entity, n: number, reason: string): void {
  const leaving = catsOf(k).slice(-n).map(i => CAT_IDS[i]);
  for (const st of k.statuses.filter(s => leaving.includes(s.def.id))) {
    k.expireStatus(st);
    battle.trace.push({ t: "STATUS_EXPIRE", id: k.id, status: st.def.id, name: st.def.name, reason });
  }
  sync(k);
}

// ───────────────────────── 速速护驾 ─────────────────────────

function dispelRandomAlly(battle: any, k: Entity): void {
  const allies = (battle.teams[k.teamId].aliveAll() as Entity[]).filter(e => !isSummonUnit(e));
  battle.rng.expect("meowlord_yaobikuni");
  const ally = battle.rng.pick(allies) as Entity | undefined;
  if (!ally) return;
  const picked = ally.statuses.filter(s => isDebuffOrControl(s.def) && s.def.dispellable).slice(0, MEOWLORD.yaoDispels);
  for (const st of picked) {
    if (!ally.expireStatus(st)) continue;
    const row = { status: st.def.id, name: st.def.name, by: "DISPEL", side: "ALLY", what: "DEBUFF_OR_CONTROL", src: k.id, skill: SWIFT_GUARD };
    battle.trace.push({ t: "STATUS_REMOVE", id: ally.id, ...row });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: ally, ...row }, ally.id, ally.teamId);
  }
}

async function catEffect(battle: any, k: Entity, v: Entity, cat: number): Promise<void> {
  if (cat === SEIMEI) await applyContested(battle, k, v, seimeiDef(), null, turnsFor(battle, v, 1), [{ prop: "dmgTakenD", value: MEOWLORD.seimeiVuln, mode: "FIXED" }], { skill: SWIFT_GUARD, cap: 1 });
  if (cat === KAGURA) setStackedStatus(k, kaguraDef(), 1, 1, k.id, [{ prop: "dmgTakenD", value: -MEOWLORD.kaguraDr, mode: "FIXED" }], turnsFor(battle, k, 1));
  if (cat === YAOBIKUNI) dispelRandomAlly(battle, k);
}

const guardSkill = Object.freeze({
  name: SWIFT_GUARD, cost: 0, selectable: false, index: -1,
  ir: Object.freeze({ id: "590_04", charId: 590, name: SWIFT_GUARD, cost: 0, hits: 1, damage: [{ ratio: MEOWLORD.guardRatio, type: DamageType.NORMAL, base: "atk" }] }),
  execute: async (battle: any, k: Entity, v: Entity): Promise<void> => {
    const cats = catsOf(k);
    const ratio = MEOWLORD.guardRatio / 100 * (1 + MEOWLORD.guardPerCat * cats.length);
    battle.trace.push({ t: "SKILL_CAST", actor: k.id, skill: SWIFT_GUARD, cost: 0, target: v.id, hits: 1 });
    let n = 0;
    const hit = async (): Promise<void> => {
      if (!v.alive || !k.alive) return;
      await battle.withinResolution({ id: "HIT:" + SWIFT_GUARD + "#" + ++n, type: "HIT" }, () =>
        dealDamage(battle, { source: k, target: v, base: k.prop("atk") * ratio, rate: 1, type: DamageType.NORMAL, noSoul: true }));
    };
    await hit();
    for (const cat of cats) {
      if (!v.alive || !k.alive) return;
      for (let h = 0; h < (cat === HIROMASA ? 1 + MEOWLORD.hiromasaExtra : 1); h++) await hit();
      await catEffect(battle, k, v, cat);
    }
  },
});

async function swiftGuard(battle: any, k: Entity, v: Entity | null): Promise<void> {
  if (!v?.alive || !k.alive || untargetableInBetting(v) || isActionPrevented(k.statusDefs())) return;
  await battle.runPseudoTurn(k, TurnType.PSEUDO_TURN, { skill: guardSkill, target: v });
}

// ───────────────────────── reactions to debuffs ─────────────────────────

interface Pending { controlled: Entity[]; self: boolean; quota: Entity[] }
const emptyPending = (): Pending => ({ controlled: [], self: false, quota: [] });
const pendingOf = new WeakMap<Entity, Pending>();
const reacting = new WeakSet<Entity>();

const seen = new WeakSet<object>();

/** The status a STATUS_ADD event is about (the event has no source): the first new one of that id, the last one on a refresh. */
function addedStatus(v: Entity, ctx: any): any {
  const same = v.statuses.filter(s => s.def.id === ctx.status);
  const st = (ctx.merged ? undefined : same.find(s => !seen.has(s))) ?? same[same.length - 1];
  if (st) seen.add(st);
  return st;
}

/** Records what an enemy's debuff on Neko's side will trigger; reactions run when the action is over. */
function onStatusAdd(battle: any, k: Entity, ctx: any): void {
  const v: Entity | undefined = ctx?.entity;
  if (!bettingActive() || !v || v.teamId !== k.teamId || !isOwner(battle, k)) return;
  const st = addedStatus(v, ctx);
  if (!st || !isDebuffOrControl(st.def) || entityById(battle, st.sourceId)?.teamId !== 1 - k.teamId) return;
  const src = entityById(battle, st.sourceId)!;
  const old = pendingOf.get(k) ?? emptyPending();
  const isControl = inKingForm(k) && isControlDef(st.def);
  const count = Number(noteValue(k, N_DEBUFFS) ?? 0) + 1;
  const isFourth = count >= MEOWLORD.debuffsPerCat;
  setNote(k, N_DEBUFFS, isFourth ? 0 : count);
  pendingOf.set(k, {
    controlled: isControl && v.id !== k.id && !isSummonUnit(v) ? [...old.controlled, src] : old.controlled,
    self: old.self || (isControl && v.id === k.id),
    quota: isFourth ? [...old.quota, src] : old.quota,
  });
}

/** The controlling enemy with the lowest HP; when none is left on the field, the lowest-HP enemy. */
function guardTarget(battle: any, k: Entity, sources: Entity[]): Entity | null {
  const foes = targetableFoes(battle, k);
  const alive = foes.filter(f => sources.includes(f));
  return [...(alive.length ? alive : foes)].sort((a, b) => a.hp - b.hp)[0] ?? null;
}

async function answer(battle: any, k: Entity, p: Pending): Promise<void> {
  if (p.self && catsOf(k).length >= MEOWLORD.cleanseCats) {
    dismissCats(battle, k, MEOWLORD.cleanseCats, "CLEANSE");
    clearControls(battle, k, k, "国王驾到");
  } else if (!p.self && p.controlled.length && !isActionPrevented(k.statusDefs()) && Number(noteValue(k, N_TURN) ?? -1) !== battle.turn) {
    setNote(k, N_TURN, battle.turn);
    awakenNext(battle, k, "敌方控制友方");
    await swiftGuard(battle, k, guardTarget(battle, k, p.controlled));
  }
  for (const src of p.quota) {
    if (!k.alive || isActionPrevented(k.statusDefs())) return;
    awakenNext(battle, k, "敌方施放4次减益");
    await swiftGuard(battle, k, src);
  }
}

async function react(battle: any, k: Entity, ctx: any): Promise<void> {
  const p = pendingOf.get(k);
  if (!bettingActive() || !p || reacting.has(k) || !k.alive || isInsideSkill(battle)) return;
  pendingOf.delete(k);
  reacting.add(k);
  const outer = closing.get(battle);
  if (outer === undefined && ctx?.actor && (ctx.type === TurnType.NORMAL || ctx.type === TurnType.NEW_TURN)) closing.set(battle, ctx.actor.id);
  try { await answer(battle, k, p); } finally {
    reacting.delete(k);
    if (outer === undefined) closing.delete(battle);
  }
}

const isInsideSkill = (battle: any): boolean => (battle.resolutionStack ?? []).some((s: any) => s?.type === "SKILL");

// ───────────────────────── 猫妖·报仇 ─────────────────────────

interface Save { killerId: number | null; losesCats: boolean }
const saveOf = new WeakMap<Entity, Save>();

function onLethal(battle: any, k: Entity, hook: any): void {
  if (!bettingActive() || hook?.target?.id !== k.id || hook.prevented) return;
  const saves = Number(noteValue(k, N_SAVED) ?? 0), isFirst = saves === 0;
  if (saves >= MEOWLORD.saves || (!isFirst && catsOf(k).length < MEOWLORD.saveCats)) return;
  setNote(k, N_SAVED, saves + 1);
  hook.prevented = true;
  k.hpZero = false; k.alive = true; k.dead = false;
  k.hp = k.maxHp * MEOWLORD.saveHp;
  setStackedStatus(k, revengeDef(), 1, 1, k.id, []);
  clearControls(battle, k, k, "猫妖·报仇");
  battle.trace.push({ t: "UNDYING", id: k.id, by: REVENGE_ID, keep: "HALF", hp: k.hp, skill: "猫妖·报仇" });
  saveOf.set(k, { killerId: hook.killerId ?? null, losesCats: !isFirst });
}

/** Once the lethal attack is over: free 猫的报仇 on the damage source, then the immunity ends. */
async function settleSave(battle: any, k: Entity): Promise<void> {
  const save = saveOf.get(k);
  if (!save || isInsideSkill(battle)) return;
  saveOf.delete(k);
  clearControls(battle, k, k, "猫妖·报仇");
  const src = entityById(battle, save.killerId), sk = skillById(k, REVENGE_SKILL);
  if (sk && src?.alive && src.teamId !== k.teamId && !untargetableInBetting(src) && !isActionPrevented(k.statusDefs())) {
    battle.trace.push({ t: "SUBCAST", actor: k.id, ref: REVENGE_SKILL, skill: sk.name, target: src.id, clause: "猫妖·报仇：对伤害来源施放「猫的报仇」" });
    await battle.runPseudoTurn(k, TurnType.PSEUDO_TURN, { skill: sk, target: src, free: true });
  }
  if (save.losesCats) dismissCats(battle, k, CATS.length, "SETTLED");
  for (const st of k.statuses.filter(s => s.def.id === REVENGE_ID)) k.expireStatus(st);
}

// ───────────────────────── hooks ─────────────────────────

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== REVENGE_SKILL) return null;
  return {
    kind: "MEOWLORD590_REVENGE",
    run: async (battle, k, hurt, primary) => {
      const v = primary?.alive && isVictim(k, primary) ? primary : targetableFoes(battle, k)[0];
      if (!v) return;
      hurt.push(v);
      const claws = Array<number>(MEOWLORD.clawHits).fill(MEOWLORD.clawRatio);
      const follow = Array<number>(1 + catsOf(k).length).fill(MEOWLORD.followRatio);
      for (const [i, ratio] of [...claws, ...follow].entries()) {
        if (!v.alive || !k.alive) return;
        await battle.withinResolution({ id: "HIT:" + x.name + "#" + (i + 1), type: "HIT" }, () =>
          battle.damage(k, v, k.prop("atk") * ratio / 100, DamageType.NORMAL, 1, null));
      }
    },
  };
}

function afterCast(battle: any, k: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== KING_SKILL || !isMeowlord(k)) return false;
  if (k.alive && isOwner(battle, k)) arrive(battle, k);
  return true;
}

function gate(battle: any, k: Entity, sk: any): string | null {
  if (!bettingActive() || sk?.ir?.id !== KING_SKILL || !isMeowlord(k)) return null;
  return isOwner(battle, k) ? null : "UNIQUE_EFFECT";
}

/** KB rows: 国王驾到 without King Form, else 猫的报仇; both only when affordable. */
function ruleSkill(battle: any, k: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isMeowlord(k)) return null;
  const orbs = Number(battle.teams[k.teamId].orbs.current);
  const king = skillById(k, KING_SKILL), revenge = skillById(k, REVENGE_SKILL), basic = skillById(k, "590_01");
  if (!inKingForm(k) && gate(battle, k, king) === null && costOf(king) <= orbs) return { skill: king, rule: "妙主九命猫: 未处于国王形态 → 国王驾到" };
  if (costOf(revenge) <= orbs) return { skill: revenge, rule: "妙主九命猫: 否则 → 猫的报仇" };
  return basic ? { skill: basic, rule: "妙主九命猫: 鬼火不足 → 普攻" } : null;
}

// ───────────────────────── install ─────────────────────────

const barWrapped = new WeakSet<object>();

/** 4 cats on guard: pushes of the bar are ignored. betting-bar.ts only adjusts increases, so its hook is extended. */
function installBar(battle: any, cats: Entity[]): void {
  onBarAdjust(battle, "590:guard", (_e: Entity, p: number) => p);   // makes sure the shared hook exists
  const hook = battle.timeline.shiftHook;
  if (!hook || barWrapped.has(hook)) return;
  barWrapped.add(hook);
  const shared = hook.adjust;
  hook.adjust = (id: number, percent: number): number => {
    const k = percent < 0 ? cats.find(o => o.id === id) : undefined;
    if (!k || !bettingActive() || !k.alive || passiveSuppressed(k) || catsOf(k).length < CATS.length) return shared(id, percent);
    battle.trace.push({ t: "BAR_IMMUNE", id, percent, by: "阴阳师喵", skill: "国王驾到" });
    return 0;
  };
}

function installOne(battle: any, k: Entity): void {
  const on = (key: string, code: string, fn: (ctx: any) => Promise<void> | void, passive: boolean): void =>
    registerOwnerHandler(battle, TAG + key + ":" + k.id, k.id, code, fn, "ALL", { passive });
  on("start", EV.BATTLE_START, () => { if (isOwner(battle, k)) arrive(battle, k); }, true);
  on("lethal", EV.DEATH_PREVENTION, ctx => onLethal(battle, k, ctx), true);
  on("debuff", EV.STATUS_ADD, ctx => onStatusAdd(battle, k, ctx), true);
  for (const code of [EV.SKILL_SELECT, EV.SKILL_END, EV.ACTION_END, EV.TURN_END]) on("settle:" + code, code, () => settleSave(battle, k), false);
  for (const code of [EV.ACTION_END, EV.TURN_END]) on("react:" + code, code, ctx => react(battle, k, ctx), true);
  for (const code of [EV.TURN_START, EV.SKILL_START, EV.STATUS_ADD, EV.STATUS_EXPIRE, EV.STATUS_REMOVE]) on("sync:" + code, code, () => { if (bettingActive()) sync(k); }, false);
}

function install(battle: any, entities: Entity[]): Installed {
  const cats = bettingActive() ? entities.filter(isMeowlord) : [];
  if (!cats.length) return [];
  installTurnTracker(battle);
  cats.forEach(k => installOne(battle, k));
  installBar(battle, cats);
  return cats.map(k => ({ entityId: k.id, mechanic: "King Form at start (4 turns: -40% damage taken, crit damage = effect RES, max +300%) · enemy control on an ally / every 4 enemy debuffs: +1 cat + 速速护驾 (25% + 8 per cat, per attacker) · controlled: -2 cats, cleanse · 4 cats: +150 SPD, no push · first lethal (later with 3+ cats): 50% HP + free 猫的报仇" }));
}

export const KIT: BettingKit = Object.freeze({
  patches: Object.freeze({
    [KING_SKILL]: { note: "国王驾到: King Form, the cats and 速速护驾 run in betting-meowlord-kyuumeineko590.ts", patch: { statusRefConditionOnly: [0, 1], purge: [], targeting: ["自身"] } },
  }),
  damageHook, afterCast, ruleSkill, gate, install,
});
