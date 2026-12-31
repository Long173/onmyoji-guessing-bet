// compile/betting-warrior-soul222.ts — 武士之灵 (R 222, Global "Warrior Soul") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 222_01..222_03 (+ upgrade lines), buff 2226_1 亡魂附身, tips_2 基础概率, tips_5 间接伤害, KB AI row 222;
// vdlonmyoji hero/222 (user-trusted; its awakened 灭魂 is the KB text word for word). No page on onmyojicltl.wordpress.com.
// Before this module: 不甘之怒 left a 亡魂附身 without any effect (no blast, no healing reduction) and 灭魂 did nothing.
//   武士之心 (222_01) · 125% ATK (L5), compiled hit kept.
//   灭魂 (222_02, passive, sealed by passive suppression) · bearers of 亡魂附身 have -40% effect HIT (L4). When it is dispelled,
//        the bearer's team loses 1 onibi (L5).
//   不甘之怒 (222_03, 3 onibi) · 130% ATK (L5) on all enemies, each with a 100% base chance (contested by effect RES) of
//        亡魂附身 for 3 turns.
//   亡魂附身 · when the bearer casts a skill that costs onibi: removed, then 65% ATK (L5) x turns left as one indirect hit, and
//        healing received -40% for 2 turns.
//   AI · compiled KB rows kept: 不甘之怒 whenever affordable, else the basic (below 20% HP first).
// Readings (unverified — listed in the coverage note):
//   · The blast needs onibi really paid (a free cast gives none) and comes after that skill. The bearer's running turn counts as
//     left: 195% on its first turn, 130% on the second, 65% on the third.
//   · The healing reduction is a debuff of its own, contested by effect RES like other debuffs without a written chance.
//   · 亡魂附身 is a dispellable debuff; a new one refreshes the 3 turns. It keeps working after Warrior Soul is defeated, but the
//     onibi loss is the passive of a living, unsealed Warrior Soul. Only a dispel costs onibi, not expiry or the blast.
//   · -40% effect HIT is taken from the total; the engine never lets effect HIT fall below 0.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook, type ActiveStatus, type StatusDef } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  applyContested, bettingActive, drainOrbs, ensureGlobalHandler, entityById, isSummonUnit, markDef, passiveSuppressed,
  setStackedStatus, skillById, targetableFoes,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const WARRIOR = Object.freeze({
  wrathRatio: 130, possessP: 1, possessTurns: 3, effectHitCut: 0.4,
  blastPerTurn: 65, healDown: 0.4, healDownTurns: 2, dispelOnibi: 1,
});
export const POSSESSION_ID = "bet:2226_1", HEAL_DOWN_ID = "bet:222_heal_down";
const BASIC_ID = "222_01", PASSIVE_ID = "222_02", WRATH_ID = "222_03", POSSESSION = "亡魂附身", PASSIVE = "灭魂";

const possessionDef = (): StatusDef => markDef({ id: POSSESSION_ID, name: POSSESSION, category: StatusCategory.DEBUFF_STATE,
  dispellable: true, removable: true, durationPolicy: "TARGET_TURN",
  desc: "【减益、状态】若施放消耗鬼火的技能，移除此状态，然后造成间接伤害（攻击65%*剩余回合数）并附加减疗40%，持续2回合。" }, StatusBook);
const healDownDef = (): StatusDef => markDef({ id: HEAL_DOWN_ID, name: "减疗", category: StatusCategory.DEBUFF_STATE,
  dispellable: true, removable: true, durationPolicy: "TARGET_TURN", desc: "【减益、状态】减疗40%" }, StatusBook);

export const isWarriorSoul = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, BASIC_ID) && !!skillById(e, PASSIVE_ID);
/** Turns counted down at the end of the bearer's running turn included. */
const turnsFor = (battle: any, v: Entity, turns: number): number => turns + (inOwnTurn(battle, v) ? 1 : 0);

interface Modifier { readonly prop: string; readonly value: number }

/** One contested debuff whose numbers never add up when it is applied again. */
async function applyDebuff(battle: any, w: Entity, v: Entity, def: StatusDef, p: number | null, turns: number, mod: Modifier | null, skill: string): Promise<void> {
  const duration = turnsFor(battle, v, turns);
  if (!await applyContested(battle, w, v, def, p, duration, [], { skill, ref: "buff_2226_1" })) return;
  setStackedStatus(v, def, 1, 1, w.id, mod ? [{ ...mod, mode: "FIXED" }] : [], duration);
}

// ───────────────────────── 不甘之怒 ─────────────────────────

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== WRATH_ID) return null;
  return {
    kind: "WARRIOR222_WRATH",
    run: async (battle, w, hurt) => {
      const foes = targetableFoes(battle, w);
      hurt.push(...foes);
      const ratio = Number(x.damage?.[0]?.ratioMax ?? WARRIOR.wrathRatio);
      await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, async () => {
        for (const v of foes) if (w.alive && v.alive) await battle.damage(w, v, w.prop("atk") * ratio / 100, DamageType.NORMAL, 1, x.lifesteal ?? null);
      });
      if (!isWarriorSoul(w)) return;
      const hitCut = passiveSuppressed(w) ? null : { prop: "efh", value: -WARRIOR.effectHitCut };
      for (const v of foes) if (w.alive && v.alive) await applyDebuff(battle, w, v, possessionDef(), WARRIOR.possessP, WARRIOR.possessTurns, hitCut, x.name);
    },
  };
}

// ───────────────────────── 亡魂附身 ─────────────────────────

async function blast(battle: any, v: Entity, st: ActiveStatus): Promise<void> {
  const w = entityById(battle, st.sourceId), turns = st.remaining;
  if (!w || !v.expireStatus(st)) return;
  battle.trace.push({ t: "STATUS_REMOVE", id: v.id, status: st.def.id, name: st.def.name, by: "CONSUMED", src: w.id, skill: POSSESSION, reason: "施放消耗鬼火的技能", turns });
  await battle.withinResolution({ id: "HIT:" + POSSESSION, type: "HIT" }, () =>
    battle.damage(w, v, w.prop("atk") * WARRIOR.blastPerTurn * turns / 100, DamageType.INDIRECT, 1, null));
  if (v.alive) await applyDebuff(battle, w, v, healDownDef(), null, WARRIOR.healDownTurns, { prop: "healDown", value: WARRIOR.healDown }, POSSESSION);
}

/** A unit paid onibi for one of its skills (the event arrives after the skill). */
async function onOnibiPaid(battle: any, ctx: any): Promise<void> {
  const v = entityById(battle, Number(ctx?.actor));
  if (!bettingActive() || !v?.alive || !(Number(ctx.amount) > 0) || !v.skills.some((s: any) => s.name === ctx.skill)) return;
  for (const st of v.statuses.filter(s => s.def.id === POSSESSION_ID)) if (v.alive) await blast(battle, v, st);
}

/** 灭魂 L5: 亡魂附身 dispelled costs the bearer's team 1 onibi while an enemy Warrior Soul has a working passive. */
function onDispelled(battle: any, ctx: any): void {
  const v: Entity | undefined = ctx?.entity;
  if (!bettingActive() || !v || ctx.status !== POSSESSION_ID || ctx.by !== "DISPEL") return;
  const w = (battle.teams[1 - v.teamId].members as Entity[]).find(m => m.alive && isWarriorSoul(m) && !passiveSuppressed(m));
  if (w) drainOrbs(battle, w, v.teamId, WARRIOR.dispelOnibi, PASSIVE);
}

function install(battle: any, entities: Entity[]): Installed {
  const units = bettingActive() ? entities.filter(isWarriorSoul) : [];
  if (!units.length) return [];
  possessionDef(); healDownDef();
  installTurnTracker(battle);
  // Global: the status works on after Warrior Soul is defeated or sealed.
  ensureGlobalHandler(battle, "betting:222:paid", EV.ORB_COST, (ctx: any) => onOnibiPaid(battle, ctx));
  ensureGlobalHandler(battle, "betting:222:dispelled", EV.STATUS_REMOVE, (ctx: any) => onDispelled(battle, ctx));
  return units.map(w => ({
    entityId: w.id,
    mechanic: "不甘之怒 130% on all, 100% base chance of 亡魂附身 for 3 turns (effect HIT -40%); the bearer pays onibi for a skill ⇒ removed, 65% x turns left indirect, healing -40% for 2 turns; dispelled ⇒ its team loses 1 onibi",
  }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "222_02": { note: "灭魂: the effect HIT cut and the onibi loss run in betting-warrior-soul222.ts", patch: { statusRefConditionOnly: [0] } },
    "222_03": { note: "不甘之怒: 130% and 亡魂附身 are dealt and applied by betting-warrior-soul222.ts (compiled: a status without effect)", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  install,
};
