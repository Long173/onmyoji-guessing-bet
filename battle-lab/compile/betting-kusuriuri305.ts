// compile/betting-kusuriuri305.ts — 卖药郎 (SSR collab 305, Global "Medicine Seller", wiki Kusuriuri) at max skill level.
// MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 305_01..305_03 (+ upgrade lines), buffs.json 3052_1 看破 (Insight), tips_6 护盾 /
// tips_11 唯一效果; vdlonmyoji hero 305: awakened 道物之真理 has a 50% mark chance (the local KB only has the 40% line; no
// sub-skill, no other awakened line); KB AI row 305; duiyi.json ("技能选择生命比例最低者").
// Before this module there were no Scales at all, every 退魔 put Insight on HIMSELF, its Insight branch never ran, and the
// KB target rule was not understood (first enemy of the list).
//   释物之形 (305_01)       · 125% ATK (L5): compiled, kept.
//   道物之真理 (305_02)     · passive (sealed by passive suppression, one per side):
//        an enemy's turn ends => 50% chance (awakened) of 1 Scale on it, max 3;
//        his attacks deal +33% damage per Scale on the target;
//        an enemy with 1 / 2 / 3 Scales below 30% / 40% / 60% HP => all its Scales become Insight, 2 turns.
//   退魔 (305_03, 3 onibi)  · 328.75% ATK (L5), then 1 Scale on the target.
//        Target with Insight: instead 300% of its current HP (max 600% ATK), ignoring shields, not shared, and triggering
//        neither its souls nor its passives.
//   AI  · compiled KB skill row kept (退魔 whenever affordable). Target: lowest HP ratio, a target with Scales (basic) or
//        Insight (退魔) counting as 20 points lower.
// Readings (unverified — listed in the coverage note):
//   · "50%概率" is a plain chance (no "基础概率"): no effect hit / RES. Enemy summons can be marked too.
//   · The conversion is checked whenever an enemy loses HP or gets a Scale; Scales can build up again next to Insight.
//   · Insight counts on its bearer's turns (no 维持) and is not used up by 退魔.
//   · The Insight hit is a normal damage: it can crit, is reduced by DEF, and the Scale bonus applies on top of the cap.
//   · The Insight branch replaces the whole sentence: it adds no Scale.
//   · Scales and Insight cannot be dispelled (marks).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { DamageInput } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, foeUnits, isSummonUnit, markDef, passiveSuppressed, registerOwnerHandler, setStackedStatus, skillById,
  stacksOn, targetableFoes, untargetableInBetting, isVictim
} from "./betting-shared.ts";
import { currentSkillOf } from "./betting-scope.ts";

export const KUSURIURI = Object.freeze({
  markChance: 0.5, scaleCap: 3, perScale: 0.33, below: Object.freeze([0.3, 0.4, 0.6]), insightTurns: 2,
  ratio: 328.75, hpRatio: 3, capAtk: 6, aiBias: 0.2,
});
export const SCALE_ID = "bet:305_scale", INSIGHT_ID = "bet:3052_1";
const BASIC_ID = "305_01", PASSIVE_ID = "305_02", ULT_ID = "305_03";
const PASSIVE = "道物之真理", SCALE = "天平", INSIGHT = "看破";
/** Runs before the other handlers of the event. */
const FIRST = 1000;

const scaleDef = () => markDef({ id: SCALE_ID, name: SCALE, category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】上限3个。卖药郎攻击带有天平的目标时，每个天平提升33%伤害。" }, StatusBook);
const insightDef = () => markDef({ id: INSIGHT_ID, name: INSIGHT, category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  desc: "【通用、印记】已经被卖药郎知晓所有要素。" }, StatusBook);

export const isKusuriuri305 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE_ID) && !!skillById(e, ULT_ID);
export const scalesOn = (v: Entity): number => stacksOn(v, SCALE_ID);
export const hasInsight = (v: Entity): boolean => v.statuses.some(s => s.def.id === INSIGHT_ID);
const hpRatio = (e: Entity): number => e.hp / Math.max(1, e.maxHp);
/** 唯一效果: only the first living one of a side runs the passive. */
const isActiveCopy = (battle: any, k: Entity): boolean =>
  (battle.teams[k.teamId].members as Entity[]).find(e => e.alive && isKusuriuri305(e)) === k;

// ───────────────────────── Scales and Insight ─────────────────────────

/** Unit whose real turn runs, until its durations have been counted down (later than the end of the action). */
const turnOwner = new WeakMap<object, number>();

/** All Scales of `v` become Insight once its HP is low enough for their number. */
function convert(battle: any, k: Entity, v: Entity): void {
  const n = scalesOn(v);
  if (!(n > 0) || !v.alive || !(v.hp > 0) || passiveSuppressed(k) || !isActiveCopy(battle, k)) return;
  if (hpRatio(v) >= KUSURIURI.below[Math.min(n, KUSURIURI.scaleCap) - 1]) return;
  for (const st of v.statuses.filter(s => s.def.id === SCALE_ID)) v.expireStatus(st);
  const duration = KUSURIURI.insightTurns + (turnOwner.get(battle) === v.id ? 1 : 0);
  setStackedStatus(v, insightDef(), 1, 1, k.id, [], duration);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: v.id, status: INSIGHT_ID, name: INSIGHT, category: StatusCategory.COMMON_MARK, duration, ref: "buff_3052_1", known: true, skill: PASSIVE });
}

function addScale(battle: any, k: Entity, v: Entity, skill: string): void {
  if (!v.alive || !(v.hp > 0)) return;
  const before = scalesOn(v);
  const owner = v.statuses.find(s => s.def.id === SCALE_ID)?.sourceId ?? k.id;
  const now = setStackedStatus(v, scaleDef(), before + 1, KUSURIURI.scaleCap, owner, []);
  if (now !== before) battle.trace.push({ t: "STACKS", id: v.id, status: SCALE_ID, name: SCALE, stacks: now, before, src: k.id, skill });
  convert(battle, k, v);
}

function onEnemyTurnEnd(battle: any, k: Entity, v: Entity | undefined): void {
  if (!v?.alive || v.teamId === k.teamId || untargetableInBetting(v) || !isActiveCopy(battle, k)) return;
  if (!foeUnits(battle, k).includes(v)) return;
  battle.rng.expect("305_scale:" + v.id);
  if (battle.rng.testHit(KUSURIURI.markChance)) addScale(battle, k, v, PASSIVE);
}

/** +33% per Scale on the damage of his own skills (not on soul damage). */
function onOwnHit(battle: any, k: Entity, ctx: any): void {
  const { source, target: v, type } = ctx?.input ?? {};
  if (source?.id !== k.id || !v || v.teamId === k.teamId || type !== DamageType.NORMAL || ctx.cancelled) return;
  const n = scalesOn(v);
  if (!(n > 0) || !isActiveCopy(battle, k) || !currentSkillOf(battle, k)) return;
  const mul = 1 + KUSURIURI.perScale * n;
  ctx.result.final *= mul;
  battle.trace.push({ t: "DAMAGE_BOOST", src: k.id, dst: v.id, by: PASSIVE, mul, reason: SCALE + "×" + n });
}

// ───────────────────────── 退魔 ─────────────────────────

/** Insight hits being resolved: they cannot be shared. */
const insightHits = new WeakSet<object>();

/** The next normal damage written to `v` skips its shields. Returns the undo for a damage that never landed. */
function pierceShields(v: Entity): () => void {
  const host = v as any;
  const undo = () => { delete host.mutateHp; };
  host.mutateHp = (kind: any, amount: number, src: string) => {
    if (src !== `dmg:${DamageType.NORMAL}`) return Object.getPrototypeOf(v).mutateHp.call(v, kind, amount, src);
    undo();
    const hidden = (v.shields as any[]).filter(s => !s.broken);
    for (const s of hidden) s.broken = true;
    try { return v.mutateHp(kind, amount, src); } finally { for (const s of hidden) s.broken = false; }
  };
  return undo;
}

/** Runs `fn` with the souls and passives of `v` alone suppressed. */
async function withUnitSuppressed(battle: any, v: Entity, fn: () => Promise<unknown>): Promise<void> {
  const bus = battle.bus, prev = bus.suppressProvider;
  bus.suppressProvider = (id: number) => (id === v.id ? { passive: true, soul: true } : prev?.(id) ?? { passive: false, soul: false });
  try { await fn(); } finally { bus.suppressProvider = prev; }
}

async function insightHit(battle: any, k: Entity, v: Entity): Promise<void> {
  const base = Math.min(v.hp * KUSURIURI.hpRatio, k.prop("atk") * KUSURIURI.capAtk);
  const input: DamageInput = { source: k, target: v, base, rate: 1, type: DamageType.NORMAL };
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "退魔", target: v.id, effect: "看破：当前生命300%伤害（不超过攻击600%）" });
  insightHits.add(input);
  const undo = pierceShields(v);
  try { await withUnitSuppressed(battle, v, () => dealDamage(battle, input)); } finally { undo(); }
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== ULT_ID) return null;
  return {
    kind: "KUSURIURI305_EXORCISM",
    run: async (battle, k, hurt, primary) => {
      const v = primary?.alive && isVictim(k, primary) ? primary : targetableFoes(battle, k)[0];
      if (!v || !k.alive) return;
      if (!hurt.includes(v)) hurt.push(v);
      const exorcise = hasInsight(v);
      const ratio = Number(x.damage?.[0]?.ratioMax ?? KUSURIURI.ratio) / 100;
      await battle.withinResolution({ id: "HIT:" + (x.name ?? x.id) + "#1", type: "HIT" }, () => (exorcise
        ? insightHit(battle, k, v)
        : battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL, 1, x.lifesteal ?? null)));
      if (!exorcise) addScale(battle, k, v, x.name);
    },
  };
}

// ───────────────────────── AI ─────────────────────────

function target(k: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || (x?.id !== BASIC_ID && x?.id !== ULT_ID) || !isKusuriuri305(k)) return null;
  const marked = x.id === BASIC_ID ? (v: Entity) => scalesOn(v) > 0 : hasInsight;
  const score = (v: Entity): number => hpRatio(v) - (marked(v) ? KUSURIURI.aiBias : 0);
  const pool = cands.filter(c => c.alive && c.teamId !== k.teamId && !untargetableInBetting(c));
  if (!pool.length) return null;
  const best = pool.reduce((a, b) => (score(b) < score(a) ? b : a));
  return { target: best, rule: "卖药郎: 生命比例最低，带有" + (x.id === BASIC_ID ? SCALE : INSIGHT) + "的目标按血量-20%计算 (KB AI)" };
}

// ───────────────────────── installation ─────────────────────────

function registerGlobals(battle: any): void {
  const reg = (id: string, code: string, fn: (ctx: any) => void) => {
    if (battle.bus.hasHandler(id)) return;
    battle.bus.register({ id, ownerId: 0, code, range: "ALL", priority: FIRST, passive: false, fn: async (ctx: any) => { fn(ctx); } });
  };
  reg("betting:305:turn-owner", EV.TURN_START, ctx => { if (ctx?.actor) turnOwner.set(battle, ctx.actor.id); });
  reg("betting:305:unshared", EV.BEFORE_DAMAGE, ctx => { if (insightHits.has(ctx?.input)) ctx.result.canBeShared = false; });
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  return entities.filter(isKusuriuri305).map(k => {
    registerGlobals(battle);
    const own = (id: string, code: string, fn: (ctx: any) => void) =>
      registerOwnerHandler(battle, "betting:305:" + id + ":" + k.id, k.id, code, fn, "ALL");
    const onHpLost = (v: Entity | undefined) => { if (v && v.teamId !== k.teamId) convert(battle, k, v); };
    own("turn-end", EV.TURN_END, ctx => onEnemyTurnEnd(battle, k, ctx?.actor));
    own("boost", EV.BEFORE_DAMAGE, ctx => onOwnHit(battle, k, ctx));
    own("hurt", EV.AFTER_DAMAGE, ctx => onHpLost(ctx?.input?.target));
    own("loss", EV.HP_LOSS, ctx => onHpLost(ctx?.target));
    return { entityId: k.id, mechanic: "enemy turn end: 50% Scale (max 3), +33% damage per Scale · 1/2/3 Scales below 30/40/60% HP => Insight 2 turns · 退魔 328.75% + 1 Scale, on Insight 300% current HP (max 600% ATK) ignoring shields, souls, passives, sharing" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "305_02": { note: "道物之真理: Scales, damage bonus and Insight run in betting-kusuriuri305.ts (compiled: nothing useful)", patch: { statusRefConditionOnly: [0] } },
    "305_03": { note: "退魔: Insight is the condition of the second branch, not an effect (compiled: Insight on the caster)", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook, target, install,
};
