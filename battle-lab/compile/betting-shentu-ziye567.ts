// compile/betting-shentu-ziye567.ts — 申屠子夜 (collab SSR 567, Global "Shentu Ziye") at max skill level.
// MAX (betting) mode only.
//
// Sources: data/kb/shikigami.json 567_01..567_03 (+ upgrade lines), buff 5671_1 水行昭神 (Water Deity), tips_5671 冰冻类效果 /
// tips_27 可行动状态 / tips_11 唯一效果 / tips_2 基础概率; vdlonmyoji hero/567.json (awakened text = KB text, no extra
// skills); ai row 567 (3技能 unconditionally). Before this module both damage skills and the AI were right, but the whole
// passive (the stance, freeze, doubled attacks, extra hits, +20% damage) never ran.
//   寒冰乍破 (567_01) · 125% ATK (L5).
//   渊冰三尺 (567_02, passive, one per side, sealed by passive suppression)
//     · an enemy gets a freeze-type effect (Freeze / Deep Freeze / 霜冻 / 冰眠) while Ziye is actionable: Water Deity
//       stance, 2 own turns, reset by every new trigger;
//     · in the stance: each attack has a 20% base chance (L3) to Freeze for 1 bearer turn; attacks on a target under a
//       freeze-type effect are doubled; another ally applies a freeze-type effect: 1 extra hit of 75% of Ziye's ATK (L4)
//       on that target (at most 900% of the applier's initial ATK), which neither freezes nor is doubled; damage to
//       targets under a freeze-type effect +20% (L5).
//   画水镂冰 (567_03, 3 onibi) · 3 x 55% ATK (L5) on every enemy.
//   AI · KB row 567 (画水镂冰 whenever affordable, else the basic attack) compiled correctly, kept.
// Readings (unverified):
//   · Any source counts for the entry (allies, Ziye's own Freeze or souls). The freeze that starts the stance gives no
//     extra hit; the following ones do, those of the same cast included.
//   · "攻击次数翻倍" is checked before each of the 1 / 3 attacks: a target under a freeze-type effect takes it twice, and
//     both copies roll the Freeze. So a Freeze landed by the first attack of 画水镂冰 doubles the next two.
//   · The extra hit is normal damage: it can crit and trigger souls, and gets the +20%. The 900% cap is on the final damage.
//     It needs the stance, not an actionable state.
//   · +20% covers every damage of his that takes modifiers (soul damage too).
//   · While the passive is suppressed the stance is kept but does nothing.
// Engine note: STATUS_ADD events carry no source and are drained at the end of the attacker's cast. The source is read from
// the status on the target, so a freeze already replaced or removed inside the same cast (201 / 292 converting Freeze to
// Deep Freeze) counts once, through the status that is left.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { DamageInput } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  applyContested, bettingActive, controlsOn, entityById, isSummonUnit, kbBaseAtk, markDef, registerOwnerHandler,
  setStackedStatus, skillById, targetableFoes, isVictim
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const ZIYE567 = Object.freeze({
  basicRatio: 125, ultRatio: 55, ultHits: 3,
  stanceTurns: 2, freezeP: 0.2, freezeTurns: 1, extraRatio: 75, extraCap: 9, frozenBonus: 0.2,
});
export const STANCE_ID = "bet:5671_1", EXTRA_TAG = "betting-567:water-deity";
const PASSIVE = "渊冰三尺", STANCE = "水行昭神";

const stanceDef = () => markDef({ id: STANCE_ID, name: STANCE, category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  desc: "【通用、印记】攻击时有20%基础概率施加冰冻1回合，对处于冰冻类效果的敌方目标攻击次数翻倍、伤害增加20%。其他友方施加冰冻类效果时，额外对目标造成1次申屠子夜攻击75%的伤害。" }, StatusBook);

export const isZiye = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "567_02") && !!skillById(e, "567_03");

/** tips_5671 冰冻类效果 (by name: kits define their own 霜冻). */
const FREEZE_NAMES: ReadonlySet<string> = new Set(["冰冻", "深度冰冻", "霜冻", "冰眠"]);
const isFreezeType = (d: StatusDef): boolean => FREEZE_NAMES.has(d.name);
export const hasFreezeType = (e: Entity): boolean => e.statuses.some(s => isFreezeType(s.def));
const turnsFor = (battle: any, e: Entity, n: number): number => (inOwnTurn(battle, e) ? n + 1 : n);

/** tips_11: only the first living Ziye of the side has the passive. */
const isHolder = (battle: any, z: Entity): boolean =>
  (battle.teams[z.teamId].members as Entity[]).find(e => e.alive && isZiye(e))?.id === z.id;
/** tips_27: no control effect, not banished, not off the field. */
const isActionable = (z: Entity): boolean =>
  z.alive && !z.hpZero && !controlsOn(z).length && !z.statuses.some(s => s.def.preventsAction)
  && !(z.notes ?? []).some(n => n.startsWith("offField:"));
/** The stance is up and its passive is not suppressed. */
export const stanceWorks = (battle: any, z: Entity): boolean =>
  z.hasStatus(STANCE_ID) && !battle.bus.suppressProvider?.(z.id)?.passive;

// ───────────────────────── Water Deity stance ─────────────────────────

function enterStance(battle: any, z: Entity): void {
  const def = stanceDef(), turns = turnsFor(battle, z, ZIYE567.stanceTurns);
  const isRefresh = z.hasStatus(STANCE_ID);
  setStackedStatus(z, def, 1, 1, z.id, [], turns);
  battle.trace.push({ t: "STATUS_APPLY", src: z.id, dst: z.id, status: STANCE_ID, name: STANCE, category: def.category, duration: turns,
    ref: "buff_5671_1", known: true, skill: PASSIVE, ...(isRefresh ? { refreshed: true } : {}) });
}

/** Source of the freeze-type effect a STATUS_ADD event is about (null: already gone from the target). */
function freezeSource(battle: any, v: Entity, ctx: any): Entity | null {
  const same = v.statuses.filter(s => s.def.id === ctx.status && isFreezeType(s.def));
  const merged = ctx.merged ? same.find(s => s.remaining === ctx.remaining && s.stacks === ctx.stacks) : undefined;
  const st = merged ?? same[same.length - 1];
  return st ? entityById(battle, st.sourceId) : null;
}

/** Final-damage cap of the running extra hits, by damage input. */
const extraCaps = new WeakMap<object, number>();

async function extraHit(battle: any, z: Entity, v: Entity, applier: Entity): Promise<void> {
  const input: DamageInput = { source: z, target: v, base: z.prop("atk") * ZIYE567.extraRatio / 100, rate: 1, type: DamageType.NORMAL, skillTag: EXTRA_TAG };
  extraCaps.set(input, kbBaseAtk(applier) * ZIYE567.extraCap);
  battle.trace.push({ t: "PASSIVE_PROC", actor: z.id, skill: PASSIVE, target: v.id, effect: "其他友方施加冰冻类效果：额外造成攻击75%的伤害" });
  await battle.withinResolution({ id: "HIT:" + STANCE + "#" + v.id, type: "HIT" }, () => dealDamage(battle, input));
}

async function onStatusAdd(battle: any, z: Entity, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.entity;
  if (!v || v.teamId === z.teamId || !FREEZE_NAMES.has(String(ctx.name)) || !isHolder(battle, z)) return;
  const src = freezeSource(battle, v, ctx);
  if (!src) return;
  const wasInStance = z.hasStatus(STANCE_ID);
  if (isActionable(z)) enterStance(battle, z);
  if (wasInStance && src.teamId === z.teamId && src.id !== z.id && v.alive && !v.hpZero) await extraHit(battle, z, v, src);
}

/** L5 +20% against freeze-type effects, then the cap of an extra hit. */
function beforeDamage(battle: any, z: Entity, ctx: any): void {
  const v: Entity | undefined = ctx?.input?.target;
  if (!v || v.teamId === z.teamId) return;
  if (!ctx.result.ignoresModifiers && hasFreezeType(v) && stanceWorks(battle, z)) {
    const mul = 1 + ZIYE567.frozenBonus;
    ctx.result.final *= mul;
    battle.trace.push({ t: "DAMAGE_BOOST", src: z.id, dst: v.id, by: "567_02", name: PASSIVE, mul, reason: "target frozen", skill: PASSIVE });
  }
  const cap = extraCaps.get(ctx.input);
  if (cap !== undefined) ctx.result.final = Math.min(ctx.result.final, cap);
}

// ───────────────────────── attacks ─────────────────────────

/** One attack of a skill: twice on a target already under a freeze-type effect, each copy rolling the Freeze. */
async function attack(battle: any, z: Entity, v: Entity, ratio: number, x: any, n: number): Promise<void> {
  const copies = stanceWorks(battle, z) && hasFreezeType(v) ? 2 : 1;
  for (let c = 1; c <= copies && v.alive && z.alive; c++) {
    await battle.withinResolution({ id: "HIT:" + x.name + "#1." + n + (c > 1 ? "x" + c : ""), type: "HIT" },
      () => battle.damage(z, v, z.prop("atk") * ratio / 100, DamageType.NORMAL, 1, x.lifesteal ?? null));
    if (!v.alive || v.hpZero || !z.alive || !stanceWorks(battle, z)) continue;
    await applyContested(battle, z, v, bearerTurnControl("freeze"), ZIYE567.freezeP, turnsFor(battle, v, ZIYE567.freezeTurns), [],
      { skill: PASSIVE, ref: "CONTROL:freeze" });
  }
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || (x?.id !== "567_01" && x?.id !== "567_03")) return null;
  const isUlt = x.id === "567_03";
  const ratio = Number(x.damage?.[0]?.ratioMax ?? (isUlt ? ZIYE567.ultRatio : ZIYE567.basicRatio));
  return {
    kind: "ZIYE567",
    run: async (battle, z, hurt, primary) => {
      const foes = targetableFoes(battle, z);
      const single = primary?.alive && isVictim(z, primary) ? primary : foes[0];
      const victims = isUlt ? foes : single ? [single] : [];
      hurt.push(...victims.filter(v => !hurt.includes(v)));
      for (let n = 1; n <= (isUlt ? ZIYE567.ultHits : 1); n++) {
        for (const v of victims) if (v.alive && z.alive) await attack(battle, z, v, ratio, x, n);
      }
    },
  };
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const mine = entities.filter(isZiye);
  if (!mine.length) return [];
  installTurnTracker(battle);
  stanceDef();
  return mine.map(z => {
    registerOwnerHandler(battle, "betting:567:stance:" + z.id, z.id, EV.STATUS_ADD, ctx => onStatusAdd(battle, z, ctx), "ALL");
    registerOwnerHandler(battle, "betting:567:damage:" + z.id, z.id, EV.BEFORE_DAMAGE, ctx => beforeDamage(battle, z, ctx), "SELF", { passive: false });
    return { entityId: z.id, mechanic: "enemy gets a freeze-type effect => Water Deity 2 turns: 20% Freeze per attack, attacks doubled and +20% damage on frozen targets, 75% ATK extra hit when another ally freezes · 125% · 3 x 55% on all · KB AI" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "567_02": { note: "渊冰三尺: the stance and its effects are run by betting-shentu-ziye567.ts (compiled stance slot of the never-cast passive removed)", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  install,
};
