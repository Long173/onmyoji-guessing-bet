// compile/betting-kamikui.ts — 食发鬼 (R 221, Global "Kamikui") at max skill level, awakened. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.json 221_01..221_03 (+ upgrade lines), tips_2 基础概率 / tips_102 沉睡 ("无法动作，受到伤害时
// 自动移除此效果"); data/kb/en-text.json (Global, same meaning); data/kb/ai.json row 221 (hand-written here: the
// compiled row drops a condition); data/kb/duiyi.json (duel notes: role 拉条,
// "非常朴实却好用的推条", AI "有火推条"). The KB has no awakening line for her, but its panel (118 SPD) is the awakened one: the awakened 真实之颜 line "敵の行動ゲージを30%ダウンさせる"
// comes from kamigame.jp (JP server, 髪喰い page, 2026-12-10; the Vietnamese site has no Kamikui page). Before this module
// the compiled 迷烟 Sleep expired at the end of her own turn (stock sleep = SOURCE_TURN), nothing woke a sleeper on
// damage (unless a 食梦貘 was on the field) and 真实之颜 pushed no bar.
//   发鞭 (221_01) · 120% ATK (compiled). KB target rule: an enemy below 20% HP first (compiled).
//   迷烟 (221_02, 3 onibi) · the target: 100% base chance (effect hit / RES contest) Sleep for 1 turn of the bearer.
//   沉睡 rule (tips_102) · a sleeping unit that takes damage (final > 0) wakes up. Installed as a battle rule while a
//        食发鬼 is on the field; when 食梦貘's rule (betting-yumekui.ts, same semantics + his own exception) is installed
//        in the battle, it is the one that runs.
//   真实之颜 (221_03, 3 onibi) · 104% ATK to all enemies (compiled); awakened: every enemy's action bar −30%.
//   AI (KB row, hand-written) · ≥2 enemies and onibi > 5 ⇒ 真实之颜; 3 < onibi < 5, 50% ⇒ 迷烟; otherwise 发鞭 (the
//        rows "50% ⇒ 发鞭" and "1 enemy left ⇒ 发鞭" and the no-match fallback all give 发鞭). The compiled row lost
//        "敌方单位剩余数量≥2" and cast 真实之颜 with one enemy left.
// Readings (unverified — listed in the coverage note):
//   · The awakened −30% bar applies to every living enemy after the hit, unconditionally (no chance written; not an
//     effect-hit contest); bar locks (缚足 etc.) still stop it.
//   · "1 turn" Sleep = the bearer's next turn (TARGET_TURN); a Sleep landing in the bearer's own turn lasts through its
//     next one.
//   · The duel note "只剩敌方一人时才有概率吹烟" disagrees with the KB AI row; the KB row is kept (迷烟 at 3 < onibi < 5
//     whatever the enemy count).
//   · "敌方单位剩余数量" counts every living enemy unit (summons included), as the compiled AI context does.
import type { Entity } from "../kernel/entity.ts";
import { EV } from "../kernel/types.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { targetableFoes,
  bettingActive, isSummonUnit, skillById, registerOwnerHandler, ensureGlobalHandler, noteValue, setNote,
  untargetableInBetting, applyContested, shiftBar,
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { inOwnTurn } from "./betting-scope.ts";

export const KAMIKUI = Object.freeze({
  sleepChance: 1, sleepTurns: 1, faceBar: 0.3,
  aiFaceOrbs: 5, aiSmokeLow: 3, aiSmokeHigh: 5, aiSmokeChance: 0.5,
});
export const SLEEP_ID = "sleep";
/** 食梦貘's wake rule (betting-yumekui.ts); when present it replaces ours. */
const YUMEKUI_WAKE = "betting:257:wake";
const N_SMOKE = "221:smoke:";

export const isKamikui = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "221_02") && !!skillById(e, "221_03");
const enemiesOf = (battle: any, k: Entity): Entity[] =>
  targetableFoes(battle, k);

/** 迷烟: 100% base Sleep for 1 turn of the bearer (2 when it lands in the bearer's own turn). */
export async function hazeSleep(battle: any, k: Entity, v: Entity, skill: string): Promise<boolean> {
  if (!v?.alive || v.teamId === k.teamId) return false;
  const turns = inOwnTurn(battle, v) ? KAMIKUI.sleepTurns + 1 : KAMIKUI.sleepTurns;
  return applyContested(battle, k, v, bearerTurnControl(SLEEP_ID), KAMIKUI.sleepChance, turns, [], { skill, ref: "tips_102" });
}

/** 真实之颜 (awakened): every living enemy's action bar −30%. */
export function trueFacePush(battle: any, k: Entity, skill: string): Entity[] {
  const foes = enemiesOf(battle, k);
  for (const v of foes) shiftBar(battle, v, -KAMIKUI.faceBar, skill + "·觉醒");
  return foes;
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || !isKamikui(self)) return false;
  if (x?.id === "221_02") {
    // The Sleep lands at SKILL_END (the target is known there); a cast that fell back to 发鞭 never gets here.
    setNote(self, N_SMOKE, 1);
    return true;
  }
  if (x?.id !== "221_03") return false;
  trueFacePush(battle, self, x.name ?? "真实之颜");
  return true;
}

/**
 * KB AI row 221, read whole. The compiled rule loses "敌方单位剩余数量≥2" (the "时且" between the two clauses is not
 * matched by the compiler's combined pattern, so only "鬼火>5" survives) and casts 真实之颜 at one enemy left.
 */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isKamikui(self)) return null;
  const face = skillById(self, "221_03"), smoke = skillById(self, "221_02"), whip = skillById(self, "221_01");
  const orbs = battle.teams[self.teamId].orbs;
  const n = Number(orbs.current ?? orbs.orb ?? 0);
  const pay = (sk: any): boolean => !!sk && orbs.canPay(costOf(sk));
  const foes = (battle.enemiesOf(self.teamId) as Entity[]).filter(e => e.alive).length;
  if (foes >= 2 && n > KAMIKUI.aiFaceOrbs && pay(face)) return { skill: face, rule: "食发鬼: 敌方≥2且鬼火>5 → 真实之颜 (KB AI)" };
  if (n > KAMIKUI.aiSmokeLow && n < KAMIKUI.aiSmokeHigh && pay(smoke)) {
    battle.rng.expect("kamikui_ai_smoke:" + self.id);
    if (battle.rng.testHit(KAMIKUI.aiSmokeChance)) return { skill: smoke, rule: "食发鬼: 3<鬼火<5, 50% → 迷烟 (KB AI)" };
  }
  return whip ? { skill: whip, rule: "食发鬼: 否则 → 发鞭 (KB AI: 50% / 敌方仅剩1个)" } : null;
}

function installWake(battle: any): void {
  ensureGlobalHandler(battle, "betting:221:wake", EV.AFTER_DAMAGE, (ctx: any) => {
    if (battle.bus.hasHandler(YUMEKUI_WAKE)) return;
    const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target;
    if (!dst?.alive || !(Number(ctx?.result?.final ?? 0) > 0)) return;
    const st = dst.statuses.find(s => s.def.id === SLEEP_ID);
    if (!st || !dst.expireStatus(st)) return;
    battle.trace.push({ t: "STATUS_REMOVE", id: dst.id, status: SLEEP_ID, name: st.def.name, by: "WAKE", side: "ENEMY", what: "CONTROL", src: src?.id ?? null, skill: "沉睡" });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: dst, status: SLEEP_ID, name: st.def.name, by: "WAKE", src: src?.id ?? null, skill: "沉睡" }, dst.id, dst.teamId);
  });
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isKamikui);
  if (!units.length) return out;
  installWake(battle);
  for (const k of units) {
    registerOwnerHandler(battle, "betting:221:smoke:" + k.id, k.id, EV.SKILL_END, async (ctx: any) => {
      if (ctx?.actor?.id !== k.id || noteValue(k, N_SMOKE) === null) return;
      setNote(k, N_SMOKE, null);
      const v: Entity | undefined = ctx?.target;
      if (v && (ctx?.skill?.ir?.id ?? ctx?.skill?.id) === "221_02") await hazeSleep(battle, k, v, ctx?.skill?.name ?? "迷烟");
    }, "ALL", { passive: false });
    // A cast outside her own turn has no SKILL_END: the mark never outlives the action.
    registerOwnerHandler(battle, "betting:221:smoke-clear:" + k.id, k.id, EV.ACTION_END, () => { setNote(k, N_SMOKE, null); }, "ALL", { passive: false });
    out.push({ entityId: k.id, mechanic: "迷烟 100% base Sleep 1 bearer turn · wake-on-damage rule · 真实之颜 awakened −30% bar on every enemy · KB AI (≥2 enemies and onibi > 5 ⇒ 真实之颜)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "221_02": { note: "迷烟: the Sleep (1 turn of the bearer) is applied by betting-kamikui.ts (the compiled control expired at the end of her own turn)", patch: { controlRefs: [] } },
  }),
  afterCast,
  ruleSkill,
  install,
};
