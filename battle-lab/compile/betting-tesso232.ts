// compile/betting-tesso232.ts — 铁鼠 (R 232, Global "Tesso") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 232_01..232_03 (+ upgrade lines), buffs 2321_1 钱击 ("降低-20%暴击"), 2322_1 收买
// ("降低-20%攻击"), 2323_1 破绽 ("-40%易伤"), tips_2 基础概率; data/kb/ai.json row 232; vdlonmyoji hero/232.json (same text as
// the KB: awakening only unlocks 横财护身, no extra line, no sub-skills).
// Before this module: 破绽 had no effect at all, 收买 was never applied (no handler), 钱击 / 破绽 counted the caster's turns and
// 钱击 added another -20% on every re-application.
//   钱响叮当 (232_01) · 125% ATK (L5), then 50% base chance of 钱击: -20 crit points, 2 turns. KB target rule (an enemy below
//        20% HP first): compiled, kept.
//   横财护身 (232_02, passive, sealed by passive suppression) · attacked by an enemy: 40% base chance of 收买 on the
//        attacker: -20% ATK, 2 turns. (The gold bonus has no effect in a duel.)
//   钱即正义 (232_03, 2 onibi) · 2 hits of 52% ATK (L5) on every enemy, each followed by 100% base chance of 破绽: damage
//        taken +40%, 2 turns; the second hit already profits from the first one's 破绽.
//   AI (KB row 232, hand-written; the row's two onibi groups are "> 5" and "<= 5") ·
//        more than 5 onibi: 6 or more 破绽 on the enemies => 钱响叮当, else 钱即正义;
//        5 onibi or less: fewer than 2 enemies, or any 破绽 on them => 钱响叮当, else 钱即正义.
// Readings (unverified — listed in the coverage note):
//   · No text says that 破绽 stacks: a new one refreshes it (max 1 per enemy). The AI threshold "6 or more" hints that the game
//     may count more than one per enemy; TESSO.exposedCap is the single number to change.
//   · "-40%易伤" = damage taken +40% (same wording and reading as 虫之痕 of 306).
//   · 收买 rolls once per attack (one skill cast), not per hit. Conduction, indirect, soul, reflected and
//     damage-over-time damage is no attack.
//   · AI row 3 (fewer than 2 enemies) belongs to the "<= 5 onibi" group; "enemies" = every unit he can target.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, applyContested, setStackedStatus, stacksOn,
  targetableFoes, foeUnits, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const TESSO = Object.freeze({
  basicRatio: 125, critDownChance: 0.5, critDown: 0.2,
  bribeChance: 0.4, atkDown: 0.2,
  hits: 2, hitRatio: 52, exposedChance: 1, exposed: 0.4, exposedCap: 1,
  turns: 2, aiOrbs: 5, aiExposed: 6, aiFewEnemies: 2,
});
export const CRIT_DOWN_ID = "bet:2321_1", BRIBE_ID = "bet:2322_1", EXPOSED_ID = "bet:2323_1";
const BASIC = "232_01", PASSIVE = "232_02", COINS = "232_03";
const PASSIVE_NAME = "横财护身";

type Effect = { prop: string; value: number; mode: "FIXED" | "ADD_RATE" };
interface Debuff { readonly id: string; readonly name: string; readonly desc: string; readonly chance: number; readonly cap: number; readonly effect: Effect }

const CRIT_DOWN: Debuff = Object.freeze({ id: CRIT_DOWN_ID, name: "钱击", desc: "【减益、状态】降低20%暴击。（betting: 232）",
  chance: TESSO.critDownChance, cap: 1, effect: { prop: "cri", value: -TESSO.critDown, mode: "FIXED" as const } });
const BRIBE: Debuff = Object.freeze({ id: BRIBE_ID, name: "收买", desc: "【减益、状态】降低20%攻击。（betting: 232）",
  chance: TESSO.bribeChance, cap: 1, effect: { prop: "atk", value: -TESSO.atkDown, mode: "ADD_RATE" as const } });
const EXPOSED: Debuff = Object.freeze({ id: EXPOSED_ID, name: "破绽", desc: "【减益、状态】40%易伤。（betting: 232，受到伤害提升40%）",
  chance: TESSO.exposedChance, cap: TESSO.exposedCap, effect: { prop: "dmgTakenD", value: TESSO.exposed, mode: "FIXED" as const } });

const defOf = (d: Debuff): StatusDef => markDef({ id: d.id, name: d.name, category: StatusCategory.DEBUFF_STATE,
  durationPolicy: "TARGET_TURN", dispellable: true, removable: true, desc: d.desc }, StatusBook);

export const isTesso = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE) && !!skillById(e, COINS);

/** Contested debuff for 2 of the bearer's turns; re-applied it is refreshed and never exceeds its cap. */
async function inflict(battle: any, t: Entity, v: Entity, d: Debuff, skill: string): Promise<boolean> {
  if (!v.alive) return false;
  const def = defOf(d), turns = TESSO.turns + (inOwnTurn(battle, v) ? 1 : 0);
  const before = stacksOn(v, d.id, t.id);
  const landed = await applyContested(battle, t, v, def, d.chance, turns, before ? [] : [d.effect], { skill, ref: d.id.replace("bet:", ""), cap: d.cap });
  if (landed && before) setStackedStatus(v, def, before + 1, d.cap, t.id, [d.effect], turns);
  return landed;
}

// ───────────────────────── 钱响叮当 / 钱即正义 ─────────────────────────

/** `hits` hits on every victim (the target, or all enemies), each hit followed by its debuff. */
function attackWith(x: any, kind: string, hits: number, fallbackRatio: number, debuff: Debuff, isAoe: boolean): Hook {
  const ratio = Number(x.damage?.[0]?.ratioMax ?? x.damage?.[0]?.ratio ?? fallbackRatio) / 100;
  return {
    kind,
    run: async (battle, t, hurt, primary) => {
      // A replaced damage loop receives an empty `hurt` and reports its victims there (compile/character.ts).
      const victims = isAoe ? targetableFoes(battle, t) : primary?.alive ? [primary] : [];
      hurt.push(...victims.filter(v => !hurt.includes(v)));
      for (let h = 1; h <= hits; h++) {
        await battle.withinResolution({ id: "HIT:" + x.name + "#" + h, type: "HIT" }, async () => {
          for (const v of victims) {
            if (!v.alive) continue;
            await battle.damage(t, v, t.prop("atk") * ratio, DamageType.NORMAL, 1, null);
            await inflict(battle, t, v, debuff, x.name);
          }
        });
      }
    },
  };
}

function damageHook(x: any): Hook | null {
  if (!bettingActive()) return null;
  if (x?.id === BASIC) return attackWith(x, "TESSO232_BASIC", 1, TESSO.basicRatio, CRIT_DOWN, false);
  if (x?.id === COINS) return attackWith(x, "TESSO232_COINS", TESSO.hits, TESSO.hitRatio, EXPOSED, true);
  return null;
}

// ───────────────────────── 横财护身 (passive) ─────────────────────────

/** Skill casts that already rolled 收买 (key = the cast's own resolution scope object). */
const ROLLED = new WeakMap<Entity, WeakSet<object>>();
const NOT_AN_ATTACK = ["soul:", "reflect:", STATUS_TICK_TAG];

async function onAttacked(battle: any, t: Entity, ctx: any): Promise<void> {
  const src: Entity | undefined = ctx?.input?.source;
  if (ctx?.input?.target?.id !== t.id || !src || src.teamId === t.teamId || !t.alive || !src.alive) return;
  const type = ctx.result?.type ?? ctx.input.type, tag = String(ctx.input.skillTag ?? "");
  if (type === DamageType.CONDUCTION || type === DamageType.INDIRECT || NOT_AN_ATTACK.some(p => tag.startsWith(p))) return;
  const attack: object | undefined = [...(battle.resolutionStack ?? [])].reverse().find((s: any) => s?.type === "SKILL");
  if (!attack) return;
  const rolled = ROLLED.get(t) ?? new WeakSet<object>();
  ROLLED.set(t, rolled);
  if (rolled.has(attack)) return;
  rolled.add(attack);
  await inflict(battle, t, src, BRIBE, PASSIVE_NAME);
}

// ───────────────────────── AI ─────────────────────────

/** 破绽 on the enemy side (all bearers and stacks). */
export const exposedCount = (battle: any, t: Entity): number =>
  foeUnits(battle, t).reduce((n, v) => n + v.statuses.filter(s => s.def.id === EXPOSED_ID).reduce((k, s) => k + s.stacks, 0), 0);

function ruleSkill(battle: any, t: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isTesso(t)) return null;
  const basic = skillById(t, BASIC), coins = skillById(t, COINS), cost = costOf(coins);
  const orbs = battle.teams[t.teamId].orbs, count = exposedCount(battle, t);
  const useBasic = (why: string) => (basic ? { skill: basic, rule: "铁鼠: " + why + " → 钱响叮当 (KB AI)" } : null);
  if (cost > 0 && !orbs.canPay(cost)) return useBasic("鬼火不足");
  if (orbs.current > TESSO.aiOrbs) {
    return count >= TESSO.aiExposed ? useBasic("鬼火>5，破绽≥6") : { skill: coins, rule: "铁鼠: 鬼火>5，破绽<6 → 钱即正义 (KB AI)" };
  }
  if (targetableFoes(battle, t).length < TESSO.aiFewEnemies) return useBasic("敌方剩余单位<2");
  return count > 0 ? useBasic("敌方存在破绽") : { skill: coins, rule: "铁鼠: 敌方均无破绽 → 钱即正义 (KB AI)" };
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isTesso);
  if (units.length) installTurnTracker(battle);
  return units.map(t => {
    registerOwnerHandler(battle, "betting:232:attacked:" + t.id, t.id, EV.AFTER_DAMAGE, ctx => onAttacked(battle, t, ctx), "ALL");
    return { entityId: t.id, mechanic: "钱响叮当: 50% crit -20% · 横财护身: attacked => 40% ATK -20% on the attacker · 钱即正义: 2 x 52% on all, each 100% damage taken +40% (all 2 bearer turns, base chances)" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [BASIC]: { note: "钱响叮当: 钱击 runs in betting-tesso232.ts (compiled: caster's turns, effect added again on every re-application)", patch: { statusRefConditionOnly: [0] } },
    [PASSIVE]: { note: "横财护身: 收买 runs in betting-tesso232.ts (compiled: never applied)", patch: { statusRefConditionOnly: [0], sourceBearerRefs: [] } },
    [COINS]: { note: "钱即正义: 破绽 is applied after each hit in betting-tesso232.ts (compiled: no effect, once per cast, caster's turns)", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  ruleSkill,
  install,
};
