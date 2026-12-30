// compile/betting-hakuzosu316.ts — 白藏主 (SSR 316, Global "Hakuzosu") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 316_01..316_03 (+ upgrade lines), buffs 3161_1 残炎 (Residual Flame) and 3162_1
// 狐影·守 (Fox Shadow: Guard); tips 2 / 5 / 11; data/kb/en-text.json (Global: Flame Shadow / Vow of Protection / Dream
// Mountain Fox Shadow, same meaning); data/kb/ai.json row 316 (3技能 when no ally has the Fox Shadow barrier, else 普攻;
// 1技能 targets a unit below 10% HP first).
// Before this module: Flame Shadow's 125% and its KB target rule were right, but Residual Flame was an unknown status
// with no ATK cut that expired at once; Vow of Protection (a passive) did nothing; Dream Mountain Fox Shadow opened a
// barrier with no effect that expired after the next unit's turn (global turn count).
//   炎影 Flame Shadow (316_01) · 125% ATK (L5, compiled ratio) on the target, then 100% base chance (effect hit / RES
//        contest) of Residual Flame: ATK -10% for 1 turn of the bearer (+1 when it lands in the bearer's own turn).
//        KB target rule (<10% HP first) compiled, kept. Hit loop replaced (damageHook) to apply the debuff.
//   守护誓约 Vow of Protection (316_02, passive, sealed by passive suppression; tips_11: one per team) ·
//        at the end of each of his own turns every other living non-summon ally gets Fox Shadow: Guard until the
//        start of his next own turn. Guard (bet:3162_1, Buff / Mark, undispellable): absorbs 40% (L4) of each damage
//        taken, up to a pool of 10% of HIS max HP (snapshot at grant).
//        L3: a Guard broken (pool used up) => if he is alive and not controlled, he counterattacks the damage source
//        for 10% of his max HP (normal damage) with 100% base chance of Crit -30% for 1 turn (not stackable: refreshed);
//        several Guards broken by the same source in one action => one counter.
//        L5: permanently +60 SPD / +60% effect RES, -10 SPD / -10% RES per ally holding his Guard (live count).
//   梦山狐影 Dream Mountain Fox Shadow (316_03, 3 onibi) · opens the Fox Shadow barrier for 2 turns (L5; counted on his own
//        turns, the casting turn excluded): any ally taking single-target damage or indirect damage takes 50% (L4) less.
//        Awakened (vdlonmyoji 3163 awake; tips_19 names it, the KB skill text lacks it): at the start of every turn (either
//        side) the ally with the lowest HP ratio is selected; while he is able to act he takes all damage dealt to it
//        during that turn in its place. Works without the barrier.
//        Compiled barrier removed (field: null); the barrier is opened in afterCast (an onibi-short fallback opens none).
//   AI   · KB row 316 compiled correctly (barrier condition answered by the engine field, checked in AI_DECISION rows), kept.
// Readings (unverified — listed in the coverage note):
//   · "回合结束后" = the end of HIS turn (normal / new turn, also a turn lost to a control); "下个回合开始" = his next
//     own turn start. Guards go to the other non-summon allies only (summons excluded).
//   · "生命上限10%" (pool and counter damage) = HIS max HP. Absorption applies to every damage type, after the barrier
//     cut and before the kernel shields; the pool is fixed at grant.
//   · Counter = direct normal damage (crit / defence apply), run at the end of the running action; a Guard broken by
//     an ally (confusion) gives no counter. Crit -30% gets +1 turn when it lands in the source's own real turn
//     (a counter / assist pseudo turn of the source ticks nothing, so no +1 there).
//   · "单体伤害" = the running hit is not an all-enemy hit (as Komatsumaru: counters, DoTs, random single hits count);
//     indirect damage always counts; FIXED / form-destroy damage (no modifiers) is not cut.
//   · Barrier "存在2回合" counted on his own turn ends after the casting turn (AI recasts on the 3rd turn); his death
//     closes the barrier and removes his Guards (as Inari Miketsu's barrier).
//   · Substitution: the lowest OTHER ally, he never counts himself (user ruling 2026-12-24); no summons, ties = lineup order;
//     "able to act" is read at each hit; a passive (sealed by passive suppression). The moved damage is the amount
//     computed on the ally (after the barrier cut, before its Guard), dealt to him as fixed damage from the same source
//     (as Komatsumaru / Amezaiku); all types incl. indirect ("所有伤害"), except form-destroy, already shared damage
//     and damage on an Isolated unit (tips_19). Debuffs / controls of the attack stay on the ally.
//   · L5 bonus counts the allies holding HIS Guard; it is off while his passive is sealed.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import { createField, clearField, fieldsOf } from "../kernel/field.ts";
import type { FieldState } from "../kernel/field.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, noteValue, setNote,
  applyContested, setStackedStatus, stacksOn, controlsOn, passiveSuppressed, untargetableInBetting, PERSIST, isVictim
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn, isAoeHit } from "./betting-scope.ts";
import { isShareDamage, SHARE_TAG } from "./betting-amezaiku.ts";

export const HAKUZOSU = Object.freeze({
  basicRatio: 125, flameChance: 1, flameTurns: 1, flameAtkDown: 0.1,
  guardAbsorb: 0.4, guardPool: 0.1,
  counterRatio: 0.1, critDown: 0.3, critChance: 1, critTurns: 1,
  l5Steps: 6, l5SpdStep: 10, l5ResStep: 0.1,
  barrierCut: 0.5, barrierTurns: 2,
});
export const BARRIER_NAME = "狐影结界";
export const FLAME_ID = "bet:3161_1", GUARD_ID = "bet:3162_1", CRIT_DOWN_ID = "bet:316_critDown", VOW_ID = "bet:316_vow";
const N_POOL = "316:guardPool=", N_COVER = "316:cover=";

const flameDef = () => markDef({ id: FLAME_ID, name: "残炎", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】降低-10%攻击。" }, StatusBook);
const guardDef = () => markDef({ id: GUARD_ID, name: "狐影·守", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "【增益、印记】受到伤害时，吸收其中的40%，吸收总量等同白藏主生命上限10%；维持至白藏主下个回合开始。" }, StatusBook);
const critDownDef = () => markDef({ id: CRIT_DOWN_ID, name: "暴击降低", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】守护誓约反击：暴击降低30%，持续1回合（不可叠加）。" }, StatusBook);
const vowDef = () => markDef({ id: VOW_ID, name: "守护誓约", category: StatusCategory.BUFF_STATE, durationPolicy: "GLOBAL",
  desc: "守护誓约：永久提升60点速度、60%效果抵抗，每个友方拥有的狐影·守使此效果降低10点速度和10%效果抵抗。" }, StatusBook);

export const isHakuzosu = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "316_02") && !!skillById(e, "316_03");
const turnAction = (ctx: any): boolean => ctx?.type === TurnType.NORMAL || ctx?.type === TurnType.NEW_TURN;
const otherAllies = (battle: any, h: Entity): Entity[] =>
  (battle.teams[h.teamId].members as Entity[]).filter(m => m.alive && !isSummonUnit(m) && m.id !== h.id);

/** Per battle: the Hakuzosu whose passive runs (tips_11: first one of each team) and the counters waiting. */
interface KitState { owners: Entity[]; counters: Array<{ h: Entity; src: Entity }> }
const STATE = new WeakMap<object, KitState>();
const stateOf = (battle: any): KitState => {
  let s = STATE.get(battle);
  if (!s) { s = { owners: [], counters: [] }; STATE.set(battle, s); }
  return s;
};

// ───────────────────────── 炎影 Flame Shadow ─────────────────────────

type Eff = Array<{ prop: string; value: number; mode: "FIXED" | "ADD_RATE" }>;
/** Contested application that refreshes instead of stacking (addStatus merges the effects of a re-application). */
async function applyRefreshed(battle: any, h: Entity, v: Entity, def: any, p: number, turns: number, effects: Eff,
                              o: { skill: string; ref: string }): Promise<boolean> {
  const landed = await applyContested(battle, h, v, def, p, turns, effects, o);
  if (landed && v.alive) setStackedStatus(v, def, 1, 1, h.id, effects, turns);
  return landed;
}

export function residualFlame(battle: any, h: Entity, v: Entity, skill: string): Promise<boolean> {
  const turns = HAKUZOSU.flameTurns + (inOwnTurn(battle, v) ? 1 : 0);
  return applyRefreshed(battle, h, v, flameDef(), HAKUZOSU.flameChance, turns,
    [{ prop: "atk", value: -HAKUZOSU.flameAtkDown, mode: "ADD_RATE" }], { skill, ref: "buff_3161_1" });
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "316_01") return null;
  return {
    kind: "HAKUZOSU_BASIC",
    run: async (battle, h, hurt, primary) => {
      const v = primary?.alive && isVictim(h, primary) ? primary
        : (battle.enemiesOf(h.teamId) as Entity[]).find(e => e.alive && !untargetableInBetting(e));
      if (!v) return;
      if (!hurt.includes(v)) hurt.push(v);
      const ratio = Number(x.damage?.[0]?.ratioMax ?? HAKUZOSU.basicRatio);
      await battle.withinResolution({ id: "HIT:" + (x.name ?? "炎影") + "#1", type: "HIT" },
        () => battle.damage(h, v, h.prop("atk") * ratio / 100, DamageType.NORMAL, 1, null));
      if (v.alive && h.alive) await residualFlame(battle, h, v, x.name ?? "炎影");
    },
  };
}

// ───────────────────────── 守护誓约 Vow of Protection ─────────────────────────

export const guardOf = (e: Entity, h?: Entity): any =>
  e?.statuses?.find(s => s.def.id === GUARD_ID && (!h || s.sourceId === h.id)) ?? null;
export const guardPoolLeft = (e: Entity): number => (guardOf(e) ? Number(noteValue(e, N_POOL) ?? 0) : 0);
export const guardCount = (battle: any, h: Entity): number => otherAllies(battle, h).filter(m => !!guardOf(m, h)).length;
/** L5 bonus steps now on him (6 - guards held; 0 when sealed or dead). */
export const vowSteps = (h: Entity): number => stacksOn(h, VOW_ID, h.id);

function dropGuard(battle: any, m: Entity, st: any, by: string): void {
  if (!m.expireStatus(st)) return;
  setNote(m, N_POOL, null);
  battle.trace.push({ t: by === "EXPIRED" ? "STATUS_EXPIRE" : "STATUS_REMOVE", id: m.id, status: GUARD_ID, name: "狐影·守", by, skill: "守护誓约" });
  battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: m, status: GUARD_ID, name: "狐影·守", by, skill: "守护誓约" }, m.id, m.teamId);
}

/** His turn end: every other living non-summon ally gets a fresh Guard (pool = 10% of his max HP). */
export function grantGuards(battle: any, h: Entity): void {
  if (!h.alive) return;
  const pool = h.maxHp * HAKUZOSU.guardPool;
  const def = guardDef();
  for (const m of otherAllies(battle, h)) {
    for (const st of [...m.statuses]) if (st.def.id === GUARD_ID) m.expireStatus(st);
    const a = m.addStatus(def, h.id, 1, PERSIST, [], 1);
    setNote(m, N_POOL, pool);
    battle.trace.push({ t: "STATUS_APPLY", src: h.id, dst: m.id, status: GUARD_ID, name: def.name, category: def.category, duration: "until his next turn start", ref: "buff_3162_1", known: true, tag: (a as any)?.tag ?? null, skill: "守护誓约", pool: Math.round(pool) });
  }
  refreshVow(battle, h);
}

/** His turn start (or death): his Guards end. */
export function clearGuards(battle: any, h: Entity, by: string): void {
  for (const m of battle.teams[h.teamId].members as Entity[]) {
    const st = guardOf(m, h);
    if (st) dropGuard(battle, m, st, by);
  }
  refreshVow(battle, h);
}

/** L5: +60 SPD / +60% RES, -10 / -10% per ally holding his Guard (6 steps of 10 SPD + 10% RES). */
export function refreshVow(battle: any, h: Entity): void {
  const want = !h.alive || passiveSuppressed(h) ? 0 : Math.max(0, HAKUZOSU.l5Steps - guardCount(battle, h));
  if (vowSteps(h) === want) return;
  setStackedStatus(h, vowDef(), want, HAKUZOSU.l5Steps, h.id, [
    { prop: "spd", value: HAKUZOSU.l5SpdStep, mode: "FIXED" },
    { prop: "efr", value: HAKUZOSU.l5ResStep, mode: "FIXED" },
  ]);
  battle.trace.push({ t: "PASSIVE_PROC", actor: h.id, skill: "守护誓约", effect: "L5 速度+" + want * HAKUZOSU.l5SpdStep + " 效果抵抗+" + Math.round(want * HAKUZOSU.l5ResStep * 100) + "%" });
}

/** Absorbs 40% of the damage on a Guard bearer; the Guard breaks when its pool is used up. */
function absorb(battle: any, ctx: any): void {
  const res = ctx.result, dst: Entity = ctx.input.target, src: Entity | undefined = ctx.input.source;
  const st = guardOf(dst);
  if (!st || !(res.final > 0)) return;
  const left = guardPoolLeft(dst);
  const took = Math.min(res.final * HAKUZOSU.guardAbsorb, left);
  if (!(took > 0)) return;
  res.final -= took;
  const rest = left - took;
  battle.trace.push({ t: "GUARD_ABSORB", dst: dst.id, src: src?.id ?? null, absorbed: Math.round(took), poolLeft: Math.round(rest), skill: "狐影·守" });
  if (rest > 1e-6) { setNote(dst, N_POOL, rest); return; }
  const h = (stateOf(battle).owners).find(o => o.id === st.sourceId) ?? null;
  dropGuard(battle, dst, st, "BROKEN");
  if (!h) return;
  refreshVow(battle, h);
  if (src && src.teamId !== h.teamId) stateOf(battle).counters.push({ h, src });
}

/** L3 counter: one per (Hakuzosu, damage source) per action, if he is alive, not controlled and not sealed. */
async function flushCounters(battle: any): Promise<void> {
  const s = stateOf(battle);
  if (!s.counters.length) return;
  const todo = s.counters;
  s.counters = [];
  const done = new Set<string>();
  for (const { h, src } of todo) {
    const key = h.id + ":" + src.id;
    if (done.has(key)) continue;
    done.add(key);
    await counter(battle, h, src);
  }
}

export async function counter(battle: any, h: Entity, src: Entity): Promise<void> {
  if (!h.alive || !src.alive || controlsOn(h).length > 0 || passiveSuppressed(h)) {
    battle.trace.push({ t: "COUNTER_SKIPPED", actor: h.id, target: src.id, skill: "守护誓约", reason: !h.alive ? "DEAD" : !src.alive ? "TARGET_DEAD" : controlsOn(h).length ? "CONTROLLED" : "SEALED" });
    return;
  }
  battle.trace.push({ t: "COUNTER", actor: h.id, target: src.id, skill: "守护誓约", turn: battle.turn, by: "狐影·守被击破" });
  await battle.withinResolution({ id: "SKILL:守护誓约·反击", type: "SKILL" }, async () => {
    await battle.withinResolution({ id: "HIT:守护誓约·反击#1", type: "HIT" },
      () => battle.damage(h, src, h.maxHp * HAKUZOSU.counterRatio, DamageType.NORMAL, 1, null));
  });
  if (!src.alive || !h.alive) return;
  const turns = HAKUZOSU.critTurns + (inOwnTurn(battle, src) ? 1 : 0);
  await applyRefreshed(battle, h, src, critDownDef(), HAKUZOSU.critChance, turns,
    [{ prop: "cri", value: -HAKUZOSU.critDown, mode: "FIXED" }], { skill: "守护誓约", ref: CRIT_DOWN_ID });
}

// ───────────────────────── 梦山狐影 Dream Mountain Fox Shadow ─────────────────────────

export const barrierOf = (battle: any, teamId: number): any =>
  fieldsOf(battle).find((f: FieldState) => f.kind === "BARRIER" && f.name === BARRIER_NAME && f.teamId === teamId) ?? null;

export function openBarrier(battle: any, h: Entity): void {
  const st: any = createField(battle, h, {
    kind: "BARRIER", name: BARRIER_NAME, duration: HAKUZOSU.barrierTurns, durationSource: "CLAUSE", auras: [],
    evidence: "开启存在2回合的狐影结界，任何友方受到单体伤害和[间接伤害]时，使该次伤害降低50%（按白藏主自身回合计）",
  });
  if (!st) return;
  st.expiresTurn = Number.MAX_SAFE_INTEGER;   // counted on his own turn ends (tickBarrier), not globally
  st.ownerTurnsLeft = HAKUZOSU.barrierTurns;
  st.openedTurn = Number(battle.turn ?? 0);
}

function tickBarrier(battle: any, h: Entity): void {
  const st: any = barrierOf(battle, h.teamId);
  if (!st || st.ownerId !== h.id || st.openedTurn === Number(battle.turn ?? 0)) return;
  st.ownerTurnsLeft--;
  if (st.ownerTurnsLeft <= 0) clearField(battle, st, "EXPIRED");
}

/** Barrier cut: single-target (not an all-enemy hit) or indirect damage on an ally inside it, -50%. */
function barrierCut(battle: any, ctx: any): void {
  const res = ctx.result, dst: Entity = ctx.input.target, src: Entity | undefined = ctx.input.source;
  if (!barrierOf(battle, dst.teamId) || res.ignoresModifiers || res.type === DamageType.FORM_DESTROY || !(res.final > 0)) return;
  const single = res.type === DamageType.INDIRECT || !src || !isAoeHit(battle, src);
  if (!single) return;
  const before = res.final;
  res.final *= 1 - HAKUZOSU.barrierCut;
  battle.trace.push({ t: "FIELD_DAMAGE_CUT", name: BARRIER_NAME, dst: dst.id, src: src?.id ?? null, before: Math.round(before), after: Math.round(res.final), cut: HAKUZOSU.barrierCut });
}

/** Start of any turn: the other living non-summon ally with the lowest HP ratio is selected. */
export function selectCover(battle: any, h: Entity): void {
  const pool = (battle.teams[h.teamId].members as Entity[]).filter(m => m.alive && m.id !== h.id && !isSummonUnit(m));
  const ratio = (m: Entity): number => m.hp / Math.max(1, m.maxHp);
  const low = pool.length ? pool.reduce((a, b) => (ratio(b) < ratio(a) ? b : a)) : null;
  setNote(h, N_COVER, low ? low.id : null);
}
/** Id of the ally he covers this turn, or null. */
export const coveredBy = (h: Entity): number | null => {
  const v = noteValue(h, N_COVER);
  return v === null ? null : Number(v);
};

/** He takes the whole pending damage of the selected ally in its place. */
async function takeOver(battle: any, ctx: any): Promise<void> {
  const res = ctx.result, dst: Entity = ctx.input.target, src: Entity | undefined = ctx.input.source;
  if (!src || !(res.final > 0) || res.type === DamageType.FORM_DESTROY || isShareDamage(ctx)) return;
  // The kernel clears canBeShared for indirect damage (sharing only); on any other type a kit marked it Isolated.
  if ((res.canBeShared === false && res.type !== DamageType.INDIRECT) || dst.statuses.some(s => s.def.name === "孤立")) return;
  const h = (battle.teams[dst.teamId].members as Entity[]).find(m => m.alive && m.id !== dst.id && isHakuzosu(m)
    && coveredBy(m) === dst.id && !isActionPrevented(m.statusDefs()) && !passiveSuppressed(m));
  if (!h) return;
  const moved = res.final;
  res.final = 0;
  battle.trace.push({ t: "DAMAGE_SHARED", src: src.id, from: dst.id, to: h.id, ratio: 1, amount: Math.round(moved), skill: "梦山狐影" });
  await dealDamage(battle, { source: src, target: h, base: moved, rate: 1, type: DamageType.FIXED, skillTag: SHARE_TAG + "梦山狐影", noSoul: true });
}

async function afterCast(battle: any, h: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || x?.id !== "316_03" || !isHakuzosu(h)) return false;
  if (h.alive) openBarrier(battle, h);
  return true;
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isHakuzosu);
  if (!units.length) return out;
  flameDef(); guardDef(); critDownDef(); vowDef();
  installTurnTracker(battle);
  const s = stateOf(battle);
  ensureGlobalHandler(battle, "betting:316:before-damage", EV.BEFORE_DAMAGE, async (ctx: any) => {
    if (!ctx?.result || !ctx?.input?.target || ctx.cancelled) return;
    barrierCut(battle, ctx);
    await takeOver(battle, ctx);
    absorb(battle, ctx);
  });
  // His death closes his barrier and ends his Guards (global: a dead owner's own handlers are skipped).
  ensureGlobalHandler(battle, "betting:316:death", EV.DEATH, (ctx: any) => {
    const h: Entity | undefined = ctx?.target;
    if (!h || h.alive || !isHakuzosu(h)) return;
    const st = barrierOf(battle, h.teamId);
    if (st && st.ownerId === h.id) clearField(battle, st, "OWNER_DEAD");
    clearGuards(battle, h, "OWNER_DEAD");
  });
  ensureGlobalHandler(battle, "betting:316:action-end", EV.ACTION_END, () => flushCounters(battle));
  ensureGlobalHandler(battle, "betting:316:turn-end", EV.TURN_END, () => flushCounters(battle));
  const refreshAll = () => { for (const o of stateOf(battle).owners) refreshVow(battle, o); };
  for (const code of [EV.TURN_START, EV.TURN_END, EV.STATUS_ADD, EV.STATUS_REMOVE, EV.STATUS_EXPIRE, EV.DEATH, EV.REVIVE]) {
    ensureGlobalHandler(battle, "betting:316:vow:" + code, code, refreshAll);
  }
  for (const h of units) {
    const tag = "betting:316:";
    // Dream Mountain Fox Shadow (active skill: sealing his passive does not stop it).
    registerOwnerHandler(battle, tag + "barrier-tick:" + h.id, h.id, EV.TURN_END, (ctx: any) => {
      if (ctx?.actor?.id === h.id && turnAction(ctx)) tickBarrier(battle, h);
    }, "SELF", { passive: false });
    registerOwnerHandler(battle, tag + "cover:" + h.id, h.id, EV.TURN_START, (ctx: any) => {
      if (turnAction(ctx)) selectCover(battle, h);
    }, "ALL", { passive: false });   // the seal is checked at each hit (takeOver)
    // Vow of Protection: tips_11 unique effect — only the first Hakuzosu of a team runs it.
    if (s.owners.some(o => o.id === h.id)) { out.push({ entityId: h.id, mechanic: "already installed" }); continue; }
    if (s.owners.some(o => o.teamId === h.teamId)) {
      out.push({ entityId: h.id, mechanic: "Flame Shadow Residual Flame · Fox Shadow barrier (Vow of Protection: tips_11, another Hakuzosu of the team runs it)" });
      continue;
    }
    s.owners.push(h);
    registerOwnerHandler(battle, tag + "guards:" + h.id, h.id, EV.TURN_END, (ctx: any) => {
      if (ctx?.actor?.id === h.id && turnAction(ctx)) grantGuards(battle, h);
    });
    registerOwnerHandler(battle, tag + "guards-end:" + h.id, h.id, EV.TURN_START, (ctx: any) => {
      if (ctx?.actor?.id === h.id && turnAction(ctx)) clearGuards(battle, h, "EXPIRED");
    }, "SELF", { passive: false });
    refreshVow(battle, h);
    out.push({ entityId: h.id, mechanic: "Flame Shadow 125% + 100% Residual Flame (ATK -10%) · Vow of Protection: Guards (40% absorb, pool 10% of his max HP) on the other allies from his turn end to his next turn start, broken => counter 10% max HP + Crit -30%; L5 +60 SPD / +60% RES -10 per Guard · Fox Shadow barrier 2 own turns: single-target / indirect damage -50% · each turn he takes all damage of the lowest-HP% ally in its place while able to act" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "316_01": { note: "炎影: Residual Flame (3161_1, unknown to the status book, expired at once) is applied by betting-hakuzosu316.ts damageHook", patch: { statusRefConditionOnly: [0] } },
    "316_02": { note: "守护誓约: Fox Shadow: Guard (3162_1), the L3 counter and the L5 SPD / RES are run by betting-hakuzosu316.ts (compiled status slot of the never-cast passive removed)", patch: { statusRefConditionOnly: [0] } },
    "316_03": { note: "梦山狐影: the Fox Shadow barrier (2 own turns, -50% single-target / indirect damage) is opened in betting-hakuzosu316.ts afterCast (compiled field had no effect and a global 1-turn count)", patch: { field: null } },
  }),
  damageHook,
  afterCast,
  install,
};
