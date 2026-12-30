// compile/betting-usagimaru289.ts — 兔丸 (R 289, Global "Usagi") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 289_01..289_03 (+ upgrade lines), buff 2892_1 胡萝卜 (Carrot), tips_1 解除 / tips_3
// 控制效果 / tips_7 先机 / tips_12 传导伤害; data/kb/ai.json row 289; vdlonmyoji hero/289.json for the awakened 治愈, whose
// last two lines the KB lacks: "回合开始时，获得2层胡萝卜。先机：获得1层胡萝卜。" (no extra sub-skills).
// Before this module: no Carrot ever existed; 守护之心 gave one ally 10% bar (level 1), never doubled; all three KB AI
// conditions were unresolved, so 守护之心 was never cast.
//   萌动 (289_01) · 125% ATK (L5), KB target rule (an enemy below 20% HP first): compiled, kept.
//   治愈 (289_02, passive, sealed by passive suppression) · taking non-conduction damage: 60% (L5) to gain 1 Carrot, at most
//        1 per attack; awakened: +2 at the start of each of her turns, +1 at the start of the battle. Max 4 Carrots,
//        each +40% effect RES (L4).
//   守护之心 (289_03, 2 onibi, impossible without a Carrot) · a random non-summon ally: Freeze / Sleep dispelled, Morph /
//        Stun / Deep Freeze removed, +30% action bar (L5). Then every Carrot is used up; each one gives another random
//        non-summon ally the bar increase. An ally under a control effect gets double (60%).
//   AI (KB) · an ally is controlled, or 4 Carrots => 守护之心; else 萌动.
// Readings (unverified — listed in the coverage note):
//   · "Random ally" includes herself, and all picks of one cast are different units (4 Carrots + 1 = the whole team of 5).
//   · The first ally's control is checked before the cleanse, so a unit freed by this cast still gets the double increase.
//   · The extra allies get the bar increase only, no cleanse.
//   · Every hit of an attack rolls the 60% until one succeeds; one attack = one skill cast. Damage outside a cast
//     (damage over time, souls after the cast) counts as an attack of its own. A hit absorbed by a shield counts.
//   · Carrot is a mark: no duration, cannot be dispelled.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, setStackedStatus, stacksOn, controlsOn, shiftBar,
  untargetableInBetting,
} from "./betting-shared.ts";

export const USAGI = Object.freeze({
  basicRatio: 125, carrotChance: 0.6, carrotCap: 4, carrotRes: 0.4, turnCarrots: 2, startCarrots: 1,
  bar: 0.3, controlledMultiplier: 2, castAt: 4,
});
export const CARROT_ID = "bet:2892_1";
const BASIC = "289_01", HEAL = "289_02", GUARD = "289_03";
const HEAL_NAME = "治愈";
const DISPELLED = Object.freeze({ ids: ["freeze", "sleep"], names: ["冰冻", "沉睡"] });
const REMOVED = Object.freeze({ ids: ["morph", "stun", "deepFreeze"], names: ["变形", "眩晕", "深度冰冻"] });

const carrotDef = (): StatusDef => markDef({ id: CARROT_ID, name: "胡萝卜", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "【增益、印记】每层提升40%效果抵抗（上限4层）。（betting: 289 L4）" }, StatusBook);

export const isUsagi = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, HEAL) && !!skillById(e, GUARD);
export const carrotsOn = (e: Entity): number => stacksOn(e, CARROT_ID, e.id);

function setCarrots(battle: any, u: Entity, n: number, skill: string): void {
  const before = carrotsOn(u);
  const after = setStackedStatus(u, carrotDef(), n, USAGI.carrotCap, u.id, [{ prop: "efr", value: USAGI.carrotRes, mode: "FIXED" }]);
  if (after !== before) battle.trace.push({ t: "STACKS", id: u.id, status: CARROT_ID, name: "胡萝卜", stacks: after, src: u.id, skill });
}

// ───────────────────────── 治愈 (passive) ─────────────────────────

/** Skill casts that already gave each Usagi its Carrot (key = the cast's own resolution scope object). */
const FED = new WeakMap<Entity, WeakSet<object>>();

/** The running skill cast (innermost, so a counter inside an attack is its own attack), or null outside a cast. */
function attackScope(battle: any): object | null {
  const stack: any[] = battle.resolutionStack ?? [];
  return [...stack].reverse().find(s => s?.type === "SKILL") ?? null;
}

function onDamaged(battle: any, u: Entity, ctx: any): void {
  if (ctx?.input?.target?.id !== u.id || !ctx.result || ctx.result.type === DamageType.CONDUCTION) return;
  if (!u.alive || !(u.hp > 0) || carrotsOn(u) >= USAGI.carrotCap) return;
  const attack = attackScope(battle);
  const fed = FED.get(u) ?? new WeakSet<object>();
  FED.set(u, fed);
  if (attack && fed.has(attack)) return;
  battle.rng.expect("usagimaru289:carrot");
  if (!battle.rng.testHit(USAGI.carrotChance)) return;
  if (attack) fed.add(attack);
  setCarrots(battle, u, carrotsOn(u) + 1, HEAL_NAME);
}

function onTurnStart(battle: any, u: Entity, ctx: any): void {
  if (ctx?.actor?.id !== u.id || (ctx.type !== "NORMAL" && ctx.type !== "NEW_TURN")) return;
  setCarrots(battle, u, carrotsOn(u) + USAGI.turnCarrots, HEAL_NAME);
}

// ───────────────────────── 守护之心 ─────────────────────────

const allies = (battle: any, u: Entity): Entity[] =>
  (battle.teams[u.teamId].members as Entity[]).filter(e => e.alive && !isSummonUnit(e) && !untargetableInBetting(e));

/** Up to `n` different units of `pool`, in random order. */
function pickRandom(battle: any, pool: readonly Entity[], n: number): Entity[] {
  if (n <= 0 || !pool.length) return [];
  battle.rng.expect("usagimaru289:ally");
  const one: Entity = battle.rng.pick([...pool]);
  return [one, ...pickRandom(battle, pool.filter(e => e !== one), n - 1)];
}

function cleanse(battle: any, u: Entity, v: Entity, skill: string): void {
  const matches = (d: StatusDef, group: { ids: readonly string[]; names: readonly string[] }) => group.ids.includes(d.id) || group.names.includes(d.name);
  for (const st of controlsOn(v)) {
    const by = matches(st.def, DISPELLED) && st.def.dispellable ? "DISPEL" : matches(st.def, REMOVED) && st.def.removable !== false ? "REMOVE" : null;
    if (!by || !v.expireStatus(st)) continue;
    const row = { status: st.def.id, name: st.def.name, by, side: "ALLY", what: "CONTROL", src: u.id, skill };
    battle.trace.push({ t: "STATUS_REMOVE", id: v.id, ...row });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: v, ...row }, v.id, v.teamId);
  }
}

function afterCast(battle: any, self: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== GUARD || !isUsagi(self)) return false;
  const carrots = carrotsOn(self);
  if (!(carrots > 0)) return true;
  const [first, ...others] = pickRandom(battle, allies(battle, self), 1 + carrots);
  if (!first) return true;
  const pull = (v: Entity, isControlled: boolean) =>
    shiftBar(battle, v, USAGI.bar * (isControlled ? USAGI.controlledMultiplier : 1), x.name);
  const wasControlled = controlsOn(first).length > 0;
  cleanse(battle, self, first, x.name);
  pull(first, wasControlled);
  setCarrots(battle, self, 0, x.name);
  for (const v of others) pull(v, controlsOn(v).length > 0);
  return true;
}

// ───────────────────────── AI ─────────────────────────

function gate(_battle: any, self: Entity, sk: any): string | null {
  if (!bettingActive() || (sk?.ir ?? sk)?.id !== GUARD || !isUsagi(self)) return null;
  return carrotsOn(self) > 0 ? null : "NO_CARROT";
}

function ruleSkill(battle: any, u: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isUsagi(u)) return null;
  const guard = skillById(u, GUARD), basic = skillById(u, BASIC), cost = costOf(guard);
  const isCastable = carrotsOn(u) > 0 && (!(cost > 0) || battle.teams[u.teamId].orbs.canPay(cost));
  if (isCastable && allies(battle, u).some(e => controlsOn(e).length > 0)) return { skill: guard, rule: "兔丸: 友方被控制 → 守护之心 (KB AI)" };
  if (isCastable && carrotsOn(u) >= USAGI.castAt) return { skill: guard, rule: "兔丸: 胡萝卜≥4 → 守护之心 (KB AI)" };
  return basic ? { skill: basic, rule: "兔丸: 萌动 (KB AI)" } : null;
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  return entities.filter(isUsagi).map(u => {
    const tag = (what: string) => "betting:289:" + what + ":" + u.id;
    registerOwnerHandler(battle, tag("first-move"), u.id, EV.BATTLE_START, () => setCarrots(battle, u, carrotsOn(u) + USAGI.startCarrots, HEAL_NAME));
    registerOwnerHandler(battle, tag("turn-start"), u.id, EV.TURN_START, ctx => onTurnStart(battle, u, ctx));
    registerOwnerHandler(battle, tag("damaged"), u.id, EV.AFTER_DAMAGE, ctx => onDamaged(battle, u, ctx), "ALL");
    return { entityId: u.id, mechanic: "治愈: Carrots (60% when damaged, +2 per own turn, +1 at battle start, max 4, +40% effect RES each) · 守护之心: cleanse + 30% bar on a random ally, 30% bar on one more ally per Carrot, doubled on controlled allies" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [HEAL]: { note: "治愈: Carrots are handled in betting-usagimaru289.ts", patch: { statusRefConditionOnly: [0] } },
    [GUARD]: { note: "守护之心: cleanse, bar increases and Carrot use run in betting-usagimaru289.ts (compiled: level 1 bar, separate random picks for dispel and remove)", patch: { timeline: [], purge: [], statusRefConditionOnly: [0, 1] } },
  }),
  afterCast,
  gate,
  ruleSkill,
  install,
};
