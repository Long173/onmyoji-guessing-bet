// compile/betting-mizugaku586.ts — 云间不见岳 (SP 586, Global "Lavaforged Fukengaku") at max skill level. MAX (betting) mode only.
// NOT 不见岳 (SSR 379, betting-fukengaku.ts), the base version.
//
// Sources: data/kb/shikigami.full.json 586_01..586_03 (+ upgrade lines), buff_5867_1 炙烤 (Scorch), buff_5868_1 熔芯
// (Molten Core), tips_11 唯一效果, tips_15 维持 (turns of the source), tips_5862 火系式神 (fire roster), KB AI row 586;
// vdlonmyoji hero/586.json `extra` 5864 崩山炙落 (absent from the KB; no `awake` lines exist for this unit).
// Before this module: 586_01 hit on ATK instead of DEF, 586_03 healed 240% of his MAX HP instead of his initial DEF and gave
// Molten Core to nobody useful, 586_02 was one 1-turn Scorch with no realm; no L2..L5 line of 586_02 / 586_03 and no 崩山炙落.
//   "Initial" DEF / ATK = the battle-start panel (Entity.base).
//   Towering 巍峨 (586_01) · 480% DEF (L5) on the target; KB target <20% HP first (compiled).
//   Flame Cliff 炎崖 (586_02, 3 onibi, unique per side; L5 先机: cast free at battle start) · 3 Scorch on every enemy (L4), opens
//        the Divine Fire Realm for 3 of his turns: every unit (both sides) gets 1 Scorch after its own action; an ally casting a
//        妖术 (active skill other than the basic) deals +25% damage (L2), this cast included, for 1 turn; allied fire
//        shikigami pay 1 onibi less (L3).
//   The Way Home 归山之路 (586_03, 2 onibi) · 2 Molten Core, heals every ally 240% of his initial DEF (L4) and gives each DEF +25%
//        of his initial DEF (L3) and ATK +160% of his initial DEF, at most 25% of its own initial ATK (L5), 2 turns.
//        Passive part (sealed by passive suppression): an allied fire shikigami casting a 妖术 in the realm ⇒ +1 Molten Core.
//   Scorch (mark, cap 5) · damage of a fire shikigami's attack +16%, then 1 stack goes and the enemy 586 of the bearer deals it
//        300% of his DEF.
//   Molten Core (mark, cap 8) · each gain heals the lowest-HP% non-summon ally 200% of his initial DEF; at 8: cleared, free 崩山炙落.
//   崩山炙落 (5864) · 3 hits of 600% DEF on every enemy, then 5 Scorch each; the first cast gives every ally +30% damage for good.
//   Every single damage of his skills (Scorch included) is capped at 20 x his initial ATK.
//   AI (KB, hand-written) · no realm on his side and 3 onibi ⇒ Flame Cliff; else The Way Home when payable; else basic.
// Readings (unverified, listed in the coverage note):
//   · Realm "3 turns" as Fukengaku 379: closes at the start of his 3rd own turn after the opening, or on his death. The cast that
//     opens it is not a cast / action "in the realm" (no buff, core or Scorch for him from it).
//   · "行动后" = the end of any own turn (NORMAL / NEW_TURN), controlled units included; pseudo turns ignored.
//   · Scorch triggers per damage instance (not per cast). Fixed / indirect / conduction damage, souls, reflects, status ticks and
//     assists-as-damage are not attacks. No living enemy 586 ⇒ no extra damage. The extra damage triggers no soul and no Scorch.
//   · The +25% buff does not stack (refreshed). "1 / 2 turns" landing in the bearer's own turn get +1 (repo convention).
//   · Molten Core heals once per gain (2 stacks at once = 1 heal). The 25% DEF / 160% ATK rider belongs to 586_03's heal only.
//   · 崩山炙落 is a triggered release: not a 妖术 cast (no core, no realm buff). While he cannot act the 8 cores wait and it goes off
//     at the end of the first action after which he can.
//   · "All allies" of the heal includes summons (Molten Core's text excludes them explicitly). The +30% goes to the units on the
//     field at that moment.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { dealDamage, healTarget } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus, stacksOn,
  noteValue, setNote, passiveSuppressed, foeUnits, PERSIST, STATUS_TICK_TAG, isVictim
} from "./betting-shared.ts";
import { SUPPORT_TAG, currentHit, currentSkillOf, inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { castRecordOf } from "./cast-record.ts";

export const LAVA = Object.freeze({
  basicDef: 4.8, realmTurns: 3, spellDmg: 0.25, spellTurns: 1, fireDiscount: 1, castScorch: 3, actScorch: 1,
  scorchCap: 5, scorchDmg: 0.16, scorchDef: 3.0,
  coreCap: 8, castCores: 2, coreHeal: 2.0, heal: 2.4, defUp: 0.25, atkUp: 1.6, atkCap: 0.25, buffTurns: 2,
  ultHits: 3, ultDef: 6.0, ultScorch: 5, ultTeamDmg: 0.3, hitCapAtk: 20,
});
export const SCORCH_ID = "5867_1";
export const CORE_ID = "5868_1";
export const SPELL_ID = "586_spell";
export const HOME_ID = "586_home";
export const TEAM_ID = "586_team";
export const ERUPTION = "崩山炙落";
const SCORCH_TAG = STATUS_TICK_TAG + "586:scorch";
const N_REALM = "586:realm=", N_HOLDER = "586:holder", N_FRESH = "586:fresh=", N_ERUPTED = "586:erupted=";
/** BEFORE_DAMAGE: the single-hit cap runs after every multiplier. */
const LAST = -1000;

/** tips_5862 火系式神. */
export const FIRE_SHIKIGAMI: ReadonlySet<number> = new Set<number>([
  322, 339, 341, 348, 352, 385, 388, 565, 586, 602, 255, 265, 266, 300, 330, 364, 369, 376, 553, 592, 601, 210, 252, 260,
  205, 208, 222, 274, 607,
]);

const scorchDef = () => markDef({ id: SCORCH_ID, name: "炙烤", category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  desc: "【通用、印记】上限5层。被火系式神攻击时受到伤害提升16%，触发后移除1层并额外受到1次敌方云间不见岳防御300%伤害。" }, StatusBook);
const coreDef = () => markDef({ id: CORE_ID, name: "熔芯", category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  desc: "【通用、印记】获得时为生命比例最低的非召唤物友方治疗云间不见岳初始防御200%的生命，上限8层。到达上限后，清空层数并立刻无消耗施放『崩山炙落』。" }, StatusBook);
const spellDef = () => markDef({ id: SPELL_ID, name: "御神火界·增伤", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "御神火界中施放妖术：造成的伤害提升25%，持续1回合。" }, StatusBook);
const homeDef = () => markDef({ id: HOME_ID, name: "归山之路·攻防", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "防御提升云间不见岳初始防御的25%，攻击提升其初始防御的160%（不超过自身初始攻击的25%），持续2回合。" }, StatusBook);
const teamDef = () => markDef({ id: TEAM_ID, name: "崩山炙落·增伤", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "首次施放『崩山炙落』后，造成的伤害永久提升30%。" }, StatusBook);

export const isLava = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "586_02") && !!skillById(e, "586_03");
/** The unit whose tips_11 skill (炎崖) takes effect on its side. */
export const isHolder = (e: Entity): boolean => isLava(e) && (e.notes ?? []).includes(N_HOLDER);
const charIdOf = (e: Entity): number =>
  Number(e.shikigamiId ?? (e.skills ?? []).find((s: any) => s?.ir?.charId)?.ir?.charId);
export const isFire = (e: Entity): boolean => !isSummonUnit(e) && FIRE_SHIKIGAMI.has(charIdOf(e));
/** 妖术 = a KB active skill other than the basic attack; passives and synthetic skills (suffixed ids) excluded. */
export const isSpell = (sk: any): boolean => {
  const id = String(sk?.ir?.id ?? "");
  return Number(sk?.cost) >= 0 && /^\d+_\d+$/.test(id) && !id.endsWith("_01");
};
const realTurn = (ctx: any): boolean => ctx?.type === TurnType.NORMAL || ctx?.type === TurnType.NEW_TURN;
const initial = (e: Entity, p: string): number => Number(e.base?.[p] ?? 0);
const fieldAllies = (battle: any, e: Entity): Entity[] => (battle.teams[e.teamId].aliveAll() as Entity[]).filter(m => m.alive);
const lavasOf = (battle: any, teamId: number): Entity[] => (battle.teams[teamId]?.members as Entity[] ?? []).filter(isLava);
const turnsOn = (battle: any, e: Entity, n: number): number => n + (inOwnTurn(battle, e) ? 1 : 0);

const realmLeft = (f: Entity): number => Number(noteValue(f, N_REALM) ?? 0);
const realmUp = (f: Entity): boolean => f.alive && realmLeft(f) > 0;
/** The unit whose Divine Fire Realm stands on side `teamId`, or null. */
export const realmOwner = (battle: any, teamId: number): Entity | null => lavasOf(battle, teamId).find(realmUp) ?? null;

function addTimed(battle: any, src: Entity, dst: Entity, def: any, duration: number, effects: any[], skill: string): void {
  for (const st of dst.statuses.filter(s => s.def.id === def.id)) dst.expireStatus(st);
  dst.addStatus(def, src.id, 1, duration, effects, 1);
  battle.trace.push({ t: "STATUS_APPLY", src: src.id, dst: dst.id, status: def.id, name: def.name, category: def.category, duration, ref: def.id, known: true, skill });
}

// ───────────────────────── Scorch ─────────────────────────

/** +n Scorch (one shared mark per bearer, whoever lit it: cap 5). */
export function addScorch(battle: any, f: Entity, dst: Entity, n: number, why: string): void {
  if (!dst.alive) return;
  const src = dst.statuses.find(s => s.def.id === SCORCH_ID)?.sourceId ?? f.id;
  const next = setStackedStatus(dst, scorchDef(), stacksOn(dst, SCORCH_ID) + n, LAVA.scorchCap, src, []);
  battle.trace.push({ t: "STACKS", id: dst.id, status: SCORCH_ID, name: "炙烤", stacks: next, reason: why });
}

const NOT_ATTACK = ["soul:", "reflect:", "assist:", STATUS_TICK_TAG, SUPPORT_TAG];
/** A damage instance of an attack by an enemy fire shikigami on a Scorched unit. */
function scorchHit(battle: any, input: any): boolean {
  const src: Entity | undefined = input?.source, dst: Entity | undefined = input?.target;
  if (!src || !dst || src.teamId === dst.teamId || stacksOn(dst, SCORCH_ID) <= 0 || !isFire(src)) return false;
  if (input.type !== DamageType.NORMAL && input.type !== DamageType.TRUE) return false;
  const tag = String(input.skillTag ?? "");
  return currentHit(battle).skill !== null && !NOT_ATTACK.some(p => tag.startsWith(p));
}
/** Damage instances boosted by Scorch, settled after the damage. */
const scorched = new WeakSet<object>();

async function settleScorch(battle: any, ctx: any): Promise<void> {
  if (!scorched.delete(ctx?.input)) return;
  const dst: Entity = ctx.input.target;
  const st = dst.statuses.find(s => s.def.id === SCORCH_ID);
  if (!st) return;
  const left = setStackedStatus(dst, scorchDef(), st.stacks - 1, LAVA.scorchCap, st.sourceId, []);
  battle.trace.push({ t: "STACKS", id: dst.id, status: SCORCH_ID, name: "炙烤", stacks: left, reason: "被火系式神攻击" });
  const foe = lavasOf(battle, 1 - dst.teamId).find(f => f.alive);
  if (!foe || !dst.alive || dst.hpZero) return;
  await dealDamage(battle, { source: foe, target: dst, base: foe.prop("def") * LAVA.scorchDef, rate: 1, type: DamageType.NORMAL, skillTag: SCORCH_TAG, noSoul: true });
}

// ───────────────────────── Molten Core / 崩山炙落 ─────────────────────────

export async function gainCores(battle: any, f: Entity, n: number, why: string): Promise<void> {
  if (!f.alive) return;
  const next = setStackedStatus(f, coreDef(), stacksOn(f, CORE_ID, f.id) + n, LAVA.coreCap, f.id, []);
  battle.trace.push({ t: "STACKS", id: f.id, status: CORE_ID, name: "熔芯", stacks: next, reason: why });
  const pool = fieldAllies(battle, f).filter(m => !isSummonUnit(m));
  const low = [...pool].sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp || a.id - b.id)[0];
  if (low) await healTarget(battle, f, low, LAVA.coreHeal * initial(f, "def"));
  await tryErupt(battle, f);
}

/** 8 Molten Cores and able to act ⇒ cleared, free 崩山炙落. */
async function tryErupt(battle: any, f: Entity): Promise<void> {
  if (!f.alive || stacksOn(f, CORE_ID, f.id) < LAVA.coreCap || isActionPrevented(f.statusDefs())) return;
  const target = (battle.enemiesOf(f.teamId) as Entity[]).find(v => v.alive);
  if (!target) return;
  setStackedStatus(f, coreDef(), 0, LAVA.coreCap, f.id, []);
  battle.trace.push({ t: "SUBCAST", actor: f.id, ref: "5864", skill: ERUPTION, target: target.id, clause: "熔芯到达8层：清空层数并立刻无消耗施放『崩山炙落』" });
  await battle.runPseudoTurn(f, TurnType.PSEUDO_TURN, { skill: eruptionSkill(), target, free: true });
}

async function erupt(battle: any, f: Entity, target: Entity): Promise<void> {
  battle.trace.push({ t: "SKILL_CAST", actor: f.id, skill: ERUPTION, cost: 0, target: target?.id ?? null, hits: LAVA.ultHits });
  for (let h = 1; h <= LAVA.ultHits && f.alive; h++) {
    await battle.withinResolution({ id: "HIT:" + ERUPTION + "#" + h, type: "HIT" }, async () => {
      for (const v of battle.enemiesOf(f.teamId) as Entity[]) {
        if (v.alive) await battle.damage(f, v, f.prop("def") * LAVA.ultDef, DamageType.NORMAL, 1, null);
      }
    });
  }
  for (const v of foeUnits(battle, f)) addScorch(battle, f, v, LAVA.ultScorch, ERUPTION);
  if (noteValue(f, N_ERUPTED) !== null) return;
  setNote(f, N_ERUPTED, 1);
  for (const m of fieldAllies(battle, f)) {
    addTimed(battle, f, m, teamDef(), PERSIST, [{ prop: "dmgDealtB", value: LAVA.ultTeamDmg, mode: "FIXED" }], ERUPTION);
  }
}

/** Triggered release: the suffixed id keeps it out of every "casts a 妖术" rule. */
const eruptionSkill = (): any => ({
  name: ERUPTION, cost: 0, selectable: false,
  ir: { id: "586_04x", charId: 586, name: ERUPTION, cost: 0, hits: LAVA.ultHits, targeting: ["敌方全体"],
    damage: [{ ratio: LAVA.ultDef * 100, type: DamageType.NORMAL, base: "def" }] },
  execute: async (battle: any, self: Entity, target: Entity) => { await erupt(battle, self, target); },
});

// ───────────────────────── Divine Fire Realm ─────────────────────────

export function openRealm(battle: any, f: Entity, why: string): void {
  if (!f.alive || !isHolder(f)) return;
  for (const v of foeUnits(battle, f)) addScorch(battle, f, v, LAVA.castScorch, "炎崖 L4");
  setNote(f, N_REALM, LAVA.realmTurns);
  battle.trace.push({ t: "FIELD_OPEN", actor: f.id, field: "御神火界", duration: LAVA.realmTurns, skill: "炎崖", reason: why });
}
function closeRealm(battle: any, f: Entity, why: string): void {
  if (noteValue(f, N_REALM) === null) return;
  setNote(f, N_REALM, null);
  battle.trace.push({ t: "FIELD_CLOSE", actor: f.id, field: "御神火界", reason: why });
}

function grantSpellBuff(battle: any, f: Entity, m: Entity): void {
  addTimed(battle, f, m, spellDef(), turnsOn(battle, m, LAVA.spellTurns), [{ prop: "dmgDealtB", value: LAVA.spellDmg, mode: "FIXED" }], "御神火界");
}

/** Start of his real turn: countdown. */
function realmTick(battle: any, f: Entity): void {
  if (!realmUp(f)) return;
  const left = realmLeft(f) - 1;
  if (left <= 0) closeRealm(battle, f, "持续回合结束");
  else setNote(f, N_REALM, left);
}

/** BEFORE_DAMAGE: the realm buff counts for the cast that gives it, Scorch raises the damage taken. */
function beforeDamage(battle: any, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!src || !dst || !res || ctx.cancelled || res.ignoresModifiers || !(Number(res.final) > 0)) return;
  const owner = realmOwner(battle, src.teamId);
  if (owner && src.teamId !== dst.teamId && !src.statuses.some(s => s.def.id === SPELL_ID)) {
    const sk = currentSkillOf(battle, src);
    if (sk && isSpell(sk) && !castRecordOf(src, sk.name)?.fellBack) {
      const before = 1 + src.prop("dmgDealtB");
      grantSpellBuff(battle, owner, src);
      if (before > 0) res.final *= (1 + src.prop("dmgDealtB")) / before;
    }
  }
  if (scorchHit(battle, ctx.input)) {
    const taken = 1 + dst.prop("dmgTakenD");
    if (taken > 0) res.final *= (taken + LAVA.scorchDmg) / taken;
    scorched.add(ctx.input);
  }
}

/** Every single damage of his skills: at most 20 x his initial ATK. */
function capDamage(battle: any, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, res = ctx?.result;
  if (!src || !res || !isLava(src)) return;
  const tag = String(ctx.input.skillTag ?? "");
  if (tag !== SCORCH_TAG && (currentHit(battle).skill === null || NOT_ATTACK.some(p => tag.startsWith(p)))) return;
  res.final = Math.min(res.final, LAVA.hitCapAtk * initial(src, "atk"));
}

/** End of an allied cast in the realm: +25% damage for the caster, +1 Molten Core when it is a fire shikigami. */
async function spellEnd(battle: any, ctx: any): Promise<void> {
  const m: Entity | undefined = ctx?.actor;
  if (!m || !isSpell(ctx?.skill) || castRecordOf(m, ctx.skill.name)?.fellBack) return;
  const owner = realmOwner(battle, m.teamId);
  if (!owner || (m.id === owner.id && noteValue(m, N_FRESH) !== null)) return;
  if (m.alive) grantSpellBuff(battle, owner, m);
  if (!isFire(m)) return;
  for (const f of lavasOf(battle, m.teamId)) if (f.alive && !passiveSuppressed(f)) await gainCores(battle, f, 1, "友方火系式神施放妖术");
}

/** End of an own-turn action: Scorch from every standing realm, then waiting eruptions. */
async function actionEnd(battle: any, ctx: any): Promise<void> {
  const m: Entity | undefined = ctx?.actor;
  if (!m) return;
  const fresh = noteValue(m, N_FRESH) !== null;
  if (fresh) setNote(m, N_FRESH, null);
  if (!realTurn(ctx)) return;
  for (const teamId of [0, 1]) {
    const owner = realmOwner(battle, teamId);
    if (owner && !(fresh && owner.id === m.id)) addScorch(battle, owner, m, LAVA.actScorch, "御神火界中行动后");
  }
  for (const teamId of [0, 1]) for (const f of lavasOf(battle, teamId)) await tryErupt(battle, f);
}

// ───────────────────────── kit hooks ─────────────────────────

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "586_01") return null;
  return { kind: "LAVA_TOWERING", run: async (battle, f, hurt, primary) => {
    const v = primary?.alive && isVictim(f, primary) ? primary : (battle.enemiesOf(f.teamId) as Entity[]).find(e => e.alive);
    if (!v || !isLava(f)) return;
    if (!hurt.includes(v)) hurt.push(v);
    await battle.withinResolution({ id: "HIT:" + (x.name ?? "巍峨") + "#1", type: "HIT" }, async () => {
      await battle.damage(f, v, f.prop("def") * LAVA.basicDef, DamageType.NORMAL, 1, null);
    });
  } };
}

async function castWayHome(battle: any, f: Entity): Promise<void> {
  await gainCores(battle, f, LAVA.castCores, "归山之路");
  const def = initial(f, "def");
  for (const m of fieldAllies(battle, f)) {
    if (!f.alive) return;
    await healTarget(battle, f, m, LAVA.heal * def);
    addTimed(battle, f, m, homeDef(), turnsOn(battle, m, LAVA.buffTurns), [
      { prop: "def", value: LAVA.defUp * def, mode: "FIXED" },
      { prop: "atk", value: Math.min(LAVA.atkUp * def, LAVA.atkCap * initial(m, "atk")), mode: "FIXED" },
    ], "归山之路");
  }
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || !isLava(self)) return false;
  if (x?.id === "586_02") {
    if (isHolder(self)) {
      if (!realmUp(self)) setNote(self, N_FRESH, 1);
      openRealm(battle, self, x.name ?? "炎崖");
    } else battle.trace.push({ t: "PASSIVE_PROC", actor: self.id, skill: "炎崖", effect: "唯一效果：同侧已有生效的云间不见岳" });
    return true;
  }
  if (x?.id === "586_03") { await castWayHome(battle, self); return true; }
  return false;
}

/** L3: allied fire shikigami pay 1 onibi less while the realm stands. */
function cost(battle: any, self: Entity, sk: any, base: number): number {
  if (!bettingActive() || !(base > 0) || !self || !isFire(self) || !realmOwner(battle, self.teamId)) return base;
  return Math.max(0, base - LAVA.fireDiscount);
}

/** KB AI: no realm on his side ⇒ Flame Cliff; otherwise ⇒ The Way Home; short of onibi ⇒ basic. */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isLava(self)) return null;
  const basic = skillById(self, "586_01"), cliff = skillById(self, "586_02"), home = skillById(self, "586_03");
  const can = (sk: any) => !!sk && (!(costOf(sk) > 0) || battle.teams[self.teamId].orbs.canPay(costOf(sk)));
  if (isHolder(self) && !realmOwner(battle, self.teamId) && can(cliff)) return { skill: cliff, rule: "云间不见岳: 不存在御神火界时 → 炎崖 (KB AI)" };
  if (can(home)) return { skill: home, rule: "云间不见岳: 否则 → 归山之路 (KB AI)" };
  return basic ? { skill: basic, rule: "云间不见岳: 鬼火不足 → 巍峨" } : null;
}

function installGlobal(battle: any): void {
  ensureGlobalHandler(battle, "betting:586:before", EV.BEFORE_DAMAGE, ctx => beforeDamage(battle, ctx));
  if (!battle.bus.hasHandler("betting:586:cap")) {
    battle.bus.register({ id: "betting:586:cap", ownerId: 0, code: EV.BEFORE_DAMAGE, range: "ALL", priority: LAST, passive: false,
      fn: async (ctx: any) => { capDamage(battle, ctx); } });
  }
  ensureGlobalHandler(battle, "betting:586:scorch", EV.AFTER_DAMAGE, ctx => settleScorch(battle, ctx));
  ensureGlobalHandler(battle, "betting:586:spell", EV.SKILL_END, ctx => spellEnd(battle, ctx));
  ensureGlobalHandler(battle, "betting:586:action", EV.ACTION_END, ctx => actionEnd(battle, ctx));
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isLava);
  if (!units.length) return out;
  scorchDef(); coreDef(); spellDef(); homeDef(); teamDef();
  installTurnTracker(battle);
  installGlobal(battle);
  const sides = new Set<number>();
  for (const f of units) {
    const unique = !sides.has(f.teamId);
    sides.add(f.teamId);
    if (unique) {
      if (!f.notes.includes(N_HOLDER)) f.notes.push(N_HOLDER);
      const reg = (code: string, ev: string, fn: (ctx: any) => void, range: "SELF" | "ALL") =>
        registerOwnerHandler(battle, "betting:586:" + code + ":" + f.id, f.id, ev, fn, range, { passive: false });
      reg("senki", EV.BATTLE_START, () => openRealm(battle, f, "先机"), "SELF");
      reg("tick", EV.TURN_START, ctx => { if (ctx?.actor?.id === f.id && realTurn(ctx)) realmTick(battle, f); }, "SELF");
      reg("death", EV.DEATH, ctx => { if (ctx?.target?.id === f.id) closeRealm(battle, f, "云间不见岳阵亡"); }, "ALL");
    }
    out.push({ entityId: f.id, mechanic: (unique
      ? "Divine Fire Realm (先机 L5, 3 of his turns, closes on death): 3 Scorch on every enemy, 1 per action, allied spells +25% damage, fire shikigami -1 onibi"
      : "duplicate on the same side (tips_11): no Divine Fire Realm of his own")
      + " · Molten Core (8 ⇒ free 崩山炙落: 3 x 600% DEF on all, 5 Scorch, first time +30% team damage) · The Way Home 240% DEF heal + DEF / ATK 2 turns" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "586_01": { note: "巍峨: DEF-based (compiled as ATK), run by betting-mizugaku586.ts", patch: { damage: [{ ratio: 300, ratioMax: 480, type: "NORMAL", base: "def" }] } },
    "586_02": { note: "炎崖: realm, Scorch, L2..L5 run in betting-mizugaku586.ts (compiled 1-turn status removed)", patch: { statusRefConditionOnly: [0] } },
    "586_03": { note: "归山之路: DEF-based heal, Molten Core, L3 / L5 run in betting-mizugaku586.ts (compiled max-HP heal and statuses removed)", patch: { heal: [], statusRefConditionOnly: [0, 1] } },
  }),
  cost,
  damageHook,
  afterCast,
  ruleSkill,
  install,
};
