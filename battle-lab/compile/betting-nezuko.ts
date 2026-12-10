// compile/betting-nezuko.ts — 灶门祢豆子 (collab SSR 360, Global "Nezuko Kamado") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 360_01..360_03 (+ upgrade lines), buff 3604_1 鬼化 (Demonization), tips_6 护盾,
// tips_1 解除, tips_102 沉睡; data/kb/en-text.json (Global, same meaning); data/kb/ai.json row 360; data/kb/duiyi.json
// (AI "三二三技能循环", 心得 "彼岸式攻击非常强大" = Higanbana-style attacks after enemy turns). The Vietnamese translation has
// no page for her; no source gives the numbers of 『拳打腿踢』 (Punch and Kick).
// Before this module the compiled IR: Leg Kick 100% (L5, correct) but it also put a 1-turn 鬼化 mark on her; Demonization
// only put three 1-turn 鬼化 marks (no behaviour, recastable every turn), no Sleep; Blood Burst only pulled the ally 50%
// (cost 0, correct) — but the pull landed on Nezuko herself, not on the ally target; the KB AI row for Blood Burst ("鬼火不足时或3技能不可用时") never resolved, so she used Leg Kick.
//   Leg Kick (360_01) · 100% ATK (L5, compiled). "额外对护盾造成100%伤害": damage against shields is doubled — the part
//        absorbed by shields counts twice (final += min(final, shields / 2)). Also for Punch and Kick.
//        L5: while she is asleep, every turn end (any unit) she recovers 10% of her max HP; before her own turn starts
//        her Sleep is removed. Sleep also ends when she takes damage (tips_102).
//   Blood Burst (360_02, 0 onibi: 1, L5 −1, compiled) · sacrifices 10% (L2) of current HP; the ally target +50% bar;
//        L3 dispels or removes 1 control effect from it; L4 +50% Crit DMG for 1 turn (the bearer's next turn end);
//        target Tanjiro Kamado (359) ⇒ he also gains a new turn (kernel/extra-turn.ts).
//   Demonization (360_03, 3 onibi) · only castable outside Demonization. Demonization lasts 2 of her turns, the casting
//        turn included (ends at the end of her next turn); L2 +100% Crit DMG, L3 +100% Crit RES while in it.
//        After every enemy turn (normal or new) she attacks the enemy at the front of the action bar other than the
//        one that just acted with Punch and Kick (pseudo turn, statuses not ticked); not while unable to act.
//        L4: controlled at that moment ⇒ she dispels/removes 1 control effect from herself instead of attacking.
//        End: Sleep for 1 turn (removed before her next turn by L5); L5 every enemy she attacked while demonized is
//        pushed back 40%.
//   AI (KB, hand-written: the Blood Burst row was unresolved) · not demonized and 3 onibi ⇒ Demonization; otherwise
//        Blood Burst on the ally with the most debuffs (first ally on a tie / none); no other living ally ⇒ Leg Kick.
// Readings (unverified — listed in the coverage note):
//   · Punch and Kick uses Leg Kick's max-level numbers (100% ATK + shield bonus): the text only says its level follows
//     Leg Kick. In her own turn the swap is cosmetic (same numbers); the counterattacks run the Leg Kick skill.
//   · The shield bonus doubles the damage dealt to shields (not a +100% hit on any shielded target).
//   · "2回合" counts the casting turn (matches the duel AI note "三二三技能循环": 3 → 2 → 3).
//   · "另一敌方" excludes the enemy whose turn just ended; if it is the only enemy left, no attack.
//   · L4 triggers on any control she carries at an enemy turn end while demonized.
//   · Blood Burst never targets herself (engine candidates: other living allies).
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { grantExtraTurn } from "../kernel/extra-turn.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, noteValue, setNote, PERSIST,
  untargetableInBetting, shiftBar, controlsOn, entityById,
} from "./betting-shared.ts";
import { currentSkillOf } from "./betting-scope.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";

export const NEZUKO = Object.freeze({
  shieldExtra: 1.0, sleepRecover: 0.1, sacrifice: 0.1, pull: 0.5, allyCrid: 0.5, allyBuffTurns: 1,
  demonTurns: 2, demonCrid: 1.0, demonCritRes: 1.0, sleepTurns: 1, push: 0.4,
});
export const DEMON_ID = "3604_1";
export const BURST_BUFF_ID = "360_blood_burst";
export const SLEEP_ID = "sleep";
export const PUNCH = "拳打腿踢";
const N_TURNS = "nezuko360:demon=", N_HIT = "nezuko360:hit=";
const TANJIRO = 359;

const demonDef = () => markDef({ id: DEMON_ID, name: "鬼化", category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  desc: "【通用、印记】敌方回合结束后，祢豆子会使用拳打腿踢攻击行动条最前端的另一敌方。（L2 暴击伤害+100%，L3 暴击抵抗+100%）" }, StatusBook);
const burstDef = () => markDef({ id: BURST_BUFF_ID, name: "爆血", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】暴击伤害+50%，持续1回合（血鬼术·爆血 L4）。" }, StatusBook);

export const isNezuko = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "360_02") && !!skillById(e, "360_03");
export const isDemonized = (e: Entity): boolean => !!e?.hasStatus?.(DEMON_ID);
const isTanjiro = (e: Entity): boolean => Number(e?.shikigamiId) === TANJIRO
  || (e?.skills ?? []).some((s: any) => Number(s?.ir?.charId) === TANJIRO);
const debuffCount = (e: Entity): number => e.statuses.filter(s => String(s.def.category).startsWith("DEBUFF")).length;
const hitIds = (n: Entity): number[] => (noteValue(n, N_HIT) ?? "").split(",").filter(Boolean).map(Number);

// ───────────────────────── Leg Kick: shields / Sleep ─────────────────────────

/** Damage against shields doubled: the part the shields absorb counts twice. Exported for the tests. */
export function shieldBonus(final: number, shields: number): number {
  return final + Math.min(final, shields / (1 + NEZUKO.shieldExtra)) * NEZUKO.shieldExtra;
}

function removeStatus(battle: any, e: Entity, st: any, by: string, src: Entity, skill: string): boolean {
  if (!e.expireStatus(st)) return false;
  battle.trace.push({ t: "STATUS_REMOVE", id: e.id, status: st.def.id, name: st.def.name, by, side: "ALLY", what: "CONTROL", src: src.id, skill });
  battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: e, status: st.def.id, name: st.def.name, by, side: "ALLY", what: "CONTROL", src: src.id, skill }, e.id, e.teamId);
  return true;
}

/** "驱散或解除1个控制效果": the first removable control effect. */
function removeOneControl(battle: any, e: Entity, src: Entity, skill: string): boolean {
  const st = controlsOn(e).find((s: any) => s.def.removable !== false);
  return !!st && removeStatus(battle, e, st, "REMOVE", src, skill);
}

function wake(battle: any, n: Entity, by: string, skill: string): void {
  for (const st of [...n.statuses]) if (st.def.id === SLEEP_ID) removeStatus(battle, n, st, by, n, skill);
}

// ───────────────────────── Demonization ─────────────────────────

function enterDemon(battle: any, n: Entity, skill: string): void {
  if (isDemonized(n)) return;
  const def = demonDef();
  const a = n.addStatus(def, n.id, 1, PERSIST, [
    { prop: "crid", value: NEZUKO.demonCrid, mode: "FIXED" },
    { prop: "critRes", value: NEZUKO.demonCritRes, mode: "FIXED" },
  ], 1);
  setNote(n, N_TURNS, NEZUKO.demonTurns);
  setNote(n, N_HIT, "");
  battle.trace.push({ t: "STATUS_APPLY", src: n.id, dst: n.id, status: DEMON_ID, name: def.name, category: def.category, duration: NEZUKO.demonTurns, ref: "buff_" + DEMON_ID, known: true, tag: (a as any)?.tag ?? null, skill });
}

/** End of Demonization: Sleep 1 turn, L5 every enemy she attacked meanwhile −40% bar. */
function endDemon(battle: any, n: Entity): void {
  for (const st of [...n.statuses]) if (st.def.id === DEMON_ID) n.expireStatus(st);
  const hit = hitIds(n);
  setNote(n, N_TURNS, null); setNote(n, N_HIT, null);
  battle.trace.push({ t: "STATUS_EXPIRE", id: n.id, status: DEMON_ID, reason: "DURATION", attacked: hit });
  if (n.alive) {
    // Applied at her turn end, before the engine's status tick (TARGET_TURN): 1 + 1 so it reaches her next turn.
    const def = bearerTurnControl(SLEEP_ID);
    n.addStatus(def, n.id, 1, NEZUKO.sleepTurns + 1, [], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: n.id, dst: n.id, status: SLEEP_ID, name: def.name, category: def.category, duration: NEZUKO.sleepTurns, ref: "tips_102", known: true, skill: "鬼化" });
  }
  for (const id of hit) {
    const v = entityById(battle, id);
    if (v?.alive) shiftBar(battle, v, -NEZUKO.push, "鬼化");
  }
}

/** Enemy at the front of the action bar, other than the one that just acted. */
export function punchTarget(battle: any, n: Entity, actor: Entity): Entity | null {
  const pool = (battle.enemiesOf(n.teamId) as Entity[]).filter(v => v.alive && v.id !== actor.id && !untargetableInBetting(v));
  const pos = (v: Entity) => Number(battle.timeline.get(v.id)?.pos ?? 0);
  return pool.reduce<Entity | null>((best, v) => (!best || pos(v) > pos(best) ? v : best), null);
}

/** After an enemy turn: L4 control removal, or Punch and Kick on the front enemy. */
async function onEnemyTurnEnd(battle: any, n: Entity, actor: Entity): Promise<void> {
  if (!n.alive || !isDemonized(n)) return;
  if (controlsOn(n).length) {
    removeOneControl(battle, n, n, "鬼化");
    battle.trace.push({ t: "PASSIVE_BLOCKED", actor: n.id, skill: PUNCH, reason: "鬼化 L4：受控 → 解除1个控制，此次不攻击" });
    return;
  }
  if (isActionPrevented(n.statusDefs())) return;
  const target = punchTarget(battle, n, actor);
  const kick = skillById(n, "360_01");
  if (!target || !kick) return;
  battle.trace.push({ t: "SKILL_VARIANT", actor: n.id, skill: kick.name, variant: PUNCH, reason: "鬼化", target: target.id, after: actor.id });
  await battle.runPseudoTurn(n, TurnType.PSEUDO_TURN, { skill: kick, target });
}

/** Any turn end: L5 Sleep recovery, then her own countdown, or the enemy-turn reaction. */
async function onTurnEnd(battle: any, n: Entity, ctx: any): Promise<void> {
  const actor: Entity | undefined = ctx?.actor;
  if (!actor || !n.alive) return;
  if (n.hasStatus(SLEEP_ID)) await battle.heal(n, n, n.maxHp * NEZUKO.sleepRecover, { recover: true });
  const own = ctx.type === TurnType.NORMAL || ctx.type === TurnType.NEW_TURN;
  if (actor.id === n.id) {
    if (!isDemonized(n)) return;
    const left = Number(noteValue(n, N_TURNS) ?? 0) - 1;
    setNote(n, N_TURNS, left);
    if (left <= 0) endDemon(battle, n);
    return;
  }
  if (actor.teamId !== n.teamId && own) await onEnemyTurnEnd(battle, n, actor);
}

// ───────────────────────── Blood Burst ─────────────────────────

async function bloodBurst(battle: any, n: Entity, v: Entity | undefined, skill: string): Promise<void> {
  const loss = n.hp * NEZUKO.sacrifice;
  if (loss > 0) {
    battle.lose(n, loss);
    battle.trace.push({ t: "HP_SACRIFICE", actor: n.id, amount: loss, ratio: NEZUKO.sacrifice, skill });
  }
  if (!v?.alive || v.teamId !== n.teamId || v.id === n.id) return;
  shiftBar(battle, v, NEZUKO.pull, skill);
  removeOneControl(battle, v, n, skill);
  for (const st of [...v.statuses]) if (st.def.id === BURST_BUFF_ID) v.expireStatus(st);
  const def = burstDef();
  const a = v.addStatus(def, n.id, 1, NEZUKO.allyBuffTurns, [{ prop: "crid", value: NEZUKO.allyCrid, mode: "FIXED" }], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: n.id, dst: v.id, status: BURST_BUFF_ID, name: def.name, category: def.category, duration: NEZUKO.allyBuffTurns, ref: "360_02", known: true, tag: (a as any)?.tag ?? null, skill });
  if (isTanjiro(v)) grantExtraTurn(battle, v, skill);
}

// ───────────────────────── kit hooks ─────────────────────────

function afterCast(battle: any, self: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== "360_03" || !isNezuko(self)) return false;
  enterDemon(battle, self, x.name ?? "鬼化");
  return true;
}

function gate(_battle: any, self: Entity, sk: any): string | null {
  if (!bettingActive() || sk?.ir?.id !== "360_03" || !isNezuko(self)) return null;
  return isDemonized(self) ? "IN_DEMONIZATION" : null;
}

/** KB AI: Demonization when affordable (not demonized); else Blood Burst on another ally; else Leg Kick. */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isNezuko(self)) return null;
  const ult = skillById(self, "360_03"), burst = skillById(self, "360_02"), kick = skillById(self, "360_01");
  const orbs = battle.teams[self.teamId].orbs;
  if (ult && !isDemonized(self) && orbs.canPay(costOf(ult))) return { skill: ult, rule: "灶门祢豆子: 鬼火充足 → 鬼化 (KB AI)" };
  const others = (battle.teams[self.teamId].aliveMembers() as Entity[]).some(m => m.id !== self.id);
  if (burst && others && orbs.canPay(costOf(burst))) {
    return { skill: burst, rule: "灶门祢豆子: 鬼火不足或3技能不可用 → 血鬼术·爆血 (KB AI)" };
  }
  return kick ? { skill: kick, rule: "灶门祢豆子: 无其他友方 → 腿踢" } : null;
}

/** KB target: the ally with the most debuffs (first candidate on a tie / none). */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "360_02" || !isNezuko(self)) return null;
  const pool = cands.filter(c => c.alive && c.teamId === self.teamId && c.id !== self.id);
  if (!pool.length) return null;
  const best = pool.reduce((a, b) => (debuffCount(b) > debuffCount(a) ? b : a), pool[0]);
  return { target: best, rule: "灶门祢豆子: 优先选择带有减益效果且数量最多的友方单位 (KB)" };
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const ns = entities.filter(isNezuko);
  if (!ns.length) return out;
  demonDef(); burstDef(); bearerTurnControl(SLEEP_ID);
  for (const n of ns) {
    const reg = (code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL" = "ALL") =>
      registerOwnerHandler(battle, "betting:360:" + code + ":" + n.id, n.id, code, fn, range, { passive: false });
    // Leg Kick / Punch and Kick: damage against shields doubled.
    reg(EV.BEFORE_DAMAGE, (ctx: any) => {
      const res = ctx?.result, dst: Entity | undefined = ctx?.input?.target;
      if (ctx?.input?.source?.id !== n.id || !dst || !res || res.ignoresModifiers) return;
      if (currentSkillOf(battle, n)?.ir?.id !== "360_01") return;
      const shields = (dst.shields ?? []).filter((s: any) => !s.broken && Number(s.value) > 0).reduce((t: number, s: any) => t + Number(s.value), 0);
      if (shields > 0) res.final = shieldBonus(res.final, shields);
    });
    // Enemies she attacks while demonized (L5 push at the end); Sleep ends when she takes damage.
    reg(EV.AFTER_DAMAGE, (ctx: any) => {
      const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target;
      if (src?.id === n.id && dst && dst.teamId !== n.teamId && isDemonized(n)) {
        const ids = hitIds(n);
        if (!ids.includes(dst.id)) setNote(n, N_HIT, [...ids, dst.id].join(","));
      }
      if (dst?.id === n.id && Number(ctx?.result?.final ?? 0) > 0 && n.alive) wake(battle, n, "WAKE", "沉睡");
    });
    // L5: Sleep removed before her own turn starts.
    reg(EV.TURN_START, (ctx: any) => { if (ctx?.actor?.id === n.id) wake(battle, n, "REMOVE", "腿踢"); }, "SELF");
    reg(EV.TURN_END, (ctx: any) => onTurnEnd(battle, n, ctx));
    // Blood Burst: sacrifice, +50% bar, control removal, Crit DMG buff, Tanjiro's new turn.
    reg(EV.SKILL_END, async (ctx: any) => {
      if (ctx?.actor?.id !== n.id || ctx?.skill?.ir?.id !== "360_02") return;
      await bloodBurst(battle, n, ctx?.target, ctx.skill.name ?? "血鬼术·爆血");
    });
    out.push({ entityId: n.id, mechanic: "腿踢 shield ×2, L5 Sleep recovery 10% / wake before turn · 血鬼术·爆血 10% sacrifice, 1 control removed, +50% crit DMG, Tanjiro new turn · 鬼化 2 turns (casting included, +100% crit DMG / crit RES): Punch and Kick after every enemy turn, L4 control removal, end ⇒ Sleep + L5 −40% bar · KB AI hand-written" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "360_01": { note: "腿踢: the compiled 1-turn 鬼化 mark it put on her removed (the shield bonus and Punch and Kick run in betting-nezuko.ts)", patch: { statusRefConditionOnly: [0] } },
    "360_02": { note: "血鬼术·爆血: the +50% bar runs in betting-nezuko.ts on the ally target (the compiled pull landed on Nezuko herself)", patch: { timeline: [] } },
    "360_03": { note: "鬼化: Demonization, its Sleep and L2..L5 run in betting-nezuko.ts (compiled three 1-turn marks removed)", patch: { statusRefConditionOnly: [0, 1, 2] } },
  }),
  afterCast,
  gate,
  ruleSkill,
  target,
  install,
};
