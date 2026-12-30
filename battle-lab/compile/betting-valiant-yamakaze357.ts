// compile/betting-valiant-yamakaze357.ts — 初翎山风 (SP 357, Global "Valiant Yamakaze") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 357_01..357_03 (+ upgrade lines), tips 3 / 11 / 27 / 3572, KB AI row 357,
// duiyi.json ("shield for an ally below a HP threshold, the lift goes to the highest HP ratio, skill 3 to the lowest"),
// vdlonmyoji hero/357.json (the three skills of the owl Gale, 迅风). kamigame.jp 初翎山風 (read 2026-12-24) for what those
// miss: gauge +40 after 庇羽 / 猎目, -60 for 击空, maximum 100, and Gale's
// skills count as passive skills.
// Before this module the passive did nothing (its three bar rows were inert), Gale did not exist, and the KB row
// "自身 → 3技能" was unresolved, so skill 3 was never cast.
//   357_01 basic (0 onibi) · 2 x 50% ATK (L5). KB target rule compiled, kept.
//   357_02 passive (sealed by passive suppression, 唯一效果: one per side) · Gale's gauge starts at 20 (L5), max 100.
//        Before each own turn, while he is not controlled, Gale acts once: gauge >= 80 => 击空, else an ally below 20% HP
//        => 庇羽, else 猎目. Each gauge point gained = +1% bar.
//          庇羽 · ally with the lowest HP ratio: undispellable shield of 75% ATK, 2 turns, +100% crit RES while it holds.
//          猎目 · enemy: -35% ATK / SPD / DEF for 2 turns, one bearer per Gale.
//          击空 · enemy: passives and souls off until it lands after his action, then 240% ATK (still without them).
//        A control effect ends and he can act => +30% bar, and up to 60 gauge is spent for +1% bar each.
//        His damage: +0.5% per 1% HP the target lost; +1 point of crit damage (user ruling 2026-12-24: flat, not a share of
//        his own; kamigame says a share) per gauge point held before his turn (L3).
//        AoE damage taken -50% (L2). An ally takes an enemy crit => +10% bar, once per attack (L4).
//   357_03 (3 onibi) · 4 x 75% ATK (L5) on the enemy with the lowest HP ratio.
//   AI · KB: skill 3 whenever affordable, else the basic.
// Readings (unverified):
//   · The gauge that feeds the crit damage is read before Gale acts, and stays until his next turn. The initial 20 points
//     give no bar ("after the battle starts").
//   · 击空 needs 80 gauge because the KB AI waits for it; it costs 60 (kamigame). An older preview (17173) had 80.
//   · 猎目 has no target rule: the lowest HP ratio, like skill 3. It has no written chance: contested by effect RES like
//     every enemy debuff, dispellable. 击空 is not a debuff roll: it always lifts.
//   · Several controls ending in the same turn count once: only the moment he becomes free matters.
//   · "Once per attack" = once per skill cast; outside a cast, once per source and turn.
//   · The two damage bonuses cover his skills and 击空, not soul damage. Summons are not "allies" for 庇羽 and L4.
//   · 庇羽 and 猎目 are used before his turn, so that turn already counts for a shield on himself.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, ensureShieldTicker,
  applyContested, grantTimedShield, controlsOn, isControlDef, entityById, targetableFoes, untargetableInBetting, foeUnits,
  passiveSuppressed, noteValue, setNote, shiftBar, PERSIST,
} from "./betting-shared.ts";
import { isAoeHit } from "./betting-scope.ts";

export const YAMAKAZE = Object.freeze({
  basicRatio: 0.5, ultRatio: 0.75,
  gaugeStart: 20, gaugeMax: 100, gaugeGain: 40, strikeAt: 80, strikeCost: 60, barPerPoint: 0.01,
  shelterBelow: 0.2, shelterShield: 0.75, shelterCritRes: 1, shelterTurns: 2,
  eyeDown: 0.35, eyeTurns: 2,
  strikeRatio: 2.4,
  freeBar: 0.3, freeSpend: 60,
  perLostHp: 0.5, aoeCut: 0.5, critBar: 0.1,
});
export const SHELTER_ID = "bet:357_shelter";
export const EYE_ID = "bet:357_eye";
export const LIFT_ID = "bet:357_lift";
const PASSIVE = "令", SHELTER = "迅·庇羽", EYE = "迅·猎目", STRIKE = "迅·击空";
const BONUS_TAG = "bet:357:bonus:";
const N_GAUGE = "bet:357:gauge=", N_FOCUS = "bet:357:focus=", N_LIFTED = "bet:357:lifted=";

const shelterDef = () => markDef({ id: SHELTER_ID, name: SHELTER, category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  desc: "护盾存在时获得100%暴击抵抗，持续2回合，无法驱散。" }, StatusBook);
const eyeDef = () => markDef({ id: EYE_ID, name: EYE, category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "降低35%攻击、速度、防御，持续2回合。每只迅风至多紧盯1个目标。" }, StatusBook);
const liftDef = () => markDef({ id: LIFT_ID, name: STRIKE, category: StatusCategory.DEBUFF_STATE, durationPolicy: "GLOBAL",
  suppressPassive: true, suppressSoul: true, desc: "被吹离地面：被动和御魂效果失效，直至落地。" }, StatusBook);

const ratioOf = (e: Entity): number => (e.maxHp > 0 ? e.hp / e.maxHp : 0);
const extreme = (units: Entity[], sign: 1 | -1): Entity | null =>
  units.reduce<Entity | null>((best, e) => (!best || sign * ratioOf(e) < sign * ratioOf(best) ? e : best), null);
const lowest = (units: Entity[]): Entity | null => extreme(units, 1);
const highest = (units: Entity[]): Entity | null => extreme(units, -1);
const livingAllies = (battle: any, k: Entity): Entity[] =>
  (battle.teams[k.teamId].members as Entity[]).filter(e => e.alive && !isSummonUnit(e));
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;

export const isYamakaze = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "357_02") && !!skillById(e, "357_03");
/** 可行动状态 (tips 27): not controlled, not banished. */
const canAct = (e: Entity): boolean => e.alive && controlsOn(e).length === 0 && !e.statuses.some(s => s.def.preventsAction || s.def.banish);

// ───────────────────────── Gale's gauge ─────────────────────────

export const gaugeOf = (k: Entity): number => Number(noteValue(k, N_GAUGE) ?? 0);
/** Gauge held before his current turn (feeds the L3 crit damage). */
export const focusOf = (k: Entity): number => Number(noteValue(k, N_FOCUS) ?? 0);
/** The unit whose passive works (唯一效果); only that one carries a gauge. */
const passiveWorks = (k: Entity): boolean => noteValue(k, N_GAUGE) !== null && !passiveSuppressed(k);

function gainGauge(battle: any, k: Entity, points: number): void {
  const before = gaugeOf(k);
  const after = Math.min(YAMAKAZE.gaugeMax, before + points);
  setNote(k, N_GAUGE, after);
  if (after > before) shiftBar(battle, k, (after - before) * YAMAKAZE.barPerPoint, PASSIVE);
}

// ───────────────────────── Gale's skills ─────────────────────────

const shelterShields = (e: Entity): any[] => ((e.shields ?? []) as any[]).filter(s => !s.broken && String(s.id).startsWith("sh_" + SHELTER_ID + "_"));

function endShelter(e: Entity): void {
  for (const st of e.statuses.filter(s => s.def.id === SHELTER_ID)) e.expireStatus(st);
}

function featherShelter(battle: any, k: Entity, ally: Entity): void {
  for (const sh of shelterShields(ally)) sh.broken = true;
  endShelter(ally);
  grantTimedShield(battle, k, ally, k.prop("atk") * YAMAKAZE.shelterShield, YAMAKAZE.shelterTurns,
    { tag: SHELTER_ID, skill: SHELTER, reason: "迅风庇护", base: "atk", ratio: YAMAKAZE.shelterShield * 100, dispellable: false });
  const def = shelterDef();
  ally.addStatus(def, k.id, 1, YAMAKAZE.shelterTurns, [{ prop: "critRes", value: YAMAKAZE.shelterCritRes, mode: "FIXED" }], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: ally.id, status: def.id, name: def.name, category: def.category, duration: YAMAKAZE.shelterTurns, known: true, skill: SHELTER });
}

async function huntersEye(battle: any, k: Entity, foe: Entity): Promise<void> {
  const mine = (e: Entity) => e.statuses.filter(s => s.def.id === EYE_ID && s.sourceId === k.id);
  for (const e of foeUnits(battle, k)) if (e.id !== foe.id) for (const st of mine(e)) e.expireStatus(st);
  const down = (prop: string) => ({ prop, value: -YAMAKAZE.eyeDown, mode: "ADD_RATE" as const });
  const effects = mine(foe).length ? [] : [down("atk"), down("spd"), down("def")];
  await applyContested(battle, k, foe, eyeDef(), null, YAMAKAZE.eyeTurns, effects, { skill: EYE });
}

function lift(battle: any, k: Entity, foe: Entity): void {
  const def = liftDef();
  foe.addStatus(def, k.id, 1, PERSIST, [], 1);
  setNote(k, N_LIFTED, foe.id);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: foe.id, status: def.id, name: def.name, category: def.category, duration: PERSIST, known: true, skill: STRIKE });
}

/** The lifted enemy lands after his action: 240% ATK while its passives and souls are still off. */
async function land(battle: any, k: Entity): Promise<void> {
  const id = noteValue(k, N_LIFTED);
  if (id === null) return;
  setNote(k, N_LIFTED, null);
  const foe = entityById(battle, Number(id));
  if (!foe) return;
  try {
    if (k.alive && foe.alive) {
      await battle.withinResolution({ id: "SKILL:" + STRIKE, type: "SKILL" }, () =>
        battle.withinResolution({ id: "HIT:" + STRIKE + "#1", type: "HIT" }, () => strike(battle, k, foe, YAMAKAZE.strikeRatio)));
    }
  } finally {
    for (const st of foe.statuses.filter(s => s.def.id === LIFT_ID && s.sourceId === k.id)) foe.expireStatus(st);
  }
}

/** Before his turn: the crit damage snapshot, then one skill of Gale (KB AI rows). */
async function galeActs(battle: any, k: Entity): Promise<void> {
  setNote(k, N_FOCUS, gaugeOf(k));
  if (!canAct(k)) return;
  const foes = targetableFoes(battle, k);
  const prey = highest(foes);
  if (prey && gaugeOf(k) >= YAMAKAZE.strikeAt) {
    setNote(k, N_GAUGE, gaugeOf(k) - YAMAKAZE.strikeCost);
    lift(battle, k, prey);
    return;
  }
  const weakest = lowest(livingAllies(battle, k));
  if (weakest && ratioOf(weakest) < YAMAKAZE.shelterBelow) featherShelter(battle, k, weakest);
  else {
    const watched = lowest(foes);
    if (!watched) return;
    await huntersEye(battle, k, watched);
  }
  gainGauge(battle, k, YAMAKAZE.gaugeGain);
}

// ───────────────────────── his attacks ─────────────────────────

/** One hit of his with the passive's bonuses against that target. */
async function strike(battle: any, k: Entity, v: Entity, ratio: number): Promise<void> {
  const deal = () => battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL);
  if (!passiveWorks(k)) { await deal(); return; }
  const source = BONUS_TAG + k.id;
  const crid = focusOf(k) / 100;
  k.addModifier({ prop: "dmgDealtB", value: Math.max(0, 1 - ratioOf(v)) * YAMAKAZE.perLostHp, mode: "FIXED", source });
  k.addModifier({ prop: "crid", value: crid, mode: "FIXED", source });
  try { await deal(); } finally { k.removeModifiersBySource(source); }
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || (x?.id !== "357_01" && x?.id !== "357_03")) return null;
  const ratio = x.id === "357_03" ? YAMAKAZE.ultRatio : YAMAKAZE.basicRatio;
  return {
    kind: "VALIANT_YAMAKAZE357",
    run: async (battle, k, hurt, primary) => {
      if (!primary) return;
      if (!hurt.includes(primary)) hurt.push(primary);
      for (let hit = 1; hit <= Math.max(1, Number(x.hits) || 1); hit++) {
        if (!k.alive || !primary.alive) return;
        await battle.withinResolution({ id: "HIT:" + x.name + "#" + hit, type: "HIT" }, () => strike(battle, k, primary, ratio));
      }
    },
  };
}

// ───────────────────────── AI ─────────────────────────

function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isYamakaze(self)) return null;
  const ult = skillById(self, "357_03"), basic = skillById(self, "357_01");
  if (battle.teams[self.teamId].orbs.canPay(costOf(ult))) return { skill: ult, rule: "初翎山风: 鬼火足够 → 岚 (KB AI)" };
  return basic ? { skill: basic, rule: "初翎山风: 鬼火不足 → 疾 (KB AI)" } : null;
}

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "357_03" || !isYamakaze(self)) return null;
  const v = lowest(cands.filter(c => c.alive && c.teamId !== self.teamId && !untargetableInBetting(c)));
  return v ? { target: v, rule: "初翎山风: 岚 → 生命比例最低的敌方 (duel notes)" } : null;
}

// ───────────────────────── reactions ─────────────────────────

/** A control on him ended and he is free: +30% bar, then up to 60 gauge becomes bar. */
function onFreed(battle: any, k: Entity): void {
  shiftBar(battle, k, YAMAKAZE.freeBar, PASSIVE);
  const spent = Math.min(YAMAKAZE.freeSpend, gaugeOf(k));
  if (!(spent > 0)) return;
  setNote(k, N_GAUGE, gaugeOf(k) - spent);
  shiftBar(battle, k, spent * YAMAKAZE.barPerPoint, PASSIVE);
}

function installReactions(battle: any, k: Entity): void {
  const reg = (key: string, code: string, fn: (ctx: any) => Promise<void> | void) =>
    registerOwnerHandler(battle, "betting:357:" + key + ":" + k.id, k.id, code, fn, "ALL");
  reg("gale", EV.TURN_START, async (ctx: any) => { if (ctx?.actor?.id === k.id && isRealTurn(ctx.type)) await galeActs(battle, k); });

  let freedTurn = -1;
  const freed = (ctx: any) => {
    if (ctx?.entity?.id !== k.id || freedTurn === battle.turn) return;
    if (!isControlDef(StatusBook.get(ctx.status) ?? ({ id: ctx.status, category: "" } as any)) || !canAct(k)) return;
    freedTurn = battle.turn;
    onFreed(battle, k);
  };
  reg("freed-expire", EV.STATUS_EXPIRE, freed);
  reg("freed-remove", EV.STATUS_REMOVE, freed);

  reg("aoe", EV.BEFORE_DAMAGE, (ctx: any) => {
    const src = ctx?.input?.source;
    if (ctx?.input?.target?.id !== k.id || !src || src.teamId === k.teamId || !isAoeHit(battle, src)) return;
    ctx.result.final *= 1 - YAMAKAZE.aoeCut;
  });

  const answered = new WeakSet<object>();
  let loose = "";
  reg("crit", EV.AFTER_DAMAGE, (ctx: any) => {
    const v = ctx?.input?.target, src = ctx?.input?.source;
    if (!ctx?.result?.isCrit || !v || !src || v.teamId !== k.teamId || src.teamId === k.teamId || isSummonUnit(v)) return;
    const scope = (battle.resolutionStack ?? []).find((s: any) => s?.type === "SKILL");
    const key = src.id + "@" + battle.turn;
    if (scope ? answered.has(scope) : loose === key) return;
    if (scope) answered.add(scope); else loose = key;
    shiftBar(battle, k, YAMAKAZE.critBar, PASSIVE);
  });
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isYamakaze);
  if (!units.length) return [];
  ensureShieldTicker(battle);
  // The crit RES of 庇羽 ends with its shield.
  ensureGlobalHandler(battle, "betting:357:shelter", EV.AFTER_DAMAGE, (ctx: any) => {
    const v: Entity | undefined = ctx?.input?.target;
    if (v?.hasStatus(SHELTER_ID) && !shelterShields(v).length) endShelter(v);
  });
  // Global: the lifted enemy comes down even when he died or was sealed during his turn.
  ensureGlobalHandler(battle, "betting:357:land", EV.ACTION_END, async (ctx: any) => {
    if (ctx?.actor && isRealTurn(ctx.type)) await land(battle, ctx.actor);
  });
  return units.map(k => {
    const unique = units.find(u => u.teamId === k.teamId) === k;   // 唯一效果
    if (unique) {
      if (noteValue(k, N_GAUGE) === null) setNote(k, N_GAUGE, YAMAKAZE.gaugeStart);
      installReactions(battle, k);
    }
    return { entityId: k.id, mechanic: unique
      ? "令: Gale's gauge (20 at start, max 100, +1% bar per point gained) and one Gale skill before each own turn: 击空 at 80+ (-60; target's passives / souls off, 240% ATK after his action), 庇羽 for an ally below 20% HP (75% ATK shield, +100% crit RES), else 猎目 (-35% ATK / SPD / DEF); freed from control => +30% bar + up to 60 gauge as bar; +0.5% damage per 1% HP lost; crit damage x (1 + gauge%); AoE taken -50%; ally takes a crit => +10% bar"
      : "疾 / 岚 only (令 is unique per side)" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "357_02": { note: "令: Gale, the gauge and every bar gain run in betting-valiant-yamakaze357.ts (three inert compiled bar rows removed)", patch: { timeline: [] } },
  }),
  damageHook,
  ruleSkill,
  target,
  install,
};
