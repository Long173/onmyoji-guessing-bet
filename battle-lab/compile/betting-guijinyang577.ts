// compile/betting-guijinyang577.ts — pool kit: 鬼金羊 Guijinyang (577), MAX (betting) mode only.
//
// Sources: data/kb/shikigami.json 577_01..577_03 (+ upgrade lines), buffs 5771_1 长星锁 / 5772_1 宿影阵, tips_11 唯一效果 /
// tips_14 庇护 / tips_26 泛鬼火 (= onibi + Wish Power + Righteous Flame); data/kb/ai.json; vdlonmyoji hero 577 (same text,
// no awakened lines, no sub-skill page for 『鬼宿奇惊·谜夜』). Max level, every upgrade line active.
//
//   金羊奇袭 (577_01, 0)       · 125% ATK (compiled, kept).
//   宿影暗渡 (577_02, passive) · one per side; sealed by passive suppression. Every point of 泛鬼火 the enemies lose (paid,
//        deducted or stolen) => +1 宿影阵 (cap 8, L3; 先机: 5 at battle start, L2). At the cap: 1 庇护 (L5: blocks every
//        control / banish of one action), all stacks removed, the skill is cast at once; leftover points count on.
//        Cast: up to 2 泛鬼火 of his own side are deducted and as many onibi restored; 1 onibi stolen from the enemies (L4;
//        that loss gives him a stack too).
//   鬼宿奇惊·长星 (577_03, 3)  · every enemy: effect hit -30% for 1 of its turns; the target: 75% base chance (L4) of
//        长星锁: DEF -100 (L3), at most one enemy; when the bearer reaches the end of the action bar the mark is removed
//        and 『谜夜』 makes it skip that turn. L5: the next turn of another non-summon ally costs 3 onibi less.
//   AI (KB): 577_03 whenever affordable, highest HP enemy first (compiled, kept). 宿影暗渡 is never picked by hand.
//
// Readings (unverified):
//   · 『谜夜』 does nothing but the turn skip (no other text found). A skipped turn still runs its start / end effects, the
//     onibi gauge and the status counters (same as Yato's skipped turns).
//   · The effect-hit debuff has no written chance: contested by effect RES like every enemy debuff.
//   · Righteous Flame that replaces onibi is no loss. Onibi cut off by Yato's lower cap is not counted.
//   · Own-side deduction order: Righteous Flame, onibi, Wish Power.
//   · 庇护 does not stack above 1 and has no turn limit. A new 长星锁 replaces the one on another enemy; the same bearer
//     is left as it is. A dead or controlled Guijinyang cannot trigger the mark (control: user
//     ruling 2026-12-24); it stays and goes off at a later turn of the bearer.
//   · The -3 onibi applies to every skill of that one turn, is kept until such a turn comes, and does not stack.
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import {
  PERSIST, applyContested, bettingActive, controlsOn, drainOrbs, ensureGlobalHandler, entityById, gainOrbs, hasSkill, isSummonUnit,
  markDef, noteValue, passiveSuppressed, registerOwnerHandler, setNote, setStackedStatus, stacksOn, targetableFoes,
} from "./betting-shared.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";

export const GUIJINYANG = Object.freeze({
  startStacks: 5, stackCap: 8, ownDeduct: 2, steal: 1,
  efhDown: -0.3, efhTurns: 1, chainChance: 0.75, chainDef: -100, costCut: 3,
});
export const CHAIN_ID = "5771_1", ARRAY_ID = "5772_1", SHELTER_ID = "577_shelter";
export const EFH_ID = "577_efh", SKIP_ID = "577_skip", RELIEF_ID = "577_relief";
const N_RELIEF = "577:relief:";
const S2_NAME = "宿影暗渡", S3_NAME = "鬼宿奇惊·长星", MYSTERY_NAME = "鬼宿奇惊·谜夜";

const arrayDef = () => markDef({ id: ARRAY_ID, name: "宿影阵", category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】上限8层，达到上限时，移除所有层数并立刻施放1次『宿影暗渡』。（betting: 577 L3）" }, StatusBook);
const chainDef = () => markDef({ id: CHAIN_ID, name: "长星锁", category: StatusCategory.DEBUFF_MARK,
  desc: "【减益、印记】携带者到达行动条底端时，鬼金羊移除印记并施放『鬼宿奇惊·谜夜』，使其跳过回合。防御降低100点。（betting: 577 L3）" }, StatusBook);
const efhDef = () => markDef({ id: EFH_ID, name: "长星锁·效果命中降低", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "鬼宿奇惊·长星：效果命中降低30%。" }, StatusBook);
const skipDef = () => markDef({ id: SKIP_ID, name: "谜夜·跳过回合", category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  preventsAction: true, desc: "鬼宿奇惊·谜夜：跳过本回合。" }, StatusBook);
const reliefDef = () => markDef({ id: RELIEF_ID, name: "长星·鬼火消耗减少", category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  desc: "鬼宿奇惊·长星 L5：本回合消耗鬼火减少3点。" }, StatusBook);
const shelterDef = () => markDef({ id: SHELTER_ID, name: "庇护", category: StatusCategory.BUFF_MARK,
  immuneTo: ["CONTROL", "BANISH"], consumeOnImmune: true, desc: "可抵挡单次技能当中的所有控制效果和放逐（betting: 抵挡后于该行动结束时移除）。" }, StatusBook);

export const isGuijinyang = (e: Entity): boolean => !isSummonUnit(e) && hasSkill(e, "577_02") && hasSkill(e, "577_03");
export const arrayStacks = (e: Entity): number => stacksOn(e, ARRAY_ID, e.id);

function traceApply(battle: any, src: Entity, dst: Entity, def: { id: string; name: string; category: string }, duration: number, skill: string, extra: object = {}): void {
  battle.trace.push({ t: "STATUS_APPLY", src: src.id, dst: dst.id, status: def.id, name: def.name, category: def.category, duration, ref: def.id, known: true, skill, ...extra });
}
function dropStatus(battle: any, e: Entity, id: string, by: string, src: Entity, skill: string, sourceId: number | null = null): boolean {
  const st = e.statuses.find(s => s.def.id === id && (sourceId === null || s.sourceId === sourceId));
  if (!st || !e.expireStatus(st)) return false;
  battle.trace.push({ t: "STATUS_REMOVE", id: e.id, status: id, name: st.def.name, by, src: src.id, skill });
  return true;
}

// ───────────────────────── 宿影暗渡 ─────────────────────────

/** The Guijinyang of `teamId` whose passive works right now (唯一效果: one per side). */
const activeUnit = (battle: any, teamId: number): Entity | null =>
  (battle.teams[teamId].members as Entity[]).find(e => e.alive && isGuijinyang(e) && !passiveSuppressed(e)) ?? null;

function grantShelter(battle: any, g: Entity): void {
  for (const st of g.statuses.filter(s => s.def.id === SHELTER_ID)) g.expireStatus(st);
  const def = shelterDef();
  g.addStatus(def, g.id, 1, PERSIST, [], 1);
  traceApply(battle, g, g, def, PERSIST, S2_NAME, { reason: "STACK_CAP" });
}

/** Deducts up to `n` 泛鬼火 of g's own side (Righteous Flame, onibi, Wish Power) and returns the amount. */
function deductOwn(battle: any, g: Entity, n: number): number {
  const pool = battle.teams[g.teamId].orbs;
  const takeField = (field: "righteousFire" | "willpower", max: number): number => {
    const before = Number(pool[field] ?? 0);
    const take = Math.min(max, before);
    if (!(take > 0)) return 0;
    pool[field] = before - take;
    battle.trace.push({ t: "ORB_DRAIN", team: g.teamId, src: g.id, skill: S2_NAME, kind: field, before, after: before - take });
    return take;
  };
  const flame = takeField("righteousFire", n);
  const orbs = drainOrbs(battle, g, g.teamId, n - flame, S2_NAME);
  return flame + orbs + takeField("willpower", n - flame - orbs);
}

/** Cast part of 宿影暗渡. */
export function castSleight(battle: any, g: Entity): void {
  const own = deductOwn(battle, g, GUIJINYANG.ownDeduct);
  if (own > 0) gainOrbs(battle, g, g.teamId, own, S2_NAME);
  const stolen = drainOrbs(battle, g, 1 - g.teamId, GUIJINYANG.steal, S2_NAME);
  if (stolen > 0) gainOrbs(battle, g, g.teamId, stolen, S2_NAME);
}

const pendingStacks = new WeakMap<Entity, number>();
/** +n 宿影阵; each time the cap is reached the skill is cast. Points gained during that cast are queued, not nested. */
export function addArray(battle: any, g: Entity, n: number, reason: string): void {
  const busy = pendingStacks.has(g);
  pendingStacks.set(g, (pendingStacks.get(g) ?? 0) + n);
  if (busy) return;
  try {
    for (let left = pendingStacks.get(g)!; left > 0 && g.alive; left = pendingStacks.get(g)!) {
      const before = arrayStacks(g);
      const add = Math.min(left, GUIJINYANG.stackCap - before);
      pendingStacks.set(g, left - add);
      const now = setStackedStatus(g, arrayDef(), before + add, GUIJINYANG.stackCap, g.id, []);
      traceApply(battle, g, g, arrayDef(), PERSIST, S2_NAME, { stacks: now, threshold: GUIJINYANG.stackCap, reason });
      if (now < GUIJINYANG.stackCap) continue;
      grantShelter(battle, g);
      dropStatus(battle, g, ARRAY_ID, "CONSUMED", g, S2_NAME);
      battle.trace.push({ t: "SUBCAST", actor: g.id, ref: "577_02", skill: S2_NAME, target: null, clause: "宿影阵达到上限：移除所有层数并立刻施放『宿影暗渡』" });
      castSleight(battle, g);
    }
  } finally { pendingStacks.delete(g); }
}

/**
 * Reports every 泛鬼火 loss of a team's pool to the enemy Guijinyang, once a payment is complete. Onibi are measured
 * around pay(); Wish Power / Righteous Flame are also written directly by their kits, so those two fields are watched.
 * (Onibi turned into Righteous Flame bypasses pay(): not a loss.) Works inside or outside the other kits' pay() wrappers.
 */
const watched = new WeakSet<object>();
function watchPool(battle: any, teamId: number): void {
  const pool = battle.teams[teamId].orbs;
  if (watched.has(pool)) return;
  watched.add(pool);
  let depth = 0, lost = 0;
  const flush = (): void => {
    if (depth > 0 || !(lost > 0)) return;
    const n = lost;
    lost = 0;
    const g = activeUnit(battle, 1 - teamId);
    if (g) addArray(battle, g, n, "ENEMY_ORB_LOSS");
  };
  const pay0 = pool.pay.bind(pool);
  pool.pay = (...args: any[]) => {
    const before = pool.orb;
    depth++;
    try { return pay0(...args); } finally {
      depth--;
      lost += Math.max(0, before - pool.orb);
      flush();
    }
  };
  for (const field of ["willpower", "righteousFire"]) {
    let value = Number(pool[field] ?? 0);
    Object.defineProperty(pool, field, {
      enumerable: true, configurable: true, get: () => value,
      set: (next: number) => {
        lost += Math.max(0, value - next);
        value = next;
        flush();
      },
    });
  }
}

// ───────────────────────── 鬼宿奇惊·长星 ─────────────────────────

async function castStar(battle: any, g: Entity, target: Entity | undefined): Promise<void> {
  for (const foe of targetableFoes(battle, g)) {
    // Refresh: a second application of the same source would add its effect twice.
    const old = foe.statuses.find(s => s.def.id === EFH_ID && s.sourceId === g.id);
    await applyContested(battle, g, foe, efhDef(), null, GUIJINYANG.efhTurns, old ? [] : [{ prop: "efh", value: GUIJINYANG.efhDown, mode: "FIXED" }], { skill: S3_NAME });
  }
  if (target?.alive && target.teamId !== g.teamId && !target.statuses.some(s => s.def.id === CHAIN_ID && s.sourceId === g.id)) {
    const landed = await applyContested(battle, g, target, chainDef(), GUIJINYANG.chainChance, PERSIST,
      [{ prop: "def", value: GUIJINYANG.chainDef, mode: "FIXED" }], { skill: S3_NAME });
    if (landed) {
      for (const e of battle.allEntities() as Entity[]) if (e.id !== target.id) dropStatus(battle, e, CHAIN_ID, "REPLACED", g, S3_NAME, g.id);
    }
  }
  setNote(g, N_RELIEF, 1);
}

/** The bearer reached the end of the action bar: the mark goes, 『谜夜』 makes it skip this turn. */
function triggerChain(battle: any, bearer: Entity): void {
  for (const st of bearer.statuses.filter(s => s.def.id === CHAIN_ID && s.sourceId !== bearer.id)) {
    const g = entityById(battle, st.sourceId);
    // 『谜夜』 is his cast: while he is controlled the mark stays and the bearer acts normally.
    if (!g?.alive || controlsOn(g).length || isActionPrevented(g.statusDefs())) continue;
    dropStatus(battle, bearer, CHAIN_ID, "TRIGGERED", g, MYSTERY_NAME, g.id);
    battle.trace.push({ t: "SUBCAST", actor: g.id, ref: "577_03", skill: MYSTERY_NAME, target: bearer.id, clause: "长星锁：携带者到达行动条底端，跳过回合" });
    bearer.addStatus(skipDef(), g.id, 1, 1, [], 1);
    traceApply(battle, g, bearer, skipDef(), 1, MYSTERY_NAME);
  }
}

/** L5: the first turn of another non-summon ally after the cast costs 3 onibi less. */
function giveRelief(battle: any, actor: Entity): void {
  if (isSummonUnit(actor)) return;
  for (const g of battle.teams[actor.teamId].members as Entity[]) {
    if (g.id === actor.id || noteValue(g, N_RELIEF) === null) continue;
    setNote(g, N_RELIEF, null);
    actor.addStatus(reliefDef(), g.id, 1, 1, [], 1);
    traceApply(battle, g, actor, reliefDef(), 1, S3_NAME);
  }
}

// ───────────────────────── hooks ─────────────────────────

async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || !isGuijinyang(self)) return false;
  if (x?.id === "577_02") { castSleight(battle, self); return true; }
  if (x?.id === "577_03") { await castStar(battle, self, target); return true; }
  return false;
}

function cost(_battle: any, self: Entity, _sk: any, base: number): number {
  if (!bettingActive() || !(base > 0) || !self?.statuses?.some(s => s.def.id === RELIEF_ID)) return base;
  return Math.max(0, base - GUIJINYANG.costCut);
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isGuijinyang);
  if (!units.length) return [];
  ensureGlobalHandler(battle, "betting:577:turn-start", EV.TURN_START, (ctx: any) => {
    const actor: Entity | undefined = ctx?.actor;
    if (!actor?.alive) return;
    if (ctx.type === "NORMAL") triggerChain(battle, actor);
    giveRelief(battle, actor);
  });
  ensureGlobalHandler(battle, "betting:577:shelter", EV.ACTION_END, () => {
    for (const g of units) {
      const st = g.statuses.find(s => s.def.id === SHELTER_ID);
      if (st && !(st.stacks > 0)) dropStatus(battle, g, SHELTER_ID, "CONSUMED", g, S2_NAME);
    }
  });
  return units.map(g => {
    watchPool(battle, 1 - g.teamId);
    registerOwnerHandler(battle, "betting:577:upper-hand:" + g.id, g.id, EV.BATTLE_START, () => {
      if (activeUnit(battle, g.teamId) === g) addArray(battle, g, GUIJINYANG.startStacks, "UPPER_HAND");
    }, "SELF", { passive: false });
    return { entityId: g.id, mechanic: "宿影阵 (+1 per enemy 泛鬼火 lost, cap 8, 先机 5 ⇒ 庇护 + 宿影暗渡: own 2 cycled, 1 stolen) · 长星: 效果命中 −30%, 长星锁 75% (DEF −100, skipped turn) · next ally turn −3 onibi" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "577_02": { note: "宿影暗渡: 宿影阵, 庇护 and the cast are run by betting-guijinyang577.ts", patch: { statusRefConditionOnly: [0] } },
    "577_03": { note: "鬼宿奇惊·长星: 长星锁, the effect-hit debuff and the L5 onibi cut are run by betting-guijinyang577.ts", patch: { statusRefConditionOnly: [0] } },
  }),
  cost,
  afterCast,
  install,
};
