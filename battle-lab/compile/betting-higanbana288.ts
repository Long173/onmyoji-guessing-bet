// compile/betting-higanbana288.ts — 彼岸花 (SSR 288, Global "Higanbana") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 288_01..288_03 (+ upgrade lines), tips_6 护盾 / tips_7 先机 / tips_11 唯一效果,
// glossary 3446 花海 ("在花海中的敌方单位回合前受到伤害"), data/kb/en-text.json (Global: Flower of Death / Crimson Cluster
// Bloom / Blood Sea of Flowers); vdlonmyoji hero 288 (awakened Blood Sea of Flowers "若生命比例低于50%，再获得1层花海":
// already in the KB text; no sub-skill); data/kb/ai.json row 288; duel notes: no AI entry.
// Before this module: the Sea of Flowers never existed in a betting battle (kernel/layer-field.ts is installed only with
// the parsed-passive policy) and the AI never cast Blood Sea of Flowers (its KB condition did not resolve). The compiled
// Blood Sea of Flowers also gave its shield at any HP, dispellable and without a duration.
//   死亡之花 Flower of Death (288_01) · 125% ATK (L5), KB target rule (a unit below 20% HP first): compiled, kept.
//   赤团华 Crimson Cluster Bloom (288_02, passive, sealed by passive suppression, one per side) ·
//        battle start: 3 stacks of Sea of Flowers; an enemy's turn starts => 48% ATK (L5) per stack on it;
//        cap 3 / 4 / 5 / 6 stacks at 100 / 75 / 50 / 25% HP; her turn starts => -1 stack, never below 1;
//        each 25% HP line crossed downwards: +1 stack and the Blood Sea of Flowers shield.
//   血之花海 Blood Sea of Flowers (288_03, 3 onibi) · +2 stacks, +1 more below 50% HP; below 75% HP: undispellable shield
//        of 28% (L5) of her lost HP, 2 turns.
//   AI   · KB row 288: the only Higanbana of her side => Blood Sea of Flowers whenever affordable. Hand-written.
// Readings (unverified — listed in the coverage note):
//   · The field damage is one hit per enemy turn (stacks x 48%), normal damage: DEF and crit apply and it triggers souls
//     (the text writes no 间接伤害). It is not an attack: attack reactions (counters …) ignore it.
//   · "回合开始时自动减少1层" = at the start of HER turns. Extra turns count as turns on both sides.
//   · A 25% line crossed again after a heal gives a stack and a shield again; a heal lowers the cap and trims the stacks.
//     HP loss (not only damage) counts. Several lines in one hit: 1 stack per line, one shield.
//   · Her shield never stacks with itself: a new one replaces the old one, the larger absorption is kept, 2 turns again.
//   · KB row 2 (several Higanbana: "Blood Sea or basic, by remaining HP") has no number: cast below 75% HP (shield line).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, TurnType } from "../kernel/types.ts";
import { dealDamage } from "../kernel/damage.ts";
import { GameMath } from "../kernel/gamemath.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, registerOwnerHandler, ensureShieldTicker, grantTimedShield, noteValue, setNote,
  untargetableInBetting, STATUS_TICK_TAG,
} from "./betting-shared.ts";

export const HIGANBANA288 = Object.freeze({
  layerRatio: 0.48, startLayers: 3, baseCap: 3, minLayers: 1, decay: 1,
  hpLines: Object.freeze([0.75, 0.5, 0.25]),
  castLayers: 2, castExtra: 1, castExtraBelow: 0.5,
  shieldBelow: 0.75, shieldRatio: 0.28, shieldTurns: 2,
});
const BASIC = "288_01", PASSIVE_ID = "288_02", BLOOD_SEA = "288_03";
const FIELD = "花海", BLOOD_SEA_NAME = "血之花海";
const LAYERS_NOTE = "betting:288:layers=";
const SHIELD_TAG = "betting:288:shield";
const FIELD_TAG = STATUS_TICK_TAG + "288";

export const isHiganbana = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE_ID) && !!skillById(e, BLOOD_SEA);
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;
const isBanished = (e: Entity): boolean => e.statuses.some(s => s.def.banish);
const hpRatio = (e: Entity): number => (e.maxHp > 0 ? e.hp / e.maxHp : 0);
const sameSide = (battle: any, e: Entity): Entity[] => (battle.teams[e.teamId].members as Entity[]).filter(m => m.alive && isHiganbana(m));
/** 唯一效果: only the first living Higanbana of a side runs the passive. */
const runsField = (battle: any, h: Entity): boolean => sameSide(battle, h)[0]?.id === h.id;

// ───────────────────────── stacks ─────────────────────────

/** 3 stacks above 75% HP, +1 per 25% line reached. */
export const layerCap = (h: Entity): number => HIGANBANA288.baseCap + HIGANBANA288.hpLines.filter(t => hpRatio(h) <= t).length;
export const layersOf = (h: Entity): number => Number(noteValue(h, LAYERS_NOTE) ?? 0);

function setLayers(battle: any, h: Entity, n: number, reason: string): void {
  const before = layersOf(h), cap = layerCap(h);
  const after = Math.max(0, Math.min(cap, n));
  if (after === before) return;
  setNote(h, LAYERS_NOTE, after);
  battle.trace.push({ t: "LAYER_FIELD_SET", owner: h.id, term: FIELD, before, after, cap, reason });
}

/** Lost-HP shield, undispellable, 2 of her turns; replaces her previous one (the larger absorption is kept). */
export function grantBloodShield(battle: any, h: Entity, reason: string): void {
  const old = (h.shields as any[]).find(s => !s.broken && String(s.id).startsWith("sh_" + SHIELD_TAG));
  const value = Math.max(Math.max(0, h.maxHp - h.hp) * HIGANBANA288.shieldRatio, Number(old?.value ?? 0));
  if (!(value > 0)) return;
  if (old) {
    old.broken = true;
    battle.trace.push({ t: "SHIELD_REPLACE", id: h.id, shield: old.id, remaining: GameMath.display(old.value), skill: BLOOD_SEA_NAME });
  }
  grantTimedShield(battle, h, h, value, HIGANBANA288.shieldTurns,
    { tag: SHIELD_TAG, skill: BLOOD_SEA_NAME, reason, base: "lostHp", ratio: HIGANBANA288.shieldRatio * 100, dispellable: false });
}

/** HP went down from `before` to `after`: +1 stack per 25% line crossed, and the shield. */
export function crossLines(battle: any, h: Entity, before: number, after: number): void {
  if (!h.alive || !(h.hp > 0) || !(after < before) || !runsField(battle, h)) return;
  const crossed = HIGANBANA288.hpLines.filter(t => before / h.maxHp > t && after / h.maxHp <= t).length;
  if (!crossed) return;
  setLayers(battle, h, layersOf(h) + crossed, "HP_LINE");
  grantBloodShield(battle, h, "HP_LINE");
}

// ───────────────────────── turns ─────────────────────────

async function burn(battle: any, h: Entity, v: Entity): Promise<void> {
  const layers = Math.min(layersOf(h), layerCap(h));
  if (!(layers > 0) || !v.alive || untargetableInBetting(v) || isBanished(v)) return;
  const r = await dealDamage(battle, { source: h, target: v, base: h.prop("atk") * HIGANBANA288.layerRatio * layers, rate: 1, type: DamageType.NORMAL, skillTag: FIELD_TAG });
  battle.trace.push({ t: "LAYER_FIELD_DAMAGE", owner: h.id, dst: v.id, term: FIELD, layers, ratio: HIGANBANA288.layerRatio, applied: GameMath.display(r.applied) });
}

function decay(battle: any, h: Entity): void {
  const before = layersOf(h);
  setLayers(battle, h, Math.max(HIGANBANA288.minLayers, before - HIGANBANA288.decay), "OWN_TURN_START");
  battle.trace.push({ t: "LAYER_FIELD_DECAY", owner: h.id, term: FIELD, before, after: layersOf(h), min: HIGANBANA288.minLayers });
}

async function onTurnStart(battle: any, h: Entity, ctx: any): Promise<void> {
  const actor: Entity | undefined = ctx?.actor;
  if (!bettingActive() || !actor || !isRealTurn(ctx.type) || !runsField(battle, h)) return;
  if (actor.id === h.id) decay(battle, h);
  else if (actor.teamId !== h.teamId) await burn(battle, h, actor);
}

// ───────────────────────── cast and AI ─────────────────────────

function afterCast(battle: any, h: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== BLOOD_SEA || !isHiganbana(h)) return false;
  const extra = hpRatio(h) < HIGANBANA288.castExtraBelow ? HIGANBANA288.castExtra : 0;
  setLayers(battle, h, layersOf(h) + HIGANBANA288.castLayers + extra, "CAST");
  if (hpRatio(h) < HIGANBANA288.shieldBelow) grantBloodShield(battle, h, "CAST");
  return true;
}

function ruleSkill(battle: any, h: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isHiganbana(h)) return null;
  const several = sameSide(battle, h).length > 1;
  const sea = skillById(h, BLOOD_SEA), basic = skillById(h, BASIC);
  const cost = costOf(sea);
  const wanted = !several || hpRatio(h) < HIGANBANA288.shieldBelow;
  if (wanted && (!(cost > 0) || battle.teams[h.teamId].orbs.canPay(cost)))
    return { skill: sea, rule: several ? "彼岸花: 友方拥有多个彼岸花，生命低于75% → 血之花海 (KB AI)" : "彼岸花: 友方仅有1个彼岸花 → 血之花海 (KB AI)" };
  return basic ? { skill: basic, rule: wanted ? "彼岸花: 鬼火不足 → 死亡之花" : "彼岸花: 友方拥有多个彼岸花 → 死亡之花 (KB AI)" } : null;
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isHiganbana);
  if (units.length) ensureShieldTicker(battle);
  return units.map(h => {
    const reg = (what: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL" = "SELF") =>
      registerOwnerHandler(battle, "betting:288:" + what + ":" + h.id, h.id, code, fn, range);
    reg("start", EV.BATTLE_START, () => { if (runsField(battle, h)) setLayers(battle, h, HIGANBANA288.startLayers, "SENKI"); });
    reg("turn", EV.TURN_START, (ctx: any) => onTurnStart(battle, h, ctx), "ALL");
    reg("damage", EV.AFTER_DAMAGE, (ctx: any) => {
      if (ctx?.input?.target?.id === h.id) crossLines(battle, h, h.hp + Number(ctx.result?.applied ?? 0), h.hp);
    }, "ALL");
    reg("hp-loss", EV.HP_LOSS, (ctx: any) => { if (ctx?.target?.id === h.id) crossLines(battle, h, Number(ctx.hpBefore), Number(ctx.hpAfter)); });
    for (const code of [EV.HEAL, EV.RECOVER])
      reg("trim-" + code, code, (ctx: any) => { if (ctx?.target?.id === h.id) setLayers(battle, h, layersOf(h), "HEAL_CAP"); }, "ALL");
    return { entityId: h.id, mechanic: "Sea of Flowers: 3 stacks at battle start, 48% ATK per stack at each enemy turn start, cap 3-6 by HP, -1 per own turn (min 1), +1 and a shield per 25% HP lost" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "288_02": { note: "赤团华: the Sea of Flowers runs in betting-higanbana288.ts (compiled layer field and damage slot of the never-cast passive removed)", patch: { damage: [], layerField: null } },
    "288_03": { note: "血之花海: stacks and the conditional, undispellable 2-turn shield run in betting-higanbana288.ts (compiled: any HP, dispellable, no duration)", patch: { shield: [], grantLayers: null } },
  }),
  afterCast,
  ruleSkill,
  install,
};
