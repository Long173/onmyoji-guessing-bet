// compile/betting-yuki292.ts — 雪童子 (SSR 292, Global "Yuki", wiki "Yuki Douji") at max skill level. MAX (betting) mode only.
// (Not 雪御前 591 — that is compile/betting-yuki.ts.)
//
// Sources: data/kb/shikigami.json 292_01..292_03, buffs 2922_1 霜织庇护 / 2923_1 冰痕, tips_2 基础概率 / tips_12 传导伤害 /
// tips_14 庇护 / tips_101 冰冻 / tips_105 封印 / tips_106 压制 / tips_112 深度冰冻 / tips_5671 冰冻类效果, ai row 292, duiyi
// AI note; vdlonmyoji hero/292.json (its awakened line, 霜织庇护 at battle start / turn end, is already in the KB).
//   雪走 (292_01) · 100% ATK (L5, compiled, kept); KB target rule (below 20% HP first) compiled, kept.
//   霜天之织 (292_02, passive, sealed by passive suppression)
//     · each hit of an attack, and each conduction (link) damage: 25% base chance to Freeze for 1 bearer turn;
//     · an attack on a target already Frozen before the hit (by anyone): the Freeze becomes Deep Freeze (1 bearer turn,
//       cannot act, −20 SPD) and Ice Mark lands (−40% initial SPD, 2 bearer turns);
//     · damage to a target under a freeze-type control (Freeze / Deep Freeze / 霜冻 / 冰眠) x3;
//     · a freeze-type control landed on an enemy: undispellable shield of 150% initial ATK, 2 own turns;
//     · battle start and own turn end: Frostweave Ward (one at a time): blocks 1 passive suppression / soul seal /
//       freeze-type control / banish. Attacking a target that carries 庇护 (tips_14): the ward is lost, the 庇护 removed.
//   胧月雪华斩 (292_03, 3 onibi) · effect hit +200% until the end of the turn, then 3 x 160% ATK (L5); 1 onibi refunded
//     when the cast caused a freeze-type control.
//   AI · KB row: always 胧月雪华斩 when affordable (compiled, kept); its target = highest current HP (duel notes).
// Readings (unverified):
//   · Within a hit the damage comes first: the hit that freezes is not multiplied itself. The conversion has no written
//     chance, so it always works; Ice Mark is contested by effect RES like every enemy debuff.
//   · Attacks on a Deep Frozen target neither freeze again nor refresh it.
//   · x3 covers every damage of his that takes modifiers (soul damage too); soul damage never rolls the Freeze.
//   · The shield does not stack: a new one replaces the old one. A Freeze from his souls (雪幽魂) also grants it.
//   · The effect-hit bonus applies before the 3 hits. The refund is once per cast and counts the passive's freezes only.
//   · The ward blocks one status. Seals = enemy debuffs that disable passives or souls, except control effects (缴械, 变形)
//     and 御怨般若's 封印结界 (a field, not an applied status). It is a mark: an existing ward works while he is sealed.
//   · Only a status named exactly 庇护 on the attacked target is removed (not 律之庇护 / 月之庇护 / another 霜织庇护).
// Engine note: the kernel blocks banish itself (immuneTo); the other blocks remove the status when its STATUS_ADD event is
// drained, i.e. at the end of the attacker's cast.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnFlags } from "../kernel/types.ts";
import { CONTROL_EFFECTS, StatusBook } from "../kernel/status.ts";
import type { ActiveStatus, StatusDef } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  PERSIST, STATUS_TICK_TAG, applyContested, bettingActive, ensureGlobalHandler, ensureShieldTicker, entityById, gainOrbs,
  grantTimedShield, isSummonUnit, kbBaseAtk, markDef, registerOwnerHandler, setStackedStatus, skillById, targetableFoes,
  untargetableInBetting, isVictim
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { SUPPORT_TAG, inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const YUKI292 = Object.freeze({
  freezeP: 0.25, controlTurns: 1, deepSpd: -20, markSpd: -0.4, markTurns: 2,
  frozenMul: 3, shieldAtk: 1.5, shieldTurns: 2,
  ultHits: 3, ultRatio: 160, ultEfh: 2, ultTurns: 1, refund: 1,
});
export const WARD_ID = "bet:2922_1", ICE_MARK_ID = "bet:2923_1", EFH_ID = "bet:292_efh", SHIELD_TAG = "bet:292_shield";
const PASSIVE = "霜天之织", WARD = "霜织庇护", SHELTER_NAME = "庇护";

const wardDef = () => markDef({ id: WARD_ID, name: WARD, category: StatusCategory.COMMON_MARK, immuneTo: ["BANISH"], consumeOnImmune: true,
  desc: "【通用、印记】抵挡1次压制、封印、冰冻类效果或放逐。攻击时，若敌方存在庇护，则失去霜织庇护并移除敌方庇护。" }, StatusBook);
const iceMarkDef = () => markDef({ id: ICE_MARK_ID, name: "冰痕", category: StatusCategory.DEBUFF_MARK, durationPolicy: "TARGET_TURN",
  desc: "【减益、印记】降低40%初始速度，持续2回合。" }, StatusBook);
const efhDef = () => markDef({ id: EFH_ID, name: "胧月雪华斩·效果命中", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  desc: "胧月雪华斩：效果命中提升200%，直到回合结束。" }, StatusBook);

export const isYuki292 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "292_02") && !!skillById(e, "292_03");

/** tips_5671 冰冻类效果. */
const FREEZE_NAMES: ReadonlySet<string> = new Set(["冰冻", "深度冰冻", "霜冻", "冰眠"]);
const isFreezeType = (d: StatusDef): boolean => FREEZE_NAMES.has(d.name);
export const hasFreezeType = (e: Entity): boolean => e.statuses.some(s => isFreezeType(s.def));
const freezesOn = (e: Entity): ActiveStatus[] => e.statuses.filter(s => s.def.id === "freeze");
const turnsFor = (battle: any, e: Entity, n: number): number => (inOwnTurn(battle, e) ? n + 1 : n);

// ───────────────────────── Frostweave Ward ─────────────────────────

const wardOn = (e: Entity): ActiveStatus | null => e.statuses.find(s => s.def.id === WARD_ID && Number(s.stacks) > 0) ?? null;
const CONTROL_IDS: ReadonlySet<string> = new Set(CONTROL_EFFECTS.map(d => d.id));
const isSeal = (d: StatusDef): boolean => (d.suppressPassive || d.suppressSoul) && String(d.category).startsWith("DEBUFF")
  && !CONTROL_IDS.has(d.id) && !d.preventsAction && !d.preventsSkill && !d.forcesBasicAttack;

function grantWard(battle: any, y: Entity, reason: string): void {
  if (!y.alive || wardOn(y)) return;
  const def = wardDef();
  for (const st of y.statuses.filter(s => s.def.id === WARD_ID)) y.expireStatus(st);
  y.addStatus(def, y.id, 1, PERSIST, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: y.id, dst: y.id, status: WARD_ID, name: WARD, category: def.category, ref: "buff_2922_1", known: true, reason, skill: PASSIVE });
}

/** An enemy status the ward covers was just added to its bearer: both go. True = blocked. */
export function blockWithWard(battle: any, e: Entity, statusId: string): boolean {
  const ward = wardOn(e);
  if (!ward) return false;
  const st = [...e.statuses].reverse().find(s => s.def.id === statusId);
  if (!st || !(isFreezeType(st.def) || isSeal(st.def)) || entityById(battle, st.sourceId)?.teamId === e.teamId) return false;
  if (!e.expireStatus(st)) return false;
  e.expireStatus(ward);
  battle.trace.push({ t: "IMMUNE", src: st.sourceId, dst: e.id, status: st.def.id, name: st.def.name, by: WARD_ID,
    kind: isSeal(st.def) ? "DEBUFF" : "CONTROL", consumed: true, skill: PASSIVE });
  return true;
}

/** "攻击时，若敌方存在庇护，则失去霜织庇护并移除敌方庇护". */
function breakShelter(battle: any, y: Entity, v: Entity): void {
  const ward = wardOn(y);
  const shelters = v.statuses.filter(s => s.def.name === SHELTER_NAME);
  if (!ward || !shelters.length) return;
  y.expireStatus(ward);
  for (const st of shelters) {
    v.expireStatus(st);
    battle.trace.push({ t: "STATUS_REMOVE", id: v.id, status: st.def.id, name: st.def.name, by: "REMOVE", side: "ENEMY", what: "BUFF", src: y.id, skill: PASSIVE });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: v, status: st.def.id, name: st.def.name, by: "REMOVE", side: "ENEMY", what: "BUFF", src: y.id, skill: PASSIVE }, v.id, v.teamId);
  }
}

// ───────────────────────── Frostweave of the Sky ─────────────────────────

const isProc = (tag: string): boolean =>
  tag.startsWith("soul:") || tag.startsWith("reflect:") || tag.startsWith(STATUS_TICK_TAG) || tag.startsWith(SUPPORT_TAG);
type Strike = "ATTACK" | "CONDUCTION" | null;
/** What a damage of his counts as (null = soul damage, DoT, shared damage: no Freeze roll). */
function strikeOf(ctx: any): Strike {
  if (isProc(String(ctx?.input?.skillTag ?? ""))) return null;
  const type = ctx?.result?.type;
  if (type === DamageType.CONDUCTION) return "CONDUCTION";
  return type === DamageType.INDIRECT ? null : "ATTACK";
}

/** Damage inputs whose target was Frozen before the hit. */
const hitFrozen = new WeakSet<object>();
/** Freeze-type controls landed by the passive during the running 胧月雪华斩. */
const landed = new WeakMap<Entity, number>();
const countLanded = (y: Entity): void => { if (landed.has(y)) landed.set(y, landed.get(y)! + 1); };

function beforeDamage(battle: any, y: Entity, ctx: any): void {
  const v: Entity | undefined = ctx?.input?.target;
  if (!v || v.teamId === y.teamId) return;
  if (freezesOn(v).length) hitFrozen.add(ctx.input);
  if (!hasFreezeType(v) || ctx.result.ignoresModifiers || String(ctx.input.skillTag ?? "").startsWith(SUPPORT_TAG)) return;
  ctx.result.final *= YUKI292.frozenMul;
  battle.trace.push({ t: "DAMAGE_BOOST", src: y.id, dst: v.id, by: "292_02", name: PASSIVE, mul: YUKI292.frozenMul, reason: "target frozen", skill: PASSIVE });
}

async function deepen(battle: any, y: Entity, v: Entity): Promise<void> {
  for (const st of freezesOn(v)) v.expireStatus(st);
  const def = bearerTurnControl("deepFreeze"), turns = turnsFor(battle, v, YUKI292.controlTurns);
  setStackedStatus(v, def, 1, 1, y.id, [{ prop: "spd", value: YUKI292.deepSpd, mode: "FIXED" }], turns);
  battle.trace.push({ t: "STATUS_APPLY", src: y.id, dst: v.id, status: def.id, name: def.name, category: def.category, duration: turns,
    ref: "CONTROL:deepFreeze", known: true, skill: PASSIVE, converted: "freeze" });
  if (!blockWithWard(battle, v, def.id)) countLanded(y);
  const marked = v.statuses.some(s => s.def.id === ICE_MARK_ID && s.sourceId === y.id);
  await applyContested(battle, y, v, iceMarkDef(), null, turnsFor(battle, v, YUKI292.markTurns),
    marked ? [] : [{ prop: "spd", value: YUKI292.markSpd, mode: "ADD_RATE" }], { skill: PASSIVE, ref: "buff_2923_1" });
}

async function afterDamage(battle: any, y: Entity, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.input?.target;
  const strike = strikeOf(ctx);
  if (!strike || !v?.alive || v.hpZero || v.teamId === y.teamId) return;
  if (strike === "ATTACK" && hitFrozen.has(ctx.input) && freezesOn(v).length) return deepen(battle, y, v);
  if (v.hasStatus("deepFreeze")) return;
  const ok = await applyContested(battle, y, v, bearerTurnControl("freeze"), YUKI292.freezeP, turnsFor(battle, v, YUKI292.controlTurns), [],
    { skill: PASSIVE, ref: "CONTROL:freeze" });
  if (ok && !blockWithWard(battle, v, "freeze")) countLanded(y);
}

/** His live 霜天之织 shields (the kernel keeps the tag only inside the shield id). */
export const frostShields = (y: Entity): any[] => (y.shields as any[]).filter(sh => !sh.broken && String(sh.id).startsWith("sh_" + SHIELD_TAG + "_"));

/** A freeze-type control of his is on an enemy (event drained after the cast): new shield, the old one goes. */
function frostShield(battle: any, y: Entity, ctx: any): void {
  const v: Entity | undefined = ctx?.entity;
  if (!v || v.teamId === y.teamId || !y.alive) return;
  // The event names no source: a new status is the last one of its kind on the bearer.
  const same = v.statuses.filter(s => s.def.id === ctx.status && isFreezeType(s.def));
  const mine = ctx.merged ? same.some(s => s.sourceId === y.id) : same[same.length - 1]?.sourceId === y.id;
  if (!mine) return;
  for (const sh of frostShields(y)) sh.broken = true;
  grantTimedShield(battle, y, y, kbBaseAtk(y) * YUKI292.shieldAtk, turnsFor(battle, y, YUKI292.shieldTurns),
    { tag: SHIELD_TAG, skill: PASSIVE, reason: "冰冻类效果", base: "initialAtk", ratio: YUKI292.shieldAtk * 100, dispellable: false });
}

// ───────────────────────── hooks ─────────────────────────

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "292_03") return null;
  return {
    kind: "YUKI292_MOONLIT_SLASH",
    run: async (battle, y, hurt, primary) => {
      const v = primary?.alive && isVictim(y, primary) ? primary : targetableFoes(battle, y)[0];
      if (!v) return;
      hurt.push(v);
      setStackedStatus(y, efhDef(), 1, 1, y.id, [{ prop: "efh", value: YUKI292.ultEfh, mode: "FIXED" }], YUKI292.ultTurns);
      battle.trace.push({ t: "STATUS_APPLY", src: y.id, dst: y.id, status: EFH_ID, name: efhDef().name, category: StatusCategory.BUFF_STATE, duration: YUKI292.ultTurns, known: true, skill: x.name });
      const ratio = Number(x.damage?.[0]?.ratioMax ?? YUKI292.ultRatio) / 100;
      landed.set(y, 0);
      try {
        for (let h = 1; h <= YUKI292.ultHits && v.alive && y.alive; h++) {
          await battle.withinResolution({ id: "HIT:" + x.name + "#" + h, type: "HIT" },
            () => battle.damage(y, v, y.prop("atk") * ratio, DamageType.NORMAL, 1, x.lifesteal ?? null));
        }
        if (landed.get(y)! > 0) gainOrbs(battle, y, y.teamId, YUKI292.refund, x.name);
      } finally { landed.delete(y); }
    },
  };
}

/** Duel notes: "技能选择生命值最高者". */
function target(y: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "292_03" || !isYuki292(y)) return null;
  const pool = cands.filter(c => c.alive && c.teamId !== y.teamId && !untargetableInBetting(c));
  if (!pool.length) return null;
  return { target: pool.reduce((a, b) => (b.hp > a.hp ? b : a)), rule: "雪童子: 技能选择生命值最高的敌方 (duiyi)" };
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const mine = entities.filter(isYuki292);
  if (!mine.length) return out;
  installTurnTracker(battle);
  ensureShieldTicker(battle);
  // Before the shield handlers: a blocked Freeze grants the enemy 雪童子 nothing.
  ensureGlobalHandler(battle, "betting:292:ward", EV.STATUS_ADD, ctx => { if (ctx?.entity) blockWithWard(battle, ctx.entity, String(ctx.status ?? "")); });
  for (const y of mine) {
    const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL" = "SELF", passive = true) =>
      registerOwnerHandler(battle, "betting:292:" + id + ":" + y.id, y.id, code, fn, range, { passive });
    reg("ward-start", EV.BATTLE_START, () => grantWard(battle, y, "BATTLE_START"));
    reg("ward-turn", EV.TURN_END, ctx => { if (ctx?.actor?.id === y.id) grantWard(battle, y, "TURN_END"); });
    reg("shelter", EV.BEFORE_DAMAGE, ctx => {
      const v: Entity | undefined = ctx?.input?.target;
      if (v && v.teamId !== y.teamId && strikeOf(ctx) === "ATTACK") breakShelter(battle, y, v);
    }, "SELF", false);
    reg("frozen-damage", EV.BEFORE_DAMAGE, ctx => beforeDamage(battle, y, ctx));
    reg("freeze", EV.AFTER_DAMAGE, ctx => afterDamage(battle, y, ctx));
    reg("shield", EV.STATUS_ADD, ctx => frostShield(battle, y, ctx), "ALL");
    ensureGlobalHandler(battle, "betting:292:cleanup:" + y.id, EV.ACTION_END, ctx => {
      // A ward spent on a banish keeps 0 stacks in the kernel; 效果命中 of a cast outside his own turn ends with the action.
      for (const st of y.statuses.filter(s => s.def.id === WARD_ID && Number(s.stacks) <= 0)) y.expireStatus(st);
      if (ctx?.actor?.id === y.id && !TurnFlags[ctx.type as keyof typeof TurnFlags]?.countsAsTurn && !inOwnTurn(battle, y)) {
        for (const st of y.statuses.filter(s => s.def.id === EFH_ID)) y.expireStatus(st);
      }
    });
    out.push({ entityId: y.id, mechanic: "雪走 100% · 霜天之织 (25% Freeze per hit, Frozen => Deep Freeze + Ice Mark −40% SPD, x3 damage vs frozen, 150% initial-ATK shield, Frostweave Ward) · 胧月雪华斩 3 x 160%, effect hit +200%, 1 onibi refunded on a freeze · KB AI, skill 3 on the highest HP" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "292_02": { note: "霜天之织: Freeze / Deep Freeze / Ice Mark per hit, x3 damage, the shield and Frostweave Ward are run by betting-yuki292.ts (compiled control, shield and buff slots removed)", patch: { shield: [], controlRefs: [], statusRefConditionOnly: [0, 1] } },
    "292_03": { note: "胧月雪华斩: effect hit +200% (missing in the IR) and the onibi refund (compiled as unconditional) are run by betting-yuki292.ts", patch: { orb: { gain: 0, cost: 3 } } },
  }),
  damageHook,
  target,
  install,
};
