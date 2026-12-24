// compile/betting-kanihime335.ts — 蟹姬 (SR 335, Global "Kanihime") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 335_01..335_03 (+ upgrade lines), buffs 3350_1 蟹壳 (Crab Shell), 3351_1 眩晕
// (Stun), 3353_1 来劲了 (Fired Up), tips_3 / tips_7; data/kb/en-text.json (Global, same meaning); vdlonmyoji
// hero/335.json (awakened line of 335_02 = 先机 Crab Shell, already in the KB); KB AI row 335; duiyi.json ("strong
// output, but limited to once every two turns").
// Before this module: damage (2 x 62.5%, 2 x 161% on all) and the KB AI were right; no SPD, the hammer's self stun was
// put on every ENEMY as an unknown status without effect, Crab Shell and Fired Up never ran.
//   左钳接右拳 Left Claw into Right Fist (335_01) · 2 x 62.5% ATK (L5) — compiled, kept. In her own turn: +30 SPD for 1
//        turn and the next Snail Hammer does not stun her (kept until that cast, one charge).
//   这下有劲了 Now I'm Pumped (335_02, passive, sealed by passive suppression) · battle start (先机) and after each own
//        turn when she is under no control effect: Crab Shell for 1 turn — non-crit damage taken -40% (L4), total
//        reduction at most 150% of her ATK (L3), +30% crit RES (L5).
//   螺螺锤 Snail Hammer (335_03, 3 onibi) · 2 x 161% ATK (L4) on every enemy — compiled, kept. Then she stuns herself for
//        1 turn (she loses her next turn). L5: that stun does not stop Crab Shell; when it ends, Fired Up: +40% crit
//        damage for 1 turn.
//   AI   · KB row 335 (unconditional Snail Hammer, basic on a unit below 50% HP first) compiled correctly, kept.
// Readings (unverified — listed in the coverage note):
//   · Crab Shell cap: a running total per Crab Shell (150% of her current ATK), a new Crab Shell starts at 0. Once
//     spent, the +30% crit RES stays. The -40% multiplies the final damage; fixed damage is not reduced.
//   · "未承受控制效果" is read at the end of her turn before durations tick: a control that ends with this turn still
//     stops Crab Shell. The L5 exception covers only her own hammer stun (the text names buff 3351_1).
//   · The hammer stun is a control effect (tips_3): undispellable, removable by 解除, blocked by control immunity
//     (then no Fired Up); it is not contested by her own effect RES. Any end of the stun gives Fired Up.
//   · "若在自身回合" covers both the SPD and the no-stun charge.
// Not modelled: nothing PvP-relevant left out.
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, noteValue, setNote,
  setStackedStatus, applyContested, controlsOn, PERSIST,
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";

export const KANIHIME = Object.freeze({
  spd: 30, spdTurns: 1, stunTurns: 1,
  shellCut: 0.4, shellCapAtk: 1.5, shellCritRes: 0.3, shellTurns: 1,
  firedCrid: 0.4, firedTurns: 1,
});
export const SPD_ID = "bet:335_spd", STEADY_ID = "bet:335_noStun";
export const SHELL_ID = "bet:3350_1", STUN_ID = "bet:3351_1", FIRED_ID = "bet:3353_1";
const N_USED = "335:shellUsed=", N_STUN = "335:stunned=";
const BASIC = "左钳接右拳", PASSIVE = "这下有劲了", HAMMER = "螺螺锤";

type Effects = Array<{ prop: string; value: number; mode: "FIXED" | "ADD_RATE" }>;

const spdDef = () => markDef({ id: SPD_ID, name: "速度提升", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "左钳接右拳：速度+30，持续1回合。" }, StatusBook);
const steadyDef = () => markDef({ id: STEADY_ID, name: "稳住锤子", category: StatusCategory.COMMON_MARK,
  desc: "下一次释放『螺螺锤』时不会锤晕自己。" }, StatusBook);
const shellDef = () => markDef({ id: SHELL_ID, name: "蟹壳", category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  desc: "【增益、印记】受到非暴击伤害降低40%，总伤害减免量不超过自身攻击力150%；暴击抵抗+30%。" }, StatusBook);
const stunDef = () => markDef({ id: STUN_ID, name: "眩晕", category: StatusCategory.DEBUFF_MARK, durationPolicy: "TARGET_TURN",
  preventsAction: true, removable: true, desc: "【减益、印记】被自己的螺螺锤敲晕，无法动作，持续1回合。" }, StatusBook);
const firedDef = () => markDef({ id: FIRED_ID, name: "来劲了", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】眩晕解除后，额外提升40%暴击伤害，持续1回合。" }, StatusBook);

export const isKanihime = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "335_02") && !!skillById(e, "335_03");
const kanihimesOf = (battle: any): Entity[] => (battle.allEntities() as Entity[]).filter(isKanihime);

/** Bearer-turn duration: one more tick when it lands inside her own real turn. */
const turnsFor = (battle: any, k: Entity, n: number): number => n + (inOwnTurn(battle, k) ? 1 : 0);

function gainBuff(battle: any, k: Entity, def: StatusDef, turns: number, effects: Effects, skill: string): void {
  setStackedStatus(k, def, 1, 1, k.id, effects as any, turns);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: k.id, status: def.id, name: def.name, category: def.category, duration: turns, ref: def.id, known: true, skill });
}

// ───────────────────────── Crab Shell ─────────────────────────

/** Damage already cut by the current Crab Shell. */
export const shellUsed = (k: Entity): number => Number(noteValue(k, N_USED) ?? 0);
/** Reduction of one non-crit hit: 40%, limited by what is left of 150% ATK. */
export const shellCutOf = (damage: number, atk: number, used: number): number =>
  Math.max(0, Math.min(damage * KANIHIME.shellCut, atk * KANIHIME.shellCapAtk - used));

export function gainShell(battle: any, k: Entity, turns: number): void {
  if (!k.alive) return;
  gainBuff(battle, k, shellDef(), turns, [{ prop: "critRes", value: KANIHIME.shellCritRes, mode: "FIXED" }], PASSIVE);
  setNote(k, N_USED, 0);
}

/** After her turn: Crab Shell unless a control effect other than her own hammer stun (L5) is on her. */
function afterTurn(battle: any, k: Entity): void {
  const blocking = controlsOn(k).filter(s => s.def.id !== STUN_ID);
  if (blocking.length) {
    battle.trace.push({ t: "PASSIVE_SKIPPED", actor: k.id, skill: PASSIVE, reason: "CONTROLLED:" + blocking.map(s => s.def.id).join("/") });
    return;
  }
  gainShell(battle, k, KANIHIME.shellTurns + 1);   // +1: this turn's own tick follows TURN_END
}

/** Cut reserved in BEFORE_DAMAGE, spent only when the hit really lands (EV.DAMAGE, not on immunity). */
const reserved = new WeakMap<object, number>();

function shellBeforeDamage(battle: any, ctx: any): void {
  const k: Entity | undefined = ctx?.input?.target;
  const res = ctx?.result;
  if (!k || !res || !isKanihime(k) || !k.hasStatus(SHELL_ID)) return;
  if (ctx.cancelled || res.isCrit || res.ignoresModifiers || !(res.final > 0)) return;
  const cut = shellCutOf(res.final, k.prop("atk"), shellUsed(k));
  if (!(cut > 0)) return;
  reserved.set(res, cut);
  res.final -= cut;
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "蟹壳", effect: "非暴击伤害-40%（总减免≤攻击150%）", cut, used: shellUsed(k) });
}

function shellSpend(ctx: any): void {
  const cut = ctx?.result ? reserved.get(ctx.result) : undefined;
  if (cut === undefined) return;
  reserved.delete(ctx.result);
  const k: Entity = ctx.input.target;
  setNote(k, N_USED, shellUsed(k) + cut);
}

// ───────────────────────── hammer stun / Fired Up ─────────────────────────

/** Fired Up once the hammer stun is gone, whatever removed it (expiry, 解除 …). Death clears the memory only. */
export function syncStun(battle: any, k: Entity): void {
  if (noteValue(k, N_STUN) === null) return;
  if (k.alive && k.hasStatus(STUN_ID)) return;
  setNote(k, N_STUN, null);
  if (!k.alive) return;
  gainBuff(battle, k, firedDef(), turnsFor(battle, k, KANIHIME.firedTurns), [{ prop: "crid", value: KANIHIME.firedCrid, mode: "FIXED" }], HAMMER);
}

async function afterHammer(battle: any, k: Entity): Promise<void> {
  const steady = k.statuses.find(s => s.def.id === STEADY_ID);
  if (steady) {
    k.expireStatus(steady);
    battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: BASIC, effect: "本次螺螺锤不会锤晕自己" });
    return;
  }
  const landed = await applyContested(battle, k, k, stunDef(), null, turnsFor(battle, k, KANIHIME.stunTurns), [], { skill: HAMMER, ref: "buff_3351_1" });
  if (landed) setNote(k, N_STUN, 1);
}

function afterClaw(battle: any, k: Entity): void {
  if (!inOwnTurn(battle, k)) return;
  gainBuff(battle, k, spdDef(), turnsFor(battle, k, KANIHIME.spdTurns), [{ prop: "spd", value: KANIHIME.spd, mode: "FIXED" }], BASIC);
  gainBuff(battle, k, steadyDef(), PERSIST, [], BASIC);
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || !self.alive || !isKanihime(self)) return false;
  if (x?.id === "335_01") afterClaw(battle, self);
  if (x?.id === "335_03") await afterHammer(battle, self);
  return false;
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isKanihime);
  if (!units.length) return [];
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:335:shell", EV.BEFORE_DAMAGE, (ctx: any) => shellBeforeDamage(battle, ctx));
  ensureGlobalHandler(battle, "betting:335:shell-spend", EV.DAMAGE, shellSpend);
  for (const code of [EV.STATUS_EXPIRE, EV.STATUS_REMOVE, EV.TURN_START, EV.SKILL_END, EV.ACTION_END]) {
    ensureGlobalHandler(battle, "betting:335:stun:" + code, code, () => { for (const k of kanihimesOf(battle)) syncStun(battle, k); });
  }
  return units.map(k => {
    registerOwnerHandler(battle, "betting:335:start:" + k.id, k.id, EV.BATTLE_START, () => gainShell(battle, k, KANIHIME.shellTurns));
    registerOwnerHandler(battle, "betting:335:turn-end:" + k.id, k.id, EV.TURN_END, (ctx: any) => { if (ctx?.actor?.id === k.id) afterTurn(battle, k); });
    return { entityId: k.id, mechanic: "Crab Shell at battle start / after each uncontrolled own turn (non-crit damage -40%, total <= 150% ATK, +30% crit RES) · basic in her own turn +30 SPD and no self stun on the next Snail Hammer · Snail Hammer self stun 1 turn, then Fired Up +40% crit damage" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "335_02": { note: "这下有劲了: Crab Shell run by betting-kanihime335.ts (compiled status slots of the never-cast passive disabled)", patch: { statusRefConditionOnly: [0, 1] } },
    "335_03": { note: "螺螺锤: 2 x 161% on all compiled, kept; the self stun is run by betting-kanihime335.ts (the compiled slot put 3351_1 on every enemy)", patch: { statusRefConditionOnly: [0] } },
  }),
  afterCast,
  install,
};
