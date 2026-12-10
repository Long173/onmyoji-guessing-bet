// compile/betting-hatsune-miku.ts — 初音未来 (collab SSR 563, Global "Hatsune Miku") at max skill level. MAX (betting) only.
//
// Sources: data/kb/shikigami.full.json 563_01..563_03 (+ upgrade lines), buff_5631_1 节奏 (Rhythm: "上限5层，每有1层，
// 提升12%减伤；每消耗1层，使全体友方目标获得5%生命的心之弦，持续2回合"), tips_11 唯一效果 / tips_3 控制效果;
// data/kb/en-text.json (Global: Plucked Strings / Rhythm Rises / Dance Song, Performance, Heartstring); KB AI row 563
// ("第1回合 → 序幕", "第2回合之后满足一定条件 → 盛幕", note "不会施放中幕拉条"); duel aiText "只放初幕".
// The KB has neither the three Dance Song movements nor Performance's effect: they come from launch-era skill pages
// (m.ali213.net/news/gl2402/1335783.html, m.dailiantong.com/news/content_276122.html, m.liqucn.com/article/367415.wml,
// www.18touch.com/news/40705.html, read 2026-12-10): Performance "消耗鬼火1 … 使目标造成的伤害提升X%，同时初音未来获得
// 1层节奏"; Prelude "消耗鬼火3 … 使全体友方提升初始攻击的30%攻击力，维持2回合"; Interlude "消耗鬼火3 … 提升全体友方25%
// 行动条"; Finale "消耗鬼火4 … 获得5点鬼火"; 心之弦 "护盾 … 上限不超过初音未来初始生命的35%". The numbers at max level
// come from the KB upgrade lines (Performance 10%, Prelude 39%, Interlude +39 SPD, Finale 8 onibi, L5 Rhythm for onibi).
// Before this module only Plucked Strings' 120% ran: the passive and Dance Song compiled to nothing (cost 0, no slot)
// and the compiled AI mapped 序幕 to skill index 0 (the normal attack) and 盛幕 to Dance Song.
//   音弦动 Plucked Strings (563_01) · 120% ATK (L5, compiled, kept); L5 +1 Rhythm after the cast (afterCast).
//   音律起 Rhythm Rises (563_02, passive, Effective Exclusively, sealed by passive suppression) · while she is not
//        controlled, every non-summon ally but her that casts a skill (not the normal attack) triggers a Performance:
//        1 onibi from her side, that cast deals +10% damage (L5), she gains 1 Rhythm. Each Rhythm: +10 SPD.
//   节奏 Rhythm (common mark, max 5, undispellable) · each stack −12% damage taken and +10 SPD; each stack consumed ⇒
//        every ally gets a 心之弦 Heartstring shield of 5% of her max HP for 2 bearer turns (dispellable), the
//        Heartstring on one ally capped at 35% of her initial max HP (a new grant tops up the live one).
//   音之舞曲 Dance Song (563_03) · one movement per cast; L5 Rhythm is consumed first in place of the same onibi:
//        Prelude (3 onibi) · every ally +39% ATK (base ATK, L2) for 2 bearer turns.
//        Interlude (3 onibi) · every ally +25% action bar and +39 SPD for 1 bearer turn (L3).
//        Finale (4 onibi) · her side gains 8 onibi (L4).
//   AI (hand-written) · Prelude whenever onibi + Rhythm cover it (KB "第1回合 → 序幕" and duel "只放初幕"), else
//        Plucked Strings. Never Interlude (KB note); Finale's "一定条件" is unspecified and the duel record shows only
//        Prelude, so Finale is never chosen. Gate: Dance Song is blocked while onibi + Rhythm < the movement's cost.
// Readings (unverified, listed in the coverage note):
//   · Movement costs 3 / 3 / 4 and Performance's 1 onibi are the launch-era numbers (the KB lists Dance Song as 0 and
//     the passive as −1); no Performance when her side cannot pay. "施放技能" = an active skill other than the normal
//     attack (the silence reading of the word). The +10% lasts for that cast only.
//   · Performance on an attack is decided at the attack's start (needs the ally's nominal cost + 1 onibi), paid and
//     the Rhythm gained at its end; a non-attack skill triggers it at its end; a cast that fell back to the normal
//     attack (onibi short) neither pays nor gains Rhythm.
//   · Heartstring's "5%生命" = 5% of Miku's max HP (the cap is written on her HP), per consumed stack.
//   · Effective Exclusively: only the living Miku with the lowest unit id on the field performs.
//   · Buff turns count the bearer's turns (+1 when it lands in the bearer's own turn).
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, ensureShieldTicker,
  grantTimedShield, setStackedStatus, stacksOn, gainOrbs, shiftBar, noteValue, setNote, controlsOn, PERSIST,
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";

export const MIKU = Object.freeze({
  perfBoost: 0.10, perfCost: 1, beatCap: 5, beatDr: 0.12, beatSpd: 10,
  heartRatio: 0.05, heartCap: 0.35, heartTurns: 2,
  preludeAtk: 0.39, preludeTurns: 2, interludeBar: 0.25, interludeSpd: 39, interludeTurns: 1, finaleOrbs: 8,
});
export type Movement = "prelude" | "interlude" | "finale";
export const MOVEMENT_COST: Readonly<Record<Movement, number>> = Object.freeze({ prelude: 3, interlude: 3, finale: 4 });
export const MOVEMENT_NAME: Readonly<Record<Movement, string>> = Object.freeze({
  prelude: "音之舞曲·序幕", interlude: "音之舞曲·中幕", finale: "音之舞曲·盛幕",
});
export const BEAT_ID = "bet:5631_1", PERF_ID = "bet:563_perf", PRELUDE_ID = "bet:563_prelude", INTERLUDE_ID = "bet:563_interlude";
export const HEART_TAG = "563hs";
const N_MOVE = "563:movement:", N_TURNS = "563:turns:", N_HP0 = "563:hp0:";

const beatDef = () => markDef({ id: BEAT_ID, name: "节奏", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】上限5层，每有1层，提升12%减伤（并提供10点速度）；每消耗1层，使全体友方目标获得5%生命的心之弦，持续2回合。" }, StatusBook);
const perfDef = () => markDef({ id: PERF_ID, name: "演奏", category: StatusCategory.BUFF_MARK,
  desc: "betting-hatsune-miku: 演奏 — 本次施放的技能造成的伤害提升10%" }, StatusBook);
const preludeDef = () => markDef({ id: PRELUDE_ID, name: "音之舞曲·序幕", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, desc: "【增益、状态】攻击提升初始攻击的39%，维持2回合。" }, StatusBook);
const interludeDef = () => markDef({ id: INTERLUDE_ID, name: "音之舞曲·中幕", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, desc: "【增益、状态】速度提升39点，维持1回合。" }, StatusBook);

export const isMiku = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "563_02") && !!skillById(e, "563_03");
export const beats = (m: Entity): number => stacksOn(m, BEAT_ID, m.id);
export const movementOf = (m: Entity): Movement => (noteValue(m, N_MOVE) as Movement | null) ?? "prelude";
export const selectMovement = (m: Entity, v: Movement): void => setNote(m, N_MOVE, v);
export const ownTurns = (m: Entity): number => Number(noteValue(m, N_TURNS) ?? 0);
const initialHp = (m: Entity): number => Number(noteValue(m, N_HP0) ?? m.maxHp);
const alliesOf = (battle: any, m: Entity): Entity[] => (battle.teams[m.teamId].members as Entity[]).filter(e => e.alive);
const isAttack = (sk: any): boolean => Array.isArray(sk?.ir?.damage) && sk.ir.damage.length > 0;
/** "施放技能" = an active KB skill other than the normal attack (passives and synthetic ids excluded). */
const isSkillCast = (sk: any): boolean => {
  const id = String(sk?.ir?.id ?? "");
  return !!sk && Number(sk.cost) >= 0 && /^\d+_\d+$/.test(id) && !id.endsWith("_01");
};
/** Effective Exclusively: the living Miku with the lowest unit id. */
const performer = (battle: any): Entity | null =>
  ((battle.allEntities() as Entity[]).filter(e => e.alive && isMiku(e)).sort((a, b) => a.id - b.id)[0]) ?? null;
export const heartstringOf = (e: Entity): any =>
  (e.shields ?? []).find((s: any) => !s.broken && String(s.id).startsWith("sh_" + HEART_TAG + "_"));

/** Rhythm to `n` stacks (−12% damage taken and +10 SPD each). */
export function setBeats(battle: any, m: Entity, n: number, why: string): number {
  const before = beats(m);
  const next = setStackedStatus(m, beatDef(), n, MIKU.beatCap, m.id, [
    { prop: "dmgTakenD", value: -MIKU.beatDr, mode: "FIXED" },
    { prop: "spd", value: MIKU.beatSpd, mode: "FIXED" },
  ]);
  battle.trace.push({ t: "STACKS", id: m.id, status: BEAT_ID, name: "节奏", from: before, stacks: next, skill: why, ref: "buff_5631_1" });
  return next;
}

/** Heartstring on every ally for `consumed` Rhythm stacks (one shield per ally, topped up to the cap). */
export function grantHeartstrings(battle: any, m: Entity, consumed: number, why: string): void {
  if (!(consumed > 0)) return;
  ensureShieldTicker(battle);
  const add = m.maxHp * MIKU.heartRatio * consumed, cap = initialHp(m) * MIKU.heartCap;
  for (const a of alliesOf(battle, m)) {
    const turns = MIKU.heartTurns + (inOwnTurn(battle, a) ? 1 : 0);
    const live = heartstringOf(a);
    if (live) {
      const before = live.value;
      live.value = Math.min(cap, live.value + add);
      live.ttl = Math.max(Number(live.ttl ?? 0), turns);
      battle.trace.push({ t: "SHIELD_REFRESH", src: m.id, dst: a.id, shield: live.id, before, value: live.value, cap, skill: why, reason: "心之弦", duration: live.ttl });
      continue;
    }
    grantTimedShield(battle, m, a, Math.min(cap, add), turns, { tag: HEART_TAG, skill: why, reason: "心之弦", base: "maxHp", ratio: MIKU.heartRatio * consumed });
  }
}

// ───────────────────────── Performance ─────────────────────────

/** Attacks under Performance (per battle): actor id → performing Miku id. */
const pending = new WeakMap<object, Map<number, number>>();
const pendingOf = (battle: any): Map<number, number> => {
  let p = pending.get(battle);
  if (!p) { p = new Map(); pending.set(battle, p); }
  return p;
};

/** Is `m` able to perform for this ally cast? */
function canPerform(battle: any, m: Entity, ctx: any): boolean {
  const a: Entity | undefined = ctx?.actor;
  if (!bettingActive() || !a || !m.alive || a.id === m.id || a.teamId !== m.teamId || isSummonUnit(a)) return false;
  if (!isSkillCast(ctx?.skill) || performer(battle)?.id !== m.id) return false;
  return controlsOn(m).length === 0;
}

/** The ally's cast fell back to the normal attack (onibi short): read from the trace of this cast. */
function fellBack(battle: any, a: Entity, sk: any): boolean {
  const tr = battle.trace as any[];
  for (let i = tr.length - 1, n = 0; i >= 0 && n < 400; i--, n++) {
    const t = tr[i];
    if (t?.actor !== a.id) continue;
    if (t.t === "SKILL_FALLBACK" && t.skill === sk?.name) return true;
    if (t.t === "SKILL_CAST" && t.skill === sk?.name) return false;
  }
  return false;
}

/** Performance paid: 1 onibi (a cost of her side) and +1 Rhythm. */
function settlePerformance(battle: any, m: Entity, a: Entity, sk: any): void {
  const orbs = battle.teams[m.teamId].orbs;
  if (!orbs.canPay(MIKU.perfCost)) return;
  const before = orbs.current;
  orbs.pay(MIKU.perfCost, "orb", "COST");
  battle.queueEvent(EV.ORB_COST, { battle, team: m.teamId, actor: m.id, skill: "演奏", amount: MIKU.perfCost, before, after: orbs.current }, m.id, m.teamId);
  battle.trace.push({ t: "ORB_PAY", team: m.teamId, actor: m.id, skill: "演奏", amount: MIKU.perfCost, before, after: orbs.current });
  battle.trace.push({ t: "PASSIVE_PROC", actor: m.id, skill: "演奏", target: a.id, cast: sk?.name ?? null, effect: "伤害+" + Math.round(MIKU.perfBoost * 100) + "%，节奏+1" });
  setBeats(battle, m, beats(m) + 1, "演奏");
}

function onAllySkillStart(battle: any, m: Entity, ctx: any): void {
  if (!canPerform(battle, m, ctx)) return;
  const a: Entity = ctx.actor;
  const need = Math.max(0, Number(ctx.skill?.cost ?? 0)) + MIKU.perfCost;
  if (battle.teams[m.teamId].orbs.current < need) return;
  a.addStatus(perfDef(), m.id, 1, PERSIST, [{ prop: "dmgDealtB", value: MIKU.perfBoost, mode: "FIXED" }], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: m.id, dst: a.id, status: PERF_ID, name: "演奏", category: StatusCategory.BUFF_MARK, known: true, skill: "演奏", cast: ctx.skill?.name ?? null });
  pendingOf(battle).set(a.id, m.id);
}

function onAllySkillEnd(battle: any, m: Entity, ctx: any): void {
  const a: Entity | undefined = ctx?.actor;
  if (!a) return;
  const p = pendingOf(battle);
  const was = p.get(a.id);
  p.delete(a.id);
  if (was !== undefined && was !== m.id) return;
  if (was === undefined && (isAttack(ctx?.skill) || !canPerform(battle, m, ctx))) return;
  if (fellBack(battle, a, ctx.skill)) return;
  settlePerformance(battle, m, a, ctx.skill);
}

/** The +10% lasts for the cast only (also when Miku died or got sealed meanwhile). */
function dropBoost(a: Entity | undefined): void {
  if (!a) return;
  for (const st of [...a.statuses]) if (st.def.id === PERF_ID) a.expireStatus(st);
}

// ───────────────────────── Dance Song ─────────────────────────

function cost(_battle: any, self: Entity, sk: any, base: number): number {
  // The AI passes the skill, execute passes its IR.
  if (!bettingActive() || (sk?.ir?.id ?? sk?.id) !== "563_03" || !isMiku(self)) return base;
  return Math.max(0, base + MOVEMENT_COST[movementOf(self)] - beats(self));
}

function timedBuff(battle: any, m: Entity, a: Entity, def: any, turns: number, effects: Array<{ prop: string; value: number; mode: "FIXED" | "ADD_RATE" }>, skill: string): void {
  for (const st of [...a.statuses]) if (st.def.id === def.id) a.expireStatus(st);
  const n = turns + (inOwnTurn(battle, a) ? 1 : 0);
  a.addStatus(def, m.id, 1, n, effects, 1);
  battle.trace.push({ t: "STATUS_APPLY", src: m.id, dst: a.id, status: def.id, name: def.name, category: def.category, duration: n, known: true, skill });
}

/** One Dance Song movement (Rhythm consumed first, then the effect). */
export async function playMovement(battle: any, m: Entity, v: Movement): Promise<void> {
  const name = MOVEMENT_NAME[v];
  const used = Math.min(beats(m), MOVEMENT_COST[v]);
  battle.trace.push({ t: "SKILL_VARIANT", actor: m.id, skill: "音之舞曲", variant: name, cost: MOVEMENT_COST[v], rhythmUsed: used });
  if (used > 0) {
    setBeats(battle, m, beats(m) - used, name + "·L5");
    grantHeartstrings(battle, m, used, "节奏·消耗");
  }
  if (v === "finale") { gainOrbs(battle, m, m.teamId, MIKU.finaleOrbs, name); return; }
  for (const a of alliesOf(battle, m)) {
    if (v === "prelude") {
      timedBuff(battle, m, a, preludeDef(), MIKU.preludeTurns, [{ prop: "atk", value: MIKU.preludeAtk, mode: "ADD_RATE" }], name);
      continue;
    }
    timedBuff(battle, m, a, interludeDef(), MIKU.interludeTurns, [{ prop: "spd", value: MIKU.interludeSpd, mode: "FIXED" }], name);
    shiftBar(battle, a, MIKU.interludeBar, name);
  }
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || !isMiku(self)) return false;
  if (x?.id === "563_01") { setBeats(battle, self, beats(self) + 1, "音弦动·L5"); return false; }
  if (x?.id !== "563_03") return false;
  await playMovement(battle, self, movementOf(self));
  return true;
}

/** Hand-written AI: Prelude whenever onibi + Rhythm cover it, else Plucked Strings. */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isMiku(self)) return null;
  const song = skillById(self, "563_03"), basic = skillById(self, "563_01");
  selectMovement(self, "prelude");
  if (song && battle.teams[self.teamId].orbs.canPay(costOf(song))) {
    return { skill: song, rule: ownTurns(self) === 0 ? "初音未来: 第1回合 → 音之舞曲·序幕 (KB AI)" : "初音未来: 只放初幕 → 音之舞曲·序幕 (duel AI)" };
  }
  return basic ? { skill: basic, rule: "初音未来: 鬼火+节奏不足以施放序幕 → 音弦动" } : null;
}

/** Dance Song is blocked while onibi + Rhythm do not cover the selected movement. */
function gate(battle: any, self: Entity, sk: any): string | null {
  if (!bettingActive() || (sk?.ir?.id ?? sk?.id) !== "563_03" || !isMiku(self)) return null;
  const have = Number(battle?.teams?.[self.teamId]?.orbs?.current ?? 0) + beats(self);
  return have >= MOVEMENT_COST[movementOf(self)] ? null : "ONIBI_AND_RHYTHM_SHORT";
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isMiku);
  if (!units.length) return out;
  beatDef(); perfDef(); preludeDef(); interludeDef();
  installTurnTracker(battle);
  ensureShieldTicker(battle);
  ensureGlobalHandler(battle, "betting:563:perf-drop", EV.SKILL_END, (ctx: any) => dropBoost(ctx?.actor));
  ensureGlobalHandler(battle, "betting:563:perf-clear", EV.ACTION_END, (ctx: any) => {
    dropBoost(ctx?.actor);
    if (ctx?.actor) pendingOf(battle).delete(ctx.actor.id);
  });
  for (const m of units) {
    if (noteValue(m, N_HP0) === null) setNote(m, N_HP0, m.maxHp);
    const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive: boolean) =>
      registerOwnerHandler(battle, "betting:563:" + id + ":" + m.id, m.id, code, fn, range, { passive });
    reg("perf-start", EV.SKILL_START, (ctx: any) => onAllySkillStart(battle, m, ctx), "ALL", true);
    reg("perf-end", EV.SKILL_END, (ctx: any) => onAllySkillEnd(battle, m, ctx), "ALL", true);
    reg("turns", EV.TURN_END, (ctx: any) => {
      if (ctx?.actor?.id === m.id && (ctx?.type === TurnType.NORMAL || ctx?.type === TurnType.NEW_TURN)) setNote(m, N_TURNS, ownTurns(m) + 1);
    }, "SELF", false);
    out.push({ entityId: m.id, mechanic: "音律起 Performance (ally skill ⇒ 1 onibi, +10% damage that cast, +1 Rhythm; Effective Exclusively) · Rhythm max 5 (−12% damage taken, +10 SPD each; consumed ⇒ Heartstring 5% HP, cap 35%) · 音弦动 L5 +1 Rhythm · Dance Song Prelude 3 (+39% ATK 2t) / Interlude 3 (+25% bar, +39 SPD 1t) / Finale 4 (+8 onibi), Rhythm paid first · AI Prelude only" });
  }
  return out;
}

export const KIT: BettingKit = {
  cost,
  afterCast,
  ruleSkill,
  gate,
  install,
};
