// compile/betting-onikiri312.ts — 鬼切 (SSR 312, Global "Onikiri") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 312_01..312_03 (+ upgrade lines), tips_3121 髭切 / 3122 友切 / 3123 狮子之子,
// tips_9 协战; data/kb/en-text.json (Global: Demon Slash / Demon Blade: Rashomon / Demon Shadow Flash; Higekiri,
// Tomogiri, Lion's Child); vdlonmyoji hero 312 (awakened text identical); KB AI row 312 (3技能 always; 1/3技能 比例追低)
// and duiyi.json ("普攻技能均选择生命比例最低者"). kamigame.jp 陰陽師/式神/鬼切 (read 2026-12-24) still describes the older
// debuff swords, but the same passive: the slashes run once after the skill (also after the 3-hit skill), and basic
// attacks made as counters or assists trigger them.
// Before this module only the plain damage ran (100% / 3 x 100%): no sword, no passive, and the compiled target rule
// never applied (比例追低 has no selector, "1/3技能" is not mapped to the basic attack), so the first enemy was hit.
//   鬼斩 Demon Slash (312_01) · 100% ATK (L5, compiled, kept), then 1 random sword is activated.
//   鬼影闪 Demon Shadow Flash (312_03, 3 onibi) · 3 x 100% ATK (L5) on the target, all three swords activated after each
//        hit (hits 2 and 3 already have them). Hit loop replaced (damageHook).
//   Swords (marks, undispellable, not sealed by passive suppression) ·
//        髭切 Higekiri: 20% assist (tips_9: an ally's basic attack on an enemy => Demon Slash on it) for 1 of his turns
//        (+1 when activated in his own turn). 友切 Tomogiri: damage taken -50%, removed after 3 triggers.
//        狮子之子 Lion's Child: after the ONMYOJI defeats a non-summon enemy => Demon Slash on the lowest-HP-ratio enemy,
//        then the sword is removed.
//   鬼刃·罗城门 Demon Blade: Rashomon (312_02, passive, sealed by passive suppression) · battle start: all three swords
//        (L4). +15% ATK per sword (L5). After 312_01 / 312_03: target below 85% HP => 1 slash of 125% ATK on it; then
//        if it is still below 65% HP => 1 slash of 125% ATK on every enemy. The slashes ignore shields, cannot be
//        shared, do not trigger the hit unit's souls / passives; each gives him +50% effect RES for 1 of his turns
//        (+1 in his own turn; refreshed, no stacking).
//   AI   · KB skill rule compiled correctly (kept); target hook: lowest HP ratio for both attacks.
// Readings (unverified — listed in the coverage note):
//   · "+15% ATK per sword effect activated" = per sword currently active (max +45%), not a permanent stack per
//     activation (the text gives neither a duration nor a cap).
//   · Lion's Child is taken literally ("阴阳师击杀…"): a duel has no Onmyoji, so it never fires and stays active.
//   · Both slashes need a living target (nothing follows when the attack or the first slash defeats it).
//   · Re-activating a sword refreshes it (Tomogiri back to 3 triggers). A trigger = one damage instance; FIXED /
//     form-destroy damage (ignores modifiers) is neither reduced nor counted.
//   · The +50% RES is a dispellable buff state (the text names no mark).
//   · The slashes trigger his own souls (the text only excludes the target's).
// Not modelled: nothing PvP-relevant left out.
import type { Entity } from "../kernel/entity.ts";
import { EntityType } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { DamageInput } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus,
  stacksOn, passiveSuppressed, targetableFoes, untargetableInBetting, entityById, PERSIST,
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";
import { castRecordOf } from "./cast-record.ts";

export const ONIKIRI = Object.freeze({
  hitRatio: 100, ultHits: 3, slashRatio: 125, singleBelow: 0.85, allBelow: 0.65,
  assist: 0.2, assistTurns: 1, cut: 0.5, cutTriggers: 3, atkPerSword: 0.15, res: 0.5, resTurns: 1,
});
export const HIGEKIRI_ID = "bet:312_higekiri", TOMOGIRI_ID = "bet:312_tomogiri", LION_ID = "bet:312_lion";
export const ATK_ID = "bet:312_atk", RES_ID = "bet:312_res";
const PASSIVE = "鬼刃·罗城门";
/** Bus priority above souls (20) and kits (0): "cannot be shared" must be known before any damage-sharing handler runs. */
const UNSHARED_PRIORITY = 100;

type Sword = "HIGEKIRI" | "TOMOGIRI" | "LION";
export const SWORDS: readonly Sword[] = Object.freeze(["HIGEKIRI", "TOMOGIRI", "LION"]);

const swordDef = (id: string, name: string, durationPolicy: "GLOBAL" | "TARGET_TURN", desc: string) =>
  markDef({ id, name, category: StatusCategory.BUFF_MARK, durationPolicy, desc }, StatusBook);
const DEFS = {
  HIGEKIRI: () => swordDef(HIGEKIRI_ID, "髭切", "TARGET_TURN", "获得20%协战概率，持续1回合。"),
  TOMOGIRI: () => swordDef(TOMOGIRI_ID, "友切", "GLOBAL", "受到的伤害降低50%，触发3次后移除。"),
  LION: () => swordDef(LION_ID, "狮子之子", "GLOBAL", "阴阳师击杀非召唤物目标后，对敌方生命比例最低目标施放「鬼斩」，随后移除该佩刀效果。"),
};
const atkDef = () => markDef({ id: ATK_ID, name: "鬼刃·攻击提升", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "鬼刃·罗城门 L5：每有1把激活的佩刀，提升15%攻击。" }, StatusBook);
const resDef = () => markDef({ id: RES_ID, name: "鬼刃·效果抵抗", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "鬼刃·罗城门：追加斩击使自身提升50%效果抵抗，持续1回合。" }, StatusBook);

export const isOnikiri = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "312_02") && !!skillById(e, "312_03");
const hpRatio = (e: Entity): number => e.hp / Math.max(1, e.maxHp);
const bearerTurns = (battle: any, o: Entity, n: number): number => n + (inOwnTurn(battle, o) ? 1 : 0);
const lowestHp = (pool: Entity[]): Entity | null =>
  pool.length ? pool.reduce((a, b) => (hpRatio(b) < hpRatio(a) ? b : a)) : null;

// ───────────────────────── swords ─────────────────────────

export const activeSwords = (o: Entity): number =>
  [HIGEKIRI_ID, TOMOGIRI_ID, LION_ID].filter(id => stacksOn(o, id, o.id) > 0).length;

/** +15% ATK per active sword (part of the passive: 0 while it is sealed). */
export function syncAtk(o: Entity): void {
  const want = o.alive && !passiveSuppressed(o) ? activeSwords(o) : 0;
  if (stacksOn(o, ATK_ID, o.id) === want) return;
  setStackedStatus(o, atkDef(), want, SWORDS.length, o.id, [{ prop: "atk", value: ONIKIRI.atkPerSword, mode: "ADD_RATE" }]);
}

export function activateSword(battle: any, o: Entity, sword: Sword, skill: string): void {
  if (!o.alive) return;
  const def = DEFS[sword]();
  const stacks = sword === "TOMOGIRI" ? ONIKIRI.cutTriggers : 1;
  const duration = sword === "HIGEKIRI" ? bearerTurns(battle, o, ONIKIRI.assistTurns) : PERSIST;
  setStackedStatus(o, def, stacks, stacks, o.id, [], duration);
  battle.trace.push({ t: "STATUS_APPLY", src: o.id, dst: o.id, status: def.id, name: def.name, category: def.category,
    ...(duration === PERSIST ? {} : { duration }), stacks, known: true, skill });
  syncAtk(o);
}
const activateAll = (battle: any, o: Entity, skill: string): void => { for (const s of SWORDS) activateSword(battle, o, s, skill); };

/** Tomogiri: this damage -50%, one trigger used. */
export function tomogiri(battle: any, o: Entity, ctx: any): void {
  const res = ctx?.result;
  if (ctx?.input?.target?.id !== o.id || !res || res.ignoresModifiers || !(res.final > 0)) return;
  const left = stacksOn(o, TOMOGIRI_ID, o.id);
  if (left <= 0) return;
  res.final *= 1 - ONIKIRI.cut;
  setStackedStatus(o, DEFS.TOMOGIRI(), left - 1, ONIKIRI.cutTriggers, o.id, []);
  battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: "友切", effect: "受到的伤害降低50%", left: left - 1 });
  syncAtk(o);
}

const assisting = new WeakSet<object>();
const inPseudoTurn = (battle: any): boolean => {
  const cur = battle.bus?.currentEvent ?? null;
  return cur !== null && battle.bus.ancestry(cur).some((n: any) => n.code === TurnType.PSEUDO_TURN);
};
/** The skill used was the basic attack, or an onibi-short skill that fell back to it. */
const wasBasic = (actor: Entity, skill: any): boolean =>
  /_01s?$/.test(String(skill?.ir?.id ?? "")) || castRecordOf(actor, skill?.name)?.fellBack === true;

/** Higekiri: an ally's basic attack on a living enemy => 20% Demon Slash on the same enemy (assists never chain). */
export async function higekiriAssist(battle: any, o: Entity, ctx: any): Promise<boolean> {
  const { actor, skill, target } = ctx ?? {};
  if (!actor || actor.id === o.id || actor.teamId !== o.teamId || !wasBasic(actor, skill)) return false;
  if (!target?.alive || target.teamId === o.teamId || !o.alive || stacksOn(o, HIGEKIRI_ID, o.id) <= 0) return false;
  if (assisting.has(battle) || inPseudoTurn(battle) || isActionPrevented(o.statusDefs())) return false;
  const basic = skillById(o, "312_01");
  if (!basic) return false;
  battle.rng.expect("onikiri312_assist");
  if (!battle.rng.testHit(ONIKIRI.assist)) return false;
  battle.trace.push({ t: "ASSIST", actor: o.id, ally: actor.id, target: target.id, skill: basic.name, chance: ONIKIRI.assist, clause: "髭切：20%协战概率" });
  assisting.add(battle);
  try { await battle.runPseudoTurn(o, TurnType.PSEUDO_TURN, { skill: basic, target }); } finally { assisting.delete(battle); }
  return true;
}

const lionCasting = new WeakSet<Entity>();
/** Lion's Child (tips_3123, literal): the Onmyoji of his side defeats a non-summon enemy. */
export async function lionsChild(battle: any, o: Entity, ctx: any): Promise<boolean> {
  const dead: Entity | undefined = ctx?.target;
  const killer = entityById(battle, ctx?.killerId ?? null);
  if (!dead || dead.teamId === o.teamId || isSummonUnit(dead) || killer?.type !== EntityType.ONMYOJI || killer.teamId !== o.teamId) return false;
  if (!o.alive || lionCasting.has(o) || stacksOn(o, LION_ID, o.id) <= 0 || isActionPrevented(o.statusDefs())) return false;
  const basic = skillById(o, "312_01"), target = lowestHp(targetableFoes(battle, o));
  if (!basic || !target) return false;
  battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: "狮子之子", target: target.id, effect: "对敌方生命比例最低目标施放鬼斩" });
  lionCasting.add(o);
  try { await battle.runPseudoTurn(o, TurnType.PSEUDO_TURN, { skill: basic, target }); } finally { lionCasting.delete(o); }
  setStackedStatus(o, DEFS.LION(), 0, 1, o.id, []);
  syncAtk(o);
  return true;
}

// ───────────────────────── Rashomon ─────────────────────────

/** Follow-up slash inputs being resolved (read by the "cannot be shared" handler). */
const unshared = new WeakSet<object>();

/** The next skill damage written to `v` skips its shields. Returns the undo for a damage that never landed. */
function pierceShields(v: Entity): () => void {
  const host = v as any;
  const undo = () => { delete host.mutateHp; };
  host.mutateHp = (kind: any, amount: number, src: string) => {
    if (src !== `dmg:${DamageType.NORMAL}`) return Object.getPrototypeOf(v).mutateHp.call(v, kind, amount, src);
    undo();
    const hidden = (v.shields as any[]).filter(s => !s.broken);
    for (const s of hidden) s.broken = true;
    try { return v.mutateHp(kind, amount, src); } finally { for (const s of hidden) s.broken = false; }
  };
  return undo;
}

/** Runs `fn` with the souls and passives of `v` alone suppressed. */
async function withUnitSuppressed(battle: any, v: Entity, fn: () => Promise<unknown>): Promise<void> {
  const bus = battle.bus, prev = bus.suppressProvider;
  bus.suppressProvider = (id: number) => (id === v.id ? { passive: true, soul: true } : prev?.(id) ?? { passive: false, soul: false });
  try { await fn(); } finally { bus.suppressProvider = prev; }
}

async function slash(battle: any, o: Entity, v: Entity): Promise<void> {
  if (!v.alive || !o.alive) return;
  const ratio = Number(skillById(o, "312_02")?.ir?.damage?.[0]?.ratio ?? ONIKIRI.slashRatio) / 100;
  const input: DamageInput = { source: o, target: v, base: o.prop("atk") * ratio, rate: 1, type: DamageType.NORMAL };
  unshared.add(input);
  const undo = pierceShields(v);
  try { await withUnitSuppressed(battle, v, () => dealDamage(battle, input)); } finally { undo(); }
}

function gainRes(battle: any, o: Entity): void {
  if (!o.alive) return;
  const turns = bearerTurns(battle, o, ONIKIRI.resTurns);
  setStackedStatus(o, resDef(), 1, 1, o.id, [{ prop: "efr", value: ONIKIRI.res, mode: "FIXED" }], turns);
  battle.trace.push({ t: "STATUS_APPLY", src: o.id, dst: o.id, status: RES_ID, name: "鬼刃·效果抵抗", category: StatusCategory.BUFF_STATE, duration: turns, known: true, skill: PASSIVE });
}

/** After an attack on `v`: single slash below 85% HP, then the all-enemy slash if it is still below 65%. */
export async function rashomon(battle: any, o: Entity, v: Entity | undefined): Promise<void> {
  if (!v?.alive || v.id === o.id || !o.alive || passiveSuppressed(o) || hpRatio(v) >= ONIKIRI.singleBelow) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: PASSIVE, target: v.id, effect: "目标生命低于85%：追加1次斩击" });
  gainRes(battle, o);
  await battle.withinResolution({ id: "HIT:" + PASSIVE + "#1", type: "HIT" }, () => slash(battle, o, v));
  if (!v.alive || !o.alive || hpRatio(v) >= ONIKIRI.allBelow) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: PASSIVE, target: v.id, effect: "目标生命仍低于65%：追加1次对敌方全体的斩击" });
  gainRes(battle, o);
  await battle.withinResolution({ id: "SKILL:" + PASSIVE, type: "SKILL" }, () =>
    battle.withinResolution({ id: "HIT:" + PASSIVE + "#2", type: "HIT" }, async () => {
      for (const foe of targetableFoes(battle, o)) await slash(battle, o, foe);
    }));
}

// ───────────────────────── hooks ─────────────────────────

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "312_03") return null;
  return {
    kind: "ONIKIRI312_FLASH",
    run: async (battle, o, hurt, primary) => {
      const v = primary?.alive ? primary : targetableFoes(battle, o)[0];
      if (!v) return;
      hurt.push(v);
      const ratio = Number(x.damage?.[0]?.ratioMax ?? ONIKIRI.hitRatio) / 100;
      for (let h = 1; h <= ONIKIRI.ultHits && v.alive && o.alive; h++) {
        await battle.withinResolution({ id: "HIT:" + (x.name ?? x.id) + "#" + h, type: "HIT" },
          () => battle.damage(o, v, o.prop("atk") * ratio, DamageType.NORMAL, 1, x.lifesteal ?? null));
        if (isOnikiri(o)) activateAll(battle, o, x.name);
      }
    },
  };
}

async function afterCast(battle: any, o: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || (x?.id !== "312_01" && x?.id !== "312_03") || !isOnikiri(o)) return false;
  if (x.id === "312_01" && o.alive) {
    battle.rng.expect("onikiri312_sword");
    activateSword(battle, o, battle.rng.pick([...SWORDS]) ?? "HIGEKIRI", x.name);
  }
  await rashomon(battle, o, target);
  return true;
}

/** KB AI "1/3技能 比例追低" and the duel notes: the lowest HP ratio, first on ties. */
function target(o: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || (x?.id !== "312_01" && x?.id !== "312_03") || !isOnikiri(o)) return null;
  const v = lowestHp(cands.filter(c => c.alive && c.teamId !== o.teamId && !untargetableInBetting(c)));
  return v ? { target: v, rule: "鬼切: 生命比例最低的敌方 (KB AI 比例追低)" } : null;
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  for (const o of entities.filter(isOnikiri)) {
    const tag = "betting:312:";
    installTurnTracker(battle);
    registerOwnerHandler(battle, tag + "start:" + o.id, o.id, EV.BATTLE_START, () => activateAll(battle, o, PASSIVE));
    const sword = (id: string, code: string, fn: (ctx: any) => Promise<unknown> | void) =>
      registerOwnerHandler(battle, tag + id + ":" + o.id, o.id, code, async ctx => { await fn(ctx); }, "ALL", { passive: false });
    sword("tomogiri", EV.BEFORE_DAMAGE, ctx => tomogiri(battle, o, ctx));
    sword("assist", EV.SKILL_END, ctx => higekiriAssist(battle, o, ctx));
    sword("lion", EV.DEATH, ctx => lionsChild(battle, o, ctx));
    for (const code of [EV.TURN_START, EV.SKILL_START, EV.STATUS_ADD, EV.STATUS_REMOVE, EV.STATUS_EXPIRE]) {
      ensureGlobalHandler(battle, tag + "atk:" + code + ":" + o.id, code, () => syncAtk(o));
    }
    if (!battle.bus.hasHandler(tag + "unshared")) {
      battle.bus.register({ id: tag + "unshared", ownerId: 0, code: EV.BEFORE_DAMAGE, range: "ALL", priority: UNSHARED_PRIORITY, passive: false,
        fn: async (ctx: any) => { if (unshared.has(ctx?.input)) ctx.result.canBeShared = false; } });
    }
    out.push({ entityId: o.id, mechanic: "battle start: 3 swords (Higekiri 20% assist, Tomogiri -50% damage x3, Lion's Child) · +15% ATK per active sword · follow-up slash 125% (<85% HP), then 125% on all (<65%), +50% RES · Demon Shadow Flash 3 x 100% + all swords per hit" });
  }
  return out;
}

export const KIT: BettingKit = { damageHook, afterCast, target, install };
