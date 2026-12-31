// compile/betting-glorious-takiyasha584.ts — 时曜泷夜叉姬 (SP 584, Global "Glorious Takiyashahime") at max skill level.
// MAX (betting) mode only. Not the SSR 338 (betting-takiyashahime.ts).
//
// Sources: data/kb/shikigami.json 584_01..03, buff 5842_1 回溯, glossary 11 唯一效果 / 15 维持 / 5832 时之隙 / 5843 时寂之刻,
// data/kb/ai.json row 584; vdlonmyoji hero 584, the onmyojicltl page and wiki.biligame.com say the same (no awakened line).
// Before this module 曜时之旅 did nothing but was cast every turn (its KB condition was always true), aimed at an enemy: the
// unit never attacked. No Rewind, no time rift, no Silent Moment.
//   岁痕之断 (584_01) · 125% ATK (L5, compiled ratio), kept.
//   曜时之旅 (584_02, 0 onibi, unique effect: one per side) · Rewind (max 3): 3 stacks at battle start (L5) and per cast. 1 stack is
//        used per 25% max HP lost in total. Each stack used: -25% damage taken (L2), +25 SPD (L3), up to 3 times, until the end
//        of the next own turn. Every 3 stacks used: all HP recovered. At 3 stacks: immune to control effects and banishment
//        (L4). [Cast] also enters a time rift: an out-of-turn action (chosen by the AI, onibi paid, not a turn).
//   烬时之斩 (584_03, 3 onibi) · 3 x 82% on the target, then 1 Rewind is used for 12% / 24% / 186% (L4) on every enemy. In a
//        time rift: +45% damage (L3) and everybody else, allies too, is in Silent Moment (L5): cannot be dispelled, cannot act,
//        deals no damage, souls do not work.
//   AI (KB rows, hand-written) · own turn: 曜时之旅, then 烬时之斩 in the rift it opens; onibi-short: 岁痕之断. 烬时之斩 aims at the
//        highest HP, 岁痕之断 below 20% HP first (compiled target rows, kept).
// Any time rift counts, also one given by Himiko 583. Himiko's +40% comes from betting-himiko583.ts, which boosts every
// ACTION_ONLY action of an ally; it multiplies with the +45%.
// Readings (unverified):
//   · "期间" = while 烬时之斩 is cast: Silent Moment starts with its first hit and ends with that rift action. It never costs
//     anybody a turn; it stops counterattacks, assists, reactive damage and soul triggers. Not a control effect (glossary 27
//     lists it apart), so nothing resists it.
//   · The rift is played at the end of the action that cast 曜时之旅, before the turn ends (as Himiko's). It is an out-of-turn
//     action (glossary 5832), so onibi paid in it is not "spent in the turn" (Kisei 303 still takes a stone).
//   · HP lost = damage that reached the HP (not shields) and HP loss. A lethal hit still defeats: no text prevents it. A 25% step
//     reached without a stack is spent for nothing.
//   · The three damage reductions add up (75%), like the per-stack reductions of the other kits.
//   · Without a Rewind stack 烬时之斩 stops after the 3 single hits ("消耗1层…再攻击"). If its target falls early the rest of the 3
//     hits is lost, the all-enemy part still comes.
//   · Sealing (压制) stops the HP-loss rule and the battle start; stacks already there keep their immunity.
//   · A second copy on the same side has no 曜时之旅 at all: 烬时之斩 on its own turn, single hits only.
// Not modelled: the extra 曜时之旅 of the third used stack (against monsters only).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, markDef, noteValue, PERSIST, registerOwnerHandler, setNote, setStackedStatus,
  skillById, stacksOn, targetableFoes,
} from "./betting-shared.ts";

export const GLORIOUS = Object.freeze({
  cap: 3, step: 0.25, cut: 0.25, spd: 25, healEvery: 3,
  singleHits: 3, singleRatio: 0.82, allRatios: Object.freeze([0.12, 0.24, 1.86]), riftBonus: 0.45,
});
export const REWIND_ID = "bet:5842_1", WARD_ID = "bet:584_ward", GUARD_ID = "bet:584_guard", SILENT_ID = "bet:5843";
const JOURNEY = "曜时之旅", SLASH = "烬时之斩", REWIND = "回溯", SILENT = "时寂之刻";
const N_LOST = "584:lost=", N_USED = "584:used=", N_TURNS = "584:turns=", N_BORN = "584:born=";
/** Before / after every other handler of the same event. */
const FIRST = 1000, LAST = -1000;

const rewindDef = () => markDef({ id: REWIND_ID, name: REWIND, category: StatusCategory.COMMON_MARK,
  desc: "【通用、状态】至多3层。每累计消耗3层，遁入时空长河，恢复全部生命。" }, StatusBook);
const wardDef = () => markDef({ id: WARD_ID, name: "回溯·免控", category: StatusCategory.COMMON_MARK, immuneTo: ["CONTROL", "BANISH"],
  desc: "回溯满3层时，免疫控制效果和放逐。" }, StatusBook);
const guardDef = () => markDef({ id: GUARD_ID, name: "回溯·减伤", category: StatusCategory.COMMON_MARK,
  desc: "每消耗1层回溯，受到的伤害减少25%，速度提升25点，至多叠加3层，维持1个回合。" }, StatusBook);
// Neutral category: a DEBUFF that prevents actions would count as a control effect.
const silentDef = () => markDef({ id: SILENT_ID, name: SILENT, category: StatusCategory.COMMON_MARK, preventsAction: true, suppressSoul: true,
  desc: "落入凝滞的时间中。无法被驱散，无法动作，无法造成伤害，所佩戴的御魂失效。" }, StatusBook);

export const isGlorious = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "584_02") && !!skillById(e, "584_03");
export const rewind = (e: Entity): number => stacksOn(e, REWIND_ID, e.id);
export const guard = (e: Entity): number => stacksOn(e, GUARD_ID, e.id);

const num = (e: Entity, note: string): number => Number(noteValue(e, note) ?? 0);
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;
/** Unique effect: only the first copy of a side has a working 曜时之旅. */
const isLead = (battle: any, e: Entity): boolean => (battle.teams[e.teamId].members as Entity[]).find(isGlorious)?.id === e.id;

// ───────────────────────── Rewind ─────────────────────────

function setRewind(e: Entity, n: number): void {
  const isFull = setStackedStatus(e, rewindDef(), n, GLORIOUS.cap, e.id, []) === GLORIOUS.cap;
  setStackedStatus(e, wardDef(), isFull ? 1 : 0, 1, e.id, []);
}

const setGuard = (e: Entity, n: number): number => setStackedStatus(e, guardDef(), n, GLORIOUS.cap, e.id, [
  { prop: "dmgTakenD", value: -GLORIOUS.cut, mode: "FIXED" }, { prop: "spd", value: GLORIOUS.spd, mode: "FIXED" },
]);

function fillRewind(battle: any, e: Entity, reason: string): void {
  setRewind(e, GLORIOUS.cap);
  battle.trace.push({ t: "STATUS_APPLY", src: e.id, dst: e.id, status: REWIND_ID, name: REWIND, category: StatusCategory.COMMON_MARK, duration: PERSIST, ref: "5842_1", known: true, tag: null, skill: JOURNEY, stacks: GLORIOUS.cap, reason });
}

/** Uses 1 stack; false = none left. */
async function useRewind(battle: any, e: Entity, reason: string): Promise<boolean> {
  const from = rewind(e);
  if (!e.alive || from === 0) return false;
  const used = num(e, N_USED) + 1;
  setNote(e, N_USED, used);
  setRewind(e, from - 1);
  setGuard(e, guard(e) + 1);
  setNote(e, N_BORN, num(e, N_TURNS));
  battle.trace.push({ t: "STACKS_CONSUMED", id: e.id, status: REWIND_ID, name: REWIND, from, to: from - 1, reason, skill: JOURNEY });
  if (used % GLORIOUS.healEvery === 0) {
    battle.trace.push({ t: "PASSIVE_PROC", actor: e.id, skill: REWIND, target: e.id, effect: "累计消耗3层：恢复全部生命" });
    await battle.heal(e, e, e.maxHp - e.hp, { recover: true });
  }
  return true;
}

/** HP really lost (damage behind shields, HP loss): 1 stack per 25% of the max HP in total. */
async function onHpLost(battle: any, e: Entity, amount: number): Promise<void> {
  if (!(amount > 0) || !e.alive || !(e.hp > 0)) return;
  const total = num(e, N_LOST) + amount / e.maxHp;
  const steps = Math.floor(total / GLORIOUS.step + 1e-9);
  setNote(e, N_LOST, Math.max(0, total - steps * GLORIOUS.step));
  for (let i = 0; i < steps; i++) if (!await useRewind(battle, e, "HP_LOST_25%")) return;
}

/** "维持1个回合": the bonus leaves at the end of the first own turn that began after the last stack was used. */
function onOwnTurnEnd(battle: any, e: Entity): void {
  if (guard(e) === 0 || num(e, N_TURNS) <= num(e, N_BORN)) return;
  setGuard(e, 0);
  battle.trace.push({ t: "STATUS_EXPIRE", id: e.id, status: GUARD_ID, name: "回溯·减伤" });
}

// ───────────────────────── time rift, Silent Moment ─────────────────────────

/** Units acting in a time rift right now, and units whose 曜时之旅 opens one at the end of the running action. */
const inRift = new WeakSet<Entity>(), opening = new WeakSet<Entity>();

function silenceOthers(battle: any, e: Entity): void {
  for (const v of battle.allEntities() as Entity[]) {
    if (v.id === e.id || !v.alive || v.hasStatus(SILENT_ID)) continue;
    v.addStatus(silentDef(), e.id, 1, PERSIST, [], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: e.id, dst: v.id, status: SILENT_ID, name: SILENT, category: StatusCategory.COMMON_MARK, duration: 1, ref: "5843", known: true, tag: null, skill: SLASH });
  }
}

function endSilence(battle: any, e: Entity): void {
  for (const v of battle.allEntities() as Entity[]) {
    for (const st of v.statuses.filter(s => s.def.id === SILENT_ID && s.sourceId === e.id)) {
      v.expireStatus(st);
      battle.trace.push({ t: "STATUS_EXPIRE", id: v.id, status: SILENT_ID, name: SILENT });
    }
  }
}

const wrapped = new WeakSet<object>();

/** An ACTION_ONLY action without a forced skill is a time rift (this unit's own one, or one given by Himiko). */
function wrapRifts(battle: any): void {
  if (wrapped.has(battle)) return;
  wrapped.add(battle);
  const runPseudoTurn = battle.runPseudoTurn.bind(battle);
  battle.runPseudoTurn = async (actor: Entity, type?: TurnType, forced?: any): Promise<void> => {
    if (!bettingActive() || type !== TurnType.ACTION_ONLY || forced !== undefined || !isGlorious(actor) || inRift.has(actor))
      return runPseudoTurn(actor, type, forced);
    inRift.add(actor);
    try { await runPseudoTurn(actor, type, forced); } finally {
      inRift.delete(actor);
      endSilence(battle, actor);
    }
  };
}

async function openRift(battle: any, e: Entity): Promise<void> {
  if (!opening.delete(e) || !e.alive || !targetableFoes(battle, e).length) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: e.id, skill: JOURNEY, target: e.id, effect: "进入时之隙" });
  await battle.runPseudoTurn(e, TurnType.ACTION_ONLY);
}

// ───────────────────────── skills ─────────────────────────

/** One hit of segment `seg` (ids as in the segmented damage loop, so "is this hit AoE" readers keep working). */
const strike = (battle: any, e: Entity, x: any, seg: number, hit: number, ratio: number, victims: readonly Entity[]): Promise<void> =>
  battle.withinResolution({ id: `HIT:${x.name ?? SLASH}#${seg}.${hit}`, type: "HIT" }, async () => {
    for (const v of victims) if (e.alive && v.alive) await battle.damage(e, v, e.prop("atk") * ratio, DamageType.NORMAL, 1, x.lifesteal ?? null);
  });

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "584_03") return null;
  return {
    kind: "GLORIOUS584_SLASH",
    run: async (battle, e, hurt, primary) => {
      const isRift = inRift.has(e), factor = isRift ? 1 + GLORIOUS.riftBonus : 1;
      if (isRift) silenceOthers(battle, e);
      if (primary && primary.teamId !== e.teamId) {
        hurt.push(primary);
        for (let n = 1; n <= GLORIOUS.singleHits && primary.alive && e.alive; n++) await strike(battle, e, x, 1, n, GLORIOUS.singleRatio * factor, [primary]);
      }
      if (!await useRewind(battle, e, SLASH)) return;
      for (const [i, ratio] of GLORIOUS.allRatios.entries()) {
        const foes = targetableFoes(battle, e);
        hurt.push(...foes.filter(v => !hurt.includes(v)));
        await strike(battle, e, x, i + 2, 1, ratio * factor, foes);
      }
    },
  };
}

function afterCast(battle: any, e: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== "584_02" || !isGlorious(e)) return false;
  if (!isLead(battle, e)) return true;
  fillRewind(battle, e, "CAST");
  opening.add(e);
  return true;
}

// ───────────────────────── AI ─────────────────────────

function gate(battle: any, e: Entity, sk: any): string | null {
  if (!bettingActive() || (sk?.ir ?? sk)?.id !== "584_02" || !isGlorious(e)) return null;
  if (!isLead(battle, e)) return "UNIQUE_EFFECT";
  return inRift.has(e) ? "IN_TIME_RIFT" : null;
}

function ruleSkill(battle: any, e: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isGlorious(e)) return null;
  const journey = skillById(e, "584_02"), slash = skillById(e, "584_03"), basic = skillById(e, "584_01");
  if (!gate(battle, e, journey)) return { skill: journey, rule: "时曜泷夜叉姬: 不处于时之隙行动时 → 先曜时之旅 (KB AI)" };
  const cost = costOf(slash);
  if (!(cost > 0) || battle.teams[e.teamId].orbs.canPay(cost)) return { skill: slash, rule: "时曜泷夜叉姬: 处于时之隙行动时 → 烬时之斩 (KB AI)" };
  return basic ? { skill: basic, rule: "时曜泷夜叉姬: 鬼火不足 → 岁痕之断" } : null;
}

// ───────────────────────── installation ─────────────────────────

function installShared(battle: any): void {
  wrapRifts(battle);
  const id = "betting:584:silence";
  if (battle.bus.hasHandler(id)) return;
  battle.bus.register({ id, ownerId: 0, code: EV.BEFORE_DAMAGE, range: "ALL", priority: FIRST, passive: false, fn: async (ctx: any) => {
    const src: Entity | undefined = ctx?.input?.source;
    if (!src?.hasStatus(SILENT_ID)) return;
    ctx.cancelled = true;
    battle.trace.push({ t: "DAMAGE_PREVENTED", src: src.id, dst: ctx.input.target?.id ?? null, by: SILENT_ID });
  } });
}

function installLead(battle: any, e: Entity): void {
  const id = (what: string) => "betting:584:" + what + ":" + e.id;
  /** Rules of the active skill and of the turn count: a passive seal does not stop them. */
  const own = (what: string, code: string, priority: number, fn: (ctx: any) => Promise<void> | void) => {
    if (battle.bus.hasHandler(id(what))) return;
    battle.bus.register({ id: id(what), ownerId: e.id, code, range: "SELF", priority, passive: false, fn: async (ctx: any) => { await fn(ctx); } });
  };
  own("turn", EV.TURN_START, FIRST, ctx => { if (isRealTurn(ctx?.type)) setNote(e, N_TURNS, num(e, N_TURNS) + 1); });
  own("turn-end", EV.TURN_END, LAST, ctx => { if (isRealTurn(ctx?.type)) onOwnTurnEnd(battle, e); });
  own("rift", EV.ACTION_END, LAST, () => openRift(battle, e));
  registerOwnerHandler(battle, id("start"), e.id, EV.BATTLE_START, () => fillRewind(battle, e, "BATTLE_START"));
  registerOwnerHandler(battle, id("damage"), e.id, EV.AFTER_DAMAGE, (ctx: any) =>
    ctx?.input?.target?.id === e.id ? onHpLost(battle, e, Number(ctx.result?.applied ?? 0)) : undefined, "ALL");
  registerOwnerHandler(battle, id("loss"), e.id, EV.HP_LOSS, (ctx: any) => onHpLost(battle, e, Number(ctx?.amount ?? 0)));
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isGlorious);
  if (!units.length) return [];
  rewindDef(); wardDef(); guardDef(); silentDef();
  installShared(battle);
  return units.map(e => {
    if (!isLead(battle, e)) return { entityId: e.id, mechanic: "烬时之斩 single hits only (曜时之旅: unique effect, another copy of the side runs it)" };
    installLead(battle, e);
    return { entityId: e.id, mechanic: "回溯 (3 at start / per cast, 1 used per 25% HP lost: -25% damage, +25 SPD; full HP per 3 used; control immunity at 3) · 曜时之旅 opens a time rift · 烬时之斩 3 x 82% + 12/24/186% to all, in a rift +45% and 时寂之刻 on everybody else" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "584_02": { note: "曜时之旅: a self cast (compiled: an enemy target and an inert 回溯); Rewind and the time rift are run by betting-glorious-takiyasha584.ts", patch: { targeting: ["自身"], statusRefConditionOnly: [0] } },
    "584_03": { note: "烬时之斩: [buff_5842_1] is a cost, not a gain; hits, cost, rift bonus and 时寂之刻 are run by betting-glorious-takiyasha584.ts", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  gate,
  install,
};
