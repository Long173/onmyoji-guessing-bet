// compile/betting-kanko236.ts — 管狐 (R 236, Global "Kanko") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 236_01..236_03 (+ upgrade lines), buff 2366_1 狐怒印记 ("印记无法被驱散，每层提升75%伤害；造成
// 伤害消耗此印记"), tips 6 护盾 / 108 眩晕; vdlonmyoji hero 236 (same text); KB AI row 236; duel note 236 ("三技能随机").
// Before this module 竹之护 stunned Kanko at every cast, its marks did nothing and the shield gave neither DEF nor effect RES;
// 爆轰炮 never removed onibi.
//   竹管投掷 (236_01) · 125% ATK (L5): compiled, kept.
//   竹之护 (236_02, 0 onibi) · +30% own bar (compiled, kept), +1 狐怒印记 (max 4), undispellable shield of 30% max HP (L3). While
//        the shield stands: +100% DEF, +100% effect RES (L4). Shield destroyed: every mark is lost, stunned for 1 turn.
//   狐怒印记 [mark] · +75% damage per stack, all stacks used up by the hit that deals damage.
//   爆轰炮 (236_03, 2 onibi) · 266% ATK (L5), then 50% (100% on a crit) to remove 1 onibi of the enemy team.
//   AI   · KB rows (compiled, kept): HP >= 40% => 爆轰炮, below => 竹之护; basic: below 30% HP first. 爆轰炮 on a random enemy (duel
//        note; the KB has no target row).
// Readings (unverified — listed in the coverage note):
//   · The shield has no duration; a recast renews it to 30% (one shield, no addition) and the +100% are not added twice.
//   · The marks go with any damage Kanko deals (counters too), fully absorbed hits included.
//   · "50%的概率" is a plain chance: not raised by effect hit, not contested by effect RES.
//   · 竹之护 is an active skill: a passive seal does not stop its rules. The self-stun starts with Kanko's next turn.
// Not modelled: nothing duel-relevant.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  applyContested, bettingActive, drainOrbs, isSummonUnit, isVictim, markDef, registerOwnerHandler, setStackedStatus, skillById, stacksOn,
  targetableFoes,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";

export const KANKO = Object.freeze({
  markCap: 4, markDamage: 0.75, shield: 0.3, shieldDef: 1, shieldRes: 1, stunTurns: 1, cannonRatio: 266, drainChance: 0.5, drain: 1,
});
export const MARK_ID = "bet:2366_1", TUBE_ID = "bet:236_tube";
const GUARD_SKILL = "236_02", CANNON = "236_03", GUARD_NAME = "竹之护";
/** Handled before other reactions to the same damage: the marks belong to the hit that has just landed. */
const FIRST_PRIORITY = 100;

const wrathDef = () => markDef({ id: MARK_ID, name: "狐怒印记", category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】印记无法被驱散，每层提升75%伤害；造成伤害消耗此印记。" }, StatusBook);
const tubeDef = () => markDef({ id: TUBE_ID, name: "竹之护", category: StatusCategory.BUFF_MARK,
  desc: "护盾存在期间：提升100%防御和100%效果抵抗。" }, StatusBook);

export const isKanko = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, GUARD_SKILL) && !!skillById(e, CANNON);
export const marksOf = (k: Entity): number => stacksOn(k, MARK_ID, k.id);
const shieldId = (k: Entity): string => "sh_236_tube_" + k.id;
const hasTube = (k: Entity): boolean => k.shields.some(s => s.id === shieldId(k) && !s.broken);

/** Battle of each installed unit (the target hook has no battle argument). */
const BATTLE_OF = new WeakMap<Entity, any>();

function setMarks(battle: any, k: Entity, n: number, reason: string): void {
  const before = marksOf(k);
  const now = setStackedStatus(k, wrathDef(), n, KANKO.markCap, k.id, [{ prop: "dmgDealtB", value: KANKO.markDamage, mode: "FIXED" }]);
  if (now !== before) battle.trace.push({ t: "STACKS", id: k.id, status: MARK_ID, name: "狐怒印记", stacks: now, before, skill: GUARD_NAME, reason, ref: "buff_2366_1" });
}

function enterTube(battle: any, k: Entity): void {
  setMarks(battle, k, marksOf(k) + 1, "CAST");
  k.shields = k.shields.filter(s => s.id !== shieldId(k));
  const value = k.maxHp * KANKO.shield;
  k.addShield({ id: shieldId(k), value, sourceId: k.id, dispellable: false });
  battle.trace.push({ t: "SHIELD_APPLY", src: k.id, dst: k.id, value, base: "maxHp", ratio: KANKO.shield, skill: GUARD_NAME, reason: "CAST" });
  setStackedStatus(k, tubeDef(), 1, 1, k.id, [{ prop: "def", value: KANKO.shieldDef, mode: "ADD_RATE" }, { prop: "efr", value: KANKO.shieldRes, mode: "FIXED" }]);
}

/** The shield is gone: bonuses and marks go with it, then the self-stun. */
async function checkTube(battle: any, k: Entity): Promise<void> {
  if (!bettingActive() || !k.hasStatus(TUBE_ID) || hasTube(k)) return;
  setStackedStatus(k, tubeDef(), 0, 1, k.id, []);
  setMarks(battle, k, 0, "SHIELD_DESTROYED");
  if (!k.alive || !(k.hp > 0)) return;
  const turns = KANKO.stunTurns + (inOwnTurn(battle, k) ? 1 : 0);
  await applyContested(battle, k, k, bearerTurnControl("stun"), null, turns, [], { skill: GUARD_NAME, ref: "CONTROL:stun" });
}

async function onDamage(battle: any, k: Entity, ctx: any): Promise<void> {
  const input = ctx?.input, res = ctx?.result;
  if (!bettingActive() || !input || !res) return;
  if (input.target.id === k.id) await checkTube(battle, k);
  const dealt = Number(res.applied ?? 0) + Number(res.absorbed ?? 0);
  if (input.source.id === k.id && input.target.id !== k.id && !res.ignoresModifiers && dealt > 0 && marksOf(k) > 0) setMarks(battle, k, 0, "DAMAGE");
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== CANNON) return null;
  return {
    kind: "KANKO236_CANNON",
    run: async (battle, k, hurt, primary) => {
      const v = primary?.alive && isVictim(k, primary) ? primary : targetableFoes(battle, k)[0];
      if (!v) return;
      hurt.push(v);
      const ratio = Number(x.damage?.[0]?.ratioMax ?? KANKO.cannonRatio) / 100;
      const res: any = await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, () =>
        battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL, 1, x.lifesteal ?? null));
      battle.rng.expect("kanko_onibi");
      if (battle.rng.testHit(res?.isCrit ? 1 : KANKO.drainChance)) drainOrbs(battle, k, v.teamId, KANKO.drain, x.name);
    },
  };
}

function afterCast(battle: any, k: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== GUARD_SKILL || !isKanko(k)) return false;
  if (k.alive) enterTube(battle, k);
  return true;
}

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== CANNON || !cands.length || !isKanko(self)) return null;
  const battle = BATTLE_OF.get(self);
  if (!battle) return null;
  battle.rng.expect("kanko_target");
  return { target: battle.rng.pick(cands) ?? cands[0], rule: "管狐: 三技能随机 (duel note)" };
}

function install(battle: any, entities: Entity[]): Installed {
  const units = bettingActive() ? entities.filter(isKanko) : [];
  if (!units.length) return [];
  installTurnTracker(battle);
  return units.map(k => {
    BATTLE_OF.set(k, battle);
    const id = "betting:236:damage:" + k.id;
    if (!battle.bus.hasHandler(id)) {
      battle.bus.register({ id, ownerId: k.id, code: EV.AFTER_DAMAGE, range: "ALL", priority: FIRST_PRIORITY, passive: false,
        fn: async (ctx: any) => { await onDamage(battle, k, ctx); } });
    }
    registerOwnerHandler(battle, "betting:236:break:" + k.id, k.id, EV.SHIELD_BREAK, () => checkTube(battle, k), "SELF", { passive: false });
    return { entityId: k.id, mechanic: "竹之护: +1 mark (max 4, +75% damage each, used by the next damage), 30% max HP shield with +100% DEF / RES; destroyed => marks lost + stun 1 turn · 爆轰炮 266%, 50% (crit 100%) to remove 1 enemy onibi" };
  });
}

export const KIT: BettingKit = Object.freeze({
  patches: Object.freeze({
    [GUARD_SKILL]: { note: "竹之护: marks, shield, its bonuses and the stun of a destroyed shield run in betting-kanko236.ts", patch: { statusRefConditionOnly: [0, 1], controlRefs: [], shield: [], targeting: ["自身"] } },
  }),
  damageHook, afterCast, target, install,
});
