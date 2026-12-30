// compile/betting-youkinshi256.ts — 妖琴师 (SR 256, Global "Maestro", wiki Youkinshi) at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 256_01..256_03 (+ upgrade lines), buffs.json 2562_1; vdlonmyoji hero 256 (no sub-skill;
// its awakened 疯魔琴心 text, with the Confusion, is already the KB text); KB AI row 256; duiyi.json ("鬼火大于二三技能，等于二二
// 技能，目标随机").
// Before this module 余音 gave no new turn and only +8 SPD until the end of HIS turn; 疯魔琴心 rolled its push once for all
// enemies together, and its Confusion could end before the victim acted.
//   惊弦 (256_01)            · 125% ATK (L5); KB target rule (below 20% HP first): compiled, kept.
//   余音 (256_02, 2 onibi)   · the target ally gets a new turn; every ally (himself included) +20 SPD (L5) for 1 bearer turn.
//   疯魔琴心 (256_03, 3 onibi) · 101% ATK (L5) on every enemy (compiled), then on each survivor: 20% chance to be pushed back 100%
//        of the action bar, and 20% base chance of Confusion for 1 turn.
//   AI  · compiled KB skill rows kept: 2+ enemies left or more than 5 onibi ⇒ 疯魔琴心, otherwise 余音; not affordable ⇒ 惊弦.
//        余音 target: a random ally (duel note).
// Readings (unverified — listed in the coverage note):
//   · The push is rolled for each enemy on its own; "20%概率" is a plain chance (no effect hit / RES), unlike the "基础概率" of
//     Confusion.
//   · 余音's new turn goes to ANOTHER ally shikigami (no summon, able to act or not); with none left the AI uses 惊弦.
//   · The new turn is played right after his turn (engine queue) and is the one turn the target keeps the +20 SPD for.
//   · With one enemy left and 3-5 onibi the KB row (余音) is followed; the duel note would say 疯魔琴心.
import type { Entity } from "../kernel/entity.ts";
import { StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { grantExtraTurn } from "../kernel/extra-turn.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { bettingActive, isSummonUnit, skillById, markDef, applyContested, shiftBar, targetableFoes } from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";

export const YOUKINSHI = Object.freeze({
  spd: 20, spdTurns: 1, pushChance: 0.2, pushBar: -1, confuseChance: 0.2, confuseTurns: 1,
});
/** Own id: the KB def 2562_1 (+8 SPD) counts on the caster's turns. */
export const ECHO_ID = "bet:2562_1";
const SKILL2 = "余音", SKILL3 = "疯魔琴心";

const echoDef = () => markDef({ id: ECHO_ID, name: "余音", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】提升20点速度。（betting: 余音 L5）" }, StatusBook);

export const isYoukinshi256 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "256_02") && !!skillById(e, "256_03");
const canReceiveTurn = (self: Entity, a: Entity | undefined): a is Entity =>
  !!a?.alive && a.teamId === self.teamId && a.id !== self.id && !isSummonUnit(a);
/** Turns of an effect of `turns` bearer turns: the running own turn of the bearer does not count. */
const bearerTurns = (battle: any, bearer: Entity, turns: number): number => turns + (inOwnTurn(battle, bearer) ? 1 : 0);

// ───────────────────────── skills ─────────────────────────

/** 余音: +20 SPD on every ally (refreshed, not stacked), then the new turn of the target. */
function lingeringNotes(battle: any, m: Entity, target: Entity | undefined): void {
  for (const a of battle.teams[m.teamId].aliveAll() as Entity[]) {
    const running = a.statuses.find(s => s.def.id === ECHO_ID);
    if (running) a.expireStatus(running);
    const duration = bearerTurns(battle, a, YOUKINSHI.spdTurns);
    const st: any = a.addStatus(echoDef(), m.id, 1, duration, [{ prop: "spd", value: YOUKINSHI.spd, mode: "FIXED" }], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: m.id, dst: a.id, status: ECHO_ID, name: SKILL2, category: StatusCategory.BUFF_STATE, duration, ref: "buff_2562_1", known: true, tag: st?.tag ?? null, skill: SKILL2 });
  }
  if (canReceiveTurn(m, target)) grantExtraTurn(battle, target, SKILL2);
}

/** 疯魔琴心 after its damage: push and Confusion, rolled on each surviving enemy. */
async function madHeart(battle: any, m: Entity): Promise<void> {
  for (const v of targetableFoes(battle, m)) {
    battle.rng.expect("256_push:" + v.id);
    if (battle.rng.testHit(YOUKINSHI.pushChance)) shiftBar(battle, v, YOUKINSHI.pushBar, SKILL3);
    await applyContested(battle, m, v, bearerTurnControl("confuse"), YOUKINSHI.confuseChance,
      bearerTurns(battle, v, YOUKINSHI.confuseTurns), [], { skill: SKILL3, ref: "tips_103" });
  }
}

async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || !isYoukinshi256(self)) return false;
  if (x?.id === "256_02") { lingeringNotes(battle, self, target); return true; }
  if (x?.id === "256_03") { await madHeart(battle, self); return true; }
  return false;
}

// ───────────────────────── AI ─────────────────────────

/** Battle of each installed unit (the target hook has no battle argument). */
const BATTLE_OF = new WeakMap<Entity, any>();

function gate(battle: any, self: Entity, sk: any): string | null {
  if (!bettingActive() || (sk?.ir ?? sk)?.id !== "256_02" || !battle || !self || !isYoukinshi256(self)) return null;
  const hasTarget = (battle.teams[self.teamId].members as Entity[]).some(a => canReceiveTurn(self, a));
  return hasTarget ? null : "NO_ALLY_FOR_NEW_TURN: 无其他友方式神存活";
}

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "256_02" || !isYoukinshi256(self)) return null;
  const battle = BATTLE_OF.get(self);
  const pool = cands.filter(a => canReceiveTurn(self, a));
  if (!battle || !pool.length) return null;
  battle.rng.expect("256_echo_target");
  return { target: battle.rng.pick(pool) ?? pool[0], rule: "妖琴师: 余音目标随机 (duiyi)" };
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isYoukinshi256);
  if (!units.length) return [];
  installTurnTracker(battle);
  return units.map(m => {
    BATTLE_OF.set(m, battle);
    return { entityId: m.id, mechanic: "余音: random other ally gets a new turn, every ally +20 SPD for 1 bearer turn · 疯魔琴心: per enemy 20% push of 100% bar and 20% base Confusion for 1 bearer turn" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "256_02": { note: "余音: the new turn and the L5 +20 SPD (bearer turns) run in betting-youkinshi256.ts (compiled +8 SPD slot removed)", patch: { statusRefConditionOnly: [0] } },
    "256_03": { note: "疯魔琴心: push and Confusion are rolled per enemy in betting-youkinshi256.ts (compiled: one push roll for all, source-turn Confusion)", patch: { timeline: [], effectProbs: [], controlRefs: [] } },
  }),
  afterCast, gate, target, install,
};
