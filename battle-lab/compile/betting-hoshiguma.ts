// compile/betting-hoshiguma.ts — 星熊童子 (SR 342, Global "Hoshiguma Doji") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 342_01..342_03 (+ upgrade lines), buff 3423_1 众矢之的 (Target of All), tips_103
// 混乱 (Confusion) / tips_17 无法动作 / tips_24 闪避 (Dodge) / tips_2 基础概率; data/kb/en-text.json (Global, same
// meaning); data/kb/ai.json row 342 (cast skill 3 whenever affordable; skill 1 target: HP below 20% first — both
// compiled, unchanged). Before this module only the compiled 100% hit of 听咱一言 ran: 敌在酒碗处！ applied the mark
// slot (no effect) and a 40% Confusion on its own target that expired at the end of Hoshiguma's turn; the passive
// (immunity, dodge, action bar) did nothing.
//   听咱一言 Hear Me Out (342_01) · 100% ATK (compiled). Empowered by the last 342_03: 40% base chance to Confuse the
//        target for 1 turn (bearer's turns). Then, if the target is Confused: L5 100% chance it immediately performs a
//        normal attack (a pseudo turn; a Target of All bearer first, else a random unit of the field).
//   刀下留人 Spare Them (342_02, passive) · immune to Confusion. Hit by an enemy normal attack while able to act: L5 45%
//        to Dodge that whole attack (its damage, and the debuffs / controls it carries) and Confuse the attacker for
//        1 turn (no chance written: effect RES contest only; lasts through its next turn when it lands in its own
//        turn). Whenever Confusion on any unit disappears: +10% action bar; dispelled: +20% instead.
//   敌在酒碗处！ The Enemy Is at the Wine Bowl! (342_03, 3 onibi) · 5 stacks of Target of All on a random enemy until
//        the battle ends; then every enemy: L5 40% base chance Confusion for 1 turn; the next 342_01 is empowered.
//   众矢之的 Target of All (debuff, mark) · normal-attack damage taken +20%; the priority target of Confused units.
//        Hit by a normal attack: −1 stack (at most 1 per action). After a normal attack from an allied unit, if its
//        HP ratio is lower than the attacker's, it counterattacks that ally (normal attack, after the attacker's action).
// Readings (unverified — listed in the coverage note):
//   · "生命来源低于攻击来源" = the bearer's current HP ratio is lower than the attacker's.
//   · The counter is decided while the mark is still on (the hit that removes the last stack can still trigger it);
//     a counter never answers a Target of All counter (no ping-pong).
//   · 342_03 adds 5 stacks (no cap written); the mark has no chance written (effect RES contest only).
//   · The immediate normal attack / counter are pseudo turns: they do not tick status durations (the engine
//     counts real turns only; the kit's old +1 compensation was removed with that engine fix).
//   · Dodge covers enemy attackers only; a Confused ally always hits her.
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { targetableFoes,
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, noteValue, setNote,
  untargetableInBetting, setStackedStatus, stacksOn, applyContested, shiftBar, PERSIST,
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { inOwnTurn, currentSkillOf } from "./betting-scope.ts";
import { CONFUSE_ID, TARGET_OF_ALL_ID, confusedTarget } from "./betting-confusion.ts";

export const HOSHIGUMA = Object.freeze({
  immediateAttack: 1.0, empowerConfuse: 0.4, dodge: 0.45, barOnGone: 0.1, barOnDispel: 0.2,
  markStacks: 5, markCap: 99, markBasicTaken: 0.2, aoeConfuse: 0.4,
});
export const MARK_ID = TARGET_OF_ALL_ID, DODGE_ID = "bet:342_dodge";
export { CONFUSE_ID };
const N_EMPOWER = "342:empower:";

const markDefOf = () => markDef({ id: MARK_ID, name: "众矢之的", category: StatusCategory.DEBUFF_MARK,
  desc: "【减益、印记】受到的普攻伤害提升20%，并成为混乱者的优先攻击目标。被普攻攻击时消耗1层，每次行动中最多消耗1层。被友方单位普攻后，若生命低于攻击来源，则反击攻击来源。" }, StatusBook);
const dodgeDef = () => markDef({ id: DODGE_ID, name: "闪避", category: StatusCategory.BUFF_STATE,
  immuneTo: ["CONTROL", "DEBUFF"], desc: "betting-hoshiguma: 刀下留人闪避了这次普攻（伤害与附带的减益、控制）。" }, StatusBook);

export const isHoshiguma = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "342_02") && !!skillById(e, "342_03");
export const isConfused = (e: Entity): boolean => e.statuses.some(s => s.def.id === CONFUSE_ID);
export const markStacks = (e: Entity): number => stacksOn(e, MARK_ID);
export const isEmpowered = (h: Entity): boolean => noteValue(h, N_EMPOWER) !== null;
const hpRatio = (e: Entity): number => e.hp / Math.max(1, e.maxHp);
const isBasicNow = (battle: any, src: Entity): boolean => currentSkillOf(battle, src)?.cost === 0;
const basicOf = (e: Entity): any => e.skills.find((s: any) => (Number(s.cost) || 0) === 0) ?? null;

/** Battle of each installed entity (the target hook has no battle argument). */
const BATTLE_OF = new WeakMap<Entity, any>();
/** Per-battle action state: mark consumed / dodge rolled per (bearer, attacker), counters waiting for ACTION_END. */
interface ActionState { consumed: Set<string>; dodge: Map<string, boolean>; counters: Array<{ bearer: Entity; attacker: Entity }>; countering: Set<number> }
const STATE = new WeakMap<object, ActionState>();
const stateOf = (battle: any): ActionState => {
  let s = STATE.get(battle);
  if (!s) { s = { consumed: new Set(), dodge: new Map(), counters: [], countering: new Set() }; STATE.set(battle, s); }
  return s;
};

/** 1-turn Confusion counted on the bearer's turns (lasts through its next turn when it lands in its own turn). */
export async function confuse(battle: any, src: Entity, v: Entity, p: number | null, skill: string): Promise<boolean> {
  if (!v?.alive) return false;
  return applyContested(battle, src, v, bearerTurnControl(CONFUSE_ID), p, inOwnTurn(battle, v) ? 2 : 1, [], { skill, ref: "tips_103" });
}

// ───────────────────────── 听咱一言 / 敌在酒碗处！ ─────────────────────────

async function onSkillEnd(battle: any, h: Entity, ctx: any): Promise<void> {
  const id = ctx?.skill?.ir?.id;
  const v: Entity | undefined = ctx?.target;
  if (id === "342_03") return wineBowl(battle, h, v ?? null, ctx.skill.name);
  if (id !== "342_01" || !v || v.teamId === h.teamId) return;
  if (isEmpowered(h)) {
    setNote(h, N_EMPOWER, null);
    await confuse(battle, h, v, HOSHIGUMA.empowerConfuse, "听咱一言·敌在酒碗处！");
  }
  await battle.drainEvents();
  if (!v.alive || !isConfused(v) || isActionPrevented(v.statusDefs())) return;
  battle.rng.expect("hoshiguma_immediate_attack:" + v.id);
  if (!battle.rng.testHit(HOSHIGUMA.immediateAttack)) return;
  const basic = basicOf(v);
  if (!basic) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: h.id, skill: "听咱一言", target: v.id, effect: "混乱目标立即进行一次普攻" });
  const target = confusedTarget(battle, v);
  await battle.runPseudoTurn(v, TurnType.PSEUDO_TURN, { skill: basic, ...(target ? { target } : {}) });
}

async function wineBowl(battle: any, h: Entity, v: Entity | null, skill: string): Promise<void> {
  if (v && v.alive && v.teamId !== h.teamId) {
    await applyContested(battle, h, v, markDefOf(), null, PERSIST, [],
      { skill, ref: "buff_3423_1", stacks: HOSHIGUMA.markStacks, cap: HOSHIGUMA.markCap });
  }
  const foes = targetableFoes(battle, h);
  for (const e of foes) await confuse(battle, h, e, HOSHIGUMA.aoeConfuse, skill);
  setNote(h, N_EMPOWER, 1);
  battle.trace.push({ t: "PASSIVE_PROC", actor: h.id, skill, effect: "下一次听咱一言：40%基础概率混乱目标" });
}

// ───────────────────────── 众矢之的 (global: the mark outlives Hoshiguma) ─────────────────────────

function installMark(battle: any): void {
  ensureGlobalHandler(battle, "betting:342:mark:taken", EV.BEFORE_DAMAGE, (ctx: any) => {
    const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target;
    if (!src || !dst || !ctx.result || markStacks(dst) <= 0 || !isBasicNow(battle, src)) return;
    ctx.result.final *= 1 + HOSHIGUMA.markBasicTaken;
  });
  ensureGlobalHandler(battle, "betting:342:mark:hit", EV.AFTER_DAMAGE, (ctx: any) => {
    const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target;
    if (!src || !dst || src.id === dst.id || markStacks(dst) <= 0 || !isBasicNow(battle, src)) return;
    const s = stateOf(battle);
    const key = dst.id + ":" + src.id;
    if (s.consumed.has(key)) return;
    s.consumed.add(key);
    if (src.teamId === dst.teamId && dst.alive && hpRatio(dst) < hpRatio(src) && !s.countering.has(src.id)) {
      s.counters.push({ bearer: dst, attacker: src });
    }
    const st = dst.statuses.find(x => x.def.id === MARK_ID)!;
    const left = setStackedStatus(dst, st.def, st.stacks - 1, HOSHIGUMA.markCap, st.sourceId, [], PERSIST);
    battle.trace.push({ t: "STACKS", id: dst.id, status: MARK_ID, name: "众矢之的", stacks: left, gained: -1, skill: "普攻消耗" });
    if (left === 0) battle.queueEvent(EV.STATUS_EXPIRE, { battle, entity: dst, status: MARK_ID, name: "众矢之的", reason: "CONSUMED" }, dst.id, dst.teamId);
  });
  ensureGlobalHandler(battle, "betting:342:action-end", EV.ACTION_END, async (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (!a) return;
    const s = stateOf(battle);
    for (const k of [...s.consumed]) if (k.endsWith(":" + a.id)) s.consumed.delete(k);
    for (const k of [...s.dodge.keys()]) if (k.endsWith(":" + a.id)) s.dodge.delete(k);
    for (const e of battle.allEntities() as Entity[]) {
      for (const st of e.statuses.filter(x => x.def.id === DODGE_ID && x.sourceId === a.id)) e.expireStatus(st);
    }
    const mine = s.counters.filter(c => c.attacker.id === a.id);
    s.counters = s.counters.filter(c => c.attacker.id !== a.id);
    for (const { bearer, attacker } of mine) await markCounter(battle, bearer, attacker);
  });
}

async function markCounter(battle: any, bearer: Entity, attacker: Entity): Promise<void> {
  if (!bearer.alive || !attacker.alive || isActionPrevented(bearer.statusDefs())) return;
  const basic = basicOf(bearer);
  if (!basic) return;
  const s = stateOf(battle);
  battle.trace.push({ t: "COUNTER", actor: bearer.id, target: attacker.id, skill: basic.name, turn: battle.turn, by: "众矢之的" });
  s.countering.add(bearer.id);
  try { await battle.runPseudoTurn(bearer, TurnType.PSEUDO_TURN, { skill: basic, target: attacker }); }
  finally { s.countering.delete(bearer.id); }
}

/** Confused units attack a Target of All bearer first (any side, not themselves). */
function target(self: Entity, x: any, _cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive()) return null;
  const battle = BATTLE_OF.get(self);
  if (!battle) return null;
  if (x?.id === "342_03" && isHoshiguma(self)) {
    const foes = (battle.teams[self.teamId === 0 ? 1 : 0].members as Entity[]).filter(e => e.alive && !isSummonUnit(e) && !untargetableInBetting(e));
    if (!foes.length) return null;
    battle.rng.expect("hoshiguma_bowl_target");
    return { target: foes.length === 1 ? foes[0] : battle.rng.pick(foes), rule: "星熊童子: 敌在酒碗处！目标随机 (duel note)" };
  }
  if ((Number(x?.cost) || 0) !== 0 || !isConfused(self)) return null;
  const marked = (battle.allEntities() as Entity[])
    .filter(e => e.alive && e.id !== self.id && markStacks(e) > 0 && !untargetableInBetting(e))
    .sort((a, b) => markStacks(b) - markStacks(a) || a.id - b.id);
  return marked.length ? { target: marked[0], rule: "众矢之的: 混乱者优先攻击" } : null;
}

// ───────────────────────── 刀下留人 (passive) ─────────────────────────

async function dodgeCheck(battle: any, h: Entity, ctx: any): Promise<void> {
  const src: Entity | undefined = ctx?.input?.source;
  if (ctx?.input?.target?.id !== h.id || !src || src.teamId === h.teamId || !isBasicNow(battle, src)) return;
  const s = stateOf(battle);
  const key = h.id + ":" + src.id;
  let dodged = s.dodge.get(key);
  if (dodged === undefined) {
    if (isActionPrevented(h.statusDefs())) dodged = false;
    else { battle.rng.expect("hoshiguma_dodge:" + src.id); dodged = battle.rng.testHit(HOSHIGUMA.dodge); }
    s.dodge.set(key, dodged === true);
    if (dodged) {
      h.addStatus(dodgeDef(), src.id, 1, PERSIST, [], 1);
      battle.trace.push({ t: "DODGE", id: h.id, src: src.id, skill: "刀下留人" });
      await confuse(battle, h, src, null, "刀下留人");
    }
  }
  if (dodged) ctx.cancelled = true;
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const hs = entities.filter(isHoshiguma);
  if (!hs.length) return out;
  for (const e of battle.allEntities() as Entity[]) BATTLE_OF.set(e, battle);
  installMark(battle);
  for (const h of hs) {
    const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void, passive: boolean) =>
      registerOwnerHandler(battle, "betting:342:" + id + ":" + h.id, h.id, code, fn, "ALL", { passive });
    reg("skill-end", EV.SKILL_END, (ctx: any) => (ctx?.actor?.id === h.id ? onSkillEnd(battle, h, ctx) : undefined), false);
    reg("dodge", EV.BEFORE_DAMAGE, (ctx: any) => dodgeCheck(battle, h, ctx), true);
    reg("confuse-immune", EV.STATUS_ADD, (ctx: any) => {
      if (ctx?.entity?.id !== h.id || ctx?.status !== CONFUSE_ID) return;
      for (const st of h.statuses.filter(x => x.def.id === CONFUSE_ID)) {
        if (!h.expireStatus(st)) continue;
        battle.trace.push({ t: "IMMUNE", src: st.sourceId, dst: h.id, status: CONFUSE_ID, name: "混乱", by: "刀下留人", kind: "CONFUSE", consumed: false, ref: "tips_103", skill: "刀下留人" });
      }
    }, true);
    const gone = (dispel: boolean) => (ctx: any) => {
      if (ctx?.status !== CONFUSE_ID || !h.alive) return;
      const by = dispel && ctx?.by === "DISPEL";
      shiftBar(battle, h, by ? HOSHIGUMA.barOnDispel : HOSHIGUMA.barOnGone, "刀下留人");
      battle.trace.push({ t: "PASSIVE_PROC", actor: h.id, skill: "刀下留人", target: ctx?.entity?.id ?? null, effect: by ? "混乱被驱散：行动条+20%" : "混乱消失：行动条+10%" });
    };
    reg("confuse-expire", EV.STATUS_EXPIRE, gone(false), true);
    reg("confuse-remove", EV.STATUS_REMOVE, gone(true), true);
    out.push({ entityId: h.id, mechanic: "听咱一言 empowered 40% Confusion + L5 Confused target attacks at once · 刀下留人 Confusion immunity, 45% dodge of enemy normal attacks + Confusion on the attacker, +10% bar per Confusion gone (+20% dispelled) · 敌在酒碗处！ 5 Target of All on a random enemy + 40% Confusion on all enemies · Target of All (+20% normal-attack damage taken, Confused units' priority, −1 per action hit, counter on allied attackers with a higher HP ratio)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "342_02": { note: "刀下留人: immunity, dodge and the Confusion action-bar gains run in betting-hoshiguma.ts (compiled 10% / 20% bar rows removed)", patch: { timeline: [] } },
    "342_03": { note: "敌在酒碗处！: Target of All, the all-enemy Confusion and the empowered 听咱一言 run in betting-hoshiguma.ts (compiled mark slots and the immediate SOURCE_TURN Confusion removed)", patch: { statusRefConditionOnly: [0, 1], controlRefs: [] } },
  }),
  target,
  install,
};
