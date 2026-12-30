// compile/betting-susabi283.ts — 荒 (SSR 283, Global "Susabi") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 283_01..283_03 (+ upgrade lines), buff 2831_1 星痕, tips 3 / 9 / 11, KB AI row 283,
// duiyi.json ("skills pick the lowest HP ratio"), vdlonmyoji hero/283.json (the granted skill 天罚·月 and its upgrades).
// How long "1 turn" of the illusion is: news.17173.com 2017-03-17 荒 test ("if the illusion is not created again in the
// next turn it disappears, because it lasts 1 turn"; read 2026-12-24).
// Before this module: 283_03 dealt 3 x 150% with no decay, spread or Star Scar; 5 Star Scars did nothing; the illusion, the
// assist and 天罚·月 did not exist; casting 283_02 dispelled a debuff.
//   283_01 basic (0 onibi) · 125% ATK (L5), +1 Star Scar. KB target rule (below 30% HP first) compiled, kept.
//   Star Scar 2831_1 · common mark, max 5. At 5, if he is not controlled: all consumed, a free 天罚·星 on the bearer.
//   283_02 (2 onibi) · 唯一效果. Passive part (sealed by passive suppression): before his own turn 60% (L3), or always with
//        4+ onibi (L4), an illusion of 1 turn; in it, at his turn start 1 debuff / control on him is dispelled, and an
//        ally's basic attack on an enemy has 50% to make him assist. In the illusion he owns 天罚·月.
//        Cast: opens the illusion or adds 1 turn (already open: +25% bar to every ally, L5), +3 Star Scar on the target.
//   283_03 天罚·星 (3 onibi) · 3 meteors 150 / 140 / 130% ATK (L3). Once a non-summon enemy is defeated, the remaining
//        meteors strike every enemy (L5). Target not defeated: +1 Star Scar (L4).
//   283_05 天罚·月 (illusion only) · as many meteors as onibi held, 150% ATK and -20% each (L3), same spread (L5); spends all
//        onibi, 1 less per Star Scar on the target (L4).
//   AI · KB: 天罚·月 in the illusion, 天罚·星 outside it, the basic when the onibi are short. 283_02 is never chosen.
// Readings (unverified):
//   · The illusion's turns are counted just before his own turns: opened with 1 turn it lasts until just before his next
//     own turn, then the 60% / 4-onibi roll can open it again. It ends when he is defeated.
//   · "依次递减N%" is additive in points of ATK (as for Tamamo no Mae): the 8th meteor of 天罚·月 still deals 10%.
//   · L4 of 天罚·月 lowers the payment only, not the number of meteors; it counts the target's Star Scars and at least
//     1 onibi (its printed cost) is paid. Other cost modifiers do not change the "all onibi" payment.
//   · When the target is a defeated summon the remaining meteors are lost.
//   · Star Scar has no written chance: not contested by effect RES. Reached while he is controlled, the 5 stacks wait for the
//     end of his next skill.
//   · Basics made in pseudo turns (counters, assists) and by summons do not call the assist.
//   · The dispel takes the oldest dispellable debuff / control.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { createField, clearField, fieldsOf } from "../kernel/field.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, controlsOn, isDebuffOrControl,
  isControlDef, targetableFoes, foeUnits, untargetableInBetting, passiveSuppressed, stacksOn, setStackedStatus, shiftBar, payOrFallback, PERSIST, isVictim
} from "./betting-shared.ts";
import { castRecordOf, recordCast } from "./cast-record.ts";

export const SUSABI283 = Object.freeze({
  first: 1.5, starHits: 3, starStep: 0.1, moonStep: 0.2, moonMinCost: 1,
  scarCap: 5, basicScars: 1, castScars: 3, starScars: 1,
  illusionChance: 0.6, illusionSureOrbs: 4, illusionTurns: 1, recastBar: 0.25, assist: 0.5,
});
export const SCAR_ID = "2831_1";
export const MOON_ID = "283_05";
const SCAR = "星痕", REALM = "星辰之境", STAR = "天罚·星", MOON = "天罚·月";

const scarDef = () => markDef({ id: SCAR_ID, name: SCAR, category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  desc: "【通用、印记】最多叠加5层。累计5层，若荒未处于控制状态，消耗所有层数，对敌方目标无消耗施放1次「天罚·星」。" }, StatusBook);

export const isSusabi283 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "283_02") && !!skillById(e, "283_03");
/** tips_11: only the first living Susabi of a side has a working 星辰之境. */
const realmWorks = (battle: any, k: Entity): boolean =>
  (battle.teams[k.teamId].members as Entity[]).find(e => e.alive && isSusabi283(e)) === k;
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;

// ───────────────────────── Star Scar ─────────────────────────

export const scarsOf = (k: Entity, v: Entity): number => stacksOn(v, SCAR_ID, k.id);

function addScars(battle: any, k: Entity, v: Entity | undefined, n: number, skill: string): void {
  if (!v?.alive || v.teamId === k.teamId) return;
  const def = scarDef();
  const stacks = setStackedStatus(v, def, scarsOf(k, v) + n, SUSABI283.scarCap, k.id, []);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: v.id, status: SCAR_ID, name: SCAR, category: def.category, duration: PERSIST, ref: SCAR_ID, known: true, stacks, skill });
}

/** After one of his skills: every enemy with 5 Star Scars takes a free 天罚·星 (he must not be controlled). */
async function releaseScars(battle: any, k: Entity): Promise<void> {
  for (const v of foeUnits(battle, k)) {
    if (!k.alive || controlsOn(k).length || isActionPrevented(k.statusDefs())) return;
    if (!v.alive || untargetableInBetting(v) || scarsOf(k, v) < SUSABI283.scarCap) continue;
    const star = skillById(k, "283_03");
    if (!star) return;
    setStackedStatus(v, scarDef(), 0, SUSABI283.scarCap, k.id, []);
    battle.trace.push({ t: "STACKS_CONSUMED", id: v.id, status: SCAR_ID, name: SCAR, from: SUSABI283.scarCap, to: 0, reason: "STAR", skill: STAR });
    await battle.runPseudoTurn(k, TurnType.PSEUDO_TURN, { skill: star, target: v, free: true });
  }
}

// ───────────────────────── meteors ─────────────────────────

/** Enemies defeated while a caster's meteors fall (a unit revived at once was still defeated). */
const fallen = new WeakMap<Entity, Set<number>>();

/** Ratio of the n-th meteor (0-based). */
export const meteorRatio = (n: number, step: number): number => Math.max(0, SUSABI283.first - step * n);

/** `count` meteors on `v`; after a non-summon enemy was defeated the rest strike every enemy. true = `v` was defeated. */
async function meteors(battle: any, k: Entity, v: Entity, count: number, step: number, name: string): Promise<boolean> {
  const defeated = new Set<number>();
  fallen.set(k, defeated);
  let spread = false;
  try {
    for (let n = 0; n < count && k.alive; n++) {
      if (!spread && !v.alive) break;
      const victims = spread ? targetableFoes(battle, k) : [v];
      // Segment 1 = single target, 2 = every enemy (read by isAoeHit).
      await battle.withinResolution({ id: "HIT:" + name + "#" + (spread ? 2 : 1) + "." + (n + 1), type: "HIT" }, async () => {
        for (const e of victims) if (e.alive && k.alive) await battle.damage(k, e, k.prop("atk") * meteorRatio(n, step), DamageType.NORMAL, 1, null);
      });
      if (!spread && defeated.has(v.id)) {
        if (isSummonUnit(v)) break;
        spread = true;
      }
    }
  } finally { fallen.delete(k); }
  return defeated.has(v.id);
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "283_03") return null;
  return {
    kind: "SUSABI283_STAR",
    run: async (battle, k, hurt, primary) => {
      if (!primary?.alive) return;
      hurt.push(primary);
      const defeated = await meteors(battle, k, primary, SUSABI283.starHits, SUSABI283.starStep, x.name);
      if (!defeated && k.alive) addScars(battle, k, primary, SUSABI283.starScars, x.name);
    },
  };
}

// ───────────────────────── 天罚·月 (granted in the illusion) ─────────────────────────

const lowest = (units: Entity[]): Entity | null =>
  units.reduce<Entity | null>((best, e) => (!best || e.hp / e.maxHp < best.hp / best.maxHp ? e : best), null);

/** Onibi paid by 天罚·月 on `v` with `held` onibi. */
export const moonPayment = (held: number, scars: number): number => Math.max(SUSABI283.moonMinCost, held - scars);

const segments = (hits: number) => [
  { hits, ratio: SUSABI283.first * 100, type: "NORMAL", scope: "ENEMY_ONE", clause: "" },
  { hits: hits - 1, ratio: SUSABI283.first * 100, type: "NORMAL", scope: "ENEMY_ALL", clause: "" },
];

function moonSkill(star: any): any {
  const sk: any = {
    name: MOON, cost: SUSABI283.moonMinCost, selectable: true, index: 3, aiProfile: star.aiProfile,
    ir: { ...star.ir, id: MOON_ID, name: MOON, cost: SUSABI283.moonMinCost, orb: { gain: 0, cost: SUSABI283.moonMinCost },
      damage: [{ ratio: SUSABI283.first * 100, type: "NORMAL", base: "atk" }], statusRefs: [], levelScale: [], unparsed: [],
      sentences: [{ text: "消耗所有鬼火，召唤流星攻击敌方目标等量次数，首次造成攻击150%伤害，后续依次递减20%", kind: "PARSED" }] },
    pickTarget: (_battle: any, _self: Entity, enemies: Entity[]) => lowest(enemies.filter(e => e.alive && !untargetableInBetting(e))),
    execute: async (battle: any, k: Entity, target: Entity, _ctx?: any, opts?: { free?: boolean }) => {
      k.usedSkills.add(MOON);
      const v = target?.alive && isVictim(k, target) ? target : lowest(targetableFoes(battle, k));
      if (!v) return;
      const held = battle.teams[k.teamId].orbs.current;
      const cost = moonPayment(held, scarsOf(k, v)), free = !!opts?.free;
      battle.trace.push({ t: "SKILL_CAST", actor: k.id, skill: MOON, cost, target: v.id, hits: held });
      const paid = await payOrFallback(battle, k, sk, cost, v, free);
      recordCast(k, MOON, { targetId: v.id, paid: paid && !free ? cost : 0, fellBack: !paid });
      if (paid) await meteors(battle, k, v, held, SUSABI283.moonStep, MOON);
    },
  };
  return sk;
}

// ───────────────────────── the illusion ─────────────────────────

export const illusionOf = (battle: any, k: Entity): any =>
  fieldsOf(battle).find(f => f.kind === "ILLUSION" && f.name === REALM && f.ownerId === k.id) ?? null;

/** 天罚·月 is in his skill table exactly while his illusion is open. */
function syncMoon(battle: any, k: Entity): void {
  const has = !!skillById(k, MOON_ID), open = !!illusionOf(battle, k);
  if (has === open) return;
  k.skills = has ? k.skills.filter((s: any) => s?.ir?.id !== MOON_ID) : [...k.skills, moonSkill(skillById(k, "283_03"))];
  battle.trace.push({ t: "SKILL_TABLE_SWAP", id: k.id, form: open ? "幻境" : "常态", skills: k.skills.map((s: any) => s.name) });
}

function openIllusion(battle: any, k: Entity): void {
  const st: any = createField(battle, k, { kind: "ILLUSION", name: REALM, duration: SUSABI283.illusionTurns,
    durationSource: "CLAUSE", auras: [], evidence: "创造存在1回合的幻境（按荒自身回合计）" });
  if (!st) return;
  st.id += ":" + k.id;                          // both sides may have one
  st.expiresTurn = Number.MAX_SAFE_INTEGER;     // counted before his own turns (beforeOwnTurn)
  st.ownerTurnsLeft = SUSABI283.illusionTurns;
  syncMoon(battle, k);
}

function closeIllusion(battle: any, k: Entity, reason: string): void {
  const st = illusionOf(battle, k);
  if (st) clearField(battle, st, reason);
  syncMoon(battle, k);
}

/** Before his own turn: the illusion loses a turn, may be created again, then dispels 1 debuff / control on him. */
function beforeOwnTurn(battle: any, k: Entity): void {
  const st = illusionOf(battle, k);
  if (st && --st.ownerTurnsLeft <= 0) closeIllusion(battle, k, "EXPIRED");
  if (!realmWorks(battle, k) || passiveSuppressed(k)) return;
  if (!illusionOf(battle, k)) {
    const isSure = battle.teams[k.teamId].orbs.current >= SUSABI283.illusionSureOrbs;
    if (!isSure) battle.rng.expect("susabi283_illusion");
    if (isSure || battle.rng.testHit(SUSABI283.illusionChance)) openIllusion(battle, k);
  }
  if (illusionOf(battle, k)) dispelOne(battle, k);
}

function dispelOne(battle: any, k: Entity): void {
  const st = k.statuses.find(s => s.def.dispellable && isDebuffOrControl(s.def));
  if (!st || !k.expireStatus(st)) return;
  const row = { status: st.def.id, name: st.def.name, by: "DISPEL", side: "ALLY", what: isControlDef(st.def) ? "CONTROL" : "DEBUFF", src: k.id, skill: REALM };
  battle.trace.push({ t: "STATUS_REMOVE", id: k.id, ...row });
  battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: k, ...row }, k.id, k.teamId);
}

function afterCast(battle: any, k: Entity, x: any, target?: Entity): boolean {
  if (!bettingActive() || (x?.id !== "283_01" && x?.id !== "283_02") || !isSusabi283(k)) return false;
  if (!k.alive) return true;
  if (x.id === "283_01") {
    addScars(battle, k, target, SUSABI283.basicScars, x.name);
    return true;
  }
  if (realmWorks(battle, k)) {
    const st = illusionOf(battle, k);
    if (st) {
      st.ownerTurnsLeft += SUSABI283.illusionTurns;
      const allies = (battle.teams[k.teamId].members as Entity[]).filter(e => e.alive && !isSummonUnit(e));
      for (const e of allies) shiftBar(battle, e, SUSABI283.recastBar, x.name);
    } else openIllusion(battle, k);
  }
  addScars(battle, k, target, SUSABI283.castScars, x.name);
  return true;
}

// ───────────────────────── assist ─────────────────────────

/** The skill that ended was a normal attack (an onibi-short skill falls back to one). */
const wasBasic = (actor: Entity, sk: any): boolean =>
  /_01s?$/.test(String(sk?.ir?.id ?? "")) || !!castRecordOf(actor, sk?.name)?.fellBack;

async function onAllyBasic(battle: any, k: Entity, ctx: any): Promise<void> {
  const { actor, skill, target, type } = ctx ?? {};
  if (!actor || actor.id === k.id || actor.teamId !== k.teamId || isSummonUnit(actor) || !isRealTurn(type)) return;
  if (!target?.alive || target.teamId === k.teamId || untargetableInBetting(target) || !wasBasic(actor, skill)) return;
  if (!k.alive || !illusionOf(battle, k) || !realmWorks(battle, k) || isActionPrevented(k.statusDefs())) return;
  const basic = skillById(k, "283_01");
  if (!basic) return;
  battle.rng.expect("susabi283_assist");
  if (!battle.rng.testHit(SUSABI283.assist)) return;
  battle.trace.push({ t: "ASSIST", actor: k.id, ally: actor.id, target: target.id, skill: basic.name, chance: SUSABI283.assist, clause: "幻境中，任一友方对敌方进行普攻时，荒有50%概率协战" });
  await battle.runPseudoTurn(k, TurnType.PSEUDO_TURN, { skill: basic, target });
}

// ───────────────────────── AI ─────────────────────────

function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isSusabi283(self)) return null;
  syncMoon(battle, self);
  const orbs = battle.teams[self.teamId].orbs;
  const moon = skillById(self, MOON_ID), star = skillById(self, "283_03"), basic = skillById(self, "283_01");
  if (moon) {
    if (orbs.current >= SUSABI283.moonMinCost) return { skill: moon, rule: "荒: 自身处于幻境 → 天罚·月 (KB AI)" };
  } else if (orbs.canPay(costOf(star))) return { skill: star, rule: "荒: 自身未处于幻境 → 天罚·星 (KB AI)" };
  return basic ? { skill: basic, rule: "荒: 鬼火不足 → 星轨 (KB AI)" } : null;
}

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || (x?.id !== "283_02" && x?.id !== "283_03") || !isSusabi283(self)) return null;
  const v = lowest(cands.filter(c => c.alive && c.teamId !== self.teamId && !untargetableInBetting(c)));
  return v ? { target: v, rule: "荒: 优先选择生命比例最低的单位 (KB AI)" } : null;
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isSusabi283);
  if (!units.length) return [];
  ensureGlobalHandler(battle, "betting:283:defeat", EV.DEATH, (ctx: any) => {
    const v: Entity | undefined = ctx?.target;
    if (!v) return;
    for (const k of units) fallen.get(k)?.add(v.id);
    if (units.includes(v)) closeIllusion(battle, v, "OWNER_DEFEATED");
  });
  return units.map(k => {
    registerOwnerHandler(battle, "betting:283:turn:" + k.id, k.id, EV.TURN_START, (ctx: any) => {
      if (ctx?.actor?.id === k.id && isRealTurn(ctx.type)) beforeOwnTurn(battle, k);
    }, "ALL", { passive: false });
    registerOwnerHandler(battle, "betting:283:scars:" + k.id, k.id, EV.SKILL_END, async (ctx: any) => {
      if (ctx?.actor?.id === k.id) await releaseScars(battle, k);
    }, "ALL", { passive: false });
    registerOwnerHandler(battle, "betting:283:assist:" + k.id, k.id, EV.SKILL_END, (ctx: any) => onAllyBasic(battle, k, ctx), "ALL");
    return { entityId: k.id, mechanic: "星痕 (5 stacks => free 天罚·星) · 星辰之境 illusion before his turn (60%, certain with 4+ onibi): 1 dispel, 50% assist, 天罚·月 (all onibi, 150% -20 points per meteor, 1 onibi less per 星痕) · 天罚·星 150 / 140 / 130%; a defeat turns the remaining meteors on every enemy" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "283_01": { note: "星轨: Star Scar is applied by betting-susabi283.ts", patch: { statusRefConditionOnly: [0] } },
    "283_02": { note: "星辰之境: the illusion, dispel, assist and 3 Star Scars run in betting-susabi283.ts; the cast targets an enemy (compiled self target and cast dispel removed)",
      patch: { statusRefConditionOnly: [0], purge: [], targeting: ["敌方目标"] } },
    "283_03": { note: "天罚·星: -10 points per meteor, every enemy after a defeat, run by betting-susabi283.ts (segments only tell single-target from all-enemy meteors)",
      patch: { damageSegments: segments(SUSABI283.starHits) } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  target,
  install,
};
