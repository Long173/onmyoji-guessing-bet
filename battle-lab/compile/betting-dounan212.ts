// compile/betting-dounan212.ts — 童男 (R 212, Global "Oguna") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.json 212_01..212_03 (+ upgrade lines), buff 2121_1 障目, data/kb/ai.json row 212, duel notes
// (duiyi.json: "有友方死亡时放技能"); vdlonmyoji hero/212.json (awakened 212_03: +30% action bar, absent from the KB; no sub-skills).
//   羽刃 Feather Blade (212_01) · 125% ATK (L5, compiled, kept), then 100% base chance of 障目 (-10% effect hit) for 2 turns.
//   羽衣 Feather Robe (212_02, passive) · every damage taken is cut by 5% of his max HP (L5), at most 40% of that damage.
//   魂之祭献 Sacrifice of the Soul (212_03, 3 onibi) · revives every fallen ally, heals each for 30% of his max HP and gives it
//        +30% action bar (awakened), then he sacrifices himself.
//   AI · a fallen ally that can be revived and 3 onibi ⇒ 212_03; else 212_01 (KB target rule kept: an enemy below 20% HP first).
// Readings (unverified — listed in the coverage note):
//   · "为其治疗…及增加行动条": 其 = the revived allies; allies still alive get nothing.
//   · 30% 生命上限 = HIS max HP (the simulator's rule for caster heals). The heal cannot crit (compiled rule, kept).
//   · 障目 counts the bearer's turns; "降低-10%" = 10% less.
//   · 羽衣 is worked out after every other modifier and before shields. It covers every damage type, not HP loss.
//   · 牺牲 is a defeat without a killer: ally-defeat effects see it and he can be revived later, but effects that prevent a
//     defeat do not stop it.
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory } from "../kernel/types.ts";
import type { StatusDef } from "../kernel/status.ts";
import { StatusBook } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { applyContested, bettingActive, isSummonUnit, markDef, shiftBar, skillById } from "./betting-shared.ts";

export const DOUNAN212 = Object.freeze({
  blindHit: 0.1, blindChance: 1, blindTurns: 2, blockMaxHp: 0.05, blockCap: 0.4, reviveHeal: 0.3, reviveBar: 0.3,
});
const BLADE_ID = "212_01", ROBE_ID = "212_02", ULT_ID = "212_03", ROBE = "羽衣";
export const BLIND_ID = "bet:212:blind";
/** Handler priorities: higher runs first. */
const FIRST = 1000, LAST = -1000;

const blindDef = (): StatusDef => markDef({
  id: BLIND_ID, name: "障目", category: StatusCategory.DEBUFF_MARK, durationPolicy: "TARGET_TURN", dispellable: true, removable: true,
  desc: "【减益、印记】降低10%效果命中。",
}, StatusBook);

export const isDounan = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, BLADE_ID) && !!skillById(e, ULT_ID);

const revivable = (battle: any, d: Entity): Entity[] =>
  (battle.teams[d.teamId].members as Entity[]).filter(a => a.id !== d.id && a.dead && !isSummonUnit(a) && !a.reviveBlocked && !a.transformed);

/** Damage 羽衣 blocks out of one hit of `damage`. */
export const blockedBy = (maxHp: number, damage: number): number =>
  Math.max(0, Math.min(maxHp * DOUNAN212.blockMaxHp, damage * DOUNAN212.blockCap));

function block(battle: any, d: Entity, ctx: any): void {
  if (ctx?.input?.target?.id !== d.id || ctx.cancelled) return;
  const cut = blockedBy(d.maxHp, Number(ctx.result.final));
  if (!(cut > 0)) return;
  ctx.result.final -= cut;
  battle.trace.push({ t: "PASSIVE_PROC", actor: d.id, skill: ROBE, effect: "抵挡伤害 " + GameMath.display(cut), target: d.id });
}

async function applyBlind(battle: any, d: Entity, target: Entity | undefined, skill: string): Promise<void> {
  if (!target?.alive || target.teamId === d.teamId) return;
  // A refresh keeps the running effect: addStatus would add a second -10%.
  const isRefresh = target.statuses.some(s => s.def.id === BLIND_ID && s.sourceId === d.id);
  const effects = isRefresh ? [] : [{ prop: "efh", value: -DOUNAN212.blindHit, mode: "FIXED" as const }];
  await applyContested(battle, d, target, blindDef(), DOUNAN212.blindChance, DOUNAN212.blindTurns, effects, { skill, ref: "2121_1" });
}

/** Units whose own sacrifice is being resolved: nothing prevents that defeat. */
const sacrificing = new WeakSet<Entity>();

/** Effects that check `prevented` stand aside (first pass); the others are undone (last pass). */
function holdDefeat(d: Entity, hook: any, isLast: boolean): void {
  if (hook?.target?.id !== d.id || !sacrificing.has(d)) return;
  hook.prevented = !isLast;
  if (isLast) { d.hp = 0; d.hpZero = true; }
}

async function sacrifice(battle: any, d: Entity, skill: string): Promise<void> {
  if (!d.alive) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: d.id, skill, effect: "牺牲自身", target: d.id });
  sacrificing.add(d);
  try {
    d.hp = 0;
    d.hpZero = true;
    await battle.resolveLethal(d, null);
  } finally { sacrificing.delete(d); }
}

async function reviveAll(battle: any, d: Entity, skill: string): Promise<void> {
  const heal = d.maxHp * DOUNAN212.reviveHeal;
  for (const a of revivable(battle, d)) {
    if (!await battle.revive(a, 1)) continue;
    await battle.heal(d, a, heal, { crit: false });
    shiftBar(battle, a, DOUNAN212.reviveBar, skill);
  }
}

const afterCast: BettingKit["afterCast"] = async (battle, self, x, target) => {
  if (!bettingActive() || !isDounan(self)) return false;
  if (x?.id === BLADE_ID) {
    await applyBlind(battle, self, target, x.name);
    return true;
  }
  if (x?.id !== ULT_ID) return false;
  await reviveAll(battle, self, x.name);
  await sacrifice(battle, self, x.name);
  return true;
};

const ruleSkill: BettingKit["ruleSkill"] = (battle, self, costOf) => {
  if (!bettingActive() || !isDounan(self)) return null;
  const ult = skillById(self, ULT_ID), blade = skillById(self, BLADE_ID);
  const cost = costOf(ult);
  const canPay = !(cost > 0) || battle.teams[self.teamId].orbs.canPay(cost);
  if (canPay && revivable(battle, self).length) return { skill: ult, rule: "童男: 有可复活友方 → 魂之祭献 (duel notes)" };
  return { skill: blade, rule: "童男: 无可复活友方或鬼火不足 → 羽刃 (duel notes)" };
};

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isDounan);
  for (const d of units) {
    const reg = (id: string, ownerId: number, code: string, priority: number, fn: (ctx: any) => void): void => {
      if (battle.bus.hasHandler(id)) return;
      const passive = ownerId !== 0;
      battle.bus.register({ id, ownerId, code, range: "ALL", priority, passive, ...(passive ? { source: "PASSIVE" as const } : {}), fn: async (ctx: any) => { fn(ctx); } });
    };
    reg("betting:212:robe:" + d.id, d.id, EV.BEFORE_DAMAGE, LAST, ctx => block(battle, d, ctx));
    reg("betting:212:sacrifice-first:" + d.id, 0, EV.DEATH_PREVENTION, FIRST, hook => holdDefeat(d, hook, false));
    reg("betting:212:sacrifice-last:" + d.id, 0, EV.DEATH_PREVENTION, LAST, hook => holdDefeat(d, hook, true));
  }
  return units.map(d => ({ entityId: d.id, mechanic: "羽刃 障目 -10% effect hit · 羽衣 blocks 5% max HP per hit (max 40%) · 魂之祭献 revives all allies (30% HP, +30% bar), then sacrifices himself" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [BLADE_ID]: { note: "羽刃: 障目 (-10% effect hit, 2 bearer turns) is applied by betting-dounan212.ts", patch: { statusRefConditionOnly: [0] } },
    [ROBE_ID]: { note: "羽衣: the per-hit block runs in betting-dounan212.ts (the compiled shield was never granted)", patch: { shield: [] } },
    [ULT_ID]: { note: "魂之祭献: revive, heal, action bar and sacrifice run in betting-dounan212.ts", patch: { revive: null, heal: [] } },
  }),
  ruleSkill,
  afterCast,
  install,
};
