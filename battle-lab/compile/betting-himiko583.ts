// compile/betting-himiko583.ts — 卑弥呼 (SSR 583, Global "Himiko") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.json 583_01..03, buffs 58324_1 时之缝 / 58325_1 时之辉, tips_11 唯一效果 / 5832 时之隙,
// data/kb/ai.json row 583, vdlonmyoji hero 583 (its awakened line — the Time Seam has no base chance any more — is
// already in the KB text). Before this module 溯回时隙 only left inert marks: no time rift, no damage delay, no free 日耀时辉.
//   时汐之晷 (583_01) · 125% ATK (L5, compiled ratio), kept.
//   溯回时隙 (583_02, 2 onibi, tips_11: one per team) · 40% of the damage she takes is settled just before her next turn, never
//        lethal. [Cast] on an ally: it enters a time rift at once; on herself: 1 Time Radiance and 1 turn of cooldown;
//        on another ally: 2 Time Radiance. On an enemy: Time Seam for 2 (L3) of its turns (action bar cannot be changed, no
//        skill / normal attack outside its own turn). Allies deal +40% (L4) damage in a time rift. L5: battle start, the ally
//        with the highest initial ATK gets 1 Time Radiance.
//        Time Radiance (max 2, one bearer per team): 1 used after Himiko casts 日耀时辉 => the bearer enters a time rift;
//        1 used just before the bearer's turn => that turn becomes a time rift.
//        Time rift (tips_5832): an out-of-turn action that is not a turn: chosen by the unit's AI, onibi paid, no turn start /
//        end effects, no onibi gauge, no status duration loses a turn.
//   日耀时辉 (583_03, 2 onibi) · 2 hits of 120% ATK (L4) on every enemy, enemy souls ignored (L5). L3: a Time Seam ends on an
//        enemy => cast for free, 30% less damage.
//   AI (KB rows, hand-written) · an ally holds Time Radiance => 日耀时辉; nobody does => 溯回时隙 on the ally with the highest
//        ATK; not possible => 时汐之晷.
// Readings (unverified):
//   · A rift granted by a cast is played at the end of Himiko's action. The Radiance is used even when the bearer is
//     controlled (or in a Time Seam) and cannot act.
//   · The damage bonus needs a living, unsealed Himiko; it also covers the rift of an allied Odokuro ("友方在时之隙中").
//   · 40% of every damage type is moved before shields; it comes back as HP loss (no shield, no reactions) down to 1 HP. A
//     turn turned into a time rift is not "her next turn": nothing is settled and the cooldown does not move.
//   · Cooldown 1 = not castable again before the end of her next real turn.
//   · Both marks cannot be dispelled. Time Radiance survives Himiko and goes with its bearer; a Time Seam that ends because its
//     bearer died triggers nothing. The enemy's effect RES still counts against the Time Seam (betting resist policy).
//   · "攻击高的友方单位" includes Himiko, excludes summons (targeting ATK); the battle start uses the panel ATK.
//   · A second Himiko of the team never casts 溯回时隙.
// Not modelled: the KB AI never aims 溯回时隙 at an enemy, so the Time Seam only appears if something else makes her do it.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  applyContested, atkForTargeting, bettingActive, ensureGlobalHandler, isSummonUnit, markDef, noteValue, passiveSuppressed, PERSIST,
  registerOwnerHandler, setNote, setStackedStatus, skillById, targetableFoes, withEnemiesSuppressed,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const HIMIKO = Object.freeze({
  delay: 0.4, riftBonus: 0.4, seamTurns: 2, radianceCap: 2, radianceSelf: 1, radianceAlly: 2, cooldown: 1,
  ratio: 1.2, hits: 2, freeFactor: 0.7,
});
export const SEAM_ID = "bet:58324_1", RADIANCE_ID = "bet:58325_1", RIFT_ID = "bet:5832";
const RIFT_SKILL = "溯回时隙", SUN_SKILL = "日耀时辉", RADIANCE = "时之辉", SEAM = "时之缝";
const N_DELAY = "583:delay=", N_TURNS = "583:turns=", N_CAST = "583:cast=", N_SECOND = "583:second=";
/** After every other handler of the same event. */
const LAST = -1000;

const seamDef = () => markDef({ id: SEAM_ID, name: SEAM, category: StatusCategory.DEBUFF_MARK, locksTimeline: true, durationPolicy: "TARGET_TURN",
  desc: "【减益、印记】无法受到行动条改变效果，无法在回合外释放妖术与普攻。" }, StatusBook);
const radianceDef = () => markDef({ id: RADIANCE_ID, name: RADIANCE, category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】至多2层，友方场上至多存在1个。卑弥呼释放「日耀时辉」后或携带者回合开始前，消耗1层，进入时之隙。" }, StatusBook);
const riftDef = () => markDef({ id: RIFT_ID, name: "时之隙", category: StatusCategory.BUFF_MARK,
  desc: "时之隙中造成的伤害提升40%。" }, StatusBook);

export const isHimiko = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "583_02") && !!skillById(e, "583_03");
export const radianceOn = (e: Entity): number => e.statuses.find(s => s.def.id === RADIANCE_ID)?.stacks ?? 0;
export const delayedDamage = (h: Entity): number => Number(noteValue(h, N_DELAY) ?? 0);

const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;
const isSecond = (h: Entity): boolean => noteValue(h, N_SECOND) !== null;
const ownTurns = (h: Entity): number => Number(noteValue(h, N_TURNS) ?? 0);
const teamUnits = (battle: any, teamId: number): Entity[] =>
  (battle.teams[teamId].members as Entity[]).filter(m => m.alive && !isSummonUnit(m));
const highest = (pool: readonly Entity[], atk: (e: Entity) => number): Entity | null =>
  pool.length ? pool.reduce((a, b) => (atk(b) > atk(a) ? b : a)) : null;
const bearerOf = (battle: any, teamId: number): Entity | null => teamUnits(battle, teamId).find(m => radianceOn(m) > 0) ?? null;

// ───────────────────────── Time Radiance ─────────────────────────

const sourceOf = (e: Entity): number => e.statuses.find(s => s.def.id === RADIANCE_ID)?.sourceId ?? 0;
const setRadiance = (e: Entity, n: number, src: number): number =>
  setStackedStatus(e, radianceDef(), n, HIMIKO.radianceCap, src, []);

/** Gives `n` stacks to `dst`; the previous bearer of the team loses its own. */
export function giveRadiance(battle: any, h: Entity, dst: Entity, n: number): void {
  if (!dst.alive) return;
  for (const m of battle.teams[h.teamId].members as Entity[]) {
    if (m.id === dst.id || radianceOn(m) === 0) continue;
    setRadiance(m, 0, sourceOf(m));
    battle.trace.push({ t: "STATUS_REMOVE", id: m.id, status: RADIANCE_ID, name: RADIANCE, by: "REMOVE", side: "ALLY", what: "TRANSFER", src: h.id, skill: RIFT_SKILL });
  }
  const had = radianceOn(dst);
  const stacks = setRadiance(dst, had + n, had > 0 ? sourceOf(dst) : h.id);
  battle.trace.push({ t: "STATUS_APPLY", src: h.id, dst: dst.id, status: RADIANCE_ID, name: RADIANCE, category: StatusCategory.BUFF_MARK, duration: PERSIST, ref: "58325_1", known: true, tag: null, skill: RIFT_SKILL, stacks });
}

function spendRadiance(battle: any, e: Entity, effect: string): void {
  const src = sourceOf(e);
  const left = setRadiance(e, radianceOn(e) - 1, src);
  battle.trace.push({ t: "PASSIVE_PROC", actor: src, skill: RADIANCE, target: e.id, effect, left });
}

// ───────────────────────── time rift ─────────────────────────

/** Rifts waiting for the end of the caster's action. */
const waiting = new WeakMap<object, Array<{ caster: number; unit: Entity }>>();

const queueRift = (battle: any, h: Entity, unit: Entity): void => {
  waiting.set(battle, [...(waiting.get(battle) ?? []), { caster: h.id, unit }]);
};

/** ACTION_ONLY: not a turn, and (unlike a counter = PSEUDO_TURN) the enemy may still counterattack it. */
async function enterRift(battle: any, unit: Entity): Promise<void> {
  if (!unit.alive || !targetableFoes(battle, unit).length) return;
  await battle.runPseudoTurn(unit, TurnType.ACTION_ONLY);
}

async function playRifts(battle: any, casterId: number): Promise<void> {
  const all = waiting.get(battle) ?? [];
  const mine = all.filter(r => r.caster === casterId);
  if (!mine.length) return;
  waiting.set(battle, all.filter(r => r.caster !== casterId));
  for (const r of mine) await enterRift(battle, r.unit);
}

const boosts = (battle: any, unit: Entity): boolean =>
  teamUnits(battle, unit.teamId).some(m => isHimiko(m) && !passiveSuppressed(m));

/** Runs `act` with the time rift damage bonus on `unit`. */
async function withRiftBonus(battle: any, unit: Entity, act: () => Promise<void>): Promise<void> {
  if (unit.hasStatus(RIFT_ID) || !boosts(battle, unit)) return act();
  const st = unit.addStatus(riftDef(), unit.id, 1, PERSIST, [{ prop: "dmgDealtB", value: HIMIKO.riftBonus, mode: "FIXED" }], 1);
  try { await act(); } finally { unit.expireStatus(st); }
}

/** Damage kept back since her last turn: HP loss that cannot defeat her. */
function settleDelay(battle: any, h: Entity): void {
  const amount = delayedDamage(h);
  setNote(h, N_DELAY, null);
  if (!(amount > 0) || !h.alive) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: h.id, skill: RIFT_SKILL, target: h.id, effect: "延迟伤害结算", amount: GameMath.display(amount) });
  battle.lose(h, Math.min(amount, Math.max(0, h.hp - 1)));
}

const wrapped = new WeakSet<object>();

/**
 * Turn rules of this battle: Radiance turns its bearer's turn into a time rift, Himiko's delayed damage is settled before
 * her turn starts, and a unit in a Time Seam does nothing outside its own turn. An out-of-turn action without a forced
 * skill is a time rift (Himiko's, or Odokuro's own one): it gets the damage bonus.
 */
function wrapTurns(battle: any): void {
  if (wrapped.has(battle)) return;
  wrapped.add(battle);
  const runTurn = battle.runTurn.bind(battle);
  const runPseudoTurn = battle.runPseudoTurn.bind(battle);
  const counterAttack = battle.counterAttack.bind(battle);
  battle.runTurn = async (actor: Entity, type: TurnType): Promise<void> => {
    if (bettingActive() && actor.alive && isRealTurn(type)) {
      if (radianceOn(actor) > 0) {
        spendRadiance(battle, actor, "携带者回合开始前：此回合转化为时之隙");
        return enterRift(battle, actor);
      }
      if (isHimiko(actor)) settleDelay(battle, actor);
    }
    return runTurn(actor, type);
  };
  battle.runPseudoTurn = async (actor: Entity, type?: TurnType, forced?: any): Promise<void> => {
    if (bettingActive() && actor.hasStatus(SEAM_ID)) {
      battle.trace.push({ t: "ACTION_PREVENTED", actor: actor.id, by: [SEAM_ID] });
      return;
    }
    if (!bettingActive() || forced !== undefined) return runPseudoTurn(actor, type, forced);
    return withRiftBonus(battle, actor, () => runPseudoTurn(actor, type, forced));
  };
  battle.counterAttack = async (defender: Entity, attackerId: number): Promise<boolean> =>
    bettingActive() && defender?.hasStatus(SEAM_ID) ? false : counterAttack(defender, attackerId);
}

// ───────────────────────── skills ─────────────────────────

/** Himikos casting the free 日耀时辉 of an ended Time Seam. */
const freeCasting = new WeakSet<Entity>();

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "583_03") return null;
  return {
    kind: "HIMIKO583_SUN",
    run: async (battle, h, hurt) => {
      const ratio = HIMIKO.ratio * (freeCasting.has(h) ? HIMIKO.freeFactor : 1);
      hurt.push(...targetableFoes(battle, h));
      await withEnemiesSuppressed(battle, h, { soul: true, passive: false }, async () => {
        for (let n = 1; n <= HIMIKO.hits && h.alive; n++) {
          await battle.withinResolution({ id: "HIT:" + (x.name ?? SUN_SKILL) + "#" + n, type: "HIT" }, async () => {
            for (const v of targetableFoes(battle, h)) await battle.damage(h, v, h.prop("atk") * ratio, DamageType.NORMAL, 1, null);
          });
        }
      });
    },
  };
}

async function castRift(battle: any, h: Entity, dst: Entity): Promise<void> {
  if (dst.teamId !== h.teamId) {
    const turns = HIMIKO.seamTurns + (inOwnTurn(battle, dst) ? 1 : 0);
    await applyContested(battle, h, dst, seamDef(), null, turns, [], { skill: RIFT_SKILL, ref: "58324_1" });
    return;
  }
  const isSelf = dst.id === h.id;
  if (isSelf) setNote(h, N_CAST, ownTurns(h));
  giveRadiance(battle, h, dst, isSelf ? HIMIKO.radianceSelf : HIMIKO.radianceAlly);
  queueRift(battle, h, dst);
}

/** 日耀时辉 was cast: the Radiance bearer uses 1 stack and enters a time rift. */
function afterSun(battle: any, h: Entity): void {
  const bearer = bearerOf(battle, h.teamId);
  if (!bearer) return;
  spendRadiance(battle, bearer, "卑弥呼释放「日耀时辉」：进入时之隙");
  queueRift(battle, h, bearer);
}

async function afterCast(battle: any, h: Entity, x: any, dst?: Entity): Promise<boolean> {
  if (!bettingActive() || (x?.id !== "583_02" && x?.id !== "583_03") || !isHimiko(h)) return false;
  if (x.id === "583_03") afterSun(battle, h);
  else if (dst && !isSecond(h)) await castRift(battle, h, dst);
  return true;
}

/** L3: a Time Seam left a living enemy. */
async function onSeamGone(battle: any, h: Entity, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.entity;
  if (ctx?.status !== SEAM_ID || !v?.alive || v.teamId === h.teamId || !h.alive || freeCasting.has(h)) return;
  const target = targetableFoes(battle, h)[0];
  if (!target) return;
  freeCasting.add(h);
  try {
    await battle.runPseudoTurn(h, TurnType.PSEUDO_TURN, { skill: skillById(h, "583_03"), target, free: true });
  } finally { freeCasting.delete(h); }
}

/** 40% of the damage she takes waits for her next turn. */
function delayDamage(battle: any, h: Entity, ctx: any): void {
  const res = ctx?.result;
  if (ctx?.input?.target?.id !== h.id || !(res?.final > 0)) return;
  const moved = res.final * HIMIKO.delay;
  res.final -= moved;
  setNote(h, N_DELAY, delayedDamage(h) + moved);
  battle.trace.push({ t: "PASSIVE_PROC", actor: h.id, skill: RIFT_SKILL, target: h.id, effect: "延迟40%伤害", amount: GameMath.display(moved) });
}

// ───────────────────────── AI ─────────────────────────

function gate(_battle: any, h: Entity, sk: any): string | null {
  if (!bettingActive() || (sk?.ir ?? sk)?.id !== "583_02" || !isHimiko(h)) return null;
  if (isSecond(h)) return "UNIQUE_EFFECT";
  const last = noteValue(h, N_CAST);
  return last !== null && ownTurns(h) - Number(last) <= HIMIKO.cooldown ? "COOLDOWN" : null;
}

function ruleSkill(battle: any, h: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isHimiko(h)) return null;
  const isHeld = bearerOf(battle, h.teamId) !== null;
  const sk = skillById(h, isHeld ? "583_03" : "583_02"), cost = costOf(sk);
  if (!gate(battle, h, sk) && (!(cost > 0) || battle.teams[h.teamId].orbs.canPay(cost)))
    return { skill: sk, rule: isHeld ? "卑弥呼: 友方有时之辉 → 日耀时辉 (KB AI)" : "卑弥呼: 友方没有时之辉 → 溯回时隙 (KB AI)" };
  const basic = skillById(h, "583_01");
  return basic ? { skill: basic, rule: "卑弥呼: 鬼火不足或溯回时隙冷却 → 时汐之晷" } : null;
}

function target(h: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "583_02" || !isHimiko(h)) return null;
  // The candidate list of an ally skill leaves the caster out.
  const pool = [h, ...cands.filter(v => v.id !== h.id)].filter(v => v.alive && v.teamId === h.teamId && !isSummonUnit(v));
  const top = highest(pool, atkForTargeting);
  return top ? { target: top, rule: "卑弥呼: 优先选择攻击高的友方单位 (KB)" } : null;
}

// ───────────────────────── installation ─────────────────────────

function installShared(battle: any): void {
  installTurnTracker(battle);
  wrapTurns(battle);
  if (!battle.bus.hasHandler("betting:583:rifts")) {
    battle.bus.register({ id: "betting:583:rifts", ownerId: 0, code: EV.ACTION_END, range: "ALL", priority: LAST, passive: false,
      fn: async (ctx: any) => { if (ctx?.actor) await playRifts(battle, ctx.actor.id); } });
  }
  ensureGlobalHandler(battle, "betting:583:bearer-death", EV.DEATH, (ctx: any) => {
    const v: Entity | undefined = ctx?.target;
    if (v?.dead && radianceOn(v) > 0) setRadiance(v, 0, sourceOf(v));
  });
}

function installHimiko(battle: any, h: Entity): void {
  const id = (what: string) => "betting:583:" + what + ":" + h.id;
  registerOwnerHandler(battle, id("start"), h.id, EV.BATTLE_START, () => {
    const top = highest(teamUnits(battle, h.teamId), e => Number(e.base.atk ?? 0));
    if (top) giveRadiance(battle, h, top, 1);
  });
  registerOwnerHandler(battle, id("delay"), h.id, EV.DAMAGE, ctx => delayDamage(battle, h, ctx), "ALL");
  registerOwnerHandler(battle, id("turns"), h.id, EV.TURN_START, (ctx: any) => {
    if (isRealTurn(ctx?.type)) setNote(h, N_TURNS, ownTurns(h) + 1);
  }, "SELF", { passive: false });
  for (const code of [EV.STATUS_EXPIRE, EV.STATUS_REMOVE])
    registerOwnerHandler(battle, id("seam:" + code), h.id, code, ctx => onSeamGone(battle, h, ctx), "ALL", { passive: false });
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const teams = new Set<number>();
  for (const h of entities.filter(isHimiko)) {
    if (teams.has(h.teamId)) {
      setNote(h, N_SECOND, 1);
      out.push({ entityId: h.id, mechanic: "日耀时辉 only (溯回时隙: tips_11, another Himiko of the team runs it)" });
      continue;
    }
    teams.add(h.teamId);
    seamDef(); radianceDef(); riftDef();
    installShared(battle);
    installHimiko(battle, h);
    out.push({ entityId: h.id, mechanic: "溯回时隙 (40% damage delayed, time rift + Time Radiance on allies, Time Seam on enemies, +40% damage in a rift) · 日耀时辉 2 x 120% to all, souls ignored, free at -30% when a Time Seam ends" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "583_02": { note: "溯回时隙: the KB AI aims it at an ally; Time Radiance, Time Seam and the time rift are run by betting-himiko583.ts", patch: { targeting: ["友方目标"], statusRefConditionOnly: [0, 1, 2] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  gate,
  target,
  install,
};
