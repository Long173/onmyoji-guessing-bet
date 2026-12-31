// compile/betting-azurestorm.ts — 苍风一目连 (SP 327, Global "Azurestorm Ichimokuren") at max skill level. MAX (betting) mode only.
// Version: the NOVEMBER 2026 REWORK (live in China 2026-12-09; user decision 2026-12-31: the next betting round runs on it).
//
// Sources, in order: official live patch notes of 2026-12-08 + official hero database; biligame wiki text of 2026-12 (same text);
// guidemyoji test-server notes of 2026-11-03, 11-10 and 11-24 (the later one wins); for what they leave alone the KB
// (327_01..03, tips_3271 风盾, tips_11 唯一效果, tips_27 可行动状态, KB AI row 327 + duel note "一直二技能直到所有友方有盾后放三"). data/kb and vdlonmyoji still hold the OLD text (ATK-based shields).
//   风盾 Wind Shield · not dispellable, absorption based on HIS max HP. Stackable: a new one on a bearer that already has one adds its
//        amount, the total never above 60% of his initial HP (= max HP at battle start). 3 of the bearer's turns
//        (4 when granted in the bearer's own turn), restarted by every grant. +10 SPD to him per bearer. Nothing happens when one is lost.
//   风符·灭 Wind Sigil: Annihilate (327_01) · 100% ATK (L5, compiled), then a 12% max HP Wind Shield on the lowest-HP-ratio ally
//        without one (himself included, no longer first; everybody has one ⇒ nothing).
//   风符·守 Wind Sigil: Guard (327_02, 2 onibi) · [Cast] 25% (L2) max HP on the ally target, 9% (L3) on every other ally.
//        [Passive, unique per side, sealed by passive suppression] at the end of any unit's turn, if he can act and an ally (himself
//        included) is below 40% HP, he releases the whole skill for free on the lowest one; cooldown 2 (L5) of his turns.
//        L4: when another ally gains any shield, he gains a Wind Shield of 50% of the amount gained.
//   风止·苍龙坠 Windstill: Azure Dragon's Fall (327_03, 3 onibi) · 20% (L2) of his max HP to every enemy, then one 20% hit on a random
//        enemy per allied Wind Shield, −20 points per earlier random hit on the same target; every hit capped at 750% initial ATK.
//        After the damage: L3 every ally with a Wind Shield gains 9% max HP more, L4 heals 35% of its remaining absorption, L5 Guard's
//        cooldown −1.
//   AI (KB + duel note, hand-written) · every living ally has a Wind Shield ⇒ 风止·苍龙坠 (affordable) else basic;
//        otherwise 风符·守 (affordable) else basic.
// Gone with the rework: ATK-based amounts and the 600% ATK cap, 15 SPD, +12% bar on a lost shield, 5% less damage per shielded ally,
//   the crit overflow line (old L5), the duration / 72% reset of 风止·苍龙坠. The test-server L5 "10% less damage per allied Wind Shield,
//   max 50%" (11-03) was replaced by "cooldown −1" (11-24 and the live text).
// Readings (unverified, listed in the coverage note):
//   · Amounts add up: only the English 11-10 / 11-24 notes say "can be stacked", the live text just gives the 60% cap; the L3 of 风止·苍龙坠
//     (9% to allies that already have one) would do next to nothing otherwise.
//   · Stacked = ONE Wind Shield per unit (one absorption pool, one duration, +10 SPD and one Dragon's Fall hit per bearer).
//   · "任意回合结束时" (live text) = a real turn of any unit; guidemyoji still says "each action" (counters would then count too).
//   · The free release is not a cast (no onibi, no "casts a skill" reaction). L4 counts what was really gained (after the cap).
//   · 750% initial ATK (panel ATK) caps the 20% max HP before the −20% steps, on the AoE hit too. The −20% counts the random hits only
//     (the AoE hit is not a repeat); the hits can crit.
//   · The cap uses his max HP at the start of the battle, the amounts and the damage his current max HP.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import { healTarget } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler,
  untargetableInBetting, setStackedStatus, isControlDef, PERSIST,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { randomHitTarget } from "./betting-random-hit.ts";

export const AZURE = Object.freeze({
  basicShield: 0.12, guardMain: 0.25, guardOthers: 0.09, shieldCap: 0.6, windTurns: 3, spdPer: 10,
  lowHp: 0.4, cooldown: 2, l4Share: 0.5,
  ultRatio: 0.2, ultCapAtk: 7.5, repeatStep: 0.2, ultShield: 0.09, ultHeal: 0.35, ultCooldown: 1,
});
export const WIND_ID = "327_wind";
const SPD_ID = "327_wind_spd";
const GUARD = "风符·守";
const DRAGON = "风止·苍龙坠";
/** The Wind Shield countdown runs before every other TURN_END rule: a shield released at that turn end keeps its 3 turns. */
const WIND_TICK_PRIORITY = 10;

const windDef = () => markDef({ id: WIND_ID, name: "风盾", category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  dispellable: false, removable: false, desc: "【增益、印记】苍风一目连创造的护盾，吸收伤害，可叠加（不超过其初始生命60%），无法驱散。" }, StatusBook);
const spdDef = () => markDef({ id: SPD_ID, name: "风盾·速度", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: false, removable: false, desc: "每个存在的风盾使施加者增加10点速度。" }, StatusBook);

export const isAzurestorm = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "327_02") && !!skillById(e, "327_03");
const alliesOf = (battle: any, e: Entity): Entity[] => (battle.teams[e.teamId].members as Entity[]).filter(m => m.alive && !isSummonUnit(m));
const foesOf = (battle: any, e: Entity): Entity[] => (battle.enemiesOf(e.teamId) as Entity[]).filter(v => v.alive && !untargetableInBetting(v));
const ratioOf = (v: Entity): number => (v.maxHp > 0 ? v.hp / v.maxHp : 1);
const lowest = (pool: Entity[]): Entity | null => (pool.length ? pool.reduce((a, b) => (ratioOf(b) < ratioOf(a) ? b : a)) : null);
const canAct = (e: Entity): boolean => e.alive && !isActionPrevented(e.statusDefs()) && !e.statuses.some(s => isControlDef(s.def));

// ───────────────────────── Wind Shield bookkeeping ─────────────────────────

interface Wind { src: Entity; bearer: Entity; shield: any; turns: number; skipOwn: boolean }
const WINDS = new WeakMap<object, Map<number, Wind>>();
const windsOf = (battle: any): Map<number, Wind> => { let m = WINDS.get(battle); if (!m) { m = new Map(); WINDS.set(battle, m); } return m; };
/** Max HP at the start of the battle (60% cap) per Azurestorm. */
const INIT_HP = new WeakMap<Entity, number>();
/** Cooldown of the free 风符·守 per Azurestorm (his turns left). */
const COOLDOWN = new WeakMap<Entity, number>();
export const guardCooldown = (a: Entity): number => COOLDOWN.get(a) ?? 0;
const coolDown = (a: Entity, n: number): void => { COOLDOWN.set(a, Math.max(0, guardCooldown(a) - n)); };

const live = (w: Wind | undefined): w is Wind => !!w && !w.shield.broken && w.shield.value > 0 && w.bearer.alive;
/** The live Wind Shield record of `e` (null if none). */
export function windOf(battle: any, e: Entity): Wind | null { const w = windsOf(battle).get(e.id); return live(w) ? w : null; }
export const windCount = (battle: any, src: Entity): number => [...windsOf(battle).values()].filter(w => live(w) && w.src.id === src.id).length;
const capOf = (src: Entity): number => (INIT_HP.get(src) ?? src.maxHp) * AZURE.shieldCap;

function updateSpeed(battle: any, src: Entity): void {
  if (!src.alive) return;
  setStackedStatus(src, spdDef(), windCount(battle, src), 99, src.id, [{ prop: "spd", value: AZURE.spdPer, mode: "FIXED" }]);
}

function removeMark(w: Wind): void { for (const st of [...w.bearer.statuses]) if (st.def.id === WIND_ID) w.bearer.expireStatus(st); }

/** A Wind Shield is gone (broken / expired / bearer dead): mark off, SPD recount. */
function lose(battle: any, w: Wind): void {
  const map = windsOf(battle);
  if (map.get(w.bearer.id) !== w) return;
  map.delete(w.bearer.id);
  if (!w.shield.broken) { w.shield.broken = true; battle.trace.push({ t: "SHIELD_EXPIRE", id: w.bearer.id, shield: w.shield.id, remaining: GameMath.display(w.shield.value) }); }
  removeMark(w);
  updateSpeed(battle, w.src);
}

/** Detects Wind Shields broken by damage (or otherwise) since the last check. */
function sweep(battle: any): void {
  for (const w of [...windsOf(battle).values()]) if (!live(w)) lose(battle, w);
}

/**
 * Grants a Wind Shield: the amount is added to the one the bearer has (total ≤ 60% of the caster's initial max HP) and the duration
 * restarts. The kernel shield is replaced by one that holds the sum, created with the added amount only: SHIELD_CREATE listeners read that.
 */
export function grantWind(battle: any, src: Entity, dst: Entity, value: number, skill: string, reason: string): void {
  if (!dst?.alive || !(value > 0)) return;
  const old = windOf(battle, dst);
  const held = old ? Number(old.shield.value) : 0;
  const added = Math.min(value, capOf(src) - held);
  const skipOwn = inOwnTurn(battle, dst);
  if (old && !(added > 0)) {
    windsOf(battle).set(dst.id, { ...old, turns: AZURE.windTurns, skipOwn });
    battle.trace.push({ t: "SHIELD_REFRESH", src: src.id, dst: dst.id, shield: old.shield.id, kept: GameMath.display(held), offered: GameMath.display(value), skill, reason, duration: AZURE.windTurns });
    return;
  }
  const shield: any = dst.addShield({ value: added, sourceId: src.id, dispellable: false, tag: "327w" });
  if (old) { old.shield.broken = true; shield.value += held; }
  battle.trace.push({ t: "SHIELD_APPLY", src: src.id, dst: dst.id, value: GameMath.display(added), base: "maxHp", total: GameMath.display(shield.value), skill, reason, duration: AZURE.windTurns, capped: added < value });
  if (!dst.statuses.some(s => s.def.id === WIND_ID)) {
    dst.addStatus(windDef(), src.id, 1, PERSIST, [], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: src.id, dst: dst.id, status: WIND_ID, name: "风盾", category: StatusCategory.BUFF_MARK, duration: AZURE.windTurns, ref: "tips_3271", known: true, skill });
  }
  windsOf(battle).set(dst.id, { src, bearer: dst, shield, turns: AZURE.windTurns, skipOwn });
  if (old && old.src.id !== src.id) updateSpeed(battle, old.src);
  updateSpeed(battle, src);
}

/** End of `a`'s turn: its Wind Shield counts down (not in the turn it was granted in). */
function windTurnEnd(battle: any, a: Entity | undefined): void {
  sweep(battle);
  const w = a ? windOf(battle, a) : null;
  if (!w) return;
  if (w.skipOwn) { windsOf(battle).set(w.bearer.id, { ...w, skipOwn: false }); return; }
  if (w.turns <= 1) { lose(battle, w); return; }
  windsOf(battle).set(w.bearer.id, { ...w, turns: w.turns - 1 });
}

/** Wind Shield rules that belong to the shield itself (one global set per battle, not sealed, run after his death). */
function installGlobal(battle: any): void {
  installTurnTracker(battle);
  if (!battle.bus.hasHandler("betting:327:wind-turn")) {
    battle.bus.register({ id: "betting:327:wind-turn", ownerId: 0, code: EV.TURN_END, range: "ALL", priority: WIND_TICK_PRIORITY, passive: false,
      fn: async (ctx: any) => { windTurnEnd(battle, ctx?.actor); } });
  }
  ensureGlobalHandler(battle, "betting:327:wind-sweep-dmg", EV.AFTER_DAMAGE, () => sweep(battle));
  ensureGlobalHandler(battle, "betting:327:wind-sweep-act", EV.ACTION_END, () => sweep(battle));
}

// ───────────────────────── skills ─────────────────────────

/** 风符·灭: 12% on the lowest-HP-ratio ally without a Wind Shield (himself included). */
function annihilateShield(battle: any, self: Entity, skill: string): void {
  const t = lowest(alliesOf(battle, self).filter(m => !windOf(battle, m)));
  if (t) grantWind(battle, self, t, self.maxHp * AZURE.basicShield, skill, "风符·灭");
}

const guardTarget = (pool: Entity[], battle: any): Entity | null => lowest(pool.filter(m => !windOf(battle, m))) ?? lowest(pool);

/** 风符·守 (cast or released by the passive): 25% on the target, 9% on every other ally. */
function guardShields(battle: any, self: Entity, target: Entity | null | undefined, skill: string): void {
  const pool = alliesOf(battle, self);
  const t = target && target.alive && target.teamId === self.teamId ? target : guardTarget(pool, battle);
  if (t) grantWind(battle, self, t, self.maxHp * AZURE.guardMain, skill, "风符·守·目标");
  for (const m of pool) if (m !== t) grantWind(battle, self, m, self.maxHp * AZURE.guardOthers, skill, "风符·守·其余友方");
}

async function strike(battle: any, self: Entity, v: Entity, mul: number, tag: string): Promise<void> {
  const base = Math.min(self.maxHp * AZURE.ultRatio, Number(self.base.atk ?? 0) * AZURE.ultCapAtk) * mul;
  await battle.withinResolution({ id: "HIT:" + tag, type: "HIT" }, async () => {
    await battle.damage(self, v, base, DamageType.NORMAL, 1, null);
  });
}

/** 风止·苍龙坠: AoE, then one random hit per allied Wind Shield (−20 points per repeat on a target). */
async function dragonFall(battle: any, self: Entity, hurt: Entity[], name: string): Promise<void> {
  for (const v of foesOf(battle, self)) {
    if (!self.alive) return;
    if (!v.alive) continue;
    if (!hurt.includes(v)) hurt.push(v);
    await strike(battle, self, v, 1, name + "#1");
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
    if (mul > 0) await strike(battle, self, v, mul, name + "#wind" + (k + 1));
  }
}

/** 风止·苍龙坠 after the damage: L3 shields, L4 heals (the L3 amount included), L5 cooldown of 风符·守. */
async function dragonAfter(battle: any, self: Entity, skill: string): Promise<void> {
  if (!self.alive) return;
  const bearers = alliesOf(battle, self).filter(m => !!windOf(battle, m));
  for (const m of bearers) grantWind(battle, self, m, self.maxHp * AZURE.ultShield, skill, "L3：拥有风盾的友方");
  for (const m of bearers) {
    const w = windOf(battle, m);
    if (w) await healTarget(battle, self, m, w.shield.value * AZURE.ultHeal);
  }
  coolDown(self, AZURE.ultCooldown);
}

// ───────────────────────── kit hooks ─────────────────────────

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "327_03") return null;
  return { kind: "AZURE_DRAGON_FALL", run: async (battle, self, hurt) => (isAzurestorm(self) ? dragonFall(battle, self, hurt, x.name ?? DRAGON) : undefined) };
}

async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || !isAzurestorm(self)) return false;
  if (x?.id === "327_01") { annihilateShield(battle, self, x.name ?? "风符·灭"); return true; }
  if (x?.id === "327_02") { guardShields(battle, self, target, x.name ?? GUARD); return true; }
  if (x?.id === "327_03") { await dragonAfter(battle, self, x.name ?? DRAGON); return true; }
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

/** Passive of 风符·守 (unique per side): free release at a turn end, L4. The cooldown is counted first, sealed or not. */
function installPassive(battle: any, a: Entity): void {
  const id = (code: string): string => "betting:327:" + code + ":" + a.id;
  registerOwnerHandler(battle, id("cooldown"), a.id, EV.TURN_END, (ctx: any) => { if (ctx?.actor?.id === a.id) coolDown(a, 1); }, "SELF", { passive: false });
  registerOwnerHandler(battle, id("release"), a.id, EV.TURN_END, (ctx: any) => {
    if (guardCooldown(a) > 0 || !canAct(a)) return;
    const t = lowest(alliesOf(battle, a).filter(m => ratioOf(m) < AZURE.lowHp));
    if (!t) return;
    battle.trace.push({ t: "SUBCAST", actor: a.id, ref: "327_02", skill: GUARD, target: t.id, free: true, after: ctx?.actor?.id ?? null, clause: "回合结束时，友方生命比例低于40%：对其施放1次『风符·守』（冷却2回合）" });
    COOLDOWN.set(a, AZURE.cooldown);
    guardShields(battle, a, t, GUARD);
  }, "ALL");
  registerOwnerHandler(battle, id("l4"), a.id, EV.SHIELD_CREATE, (ctx: any) => {
    const e: Entity | undefined = ctx?.entity;
    if (!e || e.id === a.id || e.teamId !== a.teamId || !e.alive || !(Number(ctx.value) > 0)) return;   // his own shields never count: no loop
    grantWind(battle, a, a, Number(ctx.value) * AZURE.l4Share, GUARD, "L4：友方获得护盾");
  }, "ALL");
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isAzurestorm);
  if (!units.length) return out;
  windDef(); spdDef();
  installGlobal(battle);
  const sides = new Set<number>();
  for (const a of units) {
    if (!INIT_HP.has(a)) INIT_HP.set(a, a.maxHp);
    const unique = !sides.has(a.teamId);
    sides.add(a.teamId);
    if (unique) installPassive(battle, a);
    out.push({ entityId: a.id, mechanic: "风盾 (stacks to 60% of his max HP, 3 bearer turns, +10 SPD each) · 风符·灭 12% on the lowest ally without one · 风符·守 25% / 9% others"
      + (unique ? " + passive (turn end: free release on an ally <40%, cd 2; L4 50% self shield)" : " (passive: not unique)")
      + " · 风止·苍龙坠 20% max HP AoE + 20% per Wind Shield (−20%/repeat, ≤750% ATK each), L3 +9%, L4 heal 35%, L5 cd −1 · KB AI hand-written" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "327_01": { note: "风符·灭: the Wind Shield (lowest-HP ally without one) runs in betting-azurestorm.ts (compiled permanent shield removed)", patch: { shield: [] } },
    "327_02": { note: "风符·守: Wind Shields and the passive (free release at a turn end, L4, L5) run in betting-azurestorm.ts (compiled permanent shield removed)", patch: { shield: [] } },
    "327_03": { note: "风止·苍龙坠: November 2026 rework, 20% of his max HP (compiled: 174% ATK); the hits run in betting-azurestorm.ts",
      patch: { damage: [{ ratio: 16, type: "NORMAL", base: "maxHp", ratioMax: AZURE.ultRatio * 100 }] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  target,
  install,
};
