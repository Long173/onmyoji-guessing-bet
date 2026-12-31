// compile/betting-yamakaze296.ts — 山风 (SSR 296, Global "Yamakaze") at max skill level, November 2026 rework. MAX (betting) mode only.
//
// Sources: official CN patch text 2026-11-24 and the official hero database (skills 2961..2963, awakened 2962), which outrank the
// guidemyoji test notes of 2026-11-03 / 11-10 (those dropped the awakened damage line; it stays). data/kb holds the OLD text.
//   296_01 风 basic (0 onibi) · all skill damage of his own always crits. 2 x 76% ATK (L5), each inflicts 撕裂.
//   296_02 烈 passive (sealed by passive suppression) · battle start: +100% crit RES. A control on him ends and he can act => 困兽
//        for 1 turn. L5: another ally is under control when he gains it => +25% more bar.
//        Awakened: his damage +0.5% per 1% HP the target has lost.
//   296_03 斩 (3 onibi) · 185% ATK (L4) on the target, then on another enemy with the lowest HP ratio; each hit inflicts 撕裂.
//        L5: an enemy shikigami is below 35% HP => every control on him is removed and he gains 困兽 for 1 turn, once until his
//        next turn.
//   困兽 Trapped Beast · damage taken -40% (L4 of 烈); when gained: heals 175% initial ATK and +35% bar.
//   撕裂 Laceration (1 bearer turn) · at the end of the bearer's turn: 50% of its lost HP + 100% ATK (at most 320% ATK), ignoring
//        600 DEF; healing and recovery received -90% while it lasts. The crit RES, 困兽 and 撕裂 are marks that cannot be dispelled.
//   AI · KB rows compiled, kept: 斩 whenever affordable; both skills take a unit below 50% HP first.
// Readings (unverified):
//   · 撕裂 is a general mark: no effect RES contest, not stopped by debuff immunity (it was a contested debuff before the rework).
//   · The new text calls its damage "伤害" and no longer "间接伤害". Kept INDIRECT: it is a mark's damage after the turn, not an
//     attack (no souls, no counters, not shared), and the old mark text said "伤害" as well while the damage was indirect.
//   · It ignores 600 DEF as before; the new text does not repeat that line. (0 DEF left would crit anyway, betting-pierce.ts.)
//   · "所有技能伤害": 撕裂 is damage of his skills, so it always crits and gets the lost-HP bonus; soul damage gets neither.
//   · 风 gives no duration for 撕裂: 1 turn as in 斩. One 撕裂 per unit and Yamakaze (a new one refreshes it).
//   · Lost HP and his ATK are read when 撕裂 deals its damage; it outlives him. The 320% cap applies before crit, DEF and bonuses.
//   · The L5 line of 斩 reacts to an enemy shikigami that loses HP and ends below 35% (alive), in anybody's turn; it is not a passive.
//     The controls it removes do not trigger 烈 as well (one 困兽). Not while he is banished.
//   · 困兽 gained in his own turn lasts through his next one. Gaining it again repeats the heal and the bar, not the reduction.
//     Its heal is ordinary healing (healing reductions apply, no crit).
//   · A guaranteed crit also beats crit RES. Several controls ending in the same turn count once.
//   · With a single enemy left the second attack of 斩 does not happen ("another" enemy).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, HpMutation, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, applyContested, clearControls,
  controlsOn, isControlDef, entityById, targetableFoes, passiveSuppressed, shiftBar, noteValue, setNote, PERSIST, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { countedDef, registerPierce, setCountedDef } from "./betting-pierce.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const YAMAKAZE296 = Object.freeze({
  basicRatio: 0.76, ultRatio: 1.85, perLostHp: 0.5, critRes: 1,
  beastCut: 0.4, beastHeal: 1.75, beastBar: 0.35, beastAllyBar: 0.25, beastTurns: 1, lowHp: 0.35,
  bleedLost: 0.5, bleedAtk: 1, bleedCap: 3.2, bleedIgnore: 600, bleedTurns: 1, bleedHealDown: 0.9,
});
export const BEAST_ID = "bet:296_beast";
export const BLEED_ID = "bet:296_bleed";
export const CRIT_RES_ID = "bet:296_critRes";
export const BLEED_TAG = STATUS_TICK_TAG + "296";
const PASSIVE = "烈", ULT = "斩", BLEED = "撕裂";
const BONUS_TAG = "bet:296:bonus:";
/** Note on Yamakaze: the L5 line of 斩 was used since his last turn start. */
const N_RESCUED = "yamakaze296:rescued=";
/** Added to the crit rate of a guaranteed crit (1 = 100%). */
const SURE_CRIT = 100;

const beastDef = () => markDef({ id: BEAST_ID, name: "困兽", category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  desc: "受到伤害降低40%，获得时恢复初始攻击175%的生命并提升35%行动条，持续1回合。" }, StatusBook);
export const bleedDef = () => markDef({ id: BLEED_ID, name: BLEED, category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  desc: "回合后受到已损失生命值50%+攻击100%的伤害（不超过攻击320%），受到治疗和恢复生命效果降低90%。" }, StatusBook);
const critResDef = () => markDef({ id: CRIT_RES_ID, name: "暴击抵抗提升", category: StatusCategory.COMMON_MARK,
  desc: "战斗开始时，提升100%暴击抵抗。" }, StatusBook);

const ratioOf = (e: Entity): number => (e.maxHp > 0 ? e.hp / e.maxHp : 0);
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;
export const isYamakaze296 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "296_02") && !!skillById(e, "296_03");
/** 可行动状态 (tips 27): not controlled, not banished. */
const canAct = (e: Entity): boolean => e.alive && controlsOn(e).length === 0 && !e.statuses.some(s => s.def.preventsAction || s.def.banish);

/** 撕裂 before crit, DEF and bonuses. */
export const bleedAmount = (lostHp: number, atk: number): number =>
  Math.min(Math.max(0, lostHp) * YAMAKAZE296.bleedLost + atk * YAMAKAZE296.bleedAtk, atk * YAMAKAZE296.bleedCap);

// ───────────────────────── damage ─────────────────────────

/** Runs one skill damage of his: a guaranteed crit, with the awakened bonus against `v`. */
async function asSkillDamage(k: Entity, v: Entity, deal: () => Promise<unknown>): Promise<void> {
  const source = BONUS_TAG + k.id;
  const bonus = passiveSuppressed(k) ? 0 : Math.max(0, 1 - ratioOf(v)) * YAMAKAZE296.perLostHp;
  k.addModifier({ prop: "dmgDealtB", value: bonus, mode: "FIXED", source });
  k.addModifier({ prop: "cri", value: SURE_CRIT, mode: "FIXED", source });
  try { await deal(); } finally { k.removeModifiersBySource(source); }
}

async function strike(battle: any, k: Entity, v: Entity, ratio: number, x: any, hit: number): Promise<void> {
  if (!k.alive || !v.alive) return;
  await battle.withinResolution({ id: "HIT:" + x.name + "#" + hit, type: "HIT" }, () =>
    asSkillDamage(k, v, () => battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL)));
  if (!v.alive) return;
  cutRecovery(v);
  const isNew = !v.statuses.some(s => s.def.id === BLEED_ID && s.sourceId === k.id);
  await applyContested(battle, k, v, bleedDef(), null, YAMAKAZE296.bleedTurns,
    isNew ? [{ prop: "healDown", value: YAMAKAZE296.bleedHealDown, mode: "FIXED" }] : [], { skill: x.name ?? ULT });
}

async function basic(battle: any, k: Entity, v: Entity, x: any): Promise<void> {
  for (let hit = 1; hit <= Math.max(1, Number(x.hits) || 1); hit++) await strike(battle, k, v, YAMAKAZE296.basicRatio, x, hit);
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
      await strike(battle, k, primary, YAMAKAZE296.ultRatio, x, 1);
      const second = lowestFoe(battle, k, primary);
      if (!second) return;
      if (!hurt.includes(second)) hurt.push(second);
      await strike(battle, k, second, YAMAKAZE296.ultRatio, x, 2);
    },
  };
}

// ───────────────────────── 撕裂 ─────────────────────────

const routed = new WeakSet<Entity>();

/**
 * "恢复生命效果降低90%": recovery ignores the healDown prop, so the HP write of `v` is cut while it bears 撕裂. The override sits on
 * the prototype chain (as in betting-loongjue573.ts): kits that replace mutateHp for one write `delete` it afterwards.
 */
function cutRecovery(v: Entity): void {
  if (routed.has(v)) return;
  routed.add(v);
  const proto = Object.getPrototypeOf(v);
  const layer = Object.create(proto);
  layer.mutateHp = function (this: Entity, kind: HpMutation, amount: number, src: string) {
    const isCut = kind === HpMutation.RECOVER && this.hp > 0 && this.hasStatus(BLEED_ID);
    return proto.mutateHp.call(this, kind, isCut ? amount * (1 - YAMAKAZE296.bleedHealDown) : amount, src);
  };
  Object.setPrototypeOf(v, layer);
}

async function tickBleed(battle: any, v: Entity): Promise<void> {
  for (const st of v.statuses.filter(s => s.def.id === BLEED_ID)) {
    const k = entityById(battle, st.sourceId);
    if (!k || !v.alive) continue;
    await asSkillDamage(k, v, () => dealDamage(battle, {
      source: k, target: v, base: bleedAmount(v.maxHp - v.hp, k.prop("atk")), rate: 1, type: DamageType.INDIRECT, skillTag: BLEED_TAG,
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

// ───────────────────────── 困兽 ─────────────────────────

const isAllyControlled = (battle: any, k: Entity): boolean =>
  (battle.teams[k.teamId].members as Entity[]).some(a => a.id !== k.id && a.alive && controlsOn(a).length > 0);

async function gainBeast(battle: any, k: Entity, skill: string): Promise<void> {
  const def = beastDef(), turns = YAMAKAZE296.beastTurns + (inOwnTurn(battle, k) ? 1 : 0);
  k.addStatus(def, k.id, 1, turns, k.hasStatus(BEAST_ID) ? [] : [{ prop: "dmgTakenD", value: -YAMAKAZE296.beastCut, mode: "FIXED" }], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: k.id, status: def.id, name: def.name, category: def.category, duration: turns, known: true, skill });
  await battle.heal(k, k, Number(k.base.atk ?? 0) * YAMAKAZE296.beastHeal, { crit: false });
  const extra = !passiveSuppressed(k) && isAllyControlled(battle, k) ? YAMAKAZE296.beastAllyBar : 0;
  shiftBar(battle, k, YAMAKAZE296.beastBar + extra, skill);
}

/** Turn in which his controls last ended (several controls ending in one turn count once). */
const freedTurn = new WeakMap<Entity, number>();

/** L5 of 斩: `v` lost HP and is below 35% => his controls go and he gains 困兽, once until his next turn. */
async function onEnemyLow(battle: any, k: Entity, v: Entity | undefined): Promise<void> {
  if (!v || !k.alive || !v.alive || v.hp <= 0 || v.teamId === k.teamId || isSummonUnit(v) || !(ratioOf(v) < YAMAKAZE296.lowHp)) return;
  if (noteValue(k, N_RESCUED) !== null || k.statuses.some(s => s.def.banish)) return;
  setNote(k, N_RESCUED, 1);
  if (clearControls(battle, k, k, ULT) > 0) freedTurn.set(k, battle.turn);
  await gainBeast(battle, k, ULT);
}

function installRescue(battle: any, k: Entity): void {
  const reg = (code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL") =>
    registerOwnerHandler(battle, "betting:296:rescue:" + code + ":" + k.id, k.id, code, fn, range, { passive: false });
  reg(EV.AFTER_DAMAGE, ctx => onEnemyLow(battle, k, ctx?.input?.target), "ALL");
  reg(EV.HP_LOSS, ctx => onEnemyLow(battle, k, ctx?.target), "ALL");
  reg(EV.TURN_START, ctx => { if (ctx?.actor?.id === k.id && isRealTurn(ctx.type)) setNote(k, N_RESCUED, null); }, "SELF");
}

function installPassive(battle: any, k: Entity): void {
  const freed = async (ctx: any) => {
    if (ctx?.entity?.id !== k.id || freedTurn.get(k) === battle.turn) return;
    if (!isControlDef(StatusBook.get(ctx.status) ?? ({ id: ctx.status, category: "" } as any)) || !canAct(k)) return;
    freedTurn.set(k, battle.turn);
    await gainBeast(battle, k, PASSIVE);
  };
  registerOwnerHandler(battle, "betting:296:crit-res:" + k.id, k.id, EV.BATTLE_START, () => {
    if (!k.hasStatus(CRIT_RES_ID)) k.addStatus(critResDef(), k.id, 1, PERSIST, [{ prop: "critRes", value: YAMAKAZE296.critRes, mode: "FIXED" }], 1);
  });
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
  return units.map(k => {
    installPassive(battle, k);
    installRescue(battle, k);
    return { entityId: k.id, mechanic: "all skill damage crits · 风 2 x 76% + 撕裂 · 烈 +100% crit RES, freed from control => 困兽 (-40% damage taken, 175% ATK heal, +35% bar, +60% with a controlled ally), +0.5% damage per 1% HP lost · 斩 185% on the target and the lowest-HP-ratio other enemy + 撕裂 (50% lost HP + 100% ATK, max 320% ATK, ignores 600 DEF, healing and recovery -90%); an enemy below 35% HP => controls removed + 困兽, once per own turn" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "296_01": { note: "风: 2 x 76% ATK and 撕裂 (November 2026 rework)", patch: { damage: [{ ratio: 56, ratioMax: 76, type: "NORMAL", base: "atk" }] } },
    "296_02": { note: "烈: the bar gain and 困兽 run in betting-yamakaze296.ts when a control on him ends", patch: { timeline: [], statusRefConditionOnly: [0] } },
    "296_03": { note: "斩: both hits and 撕裂 run in betting-yamakaze296.ts (immediate 88% ATK slot removed)",
      patch: { damage: [{ ratio: 160, ratioMax: 185, type: "NORMAL", base: "atk" }], statusRefConditionOnly: [0] } },
  }),
  damageHook,
  install,
};
