// compile/betting-yamakaze296.ts — 山风 (SSR 296, Global "Yamakaze") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 296_01..296_03 (+ upgrade lines), buffs 2962_1 / 2963_1, tips 3 / 5 / 27, KB AI
// row 296, vdlonmyoji hero/296.json (awakened 烈: the damage line, also in the KB text).
// Before this module: the 35% crit rule, the whole passive (crowd control end, 困兽, damage per lost HP) and the second
// target of 斩 were missing; 斩 did not force its crit and dealt the 撕裂 as an immediate 88% ATK hit.
//   296_01 风 basic (0 onibi) · 2 x 95% ATK (L5); a hit on a target below 35% HP always crits.
//   296_02 烈 passive (sealed by passive suppression) · a control on him ends and he can act => +35% bar, +70% instead when
//        an enemy is below 35% HP (L5), and 困兽 for 1 turn: +25% ATK (L4), +50% effect RES.
//        Awakened: his damage +0.5% per 1% HP the target has lost.
//   296_03 斩 (3 onibi) · 152% ATK (L4), always crits, on the target, then on another enemy with the lowest HP ratio.
//        Each hit adds 撕裂 for 1 turn: at the end of the bearer's turn, indirect damage of 12% of its current HP + 88% ATK
//        (at most 320% ATK), ignoring 600 DEF. When 撕裂 is gone: healing received -100% for 1 turn (L5).
//   AI · KB rows compiled, kept: 斩 whenever affordable; both skills take a unit below 50% HP first.
// Readings (unverified):
//   · 撕裂 and the healing reduction have no written chance: contested by effect RES like every enemy debuff, dispellable.
//     A dispelled 撕裂 deals nothing but still leaves the healing reduction ("after it disappears").
//   · The current HP and his ATK are read when 撕裂 deals its damage; it outlives him. A recast refreshes it (one per unit).
//   · The 320% cap applies before crit, DEF and damage bonuses.
//   · Indirect damage always crits when the DEF left after ignoring is 0 (betting-pierce.ts, user ruling).
//   · A guaranteed crit also beats crit RES.
//   · The awakened bonus covers his skills and 撕裂, not soul damage (same rule as Valiant Yamakaze 357).
//   · Several controls ending in the same turn count once: only the moment he becomes free matters.
//   · With a single enemy left the second attack of 斩 does not happen ("another" enemy).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, applyContested,
  controlsOn, isControlDef, entityById, targetableFoes, passiveSuppressed, shiftBar, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { countedDef, registerPierce, setCountedDef } from "./betting-pierce.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const YAMAKAZE296 = Object.freeze({
  basicRatio: 0.95, ultRatio: 1.52, lowHp: 0.35,
  freeBar: 0.35, freeBarLow: 0.7, beastAtk: 0.25, beastRes: 0.5, beastTurns: 1,
  perLostHp: 0.5,
  bleedHp: 0.12, bleedAtk: 0.88, bleedCap: 3.2, bleedIgnore: 600, bleedTurns: 1,
  healDown: 1, healDownTurns: 1,
});
export const BEAST_ID = "bet:296_beast";
export const BLEED_ID = "bet:296_bleed";
export const HEALDOWN_ID = "bet:296_healdown";
export const BLEED_TAG = STATUS_TICK_TAG + "296";
const PASSIVE = "烈", ULT = "斩", BLEED = "撕裂";
const BONUS_TAG = "bet:296:bonus:";
/** Added to the crit rate of a guaranteed crit (1 = 100%). */
const SURE_CRIT = 100;

const beastDef = () => markDef({ id: BEAST_ID, name: "困兽", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, desc: "提升25%攻击，50%效果抵抗，持续1回合。" }, StatusBook);
const bleedDef = () => markDef({ id: BLEED_ID, name: BLEED, category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "回合后受到伤害，该伤害忽略目标防御600点。" }, StatusBook);
const healDownDef = () => markDef({ id: HEALDOWN_ID, name: "减疗", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "撕裂消失后，减疗100%，持续1回合。" }, StatusBook);

const ratioOf = (e: Entity): number => (e.maxHp > 0 ? e.hp / e.maxHp : 0);
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;
export const isYamakaze296 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "296_02") && !!skillById(e, "296_03");
/** 可行动状态 (tips 27): not controlled, not banished. */
const canAct = (e: Entity): boolean => e.alive && controlsOn(e).length === 0 && !e.statuses.some(s => s.def.preventsAction || s.def.banish);

/** 撕裂 before crit, DEF and bonuses. */
export const bleedAmount = (hp: number, atk: number): number =>
  Math.min(hp * YAMAKAZE296.bleedHp + atk * YAMAKAZE296.bleedAtk, atk * YAMAKAZE296.bleedCap);

// ───────────────────────── damage ─────────────────────────

/** Runs one damage of his with the awakened bonus against `v` and, when asked, a guaranteed crit. */
async function withBonus(k: Entity, v: Entity, sureCrit: boolean, deal: () => Promise<unknown>): Promise<void> {
  const source = BONUS_TAG + k.id;
  const bonus = passiveSuppressed(k) ? 0 : Math.max(0, 1 - ratioOf(v)) * YAMAKAZE296.perLostHp;
  k.addModifier({ prop: "dmgDealtB", value: bonus, mode: "FIXED", source });
  if (sureCrit) k.addModifier({ prop: "cri", value: SURE_CRIT, mode: "FIXED", source });
  try { await deal(); } finally { k.removeModifiersBySource(source); }
}

const strike = (battle: any, k: Entity, v: Entity, ratio: number, sureCrit: boolean): Promise<void> =>
  withBonus(k, v, sureCrit, () => battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL));

async function basic(battle: any, k: Entity, v: Entity, x: any): Promise<void> {
  for (let hit = 1; hit <= Math.max(1, Number(x.hits) || 1); hit++) {
    if (!k.alive || !v.alive) return;
    await battle.withinResolution({ id: "HIT:" + x.name + "#" + hit, type: "HIT" }, () =>
      strike(battle, k, v, YAMAKAZE296.basicRatio, ratioOf(v) < YAMAKAZE296.lowHp));
  }
}

async function slash(battle: any, k: Entity, v: Entity, x: any, hit: number): Promise<void> {
  if (!k.alive || !v.alive) return;
  await battle.withinResolution({ id: "HIT:" + x.name + "#" + hit, type: "HIT" }, () => strike(battle, k, v, YAMAKAZE296.ultRatio, true));
  await applyContested(battle, k, v, bleedDef(), null, YAMAKAZE296.bleedTurns, [], { skill: x.name ?? ULT });
}

const lowestFoe = (battle: any, k: Entity, except: Entity): Entity | null =>
  targetableFoes(battle, k).filter(e => e.id !== except.id)
    .reduce<Entity | null>((best, e) => (!best || ratioOf(e) < ratioOf(best) ? e : best), null);

function damageHook(x: any): Hook | null {
  if (!bettingActive() || (x?.id !== "296_01" && x?.id !== "296_03")) return null;
  return {
    kind: "YAMAKAZE296",
    run: async (battle, k, hurt, primary) => {
      if (!primary) return;
      if (!hurt.includes(primary)) hurt.push(primary);
      if (x.id === "296_01") { await basic(battle, k, primary, x); return; }
      await slash(battle, k, primary, x, 1);
      const second = lowestFoe(battle, k, primary);
      if (!second) return;
      if (!hurt.includes(second)) hurt.push(second);
      await slash(battle, k, second, x, 2);
    },
  };
}

// ───────────────────────── 撕裂 ─────────────────────────

async function tickBleed(battle: any, v: Entity): Promise<void> {
  for (const st of v.statuses.filter(s => s.def.id === BLEED_ID)) {
    const k = entityById(battle, st.sourceId);
    if (!k || !v.alive) continue;
    await withBonus(k, v, false, () => dealDamage(battle, {
      source: k, target: v, base: bleedAmount(v.hp, k.prop("atk")), rate: 1, type: DamageType.INDIRECT, skillTag: BLEED_TAG,
    }));
  }
}

function ignoreDef(ctx: any): void {
  if (ctx?.input?.skillTag !== BLEED_TAG) return;
  const res = ctx.result, old = Number(res?.defenseMultiplier);
  if (!(old > 0) || !(old < 1)) return;
  // Start from the DEF still counted, so that it adds up with another "ignores DEF" effect.
  setCountedDef(ctx, countedDef(res) - YAMAKAZE296.bleedIgnore);
}

/** L5: 撕裂 is gone (expired, dispelled or removed) => healing received -100%. */
async function onBleedGone(battle: any, ctx: any, units: readonly Entity[]): Promise<void> {
  const v: Entity | undefined = ctx?.entity;
  if (ctx?.status !== BLEED_ID || !v?.alive || v.hasStatus(BLEED_ID)) return;
  const k = units.find(u => u.teamId !== v.teamId);
  if (!k) return;
  const turns = YAMAKAZE296.healDownTurns + (inOwnTurn(battle, v) ? 1 : 0);
  const effects = v.hasStatus(HEALDOWN_ID) ? [] : [{ prop: "healDown", value: YAMAKAZE296.healDown, mode: "FIXED" as const }];
  await applyContested(battle, k, v, healDownDef(), null, turns, effects, { skill: BLEED });
}

// ───────────────────────── 烈 ─────────────────────────

/** A control on him ended and he is free: bar, then 困兽. */
function onFreed(battle: any, k: Entity): void {
  const low = targetableFoes(battle, k).some(e => ratioOf(e) < YAMAKAZE296.lowHp);
  shiftBar(battle, k, low ? YAMAKAZE296.freeBarLow : YAMAKAZE296.freeBar, PASSIVE);
  const def = beastDef();
  k.addStatus(def, k.id, 1, YAMAKAZE296.beastTurns, k.hasStatus(BEAST_ID) ? [] : [
    { prop: "atk", value: YAMAKAZE296.beastAtk, mode: "ADD_RATE" }, { prop: "efr", value: YAMAKAZE296.beastRes, mode: "FIXED" },
  ], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: k.id, status: def.id, name: def.name, category: def.category, duration: YAMAKAZE296.beastTurns, known: true, skill: PASSIVE });
}

function installPassive(battle: any, k: Entity): void {
  let freedTurn = -1;
  const freed = (ctx: any) => {
    if (ctx?.entity?.id !== k.id || freedTurn === battle.turn) return;
    if (!isControlDef(StatusBook.get(ctx.status) ?? ({ id: ctx.status, category: "" } as any)) || !canAct(k)) return;
    freedTurn = battle.turn;
    onFreed(battle, k);
  };
  registerOwnerHandler(battle, "betting:296:freed-expire:" + k.id, k.id, EV.STATUS_EXPIRE, freed, "ALL");
  registerOwnerHandler(battle, "betting:296:freed-remove:" + k.id, k.id, EV.STATUS_REMOVE, freed, "ALL");
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isYamakaze296);
  if (!units.length) return [];
  installTurnTracker(battle);
  // Global: 撕裂 comes from an active skill and stays on its bearer after his death.
  ensureGlobalHandler(battle, "betting:296:bleed", EV.TURN_END, async (ctx: any) => {
    if (ctx?.actor && isRealTurn(ctx.type)) await tickBleed(battle, ctx.actor);
  });
  registerPierce(battle, "betting:296:bleed-def", ignoreDef);
  ensureGlobalHandler(battle, "betting:296:gone-expire", EV.STATUS_EXPIRE, ctx => onBleedGone(battle, ctx, units));
  ensureGlobalHandler(battle, "betting:296:gone-remove", EV.STATUS_REMOVE, ctx => onBleedGone(battle, ctx, units));
  return units.map(k => {
    installPassive(battle, k);
    return { entityId: k.id, mechanic: "风 2 x 95%, sure crit below 35% HP · 烈 freed from control => +35% bar (70% when an enemy is below 35% HP) + 困兽 (+25% ATK, +50% effect RES, 1 turn), +0.5% damage per 1% HP lost · 斩 152% sure crit on the target and the lowest-HP-ratio other enemy, 撕裂 (12% current HP + 88% ATK, max 320% ATK, ignores 600 DEF, then -100% healing 1 turn)" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "296_02": { note: "烈: the bar gain and 困兽 run in betting-yamakaze296.ts when a control on him ends", patch: { timeline: [], statusRefConditionOnly: [0] } },
    "296_03": { note: "斩: both hits, 撕裂 and the healing reduction run in betting-yamakaze296.ts (immediate 88% ATK slot removed)",
      patch: { damage: [{ ratio: 132, ratioMax: 152, type: "NORMAL", base: "atk" }], statusRefConditionOnly: [0] } },
  }),
  damageHook,
  install,
};
