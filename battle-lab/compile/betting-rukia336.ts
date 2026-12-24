// compile/betting-rukia336.ts — 朽木露琪亚 (collab SR 336, Global "Rukia Kuchiki") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 336_01..336_03 (+ upgrade lines), buffs 3362_1 (white blade) / 3365_1 (frostbite),
// tips 1 / 2 / 3 / 5 / 101, KB AI row 336 (skill 3, unconditional), vdlonmyoji hero/336.json (same text).
// The KB never defines 冰震: its −30 SPD, and the fact that frostbite stacks, come from kamigame.jp
// 陰陽師/式神/朽木ルキア (JP server, page no longer updated, read 2026-12-24).
// Before this module the compiled IR rolled the freeze at the level-1 20% (upgrades skipped) and gave the white blade
// as an inert status: no threshold, control removal, speed, ignored RES, frostbite or slow.
//   336_01 basic (0 onibi) · 120% ATK (L5, compiled, kept).
//   336_02 passive (sealed by passive suppression) · at the end of every action of any unit, while she is below 60% HP
//        (L5): all her removable controls go and she gains the white blade until the battle ends: +30 SPD (L3). With it
//        her attacks ignore 20% (L4) of the enemies' total effect RES, add 1 Frostbite to every enemy attacked, then,
//        if that enemy is not Frozen, 冰震 (100% base chance, −30 SPD). Both last 1 bearer turn.
//        Frostbite: before the bearer's turn, each stack deals indirect damage of 14% (L2) of its max HP, at most 240%
//        of Rukia's ATK.
//   336_03 (3 onibi) · 134% ATK (L4, compiled, kept) on every enemy, 30% (L5) base chance to Freeze for 1 bearer turn.
//   AI · KB row (skill 3 whenever affordable), compiled, kept.
// Readings (unverified):
//   · "Ignores 20% of total RES" = RES × 0.8 (not −20 points), for every contest during her attack, souls included.
//   · Control removal repeats at every action end while she is below 60%, not only the first time. 霜冻 stays (tips_3).
//   · The white blade is an undispellable mark: once gained, passive suppression does not stop its attack effects.
//   · Frostbite has no written chance: contested by effect RES like every enemy debuff (betting resist policy). Each
//     stack is its own damage instance with its own cap; no stack limit is written.
//   · Freeze is rolled before the "not Frozen" check of the same attack. 冰震 does not stack (−30 once per Rukia).
//   · Counters are attacks: they apply the white blade effects too.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, applyContested,
  setStackedStatus, controlsOn, entityById, targetableFoes, foeUnits, PERSIST, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";

export const RUKIA = Object.freeze({
  threshold: 0.6, bladeSpd: 30, resIgnored: 0.2,
  frostRatio: 0.14, frostCapAtk: 2.4, tremorP: 1, tremorSpd: -30, freezeP: 0.3, turns: 1,
});
export const BLADE_ID = "bet:3362_1", FROSTBITE_ID = "bet:3365_1", TREMOR_ID = "bet:336_tremor";
const RES_TAG = "bet:336:res:";
/** 霜冻: the one control tips_3 says cannot be removed (解除). */
const UNREMOVABLE_CONTROL = "霜冻";

const bladeDef = () => markDef({ id: BLADE_ID, name: "三舞·白刀", category: StatusCategory.COMMON_MARK,
  desc: "速度+30；攻击时无视20%总效果抵抗，附加冻伤与冰震（betting-rukia336.ts）。" }, StatusBook);
const frostbiteDef = () => markDef({ id: FROSTBITE_ID, name: "冻伤", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "回合前每层受到生命上限14%的间接伤害（每层不超过露琪亚攻击240%）。" }, StatusBook);
const tremorDef = () => markDef({ id: TREMOR_ID, name: "冰震", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "速度降低30点。" }, StatusBook);

export const isRukia = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "336_02") && !!skillById(e, "336_03");
export const hasBlade = (e: Entity): boolean => e.statuses.some(s => s.def.id === BLADE_ID);
const turnsFor = (battle: any, v: Entity): number => RUKIA.turns + (inOwnTurn(battle, v) ? 1 : 0);

// ───────────────────────── white blade (passive) ─────────────────────────

function removeControls(battle: any, k: Entity, skill: string): void {
  for (const st of controlsOn(k)) {
    if (st.def.name === UNREMOVABLE_CONTROL || !k.expireStatus(st)) continue;
    const info = { status: st.def.id, name: st.def.name, by: "REMOVE", side: "ALLY", what: "CONTROL", src: k.id, skill };
    battle.trace.push({ t: "STATUS_REMOVE", id: k.id, ...info });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: k, ...info }, k.id, k.teamId);
  }
}

function onActionEnd(battle: any, k: Entity): void {
  if (!k.alive || k.hp / k.maxHp >= RUKIA.threshold) return;
  const skill = skillById(k, "336_02")?.name ?? "三舞·白刀";
  removeControls(battle, k, skill);
  if (hasBlade(k)) return;
  setStackedStatus(k, bladeDef(), 1, 1, k.id, [{ prop: "spd", value: RUKIA.bladeSpd, mode: "FIXED" }], PERSIST);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: k.id, status: BLADE_ID, name: "三舞·白刀", category: StatusCategory.COMMON_MARK, duration: PERSIST, ref: "buff_3362_1", known: true, skill });
}

// ───────────────────────── ignored effect RES (only while her attack runs) ─────────────────────────

function restoreRes(battle: any, k: Entity): void {
  for (const v of battle.allEntities() as Entity[]) v.effects = v.effects.filter(x => x.source !== RES_TAG + k.id);
}

function lowerRes(battle: any, k: Entity): void {
  restoreRes(battle, k);
  if (!hasBlade(k)) return;
  for (const v of foeUnits(battle, k)) {
    const efr = v.prop("efr");
    if (efr > 0) v.effects = [...v.effects, { prop: "efr", value: -efr * RUKIA.resIgnored, mode: "FIXED" as const, source: RES_TAG + k.id }];
  }
}

// ───────────────────────── attacks ─────────────────────────

export const frostbiteDamage = (k: Entity, v: Entity): number => Math.min(v.maxHp * RUKIA.frostRatio, k.prop("atk") * RUKIA.frostCapAtk);

async function bladeEffects(battle: any, k: Entity, v: Entity, skill: string): Promise<void> {
  const turns = turnsFor(battle, v);
  await applyContested(battle, k, v, frostbiteDef(), null, turns, [], { skill, ref: "buff_3365_1", stacks: 1, cap: PERSIST });
  if (v.hasStatus("freeze")) return;
  const slowed = v.statuses.some(s => s.def.id === TREMOR_ID && s.sourceId === k.id);
  await applyContested(battle, k, v, tremorDef(), RUKIA.tremorP, turns,
    slowed ? [] : [{ prop: "spd", value: RUKIA.tremorSpd, mode: "FIXED" }], { skill });
}

async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || (x?.id !== "336_01" && x?.id !== "336_03") || !isRukia(self)) return false;
  const isAll = x.id === "336_03";
  const hit = isAll ? targetableFoes(battle, self) : target && target.teamId !== self.teamId ? [target] : [];
  for (const v of hit) {
    if (!v.alive) continue;
    if (isAll) await applyContested(battle, self, v, bearerTurnControl("freeze"), RUKIA.freezeP, turnsFor(battle, v), [], { skill: x.name, ref: "CONTROL:freeze" });
    if (hasBlade(self)) await bladeEffects(battle, self, v, x.name);
  }
  return true;
}

// ───────────────────────── install ─────────────────────────

/** Before the bearer's turn: one indirect damage per Frostbite stack (it outlives Rukia). */
async function tickFrostbite(battle: any, v: Entity | undefined): Promise<void> {
  if (!v?.alive) return;
  for (const st of v.statuses.filter(s => s.def.id === FROSTBITE_ID)) {
    const k = entityById(battle, st.sourceId);
    if (!k) continue;
    for (let i = 0; i < st.stacks && v.alive; i++) {
      await dealDamage(battle, { source: k, target: v, base: frostbiteDamage(k, v), rate: 1, type: DamageType.INDIRECT, skillTag: STATUS_TICK_TAG + "336" } as any);
    }
  }
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isRukia);
  if (!units.length) return [];
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:336:frostbite", EV.TURN_START, (ctx: any) => tickFrostbite(battle, ctx?.actor));
  for (const k of units) {
    registerOwnerHandler(battle, "betting:336:blade:" + k.id, k.id, EV.ACTION_END, () => onActionEnd(battle, k), "ALL");
    registerOwnerHandler(battle, "betting:336:res-on:" + k.id, k.id, EV.SKILL_START, (ctx: any) => { if (ctx?.actor?.id === k.id) lowerRes(battle, k); }, "ALL", { passive: false });
    // Global: her own handlers stop if she dies during the attack, the RES must come back anyway.
    for (const code of [EV.SKILL_END, EV.ACTION_END]) {
      ensureGlobalHandler(battle, "betting:336:res-off:" + code + ":" + k.id, code, (ctx: any) => { if (ctx?.actor?.id === k.id) restoreRes(battle, k); });
    }
  }
  return units.map(k => ({ entityId: k.id, mechanic: "三舞·白刀: below 60% HP at any action end => controls removed, +30 SPD for the battle, attacks ignore 20% RES, Frostbite (14% max HP per stack, cap 240% ATK) and −30 SPD · 初舞·月白 134% all, 30% Freeze · KB AI (compiled)" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "336_02": { note: "三舞·白刀: threshold, control removal and the white blade run in betting-rukia336.ts (inert compiled 3362_1 slot removed)", patch: { statusRefConditionOnly: [0] } },
    "336_03": { note: "初舞·月白: the Freeze (30% at L5, bearer's turns) is rolled in betting-rukia336.ts (compiled 20% row removed)", patch: { controlRefs: [] } },
  }),
  afterCast,
  install,
};
