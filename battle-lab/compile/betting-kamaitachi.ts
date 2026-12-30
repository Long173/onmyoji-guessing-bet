// compile/betting-kamaitachi.ts — 镰鼬 (SR 261, Global "Kamaitachi") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 261_01..261_03 (+ upgrade lines), tips_2 基础概率 / tips_108 眩晕 ("无法被驱散，
// 无法动作"), buff 2613_1 二哥呼哨 (【增益、状态】+15% ATK) / 2614_1 三弟呼哨 (【增益、状态】+10% RES); data/kb/en-text.json
// (Global: Beatdown / Strength in Numbers / Brotherly Bond, Second / Third Brother's Whistle); data/kb/ai.json row 261
// (hand-written here: the compiled row cannot resolve "二哥呼啸buff" — the AI text writes 啸, the buff is 呼哨 — so both
// rows were skipped and he never cast Brotherly Bond); duel notes (role 拉条, "友方均无加攻BUFF时放技能").
// Before this module: Beatdown dealt its damage only (the random rider was skipped as RANDOM_ONE_OF), Strength in
// Numbers did nothing, Brotherly Bond gave +15% ATK / +10% RES (ADD_RATE on a 0 base = no RES at all) counted on his
// own turns, with no L2/L4/L5 values and no L3 action bar.
//   胖揍 Beatdown (261_01) · 120% ATK (L5, compiled ratio; the damage loop is replaced to add the rider), then 20% base
//        chance (effect hit / RES contest, one roll) to put ONE random effect on the target: DEF −30% for 2 turns,
//        Stun for 1 turn, or a tick of 5% of its own max HP at each of its turn starts for 2 turns.
//        KB target rule (an enemy below 20% HP first): compiled, kept.
//   人多势众 Strength in Numbers (261_02, passive) · at the end of each of his turns (normal or new), 30% (L5) chance to
//        gain a new turn (kernel/extra-turn.ts, played right after the current turn). Sealed by passive suppression.
//   兄弟之绊 Brotherly Bond (261_03, 3 onibi) · every living ally (himself included): Second Brother's Whistle +25% ATK
//        (L5) and Third Brother's Whistle +20% Effect RES (L4), 2 turns of the bearer; L3: every living ally +30% action
//        bar. A recast refreshes the buffs (no double bonus).
//   AI (KB row, hand-written) · no ally carries Second Brother's Whistle and 3 onibi ⇒ Brotherly Bond; otherwise Beatdown.
// Readings (unverified — listed in the coverage note):
//   · The rider: the pick is rolled first (1/3 each), then the 20% chance / RES contest decides whether it lands.
//   · Enemy durations count on the bearer's turns (TARGET_TURN); landing during the bearer's own turn adds one turn.
//     The 5% tick is the bearer's own max HP, indirect damage, at its turn start (each of 2 turns), no ATK cap.
//   · Ally buff durations count on the bearer's turns (TARGET_TURN, 2); his own pair loses its first turn at the end of
//     the casting turn (as Koi's Bubble Shield). "友方全体" for the +30% bar includes himself (his bar was reset at
//     turn start, so he keeps 30%). Bar locks (缚足) still stop it.
//   · Strength in Numbers rolls at every turn end of his (a new turn included, so it can chain, as the Soultaker soul),
//     also while controlled; pseudo turns (counters) have no turn end and never roll. Pure chance (no effect hit).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import { grantExtraTurn } from "../kernel/extra-turn.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { targetableFoes,
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, applyContested,
  untargetableInBetting, shiftBar, entityById, STATUS_TICK_TAG, isVictim
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";

export const KAMAITACHI = Object.freeze({
  basicRatio: 120, riderChance: 0.2,
  defDown: -0.3, defTurns: 2, stunTurns: 1, dotRatio: 0.05, dotTurns: 2,
  extraTurnChance: 0.3,
  bondAtk: 0.25, bondEfr: 0.2, bondTurns: 2, bondBar: 0.3,
});
export const DEF_DOWN_ID = "bet:261_defDown";
export const DOT_ID = "bet:261_dot";
export const WHISTLE2_ID = "bet:261_whistle2";
export const WHISTLE3_ID = "bet:261_whistle3";
/** The compiled buff id (BASE mode) still counts for the AI check. */
const KB_WHISTLE2_ID = "2613_1";
export type Rider = "defDown" | "stun" | "dot";
export const RIDERS: readonly Rider[] = Object.freeze(["defDown", "stun", "dot"]);

const defDownDef = () => markDef({ id: DEF_DOWN_ID, name: "破防", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "betting-kamaitachi: 胖揍 降低30%防御，持续2回合" }, StatusBook);
const dotDef = () => markDef({ id: DOT_ID, name: "胖揍·伤势", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "betting-kamaitachi: 胖揍 每回合受到生命上限5%的伤害，持续2回合" }, StatusBook);
const whistle2Def = () => markDef({ id: WHISTLE2_ID, name: "二哥呼哨", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】提升25%攻击。（betting: 兄弟之绊 L5）" }, StatusBook);
const whistle3Def = () => markDef({ id: WHISTLE3_ID, name: "三弟呼哨", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】提升20%效果抵抗。（betting: 兄弟之绊 L4）" }, StatusBook);

export const isKamaitachi = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "261_02") && !!skillById(e, "261_03");
const alliesOf = (battle: any, k: Entity): Entity[] => (battle.teams[k.teamId].members as Entity[]).filter(a => a.alive);
const enemiesOf = (battle: any, k: Entity): Entity[] =>
  targetableFoes(battle, k);

/** One of Beatdown's three effects on `v` (chance / RES contest included). Returns true when it landed. */
export async function applyRider(battle: any, k: Entity, v: Entity, rider: Rider, skill: string, p: number = KAMAITACHI.riderChance): Promise<boolean> {
  if (!v?.alive || v.teamId === k.teamId) return false;
  const extra = inOwnTurn(battle, v) ? 1 : 0;
  if (rider === "stun") {
    return applyContested(battle, k, v, bearerTurnControl("stun"), p, KAMAITACHI.stunTurns + extra, [], { skill, ref: "tips_108" });
  }
  if (rider === "defDown") {
    // A refresh keeps one −30% (addStatus merges and would add the effect again).
    const has = v.statuses.some(s => s.def.id === DEF_DOWN_ID && s.sourceId === k.id);
    const fx = has ? [] : [{ prop: "def", value: KAMAITACHI.defDown, mode: "ADD_RATE" as const }];
    return applyContested(battle, k, v, defDownDef(), p, KAMAITACHI.defTurns + extra, fx, { skill, ref: "261_01:defDown" });
  }
  return applyContested(battle, k, v, dotDef(), p, KAMAITACHI.dotTurns + extra, [], { skill, ref: "261_01:dot" });
}

/** Beatdown's rider: one random pick, then one 20% roll. */
export async function beatdownRider(battle: any, k: Entity, v: Entity, skill: string): Promise<Rider> {
  battle.rng.expect("261_rider_pick:" + k.id);
  const rider = RIDERS[battle.rng.int(0, RIDERS.length - 1)];
  await applyRider(battle, k, v, rider, skill);
  return rider;
}

function damageHook(x: any): any {
  if (!bettingActive() || x?.id !== "261_01") return null;
  const name = x.name ?? "胖揍";
  return {
    kind: "KAMAITACHI_BEATDOWN",
    run: async (battle: any, k: Entity, hurt: Entity[], primary?: Entity) => {
      const v = primary?.alive && isVictim(k, primary) ? primary : enemiesOf(battle, k)[0];
      if (!v) return;
      hurt.push(v);
      const ratio = Number(x.damage?.[0]?.ratioMax ?? KAMAITACHI.basicRatio) / 100;
      await battle.withinResolution({ id: "HIT:" + name + "#1", type: "HIT" },
        () => battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL, 1, null));
      if (isKamaitachi(k) && v.alive) await beatdownRider(battle, k, v, name);
    },
  };
}

/** Brotherly Bond: both Whistles (2 bearer turns, refreshed on a recast) and +30% bar on every living ally. */
export function brotherlyBond(battle: any, k: Entity, skill: string): Entity[] {
  const team = alliesOf(battle, k);
  for (const a of team) {
    for (const [def, fx] of [
      [whistle2Def(), { prop: "atk", value: KAMAITACHI.bondAtk, mode: "ADD_RATE" as const }],
      [whistle3Def(), { prop: "efr", value: KAMAITACHI.bondEfr, mode: "FIXED" as const }],
    ] as const) {
      const old = a.statuses.find(s => s.def.id === def.id && s.sourceId === k.id);
      if (old) a.expireStatus(old);
      const st = a.addStatus(def, k.id, 1, KAMAITACHI.bondTurns, [fx], 1);
      battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: a.id, status: def.id, name: def.name, category: def.category, duration: KAMAITACHI.bondTurns, ref: def.id === WHISTLE2_ID ? "buff_2613_1" : "buff_2614_1", known: true, tag: st.tag, skill });
    }
  }
  for (const a of team) shiftBar(battle, a, KAMAITACHI.bondBar, skill);
  return team;
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || !isKamaitachi(self) || x?.id !== "261_03") return false;
  brotherlyBond(battle, self, x.name ?? "兄弟之绊");
  return true;
}

const hasWhistle = (e: Entity): boolean => e.statuses.some(s => s.def.id === WHISTLE2_ID || s.def.id === KB_WHISTLE2_ID);

/** KB AI row 261: no ally with Second Brother's Whistle ⇒ Brotherly Bond, otherwise Beatdown. */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isKamaitachi(self)) return null;
  const bond = skillById(self, "261_03"), basic = skillById(self, "261_01");
  const orbs = battle.teams[self.teamId].orbs;
  if (bond && !alliesOf(battle, self).some(hasWhistle) && orbs.canPay(costOf(bond))) {
    return { skill: bond, rule: "镰鼬: 友方单位均无二哥呼哨 → 兄弟之绊 (KB AI)" };
  }
  return basic ? { skill: basic, rule: "镰鼬: 友方存在二哥呼哨（或鬼火不足）→ 胖揍 (KB AI)" } : null;
}

const realTurn = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isKamaitachi);
  if (!units.length) return out;
  installTurnTracker(battle);
  // Beatdown's tick (outlives him: the status keeps its source).
  ensureGlobalHandler(battle, "betting:261:dot-tick", EV.TURN_START, async (ctx: any) => {
    const v: Entity | undefined = ctx?.actor;
    if (!v?.alive || !realTurn(ctx)) return;
    for (const st of v.statuses.filter(s => s.def.id === DOT_ID)) {
      const src = entityById(battle, st.sourceId);
      if (!src || !v.alive) continue;
      await dealDamage(battle, { source: src, target: v, base: v.maxHp * KAMAITACHI.dotRatio, rate: 1, type: DamageType.INDIRECT, skillTag: STATUS_TICK_TAG + "261" } as any);
    }
  });
  for (const k of units) {
    registerOwnerHandler(battle, "betting:261:extra-turn:" + k.id, k.id, EV.TURN_END, (ctx: any) => {
      if (ctx?.actor?.id !== k.id || !k.alive || !realTurn(ctx)) return;
      battle.rng.expect("261_extra_turn:" + k.id);
      if (!battle.rng.testHit(KAMAITACHI.extraTurnChance)) return;
      battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "人多势众", effect: "回合结束时，30%概率获得新的回合" });
      grantExtraTurn(battle, k, "人多势众");
    });
    out.push({ entityId: k.id, mechanic: "胖揍 120% + 20% base one random of DEF −30% 2 turns / Stun 1 turn / 5% max-HP tick 2 turns · 人多势众 30% new turn at turn end (chains) · 兄弟之绊 +25% ATK / +20% RES 2 bearer turns + 30% bar to every ally · KB AI (no Whistle ⇒ 兄弟之绊)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "261_03": { note: "兄弟之绊: both Whistles at max level (+25% ATK / +20% RES, bearer turns) and the L3 +30% bar run by betting-kamaitachi.ts (compiled 15% / 10% slots removed)", patch: { statusRefConditionOnly: [0, 1] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  install,
};
