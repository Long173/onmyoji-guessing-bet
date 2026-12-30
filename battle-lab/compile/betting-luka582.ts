// compile/betting-luka582.ts — 巡音流歌 (collab SSR 582, Global "Megurine Luka") at max skill level. MAX (betting) only.
//
// Sources: data/kb/shikigami.full.json 582_01..582_03 (+ upgrade lines), buffs 5821_1 和音 / 5822_1 共鸣之墙, tips_3 控制效果 /
// tips_11 唯一效果, KB AI row 582 ("3技能", no condition); vdlonmyoji hero data (same text, no awakened line).
// Before this module: the passive compiled to nothing, 律动巡游 dispelled every debuff (count 99) and its wall was an empty status.
//   管弦奏 (582_01) · 125% ATK (L5): compiled, kept.
//   和音回响 (582_02, passive, one per side, sealed by passive suppression) · every 3 debuffs / controls received by the
//        non-summon allies (herself included) => 1 Harmony, at most 5 gained this way until her next own turn start.
//        Out of control => +60 SPD for 1 turn (L3). Every 40% initial effect RES => 10% less damage taken (L4).
//   和音 Harmony (common mark, max 5) · after every turn of either side 1 stack is used: 2 debuffs / controls are dispelled
//        from one non-summon ally (allies under a control first), who gets a Resonance Wall for 2 turns (L5).
//   共鸣之墙 Resonance Wall (buff mark, max 2 layers) · absorbs critical damage, each layer up to initial effect RES x 8000.
//   律动巡游 (582_03, 2 onibi L5) · every ally: 1 debuff / control dispelled, 1 Resonance Wall for 2 turns; then +2 Harmony
//        (L3); then every ally still under a control gets +30% action bar (L4).
//   AI · KB row compiled, kept: 律动巡游 whenever affordable, else 管弦奏.
// Readings (unverified, listed in the coverage note):
//   · Wall: "自身初始抵抗" = LUKA's effect RES at battle start, same size on every ally (user ruling 2026-12-24). A third grant only refreshes the
//     duration, a damaged layer is not refilled; one hit can use both layers; a mark, so it cannot be dispelled.
//   · Harmony is used after every real turn, also when no ally has anything to dispel (then no wall).
//   · Damage reduction counts full 40% steps. One application of a debuff counts as 1, whatever its stacks; the remainder
//     of the count is kept. A Harmony lost to the cap of 5 stacks does not use the quota.
//   · Dispels take controls first, then the oldest debuff; undispellable effects are skipped. Ties between allies: random.
//   · "全体友方" of 582_03 includes summons (the passive excludes them explicitly).
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, entityById, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus, stacksOn,
  shiftBar, noteValue, setNote, controlsOn, isControlDef, isDebuffOrControl, passiveSuppressed, untargetableInBetting,
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";

export const LUKA = Object.freeze({
  debuffsPerHarmony: 3, harmonyCap: 5, harmonyQuota: 5, harmonyDispels: 2,
  freeSpd: 60, freeTurns: 1, resStep: 0.4, cutPerStep: 0.1,
  wallCap: 2, wallPerRes: 8000, wallTurns: 2,
  songDispels: 1, songHarmony: 2, songBar: 0.3,
});
export const HARMONY_ID = "bet:5821_1", WALL_ID = "bet:5822_1", FREE_ID = "bet:582_free";
const N_EFR0 = "582:efr0=", N_COUNT = "582:count=", N_QUOTA = "582:quota=", N_CONTROLLED = "582:controlled=", N_POOL = "582:pool=";
const PASSIVE = "和音回响", SONG = "律动巡游", HARMONY = "和音", WALL = "共鸣之墙";

const harmonyDef = () => markDef({ id: HARMONY_ID, name: HARMONY, category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】上限5层，敌我双方回合后，消耗1层，驱散1名非召唤物友方目标的2个减益或控制效果（优先驱散带有控制效果的友方目标）。" }, StatusBook);
const wallDef = () => markDef({ id: WALL_ID, name: WALL, category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  desc: "【增益、印记】上限2层，可吸收受到的暴击伤害，每层至多吸收自身初始抵抗×8000的伤害。" }, StatusBook);
const freeDef = () => markDef({ id: FREE_ID, name: PASSIVE + "·加速", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, desc: "【增益、状态】脱离控制效果后，速度提升60点，持续1回合。" }, StatusBook);

export const isLuka = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "582_02") && !!skillById(e, "582_03");
export const harmonyOf = (l: Entity): number => stacksOn(l, HARMONY_ID, l.id);
export const initialEfr = (e: Entity): number => Number(noteValue(e, N_EFR0) ?? e.base?.efr ?? 0);
const realTurn = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";
const nonSummonAllies = (battle: any, l: Entity): Entity[] =>
  (battle.teams[l.teamId].members as Entity[]).filter(e => e.alive && !isSummonUnit(e));

/** tips_11: only the first living Luka of a side runs the passive; sealing her stops it. */
const passiveRuns = (battle: any, l: Entity): boolean =>
  l.alive && !passiveSuppressed(l) && nonSummonAllies(battle, l).find(isLuka)?.id === l.id;

/** Harmony to `n` stacks (clamped to 0..5). */
export function setHarmony(battle: any, l: Entity, n: number, why: string): number {
  const before = harmonyOf(l);
  const next = setStackedStatus(l, harmonyDef(), n, LUKA.harmonyCap, l.id, []);
  battle.trace.push({ t: "STACKS", id: l.id, status: HARMONY_ID, name: HARMONY, from: before, stacks: next, skill: why, ref: "buff_5821_1" });
  return next;
}

// ───────────────────────── 共鸣之墙 Resonance Wall ─────────────────────────

const wallOn = (e: Entity): any => e.statuses.find(s => s.def.id === WALL_ID) ?? null;
/** Critical damage absorbed by one layer given by Luka `l`. */
export const wallLayer = (l: Entity): number => initialEfr(l) * LUKA.wallPerRes;
export const wallPool = (e: Entity): number => (wallOn(e) ? Number(noteValue(e, N_POOL) ?? 0) : 0);

/** One more layer (max 2) for 2 bearer turns; `endingId` = the unit whose turn is ending (its statuses tick right after). */
export function grantWall(battle: any, l: Entity, a: Entity, skill: string, endingId: number | null = null): void {
  if (!a.alive) return;
  const layers = Number(wallOn(a)?.stacks ?? 0);
  const pool = wallPool(a) + (layers < LUKA.wallCap ? wallLayer(l) : 0);
  const turns = LUKA.wallTurns + (inOwnTurn(battle, a) || a.id === endingId ? 1 : 0);
  const st = a.addStatus(wallDef(), l.id, 1, turns, [], LUKA.wallCap);
  setNote(a, N_POOL, pool);
  battle.trace.push({ t: "STATUS_APPLY", src: l.id, dst: a.id, status: WALL_ID, name: WALL, category: st.def.category, duration: turns, stacks: st.stacks, known: true, skill, pool: Math.round(pool), ref: "buff_5822_1" });
}

function absorbCrit(battle: any, ctx: any): void {
  const res = ctx.result, dst: Entity = ctx.input.target;
  const st = wallOn(dst), pool = wallPool(dst);
  if (!st || !res.isCrit || !(res.final > 0) || !(pool > 0)) return;
  const took = Math.min(res.final, pool), left = pool - took;
  res.final -= took;
  battle.trace.push({ t: "GUARD_ABSORB", dst: dst.id, src: ctx.input.source?.id ?? null, absorbed: Math.round(took), poolLeft: Math.round(left), skill: WALL });
  if (left > 1e-6) {
    const giver = entityById(battle, st.sourceId);
    if (giver) st.stacks = Math.min(st.stacks, Math.ceil(left / wallLayer(giver) - 1e-9));
    setNote(dst, N_POOL, left);
    return;
  }
  dst.expireStatus(st);
  setNote(dst, N_POOL, null);
  battle.trace.push({ t: "STATUS_EXPIRE", id: dst.id, status: WALL_ID, name: WALL, reason: "CONSUMED" });
  battle.queueEvent(EV.STATUS_EXPIRE, { battle, entity: dst, status: WALL_ID, name: WALL, reason: "CONSUMED" }, dst.id, dst.teamId);
}

/** L4: 10% less damage taken per 40% initial effect RES. */
export const damageCut = (l: Entity): number =>
  Math.min(1, Math.floor(initialEfr(l) / LUKA.resStep + 1e-9) * LUKA.cutPerStep);

function onBeforeDamage(battle: any, ctx: any): void {
  const res = ctx?.result, dst: Entity | undefined = ctx?.input?.target;
  if (!bettingActive() || !res || !dst || ctx.cancelled) return;
  if (isLuka(dst) && !res.ignoresModifiers && passiveRuns(battle, dst)) res.final *= 1 - damageCut(dst);
  absorbCrit(battle, ctx);
}

// ───────────────────────── dispels ─────────────────────────

const dispellableOn = (e: Entity): any[] => e.statuses.filter(s => isDebuffOrControl(s.def) && s.def.dispellable);

/** Dispels up to `n` debuffs / controls (controls first, then the oldest). Returns how many. */
function dispelFrom(battle: any, l: Entity, a: Entity, n: number, skill: string): number {
  const pool = dispellableOn(a);
  const picks = [...pool.filter(s => isControlDef(s.def)), ...pool.filter(s => !isControlDef(s.def))].slice(0, n);
  let done = 0;
  for (const st of picks) {
    if (!a.expireStatus(st)) continue;
    done++;
    const info = { status: st.def.id, name: st.def.name, by: "DISPEL", side: "ALLY", what: isControlDef(st.def) ? "CONTROL" : "DEBUFF", src: l.id, skill };
    battle.trace.push({ t: "STATUS_REMOVE", id: a.id, ...info });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: a, ...info }, a.id, a.teamId);
  }
  return done;
}

/** After a turn of either side: 1 Harmony is used to dispel one ally. */
function spendHarmony(battle: any, l: Entity, endingId: number): void {
  const have = harmonyOf(l);
  if (!(have > 0)) return;
  setHarmony(battle, l, have - 1, HARMONY + "·回合后");
  const cands = nonSummonAllies(battle, l).filter(a => dispellableOn(a).length > 0);
  const controlled = cands.filter(a => controlsOn(a).length > 0);
  const pool = controlled.length ? controlled : cands;
  if (!pool.length) return;
  if (pool.length > 1) battle.rng.expect("582:harmony-target");
  const target: Entity = pool.length > 1 ? battle.rng.pick([...pool]) : pool[0];
  if (dispelFrom(battle, l, target, LUKA.harmonyDispels, HARMONY) > 0) grantWall(battle, l, target, HARMONY, endingId);
}

// ───────────────────────── 和音回响 (passive) ─────────────────────────

/** A non-summon ally received a debuff / control: every third one gives 1 Harmony. */
function countDebuff(battle: any, l: Entity, ctx: any): void {
  const e: Entity | undefined = ctx?.entity;
  if (!e || e.teamId !== l.teamId || isSummonUnit(e) || !passiveRuns(battle, l)) return;
  const def = e.statuses.find(s => s.def.id === ctx.status)?.def ?? StatusBook.get(String(ctx.status));
  if (!def || !isDebuffOrControl(def)) return;
  const n = Number(noteValue(l, N_COUNT) ?? 0) + 1;
  setNote(l, N_COUNT, n % LUKA.debuffsPerHarmony);
  if (n < LUKA.debuffsPerHarmony) return;
  const gained = Number(noteValue(l, N_QUOTA) ?? 0);
  if (gained >= LUKA.harmonyQuota || harmonyOf(l) >= LUKA.harmonyCap) return;
  setNote(l, N_QUOTA, gained + 1);
  setHarmony(battle, l, harmonyOf(l) + 1, PASSIVE);
}

/** L2 / L3: +60 SPD for 1 of her turns once no control is left on her. */
function watchControl(battle: any, l: Entity): void {
  if (controlsOn(l).length > 0) { setNote(l, N_CONTROLLED, 1); return; }
  if (noteValue(l, N_CONTROLLED) === null) return;
  setNote(l, N_CONTROLLED, null);
  if (!passiveRuns(battle, l)) return;
  for (const st of [...l.statuses]) if (st.def.id === FREE_ID) l.expireStatus(st);
  const turns = LUKA.freeTurns + (inOwnTurn(battle, l) ? 1 : 0);
  const def = freeDef();
  l.addStatus(def, l.id, 1, turns, [{ prop: "spd", value: LUKA.freeSpd, mode: "FIXED" }], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: l.id, dst: l.id, status: FREE_ID, name: def.name, category: def.category, duration: turns, known: true, skill: PASSIVE });
}

// ───────────────────────── 律动巡游 ─────────────────────────

function afterCast(battle: any, l: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== "582_03" || !isLuka(l)) return false;
  const allies = (battle.teams[l.teamId].aliveAll() as Entity[]).filter(a => !untargetableInBetting(a));
  for (const a of allies) {
    dispelFrom(battle, l, a, LUKA.songDispels, SONG);
    grantWall(battle, l, a, SONG);
  }
  setHarmony(battle, l, harmonyOf(l) + LUKA.songHarmony, SONG);
  for (const a of allies) if (controlsOn(a).length > 0) shiftBar(battle, a, LUKA.songBar, SONG);
  return true;
}

// ───────────────────────── installation ─────────────────────────

function installUnit(battle: any, l: Entity): void {
  const reg = (id: string, code: string, fn: (ctx: any) => void, range: "SELF" | "ALL") =>
    registerOwnerHandler(battle, "betting:582:" + id + ":" + l.id, l.id, code, fn, range, { passive: false });   // seals are checked in passiveRuns
  reg("count", EV.STATUS_ADD, ctx => countDebuff(battle, l, ctx), "ALL");
  reg("quota", EV.TURN_START, ctx => { if (ctx?.actor?.id === l.id && realTurn(ctx)) setNote(l, N_QUOTA, null); }, "ALL");
  reg("harmony", EV.TURN_END, ctx => { if (ctx?.actor && realTurn(ctx)) spendHarmony(battle, l, ctx.actor.id); }, "ALL");
  // ACTION_END also catches controls that end without an event (sleep broken by damage).
  for (const code of [EV.STATUS_ADD, EV.STATUS_REMOVE, EV.STATUS_EXPIRE, EV.ACTION_END]) {
    reg("control:" + code, code, () => watchControl(battle, l), "ALL");
  }
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isLuka);
  if (!units.length) return [];
  harmonyDef(); wallDef(); freeDef();
  installTurnTracker(battle);
  for (const l of units) if (noteValue(l, N_EFR0) === null) setNote(l, N_EFR0, l.prop("efr"));
  ensureGlobalHandler(battle, "betting:582:before-damage", EV.BEFORE_DAMAGE, ctx => onBeforeDamage(battle, ctx));
  return units.map(l => {
    installUnit(battle, l);
    return { entityId: l.id, mechanic: "和音回响: 3 debuffs on allies => 1 Harmony (max 5 per own turn), +60 SPD out of control, -" + Math.round(damageCut(l) * 100) + "% damage taken · Harmony: after every turn 1 stack dispels 2 on one ally + Resonance Wall · 律动巡游: dispel 1 + Resonance Wall on all, +2 Harmony, +30% bar on controlled allies" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "582_02": { note: "和音回响: Harmony is run by the kit", patch: { statusRefs: [] } },
    "582_03": { note: "律动巡游: the compiled purge removed every debuff and the wall was an empty status; both run in afterCast", patch: { purge: [], statusRefs: [], statusDurations: [] } },
  }),
  afterCast,
  install,
};
