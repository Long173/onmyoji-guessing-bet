// compile/betting-youko254.ts — 妖狐 (SR 254, Youko) at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 254_01..254_03 (+ upgrade lines), buff_2542_1 聚气 (Qi Gathering); data/kb/ai.json row 254;
// vdlonmyoji hero/254 (same text, no awakened skill line). kamigame.jp 陰陽師/式神/妖狐 (JP server, last updated 2022-05, read
// 2026-12-24) for what the KB leaves open: the repeat goes on until a roll fails; the follow-up of Gale Blade Whirl is one more
// use of the whole skill without onibi, after the first chain, with its own repeat rolls; a normal attack comes twice.
// Before this module: 聚气 did nothing (no ATK stacks, no follow-up) and 狂风刃卷 never repeated (always 2 hits).
//   风刃 (254_01) · 100% ATK (L5).
//   聚气 (254_02, passive, sealed by passive suppression) · each damage he deals: +1 stack (max 10), +6% ATK per stack (L5).
//        Target above 50% HP after an attack => the same attack once more on it, at most 1 follow-up per attack.
//   狂风刃卷 (254_03, 3 onibi) · 2 x 78% ATK (L5), then 50% to use the skill again on the same target for free, rolled after every
//        use; the follow-up of 聚气 is a further use with its own rolls.
//   AI · compiled KB rows kept: 狂风刃卷 whenever affordable; both skills target an enemy above 50% HP first.
// Readings (unverified — listed in the coverage note):
//   · "One attack" = one action: a cast with all its repeats gives a single follow-up, not one per hit or per repeat.
//   · The target's HP is checked after that attack (repeats included), strictly above 50%, shields not counted.
//   · Stacks come from hits of his skills (absorbed hits too, immune ones not), not from soul damage. No duration is written: they
//     stay until dispelled (buff status). A stack counts from the next hit on.
//   · Repeats and follow-up belong to the same action: counterattacks answer once. They stop when he can no longer act.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, StatusCategory } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, setStackedStatus, stacksOn, passiveSuppressed, untargetableInBetting,
} from "./betting-shared.ts";

export const YOUKO = Object.freeze({
  basicRatio: 100, whirlRatio: 78, whirlHits: 2, repeat: 0.5, qiCap: 10, qiAtk: 0.06, followHp: 0.5,
});
/** Safety stop of the endless repeat (uses of the skill in one chain). */
const CHAIN_LIMIT = 60;
export const QI_ID = "bet:2542_1";
const BASIC = "风刃", QI = "聚气", WHIRL = "狂风刃卷";

const qiDef = () => markDef({ id: QI_ID, name: QI, category: StatusCategory.BUFF_STATE, dispellable: true, removable: true,
  desc: "【增益、状态】每层提升6%攻击（L5），上限10层。" }, StatusBook);

export const isYouko = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "254_01") && !!skillById(e, "254_03");
export const qiStacks = (y: Entity): number => stacksOn(y, QI_ID, y.id);

interface Attack { readonly name: string; readonly ratio: number; readonly hits: number; readonly repeat: number }
const ATTACKS: Readonly<Record<string, Attack>> = Object.freeze({
  "254_01": Object.freeze({ name: BASIC, ratio: YOUKO.basicRatio, hits: 1, repeat: 0 }),
  "254_03": Object.freeze({ name: WHIRL, ratio: YOUKO.whirlRatio, hits: YOUKO.whirlHits, repeat: YOUKO.repeat }),
});

function gainQi(battle: any, y: Entity): void {
  if (!y.alive || passiveSuppressed(y)) return;
  const from = qiStacks(y);
  if (from >= YOUKO.qiCap) return;
  const stacks = setStackedStatus(y, qiDef(), from + 1, YOUKO.qiCap, y.id, [{ prop: "atk", value: YOUKO.qiAtk, mode: "ADD_RATE" }]);
  battle.trace.push({ t: "STACKS", id: y.id, status: QI_ID, name: QI, from, stacks, skill: QI, ref: "buff_2542_1" });
}

const canGoOn = (y: Entity, v: Entity): boolean =>
  y.alive && v.alive && !untargetableInBetting(v) && !isActionPrevented(y.statusDefs());

/** One use of the skill; returns the number of hits made so far in this action. */
async function useOnce(battle: any, y: Entity, v: Entity, a: Attack, hitsBefore: number): Promise<number> {
  let n = hitsBefore;
  for (let h = 0; h < a.hits && y.alive && v.alive; h++) {
    n++;
    await battle.withinResolution({ id: "HIT:" + a.name + "#" + n, type: "HIT" }, async () => {
      const res = await battle.damage(y, v, y.prop("atk") * a.ratio / 100, DamageType.NORMAL, 1, null);
      if (Number(res?.final ?? 0) > 0) gainQi(battle, y);
    });
  }
  return n;
}

/** The skill and its repeats on the same target (one attack for 聚气). */
async function attackChain(battle: any, y: Entity, v: Entity, a: Attack, hitsBefore: number): Promise<number> {
  let n = await useOnce(battle, y, v, a, hitsBefore);
  for (let i = 1; i < CHAIN_LIMIT && a.repeat > 0 && canGoOn(y, v); i++) {
    battle.rng.expect("youko254_repeat");
    if (!battle.rng.testHit(a.repeat)) break;
    battle.trace.push({ t: "PASSIVE_PROC", actor: y.id, skill: a.name, target: v.id, repeats: i, effect: "50%概率：对同一目标重复施放此技能" });
    n = await useOnce(battle, y, v, a, n);
  }
  return n;
}

function damageHook(x: any): Hook | null {
  const a = ATTACKS[String(x?.id ?? "")];
  if (!bettingActive() || !a) return null;
  return {
    kind: "YOUKO_ATTACK",
    run: async (battle, y, _hurt, primary) => {
      if (!primary?.alive) return;
      const n = await attackChain(battle, y, primary, a, 0);
      if (passiveSuppressed(y) || !canGoOn(y, primary) || !(primary.hp / primary.maxHp > YOUKO.followHp)) return;
      battle.trace.push({ t: "PASSIVE_PROC", actor: y.id, skill: QI, target: primary.id, effect: "目标生命值高于50%：追加一次相同的攻击" });
      await attackChain(battle, y, primary, a, n);
    },
  };
}

function install(_battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  return entities.filter(isYouko).map(y => ({
    entityId: y.id,
    mechanic: "聚气 +6% ATK per damage dealt (max 10), same attack once more on a target above 50% HP · 狂风刃卷 2 x 78%, 50% to repeat for free after every use",
  }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "254_02": { note: "聚气: stacks and the follow-up attack run in betting-youko254.ts", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  install,
};
