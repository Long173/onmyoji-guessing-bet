// compile/betting-higanbana358.ts — 夜溟彼岸花 (SP 358, Global "Nightveil Higanbana") at max skill level. MAX (betting) only.
//
// Sources: data/kb/shikigami.full.json 358_01..358_03 (+ upgrade lines), buff_3581_1 溟花 / buff_3582_1 溟种, tips_35831 沉眠 /
// tips_7 先机 / tips_11 唯一效果 / tips_21 失去, data/kb/en-text.json (Global: Dark Seed / Dark Blossom / Deep Slumber), KB AI
// row 358; vdlonmyoji hero 358 (sub-skills 3584 火照之路 and 3585 花烬: numbers the KB lacks; no awakened line).
// Before this module: only the damage of 358_01 / 358_03 ran. Crimson Wither put its own seeds and blossoms on herself and
// did nothing else; the total ATK reduction and the SPD of 358_03 were missing.
//   落溟 Sunken Abyss (358_01) · 125% ATK (L5), KB target rule (a unit below 20% HP first): compiled, kept.
//   赤色凋零 Crimson Wither (358_02, 0 onibi, one Nightveil per side; also at battle start, L5) · loses 40% of her current HP,
//        6 Dark Seeds on the enemies, each on a unit with the fewest; she enters Deep Slumber. Blocked with Dark Blossoms.
//        Deep Slumber: cannot act; immune to damage, debuffs, control and banishment. Her turn starts => all seeds come
//        back as Dark Blossoms (max 3, +1 per earlier awakening, L4) and she wakes, able to act in that turn. No seed left
//        => she loses her blossoms and wakes. Each awakening: +10% ATK for good (max 3, L2).
//   溟种 Dark Seed · end of the bearer's turn: 100% of her ATK per seed; immune or fully absorbed by a shield => +1 blossom.
//   溟花 Dark Blossom (max 10) · each one gained heals her 10% of max HP; after her attack she casts Path of Glowing Fire.
//   火照之路 Path of Glowing Fire (3584) · one 80% ATK attack per blossom on the target, the k-th one also on k-1 random
//        other enemies; then no blossom left and +25% action bar.
//   殛尽黄泉 (358_03, 3 onibi) · 140% ATK on all enemies (compiled); total ATK -30% for 1 turn; +50 SPD for 1 turn (L5).
//   AI   · KB row 358: below 40% HP => Crimson Wither (when castable), else 358_03, else the normal attack. Hand-written.
// Readings (unverified — listed in the coverage note):
//   · "回合结束时" = the end of the bearer's own real turn. Each seed is its own normal hit (DEF, crit, souls), not an attack.
//   · A seed whose bearer falls is gone; the last one gone ends the Deep Slumber ("溟种全部被清除时").
//   · Seeds may land on targetable enemy summons ("敌方"); ties are random.
//   · The target already dead (or an ally hit under Confusion) => the path opens on a random living enemy.
//   · Total ATK -30% = 30% off the ATK the enemy has when it lands; contested by effect hit / RES. It lasts through the
//     enemy's next turn end, her SPD through her next turn.
// Not modelled: 花烬 Flower Ash (3585: 1 onibi, the bearer and one ally lose 1 seed each). No AI row makes a bearer cast it.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import { dealDamage, healTarget, loseHp } from "../kernel/damage.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  applyContested, bettingActive, ensureGlobalHandler, isSummonUnit, markDef, noteValue, PERSIST, registerOwnerHandler, setNote,
  setStackedStatus, shiftBar, skillById, stacksOn, STATUS_TICK_TAG, targetableFoes, isVictim
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";
import { randomHitTarget } from "./betting-random-hit.ts";

export const NIGHTVEIL = Object.freeze({
  hpCost: 0.4, seeds: 6, seedRatio: 1, recoverCap: 3, wakeAtk: 0.1, wakeAtkCap: 3,
  blossomCap: 10, blossomHeal: 0.1, pathRatio: 0.8, pathBar: 0.25,
  atkDown: 0.3, atkDownTurns: 1, speed: 50, speedTurns: 1, witherBelow: 0.4,
});
const BASIC = "358_01", WITHER = "358_02", ULT = "358_03";
const WITHER_NAME = "赤色凋零", PATH_NAME = "火照之路", ULT_NAME = "殛尽黄泉";
export const SEED_ID = "bet:3582_1", BLOSSOM_ID = "bet:3581_1", SLUMBER_ID = "bet:tips_35831";
export const WAKE_ATK_ID = "bet:358_wake", ATK_DOWN_ID = "bet:358_atkdown", SPEED_ID = "bet:358_speed";
const N_WAKES = "betting:358:wakes=";
const SEED_CAP = 99;   // the text gives no limit

const seedDef = (): StatusDef => markDef({ id: SEED_ID, name: "溟种", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】回合结束时，每有1层溟种受到夜溟彼岸花攻击100%伤害；若该伤害被免疫或被护盾完全吸收，则额外为夜溟彼岸花增加1层溟花。" }, StatusBook);
const blossomDef = (): StatusDef => markDef({ id: BLOSSOM_ID, name: "溟花", category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】获得时每层治疗自身生命上限10%的生命，上限10层；携带溟花时，攻击后施放『火照之路』。" }, StatusBook);
const slumberDef = (): StatusDef => markDef({ id: SLUMBER_ID, name: "沉眠", category: StatusCategory.BUFF_STATE,
  preventsAction: true, immuneTo: ["DAMAGE", "DEBUFF", "CONTROL", "BANISH"],
  desc: "处于无法动作状态，免疫伤害、减益效果、控制效果和放逐；溟种全部被清除时移除自身所有溟花，并离开沉眠。" }, StatusBook);
const wakeAtkDef = (): StatusDef => markDef({ id: WAKE_ATK_ID, name: "赤色凋零·攻击", category: StatusCategory.BUFF_MARK,
  desc: "每次离开沉眠后，永久增加10%攻击，上限3层。" }, StatusBook);
const atkDownDef = (): StatusDef => markDef({ id: ATK_DOWN_ID, name: "殛尽黄泉·减攻", category: StatusCategory.DEBUFF_STATE,
  durationPolicy: "TARGET_TURN", dispellable: true, removable: true, desc: "总攻击降低30%，持续1回合。" }, StatusBook);
const speedDef = (): StatusDef => markDef({ id: SPEED_ID, name: "殛尽黄泉·速度", category: StatusCategory.BUFF_STATE,
  durationPolicy: "TARGET_TURN", dispellable: true, removable: true, desc: "速度增加50点，持续1回合。" }, StatusBook);

export const isNightveil = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, WITHER) && !!skillById(e, ULT);
export const isAsleep = (h: Entity): boolean => h.hasStatus(SLUMBER_ID);
export const blossomsOf = (h: Entity): number => stacksOn(h, BLOSSOM_ID, h.id);
export const seedsOn = (v: Entity, h: Entity): number => stacksOn(v, SEED_ID, h.id);
export const wakesOf = (h: Entity): number => Number(noteValue(h, N_WAKES) ?? 0);
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;
/** `n` turns of the bearer; a turn already running is not counted. */
const bearerTurns = (battle: any, e: Entity, n: number): number => n + (inOwnTurn(battle, e) ? 1 : 0);
/** 唯一效果: only the first living Nightveil of a side can use Crimson Wither. */
const runsWither = (battle: any, h: Entity): boolean =>
  (battle.teams[h.teamId].members as Entity[]).find(m => m.alive && isNightveil(m))?.id === h.id;
const carriers = (battle: any, h: Entity): Entity[] =>
  (battle.allEntities() as Entity[]).filter(v => v.alive && seedsOn(v, h) > 0);

function pickOne(battle: any, pool: Entity[], tag: string): Entity {
  if (pool.length === 1) return pool[0];
  battle.rng.expect("betting:358:" + tag);
  return battle.rng.pick(pool);
}

// ───────────────────────── seeds and blossoms ─────────────────────────

function setSeeds(battle: any, h: Entity, v: Entity, n: number, reason: string): void {
  const from = seedsOn(v, h);
  setStackedStatus(v, seedDef(), n, SEED_CAP, h.id, []);
  battle.trace.push({ t: "STACKS", id: v.id, status: SEED_ID, name: "溟种", from, stacks: seedsOn(v, h), skill: reason, ref: "buff_3582_1" });
}

function setBlossoms(battle: any, h: Entity, n: number, reason: string): void {
  const from = blossomsOf(h);
  const next = setStackedStatus(h, blossomDef(), n, NIGHTVEIL.blossomCap, h.id, []);
  if (next !== from) battle.trace.push({ t: "STACKS", id: h.id, status: BLOSSOM_ID, name: "溟花", from, stacks: next, skill: reason, ref: "buff_3581_1" });
}

/** +n Dark Blossoms (max 10); each one really gained heals 10% of her max HP. */
export async function gainBlossoms(battle: any, h: Entity, n: number, reason: string): Promise<void> {
  const from = blossomsOf(h);
  setBlossoms(battle, h, from + n, reason);
  const gained = blossomsOf(h) - from;
  if (gained > 0) await healTarget(battle, h, h, h.maxHp * NIGHTVEIL.blossomHeal * gained);
}

/** Takes every Dark Seed of `h` back and returns how many there were. */
function collectSeeds(battle: any, h: Entity, reason: string): number {
  const from = carriers(battle, h);
  const n = from.reduce((s, v) => s + seedsOn(v, h), 0);
  for (const v of from) setSeeds(battle, h, v, 0, reason);
  return n;
}

// ───────────────────────── Crimson Wither / Deep Slumber ─────────────────────────

/** The cast itself: HP loss, 6 seeds, Deep Slumber. */
export function wither(battle: any, h: Entity, reason: string): void {
  if (!h.alive || !runsWither(battle, h) || blossomsOf(h) > 0 || isAsleep(h)) return;
  const foes = targetableFoes(battle, h);
  if (!foes.length) return;
  loseHp(battle, h, h.hp * NIGHTVEIL.hpCost);
  for (let i = 0; i < NIGHTVEIL.seeds; i++) {
    const fewest = Math.min(...foes.map(v => seedsOn(v, h)));
    const v = pickOne(battle, foes.filter(f => seedsOn(f, h) === fewest), "seed");
    setSeeds(battle, h, v, fewest + 1, reason);
  }
  h.addStatus(slumberDef(), h.id, 1, PERSIST, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: h.id, dst: h.id, status: SLUMBER_ID, name: "沉眠", category: StatusCategory.BUFF_STATE, known: true, skill: reason });
}

/** Leaves Deep Slumber: +10% ATK for good (max 3) and one more blossom recoverable next time. */
function wake(battle: any, h: Entity, reason: string): void {
  const st = h.statuses.find(s => s.def.id === SLUMBER_ID);
  if (!st || !h.expireStatus(st)) return;
  battle.trace.push({ t: "STATUS_REMOVE", id: h.id, status: SLUMBER_ID, name: "沉眠", by: "REMOVE", src: h.id, skill: WITHER_NAME, reason });
  setNote(h, N_WAKES, wakesOf(h) + 1);
  setStackedStatus(h, wakeAtkDef(), wakesOf(h), NIGHTVEIL.wakeAtkCap, h.id, [{ prop: "atk", value: NIGHTVEIL.wakeAtk, mode: "ADD_RATE" }]);
}

async function onOwnTurnStart(battle: any, h: Entity): Promise<void> {
  if (!isAsleep(h)) return;
  const cap = NIGHTVEIL.recoverCap + wakesOf(h);
  const recovered = collectSeeds(battle, h, "回收溟种");
  await gainBlossoms(battle, h, Math.min(recovered, cap), "回收溟种");
  wake(battle, h, "OWN_TURN_START");
}

/** No Dark Seed left while she sleeps: her blossoms go and she wakes. */
function checkCleared(battle: any, h: Entity): void {
  if (!bettingActive() || !h.alive || !isAsleep(h) || carriers(battle, h).length > 0) return;
  setBlossoms(battle, h, 0, "溟种全部被清除");
  wake(battle, h, "SEEDS_CLEARED");
}

/** End of a bearer's turn: one hit per seed; an immune or fully absorbed one gives a blossom. */
async function seedTick(battle: any, h: Entity, v: Entity): Promise<void> {
  const seeds = seedsOn(v, h);
  for (let i = 0; i < seeds && v.alive && h.alive; i++) {
    const r = await dealDamage(battle, { source: h, target: v, base: h.prop("atk") * NIGHTVEIL.seedRatio, rate: 1, type: DamageType.NORMAL, skillTag: STATUS_TICK_TAG + "358" });
    if (!(r.applied > 0) && h.alive) await gainBlossoms(battle, h, 1, "溟种·免疫或护盾吸收");
  }
}

function onDeath(battle: any, h: Entity, dead: Entity | undefined): void {
  if (!bettingActive() || !dead) return;
  if (dead.id === h.id) {
    collectSeeds(battle, h, "夜溟彼岸花被击败");
    for (const st of h.statuses.filter(s => s.def.id === SLUMBER_ID || s.def.id === BLOSSOM_ID)) h.expireStatus(st);
    return;
  }
  if (seedsOn(dead, h) > 0) setSeeds(battle, h, dead, 0, "携带者被击败");
  checkCleared(battle, h);
}

// ───────────────────────── Path of Glowing Fire ─────────────────────────

function shuffledOthers(battle: any, foes: Entity[], main: Entity, n: number): Entity[] {
  const pool = foes.filter(f => f.id !== main.id);
  const out: Entity[] = [];
  while (out.length < n && out.length < pool.length) out.push(pickOne(battle, pool.filter(f => !out.includes(f)), "path"));
  return out;
}

export async function glowingPath(battle: any, h: Entity, target: Entity | undefined): Promise<void> {
  const blossoms = blossomsOf(h);
  if (!h.alive || !(blossoms > 0)) return;
  const first = targetableFoes(battle, h);
  let main = target?.alive && isVictim(h, target) ? target : first.length ? pickOne(battle, first, "path-target") : null;
  battle.trace.push({ t: "SKILL_CAST", actor: h.id, skill: PATH_NAME, cost: 0, target: main?.id ?? null, hits: blossoms });
  for (let k = 0; k < blossoms && h.alive; k++) {
    const foes = targetableFoes(battle, h);
    if (!main?.alive) main = foes.length ? pickOne(battle, foes, "path-target") : null;
    if (!main) break;
    const victims = [main, ...shuffledOthers(battle, foes, main, k)];
    await battle.withinResolution({ id: "HIT:" + PATH_NAME + "#" + (k + 1), type: "HIT" }, async () => {
      for (const v of victims) {
        const hit = v === main ? v : randomHitTarget(battle, h, v);
        if (hit.alive && h.alive) await dealDamage(battle, { source: h, target: hit, base: h.prop("atk") * NIGHTVEIL.pathRatio, rate: 1, type: DamageType.NORMAL, skillTag: PATH_NAME });
      }
    });
  }
  setBlossoms(battle, h, 0, PATH_NAME);
  if (h.alive) shiftBar(battle, h, NIGHTVEIL.pathBar, PATH_NAME);
}

// ───────────────────────── 358_03 ─────────────────────────

/** 总攻击: `share` of the ATK the unit has now, as a rate next to its other ATK rates (this debuff excluded). */
function totalAtkCut(v: Entity, share: number): number {
  const own = v.statuses.find(s => s.def.id === ATK_DOWN_ID);
  const rate = v.effects.filter(e => e.prop === "atk" && e.mode === "ADD_RATE" && !(own && e.source.startsWith(own.tag + ":")))
    .reduce((s, e) => s + e.value, 0);
  return -share * Math.max(0, 1 + rate);
}

async function afterUlt(battle: any, h: Entity): Promise<void> {
  for (const v of targetableFoes(battle, h)) {
    const turns = bearerTurns(battle, v, NIGHTVEIL.atkDownTurns);
    if (!await applyContested(battle, h, v, atkDownDef(), null, turns, [], { skill: ULT_NAME })) continue;
    setStackedStatus(v, atkDownDef(), 1, 1, h.id, [{ prop: "atk", value: totalAtkCut(v, NIGHTVEIL.atkDown), mode: "ADD_RATE" }], turns);
  }
  if (!h.alive) return;
  const turns = bearerTurns(battle, h, NIGHTVEIL.speedTurns);
  setStackedStatus(h, speedDef(), 1, 1, h.id, [{ prop: "spd", value: NIGHTVEIL.speed, mode: "FIXED" }], turns);
  battle.trace.push({ t: "STATUS_APPLY", src: h.id, dst: h.id, status: SPEED_ID, name: "殛尽黄泉·速度", category: StatusCategory.BUFF_STATE, duration: turns, known: true, skill: ULT_NAME });
}

// ───────────────────────── cast and AI ─────────────────────────

async function afterCast(battle: any, h: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || !isNightveil(h) || ![BASIC, WITHER, ULT].includes(x?.id)) return false;
  if (x.id === WITHER) { wither(battle, h, WITHER_NAME); return true; }
  if (x.id === ULT) await afterUlt(battle, h);
  await glowingPath(battle, h, target);
  return true;
}

function gate(battle: any, h: Entity, sk: any): string | null {
  if (!bettingActive() || (sk?.ir?.id ?? sk?.id) !== WITHER || !isNightveil(h)) return null;
  if (blossomsOf(h) > 0) return "CARRIES_DARK_BLOSSOMS";
  return runsWither(battle, h) ? null : "UNIQUE_EFFECT_ON_ANOTHER_UNIT";
}

function ruleSkill(battle: any, h: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isNightveil(h)) return null;
  const witherSkill = skillById(h, WITHER), ult = skillById(h, ULT), basic = skillById(h, BASIC);
  if (h.hp / h.maxHp < NIGHTVEIL.witherBelow && !gate(battle, h, witherSkill))
    return { skill: witherSkill, rule: "夜溟彼岸花: 自身血量低于40% → 赤色凋零 (KB AI)" };
  const cost = costOf(ult);
  if (!(cost > 0) || battle.teams[h.teamId].orbs.canPay(cost)) return { skill: ult, rule: "夜溟彼岸花: → 殛尽黄泉 (KB AI)" };
  return basic ? { skill: basic, rule: "夜溟彼岸花: 鬼火不足 → 落溟" } : null;
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isNightveil);
  if (units.length) installTurnTracker(battle);
  return units.map(h => {
    // Rules of an active skill: a passive seal does not stop them.
    const reg = (what: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL") =>
      registerOwnerHandler(battle, "betting:358:" + what + ":" + h.id, h.id, code, fn, range, { passive: false });
    reg("senki", EV.BATTLE_START, () => {
      if (!runsWither(battle, h)) return;
      battle.trace.push({ t: "SKILL_CAST", actor: h.id, skill: WITHER_NAME, cost: 0, target: h.id, hits: 1, reason: "先机" });
      wither(battle, h, WITHER_NAME + "·先机");
    }, "SELF");
    reg("turn-start", EV.TURN_START, ctx => (ctx?.actor?.id === h.id && isRealTurn(ctx.type) ? onOwnTurnStart(battle, h) : undefined), "SELF");
    reg("turn-end", EV.TURN_END, ctx => (ctx?.actor?.alive && isRealTurn(ctx.type) ? seedTick(battle, h, ctx.actor) : undefined), "ALL");
    for (const code of [EV.ACTION_END, EV.STATUS_REMOVE]) reg("cleared-" + code, code, () => checkCleared(battle, h), "ALL");
    ensureGlobalHandler(battle, "betting:358:death:" + h.id, EV.DEATH, ctx => onDeath(battle, h, ctx?.target));
    return { entityId: h.id, mechanic: "Crimson Wither (also at battle start): -40% current HP, 6 Dark Seeds (100% ATK at each bearer turn end), Deep Slumber until her turn, seeds back as Dark Blossoms (3, +1 per awakening), +10% ATK per awakening (max 3); Path of Glowing Fire after her attack: 80% ATK per blossom, +25% bar" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [WITHER]: { note: "赤色凋零: seeds go on the enemies and blossoms come from recovered seeds (betting-higanbana358.ts), not on the caster at the cast", patch: { statusRefConditionOnly: [0, 1, 2, 3, 4] } },
  }),
  afterCast,
  ruleSkill,
  gate,
  install,
};
