// compile/betting-futakuchi263.ts — 二口女 (SR 263, Futakuchi) at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 263_01..263_03 (+ upgrade lines), buff 2632_1 妖气弹 (Yoki Bomb), tips_7 先机; data/kb/ai.json
// row 263 (duel note: empty); vdlonmyoji hero/263 (user-trusted): same text, 66% is its awakened value (40% before).
// Before this module: 恐惧 did nothing (no opening stacks, no gain) and 歉意 always hit twice, then gave one 妖气弹 (its own cost,
// compiled as a gain) that ran out in the same turn. The random target per hit was right: the generic PER_HIT_RANDOM loop of
// betting-mechanics.ts. That loop only serves skills no kit claims, so the damageHook below replaces it.
//   意外袭击 (263_01) · 120% ATK (L5, compiled and kept).
//   恐惧 (263_02, passive, sealed by passive suppression) · battle start (先机): 4 妖气弹. Each action of an ally: 66% to gain 1, max 6.
//   歉意 (263_03, 3 onibi) · uses all 妖气弹: 2 + 1 per stack hits (2 to 8) of 63% ATK (L5), each on a random enemy.
// AI: compiled KB rows kept: 歉意 whenever affordable, else 意外袭击 on an enemy below 20% HP first.
// Readings (unverified — listed in the coverage note):
//   · "友方行动时": Futakuchi and summons included (texts that leave them out say so), once per real turn in which the unit really
//     acted; counterattacks and assists do not count. Rolled after the action, so the own 歉意 can already give a stack for the next one.
//   · Without any stack 歉意 still hits twice. Stacks have no duration; as a buff state they can be dispelled.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, markDef, registerOwnerHandler, setStackedStatus, skillById, stacksOn, targetableFoes,
} from "./betting-shared.ts";
import { randomHitTarget } from "./betting-random-hit.ts";

export const FUTAKUCHI = Object.freeze({ startBombs: 4, gainP: 0.66, bombCap: 6, baseHits: 2, hitRatio: 63 });
export const BOMB_ID = "bet:2632_1";
const PASSIVE_ID = "263_02", APOLOGY_ID = "263_03", BOMB = "妖气弹", FEAR = "恐惧";

const bombDef = (): StatusDef => markDef({ id: BOMB_ID, name: BOMB, category: StatusCategory.BUFF_STATE, dispellable: true, removable: true,
  desc: "【增益、状态】每层可使『歉意』增加1次攻击次数，上限6层。" }, StatusBook);

export const isFutakuchi = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE_ID) && !!skillById(e, APOLOGY_ID);
export const bombsOn = (k: Entity): number => stacksOn(k, BOMB_ID, k.id);

export function setBombs(battle: any, k: Entity, n: number, reason: string): void {
  const before = bombsOn(k);
  const stacks = setStackedStatus(k, bombDef(), n, FUTAKUCHI.bombCap, k.id, []);
  if (stacks !== before) battle.trace.push({ t: "STACKS", id: k.id, status: BOMB_ID, name: BOMB, before, stacks, skill: FEAR, reason });
}

const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;

/** An ally has just acted: 66% for one more stack. */
function onAction(battle: any, k: Entity, ctx: any): void {
  if (ctx?.actor?.teamId !== k.teamId || !isRealTurn(ctx.type) || bombsOn(k) >= FUTAKUCHI.bombCap) return;
  battle.rng.expect("futakuchi263_fear");
  if (battle.rng.testHit(FUTAKUCHI.gainP)) setBombs(battle, k, bombsOn(k) + 1, "友方行动");
}

async function randomHit(battle: any, k: Entity, x: any, n: number, hurt: Entity[]): Promise<void> {
  const foes = targetableFoes(battle, k);
  if (!foes.length) return;
  battle.rng.expect("hit_target:" + x.name + "#" + n);
  const v = randomHitTarget(battle, k, battle.rng.pick(foes));
  if (!hurt.includes(v)) hurt.push(v);
  const ratio = Number(x.damage?.[0]?.ratioMax ?? FUTAKUCHI.hitRatio);
  await battle.withinResolution({ id: "HIT:" + x.name + "#" + n, type: "HIT" }, () =>
    battle.damage(k, v, k.prop("atk") * ratio / 100, DamageType.NORMAL, 1, x.lifesteal ?? null));
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== APOLOGY_ID) return null;
  return {
    kind: "FUTAKUCHI263_APOLOGY",
    run: async (battle, k, hurt) => {
      const hits = FUTAKUCHI.baseHits + bombsOn(k);
      setBombs(battle, k, 0, "歉意：消耗所有妖气弹");
      battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: x.name, hits, effect: "攻击次数 2 + 每层妖气弹1次" });
      for (let n = 1; n <= hits && k.alive; n++) await randomHit(battle, k, x, n, hurt);
    },
  };
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  return entities.filter(isFutakuchi).map(k => {
    registerOwnerHandler(battle, "betting:263:upper-hand:" + k.id, k.id, EV.BATTLE_START, () =>
      setBombs(battle, k, bombsOn(k) + FUTAKUCHI.startBombs, "先机"));
    registerOwnerHandler(battle, "betting:263:action:" + k.id, k.id, EV.SKILL_END, ctx => onAction(battle, k, ctx), "ALL");
    return { entityId: k.id, mechanic: "妖气弹: 4 at battle start, 66% per ally action (max 6) · 歉意 2 + stacks hits of 63%, each on a random enemy" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [PASSIVE_ID]: { note: "恐惧: 妖气弹 run in betting-futakuchi263.ts", patch: { statusRefConditionOnly: [0, 1] } },
    [APOLOGY_ID]: { note: "歉意: both 妖气弹 references are its cost and its hit count, not gains; the hits run in betting-futakuchi263.ts", patch: { statusRefConditionOnly: [0, 1] } },
  }),
  damageHook,
  install,
};
