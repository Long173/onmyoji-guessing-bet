// compile/betting-nura-rikuo294.ts — 奴良陆生 (SSR 294, Global "Nura Rikuo") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 294_01..294_03 (+ upgrade lines), buff 2942_1 畏, tips_10 邀战; data/kb/ai.json row 294;
// data/kb/duiyi.json ("技能随机。普攻追残线40%"); vdlonmyoji hero/294 (same text, no awakened line, no sub-skill).
// Before this module: 镜花水月 did nothing; 百鬼夜行 gave 畏 after its own hit, and that 畏 raised no damage;
// no Challenge on the basic attack; 百鬼夜行 always hit the first enemy.
//   弥弥切丸 (294_01) · 92% ATK (L4, compiled, kept), then 25% (L5) to Challenge (邀战) 1 or 2 random allies: each uses its
//        basic attack on the same enemy. Counters are basic attacks too, so they can also Challenge.
//   镜花水月 (294_02, passive, sealed by passive suppression) · when he takes damage or resists an effect: 35% for +1 畏 and,
//        when able to act, a counterattack on that enemy. At most one trigger per attack.
//   百鬼夜行 (294_03, 3 onibi) · +1 畏 first, then 150% ATK (L5) on the target (that 畏 already counts).
//   畏 (2942_1) [Buff, State] · +75% damage dealt per stack, max 4, every stack has its own 4 turns.
//   AI · KB skill rule compiled, kept (百鬼夜行 whenever affordable). Targets: 百鬼夜行 random (duel notes); 弥弥切丸 the lowest HP ratio when
//        an enemy is below 20% (KB row; user ruling 2026-12-24 over the duel note's 40%), else the compiled choice.
// Readings (unverified — listed in the coverage note):
//   · A multi-hit attack rolls 35% on every hit until one roll succeeds ("at most one trigger" = one success).
//   · "Takes damage" = direct damage of an enemy (absorbed hits too); indirect, reflected, soul and status-tick damage do not
//     count, as for the other counterattackers. Every resisted enemy effect counts, souls' effects included.
//   · While unable to act he still gains 畏. Counters never chain (Battle.counterAttack); hit by a counter or an assist he
//     can still gain 畏.
//   · 畏 counts his own turns (+1 when gained in his own turn). At 4 stacks a new one replaces the oldest.
//   · 畏 is one status: a dispel takes every stack. Stacks add up (+300% at 4).
//   · Challenge: 1 or 2 allies with equal odds; shikigami able to act, not himself; nobody follows once the target is dead.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, setStackedStatus, stacksOn, registerOwnerHandler, untargetableInBetting,
  noteValue, setNote, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";

export const RIKUO = Object.freeze({
  basicRatio: 92, ultRatio: 150, challenge: 0.25, challengeMax: 2, trigger: 0.35,
  fearDamage: 0.75, fearCap: 4, fearTurns: 4, lowHp: 0.2,
});
export const FEAR_ID = "2942_1";
const BASIC_ID = "294_01", PASSIVE_ID = "294_02", ULT_ID = "294_03";
const FEAR = "畏", PASSIVE = "镜花水月";
/** Turns left of every 畏 stack, oldest first ("5,4,2"). */
const N_FEAR = "rikuo294:fear=";
/** Event nodes that open an action: a counter or an assist nested in a turn is its own attack. */
const ACTION_NODES: ReadonlySet<string> = new Set(["TURN", TurnType.NEW_TURN, TurnType.PSEUDO_TURN, TurnType.ACTION_ONLY]);

const fearDef = () => markDef({ id: FEAR_ID, name: FEAR, category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】每层提升75%伤害。上限4层，每层持续4回合（各层独立计时）。" }, StatusBook);

export const isRikuo = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE_ID) && !!skillById(e, ULT_ID);
export const fearOf = (r: Entity): number => stacksOn(r, FEAR_ID, r.id);

// ───────────────────────── 畏 ─────────────────────────

/** Turns left per stack; follows the status when something else dispelled or reduced it. */
function fearTimers(r: Entity): number[] {
  const held = fearOf(r);
  if (held === 0) return [];
  return String(noteValue(r, N_FEAR) ?? "").split(",").filter(Boolean).map(Number).slice(-held);
}

function writeFear(r: Entity, timers: readonly number[]): void {
  setNote(r, N_FEAR, timers.length ? timers.join(",") : null);
  setStackedStatus(r, fearDef(), timers.length, RIKUO.fearCap, r.id,
    [{ prop: "dmgDealtB", value: RIKUO.fearDamage, mode: "FIXED" }], Math.max(0, ...timers));
}

export function gainFear(battle: any, r: Entity, skill: string): void {
  if (!r.alive || r.hpZero) return;
  const turns = RIKUO.fearTurns + (inOwnTurn(battle, r) ? 1 : 0);
  const timers = [...fearTimers(r), turns].slice(-RIKUO.fearCap);
  writeFear(r, timers);
  battle.trace.push({ t: "STATUS_APPLY", src: r.id, dst: r.id, status: FEAR_ID, name: FEAR, category: StatusCategory.BUFF_STATE,
    duration: turns, stacks: timers.length, ref: FEAR_ID, known: true, skill });
}

/** End of his own turn: stacks that ran out leave. The last ones leave with the status itself (engine tick). */
function tickFear(r: Entity): void {
  const before = fearTimers(r);
  if (!before.length) return;
  const left = before.map(n => n - 1).filter(n => n > 0);
  if (!left.length) { setNote(r, N_FEAR, null); return; }
  if (left.length < before.length) writeFear(r, left);
  else setNote(r, N_FEAR, left.join(","));
}

// ───────────────────────── 镜花水月 ─────────────────────────

const isDirectDamage = (ctx: any): boolean => {
  const type = ctx?.result?.type ?? ctx?.input?.type;
  const tag = String(ctx?.input?.skillTag ?? "");
  return type !== DamageType.INDIRECT && type !== DamageType.CONDUCTION && !tag.startsWith("soul:") && !tag.startsWith("reflect:")
    && !tag.startsWith(STATUS_TICK_TAG);
};

/** Id of the attack being resolved (the innermost running action). */
function attackKey(battle: any): string {
  const cur = battle.bus.currentEvent;
  const node = cur === null ? undefined : (battle.bus.ancestry(cur) as any[]).filter(n => ACTION_NODES.has(n.code)).at(-1);
  return battle.turn + ":" + (node?.seq ?? "none");
}

/** He was hit by / resisted `src`: 35% for 畏 and a counterattack, once per attack. */
async function mirror(battle: any, r: Entity, src: Entity | undefined, answered: Set<string>): Promise<void> {
  if (!bettingActive() || !src || src.teamId === r.teamId || !r.alive || r.hpZero) return;
  const key = attackKey(battle);
  if (answered.has(key)) return;
  battle.rng.expect("rikuo294_mirror");
  if (!battle.rng.testHit(RIKUO.trigger)) return;
  answered.add(key);
  battle.trace.push({ t: "PASSIVE_PROC", actor: r.id, skill: PASSIVE, target: src.id, effect: "35%概率：获得1层畏并反击" });
  gainFear(battle, r, PASSIVE);
  if (!untargetableInBetting(src)) await battle.counterAttack(r, src.id);   // checks "able to act" and the no-chain rule
}

// ───────────────────────── 弥弥切丸 / 百鬼夜行 ─────────────────────────

/** L5 of the basic attack: 25% to Challenge 1 or 2 random allies on the same enemy. */
async function challenge(battle: any, r: Entity, target: Entity | undefined, skill: string): Promise<void> {
  if (!r.alive || !target?.alive || target.teamId === r.teamId || untargetableInBetting(target)) return;
  battle.rng.expect("rikuo294_challenge");
  if (!battle.rng.testHit(RIKUO.challenge)) return;
  battle.rng.expect("rikuo294_challenge_count");
  const count = battle.rng.testHit(1 / RIKUO.challengeMax) ? 1 : RIKUO.challengeMax;
  const called = new Set<number>();
  for (let i = 0; i < count && target.alive; i++) {
    const pool = (battle.teams[r.teamId].members as Entity[]).filter(a =>
      a.alive && a.id !== r.id && !called.has(a.id) && !isSummonUnit(a) && !isActionPrevented(a.statusDefs()));
    if (!pool.length) return;
    battle.rng.expect("rikuo294_challenge_pick");
    const ally: Entity = battle.rng.pick(pool);
    called.add(ally.id);
    const basic = ally.skills.find((s: any) => Number(s.cost) === 0);
    if (!basic) continue;
    battle.trace.push({ t: "CHALLENGE", src: r.id, actor: ally.id, target: target.id, skill });
    await battle.runPseudoTurn(ally, TurnType.PSEUDO_TURN, { skill: basic, target });
  }
}

/** 百鬼夜行: 畏 first, then the hit. */
function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== ULT_ID) return null;
  return {
    kind: "RIKUO294_NIGHT_PARADE",
    run: async (battle, r, _hurt, primary) => {
      if (isRikuo(r)) gainFear(battle, r, x.name);
      if (!primary?.alive) return;
      const ratio = Number(x.damage?.[0]?.ratioMax ?? RIKUO.ultRatio) / 100;
      await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, () =>
        battle.damage(r, primary, r.prop("atk") * ratio, DamageType.NORMAL, 1, x.lifesteal ?? null));
    },
  };
}

async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || x?.id !== BASIC_ID || !isRikuo(self)) return false;
  await challenge(battle, self, target, x.name);
  return true;
}

// ───────────────────────── AI target / install ─────────────────────────

const battleOf = new WeakMap<Entity, any>();

/** Duel notes: 百鬼夜行 random; 弥弥切丸 finishes the lowest HP ratio below 40%. */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || (x?.id !== BASIC_ID && x?.id !== ULT_ID) || !isRikuo(self)) return null;
  const pool = cands.filter(v => v.alive && v.teamId !== self.teamId && !untargetableInBetting(v));
  if (!pool.length) return null;
  if (x.id === ULT_ID) {
    const battle = battleOf.get(self);
    if (!battle) return null;
    battle.rng.expect("rikuo294_target");
    return { target: battle.rng.pick(pool) ?? pool[0], rule: "奴良陆生: 百鬼夜行目标随机 (duiyi)" };
  }
  const ratio = (v: Entity): number => v.hp / Math.max(1, v.maxHp);
  const low = pool.filter(v => ratio(v) < RIKUO.lowHp);
  if (!low.length) return null;
  return { target: low.reduce((a, b) => (ratio(b) < ratio(a) ? b : a)), rule: "奴良陆生: 普攻追残血线40% (duiyi)" };
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isRikuo);
  if (units.length) installTurnTracker(battle);
  return units.map(r => {
    battleOf.set(r, battle);
    const answered = new Set<string>();
    registerOwnerHandler(battle, "betting:294:hit:" + r.id, r.id, EV.AFTER_DAMAGE, async (ctx: any) => {
      if (ctx?.input?.target?.id === r.id && Number(ctx.result?.final ?? 0) > 0 && isDirectDamage(ctx)) await mirror(battle, r, ctx.input.source, answered);
    }, "ALL");
    registerOwnerHandler(battle, "betting:294:resist:" + r.id, r.id, EV.RESIST, async (ctx: any) => {
      if (ctx?.target?.id === r.id) await mirror(battle, r, ctx.source, answered);
    }, "ALL");
    // The stacks run out by themselves: not sealed with his passive.
    registerOwnerHandler(battle, "betting:294:fear:" + r.id, r.id, EV.TURN_END, (ctx: any) => {
      if (ctx?.actor?.id === r.id) tickFear(r);
    }, "ALL", { passive: false });
    return { entityId: r.id, mechanic: "镜花水月 35% when hit / resisting: +1 畏 (+75% damage, max 4, 4 turns each) and a counterattack, once per attack · 弥弥切丸 25% to Challenge 1-2 allies · 百鬼夜行 +1 畏, then 150%, random target" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "294_02": { note: "镜花水月: 畏 and the counterattack are run by betting-nura-rikuo294.ts", patch: { statusRefConditionOnly: [0, 1], counter: null } },
    "294_03": { note: "百鬼夜行: 畏 is gained before the hit in betting-nura-rikuo294.ts (compiled: after it)", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  afterCast,
  target,
  install,
};
