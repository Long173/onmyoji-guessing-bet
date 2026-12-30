// compile/betting-azurestorm.ts — 苍风一目连 (SP 327, Global "Azurestorm Ichimokuren") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 327_01..327_03 (+ upgrade lines), tips_3271 风盾 (Wind Shield), tips_11 唯一效果,
// tips_27 可行动状态, KB AI row 327 + duel note ("一直二技能直到所有友方有盾后放三"); data/kb/en-text.json (Global, same
// meaning). Before this module the compiled IR gave plain permanent shields (60% / 217% ATK) with no Wind Shield rules,
// the passive (action-end shield, damage reduction, L3/L4/L5) did not exist, 风止·苍龙坠 hit only once (no per-shield
// random hits, no L4 heal / L5 reset) and the KB AI condition "友方全体均拥有风盾" never resolved.
//   风盾 Wind Shield (tips_3271) · kernel shield, not dispellable, value capped at 600% of the caster's initial ATK, lasts 3
//        of the bearer's turns (4 when granted in the bearer's own turn). One per unit: a new one on a bearer that
//        already has one keeps the larger absorption and restarts the duration. Each existing Wind Shield gives its
//        caster +15 SPD; when one is lost (broken, expired, bearer dead) the caster gains 12% action bar.
//   风符·灭 Wind Sigil: Annihilate (327_01) · 100% ATK (L5, compiled), then a 60% ATK Wind Shield on himself; if he
//        already has one, on the lowest-HP-ratio ally without one (none ⇒ nothing). KB target rule (<10% HP) compiled.
//   风符·守 Wind Sigil: Guard (327_02, 2 onibi) · [Cast] 217% (L2) ATK Wind Shield on the ally target and on the other
//        lowest-HP-ratio ally without one. KB target rule: an ally without a Wind Shield first (lowest HP ratio).
//        [Passive, unique per side, sealed by passive suppression] at the end of every action (either side), if he is
//        in 可行动状态: a 217% ATK Wind Shield on the lowest-HP-ratio ally below 40% (L3; one without a Wind Shield
//        first), then 2 (L3) of his turns of cooldown. He takes 5% less damage per allied unit with any shield (himself
//        included), max 30%. L4: when another ally gains any shield, he gains a Wind Shield of 50% of its absorption.
//        L5: per 1% of initial crit rate above 100%, every Wind Shield bearer takes 2% less damage (max 40%) and he
//        gains +2% crit DMG.
//   风止·苍龙坠 Windstill: Azure Dragon's Fall (327_03, 3 onibi) · L4 first: every ally with a Wind Shield heals 35% of
//        its remaining absorption. 174% (L3) ATK to every enemy, then one 174% hit on a random enemy per Wind Shield on
//        his side, −20 points per earlier random hit on the same target (100/80/60/…). L5 after the cast: every Wind
//        Shield he created restarts its duration and is raised to 72% of its initial absorption if below.
//   AI (KB + duel note, hand-written) · every living ally has a Wind Shield ⇒ 风止·苍龙坠 (affordable) else basic;
//        otherwise 风符·守 (affordable) else basic.
// Readings (unverified, listed in the coverage note):
//   · One Wind Shield per unit (skills 1/2 pick allies "without" one; the ult counts one per ally). A re-grant keeps
//     the larger absorption and restarts the duration; the replaced kernel shield is not "lost" (no bar).
//   · The passive / L2 absorption is the same 217% as the cast; its Wind Shield also lasts 3 turns. The cooldown counts
//     his own turns (the turn it triggers in excluded).
//   · "护盾" in the damage-reduction line = any shield (not only Wind Shields); allied summons count.
//   · L5 "初始暴击" = his crit rate when the kit is installed (souls included); whole 1% steps; the 40% cap applies to
//     the damage reduction only. The L5 reduction is a property of the shield (not sealed with the passive).
//   · The random hits' −20% counts only the random hits (the AoE hit is not a repeat); they can crit.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import { healTarget } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, shiftBar,
  untargetableInBetting, setStackedStatus, isControlDef, PERSIST,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { randomHitTarget } from "./betting-random-hit.ts";

export const AZURE = Object.freeze({
  s1Shield: 0.6, guardShield: 2.17, shieldCapAtk: 6, windTurns: 3, spdPer: 15, lostBar: 0.12,
  lowHp: 0.4, cooldown: 2, drPer: 0.05, drCap: 0.3, l4Share: 0.5, l5DrPer: 0.02, l5DrCap: 0.4, l5CridPer: 0.02,
  ultRatio: 174, repeatStep: 0.2, l4Heal: 0.35, l5Floor: 0.72,
});
export const WIND_ID = "327_wind";
const SPD_ID = "327_wind_spd";
const CRID_ID = "327_l5_crid";

const windDef = () => markDef({ id: WIND_ID, name: "风盾", category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  dispellable: false, removable: false, desc: "【增益、印记】苍风一目连创造的护盾，吸收伤害（不超过其初始攻击600%），无法驱散。" }, StatusBook);
const spdDef = () => markDef({ id: SPD_ID, name: "风盾·速度", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: false, removable: false, desc: "每个存在的风盾使施加者增加15点速度。" }, StatusBook);
const cridDef = () => markDef({ id: CRID_ID, name: "风符·守·溢出暴击", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: false, removable: false, desc: "风符·守 L5：初始暴击每溢出1%，自身增加2%暴击伤害。" }, StatusBook);

export const isAzurestorm = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "327_02") && !!skillById(e, "327_03");
const alliesOf = (battle: any, e: Entity): Entity[] => (battle.teams[e.teamId].members as Entity[]).filter(m => m.alive && !isSummonUnit(m));
const foesOf = (battle: any, e: Entity): Entity[] => (battle.enemiesOf(e.teamId) as Entity[]).filter(v => v.alive && !untargetableInBetting(v));
const ratioOf = (v: Entity): number => (v.maxHp > 0 ? v.hp / v.maxHp : 1);
const lowest = (pool: Entity[]): Entity | null => (pool.length ? pool.reduce((a, b) => (ratioOf(b) < ratioOf(a) ? b : a)) : null);
const canAct = (e: Entity): boolean => e.alive && !isActionPrevented(e.statusDefs()) && !e.statuses.some(s => isControlDef(s.def));
const hasShield = (e: Entity): boolean => ((e.shields ?? []) as any[]).some(s => !s.broken && s.value > 0);

// ───────────────────────── Wind Shield bookkeeping ─────────────────────────

interface Wind { src: Entity; bearer: Entity; shield: any; initial: number; turns: number; skipOwn: boolean }
const WINDS = new WeakMap<object, Map<number, Wind>>();
const windsOf = (battle: any): Map<number, Wind> => { let m = WINDS.get(battle); if (!m) { m = new Map(); WINDS.set(battle, m); } return m; };
/** Initial ATK (600% cap) and L5 crit overflow (whole %) per Azurestorm, fixed at install. */
const INIT_ATK = new WeakMap<Entity, number>();
const OVERFLOW = new WeakMap<Entity, number>();
/** Passive cooldown per Azurestorm (his turns left, skip the turn it triggered in). */
const COOLDOWN = new WeakMap<Entity, { left: number; skipOwn: boolean }>();

const live = (w: Wind | undefined): w is Wind => !!w && !w.shield.broken && w.shield.value > 0 && w.bearer.alive;
const isLive = (w: Wind): boolean => live(w);
/** The live Wind Shield record of `e` (null if none). */
export function windOf(battle: any, e: Entity): Wind | null { const w = windsOf(battle).get(e.id); return live(w) ? w : null; }
export const windCount = (battle: any, src: Entity): number => [...windsOf(battle).values()].filter(w => live(w) && w.src.id === src.id).length;
const capOf = (src: Entity): number => (INIT_ATK.get(src) ?? src.prop("atk")) * AZURE.shieldCapAtk;

function updateSpeed(battle: any, src: Entity): void {
  if (!src.alive) return;
  setStackedStatus(src, spdDef(), windCount(battle, src), 99, src.id, [{ prop: "spd", value: AZURE.spdPer, mode: "FIXED" }]);
}

function removeMark(w: Wind): void { for (const st of [...w.bearer.statuses]) if (st.def.id === WIND_ID) w.bearer.expireStatus(st); }

/** A Wind Shield is gone (broken / expired / bearer dead): caster +12% bar, SPD recount. */
function lose(battle: any, w: Wind, why: string): void {
  const map = windsOf(battle);
  if (map.get(w.bearer.id) !== w) return;
  map.delete(w.bearer.id);
  if (!w.shield.broken) { w.shield.broken = true; battle.trace.push({ t: "SHIELD_EXPIRE", id: w.bearer.id, shield: w.shield.id, remaining: GameMath.display(w.shield.value) }); }
  removeMark(w);
  updateSpeed(battle, w.src);
  if (!w.src.alive) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: w.src.id, skill: "风盾", effect: "风盾失去（" + why + "）：施加者增加12%行动条", target: w.bearer.id });
  shiftBar(battle, w.src, AZURE.lostBar, "风盾");
}

/** Detects Wind Shields broken by damage (or otherwise) since the last check. */
function sweep(battle: any): void {
  for (const w of [...windsOf(battle).values()]) if (!isLive(w)) lose(battle, w, w.bearer.alive ? "护盾被击破" : "承受者阵亡");
}

/** Grants a Wind Shield (cap 600% initial ATK). An existing one keeps the larger absorption; the duration restarts. */
export function grantWind(battle: any, src: Entity, dst: Entity, value: number, skill: string, reason: string): void {
  if (!dst?.alive || !(value > 0)) return;
  const v = Math.min(value, capOf(src));
  const skipOwn = inOwnTurn(battle, dst);
  const old = windOf(battle, dst);
  if (old && old.shield.value >= v) {
    old.turns = AZURE.windTurns; old.skipOwn = skipOwn;
    battle.trace.push({ t: "SHIELD_REFRESH", src: src.id, dst: dst.id, shield: old.shield.id, kept: GameMath.display(old.shield.value), offered: GameMath.display(v), skill, reason, duration: AZURE.windTurns });
    return;
  }
  if (old) {
    old.shield.broken = true;
    windsOf(battle).delete(dst.id);
    battle.trace.push({ t: "SHIELD_REPLACE", id: dst.id, shield: old.shield.id, remaining: GameMath.display(old.shield.value), skill });
    if (old.src.id !== src.id) updateSpeed(battle, old.src);
  }
  const shield: any = dst.addShield({ value: v, sourceId: src.id, dispellable: false, tag: "327w" });
  battle.trace.push({ t: "SHIELD_APPLY", src: src.id, dst: dst.id, value: GameMath.display(v), base: "atk", skill, reason, duration: AZURE.windTurns, capped: v < value });
  if (!dst.statuses.some(s => s.def.id === WIND_ID)) {
    dst.addStatus(windDef(), src.id, 1, PERSIST, [], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: src.id, dst: dst.id, status: WIND_ID, name: "风盾", category: StatusCategory.BUFF_MARK, duration: AZURE.windTurns, ref: "tips_3271", known: true, skill });
  }
  windsOf(battle).set(dst.id, { src, bearer: dst, shield, initial: v, turns: AZURE.windTurns, skipOwn });
  updateSpeed(battle, src);
}

/** Wind Shield rules that belong to the shield itself (one global set per battle, not sealed, run after his death). */
function installGlobal(battle: any): void {
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:327:wind-turn", EV.TURN_END, (ctx: any) => {
    sweep(battle);
    const a: Entity | undefined = ctx?.actor;
    const w = a ? windOf(battle, a) : null;
    if (!w) return;
    if (w.skipOwn) { w.skipOwn = false; return; }
    if (--w.turns <= 0) lose(battle, w, "到期");
  });
  ensureGlobalHandler(battle, "betting:327:wind-sweep-dmg", EV.AFTER_DAMAGE, () => sweep(battle));
  ensureGlobalHandler(battle, "betting:327:wind-sweep-act", EV.ACTION_END, () => sweep(battle));
  // L5: Wind Shield bearers take 2% less damage per 1% of the caster's initial crit overflow (max 40%).
  ensureGlobalHandler(battle, "betting:327:wind-dr", EV.BEFORE_DAMAGE, (ctx: any) => {
    const res = ctx?.result, dst: Entity | undefined = ctx?.input?.target;
    if (!res || res.ignoresModifiers || !(res.final > 0) || !dst) return;
    const w = windOf(battle, dst);
    const dr = w ? Math.min(AZURE.l5DrCap, AZURE.l5DrPer * (OVERFLOW.get(w.src) ?? 0)) : 0;
    if (!(dr > 0)) return;
    res.final *= 1 - dr;
    battle.trace.push({ t: "DAMAGE_REDUCED", id: dst.id, by: "风盾 L5", ratio: dr });
  });
}

// ───────────────────────── skills ─────────────────────────

/** 风符·灭: Wind Shield on himself, else on the lowest-HP-ratio ally without one. */
function annihilateShield(battle: any, self: Entity, skill: string): void {
  const value = self.prop("atk") * AZURE.s1Shield;
  if (!windOf(battle, self)) { grantWind(battle, self, self, value, skill, "风符·灭"); return; }
  const t = lowest(alliesOf(battle, self).filter(m => !windOf(battle, m)));
  if (t) grantWind(battle, self, t, value, skill, "风符·灭（自身已有风盾）");
}

/** 风符·守 cast: the ally target, then the other lowest-HP-ratio ally without a Wind Shield. */
function guardCast(battle: any, self: Entity, target: Entity | null, skill: string): void {
  const pool = alliesOf(battle, self);
  const t = target && target.alive && target.teamId === self.teamId ? target : guardTarget(pool, battle);
  const value = self.prop("atk") * AZURE.guardShield;
  if (t) grantWind(battle, self, t, value, skill, "风符·守·目标");
  const other = lowest(pool.filter(m => m !== t && !windOf(battle, m)));
  if (other) grantWind(battle, self, other, value, skill, "风符·守·生命最低");
}
const guardTarget = (pool: Entity[], battle: any): Entity | null => lowest(pool.filter(m => !windOf(battle, m))) ?? lowest(pool);

async function strike(battle: any, self: Entity, v: Entity, ratio: number, tag: string): Promise<void> {
  await battle.withinResolution({ id: "HIT:" + tag, type: "HIT" }, async () => {
    await battle.damage(self, v, self.prop("atk") * ratio, DamageType.NORMAL, 1, null);
  });
}

/** 风止·苍龙坠: L4 heal, AoE, then one random hit per allied Wind Shield (−20 points per repeat on a target). */
async function dragonFall(battle: any, self: Entity, hurt: Entity[], x: any): Promise<void> {
  const name = x?.name ?? "风止·苍龙坠";
  const ratio = Number(x?.damage?.[0]?.ratioMax ?? x?.damage?.[0]?.ratio ?? AZURE.ultRatio) / 100;
  for (const m of alliesOf(battle, self)) {
    const w = windOf(battle, m);
    if (w) await healTarget(battle, self, m, w.shield.value * AZURE.l4Heal);
  }
  for (const v of foesOf(battle, self)) {
    if (!self.alive) return;
    if (!hurt.includes(v)) hurt.push(v);
    await strike(battle, self, v, ratio, name + "#1");
  }
  const shields = alliesOf(battle, self).filter(m => !!windOf(battle, m)).length;
  battle.trace.push({ t: "SKILL_FORM", actor: self.id, skill: name, windShields: shields });
  const hits = new Map<number, number>();
  for (let k = 0; k < shields; k++) {
    const pool = foesOf(battle, self);
    if (!pool.length || !self.alive) return;
    battle.rng.expect("random_target:327_03");
    const v: Entity = randomHitTarget(battle, self, pool.length === 1 ? pool[0] : battle.rng.pick(pool));
    const n = hits.get(v.id) ?? 0;
    hits.set(v.id, n + 1);
    const mul = Math.max(0, 1 - AZURE.repeatStep * n);
    if (!hurt.includes(v)) hurt.push(v);
    if (mul > 0) await strike(battle, self, v, ratio * mul, name + "#wind" + (k + 1));
  }
}

/** 风止·苍龙坠 L5: every Wind Shield he created restarts its duration and is raised to 72% of its initial value. */
function dragonReset(battle: any, self: Entity): void {
  for (const w of windsOf(battle).values()) {
    if (!live(w) || w.src.id !== self.id) continue;
    w.turns = AZURE.windTurns; w.skipOwn = inOwnTurn(battle, w.bearer);
    const floor = w.initial * AZURE.l5Floor;
    const before = w.shield.value;
    if (before < floor) w.shield.value = floor;
    battle.trace.push({ t: "SHIELD_REFRESH", src: self.id, dst: w.bearer.id, shield: w.shield.id, before: GameMath.display(before), after: GameMath.display(w.shield.value), skill: "风止·苍龙坠", reason: "L5", duration: AZURE.windTurns });
  }
}

// ───────────────────────── kit hooks ─────────────────────────

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "327_03") return null;
  return { kind: "AZURE_DRAGON_FALL", run: async (battle, self, hurt) => (isAzurestorm(self) ? dragonFall(battle, self, hurt, x) : undefined) };
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || !isAzurestorm(self)) return false;
  if (x?.id === "327_01") { annihilateShield(battle, self, x.name ?? "风符·灭"); return true; }
  if (x?.id === "327_03") { dragonReset(battle, self); return true; }
  return false;
}

/** KB AI + duel note: 风符·守 until every ally has a Wind Shield, then 风止·苍龙坠. */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isAzurestorm(self)) return null;
  const basic = skillById(self, "327_01"), guard = skillById(self, "327_02"), ult = skillById(self, "327_03");
  const can = (sk: any) => !!sk && (!(costOf(sk) > 0) || battle.teams[self.teamId].orbs.canPay(costOf(sk)));
  const all = alliesOf(battle, self).every(m => !!windOf(battle, m));
  if (all && can(ult)) return { skill: ult, rule: "苍风一目连: 友方全体均拥有风盾 → 风止·苍龙坠 (KB AI)" };
  if (!all && can(guard)) return { skill: guard, rule: "苍风一目连: 有友方没有风盾 → 风符·守 (KB AI 优先)" };
  return basic ? { skill: basic, rule: all ? "苍风一目连: 全员有风盾、鬼火不足3 → 风符·灭（蓄火）" : "苍风一目连: 鬼火不足 → 风符·灭" } : null;
}

/** KB target rule: 风符·守 → an ally without a Wind Shield first (lowest HP ratio). */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "327_02" || !isAzurestorm(self)) return null;
  const pool = cands.filter(m => m.alive && m.teamId === self.teamId && !isSummonUnit(m));
  if (!pool.length) return null;
  const bare = pool.filter(m => !m.statuses.some(s => s.def.id === WIND_ID));
  const t = lowest(bare) ?? lowest(pool)!;
  return { target: t, rule: bare.length ? "苍风一目连: 风符·守 优先选择没有风盾的单位 (KB)" : "苍风一目连: 风符·守 → 生命比例最低的友方" };
}

/** Passive parts of 风符·守 (unique per side): action-end Wind Shield, damage reduction, L4, L5 crit DMG. */
function installPassive(battle: any, a: Entity): void {
  const reg = (code: string, ev: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive: boolean) =>
    registerOwnerHandler(battle, "betting:327:" + code + ":" + a.id, a.id, ev, fn, range, { passive });
  COOLDOWN.set(a, COOLDOWN.get(a) ?? { left: 0, skipOwn: false });
  const overflow = Math.max(0, Math.floor((a.prop("cri") - 1) * 100 + 1e-6));
  OVERFLOW.set(a, overflow);
  if (overflow > 0 && !a.statuses.some(s => s.def.id === CRID_ID)) {
    a.addStatus(cridDef(), a.id, 1, PERSIST, [{ prop: "crid", value: AZURE.l5CridPer * overflow, mode: "FIXED" }], 1);
  }
  reg("action-end", EV.ACTION_END, (ctx: any) => {
    sweep(battle);
    const cd = COOLDOWN.get(a)!;
    if (cd.left > 0 || !canAct(a)) return;
    const low = alliesOf(battle, a).filter(m => ratioOf(m) < AZURE.lowHp);
    const t = lowest(low.filter(m => !windOf(battle, m))) ?? lowest(low);
    if (!t) return;
    battle.trace.push({ t: "PASSIVE_PROC", actor: a.id, skill: "风符·守", effect: "行动结束：生命低于40%的友方获得风盾（冷却2回合）", target: t.id, after: ctx?.actor?.id ?? null });
    grantWind(battle, a, t, a.prop("atk") * AZURE.guardShield, "风符·守", "被动：行动结束");
    COOLDOWN.set(a, { left: AZURE.cooldown, skipOwn: inOwnTurn(battle, a) });
  }, "ALL", true);
  reg("cooldown", EV.TURN_END, (ctx: any) => {
    if (ctx?.actor?.id !== a.id) return;
    const cd = COOLDOWN.get(a)!;
    if (cd.skipOwn) { COOLDOWN.set(a, { left: cd.left, skipOwn: false }); return; }
    if (cd.left > 0) COOLDOWN.set(a, { left: cd.left - 1, skipOwn: false });
  }, "SELF", false);
  reg("dr", EV.BEFORE_DAMAGE, (ctx: any) => {
    const res = ctx?.result;
    if (ctx?.input?.target?.id !== a.id || !res || res.ignoresModifiers || !(res.final > 0)) return;
    const n = (battle.teams[a.teamId].members as Entity[]).filter(m => m.alive && hasShield(m)).length;
    const dr = Math.min(AZURE.drCap, AZURE.drPer * n);
    if (!(dr > 0)) return;
    res.final *= 1 - dr;
    battle.trace.push({ t: "DAMAGE_REDUCED", id: a.id, by: "风符·守", ratio: dr, shielded: n });
  }, "ALL", true);
  reg("l4", EV.SHIELD_CREATE, (ctx: any) => {
    const e: Entity | undefined = ctx?.entity;
    if (!e || e.id === a.id || e.teamId !== a.teamId || !e.alive || !(Number(ctx.value) > 0)) return;
    grantWind(battle, a, a, Number(ctx.value) * AZURE.l4Share, "风符·守", "L4：友方获得护盾");
  }, "ALL", true);
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isAzurestorm);
  if (!units.length) return out;
  windDef(); spdDef(); cridDef();
  installGlobal(battle);
  const sides = new Set<number>();
  for (const a of units) {
    if (!INIT_ATK.has(a)) INIT_ATK.set(a, a.prop("atk"));
    registerOwnerHandler(battle, "betting:327:guard-cast:" + a.id, a.id, EV.SKILL_END, (ctx: any) => {
      if (ctx?.actor?.id !== a.id || ctx?.skill?.ir?.id !== "327_02") return;
      guardCast(battle, a, ctx?.target ?? null, ctx.skill.name ?? "风符·守");
    }, "ALL", { passive: false });
    const unique = !sides.has(a.teamId);
    sides.add(a.teamId);
    if (unique) installPassive(battle, a);
    out.push({ entityId: a.id, mechanic: "风盾 (3 bearer turns, ≤600% initial ATK, +15 SPD each, lost ⇒ +12% bar) · 风符·灭 60% self/ally Wind Shield · 风符·守 217% ×2"
      + (unique ? " + passive (action-end <40% shield, cd 2; 5%/shielded ally DR ≤30%; L4 50% self shield; L5 overflow " + OVERFLOW.get(a) + "%)" : " (passive: not unique)")
      + " · 风止·苍龙坠 174% AoE + 174% per Wind Shield (−20%/repeat), L4 heal 35%, L5 reset · KB AI hand-written" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "327_01": { note: "风符·灭: the Wind Shield (self, else lowest-HP ally without one) runs in betting-azurestorm.ts (compiled permanent shield removed)", patch: { shield: [] } },
    "327_02": { note: "风符·守: cast Wind Shields, passive (action-end shield, damage reduction, L3/L4/L5) run in betting-azurestorm.ts (compiled permanent shield removed)", patch: { shield: [] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  target,
  install,
};
