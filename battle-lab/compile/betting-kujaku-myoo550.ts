// compile/betting-kujaku-myoo550.ts — 孔雀明王 (SSR 550, Global "Kujaku-Myoo") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 550_01..550_03 (+ upgrade lines), buffs 5503_1 孔雀翎 / 5504_1 开屏, tips 2 / 3 / 7 /
// 114, KB AI row 550 (skill 3 whenever affordable; basic: below 20% HP first), duiyi.json ("barrier before five feathers,
// with five feathers slash, slash, slash"), vdlonmyoji hero/550.json (the two Bloom skills 流羽斩 / 雀舞斩棘).
// Before this module the passive did nothing useful, the barrier was empty and Bloom with its two skills did not exist.
//   550_01 流羽风 (0 onibi) · 125% ATK (L5, compiled), 30% base chance to disarm for 1 turn.
//          In Bloom 流羽斩 · 200% ATK (L5), 100% base chance to disarm for 1 turn.
//   550_02 羽化 (passive, sealed by passive suppression) · Feather (max 5: +15% effect hit each, +50% SPD at 5): +1 at
//          battle start, after each own turn, when Bloom ends. Each gain dispels 1 debuff / control per ally (L4).
//          Own turn start with 5: all spent => every debuff on her removed (L2), then Bloom for 3 own turns (1 if a control
//          was removed), this turn included: +40% crit, +75% effect hit, no Feather gain; immune to debuffs and damage in
//          her own turns (L3); +1% ATK per 1% effect hit (L5, live).
//   550_03 迷离之境 (2 onibi) · +1 Feather; Feather Barrier for 2 turns: enemies -30% effect RES and -30% single-target
//          damage, she takes -30% damage (L4), the lowest-HP non-summon ally is damaged => 40% base chance to disarm the
//          source for 1 turn (L3). Cast: 40% base chance to disarm every enemy for 1 turn (L2). Battle start: barrier (L5).
//          In Bloom 雀舞斩棘 (3 onibi) · 4 x 45% ATK on every enemy, then 2 x 60% (L4) ignoring 240 DEF (L5); 100% base
//          chance to disarm for 2 turns. The first cast of each Bloom has 8 x 45%.
//   Disarm (tips_114) · the engine only seals the souls; while she is in the battle a disarmed unit also cannot use its
//          basic attack (its action is lost), and a dispelled disarm leaves -20% basic attack damage for 1 turn.
//   AI · compiled KB rules, kept: they resolve to the Bloom skills because those keep the skill ids.
// Readings (unverified):
//   · The two slashes hit every enemy, and the first-cast doubling covers the 4 attacks only, not the slashes.
//   · 雀舞斩棘 rolls its disarm once per enemy and cast, after the first attack.
//   · The barrier is counted on her own turn ends, the casting turn excluded (as Hakuzosu); her death closes it. The opening
//     barrier gives no Feather.
//   · "单体伤害" = every hit that is not an all-enemy hit, without indirect / conduction damage. L4 covers every damage type
//     that takes modifiers.
//   · "生命最低" = lowest current HP, read before the damage. One roll per damage instance.
//   · Dispels take a control first, else the oldest debuff. The ATK bonus counts Bloom's own +75% effect hit.
//   · 唯一效果 is moot (one copy per lineup).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { createField, clearField, fieldsOf } from "../kernel/field.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, applyContested,
  setStackedStatus, stacksOn, isControlDef, isDebuffOrControl, noteValue, setNote, passiveSuppressed, payOrFallback,
  targetableFoes,
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn, isAoeHit, currentSkillOf } from "./betting-scope.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { bettingCostOf } from "./betting-senhime.ts";
import { recordCast } from "./cast-record.ts";

export const KUJAKU = Object.freeze({
  featherCap: 5, featherHit: 0.15, featherSpd: 0.5,
  bloomTurns: 3, bloomTurnsControlled: 1, bloomCrit: 0.4, bloomHit: 0.75,
  basicDisarm: 0.3, disarmTurns: 1,
  slashRatio: 2, slashDisarm: 1,
  danceCost: 3, danceHits: 4, danceRatio: 0.45, danceDisarm: 1, danceDisarmTurns: 2,
  extraHits: 2, extraRatio: 0.6, extraPierce: 240,
  barrierTurns: 2, barrierRes: 0.3, barrierSingle: 0.3, barrierSelf: 0.3, barrierDisarm: 0.4,
  weakBasic: 0.2, weakTurns: 1,
});
export const FEATHER_ID = "bet:5503_1", BLOOM_ID = "bet:5504_1", WARD_ID = "bet:550_ward", WEAK_ID = "bet:550_weakBasic";
export const DISARM_ID = "disarm", BARRIER_NAME = "雀羽结界";
const PASSIVE = "羽化", REALM = "迷离之境", SLASH = "流羽斩", DANCE = "雀舞斩棘";
const N_FIRST = "bet:550:firstDance=";
const ATK_TAG = "bet:550:bloomAtk", RES_TAG = "bet:550:barrierRes";

const featherDef = () => markDef({ id: FEATHER_ID, name: "孔雀翎", category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】上限5层。每层提升自身15%效果命中，到达上限提升自身50%速度。" }, StatusBook);
const bloomDef = () => markDef({ id: BLOOM_ID, name: "开屏", category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  desc: "【通用、印记】无法获得孔雀翎。暴击提升40%，效果命中提升75%。" }, StatusBook);
const wardDef = () => markDef({ id: WARD_ID, name: "开屏·羽护", category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  immuneTo: ["DAMAGE", "DEBUFF"], desc: "处于开屏姿态时，自身回合内免疫减益与伤害。" }, StatusBook);
const weakDef = () => markDef({ id: WEAK_ID, name: "缴械·余势", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  desc: "缴械被驱散：普攻伤害降低20%，持续1回合。" }, StatusBook);

export const isKujaku = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "550_02") && !!skillById(e, "550_03");
export const feathersOf = (k: Entity): number => stacksOn(k, FEATHER_ID);
export const inBloom = (k: Entity): boolean => k.hasStatus(BLOOM_ID);
const isRealTurn = (ctx: any): boolean => ctx?.type === TurnType.NORMAL || ctx?.type === TurnType.NEW_TURN;
/** "N turns" on a bearer: the running turn does not count when it is the bearer's own. */
const bearerTurns = (battle: any, e: Entity, n: number): number => n + (inOwnTurn(battle, e) ? 1 : 0);
const basicOf = (e: Entity): any => (e.skills ?? []).find((s: any) => Number(s.cost) === 0) ?? null;

function traceRemoval(battle: any, e: Entity, st: any, by: "DISPEL" | "REMOVE", src: Entity): void {
  const row = { status: st.def.id, name: st.def.name, by, side: "ALLY", what: isControlDef(st.def) ? "CONTROL" : "DEBUFF", src: src.id, skill: PASSIVE };
  battle.trace.push({ t: "STATUS_REMOVE", id: e.id, ...row });
  battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: e, ...row }, e.id, e.teamId);
}

// ───────────────────────── disarm (tips_114) ─────────────────────────

async function disarm(battle: any, k: Entity, v: Entity, p: number, turns: number, skill: string): Promise<void> {
  if (!v.alive) return;
  // tips_3 lists disarm as a control, but its engine def carries no control flag: check control immunity here.
  const by = v.statuses.find(s => (s.def.immuneTo ?? []).includes("CONTROL"));
  if (by) {
    battle.trace.push({ t: "IMMUNE", src: k.id, dst: v.id, status: DISARM_ID, name: "缴械", by: by.def.id, kind: "CONTROL", consumed: false, skill });
    return;
  }
  await applyContested(battle, k, v, bearerTurnControl(DISARM_ID), p, bearerTurns(battle, v, turns), [], { skill, ref: "CONTROL:" + DISARM_ID });
}

/** The lost action of a disarmed unit: no execute, so the engine only logs it (no SKILL_END). */
const NO_BASIC = Object.freeze({ name: "缴械", cost: 0, ir: null });

/**
 * A disarmed unit cannot use its basic attack. The engine writes the chosen skill to `ctx.skill` in several places (AI,
 * forced basic, counterattack), all after SKILL_SELECT: an accessor on this action's ctx covers them all.
 */
function forbidBasic(ctx: any): void {
  const a: Entity | undefined = ctx?.actor;
  if (!a?.hasStatus(DISARM_ID)) return;
  const filter = (sk: any): any => (sk && sk === basicOf(a) && a.hasStatus(DISARM_ID) ? NO_BASIC : sk);
  let chosen = filter(ctx.skill);
  Object.defineProperty(ctx, "skill", { configurable: true, enumerable: true, get: () => chosen, set: (sk: any) => { chosen = filter(sk); } });
}

function onDisarmDispelled(battle: any, ctx: any): void {
  const e: Entity | undefined = ctx?.entity;
  if (ctx?.status !== DISARM_ID || ctx.by !== "DISPEL" || !e?.alive) return;
  e.addStatus(weakDef(), Number(ctx.src ?? e.id), 1, bearerTurns(battle, e, KUJAKU.weakTurns), [], 1);
}

// ───────────────────────── 羽化: Feathers and Bloom ─────────────────────────

function dispelAllies(battle: any, k: Entity): void {
  for (const a of battle.teams[k.teamId].aliveAll() as Entity[]) {
    const pool = a.statuses.filter(s => s.def.dispellable && isDebuffOrControl(s.def));
    const st = pool.find(s => isControlDef(s.def)) ?? pool[0];
    if (st && a.dispel(st.def.id)) traceRemoval(battle, a, st, "DISPEL", k);
  }
}

function setFeathers(k: Entity, n: number): number {
  const cap = KUJAKU.featherCap;
  const spd = { prop: "spd", value: KUJAKU.featherSpd / cap, mode: "ADD_RATE" as const };
  return setStackedStatus(k, featherDef(), n, cap, k.id,
    [{ prop: "efh", value: KUJAKU.featherHit, mode: "FIXED" }, ...(n >= cap ? [spd] : [])]);
}

function gainFeather(battle: any, k: Entity, reason: string): void {
  const before = feathersOf(k);
  if (!k.alive || inBloom(k) || before >= KUJAKU.featherCap) return;
  const stacks = setFeathers(k, before + 1);
  battle.trace.push({ t: "STACKS", id: k.id, status: FEATHER_ID, name: "孔雀翎", stacks, gained: 1, skill: PASSIVE, reason });
  if (!passiveSuppressed(k)) dispelAllies(battle, k);
}

/** L5: +1% ATK per 1% effect hit while in Bloom (rebuilt from the live value). */
export function refreshBloomAtk(k: Entity): void {
  k.removeModifiersBySource(ATK_TAG);
  if (!k.alive || !inBloom(k) || passiveSuppressed(k)) return;
  k.addModifier({ prop: "atk", value: k.prop("efh"), mode: "ADD_RATE", source: ATK_TAG });
}

function enterBloom(battle: any, k: Entity): void {
  setFeathers(k, 0);
  let wasControlled = false;
  for (const st of k.statuses.filter(s => isDebuffOrControl(s.def))) {
    if (!k.expireStatus(st)) continue;
    wasControlled ||= isControlDef(st.def);
    traceRemoval(battle, k, st, "REMOVE", k);
  }
  const def = bloomDef();
  const turns = wasControlled ? KUJAKU.bloomTurnsControlled : KUJAKU.bloomTurns;
  k.addStatus(def, k.id, 1, turns, [
    { prop: "cri", value: KUJAKU.bloomCrit, mode: "FIXED" }, { prop: "efh", value: KUJAKU.bloomHit, mode: "FIXED" },
  ], 1);
  setNote(k, N_FIRST, 1);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: k.id, status: def.id, name: def.name, category: def.category, duration: turns, known: true, skill: PASSIVE });
  syncForm(battle, k);
}

function onOwnTurnStart(battle: any, k: Entity): void {
  if (!inBloom(k) && feathersOf(k) >= KUJAKU.featherCap) enterBloom(battle, k);
  if (inBloom(k)) k.addStatus(wardDef(), k.id, 1, 1, [], 1);
}

// ───────────────────────── Bloom skills ─────────────────────────

/** Skill table of the current stance; the Bloom skills keep the ids and indexes, so the KB AI rows still find them. */
export function syncForm(battle: any, k: Entity): void {
  const bloom = inBloom(k);
  const swapped = k.skills.some((s: any) => s?.bloomOf);
  if (bloom !== swapped) {
    k.skills = k.skills.map((s: any) => (!bloom ? s?.bloomOf ?? s
      : s?.ir?.id === "550_01" ? bloomSlash(s) : s?.ir?.id === "550_03" ? bloomDance(s) : s));
    battle.trace.push({ t: "SKILL_TABLE_SWAP", id: k.id, form: bloom ? "开屏" : "常态", skills: k.skills.map((s: any) => s.name) });
  }
  refreshBloomAtk(k);
}

const formIr = (orig: any, o: Record<string, unknown>): any =>
  ({ ...orig.ir, statusRefs: [], controlRefs: [], sentences: [], unparsed: [], levelScale: [], field: null, ...o });

const hit = (battle: any, k: Entity, name: string, n: number, victims: Entity[], ratio: number): Promise<void> =>
  battle.withinResolution({ id: "HIT:" + name + "#" + n, type: "HIT" }, async () => {
    for (const v of victims) if (v.alive && k.alive) await battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL, 1, null);
  });

function beginCast(battle: any, k: Entity, sk: any, target: Entity | null, cost: number, hits: number): void {
  k.usedSkills.add(sk.name);
  battle.trace.push({ t: "SKILL_CAST", actor: k.id, skill: sk.name, cost, target: target?.id ?? null, hits });
  refreshBloomAtk(k);
}

function bloomSlash(orig: any): any {
  const sk: any = {
    ...orig, name: SLASH, bloomOf: orig,
    ir: formIr(orig, { name: SLASH, damage: [{ ratio: KUJAKU.slashRatio * 100, type: DamageType.NORMAL, base: "atk" }], targeting: ["敌方目标"] }),
    execute: async (battle: any, k: Entity, target: Entity) => {
      const v = target?.alive && target.teamId !== k.teamId ? target : targetableFoes(battle, k)[0];
      beginCast(battle, k, sk, v ?? null, 0, 1);
      if (!v) return;
      recordCast(k, SLASH, { targetId: v.id, paid: 0, fellBack: false });
      await hit(battle, k, SLASH, 1, [v], KUJAKU.slashRatio);
      if (k.alive) await disarm(battle, k, v, KUJAKU.slashDisarm, KUJAKU.disarmTurns, SLASH);
    },
  };
  return sk;
}

/** Units whose DEF-piercing slashes are running (read by the BEFORE_DAMAGE handler). */
const piercing = new WeakSet<Entity>();

async function dance(battle: any, k: Entity): Promise<void> {
  const isFirst = noteValue(k, N_FIRST) !== null;
  setNote(k, N_FIRST, null);
  const hits = KUJAKU.danceHits * (isFirst ? 2 : 1);
  for (let n = 1; n <= hits && k.alive; n++) {
    const foes = targetableFoes(battle, k);
    await hit(battle, k, DANCE, n, foes, KUJAKU.danceRatio);
    if (n === 1 && k.alive) for (const v of foes) await disarm(battle, k, v, KUJAKU.danceDisarm, KUJAKU.danceDisarmTurns, DANCE);
  }
  piercing.add(k);
  try {
    for (let n = 1; n <= KUJAKU.extraHits && k.alive; n++) await hit(battle, k, DANCE, hits + n, targetableFoes(battle, k), KUJAKU.extraRatio);
  } finally { piercing.delete(k); }
}

function bloomDance(orig: any): any {
  const sk: any = {
    ...orig, name: DANCE, cost: KUJAKU.danceCost, bloomOf: orig,
    ir: formIr(orig, { name: DANCE, cost: KUJAKU.danceCost, orb: { gain: 0, cost: KUJAKU.danceCost }, hits: KUJAKU.danceHits,
      damage: [{ ratio: KUJAKU.danceRatio * 100, type: DamageType.NORMAL, base: "atk" }], targeting: ["敌方全体"] }),
    pickTarget: (_battle: any, _self: Entity, enemies: Entity[]) => enemies[0] ?? null,
    execute: async (battle: any, k: Entity, target: Entity, _ctx?: any, opts?: { free?: boolean }) => {
      const cost = bettingCostOf(battle, k, sk);
      beginCast(battle, k, sk, target ?? null, cost, KUJAKU.danceHits);
      const paid = await payOrFallback(battle, k, sk, cost, target, !!opts?.free);
      recordCast(k, DANCE, { targetId: target?.id ?? k.id, paid: paid && !opts?.free ? cost : 0, fellBack: !paid });
      if (paid) await dance(battle, k);
    },
  };
  return sk;
}

// ───────────────────────── 迷离之境: the Feather Barrier ─────────────────────────

export const barrierOf = (battle: any, k: Entity): any =>
  fieldsOf(battle).find(f => f.kind === "BARRIER" && f.name === BARRIER_NAME && f.ownerId === k.id) ?? null;

/** -30% effect RES on every living enemy of an open barrier (rebuilt; also reaches new and revived units). */
function syncBarrierRes(battle: any, k: Entity): void {
  const source = RES_TAG + ":" + k.id;
  const isOpen = !!barrierOf(battle, k);
  for (const e of battle.allEntities() as Entity[]) {
    e.removeModifiersBySource(source);
    if (isOpen && e.alive && e.teamId !== k.teamId) e.addModifier({ prop: "efr", value: -KUJAKU.barrierRes, mode: "FIXED", source });
  }
}

export function openBarrier(battle: any, k: Entity): void {
  const st: any = createField(battle, k, {
    kind: "BARRIER", name: BARRIER_NAME, duration: KUJAKU.barrierTurns, durationSource: "CLAUSE", auras: [],
    evidence: "创造2回合的雀羽结界（按孔雀明王自身回合计）",
  });
  if (!st) return;
  st.expiresTurn = Number.MAX_SAFE_INTEGER;   // counted on her own turn ends (tickBarrier)
  st.ownerTurnsLeft = bearerTurns(battle, k, KUJAKU.barrierTurns);
  syncBarrierRes(battle, k);
}

function closeBarrier(battle: any, k: Entity, reason: string): void {
  const st = barrierOf(battle, k);
  if (!st) return;
  clearField(battle, st, reason);
  syncBarrierRes(battle, k);
}

function tickBarrier(battle: any, k: Entity): void {
  const st = barrierOf(battle, k);
  if (st && --st.ownerTurnsLeft <= 0) closeBarrier(battle, k, "EXPIRED");
}

function barrierCuts(battle: any, k: Entity, ctx: any): void {
  const res = ctx.result, src: Entity | undefined = ctx.input.source;
  if (res.ignoresModifiers || !barrierOf(battle, k)) return;
  const isDirect = res.type !== DamageType.INDIRECT && res.type !== DamageType.CONDUCTION;
  if (src && src.teamId !== k.teamId && isDirect && !isAoeHit(battle, src)) res.final *= 1 - KUJAKU.barrierSingle;
  if (ctx.input.target.id === k.id) res.final *= 1 - KUJAKU.barrierSelf;
}

async function barrierAnswer(battle: any, k: Entity, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.input?.target, src: Entity | undefined = ctx?.input?.source;
  if (!v || !src?.alive || v.teamId !== k.teamId || src.teamId === k.teamId || isSummonUnit(v) || !barrierOf(battle, k)) return;
  const before = v.hp + Number(ctx.result?.applied ?? 0);
  const others = (battle.teams[k.teamId].members as Entity[]).filter(e => e.alive && !isSummonUnit(e) && e.id !== v.id);
  if (others.some(e => e.hp < before)) return;
  await disarm(battle, k, src, KUJAKU.barrierDisarm, KUJAKU.disarmTurns, REALM);
}

async function afterCast(battle: any, k: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || (x?.id !== "550_01" && x?.id !== "550_03") || !isKujaku(k)) return false;
  if (!k.alive) return true;
  if (x.id === "550_01") {
    if (target && target.teamId !== k.teamId) await disarm(battle, k, target, KUJAKU.basicDisarm, KUJAKU.disarmTurns, x.name);
    return true;
  }
  openBarrier(battle, k);
  gainFeather(battle, k, REALM);
  for (const v of targetableFoes(battle, k)) await disarm(battle, k, v, KUJAKU.barrierDisarm, KUJAKU.disarmTurns, REALM);
  return true;
}

// ───────────────────────── installation ─────────────────────────

function installGlobals(battle: any): void {
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:550:no-basic", EV.SKILL_SELECT, forbidBasic);
  ensureGlobalHandler(battle, "betting:550:disarm-dispelled", EV.STATUS_REMOVE, (ctx: any) => onDisarmDispelled(battle, ctx));
  ensureGlobalHandler(battle, "betting:550:weak-basic", EV.BEFORE_DAMAGE, (ctx: any) => {
    const src: Entity | undefined = ctx?.input?.source;
    if (!src?.hasStatus(WEAK_ID) || ctx.result.ignoresModifiers) return;
    const sk = currentSkillOf(battle, src);
    if (sk && sk === basicOf(src)) ctx.result.final *= 1 - KUJAKU.weakBasic;
  });
}

function installUnit(battle: any, k: Entity): void {
  const reg = (key: string, code: string, fn: (ctx: any) => Promise<void> | void, passive: boolean, range: "ALL" | "SELF" = "ALL") =>
    registerOwnerHandler(battle, "betting:550:" + key + ":" + k.id, k.id, code, fn, range, { passive });
  const own = (ctx: any): boolean => ctx?.actor?.id === k.id && isRealTurn(ctx);
  // Passive 羽化
  reg("start", EV.BATTLE_START, () => gainFeather(battle, k, "战斗开始"), true, "SELF");   // dispatched once per unit
  reg("turn-start", EV.TURN_START, ctx => { if (own(ctx)) onOwnTurnStart(battle, k); }, true);
  reg("turn-end", EV.TURN_END, ctx => { if (own(ctx)) gainFeather(battle, k, "回合结束"); }, true);
  reg("bloom-end", EV.STATUS_EXPIRE, ctx => { if (ctx?.entity?.id === k.id && ctx.status === BLOOM_ID) gainFeather(battle, k, "开屏结束"); }, true);
  // Stance upkeep and the barrier (active skill): not stopped by passive suppression
  for (const code of [EV.TURN_START, EV.STATUS_ADD, EV.STATUS_REMOVE, EV.STATUS_EXPIRE, EV.REVIVE]) {
    reg("sync:" + code, code, () => syncForm(battle, k), false);
  }
  for (const code of [EV.TURN_START, EV.REVIVE]) reg("res:" + code, code, () => { if (barrierOf(battle, k)) syncBarrierRes(battle, k); }, false);
  reg("senki", EV.BATTLE_START, () => openBarrier(battle, k), false, "SELF");
  reg("barrier-tick", EV.TURN_END, ctx => { if (own(ctx)) tickBarrier(battle, k); }, false);
  reg("cuts", EV.BEFORE_DAMAGE, ctx => { if (ctx?.result && ctx.input?.target) barrierCuts(battle, k, ctx); }, false);
  reg("answer", EV.AFTER_DAMAGE, ctx => barrierAnswer(battle, k, ctx), false);
  reg("pierce", EV.BEFORE_DAMAGE, ctx => {
    if (ctx?.input?.source?.id !== k.id || !piercing.has(k) || ctx.result.type !== DamageType.NORMAL) return;
    const def = Math.max(0, ctx.input.target.prop("def"));
    ctx.result.final *= (300 + def) / (300 + Math.max(0, def - KUJAKU.extraPierce));
  }, false);
  // Global: a dead owner's own handlers are skipped.
  ensureGlobalHandler(battle, "betting:550:death:" + k.id, EV.DEATH, (ctx: any) => {
    if (ctx?.target?.id === k.id) closeBarrier(battle, k, "OWNER_DEAD");
  });
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isKujaku);
  if (!units.length) return [];
  installGlobals(battle);
  return units.map(k => {
    installUnit(battle, k);
    return { entityId: k.id, mechanic: "Feathers (+15% effect hit each, +50% SPD at 5, each gain dispels 1 per ally) · Bloom at 5 (3 own turns: +40% crit, +75% effect hit, ATK +1% per 1% effect hit, immune in her own turns, 流羽斩 200% / 雀舞斩棘 4-8 x 45% + 2 x 60%) · Feather Barrier 2 own turns (enemies -30% RES / single-target damage, she takes -30%, 40% disarm on the attacker of the lowest-HP ally) · disarmed units cannot use the basic attack" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "550_01": { note: "流羽风: the 30% disarm (bearer turns) runs in betting-kujaku-myoo550.ts afterCast; stance reference dropped", patch: { controlRefs: [], statusRefConditionOnly: [0] } },
    "550_02": { note: "羽化: Feathers and Bloom run in betting-kujaku-myoo550.ts (inert compiled 5503_1 / 5504_1 slots)", patch: { statusRefConditionOnly: [0, 1, 2, 3] } },
    "550_03": { note: "迷离之境: the barrier, the Feather and the disarm run in betting-kujaku-myoo550.ts (the compiled field was empty)", patch: { field: null, statusRefConditionOnly: [0, 1], targeting: ["自身"] } },
  }),
  afterCast,
  install,
};
