// compile/betting-hone-onna223.ts — 骨女 (SR 223, Global "Hone Onna") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 223_01..223_03 (+ upgrade lines), buff 2232_1 怨气 (Resentment); vdlonmyoji hero/223.json
// (user-trusted): same text, the +5% ATK per stack is the awakened line; kamigame.jp 骨女 (2022-05-27, no longer maintained): same
// numbers, any number of revives, sealing the passive prevents the revive. KB AI row 223, duel note 223.
// Before this module: 怨生 did nothing in betting mode (no stacks, no revive) and 一步一息 counted the target's full DEF.
//   骨刃 (223_01) · 125% ATK (L5): compiled, kept.
//   怨生 (223_02, passive, sealed by passive suppression) · attacked by an enemy: +1 怨气 (max 6), +5% ATK each. Defeated with 4 or
//        more: all of them are used, Hone Onna revives at once and is healed for 20% of max HP.
//   一步一息 (223_03, 3 onibi) · 3 x 94% ATK (L5) on one target (compiled hits, kept), ignoring 40% of its DEF.
//   AI · KB skill rows (compiled, kept): 一步一息 whenever affordable, else 骨刃 (a unit below 30% HP first). 一步一息 aims at the highest
//        HP ratio (duel note, over the KB row "above 40% HP first").
// Readings (unverified):
//   · One stack per attack (one skill cast), not per hit, as in the kits of Shuten Doji 219 and Satori 249. Conduction, indirect,
//     soul, reflected and damage-over-time damage is no attack. A counterattack or an assist is one.
//   · The lethal attack does not count for the revive, a stack from its earlier hits included (user ruling 2026-12-31).
//   · 怨气 is a general state: neither dispelled nor cleansed, no duration. Stacks held stay while the passive is sealed.
//   · The revive heal is healing, not recovery: healing reductions apply. No limit on the number of revives.
//   · DEF ignore multiplies with other cuts (网切: 55% x 60% of the DEF counts).
// Not modelled: nothing.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import { applySelfRevive } from "../kernel/self-revive.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  STATUS_TICK_TAG, bettingActive, ensureGlobalHandler, isSummonUnit, markDef, registerOwnerHandler, setStackedStatus, skillById, stacksOn,
} from "./betting-shared.ts";
import { currentHit } from "./betting-scope.ts";
import { countedDef, registerPierce, setCountedDef } from "./betting-pierce.ts";

export const HONE_ONNA = Object.freeze({ stackCap: 6, perStack: 0.05, reviveAt: 4, revivePercent: 20, defIgnore: 0.4 });
export const RESENT_ID = "bet:2232_1";
const RESENT = "怨气", PASSIVE = "怨生", PASSIVE_ID = "223_02", STEP_ID = "223_03";
/** After 网切 (soul handlers: priority 20), which recomputes the hit from the full DEF. */
const PIERCE_PRIORITY = 10;
const NOT_AN_ATTACK = ["soul:", "reflect:", STATUS_TICK_TAG];

const resentDef = (): StatusDef => markDef({ id: RESENT_ID, name: RESENT, category: StatusCategory.COMMON_MARK,
  desc: "【通用、状态】每层提升5%攻击，上限6层。阵亡时若拥有4层以上，则消耗所有层数并复活。" }, StatusBook);

export const isHoneOnna = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE_ID) && !!skillById(e, STEP_ID);
export const resentmentOf = (h: Entity): number => stacksOn(h, RESENT_ID, h.id);

// ───────────────────────── 怨生 ─────────────────────────

/** Attacks (resolution scope of the skill cast) that already gave their stack. */
const counted = new WeakMap<Entity, WeakSet<object>>();
/** Attack that gave the newest stack. */
const lastGrant = new WeakMap<Entity, object>();

/** The skill cast this damage belongs to, or null when it is no attack. */
function attackOf(battle: any, ctx: any): object | null {
  const type = ctx.result?.type ?? ctx.input.type, tag = String(ctx.input.skillTag ?? "");
  if (type === DamageType.CONDUCTION || type === DamageType.INDIRECT || NOT_AN_ATTACK.some(p => tag.startsWith(p))) return null;
  return [...(battle.resolutionStack ?? [])].reverse().find((s: any) => s?.type === "SKILL") ?? null;
}

/** AFTER_DAMAGE comes before the defeat is settled: the lethal hit itself gives nothing. */
function onAttacked(battle: any, h: Entity, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source;
  if (!bettingActive() || ctx?.input?.target?.id !== h.id || !src || src.teamId === h.teamId || !h.alive || !(h.hp > 0)) return;
  const attack = attackOf(battle, ctx);
  const done = counted.get(h) ?? new WeakSet<object>();
  if (!attack || done.has(attack)) return;
  counted.set(h, done.add(attack));
  const before = resentmentOf(h);
  if (before >= HONE_ONNA.stackCap) return;
  lastGrant.set(h, attack);
  const stacks = setStackedStatus(h, resentDef(), before + 1, HONE_ONNA.stackCap, h.id, [{ prop: "atk", value: HONE_ONNA.perStack, mode: "ADD_RATE" }]);
  battle.trace.push({ t: "STACKS", id: h.id, status: RESENT_ID, name: RESENT, stacks, before, skill: PASSIVE, reason: "受到攻击", ref: "buff_2232_1" });
}

async function onDefeat(battle: any, ctx: any): Promise<void> {
  const h: Entity | undefined = ctx?.target;
  if (!bettingActive() || !h?.dead || !isHoneOnna(h)) return;
  // Asks the bus: a seal on Hone Onna, or damage that triggers no passive of its target.
  if (battle.bus.suppressProvider?.(h.id)?.passive) return;
  const granted = lastGrant.get(h), isFromLethal = !!granted && (battle.resolutionStack ?? []).includes(granted);
  await applySelfRevive(battle, h, {
    hpPercent: HONE_ONNA.revivePercent, consumeStacks: true, requireStacks: { statusRef: RESENT_ID, n: HONE_ONNA.reviveAt + (isFromLethal ? 1 : 0) },
    channel: "HEAL", clause: "阵亡时，若拥有4层以上怨气，则消耗所有层数，立即复活并治疗生命上限20%的生命",
  });
}

// ───────────────────────── 一步一息 ─────────────────────────

/** The HIT scope, not the SKILL scope: an onibi-short cast resolves as 骨刃 inside the scope of 一步一息. */
function pierce(battle: any, ctx: any): void {
  const h: Entity | undefined = ctx?.input?.source;
  if (!bettingActive() || !h || !ctx.result || ctx.input.skillTag || !isHoneOnna(h)) return;
  if (!currentHit(battle).hit?.startsWith("HIT:" + skillById(h, STEP_ID).name + "#")) return;
  setCountedDef(ctx, countedDef(ctx.result) * (1 - HONE_ONNA.defIgnore));
}

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== STEP_ID || !cands.length || !isHoneOnna(self)) return null;
  return { target: cands.reduce((a, b) => (b.hp / b.maxHp > a.hp / a.maxHp ? b : a)), rule: "骨女: 三技能选择生命比例最高者 (duel note)" };
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const units = bettingActive() ? entities.filter(isHoneOnna) : [];
  if (!units.length) return [];
  registerPierce(battle, "betting:223:pierce", ctx => pierce(battle, ctx), PIERCE_PRIORITY);
  ensureGlobalHandler(battle, "betting:223:death", EV.DEATH, (ctx: any) => onDefeat(battle, ctx));
  return units.map(h => {
    registerOwnerHandler(battle, "betting:223:attacked:" + h.id, h.id, EV.AFTER_DAMAGE, (ctx: any) => onAttacked(battle, h, ctx), "ALL");
    return { entityId: h.id, mechanic: "怨生: +1 怨气 per enemy attack (max 6, +5% ATK each); defeated with 4+: all used, revive with 20% max HP · 一步一息 ignores 40% DEF" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "223_02": { note: "怨生: stacks and revive run in betting-hone-onna223.ts", patch: { heal: [], statusRefConditionOnly: [0, 1], selfRevive: null } },
  }),
  target,
  install,
};
