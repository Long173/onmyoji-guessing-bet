// compile/betting-hozuki308.ts — 鬼灯 (collab SSR 308, Global "Hozuki") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 308_01..308_03 (+ upgrade lines), tips_1 解除 / tips_2 基础概率 / tips_3 控制效果
// ("霜冻无法被解除") / tips_27 可行动状态 / tips_108 眩晕; vdlonmyoji hero 308 (awakened passive line "对眩晕的敌方必定暴击":
// already in the KB text; no sub-skill); data/kb/en-text.json (Global: Hammer Strike / Control / Demon of Hell);
// data/kb/ai.json row 308; duel notes: no AI entry.
// Before this module: both attacks dealt their max-level damage and the KB AI was right; the whole passive did nothing
// (its Stun, damage, dispel and bar pull compiled as slots of a skill that is never cast).
//   锤击 Hammer Strike (308_01) · 38% + 88% ATK (L5). Ratios compiled; the hit loop is replaced to add the passive.
//   掌控 Control (308_02, passive, sealed by passive suppression) ·
//        when he attacks: 22% base chance (effect hit / RES contest) to Stun the target for 1 turn (bearer turns); his
//        hits on a stunned enemy always crit;
//        after each of his real turns, if he can act: attacks a random ally under a control effect, 2 x 10% ATK, then
//        removes all its control effects (dispellable or not; Frost cannot be removed) and gives it +30% bar.
//   地狱之鬼 Demon of Hell (308_03, 3 onibi) · 55% + 110% + 165% ATK (L5) on one enemy, same loop.
//   AI   · KB row 308 (unconditional Demon of Hell, both attacks on a unit below 30% HP first): compiled, kept.
// Readings (unverified — listed in the coverage note):
//   · The 22% is rolled after each hit (as Yamawaro's 怪力), so a hit that stuns makes the following hits of the same
//     skill crit, not itself. No new roll while his own Stun is on the target. Any Stun, whoever applied it, counts.
//   · Only his two active skills roll and get the sure crit (soul / indirect damage does not).
//   · The attack on the ally is normal damage: DEF, crit, shields and souls apply and it can kill (no exemption is
//     written). It rolls no Stun: whatever it added would be removed right after.
//   · 友方目标 includes targetable summons. An ally whose only control is Frost can be picked: nothing is removed, the
//     bar still moves.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, TurnType } from "../kernel/types.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, registerOwnerHandler, applyContested, controlsOn, passiveSuppressed, shiftBar,
  untargetableInBetting,
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";

export const HOZUKI308 = Object.freeze({
  stunChance: 0.22, stunTurns: 1,
  allyRatio: 0.1, allyHits: 2, allyPull: 0.3,
});
const PASSIVE = "掌控";
const STUN_ID = "stun", STUN_NAME = "眩晕", FROST_ID = "frost";
/** Flat crit rate that makes the roll certain whatever the crit debuffs / crit RES. */
const SURE_CRIT = 1000;
const ATTACK_SKILLS: ReadonlySet<string> = new Set(["308_01", "308_03"]);

export const isHozuki308 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "308_02") && !!skillById(e, "308_03");
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;
const isBanished = (e: Entity): boolean => e.statuses.some(s => s.def.banish);
/** 可行动状态 (tips_27): no control effect, not banished. */
const canAct = (e: Entity): boolean => e.alive && controlsOn(e).length === 0 && !e.statuses.some(s => s.def.preventsAction || s.def.banish);
export const isStunned = (e: Entity): boolean => e.statuses.some(s => s.def.id === STUN_ID || s.def.name === STUN_NAME);

// ───────────────────────── attacks ─────────────────────────

/** 22% base chance (contested) to Stun an enemy he just hit, for 1 of its turns. */
export async function rollStun(battle: any, h: Entity, v: Entity): Promise<boolean> {
  if (!v.alive || !(v.hp > 0) || v.teamId === h.teamId || passiveSuppressed(h)) return false;
  if (v.statuses.some(s => s.def.id === STUN_ID && s.sourceId === h.id)) return false;
  const turns = HOZUKI308.stunTurns + (inOwnTurn(battle, v) ? 1 : 0);
  return applyContested(battle, h, v, bearerTurnControl(STUN_ID), HOZUKI308.stunChance, turns, [], { skill: PASSIVE, ref: "tips_108" });
}

/** One hit; always a crit on a stunned enemy while his passive works. */
async function strike(battle: any, h: Entity, v: Entity, ratio: number, x: any): Promise<void> {
  const source = "betting:308:sureCrit:" + h.id;
  if (v.teamId !== h.teamId && isStunned(v) && !passiveSuppressed(h)) h.addModifier({ prop: "cri", value: SURE_CRIT, mode: "FIXED", source });
  try {
    await battle.damage(h, v, h.prop("atk") * ratio, DamageType.NORMAL, 1, x.lifesteal ?? null);
  } finally { h.removeModifiersBySource(source); }
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || !ATTACK_SKILLS.has(String(x?.id))) return null;
  return {
    kind: "HOZUKI308",
    run: async (battle, h, hurt, primary) => {
      if (!primary) return;
      if (!hurt.includes(primary)) hurt.push(primary);
      for (const [i, d] of (x.damage as any[]).entries()) {
        if (!h.alive || !primary.alive) return;
        await battle.withinResolution({ id: "HIT:" + x.name + "#" + (i + 1) + ".1", type: "HIT" },
          () => strike(battle, h, primary, Number(d.ratioMax ?? d.ratio) / 100, x));
        if (isHozuki308(h)) await rollStun(battle, h, primary);
      }
    },
  };
}

// ───────────────────────── after his turn ─────────────────────────

/** Removes every control effect except Frost (tips_3: it cannot be removed). */
export function freeFromControls(battle: any, h: Entity, a: Entity): number {
  let removed = 0;
  for (const st of controlsOn(a)) {
    if (st.def.id === FROST_ID || !a.expireStatus(st)) continue;
    removed++;
    const what = { status: st.def.id, name: st.def.name, by: "REMOVE", side: "ALLY", what: "CONTROL", src: h.id, skill: PASSIVE };
    battle.trace.push({ t: "STATUS_REMOVE", id: a.id, ...what });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: a, ...what }, a.id, a.teamId);
  }
  return removed;
}

export const controlledAllies = (battle: any, h: Entity): Entity[] => (battle.teams[h.teamId].aliveAll() as Entity[])
  .filter(a => a.id !== h.id && !untargetableInBetting(a) && !isBanished(a) && controlsOn(a).length > 0);

async function helpAlly(battle: any, h: Entity): Promise<void> {
  if (!canAct(h)) return;
  const allies = controlledAllies(battle, h);
  if (!allies.length) return;
  battle.rng.expect("hozuki308_ally");
  const a: Entity = battle.rng.pick(allies);
  battle.trace.push({ t: "PASSIVE_PROC", actor: h.id, skill: PASSIVE, target: a.id, effect: "回合结束后：攻击带有控制效果的友方2次，移除其控制效果，行动条+30%" });
  for (let n = 1; n <= HOZUKI308.allyHits && h.alive && a.alive; n++) {
    await battle.withinResolution({ id: "HIT:" + PASSIVE + "#" + n, type: "HIT" },
      () => battle.damage(h, a, h.prop("atk") * HOZUKI308.allyRatio, DamageType.NORMAL, 1, null));
  }
  if (!a.alive) return;
  freeFromControls(battle, h, a);
  shiftBar(battle, a, HOZUKI308.allyPull, PASSIVE);
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isHozuki308);
  if (units.length) installTurnTracker(battle);
  return units.map(h => {
    registerOwnerHandler(battle, "betting:308:turn-end:" + h.id, h.id, EV.TURN_END, async (ctx: any) => {
      if (bettingActive() && ctx?.actor?.id === h.id && isRealTurn(ctx.type)) await helpAlly(battle, h);
    });
    return { entityId: h.id, mechanic: "Control: 22% base Stun 1 bearer turn per hit, sure crit on stunned enemies; after his turn, if able to act: 2 x 10% ATK on a random controlled ally, all its controls removed, +30% bar" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "308_02": { note: "掌控: Stun, sure crit and the turn-end help run by betting-hozuki308.ts (compiled slots of the never-cast passive removed)", patch: { controlRefs: [], damage: [], timeline: [], purge: [] } },
  }),
  damageHook,
  install,
};
