// compile/betting-tiaotiao225.ts — 跳跳弟弟 (R 225, Global "Kyonshi Ototo") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 225_01..225_03 (+ upgrade lines), buffs 2253_1 跳跳尸毒 (Hopping Corpse Poison) /
// 2255_1 腐蚀毒素 (Corrosive Toxin), tips_5 间接伤害; data/kb/en-text.json (Global: Straight Punch / Expel / Poison Gas
// Fountain, same meaning); data/kb/ai.json row 225; vdlonmyoji hero/225.json (awakening = the passive 驱逐, same text as
// the KB; no extra sub-skills). Before this module Expel did nothing, and Poison Gas Fountain dealt both poison ticks at
// cast time, with an inert Hopping Corpse Poison and no Corrosive Toxin.
//   直拳 Straight Punch (225_01) · 125% ATK (L5) on the target (compiled, kept).
//   驱逐 Expel (225_02, passive, sealed by passive suppression) · taking damage raises his ATK by 9% (L5) of the damage
//        taken.
//   毒气喷泉 Poison Gas Fountain (225_03, 2 onibi) · 92% ATK (L5) on every enemy and Hopping Corpse Poison for 2 bearer
//        turns: at the end of each of the bearer's turns 26% (L5) of his ATK as indirect damage. When an enemy's Hopping
//        Corpse Poison is dispelled, it gets Corrosive Toxin: −40% DEF for 2 bearer turns.
//   AI (KB) · 2 or more enemies left, or more than 5 onibi → Poison Gas Fountain; else Straight Punch, below 20% HP first
//        (compiled, kept).
// Readings (unverified — listed in the coverage note):
//   · Expel accumulates on every damage instance, indirect included, with no cap and until the end of the battle (the text
//     gives neither). Damage taken = HP lost + absorbed by shields (betting-hitotsume.ts), overkill excluded.
//   · Hopping Corpse Poison and Corrosive Toxin have no written chance: contested by effect RES like every enemy debuff
//     (betting resist policy). A recast refreshes the poison, it does not stack.
//   · The poison always ticks twice, on the bearer's own turns only, from his current ATK, also after his death.
//   · Corrosive Toxin is a mark (印记): not dispellable. Expiry or 解除 of the poison is not a dispel.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, applyContested,
  entityById, untargetableInBetting, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const OTOTO = Object.freeze({ expelRate: 0.09, gasRatio: 92, poisonRatio: 26, poisonTurns: 2, toxinDef: -0.4, toxinTurns: 2 });
export const POISON_ID = "bet:2253_1", TOXIN_ID = "bet:2255_1", EXPEL_SOURCE = "betting:225:expel";

const poisonDef = () => markDef({ id: POISON_ID, name: "跳跳尸毒", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】回合后造成跳跳弟弟攻击26%的间接伤害；被驱散时附加腐蚀毒素。" }, StatusBook);
const toxinDef = () => markDef({ id: TOXIN_ID, name: "腐蚀毒素", category: StatusCategory.DEBUFF_MARK, durationPolicy: "TARGET_TURN",
  desc: "【减益、印记】降低40%防御。" }, StatusBook);

export const isOtoto = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "225_02") && !!skillById(e, "225_03");
/** ATK gained from Expel so far. */
export const expelAtkOf = (e: Entity): number => e.effects.filter(x => x.source === EXPEL_SOURCE).reduce((n, x) => n + x.value, 0);

// ───────────────────────── Poison Gas Fountain ─────────────────────────

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "225_03") return null;
  const name = x.name ?? "毒气喷泉";
  return {
    kind: "OTOTO225_GAS",
    run: async (battle, k, hurt) => {
      const ratio = Number(x.damage?.[0]?.ratioMax ?? x.damage?.[0]?.ratio ?? OTOTO.gasRatio) / 100;
      const foes = (battle.enemiesOf(k.teamId) as Entity[]).filter(v => v.alive && !untargetableInBetting(v));
      for (const v of foes) {
        if (!k.alive) return;
        if (!v.alive) continue;
        if (!hurt.includes(v)) hurt.push(v);
        await battle.withinResolution({ id: "HIT:" + name + "#1", type: "HIT" },
          () => battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL, 1, null));
        if (isOtoto(k) && k.alive && v.alive) await applyContested(battle, k, v, poisonDef(), null, OTOTO.poisonTurns, [], { skill: name, ref: "buff_2253_1" });
      }
    },
  };
}

/** End of the bearer's own turn: the poison's indirect damage. */
async function poisonTick(battle: any, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.actor;
  if (!v?.alive || !(ctx.type === "NORMAL" || ctx.type === "NEW_TURN")) return;
  for (const st of v.statuses.filter(s => s.def.id === POISON_ID)) {
    const src = entityById(battle, st.sourceId);
    if (!src || !v.alive) continue;
    await dealDamage(battle, { source: src, target: v, base: src.prop("atk") * OTOTO.poisonRatio / 100, rate: 1, type: DamageType.INDIRECT, skillTag: STATUS_TICK_TAG + "225" });
  }
}

/** The poison was dispelled: Corrosive Toxin. The event does not name the poison's source: the enemy Ototo is used. */
async function onDispelled(battle: any, units: Entity[], ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.entity;
  if (ctx?.status !== POISON_ID || ctx.by !== "DISPEL" || !v?.alive) return;
  const src = units.find(k => k.teamId !== v.teamId);
  if (!src) return;
  const had = v.statuses.some(s => s.def.id === TOXIN_ID && s.sourceId === src.id);
  await applyContested(battle, src, v, toxinDef(), null, OTOTO.toxinTurns + (inOwnTurn(battle, v) ? 1 : 0),
    had ? [] : [{ prop: "def", value: OTOTO.toxinDef, mode: "ADD_RATE" }], { skill: "毒气喷泉", ref: "buff_2255_1" });
}

// ───────────────────────── Expel ─────────────────────────

function expel(battle: any, k: Entity, ctx: any): void {
  if (ctx?.input?.target?.id !== k.id || !k.alive || k.hpZero) return;
  const taken = Number(ctx.result?.applied ?? 0) + Number(ctx.result?.absorbed ?? 0);
  if (!(taken > 0)) return;
  const total = expelAtkOf(k) + taken * OTOTO.expelRate;
  k.removeModifiersBySource(EXPEL_SOURCE);
  k.addModifier({ prop: "atk", value: total, mode: "FIXED", source: EXPEL_SOURCE });
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "驱逐", effect: "受到伤害时提升攻击，等同所受伤害的9%", target: k.id, taken, total });
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isOtoto);
  if (!units.length) return out;
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:225:poison", EV.TURN_END, ctx => poisonTick(battle, ctx));
  ensureGlobalHandler(battle, "betting:225:dispelled", EV.STATUS_REMOVE, ctx => onDispelled(battle, units, ctx));
  for (const k of units) {
    registerOwnerHandler(battle, "betting:225:expel:" + k.id, k.id, EV.AFTER_DAMAGE, ctx => expel(battle, k, ctx), "ALL");
    out.push({ entityId: k.id, mechanic: "驱逐 (+ATK equal to 9% of each damage taken, passive) · 毒气喷泉 (92% all + Hopping Corpse Poison: 26% indirect at the bearer's turn end, 2 turns; dispelled ⇒ Corrosive Toxin −40% DEF 2 turns) · KB AI (compiled)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "225_03": { note: "毒气喷泉: the poison ticks and Corrosive Toxin run in betting-tiaotiao225.ts (compiled immediate 2 x 26% indirect hits replaced by the damage hook; inert 2253_1 / 2255_1 slots removed)", patch: { statusRefConditionOnly: [0, 1, 2] } },
  }),
  damageHook,
  install,
};
