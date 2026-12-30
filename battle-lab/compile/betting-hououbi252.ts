// compile/betting-hououbi252.ts — 凤凰火 (SR 252, Global "Hououka") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 252_01..252_03 (+ upgrade lines), tips_2 基础概率 / tips_3 控制效果 / tips_108 眩晕
// ("无法被驱散，无法动作"); data/kb/en-text.json (Global); data/kb/ai.json row 252 (no duel note); vdlonmyoji hero/252.json
// (awakening = the passive 烈焰, same text as the KB; no extra sub-skills). Two points come from old guides (2016, not in the KB):
//   · news.17173.com/z/yys/content/12192016/114806587.shtml: "每个敌方式神最多只能被偷三次 … 最多只能获得三层偷取加成 …
//     最多可以获得30%的暴击率" = 3 stolen layers per enemy, 3 layers on her.
//   · the same page and gamersky 828959: 烈焰 = "攻击有减益效果的目标时" = one debuff alone is enough (debuff OR control).
// Before this module: 凤火 rolled its steal on EVERY enemy, took 10% OF the crit rate (50% → 5 points), ignored effect hit / RES
// and counted on her turns; 烈焰 never stunned; 凤凰业火 never gave a new turn.
//   凤火 Phoenix Fire (252_01) · 120% ATK (L5), then 50% base chance (effect hit / RES) to steal 10 points of crit rate from the
//        target for 2 turns.
//   烈焰 Blaze (252_02, passive, sealed by passive suppression) · each enemy she attacks while it has a debuff or a control
//        effect: 50% base chance to Stun it for 1 turn.
//   凤凰业火 Phoenix Karmic Fire (252_03, 3 onibi) · 119% ATK (L5) on every enemy; if it crits, 25% chance to gain a new turn.
//   AI (KB, compiled and kept) · 凤凰业火 whenever affordable; 凤火 on an enemy below 20% HP first.
// Readings (unverified — listed in the coverage note):
//   · New turn: one 25% roll per cast, however many enemies were crit. It can chain; no roll when she fell during the cast.
//   · 烈焰 looks at the enemy before the hit: the steal of the same 凤火 does not count, a steal still running does.
//     It rolls right after each hit. "攻击" = 凤火 and 凤凰业火 (also as counter / assist), not soul damage.
//   · Every layer is 10 flat points; an enemy with less is floored at 0 while she still gains 10. A new steal refreshes all
//     layers. Her gain and the enemy's loss are separate statuses (dispellable); her death gives the crit back.
//   · Durations count on the bearer's own turns; landing during the bearer's own turn, that turn is not counted.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import { grantExtraTurn } from "../kernel/extra-turn.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, applyContested, setStackedStatus, stacksOn, isDebuffOrControl,
  passiveSuppressed, targetableFoes,
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";

export const HOUOUBI = Object.freeze({
  basicRatio: 120, stealChance: 0.5, stealCrit: 0.1, stealTurns: 2, stealCap: 3,
  stunChance: 0.5, stunTurns: 1,
  fireRatio: 119, newTurnChance: 0.25,
});
const BASIC = "252_01", BLAZE = "252_02", FIRE = "252_03";
const BLAZE_NAME = "烈焰";
/** Kernel prefixes steal_up_ / steal_down_: kernel/steal.ts gives the stats back when she falls. */
export const STOLEN_ID = "steal_up_cri:252", ROBBED_ID = "steal_down_cri:252";

const stolenDef = (): StatusDef => markDef({ id: STOLEN_ID, name: "偷取·暴击", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "betting-hououbi252: 凤火 偷取10%暴击，持续2回合（上限3层）" }, StatusBook);
const robbedDef = (): StatusDef => markDef({ id: ROBBED_ID, name: "被偷取·暴击", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "betting-hououbi252: 被凤火偷取10%暴击，持续2回合（上限3层）" }, StatusBook);

export const isHououbi = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, BLAZE) && !!skillById(e, FIRE);
const isUp = (e: Entity): boolean => e.alive && e.hp > 0;
/** "n turns" on the bearer's own turns: a turn already running is not counted. */
const bearerTurns = (battle: any, e: Entity, n: number): number => n + (inOwnTurn(battle, e) ? 1 : 0);

// ───────────────────────── riders ─────────────────────────

async function stealCrit(battle: any, h: Entity, v: Entity, skill: string): Promise<void> {
  if (!isUp(h) || !isUp(v)) return;
  const def = robbedDef(), turns = bearerTurns(battle, v, HOUOUBI.stealTurns);
  const layers = stacksOn(v, ROBBED_ID, h.id) + 1;
  if (!await applyContested(battle, h, v, def, HOUOUBI.stealChance, turns, [], { skill, stacks: 1, cap: HOUOUBI.stealCap })) return;
  setStackedStatus(v, def, layers, HOUOUBI.stealCap, h.id, [{ prop: "cri", value: -HOUOUBI.stealCrit, mode: "FIXED" }], turns);
  const own = bearerTurns(battle, h, HOUOUBI.stealTurns);
  const gained = setStackedStatus(h, stolenDef(), stacksOn(h, STOLEN_ID, h.id) + 1, HOUOUBI.stealCap, h.id,
    [{ prop: "cri", value: HOUOUBI.stealCrit, mode: "FIXED" }], own);
  battle.trace.push({ t: "STATUS_APPLY", src: h.id, dst: h.id, status: STOLEN_ID, name: stolenDef().name, category: StatusCategory.BUFF_STATE, duration: own, known: true, skill, stacks: gained });
}

const isAblaze = (h: Entity, v: Entity): boolean => v.teamId !== h.teamId && !passiveSuppressed(h) && v.statuses.some(s => isDebuffOrControl(s.def));

/** One attack; 烈焰 checks the enemy before the hit and rolls after it. Returns true on a crit. */
async function strike(battle: any, h: Entity, v: Entity, ratio: number): Promise<boolean> {
  const ablaze = isHououbi(h) && isAblaze(h, v);
  const res = await battle.damage(h, v, h.prop("atk") * ratio, DamageType.NORMAL, 1, null);
  if (ablaze && isUp(h) && isUp(v)) {
    await applyContested(battle, h, v, bearerTurnControl("stun"), HOUOUBI.stunChance, bearerTurns(battle, v, HOUOUBI.stunTurns), [], { skill: BLAZE_NAME, ref: "tips_108" });
  }
  return !!res?.isCrit;
}

// ───────────────────────── casts ─────────────────────────

const ratioOf = (x: any, fallback: number): number => Number(x.damage?.[0]?.ratioMax ?? x.damage?.[0]?.ratio ?? fallback) / 100;

async function castBasic(battle: any, h: Entity, x: any, hurt: Entity[], v?: Entity): Promise<void> {
  if (!v?.alive) return;
  if (!hurt.includes(v)) hurt.push(v);
  await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, () => strike(battle, h, v, ratioOf(x, HOUOUBI.basicRatio)));
  if (v.teamId !== h.teamId) await stealCrit(battle, h, v, x.name);
}

async function castFire(battle: any, h: Entity, x: any, hurt: Entity[]): Promise<void> {
  const foes = targetableFoes(battle, h);
  hurt.push(...foes.filter(v => !hurt.includes(v)));
  let hasCrit = false;
  await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, async () => {
    for (const v of foes) {
      if (!v.alive || !h.alive) continue;
      if (await strike(battle, h, v, ratioOf(x, HOUOUBI.fireRatio))) hasCrit = true;
    }
  });
  if (!hasCrit || !isUp(h)) return;
  battle.rng.expect("hououbi252:new-turn");
  if (battle.rng.testHit(HOUOUBI.newTurnChance)) grantExtraTurn(battle, h, x.name);
}

function damageHook(x: any): Hook | null {
  if (!bettingActive()) return null;
  if (x?.id === BASIC) return { kind: "HOUOUBI252_BASIC", run: (battle, h, hurt, primary) => castBasic(battle, h, x, hurt, primary) };
  if (x?.id === FIRE) return { kind: "HOUOUBI252_FIRE", run: (battle, h, hurt) => castFire(battle, h, x, hurt) };
  return null;
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isHououbi);
  if (units.length) installTurnTracker(battle);
  return units.map(h => ({ entityId: h.id, mechanic: "凤火: 50% base steal of 10 crit points (2 turns, 3 layers) · 烈焰: 50% base Stun 1 turn on attacked enemies with a debuff / control · 凤凰业火: crit ⇒ 25% new turn (one roll per cast)" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [BASIC]: { note: "凤火: the crit steal of the target runs in betting-hououbi252.ts (compiled: every enemy, 10% of its crit rate, uncontested)", patch: { steals: [] } },
    [BLAZE]: { note: "烈焰: the Stun runs in betting-hououbi252.ts (compiled slot of the never-cast passive removed)", patch: { controlRefs: [] } },
  }),
  damageHook,
  install,
};
