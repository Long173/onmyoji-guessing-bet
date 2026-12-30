// compile/betting-mouba.ts — 孟婆 (SR 215, Global "Mouba") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 215_01..215_03 (+ upgrade lines), tips_6 护盾 (Shield), tips_2 基础概率 (base
// chance: effect hit vs effect RES), tips_104 沉默 (Silence: cannot use skills); data/kb/en-text.json (Global: Medicinal
// Soup / Soup Basin Ram / Fall from the Sky, same meaning; Soup Basin Ram's passive line says "own action bar");
// data/kb/ai.json row 215 (cast rows by enemies left and onibi; 1技能 targets an enemy below 20% HP first).
// Before this module the compiled IR: Medicinal Soup 120% (L5, correct) without the shield bonus; Soup Basin Ram
// 158% (L5, correct) + 40% push (correct) but the passive "+5% bar on enemy basic attacks" was a 5% self pull on every
// cast and never reacted to enemies; Fall from the Sky 158% to every enemy (correct) but its 20% push hit every enemy,
// Silence included. Both Silences were applied SOURCE_TURN for 1 turn, i.e. expired at the end of her own turn
// (never blocked a skill). The KB AI rows ("敌方剩余单位…") were unresolved by the AI compiler.
//   Medicinal Soup (215_01) · 120% ATK (L5, compiled, kept). "额外对护盾造成100%伤害": damage against shields is
//        doubled — the part absorbed by shields counts twice (final += min(final, shields / 2)).
//        KB target rule (<20% HP first) compiled, kept.
//   Soup Basin Ram (215_02, 1 onibi) · passive (sealed by passive suppression): an enemy's basic attack (counter /
//        forced basics included) → her action bar +5%. Cast: 158% ATK (L5) on the target, 50% base chance to
//        Silence it for 1 of its turns, then pushes its action bar back 40%.
//   Fall from the Sky (215_03, 3 onibi) · 158% ATK (L5) to every enemy, then 60% base chance each to Silence for 1 of
//        its turns; every enemy hit that does not carry Silence afterwards is pushed back 20%.
//   AI (KB, hand-written) · ≥ 2 enemies: onibi ≥ 3 → Fall from the Sky, else 50% Soup Basin Ram / 50% Medicinal Soup;
//        1 enemy: onibi > 5 → Fall from the Sky, else 50% / 50% (the KB row for 3..5 onibi is missing, see below).
// Readings (unverified — listed in the coverage note):
//   · The shield bonus doubles the damage dealt to shields (as Nezuko's Leg Kick), not a +100% hit on any shielded unit.
//   · "敌方普攻时" = any enemy basic-attack action (SKILL_START of a cost-0 *_01 skill), counterattacks included; the bar
//     gain moves her own bar (Global "own").
//   · "未受到沉默效果的单位" = after the Silence rolls, every hit enemy without Silence (an older Silence also spares it).
//   · Silence lasts 1 of the bearer's turns (2 counted when it lands inside the bearer's own turn).
//   · "敌方剩余单位" counts living non-summon enemies. Missing KB row (1 enemy, 3 ≤ onibi ≤ 5): 50% Soup Basin Ram /
//     50% Medicinal Soup (same as the onibi < 3 rows, i.e. she saves onibi for the > 5 threshold).
// Not modelled: nothing PvP-relevant (the skill text has no monster-only lines).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV } from "../kernel/types.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import { bettingActive, isSummonUnit, skillById, registerOwnerHandler, shiftBar, applyContested,
  untargetableInBetting, isVictim } from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { inOwnTurn, currentSkillOf } from "./betting-scope.ts";

export const MOUBA = Object.freeze({
  shieldExtra: 1.0, soupRatio: 120, ramRatio: 158, fallRatio: 158,
  barGain: 0.05, ramSilence: 0.5, ramPush: 0.4, fallSilence: 0.6, fallPush: 0.2,
  aiMultiEnemies: 2, aiUltOrbs: 3, aiSoloUltOrbs: 5, aiRamChance: 0.5,
});
export const SILENCE_ID = "silence";

export const isMouba = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "215_02") && !!skillById(e, "215_03");

const isBasic = (sk: any): boolean => !!sk && Number(sk.cost) === 0 && /_01$/.test(String(sk.ir?.id ?? ""));
const enemiesLeft = (battle: any, m: Entity): Entity[] =>
  (battle.enemiesOf(m.teamId) as Entity[]).filter(v => v.alive && !isSummonUnit(v));
const targetable = (battle: any, m: Entity): Entity[] =>
  (battle.enemiesOf(m.teamId) as Entity[]).filter(v => v.alive && !untargetableInBetting(v));

/** Damage against shields doubled: the part the shields absorb counts twice. Exported for the tests. */
export function soupShieldBonus(final: number, shields: number): number {
  return final + Math.min(final, shields / (1 + MOUBA.shieldExtra)) * MOUBA.shieldExtra;
}

const shieldTotal = (e: Entity): number =>
  ((e as any).shields ?? []).filter((s: any) => !s.broken && Number(s.value) > 0).reduce((t: number, s: any) => t + Number(s.value), 0);

const hitOnce = (battle: any, m: Entity, v: Entity, ratio: number, id: string) =>
  battle.withinResolution({ id, type: "HIT" }, () => battle.damage(m, v, m.prop("atk") * ratio, DamageType.NORMAL, 1, null));

/** Silence for 1 of the bearer's turns (2 when it lands inside the bearer's own turn). */
const silence = (battle: any, m: Entity, v: Entity, p: number, skill: string): Promise<boolean> =>
  applyContested(battle, m, v, bearerTurnControl(SILENCE_ID), p, inOwnTurn(battle, v) ? 2 : 1, [], { skill, ref: "tips_104" });

// ───────────────────────── Soup Basin Ram / Fall from the Sky ─────────────────────────

function ram(x: any): Hook {
  const name = x.name ?? "汤盆冲撞";
  return {
    kind: "MOUBA215_RAM",
    run: async (battle, m, hurt, primary) => {
      const v = primary?.alive && isVictim(m, primary) ? primary : targetable(battle, m)[0];
      if (!v) return;
      if (!hurt.includes(v)) hurt.push(v);
      await hitOnce(battle, m, v, Number(x.damage?.[0]?.ratioMax ?? MOUBA.ramRatio) / 100, "HIT:" + name + "#1");
      if (!v.alive || !m.alive) return;
      await silence(battle, m, v, MOUBA.ramSilence, name);
      if (v.alive) shiftBar(battle, v, -MOUBA.ramPush, name);
    },
  };
}

function fall(x: any): Hook {
  const name = x.name ?? "天降之物";
  return {
    kind: "MOUBA215_FALL",
    run: async (battle, m, hurt) => {
      const ratio = Number(x.damage?.[0]?.ratioMax ?? MOUBA.fallRatio) / 100;
      const order = targetable(battle, m);
      for (const v of order) {
        if (!m.alive) return;
        if (!v.alive) continue;
        if (!hurt.includes(v)) hurt.push(v);
        await hitOnce(battle, m, v, ratio, "HIT:" + name + "#" + (order.indexOf(v) + 1));
      }
      for (const v of order) {
        if (!m.alive) return;
        if (!v.alive) continue;
        await silence(battle, m, v, MOUBA.fallSilence, name);
        if (v.alive && !v.hasStatus(SILENCE_ID)) shiftBar(battle, v, -MOUBA.fallPush, name);
      }
    },
  };
}

function damageHook(x: any): Hook | null {
  if (!bettingActive()) return null;
  if (x?.id === "215_02") return ram(x);
  if (x?.id === "215_03") return fall(x);
  return null;
}

// ───────────────────────── AI ─────────────────────────

/** KB AI rows of 215 (the missing 1-enemy / 3..5-onibi row falls back to the 50% / 50% split). */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isMouba(self)) return null;
  const soup = skillById(self, "215_01"), ramSk = skillById(self, "215_02"), ult = skillById(self, "215_03");
  const orbs = battle.teams[self.teamId].orbs;
  const can = (sk: any) => !!sk && (!(costOf(sk) > 0) || orbs.canPay(costOf(sk)));
  const n = enemiesLeft(battle, self).length;
  const now = Number(orbs.current ?? 0);
  if (n >= MOUBA.aiMultiEnemies && now >= MOUBA.aiUltOrbs && can(ult)) {
    return { skill: ult, rule: "孟婆: 敌方剩余单位≥2且鬼火≥3 → 天降之物 (KB AI)" };
  }
  if (n < MOUBA.aiMultiEnemies && now > MOUBA.aiSoloUltOrbs && can(ult)) {
    return { skill: ult, rule: "孟婆: 敌方剩余单位=1且鬼火>5 → 天降之物 (KB AI)" };
  }
  battle.rng.expect("mouba215_ai_split");
  const pickRam = battle.rng.testHit(MOUBA.aiRamChance);
  if (pickRam && can(ramSk)) return { skill: ramSk, rule: "孟婆: 50%概率2技能 → 汤盆冲撞 (KB AI)" };
  return soup ? { skill: soup, rule: "孟婆: 50%概率普攻 → 药汤 (KB AI)" } : null;
}

// ───────────────────────── install ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  for (const m of entities.filter(isMouba)) {
    // Soup Basin Ram passive: an enemy's basic attack → her bar +5% (sealed by passive suppression).
    registerOwnerHandler(battle, "betting:215:enemy-basic:" + m.id, m.id, EV.SKILL_START, (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (!bettingActive() || !a || a.teamId === m.teamId || !m.alive || !isBasic(ctx?.skill)) return;
      shiftBar(battle, m, MOUBA.barGain, "汤盆冲撞");
    }, "ALL");
    // Medicinal Soup: damage against shields doubled.
    registerOwnerHandler(battle, "betting:215:soup-shield:" + m.id, m.id, EV.BEFORE_DAMAGE, (ctx: any) => {
      const res = ctx?.result, dst: Entity | undefined = ctx?.input?.target;
      if (!bettingActive() || ctx?.input?.source?.id !== m.id || !dst || !res || res.ignoresModifiers) return;
      if (currentSkillOf(battle, m)?.ir?.id !== "215_01") return;
      const shields = shieldTotal(dst);
      if (shields > 0) res.final = soupShieldBonus(res.final, shields);
    }, "ALL", { passive: false });
    out.push({ entityId: m.id, mechanic: "药汤 shield damage ×2 · 汤盆冲撞 enemy basic → +5% bar (passive), 158% + 50% Silence (bearer turns) + 40% push · 天降之物 158% all + 60% Silence, 20% push on the unsilenced · KB AI hand-written" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "215_02": { note: "汤盆冲撞: the enemy-basic +5% bar passive, the bearer-turn Silence and the 40% push run in betting-mouba.ts (compiled self pull on cast and SOURCE_TURN Silence removed)", patch: { timeline: [], controlRefs: [] } },
    "215_03": { note: "天降之物: the bearer-turn Silence and the 20% push on unsilenced enemies run in betting-mouba.ts (compiled unconditional push and SOURCE_TURN Silence removed)", patch: { timeline: [], controlRefs: [] } },
  }),
  damageHook,
  ruleSkill,
  install,
};
