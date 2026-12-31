// compile/betting-sakura-kinomoto587.ts — 木之本樱 (SSR 587, collab, "Sakura Kinomoto") at max skill level. MAX (betting) mode only.
// (Not 樱花妖 Sakura 267 — that unit is betting-sakura.ts.)
//
// Sources: data/kb/shikigami.full.json 587_01..587_03 (+ upgrade lines), buff 5872_1 (Mana), tips_5871 (Phantom) / tips_2 /
// tips_11; vdlonmyoji hero 587 (same text, no awakened line, no sub-skill); data/kb/ai.json row 587; duiyi.json (no AI note).
// 9game.cn/yys/11313495 (pre-release text, read 2026-12-31): 80% against monsters at L5 where the KB now says "+50%".
// Before this module the passive did nothing (no Mana, shield, Phantom or DEF ignore) and Flame was only its two hits.
//   疾风 Gale (587_01) · 125% ATK (L5, compiled, kept).
//   幻影 Phantom (587_02, passive, unique per side, sealed by passive suppression)
//        Battle start and every own turn start: +5 Mana (cap 5). An ally attacks an enemy below 65% of its initial HP:
//        1 Mana, 25% base chance (L4) to turn it into a Phantom for 1 turn. Each Mana gained or spent: a shield of 4% max HP, 2 turns.
//        Phantom = a Morph (cannot act, passives off, undispellable). Each new one: every ally ignores 20 more DEF (L3) for good, 15 times.
//   火焰 Flame (587_03, 3 onibi) · 2 × 145% ATK (L4) on all enemies, 195% on a Phantom (L5); then the card on the selected
//        target without Mana at 75% base chance.
//   AI · compiled KB row kept: Flame whenever affordable, else Gale.
// Readings (decided here; the user cannot check collab units):
//   · "+50%" on the base chance = +50 points (75%), like the other rates of this simulator; the older 80% text (25% → 80%) fits
//     that far better than x1.5. The coefficient bonus is +50 points as well (195%, not 217.5%).
//   · One card per attack and target, right after the first hit that finds it already below 65%. The hit that crosses the line
//     does not count. Initial HP = max HP at battle start, so a max-HP cut does not move the line. Sakura's own attacks,
//     counters and assists count; soul, indirect and status damage do not.
//   · Only Mana really gained gives a shield (none at the cap). Mana is spent even when the roll fails or is resisted.
//   · A target that is already a Phantom costs nothing and is not rolled again, by Flame's card either.
//   · Allies on the field when the Phantom lands get the DEF ignore, 15 times per ally in all, whoever made it.
//   · Flame's card belongs to Flame: passive suppression and the unique rule do not stop it.
// Not modelled: the monster-only chance (L5).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import type { StatusDef } from "../kernel/status.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  PERSIST, applyContested, bettingActive, ensureShieldTicker, entityById, grantTimedShield, isSummonUnit, markDef,
  registerOwnerHandler, setStackedStatus, skillById, stacksOn, targetableFoes,
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { countedDef, registerPierce, setCountedDef } from "./betting-pierce.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const SAKURA587 = Object.freeze({
  manaGain: 5, manaCap: 5, shieldPerMana: 0.04, shieldTurns: 2,
  hpLine: 0.65, cardChance: 0.25, freeCardBonus: 0.5, phantomTurns: 1,
  pierce: 20, pierceCap: 15, flameRatio: 145, flameHits: 2, phantomBonus: 50,
});
export const MANA_ID = "bet:5872_1", PIERCE_ID = "bet:587:pierce";
const PASSIVE_ID = "587_02", FLAME_ID = "587_03", PASSIVE = "幻影", MORPH_ID = "morph";

const manaDef = (): StatusDef => markDef({ id: MANA_ID, name: "魔力", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】上限5层，每获得或消耗1层获得最大生命4%的护盾。" }, StatusBook);
const pierceDef = (): StatusDef => markDef({ id: PIERCE_ID, name: "无视防御·幻影", category: StatusCategory.COMMON_MARK,
  desc: "每层无视20点防御，上限15层。" }, StatusBook);

export const isSakura587 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE_ID) && !!skillById(e, FLAME_ID);
export const manaOf = (e: Entity): number => stacksOn(e, MANA_ID, e.id);
const pierceStacks = (e: Entity): number => e.statuses.filter(s => s.def.id === PIERCE_ID).reduce((n, s) => n + s.stacks, 0);
/** DEF ignored by `e` thanks to Phantoms. */
export const pierceOf = (e: Entity): number => pierceStacks(e) * SAKURA587.pierce;
/** `v` carries a Morph made by a Sakura Kinomoto. */
export const isPhantom = (battle: any, v: Entity): boolean => v.statuses.some(s => {
  const src = s.def.id === MORPH_ID ? entityById(battle, s.sourceId) : null;
  return !!src && isSakura587(src);
});
/** Unique per side: the first living one of the team runs the passive. */
const holdsPassive = (battle: any, k: Entity): boolean =>
  (battle.teams[k.teamId].members as Entity[]).find(e => e.alive && isSakura587(e)) === k;

// ───────────────────────── Mana ─────────────────────────

/** Changes Mana by `delta` and grants the shield of the layers that really moved. */
function changeMana(battle: any, k: Entity, delta: number, isOwnTurn: boolean, reason: string): void {
  const before = manaOf(k);
  const after = Math.max(0, Math.min(SAKURA587.manaCap, before + delta));
  const moved = Math.abs(after - before);
  if (moved === 0) return;
  setStackedStatus(k, manaDef(), after, SAKURA587.manaCap, k.id, []);
  battle.trace.push({ t: "STACKS", id: k.id, src: k.id, status: MANA_ID, name: "魔力", stacks: after, skill: PASSIVE, reason });
  grantTimedShield(battle, k, k, k.maxHp * SAKURA587.shieldPerMana * moved, SAKURA587.shieldTurns + (isOwnTurn ? 1 : 0),
    { tag: "sakura587", skill: PASSIVE, reason, base: "maxHp", ratio: SAKURA587.shieldPerMana * moved });
}

// ───────────────────────── Phantom card ─────────────────────────

/** A new Phantom: every ally on the field ignores more DEF. */
function grantPierce(battle: any, k: Entity): void {
  for (const a of battle.teams[k.teamId].aliveAll() as Entity[]) {
    if (!a.alive || pierceStacks(a) >= SAKURA587.pierceCap) continue;
    const n = setStackedStatus(a, pierceDef(), stacksOn(a, PIERCE_ID, k.id) + 1, SAKURA587.pierceCap, k.id, []);
    battle.trace.push({ t: "STACKS", id: a.id, src: k.id, status: PIERCE_ID, name: "无视防御", stacks: n, skill: PASSIVE });
  }
}

async function phantomCard(battle: any, k: Entity, v: Entity, chance: number, skill: string): Promise<void> {
  const turns = SAKURA587.phantomTurns + (inOwnTurn(battle, v) ? 1 : 0);
  const landed = await applyContested(battle, k, v, bearerTurnControl(MORPH_ID), chance, turns, [], { skill, ref: "tips_5871" });
  if (landed) grantPierce(battle, k);
}

/** SKILL scope of a running attack → "attacker:target" pairs that already used a card. */
const cardsUsed = new WeakMap<object, Set<string>>();

/** Marks the pair for the running attack; false when there is no attack or its card was already used. */
function claimCard(battle: any, src: Entity, v: Entity): boolean {
  const stack: any[] = battle.resolutionStack ?? [];
  const scope = [...stack].reverse().find(s => s?.type === "SKILL") ?? stack[0];
  if (!scope) return false;
  const used = cardsUsed.get(scope) ?? new Set<string>();
  const key = src.id + ":" + v.id;
  if (used.has(key)) return false;
  cardsUsed.set(scope, new Set([...used, key]));
  return true;
}

/** A direct hit: soul, status and support damage is indirect or carries a skillTag. */
const isDirectHit = (ctx: any): boolean => !ctx?.input?.skillTag
  && ctx?.result?.type !== DamageType.INDIRECT && ctx?.result?.type !== DamageType.CONDUCTION;

async function onAllyHit(battle: any, k: Entity, ctx: any): Promise<void> {
  const src: Entity | undefined = ctx?.input?.source, v: Entity | undefined = ctx?.input?.target;
  if (!bettingActive() || !src || !v || src.teamId !== k.teamId || v.teamId === k.teamId || !isDirectHit(ctx)) return;
  if (!v.alive || !(v.hp > 0) || manaOf(k) <= 0 || isPhantom(battle, v) || !holdsPassive(battle, k)) return;
  const hpBefore = v.hp + Number(ctx.result.applied ?? 0);
  if (hpBefore >= Number(v.base.hp ?? v.maxHp) * SAKURA587.hpLine || !claimCard(battle, src, v)) return;
  changeMana(battle, k, -1, inOwnTurn(battle, k), "使用幻影牌");
  await phantomCard(battle, k, v, SAKURA587.cardChance, PASSIVE);
}

function pierce(ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, v: Entity | undefined = ctx?.input?.target;
  if (!bettingActive() || !src || !v || src.teamId === v.teamId) return;
  const ignored = pierceOf(src), def = ignored > 0 ? countedDef(ctx.result) : 0;
  if (def > 0) setCountedDef(ctx, def - ignored);
}

// ───────────────────────── Flame ─────────────────────────

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== FLAME_ID) return null;
  const ratio = Number(x.damage?.[0]?.ratioMax ?? SAKURA587.flameRatio);
  return {
    kind: "SAKURA587_FLAME",
    run: async (battle, k, hurt) => {
      const foes = targetableFoes(battle, k);
      hurt.push(...foes.filter(v => !hurt.includes(v)));
      for (let n = 1; n <= SAKURA587.flameHits; n++) {
        await battle.withinResolution({ id: `HIT:${x.name}#${n}`, type: "HIT" }, async () => {
          for (const v of foes) {
            if (!v.alive || !k.alive) continue;
            const points = ratio + (isPhantom(battle, v) ? SAKURA587.phantomBonus : 0);
            await battle.damage(k, v, k.prop("atk") * points / 100, DamageType.NORMAL, 1, x.lifesteal ?? null);
          }
        });
      }
    },
  };
}

/** Flame's own card on the selected target (not reached when the cast fell back to the basic attack). */
const afterCast: BettingKit["afterCast"] = async (battle, self, x, target) => {
  if (!bettingActive() || x?.id !== FLAME_ID || !isSakura587(self)) return false;
  if (!self.alive || !target?.alive || target.teamId === self.teamId || isPhantom(battle, target)) return true;
  await phantomCard(battle, self, target, SAKURA587.cardChance + SAKURA587.freeCardBonus, x.name);
  return true;
};

// ───────────────────────── install ─────────────────────────

function installUnit(battle: any, k: Entity): void {
  const gain = (isOwnTurn: boolean, reason: string): void => {
    if (bettingActive() && holdsPassive(battle, k)) changeMana(battle, k, SAKURA587.manaGain, isOwnTurn, reason);
  };
  registerOwnerHandler(battle, "betting:587:start:" + k.id, k.id, EV.BATTLE_START, () => gain(false, "战斗开始"));
  registerOwnerHandler(battle, "betting:587:turn:" + k.id, k.id, EV.TURN_START, (ctx: any) => {
    if (ctx?.actor?.id === k.id && (ctx.type === TurnType.NORMAL || ctx.type === TurnType.NEW_TURN)) gain(true, "回合开始");
  });
  registerOwnerHandler(battle, "betting:587:card:" + k.id, k.id, EV.AFTER_DAMAGE, (ctx: any) => onAllyHit(battle, k, ctx), "ALL");
}

function install(battle: any, entities: Entity[]): Installed {
  const units = bettingActive() ? entities.filter(isSakura587) : [];
  if (!units.length) return [];
  installTurnTracker(battle);
  ensureShieldTicker(battle);
  registerPierce(battle, "betting:587:pierce", pierce);
  for (const k of units) installUnit(battle, k);
  return units.map(k => ({
    entityId: k.id,
    mechanic: "Mana 5 at battle / own turn start, 4% max HP shield per layer · allied attacks below 65% initial HP: 25% Phantom (1 turn), +20 DEF ignore for all allies (max 15) · 火焰 2 × 145% (195% on Phantoms) + free 75% card",
  }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [PASSIVE_ID]: { note: "幻影: Mana, shields, the Phantom card and the DEF ignore run in betting-sakura-kinomoto587.ts", patch: { statusRefConditionOnly: [0, 1] } },
    [FLAME_ID]: { note: "火焰: the hits, the Phantom bonus and the free card run in betting-sakura-kinomoto587.ts", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  afterCast,
  install,
};
