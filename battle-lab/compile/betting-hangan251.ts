// compile/betting-hangan251.ts — 判官 (SR 251, Global "Hangan") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 251_01..251_03 (+ upgrade lines), buff 2514_1 (死亡裁决), tips 5 (indirect damage),
// KB AI row 251, vdlonmyoji hero/251.json (same text; the awakened passive equals the KB text).
// Before this module the passive did nothing, 死亡裁决 was an inert status (no damage, no heal absorption) and both KB
// AI conditions were unresolved, so he never cast 死亡宣告.
//   251_01 basic (0 onibi) · 125% ATK (L5). KB target rule (below 40% HP first), compiled, kept.
//   251_02 passive (sealed by passive suppression) · his damage: +1% crit per 1% HP the target has lost; crit above
//        100% becomes crit damage 1:1 (L5); +40% damage (L4) to units that were revived in this battle.
//   251_03 (3 onibi) · 125% ATK (L5) on every enemy, then 死亡裁决 on each for 1 bearer turn: absorbs healing equal to
//        the damage that hit dealt and is removed once full; still there before the bearer's turn => 125% ATK (L5)
//        indirect damage.
//   AI · KB: no enemy has 死亡裁决 => 死亡宣告; any enemy has it => 墨笔夺魂.
// Readings (unverified):
//   · "Damage dealt" that sizes the absorption = the full hit, the part taken by shields included.
//   · The absorption takes the final heal (after crit and heal-down). Recovery (恢复, tips 20) is not absorbed.
//   · 死亡裁决 has no written chance: contested by effect RES like every enemy debuff (betting resist policy); it can be
//     dispelled. A hit negated by immunity leaves a mark that absorbs nothing. A new mark replaces the old amount.
//   · The passive covers his two skills and the 死亡裁决 damage (not soul damage), in whole percents. The mark still
//     triggers when Hangan is dead, without the passive.
//   · The +40% adds to his other damage bonuses. Only a real revive counts, not a prevented death or a form change.
import type { Entity } from "../kernel/entity.ts";
import type { DamageResult } from "../kernel/damage.ts";
import { DamageType, EV, HpMutation, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import { GameMath } from "../kernel/gamemath.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, ensureGlobalHandler, applyContested, entityById, targetableFoes,
  foeUnits, passiveSuppressed, noteValue, setNote, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const HANGAN = Object.freeze({ basicRatio: 1.25, declareRatio: 1.25, tickRatio: 1.25, revivedDamage: 0.4, markTurns: 1 });
export const VERDICT_ID = "bet:2514_1";
const PASSIVE_TAG = "bet:251:passive:";
const REVIVED_NOTE = "bet:251:revived=";
const POOL_NOTE = "bet:251:pool:";
/** Absorbs float error when percents are floored. */
const EPS = 1e-6;

const verdictDef = () => markDef({ id: VERDICT_ID, name: "死亡裁决", category: StatusCategory.DEBUFF_MARK, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "吸收与『死亡宣告』伤害等量的治疗，吸满后移除；回合开始前受到攻击125%间接伤害。" }, StatusBook);

export const isHangan = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "251_02") && !!skillById(e, "251_03");
export const verdictsOn = (v: Entity) => v.statuses.filter(s => s.def.id === VERDICT_ID);

// ───────────────────────── 无情 (passive) ─────────────────────────

/** Crit and crit damage (fractions) the passive adds against a target at `hpRatio`. */
export function ruthlessBonus(crit: number, hpRatio: number): { cri: number; crid: number } {
  const lost = Math.floor((1 - Math.min(1, Math.max(0, hpRatio))) * 100 + EPS) / 100;
  const over = Math.floor(Math.max(0, crit + lost - 1) * 100 + EPS) / 100;
  return { cri: lost, crid: over };
}

/** One damage of his with the passive's bonuses against that target. */
async function withPassive<T>(h: Entity, v: Entity, deal: () => Promise<T>): Promise<T> {
  if (!h.alive || passiveSuppressed(h)) return deal();
  const source = PASSIVE_TAG + h.id;
  const bonus = ruthlessBonus(h.prop("cri"), v.hp / v.maxHp);
  const add = (prop: string, value: number) => { if (value > 0) h.addModifier({ prop, value, mode: "FIXED", source }); };
  add("cri", bonus.cri);
  add("crid", bonus.crid);
  if (noteValue(v, REVIVED_NOTE) !== null) add("dmgDealtB", HANGAN.revivedDamage);
  try { return await deal(); } finally { h.removeModifiersBySource(source); }
}

// ───────────────────────── 死亡裁决 (mark) ─────────────────────────

const poolKey = (srcId: number): string => POOL_NOTE + srcId + "=";
/** Healing the mark of `srcId` on `v` can still absorb. */
export const absorptionLeft = (v: Entity, srcId: number): number => Number(noteValue(v, poolKey(srcId)) ?? 0);

async function sentence(battle: any, h: Entity, v: Entity, dealt: number, skill: string): Promise<void> {
  const turns = HANGAN.markTurns + (inOwnTurn(battle, v) ? 1 : 0);
  if (await applyContested(battle, h, v, verdictDef(), null, turns, [], { skill, ref: "buff_2514_1" })) setNote(v, poolKey(h.id), dealt);
}

/** Takes the healing the marks on `v` absorb; returns what is left of it. */
function absorbHeal(battle: any, v: Entity, amount: number): number {
  let left = amount;
  for (const st of verdictsOn(v)) {
    const pool = absorptionLeft(v, st.sourceId);
    const take = Math.min(pool, left);
    if (!(take > 0)) continue;
    left -= take;
    setNote(v, poolKey(st.sourceId), pool - take);
    battle.trace.push({ t: "HEAL_ABSORBED", id: v.id, status: VERDICT_ID, name: st.def.name, amount: GameMath.display(take), left: GameMath.display(pool - take) });
    if (pool - take > EPS || !v.expireStatus(st)) continue;
    setNote(v, poolKey(st.sourceId), null);
    const info = { status: VERDICT_ID, name: st.def.name, by: "ABSORB_FULL", src: st.sourceId };
    battle.trace.push({ t: "STATUS_REMOVE", id: v.id, ...info });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: v, ...info }, v.id, v.teamId);
  }
  return left;
}

/**
 * healTarget has no absorption step, but it calls battle.healAmplifiers (never for recovery) just before the one
 * mutateHp(HEAL) of the same synchronous call: that write is intercepted once, then the unit is as before.
 */
function interceptNextHeal(battle: any, v: Entity): void {
  const host = v as any;
  const own: unknown = Object.prototype.hasOwnProperty.call(host, "mutateHp") ? host.mutateHp : null;
  const restore = () => { if (own) host.mutateHp = own; else delete host.mutateHp; };
  host.mutateHp = (kind: HpMutation, amount: number, src: string) => {
    restore();
    return v.mutateHp(kind, kind === HpMutation.HEAL ? absorbHeal(battle, v, amount) : amount, src);
  };
}

/** Before the bearer's turn (the mark outlives Hangan). */
async function tickVerdict(battle: any, v: Entity | undefined): Promise<void> {
  if (!v?.alive) return;
  for (const st of verdictsOn(v)) {
    const h = entityById(battle, st.sourceId);
    if (!h || !v.alive) continue;
    await withPassive(h, v, () => dealDamage(battle, {
      source: h, target: v, base: h.prop("atk") * HANGAN.tickRatio, rate: 1, type: DamageType.INDIRECT, skillTag: STATUS_TICK_TAG + "251",
    }));
  }
}

// ───────────────────────── casts ─────────────────────────

const strike = (battle: any, h: Entity, v: Entity, ratio: number): Promise<DamageResult> =>
  withPassive(h, v, () => battle.damage(h, v, h.prop("atk") * ratio, DamageType.NORMAL));

async function declare(battle: any, h: Entity, skill: string): Promise<void> {
  const hits: Array<{ v: Entity; dealt: number }> = [];
  for (const v of targetableFoes(battle, h)) {
    if (v.alive) hits.push({ v, dealt: (await strike(battle, h, v, HANGAN.declareRatio)).final });
  }
  for (const { v, dealt } of hits) await sentence(battle, h, v, dealt, skill);
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || (x?.id !== "251_01" && x?.id !== "251_03")) return null;
  return {
    kind: "HANGAN251",
    run: (battle, h, _hurt, primary) => battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, async () => {
      if (x.id === "251_03") await declare(battle, h, x.name);
      else if (primary?.alive) await strike(battle, h, primary, HANGAN.basicRatio);
    }),
  };
}

// ───────────────────────── AI (KB rows) ─────────────────────────

function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isHangan(self)) return null;
  const basic = skillById(self, "251_01"), ult = skillById(self, "251_03");
  const marked = foeUnits(battle, self).some(v => verdictsOn(v).length > 0);
  if (!marked && battle.teams[self.teamId].orbs.canPay(costOf(ult))) {
    return { skill: ult, rule: "判官: 敌方单位均无死亡裁决 → 死亡宣告 (KB AI)" };
  }
  if (!basic) return null;
  return { skill: basic, rule: marked ? "判官: 敌方单位带有死亡裁决 → 墨笔夺魂 (KB AI)" : "判官: 鬼火不足 → 墨笔夺魂 (KB AI)" };
}

// ───────────────────────── install ─────────────────────────

const installed = new WeakSet<object>();

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isHangan);
  if (!units.length) return [];
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:251:revived", EV.REVIVE, (ctx: any) => { if (ctx?.target) setNote(ctx.target, REVIVED_NOTE, 1); });
  ensureGlobalHandler(battle, "betting:251:verdict", EV.TURN_START, (ctx: any) => tickVerdict(battle, ctx?.actor));
  if (!installed.has(battle)) {
    installed.add(battle);
    (battle.healAmplifiers ??= []).push((_src: Entity, dst: Entity, base: number) => {
      if (verdictsOn(dst).length) interceptNextHeal(battle, dst);
      return base;
    });
  }
  return units.map(h => ({ entityId: h.id, mechanic: "无情: +1% crit per 1% HP the target lost, crit above 100% => crit damage, +40% vs revived units · 死亡宣告 125% all + 死亡裁决 (absorbs healing equal to the hit, 125% indirect before the bearer's turn) · KB AI" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "251_03": { note: "死亡宣告: damage, 死亡裁决, its healing absorption and its indirect damage run in betting-hangan251.ts (inert compiled 2514_1 slot removed)", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  ruleSkill,
  install,
};
