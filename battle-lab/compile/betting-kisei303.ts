// compile/betting-kisei303.ts — 弈 (SR 303, Global "Kisei") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 303_01..303_03 (+ upgrade lines), buffs 3032_1 黑子 (Black Stone) and 3031_1 白子
// (White Stone); data/kb/ai.json row 303; vdlonmyoji hero/303 (user-trusted): same text, the 600% line is its awakened one.
// kamigame.jp 陰陽師/式神/奕 (JP server, last updated 2024-06-05, no longer maintained, read 2026-12-30): same mechanics, 5%
// per stone (the KB says 3%; user ruling 2026-12-31: 5%); "you cannot aim for four of the same colour, it takes luck". wiki.biligame.com/yys/弈 repeats the text without numbers.
// Before this module: 神之一手 threw all 9 hits at its target and 气合 did nothing (no stones, no 600%, no removal).
//   征子 (303_01) · 120% ATK (L5), throws the stone in hand.
//   气合 (303_02, passive, sealed by passive suppression) · the stone in hand alternates black, white, black ... Every hit of the
//        two attacks: 100% base chance (contested by effect RES) of 1 stone on the enemy, at most 4 in all; at 4 the new
//        stone replaces one of the other colour. Black: +5% damage taken each. White: -5% damage dealt each.
//        The enemy reaches 4 stones of one colour: 600% ATK on it (awakened line), which uses up all 4 (user ruling 2026-12-31).
//        An enemy that spent no onibi in its own turn loses 1 random stone when that turn ends.
//   神之一手 (303_03, 3 onibi) · 9 x 51% ATK (L5): the first on the target, the other 8 each on a random enemy.
//   AI · compiled KB rows kept: 神之一手 whenever affordable, else 征子; both aim at enemies below 50% HP first.
// Readings (unverified — listed in the coverage note):
//   · The stone changes after every throw, also when it was resisted or the target died, and starts black (order of the text).
//   · A stone lands after the damage of its hit, so it counts from the next damage on (the 600% included).
//   · The 600% is normal damage (DEF, crit, souls) and throws no stone itself.
//   · Counterattacks and assists throw stones as well. A hit on an ally (Confusion) leaves none and keeps the stone in hand.
//   · Spending onibi = paying a skill's cost in the bearer's own turn. Stones cannot be dispelled (印记), have no duration, and
//     stay and wear off after Kisei is defeated.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  PERSIST, applyContested, bettingActive, ensureGlobalHandler, entityById, isSummonUnit, isVictim, markDef, noteValue,
  passiveSuppressed, setNote, setStackedStatus, skillById, stacksOn, targetableFoes,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { randomHitTarget } from "./betting-random-hit.ts";

export const KISEI = Object.freeze({
  basicRatio: 120, moveRatio: 51, moveHits: 9,
  stoneP: 1, stoneCap: 4, perStone: 0.05, fourRatio: 600,
});
export const BLACK_ID = "bet:3032_1", WHITE_ID = "bet:3031_1";
const BASIC_ID = "303_01", PASSIVE_ID = "303_02", MOVE_ID = "303_03", PASSIVE = "气合";
/** Colour of the stone in hand (on Kisei) / onibi spent in the running turn (on any unit). */
const N_HELD = "bet303:held=", N_SPENT = "bet303:spent=";

export type Colour = "BLACK" | "WHITE";
export interface Stones { readonly black: number; readonly white: number }
const NO_STONES: Stones = Object.freeze({ black: 0, white: 0 });

const blackDef = () => markDef({ id: BLACK_ID, name: "黑子", category: StatusCategory.DEBUFF_MARK,
  desc: "【减益、印记】每层5%易伤。黑子与白子合计上限4层。" }, StatusBook);
const whiteDef = () => markDef({ id: WHITE_ID, name: "白子", category: StatusCategory.DEBUFF_MARK,
  desc: "【减益、印记】每层降低5%伤害。黑子与白子合计上限4层。" }, StatusBook);

export const isKisei = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, BASIC_ID) && !!skillById(e, PASSIVE_ID);

// ───────────────────────── stones ─────────────────────────

export const heldStone = (k: Entity): Colour => (noteValue(k, N_HELD) === "WHITE" ? "WHITE" : "BLACK");
export const setHeld = (k: Entity, c: Colour): void => setNote(k, N_HELD, c);

export const stonesOn = (v: Entity, k: Entity): Stones =>
  ({ black: stacksOn(v, BLACK_ID, k.id), white: stacksOn(v, WHITE_ID, k.id) });

export function setStones(v: Entity, k: Entity, s: Stones): void {
  setStackedStatus(v, blackDef(), s.black, KISEI.stoneCap, k.id, [{ prop: "dmgTakenD", value: KISEI.perStone, mode: "FIXED" }]);
  setStackedStatus(v, whiteDef(), s.white, KISEI.stoneCap, k.id, [{ prop: "dmgDealtB", value: -KISEI.perStone, mode: "FIXED" }]);
}

/** One more stone of colour `c`: at the cap it takes the place of a stone of the other colour. */
export function withStone(s: Stones, c: Colour): Stones {
  const full = s.black + s.white >= KISEI.stoneCap;
  const [mine, other] = c === "BLACK" ? [s.black, s.white] : [s.white, s.black];
  if (full && other === 0) return s;
  const next = { mine: mine + 1, other: full ? other - 1 : other };
  return c === "BLACK" ? { black: next.mine, white: next.other } : { black: next.other, white: next.mine };
}

const traceStones = (battle: any, v: Entity, k: Entity, s: Stones, reason: string): void =>
  battle.trace.push({ t: "STACKS", id: v.id, src: k.id, status: PASSIVE_ID, name: "棋子", stacks: s.black + s.white, ...s, skill: PASSIVE, reason });

/** Throws the stone in hand at `v` (already hit); returns true when it completes 4 stones of its colour. */
async function throwStone(battle: any, k: Entity, v: Entity): Promise<boolean> {
  const colour = heldStone(k);
  setHeld(k, colour === "BLACK" ? "WHITE" : "BLACK");
  if (!v.alive) return false;
  const before = stonesOn(v, k);
  const def = colour === "BLACK" ? blackDef() : whiteDef();
  const landed = await applyContested(battle, k, v, def, KISEI.stoneP, PERSIST, [],
    { skill: PASSIVE, ref: colour === "BLACK" ? "buff_3032_1" : "buff_3031_1", cap: KISEI.stoneCap });
  if (!landed) return false;
  const after = withStone(before, colour);
  setStones(v, k, after);
  traceStones(battle, v, k, after, colour === "BLACK" ? "附加黑子" : "附加白子");
  const count = (s: Stones): number => (colour === "BLACK" ? s.black : s.white);
  return count(after) >= KISEI.stoneCap && count(before) < KISEI.stoneCap;
}

// ───────────────────────── attacks ─────────────────────────

const ratioOf = (x: any, fallback: number): number => Number(x?.damage?.[0]?.ratioMax ?? x?.damage?.[0]?.ratio ?? fallback);

const strike = (battle: any, k: Entity, v: Entity, ratio: number, id: string, lifesteal: any): Promise<any> =>
  battle.withinResolution({ id: "HIT:" + id, type: "HIT" }, () =>
    battle.damage(k, v, k.prop("atk") * ratio / 100, DamageType.NORMAL, 1, lifesteal ?? null));

/** One hit with its stone, then the 600% when 4 stones of one colour are complete. */
async function hitWithStone(battle: any, k: Entity, v: Entity, x: any, ratio: number, n: number): Promise<void> {
  await strike(battle, k, v, ratio, `${x.name}#${n}`, x.lifesteal);
  if (!k.alive || !isKisei(k) || v.teamId === k.teamId || passiveSuppressed(k)) return;
  if (!await throwStone(battle, k, v) || !v.alive || !k.alive) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: PASSIVE, target: v.id, effect: "4层同色棋子：攻击600%伤害" });
  await strike(battle, k, v, KISEI.fourRatio, `${PASSIVE}#${n}`, null);
  setStones(v, k, NO_STONES);
  traceStones(battle, v, k, NO_STONES, "600%伤害后消耗全部棋子");
}

const mainTarget = (battle: any, k: Entity, primary: Entity | undefined): Entity | undefined =>
  (primary?.alive && isVictim(k, primary) ? primary : targetableFoes(battle, k)[0]);

function basicHook(x: any): Hook {
  return {
    kind: "KISEI303_BASIC",
    run: async (battle, k, hurt, primary) => {
      const v = mainTarget(battle, k, primary);
      if (!v) return;
      hurt.push(v);
      await hitWithStone(battle, k, v, x, ratioOf(x, KISEI.basicRatio), 1);
    },
  };
}

function randomFoe(battle: any, k: Entity, name: string, n: number): Entity | undefined {
  const foes = targetableFoes(battle, k);
  if (!foes.length) return undefined;
  battle.rng.expect("hit_target:" + name + "#" + n);
  return randomHitTarget(battle, k, battle.rng.pick(foes));
}

function moveHook(x: any): Hook {
  return {
    kind: "KISEI303_DIVINE_MOVE",
    run: async (battle, k, hurt, primary) => {
      for (let n = 1; n <= KISEI.moveHits && k.alive; n++) {
        const v = n === 1 ? mainTarget(battle, k, primary) : randomFoe(battle, k, x.name, n);
        if (!v) return;
        if (!hurt.includes(v)) hurt.push(v);
        await hitWithStone(battle, k, v, x, ratioOf(x, KISEI.moveRatio), n);
      }
    },
  };
}

function damageHook(x: any): Hook | null {
  if (!bettingActive()) return null;
  if (x?.id === BASIC_ID) return basicHook(x);
  return x?.id === MOVE_ID ? moveHook(x) : null;
}

// ───────────────────────── stones wear off ─────────────────────────

const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;

/** The bearer's own turn ends without onibi spent: 1 random stone goes. */
function wearOff(battle: any, k: Entity, v: Entity): void {
  const s = stonesOn(v, k);
  const total = s.black + s.white;
  if (total === 0) return;
  let takeBlack = s.white === 0;
  if (s.black > 0 && s.white > 0) {
    battle.rng.expect("kisei303_wear_off");
    takeBlack = battle.rng.testHit(s.black / total);
  }
  const after = takeBlack ? { ...s, black: s.black - 1 } : { ...s, white: s.white - 1 };
  setStones(v, k, after);
  traceStones(battle, v, k, after, "回合内没消耗鬼火：随机移除1层棋子");
}

function install(battle: any, entities: Entity[]): Installed {
  const units = bettingActive() ? entities.filter(isKisei) : [];
  if (!units.length) return [];
  installTurnTracker(battle);
  // Rules of the stones, not of Kisei: they go on after Kisei is defeated or sealed.
  ensureGlobalHandler(battle, "betting:303:turn-start", EV.TURN_START, (ctx: any) => {
    if (ctx?.actor && isRealTurn(ctx.type)) setNote(ctx.actor, N_SPENT, null);
  });
  ensureGlobalHandler(battle, "betting:303:spent", EV.ORB_COST, (ctx: any) => {
    const a = entityById(battle, Number(ctx?.actor));
    if (a && Number(ctx.amount) > 0 && inOwnTurn(battle, a)) setNote(a, N_SPENT, 1);
  });
  ensureGlobalHandler(battle, "betting:303:turn-end", EV.TURN_END, (ctx: any) => {
    const v: Entity | undefined = ctx?.actor;
    if (!v?.alive || !isRealTurn(ctx.type) || noteValue(v, N_SPENT) !== null) return;
    for (const k of units) wearOff(battle, k, v);
  });
  return units.map(k => ({
    entityId: k.id,
    mechanic: "气合 alternating stones, 1 per hit (100% base chance, max 4, other colour overwritten first): black +5% damage taken, white -5% damage dealt; 4 of one colour ⇒ 600% ATK, stones used up; -1 random stone on a turn without onibi spent · 神之一手 9 x 51%: 1 on the target, 8 random",
  }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "303_02": { note: "气合: stones, the 600% hit and the stone removal run in betting-kisei303.ts", patch: { damage: [], purge: [], statusRefConditionOnly: [0, 1] } },
  }),
  damageHook,
  install,
};
