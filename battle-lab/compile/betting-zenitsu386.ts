// compile/betting-zenitsu386.ts — 我妻善逸 (Demon Slayer collab SSR 386, Global "Zenitsu Agatsuma") at max skill level.
// MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 386_01..386_03 (+ upgrade lines), buffs 3861_1 雷之呼吸 (Thunder Breathing) and
// 3862_1 霹雳 (Thunderbolt), tips_11; data/kb/en-text.json; data/kb/ai.json row 386; data/kb/duiyi.json ("三技能随机，层数为1时
// 不会主动普攻"); vdlonmyoji hero 386 (awakened 386_03 line "each missing stack +25%": already in the KB text).
// Before this module: the 125% basic was right; Thunder Breathing / Thunderbolt did nothing (no immunity), the ultimate put
// 5 x 64% + 256% on one target whatever the stacks, without the missing-stack and enemy-count bonuses.
//   善逸沉睡 Zenitsu Asleep (386_02, passive, sealed by passive suppression) · start of his turn: enters Thunder Breathing for
//        good (6 Thunderbolt, immune to Sleep); before that he has neither skill. An ally (himself included) takes damage
//        => +15% bar (L5), once per turn of any unit (tips_11: one Zenitsu per team).
//   霹雳 Thunderbolt (undispellable mark, cap 6) · damage or a control about to land: -1 stack, every damage and control is
//        nullified until the end of the running turn; the last stack is never spent (5 uses out of 6 stacks).
//   壹之型·霹雳一闪 Thunderclap and Flash (386_01) · 125% ATK (L5); basic attack of his own turn ending at 1 stack: +5
//        stacks; without another living non-summon ally at most 5 such refills.
//   霹雳一闪·六连 Sixfold (386_03, 3 onibi) · one hit per stack: 64% ATK on a random enemy each, the last one 256% on the
//        chosen target; all hits x (1 + 25% per stack below 6 + 5 / 20 / 30 / 30% with 1 / 2 / 3 / 4 non-summon enemies left).
//   AI   · KB row 386 (Sixfold whenever affordable, basic below 20% HP first) compiled, kept; Sixfold target random (duel notes).
// Readings (unverified):
//   · "最多可免疫5次" = 6 stacks minus the last one, renewed by a refill (not 5 per battle).
//   · "本回合" = the running turn of whichever unit; counters / assists belong to it. Every damage type is nullified; HP loss,
//     plain debuffs and bar changes are not.
//   · The +25% per stack and the enemy-count bonus apply to the whole cast, add up, and are read at cast start; 5 enemies: none.
//   · If the random hits defeat the chosen target, the last hit is lost. Sixfold does not consume stacks.
//   · Sixfold target rule: KB says highest HP, the duel notes say random; the duel notes describe observed behaviour.
// Engine limit: a Sleep blocked by Thunderbolt through a producer that sends no EV.IMMUNE event still costs 1 stack.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, noteValue, setNote,
  setStackedStatus, stacksOn, shiftBar, targetableFoes, untargetableInBetting, isVictim
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";
import { randomHitTarget } from "./betting-random-hit.ts";

export const ZENITSU = Object.freeze({
  basicRatio: 125, hitRatio: 64, lastRatio: 256, perMissing: 0.25,
  enemyBonus: Object.freeze({ 1: 0.05, 2: 0.2, 3: 0.3, 4: 0.3 }) as Readonly<Record<number, number>>,
  stackCap: 6, keptStacks: 1, refill: 5, aloneRefills: 5, pull: 0.15,
});
export const BREATH_ID = "bet:3861_1", BOLT_ID = "bet:3862_1", GUARD_ID = "bet:386_guard";
const SLEEP_ID = "sleep";
const PASSIVE = "善逸沉睡", BOLT = "霹雳";
/** battle.turn of the running immunity / of the last bar gain; number of refills made while alone. */
const N_WINDOW = "386:window=", N_PULL = "386:pull=", N_REFILL = "386:refill=";
/** Guard charges: the kernel gate takes one per blocked effect, syncGuard reads the difference and restores them. */
const GUARD_FULL = 1000;

const breathDef = () => markDef({ id: BREATH_ID, name: "雷之呼吸", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "【增益、印记】获得6层霹雳且免疫沉睡效果。" }, StatusBook);
const boltDef = () => markDef({ id: BOLT_ID, name: BOLT, category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "【增益、印记】上限6层，受到伤害或控制时，减少1层来免疫本回合效果，霹雳最多可免疫5次。" }, StatusBook);
const guardDef = () => markDef({ id: GUARD_ID, name: "霹雳·免疫", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  immuneTo: ["DAMAGE", "CONTROL"], consumeOnImmune: true,
  desc: "霹雳可用时：免疫伤害与控制效果（每回合消耗1层霹雳）。" }, StatusBook);

export const isZenitsu = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "386_02") && !!skillById(e, "386_03");
export const boltsOf = (z: Entity): number => stacksOn(z, BOLT_ID, z.id);
export const inBreathing = (z: Entity): boolean => z.hasStatus(BREATH_ID);
const unitsOf = new WeakMap<object, Entity[]>();
const battleOf = new WeakMap<Entity, any>();

// ───────────────────────── Thunderbolt ─────────────────────────

const windowOpen = (battle: any, z: Entity): boolean => noteValue(z, N_WINDOW) === String(battle.turn);

/** The guard is up while a spendable stack is left or the immunity of the running turn lasts. */
function refreshGuard(battle: any, z: Entity): void {
  const isUp = z.alive && (boltsOf(z) > ZENITSU.keptStacks || windowOpen(battle, z));
  if (isUp !== z.hasStatus(GUARD_ID)) setStackedStatus(z, guardDef(), isUp ? GUARD_FULL : 0, GUARD_FULL, z.id, []);
}

export function setBolts(battle: any, z: Entity, n: number, skill: string): void {
  const before = boltsOf(z);
  const now = setStackedStatus(z, boltDef(), n, ZENITSU.stackCap, z.id, []);
  if (now !== before) battle.trace.push({ t: "STACKS", id: z.id, status: BOLT_ID, name: BOLT, stacks: now, before, skill, ref: "buff_3862_1" });
  refreshGuard(battle, z);
}

/** Books what the kernel gate blocked since the last call: 1 stack for the first block of `turn`, nothing for the others. */
function syncGuard(battle: any, z: Entity, turn: number = battle.turn): void {
  const guard = z.statuses.find(s => s.def.id === GUARD_ID);
  if (guard && guard.stacks < GUARD_FULL) {
    guard.stacks = GUARD_FULL;
    if (noteValue(z, N_WINDOW) !== String(turn)) {
      setNote(z, N_WINDOW, turn);
      battle.trace.push({ t: "PASSIVE_PROC", actor: z.id, skill: BOLT, effect: "消耗1层霹雳，本回合免疫伤害与控制效果" });
      setBolts(battle, z, Math.max(ZENITSU.keptStacks, boltsOf(z) - 1), BOLT);
    }
  }
  refreshGuard(battle, z);
}

/** Thunder Breathing: Sleep never holds. */
function wake(battle: any, z: Entity): void {
  if (!inBreathing(z)) return;
  for (const st of z.statuses.filter(s => s.def.id === SLEEP_ID)) {
    if (z.expireStatus(st)) battle.trace.push({ t: "IMMUNE", src: st.sourceId, dst: z.id, status: SLEEP_ID, name: st.def.name, by: BREATH_ID, kind: "CONTROL", consumed: false, skill: "雷之呼吸" });
  }
}

function onImmune(battle: any, ctx: any): void {
  const z: Entity | undefined = ctx?.target;
  if (!z || ctx?.by?.id !== GUARD_ID) return;
  const guard = z.statuses.find(s => s.def.id === GUARD_ID);
  // Sleep is blocked by Thunder Breathing itself: the charge is given back.
  if (guard && ctx.incoming?.id === SLEEP_ID && inBreathing(z)) guard.stacks++;
  syncGuard(battle, z);
}

// ───────────────────────── Zenitsu Asleep ─────────────────────────

function enterBreathing(battle: any, z: Entity): void {
  if (!z.alive || inBreathing(z)) return;
  setStackedStatus(z, breathDef(), 1, 1, z.id, []);
  battle.trace.push({ t: "STATUS_APPLY", src: z.id, dst: z.id, status: BREATH_ID, name: "雷之呼吸", category: StatusCategory.BUFF_MARK, duration: null, ref: "buff_3861_1", known: true, skill: PASSIVE });
  setBolts(battle, z, ZENITSU.stackCap, PASSIVE);
  wake(battle, z);
}

function onAllyDamaged(battle: any, z: Entity, ctx: any): void {
  const victim: Entity | undefined = ctx?.input?.target;
  if (!z.alive || !victim || victim.teamId !== z.teamId || !(Number(ctx.result?.final) > 0)) return;
  if (noteValue(z, N_PULL) === String(battle.turn)) return;
  setNote(z, N_PULL, battle.turn);
  battle.trace.push({ t: "PASSIVE_PROC", actor: z.id, skill: PASSIVE, target: victim.id, effect: "友方受到伤害：自身行动条+15%" });
  shiftBar(battle, z, ZENITSU.pull, PASSIVE);
}

// ───────────────────────── skills ─────────────────────────

/** Living non-summon enemies. */
export const enemyCount = (battle: any, z: Entity): number =>
  (battle.teams[1 - z.teamId].members as Entity[]).filter(v => v.alive && !isSummonUnit(v)).length;

/** Damage multiplier of a Sixfold cast. */
export const sixfoldBonus = (stacks: number, enemies: number): number =>
  1 + ZENITSU.perMissing * Math.max(0, ZENITSU.stackCap - stacks) + (ZENITSU.enemyBonus[enemies] ?? 0);

const strike = (battle: any, z: Entity, v: Entity, ratio: number, x: any, hit: number, hurt: Entity[]): Promise<unknown> => {
  if (!hurt.includes(v)) hurt.push(v);
  return battle.withinResolution({ id: "HIT:" + x.name + "#" + hit, type: "HIT" },
    () => battle.damage(z, v, z.prop("atk") * ratio / 100, DamageType.NORMAL, 1, x.lifesteal ?? null));
};

async function sixfold(battle: any, z: Entity, primary: Entity, x: any, hurt: Entity[]): Promise<void> {
  const stacks = boltsOf(z), enemies = enemyCount(battle, z);
  const bonus = sixfoldBonus(stacks, enemies);
  battle.trace.push({ t: "PASSIVE_PROC", actor: z.id, skill: x.name, target: primary.id, effect: "霹雳" + stacks + "层，敌方剩余" + enemies + "人：伤害×" + bonus.toFixed(2) });
  for (let hit = 1; hit < stacks; hit++) {
    const foes = targetableFoes(battle, z);
    if (!foes.length || !z.alive) return;
    battle.rng.expect("zenitsu386_hit");
    await strike(battle, z, randomHitTarget(battle, z, battle.rng.pick(foes) ?? foes[0]), ZENITSU.hitRatio * bonus, x, hit, hurt);
  }
  if (stacks > 0 && primary.alive && z.alive) await strike(battle, z, randomHitTarget(battle, z, primary), ZENITSU.lastRatio * bonus, x, stacks, hurt);
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || (x?.id !== "386_01" && x?.id !== "386_03")) return null;
  return {
    kind: "ZENITSU386",
    run: async (battle, z, hurt, primary) => {
      if (isZenitsu(z) && !inBreathing(z)) {
        battle.trace.push({ t: "SKILL_LOCKED", actor: z.id, skill: x.name, reason: "未处于雷之呼吸状态" });
        return;
      }
      const v = primary?.alive && isVictim(z, primary) ? primary : targetableFoes(battle, z)[0];
      if (!v) return;
      if (x.id === "386_01") await strike(battle, z, v, ZENITSU.basicRatio, x, 1, hurt);
      else await sixfold(battle, z, v, x, hurt);
    },
  };
}

/** Basic attack of his own turn: 1 stack left => +5; at most 5 refills while no other non-summon ally lives. */
function afterCast(battle: any, z: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== "386_01" || !isZenitsu(z)) return false;
  syncGuard(battle, z);
  if (!z.alive || !inOwnTurn(battle, z) || boltsOf(z) !== ZENITSU.keptStacks) return true;
  const isAlone = !(battle.teams[z.teamId].members as Entity[]).some(a => a.id !== z.id && a.alive && !isSummonUnit(a));
  const used = Number(noteValue(z, N_REFILL) ?? 0);
  if (isAlone && used >= ZENITSU.aloneRefills) return true;
  if (isAlone) setNote(z, N_REFILL, used + 1);
  setBolts(battle, z, ZENITSU.keptStacks + ZENITSU.refill, x.name);
  return true;
}

function gate(_battle: any, self: Entity, sk: any): string | null {
  const id = (sk?.ir ?? sk)?.id;
  if (!bettingActive() || !self || (id !== "386_01" && id !== "386_03") || !isZenitsu(self)) return null;
  return inBreathing(self) ? null : "LOCKED: 未处于雷之呼吸状态";
}

/** Sixfold: random target (duel notes). The basic attack keeps the KB rule. */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "386_03" || !isZenitsu(self)) return null;
  const battle = battleOf.get(self);
  const pool = cands.filter(v => v.alive && v.teamId !== self.teamId && !untargetableInBetting(v));
  if (!battle || !pool.length) return null;
  battle.rng.expect("zenitsu386_target");
  return { target: battle.rng.pick(pool) ?? pool[0], rule: "我妻善逸: 三技能目标随机 (duiyi)" };
}

// ───────────────────────── installation ─────────────────────────

function installGlobal(battle: any): void {
  installTurnTracker(battle);
  const each = (fn: (z: Entity) => void): void => { for (const z of unitsOf.get(battle) ?? []) fn(z); };
  ensureGlobalHandler(battle, "betting:386:immune", EV.IMMUNE, ctx => onImmune(battle, ctx));
  // A block booked only at the next turn start belongs to the turn that just ended.
  ensureGlobalHandler(battle, "betting:386:sync:" + EV.TURN_START, EV.TURN_START, () => each(z => syncGuard(battle, z, battle.turn - 1)));
  for (const code of [EV.BEFORE_DAMAGE, EV.STATUS_ADD, EV.SKILL_END, EV.ACTION_END, EV.TURN_END]) {
    ensureGlobalHandler(battle, "betting:386:sync:" + code, code, () => each(z => { wake(battle, z); syncGuard(battle, z); }));
  }
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isZenitsu);
  if (!units.length) return [];
  breathDef(); boltDef(); guardDef();
  unitsOf.set(battle, units);
  installGlobal(battle);
  return units.map((z, i) => {
    battleOf.set(z, battle);
    registerOwnerHandler(battle, "betting:386:breathing:" + z.id, z.id, EV.TURN_START, ctx => { if (ctx?.actor?.id === z.id) enterBreathing(battle, z); });
    const isFirst = units.findIndex(u => u.teamId === z.teamId) === i;   // tips_11
    if (isFirst) registerOwnerHandler(battle, "betting:386:pull:" + z.id, z.id, EV.AFTER_DAMAGE, ctx => onAllyDamaged(battle, z, ctx), "ALL");
    return { entityId: z.id, mechanic: "Thunder Breathing at his first turn start (6 Thunderbolt, Sleep immunity) · Thunderbolt: 1 stack nullifies damage and controls for the turn, last stack kept · basic at 1 stack +5 · ally damaged +15% bar once per turn · Sixfold: stacks-1 random 64% hits + 256% on the target, +25% per missing stack, +5/20/30/30% by enemies left" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "386_01": { note: "壹之型·霹雳一闪: the 5-stack refill (own turn, at 1 stack) is run by betting-zenitsu386.ts afterCast (compiled unconditional Thunderbolt slot removed)", patch: { statusRefConditionOnly: [0, 1, 2] } },
    "386_02": { note: "善逸沉睡: Thunder Breathing and the +15% bar (L5, once per turn) are run by betting-zenitsu386.ts (compiled 3% pull / status slot removed)", patch: { timeline: [], statusRefConditionOnly: [0] } },
    "386_03": { note: "霹雳一闪·六连: one hit per Thunderbolt, random targets, last one on the chosen target, bonuses run by betting-zenitsu386.ts damageHook (the fixed 5 + 1 segments on one target dropped)", patch: { damageSegments: null, statusRefConditionOnly: [0, 1, 2] } },
  }),
  damageHook,
  afterCast,
  gate,
  target,
  install,
};
