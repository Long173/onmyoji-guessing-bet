// compile/betting-inosuke.ts — 嘴平伊之助 (Demon Slayer collab SSR 387, Global "Inosuke Hashibira") at max skill level.
// MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 387_01..387_03 (+ upgrade lines), buff 3872_1 感知 (Perception), tips_11 唯一效果;
// data/kb/en-text.json (Global: First Fang: Piercing Thrust / Seventh Form: Spatial Awareness / Fifth Fang: Crazed
// Tearing, same meaning); KB AI row 387 (3技能 unconditionally; 1技能 targets a unit below 20% HP first).
// Before this module: Piercing Thrust 120% and the KB AI were right; Spatial Awareness (a passive) did nothing (its bar
// clause is a compiler WARN, the turn-start Perception never ran); Crazed Tearing hit every enemy 3 times and put a
// 1-turn Perception (unknown to the status book, no effect) on him that expired at once.
//   壹之牙·穿透刺射 Piercing Thrust (387_01) · 120% ATK (L5, compiled ratio) — compiled, kept; KB target rule kept.
//   柒之型·空间感知 Spatial Awareness (387_02, passive, sealed by passive suppression; tips_11: one per team) ·
//        when the action bar of the living non-summon ally with the highest ATK is increased, if that ally is ahead of
//        him on the bar he gains 30% (L4) action bar (reaction at the next safe point, betting-bar.ts).
//        At the start of each of his turns 100% (L5) +1 Perception, up to 3 stacks.
//        Perception (bet:3872_1, Buff / Mark, undispellable, until consumed): 15% damage reduction per stack; when a
//        control effect would land on him (after the hit / resist roll) 1 stack is consumed, the control is blocked
//        and his damage dealt is -20% (L3) for 1 of his turns (2 when it lands in his own turn; refreshed).
//   伍之牙·狂乱撕扯 Crazed Tearing (387_03, 3 onibi) · 2 hits of 76% ATK (L5) on every enemy; with Perception up, a
//        40% + 20% per stack chance of 1 extra hit on every enemy, rolled again after each extra hit (stops on a
//        miss), at most 3 extra hits (3 stacks = 100% = 5 hits). Hit loop replaced (damageHook).
//   AI   · KB row 387 (unconditional Crazed Tearing, basic below 20% HP first) compiled correctly (AI_DECISION rows), kept.
// Readings (unverified — listed in the coverage note):
//   · "攻击最高" = current ATK used by the targeting rules (panel + permanent kit bonuses, atkForTargeting); ties: first
//     in the lineup; he can be that ally himself (then nothing happens). "在自身行动条前" = strictly further on the bar
//     when the reaction runs.
//   · Extra hits: repeated roll (each success adds a hit and rolls again, at most 3), same 76% ratio, stack count
//     read at cast start.
//   · Perception gain at his normal / new-turn starts only; the control block uses the kernel immunity gate (also
//     blocks a control applied by an ally); the damage cut is a non-dispellable state that ticks on his real turn
//     ends only (+1 when it lands in his own turn; counters / assists tick nothing).
// Not modelled: nothing PvP-relevant left out.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, noteValue, setNote,
  setStackedStatus, stacksOn, passiveSuppressed, shiftBar, atkForTargeting, untargetableInBetting,
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";
import { onBarIncrease } from "./betting-bar.ts";

export const INOSUKE = Object.freeze({
  ultRatio: 76, ultHits: 2, extraBase: 0.4, extraPerStack: 0.2, extraMax: 3,
  pull: 0.3, gainChance: 1, percCap: 3, percCut: 0.15, dmgCut: 0.2, dmgCutTurns: 1,
});
export const PERC_ID = "bet:3872_1", CUT_ID = "bet:387_dmgCut";
const N_PERC = "387:perc=";
const PASSIVE = "柒之型·空间感知";

const percDef = () => markDef({ id: PERC_ID, name: "感知", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  immuneTo: ["CONTROL"], consumeOnImmune: true,
  desc: "【增益、印记】每层获得15%的减伤，受到控制效果时消耗1层，免疫该控制效果，并使自身造成的伤害降低20%（L3），持续1回合。" }, StatusBook);
const cutDef = () => markDef({ id: CUT_ID, name: "感知·伤害降低", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  desc: "消耗感知后：自身造成的伤害降低20%，持续1回合（不可驱散，刷新）。" }, StatusBook);

export const isInosuke = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "387_02") && !!skillById(e, "387_03");
const turnAction = (ctx: any): boolean => ctx?.type === TurnType.NORMAL || ctx?.type === TurnType.NEW_TURN;

/** Per battle: the Inosuke whose passive runs (tips_11: first one of each team) and every Inosuke seen. */
interface KitState { owners: Entity[]; units: Entity[] }
const STATE = new WeakMap<object, KitState>();
const stateOf = (battle: any): KitState => {
  let s = STATE.get(battle);
  if (!s) { s = { owners: [], units: [] }; STATE.set(battle, s); }
  return s;
};

// ───────────────────────── Perception ─────────────────────────

export const perceptionOf = (e: Entity): number => stacksOn(e, PERC_ID, e.id);
const PER_STACK = [{ prop: "dmgTakenD", value: -INOSUKE.percCut, mode: "FIXED" as const }];

/** Sets his Perception stacks (per-stack damage reduction rebuilt) and records the count. */
export function setPerception(e: Entity, n: number): number {
  const v = setStackedStatus(e, percDef(), n, INOSUKE.percCap, e.id, PER_STACK);
  setNote(e, N_PERC, v);
  return v;
}

/** Turn start: 100% (L5) +1 Perception, up to 3. */
export function gainPerception(battle: any, e: Entity): void {
  if (!e.alive) return;
  syncPerception(battle, e);
  if (INOSUKE.gainChance < 1) {
    battle.rng.expect("inosuke387_perception");
    if (!battle.rng.testHit(INOSUKE.gainChance)) return;
  }
  const before = perceptionOf(e);
  const now = setPerception(e, before + 1);
  battle.trace.push({ t: "STACKS", id: e.id, status: PERC_ID, name: "感知", stacks: now, before, skill: PASSIVE, ref: "buff_3872_1" });
}

/** The damage cut after a consumed stack: -20% damage dealt, 1 of his turns (+1 in his own turn), refreshed. */
export function applyDamageCut(battle: any, e: Entity): void {
  const turns = INOSUKE.dmgCutTurns + (inOwnTurn(battle, e) ? 1 : 0);
  setStackedStatus(e, cutDef(), 1, 1, e.id, [{ prop: "dmgDealtB", value: -INOSUKE.dmgCut, mode: "FIXED" }], turns);
  battle.trace.push({ t: "STATUS_APPLY", src: e.id, dst: e.id, status: CUT_ID, name: "感知·伤害降低", category: StatusCategory.DEBUFF_STATE, duration: turns, ref: "buff_3872_1", known: true, skill: PASSIVE, note: "damage dealt -20%" });
}

/**
 * The kernel immunity gate lowers the stack count of a consumed Perception but rebuilds nothing: brings the
 * per-stack reduction in step (removes it at 0) and applies the damage cut once per consumed stack.
 */
export function syncPerception(battle: any, e: Entity): void {
  const st = e.statuses.find(s => s.def.id === PERC_ID && s.sourceId === e.id);
  const rec = Number(noteValue(e, N_PERC) ?? 0);
  if (!st) { if (rec) setNote(e, N_PERC, 0); return; }
  const cur = Math.max(0, Number(st.stacks ?? 0));
  if (cur >= rec) { if (cur !== rec) setNote(e, N_PERC, cur); return; }
  setPerception(e, cur);
  battle.trace.push({ t: "PASSIVE_PROC", actor: e.id, skill: "感知", effect: "受到控制效果：消耗" + (rec - cur) + "层感知并免疫该控制", stacks: cur });
  if (e.alive) applyDamageCut(battle, e);
}

const syncAll = (battle: any): void => { for (const e of stateOf(battle).units) syncPerception(battle, e); };

// ───────────────────────── Spatial Awareness: bar ─────────────────────────

/** Living non-summon ally (himself included) with the highest ATK (targeting ATK; first on ties). */
export function highestAtkAlly(battle: any, e: Entity): Entity | null {
  const pool = (battle.teams[e.teamId].members as Entity[]).filter(m => m.alive && !isSummonUnit(m));
  return pool.length ? pool.reduce((a, b) => (atkForTargeting(b) > atkForTargeting(a) ? b : a)) : null;
}

export function onAllyBarUp(battle: any, i: Entity, a: Entity): void {
  if (!bettingActive() || !i.alive || a.teamId !== i.teamId || a.id === i.id || isSummonUnit(a) || !a.alive) return;
  const top = highestAtkAlly(battle, i);
  if (!top || top.id !== a.id) return;
  const pa = battle.timeline.get(a.id)?.pos, pi = battle.timeline.get(i.id)?.pos;
  if (pa === undefined || pi === undefined || !(pa > pi)) return;
  if (passiveSuppressed(i)) {
    battle.trace.push({ t: "PASSIVE_SKIPPED", actor: i.id, skill: PASSIVE, target: a.id, reason: "PASSIVE_SUPPRESSED" });
    return;
  }
  battle.trace.push({ t: "PASSIVE_PROC", actor: i.id, skill: PASSIVE, target: a.id, effect: "攻击最高的友方行动条增加且在自身之前：自身行动条+30%" });
  shiftBar(battle, i, INOSUKE.pull, PASSIVE);
}

// ───────────────────────── Crazed Tearing ─────────────────────────

/** Extra hits: chance 40% + 20% per stack (0 stacks: none), rolled again after each success, at most 3. */
export function rollExtraHits(battle: any, stacks: number): number {
  if (!(stacks > 0)) return 0;
  const p = Math.min(1, INOSUKE.extraBase + INOSUKE.extraPerStack * stacks);
  let n = 0;
  while (n < INOSUKE.extraMax) {
    if (p < 1) {
      battle.rng.expect("inosuke387_extra");
      if (!battle.rng.testHit(p)) break;
    }
    n++;
  }
  return n;
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "387_03") return null;
  return {
    kind: "INOSUKE_TEARING",
    run: async (battle, i, hurt) => {
      syncPerception(battle, i);
      const foes = (hurt.length ? hurt : (battle.enemiesOf(i.teamId) as Entity[]))
        .filter(v => v.teamId !== i.teamId && !untargetableInBetting(v));
      const ratio = Number(x.damage?.[0]?.ratioMax ?? INOSUKE.ultRatio) / 100;
      const stacks = isInosuke(i) ? perceptionOf(i) : 0;
      const extra = rollExtraHits(battle, stacks);
      if (stacks > 0) battle.trace.push({ t: "PASSIVE_PROC", actor: i.id, skill: x.name ?? "伍之牙·狂乱撕扯", effect: "感知" + stacks + "层：追加伤害概率" + Math.round(Math.min(1, INOSUKE.extraBase + INOSUKE.extraPerStack * stacks) * 100) + "%，追加" + extra + "次", extra });
      for (let h = 0; h < INOSUKE.ultHits + extra; h++) {
        for (const v of foes) {
          if (!v.alive || !i.alive) continue;
          if (!hurt.includes(v)) hurt.push(v);
          await battle.withinResolution({ id: "HIT:" + (x.name ?? x.id) + "#" + (h + 1), type: "HIT" },
            () => battle.damage(i, v, i.prop("atk") * ratio, DamageType.NORMAL, 1, x.lifesteal ?? null));
        }
      }
    },
  };
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isInosuke);
  if (!units.length) return out;
  percDef(); cutDef();
  installTurnTracker(battle);
  const s = stateOf(battle);
  ensureGlobalHandler(battle, "betting:387:immune", EV.IMMUNE, (ctx: any) => {
    const e: Entity | undefined = ctx?.target;
    if (e && ctx?.by?.id === PERC_ID) syncPerception(battle, e);
  });
  for (const code of [EV.BEFORE_DAMAGE, EV.STATUS_ADD, EV.SKILL_END, EV.ACTION_END, EV.TURN_START, EV.TURN_END]) {
    ensureGlobalHandler(battle, "betting:387:sync:" + code, code, () => syncAll(battle));
  }
  for (const i of units) {
    if (!s.units.some(u => u.id === i.id)) s.units.push(i);
    if (s.owners.some(o => o.id === i.id)) { out.push({ entityId: i.id, mechanic: "already installed" }); continue; }
    if (s.owners.some(o => o.teamId === i.teamId)) {
      out.push({ entityId: i.id, mechanic: "Crazed Tearing 2 x 76% + extra hits (Spatial Awareness: tips_11, another Inosuke of the team runs it)" });
      continue;
    }
    s.owners.push(i);
    registerOwnerHandler(battle, "betting:387:perception:" + i.id, i.id, EV.TURN_START, (ctx: any) => {
      if (ctx?.actor?.id === i.id && turnAction(ctx)) gainPerception(battle, i);
    });
    onBarIncrease(battle, "inosuke387:" + i.id, (a: Entity) => onAllyBarUp(battle, i, a));
    out.push({ entityId: i.id, mechanic: "Spatial Awareness: highest-ATK ally's bar up while ahead of him => +30% bar; turn start +1 Perception (cap 3: 15% DR per stack, blocks 1 control per stack then damage dealt -20% 1 turn) · Crazed Tearing 2 x 76% on all + 40%/+20% per stack chained extra hits (max 3)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "387_02": { note: "柒之型·空间感知: the bar pull (30%, L4) and turn-start Perception (100%, L5; 15% DR, control block, -20% damage L3) are run by betting-inosuke.ts (compiled pull / status slot of the never-cast passive removed)", patch: { timeline: [], statusRefConditionOnly: [0] } },
    "387_03": { note: "伍之牙·狂乱撕扯: 2 x 76% + chained extra hits by Perception run by betting-inosuke.ts damageHook (compiled 3-hit loop and the 1-turn self Perception slot removed)", patch: { statusRefConditionOnly: [0, 1] } },
  }),
  damageHook,
  install,
};
