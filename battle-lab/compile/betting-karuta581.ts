// compile/betting-karuta581.ts — 歌留多 (SSR 581, Global "Karuta") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 581_01..581_03 (+ upgrade lines), buffs 5811_1 花忆 / 5812_1 猪鹿蝶, tips_5 间接伤害, tips_15 维持,
// KB AI row 581; vdlonmyoji hero/581 (user-trusted): same text, no awakened line, and the sub-skill 雨四光 (300%, missing in
// the KB); onmyojicltl.wordpress.com (test server, 2025-02-19): same. m.ali213.net guide: 雨四光 comes once before the
// bearer's turn, all 花忆 goes after that turn.
// November 2026 rework: official patch note of 2026-11-24 (yys.163.com) and the official hero database (current text).
//   青短 (581_01) · 125% ATK indirect (L5), then 1 花忆.
//   猪鹿蝶 (581_02, passive, sealed by passive suppression) · indirect damage of Karuta's skills +50%; casting 五光斩 puts the mark on
//        the chosen target, no duration. L2: an enemy that takes indirect damage while no mark is on the field gets it. L3: while it
//        exists Karuta takes -60% damage, other allies -35%. L4: every 3rd indirect hit on the bearer gives it 封札 for 2 turns (its turns
//        do not advance the onibi gauge). L5: attacks on a target with 6 花忆 ignore 180 DEF.
//        The mark: unique; bearer's damage -40%; when the bearer takes indirect damage it loses 1 onibi and every enemy gets 1 花忆 (once
//        per action, max 3 before Karuta's turn starts); when it is removed, Karuta +50% bar.
//   五光斩 (581_03, 3 onibi) · 2 花忆 on the target, 350% (L5) indirect on it, 195% indirect on every other enemy. L2 (not
//        part of the passive): an enemy that damages Karuta gets 2 花忆.
//   雨四光 · 300% indirect, heals Karuta and the lowest ally for 40% of Karuta's ATK. When Karuta takes damage: free, at half damage, on the
//        bearer of the mark first, max 3 before Karuta's turn starts.
//   花忆 · max 6, healing received -10% each. At 6: 雨四光, once until the bearer's next turn starts; all stacks go after the
//        bearer's turn (below 6 they stay).
//   AI · compiled KB rows kept: 五光斩 whenever affordable, on the enemy with the highest HP; else 青短.
// Readings (unverified — listed in the coverage note):
//   · 花忆 and 猪鹿蝶 are 通用 (neither buff nor debuff): no effect-RES contest, no dispel. 封札 is a debuff: contested. Each Karuta counts
//     her own 花忆.
//   · Every end of the mark on its bearer is a removal (bearer defeated, moved to a new target, wiped).
//   · Indirect damage of anybody counts, one hit = one damage. The hit that places the mark by L2 does not trigger it. Each 雨四光 is an
//     action of its own.
//   · 雨四光 comes when the running skill is over, not between its hits, and needs Karuta able to cast (else it is lost). The free ones: one
//     per damage taken; nobody marked = the damage source; they are not the "once until the bearer's turn" one.
//   · "Lowest ally" = lowest HP ratio among the other allies.
//   · 2 花忆 per damage instance, soul and indirect damage of an enemy included; not for the lethal one.
//   · +50% multiplies those hits; soul damage gets neither it nor the DEF ignore. With two copies in a team only the first living one marks
//     (and gives the damage cut). The mark vanishes when Karuta is defeated.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, canCastSkill, type StatusDef } from "../kernel/status.ts";
import { dealDamage, type DamageInput } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  PERSIST, applyContested, bettingActive, drainOrbs, ensureGlobalHandler, foeUnits, isSummonUnit, isVictim, markDef, noteValue,
  passiveSuppressed, registerOwnerHandler, setNote, setStackedStatus, shiftBar, skillById, stacksOn, targetableFoes, untargetableInBetting,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { LOST_ID } from "./betting-oitsuki.ts";
import { countedDef, registerPierce, setCountedDef } from "./betting-pierce.ts";

export const KARUTA = Object.freeze({
  basicRatio: 125, basicStacks: 1,
  slashRatio: 350, slashOthers: 195, slashStacks: 2,
  rainRatio: 300, rainHeal: 0.4, freeRate: 0.5, freeCap: 3, cap: 6, healDownPerStack: 0.1, damagedStacks: 2,
  boarCut: 0.4, boarStacks: 1, boarOnibi: 1, boarCap: 3, boarPull: 0.5, selfCut: 0.6, allyCut: 0.35,
  sealEvery: 3, sealTurns: 2,
  indirectBonus: 0.5, defIgnore: 180,
});
export const MEMORY_ID = "bet:5811_1", BOAR_ID = "bet:5812_1", CUT_ID = "bet:581_cut", SEAL_ID = "bet:581_seal";
const BASIC_ID = "581_01", PASSIVE_ID = "581_02", SLASH_ID = "581_03";
const PASSIVE = "猪鹿蝶", MEMORY = "花忆", RAIN = "雨四光", SEAL = "封札";
/** On a bearer, one per Karuta: 雨四光 waits for the running skill to end / was used since the bearer's last turn start. */
const nDue = (k: Entity): string => `bet581:due:${k.id}=`;
const nStruck = (k: Entity): string => `bet581:struck:${k.id}=`;
/** On Karuta: free 雨四光 waiting (value = the source of the damage) / released, triggers of the mark since her last turn start, whether it
 *  triggered in this action, id of the bearer, indirect hits it took. */
const N_WAIT = "bet581:wait=", N_FREE = "bet581:free=", N_TRIGGERS = "bet581:triggers=", N_ACTED = "bet581:acted=", N_BEARER = "bet581:bearer=", N_HITS = "bet581:hits=";
const numberNote = (e: Entity, prefix: string): number => Number(noteValue(e, prefix) ?? 0);

const memoryDef = (): StatusDef => markDef({ id: MEMORY_ID, name: MEMORY, category: StatusCategory.COMMON_MARK,
  desc: "【通用、状态】上限6层，每层减疗10%；达到上限时，歌留多对携带者施放『雨四光』，并在携带者回合后全部移除。" }, StatusBook);
const boarDef = (): StatusDef => markDef({ id: BOAR_ID, name: PASSIVE, category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】唯一效果。造成伤害降低40%；受到间接伤害攻击时，失去1点鬼火并为敌方全体附加1层花忆（每次行动限1次，歌留多回合开始前限3次）。被移除时，提升歌留多50%行动条。" }, StatusBook);
const cutDef = (): StatusDef => markDef({ id: CUT_ID, name: PASSIVE + "·减伤", category: StatusCategory.COMMON_MARK,
  desc: "猪鹿蝶存在时，歌留多减伤60%，其他友方减伤35%" }, StatusBook);
const sealDef = (): StatusDef => markDef({ id: SEAL_ID, name: SEAL, category: StatusCategory.DEBUFF_MARK, durationPolicy: "TARGET_TURN",
  desc: "【减益、印记】回合结束后无法推进鬼火行动条。" }, StatusBook);

export const isKaruta = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, BASIC_ID) && !!skillById(e, PASSIVE_ID);
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;
const isOffField = (e: Entity): boolean => (e.notes ?? []).some(n => n.startsWith("offField:"));
const karutas = (battle: any): Entity[] => (battle.allEntities() as Entity[]).filter(isKaruta);
/** 唯一效果: the first living Karuta of the side is the one that marks. */
const isMarker = (battle: any, k: Entity): boolean =>
  (battle.teams[k.teamId].members as Entity[]).find(m => m.alive && isKaruta(m)) === k && !passiveSuppressed(k);

// ───────────────────────── 花忆 ─────────────────────────

export const memoriesOn = (v: Entity, k: Entity): number => stacksOn(v, MEMORY_ID, k.id);

function setMemories(battle: any, k: Entity, v: Entity, n: number, reason: string): number {
  const before = memoriesOn(v, k);
  const stacks = setStackedStatus(v, memoryDef(), n, KARUTA.cap, k.id, [{ prop: "healDown", value: KARUTA.healDownPerStack, mode: "FIXED" }]);
  if (stacks !== before) battle.trace.push({ t: "STACKS", id: v.id, src: k.id, status: MEMORY_ID, name: MEMORY, before, stacks, skill: MEMORY, reason });
  return stacks;
}

/** Adds 花忆; at the cap 雨四光 is due unless it already struck since the bearer's last turn start. */
export function addMemories(battle: any, k: Entity, v: Entity, n: number, reason: string): void {
  if (!v.alive || v.teamId === k.teamId || isOffField(v)) return;
  if (setMemories(battle, k, v, memoriesOn(v, k) + n, reason) < KARUTA.cap) return;
  if (noteValue(v, nStruck(k)) === null) setNote(v, nDue(k), 1);
}

// ───────────────────────── attacks ─────────────────────────

/** Damages dealt by Karuta's skills (souls excluded): the 180 DEF ignore reads it. */
const skillHits = new WeakSet<object>();

function strike(battle: any, k: Entity, v: Entity, ratio: number, id: string, lifesteal: any): Promise<unknown> {
  const rate = passiveSuppressed(k) ? 1 : 1 + KARUTA.indirectBonus;
  const input: DamageInput = { source: k, target: v, base: k.prop("atk") * ratio / 100, rate, type: DamageType.INDIRECT, lifesteal: lifesteal ?? null };
  skillHits.add(input);
  return battle.withinResolution({ id: "HIT:" + id, type: "HIT" }, () => dealDamage(battle, input));
}

function ignoreDef(ctx: any): void {
  const k: Entity | undefined = ctx?.input?.source;
  if (!bettingActive() || !k || !skillHits.has(ctx.input) || passiveSuppressed(k)) return;
  if (memoriesOn(ctx.input.target, k) >= KARUTA.cap) setCountedDef(ctx, countedDef(ctx.result) - KARUTA.defIgnore);
}

// ───────────────────────── the mark 猪鹿蝶 ─────────────────────────

const bearerOf = (battle: any, k: Entity): Entity | undefined =>
  foeUnits(battle, k).find(v => v.alive && stacksOn(v, BOAR_ID, k.id) > 0);

/** L3: the damage cut of the team lasts as long as the mark (and the passive of its owner). */
function syncCut(battle: any, k: Entity): void {
  const isOn = k.alive && !passiveSuppressed(k) && !!bearerOf(battle, k);
  for (const m of battle.teams[k.teamId].members as Entity[]) {
    const has = stacksOn(m, CUT_ID, k.id) > 0, wants = isOn && m.alive;
    if (has !== wants) setStackedStatus(m, cutDef(), wants ? 1 : 0, 1, k.id, [{ prop: "dmgTakenD", value: -(m === k ? KARUTA.selfCut : KARUTA.allyCut), mode: "FIXED" }]);
  }
}

/** Whatever ended the mark on its last bearer: Karuta +50% bar, once. */
function checkBearer(battle: any, k: Entity): void {
  const id = noteValue(k, N_BEARER);
  if (id !== null && String(bearerOf(battle, k)?.id) !== id) {
    setNote(k, N_BEARER, null);
    setNote(k, N_HITS, null);
    if (k.alive && !passiveSuppressed(k)) shiftBar(battle, k, KARUTA.boarPull, PASSIVE);
  }
  syncCut(battle, k);
}

export function placeBoar(battle: any, k: Entity, v: Entity): void {
  if (!isMarker(battle, k) || v.teamId === k.teamId || !v.alive || !(v.hp > 0)) return;
  const old = bearerOf(battle, k);
  if (old === v) return;
  if (old) {
    setStackedStatus(old, boarDef(), 0, 1, k.id, []);
    battle.trace.push({ t: "STATUS_EXPIRE", id: old.id, status: BOAR_ID, name: PASSIVE, reason: "MOVED" });
  }
  checkBearer(battle, k);
  setStackedStatus(v, boarDef(), 1, 1, k.id, [{ prop: "dmgDealtB", value: -KARUTA.boarCut, mode: "FIXED" }]);
  setNote(k, N_BEARER, v.id);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: v.id, status: BOAR_ID, name: PASSIVE, category: StatusCategory.COMMON_MARK, duration: null, ref: PASSIVE_ID, known: true, skill: PASSIVE });
  syncCut(battle, k);
}

/** L4: every 3rd indirect hit on the bearer gives it 封札. */
async function countHit(battle: any, k: Entity, v: Entity): Promise<void> {
  const hits = numberNote(k, N_HITS) + 1;
  setNote(k, N_HITS, hits % KARUTA.sealEvery);
  if (hits < KARUTA.sealEvery || !(v.hp > 0)) return;
  await applyContested(battle, k, v, sealDef(), null, KARUTA.sealTurns + (inOwnTurn(battle, v) ? 1 : 0), [], { skill: PASSIVE, ref: PASSIVE_ID });
}

/** An enemy of `k` took indirect damage from anybody. */
async function onIndirectHit(battle: any, k: Entity, v: Entity): Promise<void> {
  if (!k.alive || !isMarker(battle, k)) return;
  checkBearer(battle, k);
  const bearer = bearerOf(battle, k);
  if (!bearer) return placeBoar(battle, k, v);
  if (bearer !== v) return;
  await countHit(battle, k, v);
  if (noteValue(k, N_ACTED) !== null || numberNote(k, N_TRIGGERS) >= KARUTA.boarCap) return;
  setNote(k, N_ACTED, 1);
  setNote(k, N_TRIGGERS, numberNote(k, N_TRIGGERS) + 1);
  drainOrbs(battle, k, v.teamId, KARUTA.boarOnibi, PASSIVE);
  for (const e of foeUnits(battle, k)) addMemories(battle, k, e, KARUTA.boarStacks, "猪鹿蝶：携带者受到间接伤害时，为敌方全体附加1层花忆");
}

// ───────────────────────── skills ─────────────────────────

const mainTarget = (battle: any, k: Entity, primary: Entity | undefined): Entity | undefined =>
  (primary?.alive && isVictim(k, primary) ? primary : targetableFoes(battle, k)[0]);

function basicHook(x: any): Hook {
  return {
    kind: "KARUTA581_BASIC",
    run: async (battle, k, hurt, primary) => {
      const v = mainTarget(battle, k, primary);
      if (!v) return;
      hurt.push(v);
      await strike(battle, k, v, Number(x.damage?.[0]?.ratioMax ?? KARUTA.basicRatio), x.name + "#1", x.lifesteal);
      if (k.alive && isKaruta(k)) addMemories(battle, k, v, KARUTA.basicStacks, x.name);
    },
  };
}

function slashHook(x: any): Hook {
  return {
    kind: "KARUTA581_SLASH",
    run: async (battle, k, hurt, primary) => {
      const v = mainTarget(battle, k, primary);
      if (!v) return;
      const others = targetableFoes(battle, k).filter(e => e !== v);
      hurt.push(v, ...others);
      placeBoar(battle, k, v);
      addMemories(battle, k, v, KARUTA.slashStacks, x.name);
      // Hit ids "#segment.hit" as in the compiled segments: 1 = the chosen target, 2 = all-enemy part.
      await strike(battle, k, v, KARUTA.slashRatio, x.name + "#1.1", x.lifesteal);
      for (const e of others) if (k.alive && e.alive) await strike(battle, k, e, KARUTA.slashOthers, x.name + "#2.1", x.lifesteal);
    },
  };
}

function damageHook(x: any): Hook | null {
  if (!bettingActive()) return null;
  if (x?.id === BASIC_ID) return basicHook(x);
  return x?.id === SLASH_ID ? slashHook(x) : null;
}

// ───────────────────────── 雨四光 ─────────────────────────

const canRain = (k: Entity): boolean => k.alive && k.hp > 0 && canCastSkill(k.statusDefs());

/** One 雨四光 on `v`: an action of its own for the mark. */
async function rain(battle: any, k: Entity, v: Entity, rate: number, effect: string): Promise<void> {
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: RAIN, target: v.id, effect });
  setNote(k, N_ACTED, null);
  await battle.withinResolution({ id: "SKILL:" + RAIN, type: "SKILL" }, () => strike(battle, k, v, KARUTA.rainRatio * rate, RAIN + "#1", null));
  setNote(k, N_ACTED, null);
  if (!k.alive || !(k.hp > 0)) return;
  const others = (battle.teams[k.teamId].members as Entity[]).filter(m => m !== k && m.alive && m.hp > 0 && !isSummonUnit(m) && !isOffField(m));
  const lowest = others.reduce<Entity | null>((a, m) => (!a || m.hp / m.maxHp < a.hp / a.maxHp ? m : a), null);
  for (const m of [k, lowest]) if (m) await battle.heal(k, m, k.prop("atk") * KARUTA.rainHeal, {});
}

async function dueRain(battle: any, k: Entity, v: Entity): Promise<void> {
  setNote(v, nDue(k), null);
  if (!canRain(k) || !v.alive || untargetableInBetting(v)) return;
  setNote(v, nStruck(k), 1);
  await rain(battle, k, v, 1, "花忆达到上限：攻击300%间接伤害");
}

/** Damage taken: the bearer of the mark first, else whoever dealt it, else any enemy. */
async function freeRain(battle: any, k: Entity): Promise<void> {
  const [first, ...rest] = String(noteValue(k, N_WAIT) ?? "").split(",").filter(Boolean);
  setNote(k, N_WAIT, rest.length ? rest.join() : null);
  const foes = targetableFoes(battle, k);
  const v = foes.find(e => e === bearerOf(battle, k)) ?? foes.find(e => String(e.id) === first) ?? foes[0];
  if (!first || !v || !canRain(k) || numberNote(k, N_FREE) >= KARUTA.freeCap) return;
  setNote(k, N_FREE, numberNote(k, N_FREE) + 1);
  await rain(battle, k, v, KARUTA.freeRate, "受到伤害时无消耗施放，伤害降低50%");
}

/** The next waiting 雨四光: those of 6 花忆 first, then the free ones. */
function nextRain(battle: any): (() => Promise<void>) | null {
  for (const k of karutas(battle)) {
    const v = foeUnits(battle, k).find(e => noteValue(e, nDue(k)) !== null);
    if (v) return () => dueRain(battle, k, v);
  }
  const waiting = karutas(battle).find(k => noteValue(k, N_WAIT) !== null);
  return waiting ? () => freeRain(battle, waiting) : null;
}

const flushing = new WeakSet<object>();
/** Plays every waiting 雨四光, the ones they cause included (each has its limit until a turn starts, so this ends). */
async function flushRain(battle: any): Promise<void> {
  if (!bettingActive() || flushing.has(battle)) return;
  flushing.add(battle);
  try {
    for (let next = nextRain(battle); next; next = nextRain(battle)) await next();
  } finally { flushing.delete(battle); }
}

// ───────────────────────── reactions ─────────────────────────

/** 五光斩 L2: whoever damages Karuta gets 2 花忆. Any damage: a free 雨四光 waits, 3 at most before her turn. */
function onDamaged(battle: any, k: Entity, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source;
  if (!bettingActive() || ctx?.input?.target !== k || !(ctx.result?.final > 0) || !(k.hp > 0) || !isKaruta(k)) return;
  if (src && src.hp > 0) addMemories(battle, k, src, KARUTA.damagedStacks, "受到伤害时为伤害来源附加2层花忆");
  const waiting = String(noteValue(k, N_WAIT) ?? "").split(",").filter(Boolean);
  if (waiting.length + numberNote(k, N_FREE) < KARUTA.freeCap) setNote(k, N_WAIT, [...waiting, src?.id ?? 0].join());
}

async function onAfterDamage(battle: any, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.input?.target;
  if (!bettingActive() || !v || ctx.input.type !== DamageType.INDIRECT || !(ctx.result?.final > 0)) return;
  for (const k of karutas(battle)) if (k.teamId !== v.teamId) await onIndirectHit(battle, k, v);
}

const actorOf = new WeakMap<object, Entity>();
function onTurnStart(battle: any, ctx: any): void {
  const v: Entity | undefined = ctx?.actor;
  for (const k of karutas(battle)) setNote(k, N_ACTED, null);   // a tick after the last ACTION_END is over
  if (!v || !isRealTurn(ctx.type)) return;
  actorOf.set(battle, v);
  for (const k of karutas(battle)) {
    setNote(v, nStruck(k), null);
    checkBearer(battle, k);
  }
  if (isKaruta(v)) [N_FREE, N_TRIGGERS].forEach(id => setNote(v, id, null));
}

/** 封札: the bearer's turn does not advance its onibi gauge (one cell taken back before the advance; 失彩 already does it). */
function blockGauge(battle: any, ctx: any): void {
  const v = actorOf.get(battle), team = ctx?.team;
  if (!v || !team || battle.teams[v.teamId] !== team || !v.hasStatus(SEAL_ID) || v.hasStatus(LOST_ID)) return;
  team.orbs.gauge -= 1;
  battle.trace.push({ t: "ORB_GAUGE_BLOCKED", team: v.teamId, actor: v.id, status: SEAL_ID, name: SEAL });
}

async function endAction(battle: any): Promise<void> {
  for (const k of karutas(battle)) {
    setNote(k, N_ACTED, null);
    checkBearer(battle, k);
  }
  await flushRain(battle);
}

async function onTurnEnd(battle: any, ctx: any): Promise<void> {
  await flushRain(battle);
  const v: Entity | undefined = ctx?.actor;
  if (!v?.alive || !isRealTurn(ctx.type)) return;
  for (const k of karutas(battle)) if (memoriesOn(v, k) >= KARUTA.cap) setMemories(battle, k, v, 0, "携带者回合后全部移除");
}

/** The bearer is gone (+50% bar), or Karuta: her mark and the cut vanish. */
function onDeath(battle: any, ctx: any): void {
  const dead: Entity | undefined = ctx?.target;
  if (!dead?.dead) return;
  if (isKaruta(dead)) {
    for (const v of foeUnits(battle, dead)) setStackedStatus(v, boarDef(), 0, 1, dead.id, []);
    [N_WAIT, N_FREE, N_TRIGGERS, N_ACTED].forEach(id => setNote(dead, id, null));
  }
  karutas(battle).forEach(k => checkBearer(battle, k));
}

function install(battle: any, entities: Entity[]): Installed {
  const units = bettingActive() ? entities.filter(isKaruta) : [];
  if (!units.length) return [];
  memoryDef(); boarDef(); cutDef(); sealDef();
  installTurnTracker(battle);
  registerPierce(battle, "betting:581:pierce", ignoreDef);
  ensureGlobalHandler(battle, "betting:581:turn-start", EV.TURN_START, (ctx: any) => onTurnStart(battle, ctx));
  ensureGlobalHandler(battle, "betting:581:skill-end", EV.SKILL_END, () => flushRain(battle));
  ensureGlobalHandler(battle, "betting:581:action-end", EV.ACTION_END, () => endAction(battle));
  ensureGlobalHandler(battle, "betting:581:indirect", EV.AFTER_DAMAGE, (ctx: any) => onAfterDamage(battle, ctx));
  ensureGlobalHandler(battle, "betting:581:gauge", EV.ORB_GAUGE_ADVANCE, (ctx: any) => blockGauge(battle, ctx));
  ensureGlobalHandler(battle, "betting:581:turn-end", EV.TURN_END, (ctx: any) => onTurnEnd(battle, ctx));
  ensureGlobalHandler(battle, "betting:581:death", EV.DEATH, (ctx: any) => onDeath(battle, ctx));
  return units.map(k => {
    registerOwnerHandler(battle, "betting:581:damaged:" + k.id, k.id, EV.AFTER_DAMAGE, (ctx: any) => onDamaged(battle, k, ctx), "ALL", { passive: false });
    return {
      entityId: k.id,
      mechanic: "花忆 (max 6, healing -10% each; 6 ⇒ 雨四光 300% indirect once until the bearer's turn, all removed after it), 2 on whoever damages Karuta, who strikes back with 雨四光 at half damage (3 per turn) · 猪鹿蝶: bearer -40% damage, -1 onibi and +1 花忆 to all on indirect damage, 封札 every 3rd hit, damage taken -60% / -35% for the team, +50% bar when it goes · indirect +50%, 180 DEF ignored at 6 花忆 · 五光斩 350% / 195% indirect",
    };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "581_02": { note: "猪鹿蝶: the mark, the team damage cut, 封札, +50% indirect and the DEF ignore run in betting-karuta581.ts", patch: { statusRefConditionOnly: [0] } },
    "581_03": { note: "五光斩: 350% on the target and 195% on the others are dealt once each by betting-karuta581.ts (compiled: 155% + 195% on the target); 花忆 is counted there", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  install,
};
