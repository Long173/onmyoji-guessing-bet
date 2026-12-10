// compile/betting-fukengaku.ts — 不见岳 (SSR 379, Global "Fukengaku") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 379_01..379_03 (+ upgrade lines), buff_3792_1 峦纹·云 (Peak Pattern: Cloud),
// buff_3793_1 峦纹·山 (Peak Pattern: Mountain), buff_3796_1 峦纹·山色 (Mountain Hue), buff_3798_1 峦纹·云衣 (Cloud Robe),
// tips_11 唯一效果, tips_7 先机, tips_3 控制效果, KB AI row 379 ("不存在山行结界时 → 3技能") + duel note
// ("回合到时自动续结界"); data/kb/en-text.json (Global, same meaning). Before this module the compiled IR put a kernel
// field that expired on the global turn counter (a few unit actions), applied Cloud Robe twice + Mountain Hue to the
// allies at every cast with no numbers, and none of the passive, the stacks or the L2..L5 lines existed.
//   "Initial" DEF / ATK = the unit's battle-start panel (Entity.base, as betting-nyunai.ts).
//   Layered Peaks (379_01) · 125% (L5, compiled); KB target <20% HP first (compiled). Every cast (counters
//        included) consumes all his Cloud and Mountain stacks after the hit:
//          Cloud: every living ally +3% non-crit damage dealt per stack, total capped at 15% (repeat triggers add up
//                 and refresh), 1 turn (L5 of God of the Ancient Mountain: 2);
//          Mountain: per stack, heals every living ally 100% of his initial DEF; L3: per stack dispels 1 dispellable
//                 control (first) or debuff from a random ally that has one.
//        L5: after the cast, himself +50% Effect RES for 2 turns.
//   God of the Ancient Mountain (379_02, passive, unique per side, sealed by passive suppression) · in the barrier,
//        each ally gaining Cloud Robe ⇒ he +1 Cloud stack, each ally gaining Mountain Hue ⇒ +1 Mountain stack (cap 5
//        each, undispellable marks). L2: his turn start, 50/50 +1 Cloud or +1 Mountain. L4: 先机 +1 Cloud +1 Mountain.
//   Waterside Mountain Trek (379_03, 3 onibi, unique per side) · opens the Mountain Trek barrier, 3 of his turns
//        (closes at the start of his 3rd turn after the opening; closes when he dies). While it stands, for every
//        living ally shikigami (himself included), in its own turns (NORMAL / NEW_TURN; counters ignored):
//          first action in this barrier ⇒ Cloud Robe (ATK + 200% of his initial DEF, at most 40% of the ally's
//              initial ATK) before the hit;
//          later actions: same skill as its previous turn ⇒ Cloud Robe; otherwise (other skill, or no action) ⇒
//              Mountain Hue at the end of the action (shield 350% of his initial DEF + 30% Effect RES).
//        L2: his side takes -25% crit damage. L3: his side deals +25% non-crit damage. L4: every living ally
//        shikigami ATK + 50% of his initial DEF (at most 20% of its own initial ATK). L5: 先机 opens it (free).
//   AI (KB, hand-written) · no Mountain Trek barrier on his side and 3 onibi ⇒ Waterside Mountain Trek; else basic.
// Readings (unverified, listed in the coverage note):
//   · "1 turn" buffs follow the repo convention: +1 when they land in the bearer's own turn (the engine ticks at that
//     turn's end), counted on the bearer's real turns only (the engine no longer ticks pseudo turns; offset removed).
//     Mountain Hue lands at the end of the action and lasts to the end of the bearer's next turn (shield too).
//   · Barrier "3 turns" = until his 3rd own turn start after the opening (so the AI renews it in that turn: "回合到时
//     自动续结界"); the 先机 barrier counts the same way. The opening turn itself is not an ally "action in the barrier".
//   · Stacks are consumed after the basic attack's hit (the attack itself does not benefit). Cloud cap "not exceeding
//     6000% of his initial DEF" is a stat-number cap that never binds a % bonus: ignored.
//   · "Ally" = living non-summon units of his side for buffs / heals / dispels; the damage modifiers (L2 / L3 / Cloud)
//     apply to any unit of his side. Barrier effects come from an active skill: not sealed by passive suppression.
//   · Non-crit bonuses (L3 + Cloud) add up; crit cut multiplies the hit. A second Fukengaku on the same side (tips_11)
//     opens no barrier and gains no stacks.
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { healTarget } from "../kernel/damage.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus, stacksOn,
  noteValue, setNote, passiveSuppressed, grantTimedShield, ensureShieldTicker, isControlDef, isDebuffOrControl, PERSIST,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const FUK = Object.freeze({
  stackCap: 5, cloudPer: 0.03, cloudCapStacks: 5, cloudTurns: 2, mountainHeal: 1.0,
  robeDef: 2.0, robeCap: 0.4, hueShieldDef: 3.5, hueRes: 0.3, buffTurns: 1,
  trekTurns: 3, critCut: 0.25, nonCrit: 0.25, auraDef: 0.5, auraCap: 0.2, resUp: 0.5, resTurns: 2,
});
export const CLOUD_ID = "379_cloud";
export const MOUNTAIN_ID = "379_mountain";
export const ROBE_ID = "379_robe";
export const HUE_ID = "379_hue";
export const CLOUD_DMG_ID = "379_cloud_dmg";
export const AURA_ID = "379_trek_atk";
export const RES_ID = "379_res";
const N_TREK = "379:trek=", N_SERIAL = "379:serial=", N_HOLDER = "379:holder";
const nSeen = (f: Entity) => "379:seen:" + f.id + "=";
const nAct = (f: Entity) => "379:act:" + f.id + "=";
const nLast = (f: Entity) => "379:last:" + f.id + "=";

const cloudDef = () => markDef({ id: CLOUD_ID, name: "峦纹·云", category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  desc: "【通用、印记】上限5层，普攻时消耗所有层数，每消耗1层使全体友方造成的非暴击伤害提升3%，最多提升15%，持续1回合（古山之神L5：2回合）。" }, StatusBook);
const mountainDef = () => markDef({ id: MOUNTAIN_ID, name: "峦纹·山", category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  desc: "【通用、印记】上限5层，普攻时消耗所有层数，每消耗1层为全体友方治疗不见岳初始防御100%的生命，并驱散随机友方1个减益或控制（优先控制）。" }, StatusBook);
const robeDef = () => markDef({ id: ROBE_ID, name: "峦纹·云衣", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】攻击增加不见岳初始防御的200%（增加值不超过自身初始攻击的40%），持续1回合。" }, StatusBook);
const hueDef = () => markDef({ id: HUE_ID, name: "峦纹·山色", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】能吸收不见岳初始防御350%伤害的护盾并提升30%效果抵抗，持续1回合。" }, StatusBook);
const cloudDmgDef = () => markDef({ id: CLOUD_DMG_ID, name: "峦纹·云·增伤", category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  desc: "每层使造成的非暴击伤害提升3%，最多5层（15%）；重复触发时叠加并刷新持续时间。" }, StatusBook);
const auraDef = () => markDef({ id: AURA_ID, name: "山行结界·攻击", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "山行结界中，攻击提升不见岳初始防御的50%（不超过自身初始攻击的20%）。" }, StatusBook);
const resDef = () => markDef({ id: RES_ID, name: "重峦·效果抵抗", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "重峦L5：施放后提升自身50%效果抵抗，持续2回合。" }, StatusBook);

export const isFukengaku = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "379_02") && !!skillById(e, "379_03");
/** The unit whose tips_11 skills take effect on its side. */
export const isHolder = (e: Entity): boolean => isFukengaku(e) && (e.notes ?? []).includes(N_HOLDER);
const turnAction = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";
const initial = (e: Entity, p: string): number => Number(e.base?.[p] ?? 0);
const alliesOf = (battle: any, e: Entity): Entity[] => (battle.teams[e.teamId].members as Entity[]).filter(m => m.alive && !isSummonUnit(m));
const holderOf = (battle: any, teamId: number): Entity | null =>
  (battle.teams[teamId]?.members as Entity[] ?? []).find(m => isHolder(m)) ?? null;
const ownTurnPlus = (battle: any, e: Entity, n: number): number => n + (inOwnTurn(battle, e) ? 1 : 0);

export const trekLeft = (f: Entity): number => Number(noteValue(f, N_TREK) ?? 0);
export const trekUp = (f: Entity): boolean => f.alive && trekLeft(f) > 0;
/** Mountain Trek barrier standing on side `teamId`. */
export const trekOnSide = (battle: any, teamId: number): boolean => { const h = holderOf(battle, teamId); return !!h && trekUp(h); };
const serialOf = (f: Entity): number => Number(noteValue(f, N_SERIAL) ?? 0);

function addTimed(battle: any, src: Entity, dst: Entity, def: any, duration: number, effects: any[], skill: string, stacks = 1, cap = 1): void {
  for (const st of dst.statuses.filter(s => s.def.id === def.id)) dst.expireStatus(st);
  const a = dst.addStatus(def, src.id, stacks, duration, effects, cap);
  battle.trace.push({ t: "STATUS_APPLY", src: src.id, dst: dst.id, status: def.id, name: def.name, category: def.category, duration, ref: def.id, known: true, tag: (a as any)?.tag ?? null, skill, ...(stacks > 1 ? { stacks } : {}) });
}

// ───────────────────────── stacks ─────────────────────────

export function gainStack(battle: any, f: Entity, which: "CLOUD" | "MOUNTAIN", n: number, why: string): number {
  if (!f.alive || !isHolder(f) || passiveSuppressed(f)) return 0;
  const def = which === "CLOUD" ? cloudDef() : mountainDef();
  const next = setStackedStatus(f, def, stacksOn(f, def.id, f.id) + n, FUK.stackCap, f.id, []);
  battle.trace.push({ t: "STACKS", id: f.id, status: def.id, name: def.name, stacks: next, reason: why });
  return next;
}

/** L3: dispels 1 dispellable control (first) or debuff from a random ally that has one. */
function dispelOne(battle: any, f: Entity): void {
  for (const ctrl of [true, false]) {
    const pick = (d: any) => d.dispellable && isDebuffOrControl(d) && (ctrl ? isControlDef(d) : true);
    const pool = alliesOf(battle, f).filter(m => m.statuses.some(s => pick(s.def)));
    if (!pool.length) continue;
    battle.rng.expect("379:l3:" + f.id);
    const v = pool[Math.min(pool.length - 1, Math.floor(battle.rng.next() * pool.length))];
    const st = v.statuses.find(s => pick(s.def))!;
    if (!v.dispel(st.def.id)) return;
    const what = ctrl ? "CONTROL" : "DEBUFF";
    battle.trace.push({ t: "STATUS_REMOVE", id: v.id, status: st.def.id, name: st.def.name, by: "DISPEL", side: "ALLY", what, src: f.id, skill: "古山之神" });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: v, status: st.def.id, name: st.def.name, by: "DISPEL", side: "ALLY", what, src: f.id, skill: "古山之神" }, v.id, v.teamId);
    return;
  }
}

/** Basic attack: consumes every Cloud and Mountain stack. */
export async function consumeStacks(battle: any, f: Entity): Promise<void> {
  const cloud = stacksOn(f, CLOUD_ID, f.id), mountain = stacksOn(f, MOUNTAIN_ID, f.id);
  if (cloud > 0) {
    setStackedStatus(f, cloudDef(), 0, FUK.stackCap, f.id, []);
    battle.trace.push({ t: "PASSIVE_PROC", actor: f.id, skill: "峦纹·云", effect: "普攻消耗" + cloud + "层：全体友方非暴击伤害+" + cloud * 3 + "%（上限15%）" });
    for (const m of alliesOf(battle, f)) {
      const n = Math.min(FUK.cloudCapStacks, stacksOn(m, CLOUD_DMG_ID) + cloud);
      addTimed(battle, f, m, cloudDmgDef(), ownTurnPlus(battle, m, FUK.cloudTurns), [], "峦纹·云", n, FUK.cloudCapStacks);
    }
  }
  if (mountain > 0) {
    setStackedStatus(f, mountainDef(), 0, FUK.stackCap, f.id, []);
    battle.trace.push({ t: "PASSIVE_PROC", actor: f.id, skill: "峦纹·山", effect: "普攻消耗" + mountain + "层：每层治疗全体友方初始防御100%并驱散1个控制/减益" });
    const amount = FUK.mountainHeal * initial(f, "def");
    for (let i = 0; i < mountain; i++) {
      for (const m of alliesOf(battle, f)) await healTarget(battle, f, m, amount);
      dispelOne(battle, f);
    }
  }
}

// ───────────────────────── Mountain Trek barrier ─────────────────────────

function setAura(battle: any, f: Entity, on: boolean): void {
  for (const m of battle.teams[f.teamId].members as Entity[]) {
    for (const st of m.statuses.filter(s => s.def.id === AURA_ID && s.sourceId === f.id)) m.expireStatus(st);
    if (!on || !m.alive || isSummonUnit(m)) continue;
    const v = Math.min(FUK.auraDef * initial(f, "def"), FUK.auraCap * initial(m, "atk"));
    m.addStatus(auraDef(), f.id, 1, PERSIST, [{ prop: "atk", value: v, mode: "FIXED" }], 1);
  }
}

export function openTrek(battle: any, f: Entity, why: string): void {
  if (!f.alive || !isHolder(f)) return;
  setNote(f, N_TREK, FUK.trekTurns);
  setNote(f, N_SERIAL, serialOf(f) + 1);
  setAura(battle, f, true);
  battle.trace.push({ t: "FIELD_OPEN", actor: f.id, field: "山行结界", duration: FUK.trekTurns, skill: "水宿山行", reason: why });
}

export function closeTrek(battle: any, f: Entity, why: string): void {
  if (noteValue(f, N_TREK) === null) return;
  setNote(f, N_TREK, null);
  setAura(battle, f, false);
  battle.trace.push({ t: "FIELD_CLOSE", actor: f.id, field: "山行结界", reason: why });
}

function grantRobe(battle: any, f: Entity, m: Entity, why: string): void {
  const v = Math.min(FUK.robeDef * initial(f, "def"), FUK.robeCap * initial(m, "atk"));
  addTimed(battle, f, m, robeDef(), ownTurnPlus(battle, m, FUK.buffTurns), [{ prop: "atk", value: v, mode: "FIXED" }], "水宿山行·" + why);
  gainStack(battle, f, "CLOUD", 1, "友方获得峦纹·云衣");
}

function grantHue(battle: any, f: Entity, m: Entity): void {
  for (const sh of (m.shields ?? []) as any[]) if (!sh.broken && String(sh.id).startsWith("sh_379hue_")) sh.broken = true;
  // Lands at the end of the action, before the bearer's turn-end tick: +1 so it lasts through its next turn.
  addTimed(battle, f, m, hueDef(), FUK.buffTurns + 1, [{ prop: "efr", value: FUK.hueRes, mode: "FIXED" }], "水宿山行·否则");
  grantTimedShield(battle, f, m, FUK.hueShieldDef * initial(f, "def"), FUK.buffTurns + 1,
    { tag: "379hue", skill: "峦纹·山色", reason: "山行结界", base: "def", ratio: FUK.hueShieldDef * 100 });
  gainStack(battle, f, "MOUNTAIN", 1, "友方获得峦纹·山色");
}

/** One own-turn skill of ally `m`: first action / same skill ⇒ Cloud Robe, otherwise remembered for the action end. */
export function decide(battle: any, f: Entity, m: Entity, skillId: string): void {
  if (noteValue(m, nAct(f)) !== null) return;
  const last = noteValue(m, nLast(f));
  setNote(m, nLast(f), skillId);
  if (!trekUp(f)) { setNote(m, nAct(f), "none"); return; }
  if (noteValue(m, nSeen(f)) !== String(serialOf(f))) {
    setNote(m, nSeen(f), serialOf(f));
    setNote(m, nAct(f), "robe");
    grantRobe(battle, f, m, "首个回合行动");
    return;
  }
  if (last === skillId) { setNote(m, nAct(f), "robe"); grantRobe(battle, f, m, "施放与上一回合相同的技能"); return; }
  setNote(m, nAct(f), "diff");
}

/** End of an own-turn action of ally `m`. */
export function actionEnd(battle: any, f: Entity, m: Entity): void {
  const act = noteValue(m, nAct(f));
  setNote(m, nAct(f), null);
  if (act === null) setNote(m, nLast(f), "-");
  if (!trekUp(f) || !m.alive) return;
  const seen = noteValue(m, nSeen(f)) === String(serialOf(f));
  if (act === "diff" || (act === null && seen)) grantHue(battle, f, m);
}

// ───────────────────────── kit hooks ─────────────────────────

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || !isFukengaku(self)) return false;
  if (x?.id === "379_01") {
    if (isHolder(self)) await consumeStacks(battle, self);
    if (self.alive) addTimed(battle, self, self, resDef(), ownTurnPlus(battle, self, FUK.resTurns), [{ prop: "efr", value: FUK.resUp, mode: "FIXED" }], "重峦");
    return true;
  }
  if (x?.id === "379_03") {
    if (!isHolder(self)) {
      battle.trace.push({ t: "PASSIVE_PROC", actor: self.id, skill: "水宿山行", effect: "唯一效果：同侧已有生效的不见岳，结界不开启" });
      return true;
    }
    openTrek(battle, self, x.name ?? "水宿山行");
    if (inOwnTurn(battle, self)) { setNote(self, nAct(self), "open"); setNote(self, nLast(self), "379_03"); }
    return true;
  }
  return false;
}

/** KB AI: no Mountain Trek barrier on his side ⇒ Waterside Mountain Trek; otherwise / short of onibi ⇒ basic. */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isFukengaku(self)) return null;
  const basic = skillById(self, "379_01"), trek = skillById(self, "379_03");
  const can = (sk: any) => !!sk && (!(costOf(sk) > 0) || battle.teams[self.teamId].orbs.canPay(costOf(sk)));
  if (!trekOnSide(battle, self.teamId) && can(trek)) return { skill: trek, rule: "不见岳: 不存在山行结界时 → 水宿山行 (KB AI)" };
  return basic ? { skill: basic, rule: "不见岳: 结界存在 / 鬼火不足 → 重峦" } : null;
}

function installUnit(battle: any, f: Entity): void {
  const reg = (code: string, ev: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive: boolean) =>
    registerOwnerHandler(battle, "betting:379:" + code + ":" + f.id, f.id, ev, fn, range, { passive });
  const ally = (a: Entity | undefined): a is Entity => !!a && a.alive && a.teamId === f.teamId && !isSummonUnit(a);
  // 先机: L5 barrier (active skill), L4 stacks (passive).
  reg("senki-trek", EV.BATTLE_START, () => openTrek(battle, f, "先机"), "SELF", false);
  reg("senki-stacks", EV.BATTLE_START, () => { gainStack(battle, f, "CLOUD", 1, "L4 先机"); gainStack(battle, f, "MOUNTAIN", 1, "L4 先机"); }, "SELF", true);
  // His turn start: barrier countdown (active), L2 random stack (passive).
  reg("trek-tick", EV.TURN_START, (ctx: any) => {
    if (ctx?.actor?.id !== f.id || !turnAction(ctx) || !trekUp(f)) return;
    const left = trekLeft(f) - 1;
    if (left <= 0) closeTrek(battle, f, "持续回合结束");
    else setNote(f, N_TREK, left);
  }, "SELF", false);
  reg("l2", EV.TURN_START, (ctx: any) => {
    if (ctx?.actor?.id !== f.id || !turnAction(ctx)) return;
    battle.rng.expect("379:l2:" + f.id);
    gainStack(battle, f, battle.rng.testHit(0.5) ? "CLOUD" : "MOUNTAIN", 1, "L2 回合开始");
  }, "SELF", true);
  // Ally own-turn actions inside the barrier.
  reg("act-start", EV.TURN_START, (ctx: any) => { if (ally(ctx?.actor) && turnAction(ctx)) setNote(ctx.actor, nAct(f), null); }, "ALL", false);
  reg("act-skill", EV.SKILL_START, (ctx: any) => {
    if (ally(ctx?.actor) && turnAction(ctx) && ctx?.skill?.ir?.id) decide(battle, f, ctx.actor, String(ctx.skill.ir.id));
  }, "ALL", false);
  reg("act-skill-end", EV.SKILL_END, (ctx: any) => {
    if (ally(ctx?.actor) && turnAction(ctx) && ctx?.skill?.ir?.id) decide(battle, f, ctx.actor, String(ctx.skill.ir.id));
  }, "ALL", false);
  reg("act-end", EV.ACTION_END, (ctx: any) => { if (ally(ctx?.actor) && turnAction(ctx)) actionEnd(battle, f, ctx.actor); }, "ALL", false);
  reg("death", EV.DEATH, (ctx: any) => { if (ctx?.target?.id === f.id) closeTrek(battle, f, "不见岳阵亡"); }, "ALL", false);
}

function installGlobal(battle: any): void {
  // L2 / L3 barrier modifiers + Cloud non-crit bonus.
  ensureGlobalHandler(battle, "betting:379:dmg", EV.BEFORE_DAMAGE, (ctx: any) => {
    const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target, res = ctx?.result;
    if (!res || !(Number(res.final ?? 0) > 0)) return;
    if (!res.isCrit && src) {
      const bonus = FUK.cloudPer * stacksOn(src, CLOUD_DMG_ID) + (trekOnSide(battle, src.teamId) ? FUK.nonCrit : 0);
      if (bonus > 0) res.final *= 1 + bonus;
    }
    if (res.isCrit && dst && trekOnSide(battle, dst.teamId)) res.final *= 1 - FUK.critCut;
  });
  // Mountain Hue's shield goes with the buff.
  ensureGlobalHandler(battle, "betting:379:hue-gone", EV.STATUS_EXPIRE, (ctx: any) => {
    const e: Entity | undefined = ctx?.entity;
    if (!e || ctx?.status !== HUE_ID) return;
    for (const sh of (e.shields ?? []) as any[]) if (!sh.broken && String(sh.id).startsWith("sh_379hue_")) sh.broken = true;
  });
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isFukengaku);
  if (!units.length) return out;
  cloudDef(); mountainDef(); robeDef(); hueDef(); cloudDmgDef(); auraDef(); resDef();
  installTurnTracker(battle);
  ensureShieldTicker(battle);
  installGlobal(battle);
  const sides = new Set<number>();
  for (const f of units) {
    const unique = !sides.has(f.teamId);
    sides.add(f.teamId);
    if (unique && !f.notes.includes(N_HOLDER)) f.notes.push(N_HOLDER);
    if (unique) installUnit(battle, f);
    out.push({ entityId: f.id, mechanic: unique
      ? "Mountain Trek barrier (先机 L5, 3 of his turns, closes on death): first action / same skill ⇒ Cloud Robe (ATK +200% DEF, cap 40% ATK), else Mountain Hue (shield 350% DEF + 30% RES); L2 -25% crit taken, L3 +25% non-crit, L4 ATK +50% DEF (cap 20%) · passive Cloud / Mountain stacks (cap 5, L2 turn start, L4 先机) consumed by basic: +3% non-crit each (cap 15%, 2 turns) / 100% DEF heal + L3 dispel each · Layered Peaks L5 +50% RES · KB AI hand-written"
      : "duplicate on the same side (tips_11): barrier and passive inactive · Layered Peaks L5 +50% RES" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "379_02": { note: "古山之神: Cloud / Mountain stacks, consumption, L2..L5 run in betting-fukengaku.ts (compiled status slots removed)", patch: { statusRefConditionOnly: [0, 1, 2, 3] } },
    "379_03": { note: "水宿山行: Mountain Trek barrier, Cloud Robe / Mountain Hue, L2..L5 run in betting-fukengaku.ts (compiled field and status slots removed)", patch: { field: null, statusRefConditionOnly: [0, 1, 2] } },
  }),
  afterCast,
  ruleSkill,
  install,
};
