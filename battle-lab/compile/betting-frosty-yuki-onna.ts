// compile/betting-frosty-yuki-onna.ts — 蝉冰雪女 (SP 362, Global "Frosty Yuki Onna") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 362_01..362_03 (+ upgrade lines), buff_3621_1 冰花 (Ice Flower), buff_3622_1 蝉翼
// (Cicada Wing), tips_3621 霜冻 (Frostbite), tips_11 唯一生效 (Effective Exclusively), tips_20 恢复 (Recovery);
// data/kb/en-text.json (Global: Jade Echo / Breath / Eternal Winter); KB AI row 362 ("鬼火不足且被缴械 → 2技能",
// "否则 → 3技能"; duel note "不会主动放复活"). The replacement skill 春告 Herald of Spring is absent from the KB: its
// effect comes from the Vietnamese translation onmyojicltl.wordpress.com/2024/03/18/ky-nang-thien-bang-tuyet-nu/
// (read 2026-12-10). Before this module the compiled kit hit for 450% ATK (text: DEF), had no Cicada Wing shield, a
// 1-turn source-turn Frostbite, no DEF aura / Ice Flowers / condensed form / revive, and 息吹 pulled every ally 1%.
//   玉响 Jade Echo (362_01) · 125% ATK (compiled, kept).
//   息吹 Breath (362_02, 0 onibi) · passive, Effective Exclusively (one per side), sealed by passive suppression:
//        · every ally +30% DEF;
//        · after the turn of any non-summon ally or enemy ends she forms 1 Ice Flower (L5: her own turn gives 3);
//          while she is not Unable to Take Actions, every 6 flowers trigger Extreme Cold: 450% DEF indirect damage to
//          every unit except herself (allies and enemies), no passive triggered (L2 +50% on Frostbitten enemies,
//          L4 −30% on allies);
//        · an ally shikigami other than her that dies becomes condensed (it stays dead); L3 +50 SPD per condensed ally.
//        [Cast] only with a condensed ally: revives every condensed ally at 100% max HP (Recovery), +100% action bar to
//        the selected one, then the skill becomes 春告 Herald of Spring: every ally +20% damage dealt and +20 SPD
//        (Effective Exclusively, passive).
//   永冬 Eternal Winter (362_03, 3 onibi) · 450% DEF damage to the target and Frostbite (Unable to Take Actions until
//        her next turn starts; cannot be dispelled / removed; L2 also locks the action bar); she gains Cicada Wing
//        (shield, cannot be dispelled, gone before her next turn starts; L3 585% of initial DEF); losing the Wing ends
//        the Frostbite. Cannot be cast while an enemy is Frostbitten. L4 +100% Crit RES while the Wing exists;
//        L5 Upper Hand: Cicada Wing at battle start.
//   AI (KB, hand-written) · Eternal Winter when castable; else Breath only when disarmed and a condensed ally exists
//        ("鬼火不足且被缴械"); else Jade Echo. Targets: compiled KB rules (Jade Echo: HP < 20% first; Eternal Winter:
//        highest ATK).
// Readings (unverified, listed in the coverage note):
//   · L5 "after her own turn ends she gains 3 Ice Flowers" replaces the 1 flower of her own turn (3 total, not 4).
//   · Flowers keep stacking while she is Unable to Take Actions; Extreme Cold fires at the next flower formed once
//     she is free (6 consumed per burst). Her own condensed form still applies to allies killed by Extreme Cold.
//   · "Initial DEF" (L3 shield) = her base DEF without buffs (the +30% Breath aura excluded).
//   · The revive's selected ally = the cast target if condensed, else the condensed ally with the highest ATK.
//   · Herald of Spring replaces the whole of Breath: the DEF aura, Ice Flowers / Extreme Cold and the condensed form
//     stop after the revive.
//   · Frostbite is contested like other enemy debuffs (no chance written); the Wing is gained either way.
// Engine note: 息吹 has no damage slot, so its cast runs in afterCast with the target captured by an execute wrapper
// (same pattern as betting-kinnara.ts / betting-koi.ts).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, shiftBar, applyContested, ensureGlobalHandler, registerOwnerHandler,
  setStackedStatus, stacksOn, noteValue, setNote, passiveSuppressed, untargetableInBetting, atkForTargeting, PERSIST, isVictim
} from "./betting-shared.ts";

export const FROSTY = Object.freeze({
  ultRatio: 4.5, defAura: 0.3, flowerPerTurn: 1, flowerOwnTurn: 3, flowerBurst: 6, flowerCap: 99,
  coldRatio: 4.5, coldVsFrost: 1.5, coldVsAlly: 0.7, spdPerCondensed: 50,
  wingRatio: 5.85, wingCritRes: 1, heraldDmg: 0.2, heraldSpd: 20, reviveHp: 1, reviveBar: 1,
});

export const FLOWER_ID = "362_flower", WING_ID = "362_wing", FROST_ID = "362_frostbite";
export const DEF_AURA_ID = "362_def", L3_SPD_ID = "362_spd", HERALD_ID = "362_herald";
const N_COND = "362:condensed=", N_HERALD = "362:herald=", N_SHIELD = "362:wing-shield=";

const flowerDef = () => markDef({ id: FLOWER_ID, name: "冰花", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】冰花（buff_3621_1）：若未处于无法动作，每叠加6朵，激发极寒之气，对自身外的友方和敌方目标造成防御450%的不触发被动的间接伤害。" }, StatusBook);
const wingDef = () => markDef({ id: WING_ID, name: "蝉翼", category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】蝉翼（buff_3622_1）：护盾（初始防御585%），不可驱散，蝉冰雪女回合开始前消失；存在时暴击抵抗+100%；失去时结束霜冻。" }, StatusBook);
const frostDef = () => markDef({ id: FROST_ID, name: "霜冻", category: StatusCategory.DEBUFF_STATE, preventsAction: true,
  locksTimeline: true, dispellable: false, removable: false,
  desc: "【控制】霜冻（tips_3621）：直至蝉冰雪女下个回合开始前无法动作，行动条位置锁定（永冬L2）。无法被反弹、驱散和解除。" }, StatusBook);
const defAuraDef = () => markDef({ id: DEF_AURA_ID, name: "息吹·防御", category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】息吹：友方全体防御提升30%（唯一生效）。" }, StatusBook);
const l3SpdDef = () => markDef({ id: L3_SPD_ID, name: "息吹·速度", category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】息吹L3：每有1个凝结形态的友方，速度增加50点。" }, StatusBook);
const heraldDef = () => markDef({ id: HERALD_ID, name: "春告", category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】春告：友方全体伤害提升20%，速度提升20点（唯一生效）。" }, StatusBook);

export const isFrostyYuki = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "362_02") && !!skillById(e, "362_03");
const teamOf = (battle: any, teamId: number): Entity[] => battle.teams[teamId].members as Entity[];
const turnAction = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";

/** Effective Exclusively: the first living Frosty Yuki Onna of the side carries Breath / Herald of Spring. */
export const holderOf = (battle: any, teamId: number): Entity | null => teamOf(battle, teamId).find(e => e.alive && isFrostyYuki(e)) ?? null;
export const heraldOf = (k: Entity): boolean => noteValue(k, N_HERALD) !== null;
/** Breath's passive lines run: she carries the skill, it is not replaced and not sealed. */
export const breathActive = (battle: any, k: Entity): boolean =>
  k.alive && holderOf(battle, k.teamId)?.id === k.id && !heraldOf(k) && !passiveSuppressed(k);
export const flowersOf = (k: Entity): number => stacksOn(k, FLOWER_ID, k.id);
export const wingOf = (k: Entity): boolean => k.statuses.some(s => s.def.id === WING_ID);

// ───────────────────────── condensed allies ─────────────────────────

const condensedIds = (k: Entity): number[] => (noteValue(k, N_COND) ?? "").split(",").filter(Boolean).map(Number);
/** Condensed allies still dead (a unit revived by anything else is no longer condensed). */
export const condensedOf = (battle: any, k: Entity): Entity[] =>
  condensedIds(k).map(id => teamOf(battle, k.teamId).find(e => e.id === id)).filter((e): e is Entity => !!e && !e.alive);

function syncL3Speed(battle: any, k: Entity): void {
  const n = breathActive(battle, k) ? condensedOf(battle, k).length : 0;
  if (n === stacksOn(k, L3_SPD_ID, k.id)) return;
  setStackedStatus(k, l3SpdDef(), n, 5, k.id, [{ prop: "spd", value: FROSTY.spdPerCondensed, mode: "FIXED" }]);
  battle.trace.push({ t: "STACKS", id: k.id, status: L3_SPD_ID, name: "息吹·速度", stacks: n, skill: "息吹", note: "L3: +" + n * FROSTY.spdPerCondensed + " SPD" });
}

function onAllyDeath(battle: any, k: Entity, t: Entity | undefined): void {
  if (!t || t.id === k.id || t.teamId !== k.teamId || isSummonUnit(t) || t.alive || !breathActive(battle, k)) return;
  if (condensedIds(k).includes(t.id)) return;
  setNote(k, N_COND, [...condensedIds(k), t.id].join(","));
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "息吹", target: t.id, effect: "友方式神受到致命伤害 → 凝结形态（视为已经阵亡）" });
  syncL3Speed(battle, k);
}

// ───────────────────────── auras (DEF +30% / Herald of Spring) ─────────────────────────

function setAura(battle: any, src: Entity, e: Entity, def: any, effects: Array<{ prop: string; value: number; mode: "FIXED" | "ADD_RATE" }>, on: boolean): void {
  const st = e.statuses.find(s => s.def.id === def.id);
  if (on && st && st.sourceId === src.id) return;
  if (st) e.expireStatus(st);
  if (!on) return;
  const a = e.addStatus(def, src.id, 1, PERSIST, effects, 1);
  battle.trace.push({ t: "STATUS_APPLY", src: src.id, dst: e.id, status: def.id, name: def.name, category: def.category, duration: PERSIST, ref: def.id, known: true, tag: (a as any)?.tag ?? null, skill: def.name });
}

/** Rebuilds both side auras from the current holder (alive, not sealed, Breath or Herald). */
export function syncAuras(battle: any): void {
  for (const teamId of [0, 1]) {
    const members = teamOf(battle, teamId);
    if (!members.some(isFrostyYuki)) continue;
    const k = holderOf(battle, teamId);
    const live = !!k && !passiveSuppressed(k);
    const breath = live && !heraldOf(k!), herald = live && heraldOf(k!);
    for (const e of members) {
      if (!e.alive) continue;
      setAura(battle, k ?? e, e, defAuraDef(), [{ prop: "def", value: FROSTY.defAura, mode: "ADD_RATE" }], breath);
      setAura(battle, k ?? e, e, heraldDef(), [{ prop: "dmgDealtB", value: FROSTY.heraldDmg, mode: "FIXED" }, { prop: "spd", value: FROSTY.heraldSpd, mode: "FIXED" }], herald);
    }
    if (k) syncL3Speed(battle, k);
  }
}

// ───────────────────────── Ice Flowers / Extreme Cold ─────────────────────────

/** Runs `fn` with every unit's passives suppressed except `k`'s own (不触发被动). */
async function withPassivesSuppressed<T>(battle: any, k: Entity, fn: () => Promise<T>): Promise<T> {
  const bus = battle.bus;
  const prev = bus.suppressProvider;
  bus.suppressProvider = (id: number) => {
    const base = prev?.(id) ?? { passive: false, soul: false };
    return id === k.id || id === 0 ? base : { passive: true, soul: base.soul };
  };
  try { return await fn(); } finally { bus.suppressProvider = prev; }
}

export async function extremeCold(battle: any, k: Entity): Promise<void> {
  const victims = (battle.allEntities() as Entity[]).filter(e => e.alive && e.id !== k.id);
  battle.trace.push({ t: "SUBCAST", actor: k.id, ref: "buff_3621_1", skill: "极寒之气", target: null, clause: "每叠加6朵冰花，激发极寒之气" });
  await withPassivesSuppressed(battle, k, async () => {
    for (const v of victims) {
      if (!v.alive || !k.alive) continue;
      const mult = v.teamId === k.teamId ? FROSTY.coldVsAlly : (v.hasStatus(FROST_ID) ? FROSTY.coldVsFrost : 1);
      await battle.withinResolution({ id: "HIT:极寒之气#" + v.id, type: "HIT" }, async () => {
        await battle.damage(k, v, k.prop("def") * FROSTY.coldRatio * mult, DamageType.INDIRECT, 1, null);
      });
    }
  });
}

export async function addFlowers(battle: any, k: Entity, n: number, reason: string): Promise<void> {
  const total = setStackedStatus(k, flowerDef(), flowersOf(k) + n, FROSTY.flowerCap, k.id, []);
  battle.trace.push({ t: "STACKS", id: k.id, status: FLOWER_ID, name: "冰花", stacks: total, skill: "息吹", note: reason });
  while (k.alive && flowersOf(k) >= FROSTY.flowerBurst && !isActionPrevented(k.statusDefs())) {
    const left = setStackedStatus(k, flowerDef(), flowersOf(k) - FROSTY.flowerBurst, FROSTY.flowerCap, k.id, []);
    battle.trace.push({ t: "STACKS_CONSUMED", id: k.id, status: FLOWER_ID, name: "冰花", from: left + FROSTY.flowerBurst, to: left, reason: "EXTREME_COLD", skill: "息吹" });
    await extremeCold(battle, k);
  }
}

// ───────────────────────── Cicada Wing / Frostbite ─────────────────────────

export const frostbittenBy = (battle: any, k: Entity): Entity[] =>
  (battle.enemiesOf(k.teamId) as Entity[]).filter(v => v.statuses.some(s => s.def.id === FROST_ID && s.sourceId === k.id));
const enemyFrostbitten = (battle: any, k: Entity): boolean =>
  (battle.enemiesOf(k.teamId) as Entity[]).some(v => v.alive && v.hasStatus(FROST_ID));
const wingShield = (k: Entity): any => (k.shields ?? []).find((sh: any) => sh.id === noteValue(k, N_SHIELD));

/** Removes the Wing (shield and mark) and ends every Frostbite she inflicted. */
export function loseWing(battle: any, k: Entity, reason: string): void {
  for (const st of k.statuses.filter(s => s.def.id === WING_ID)) {
    k.expireStatus(st);
    battle.trace.push({ t: "STATUS_EXPIRE", id: k.id, status: WING_ID, name: "蝉翼", reason });
  }
  const sh = wingShield(k);
  if (sh && !sh.broken) { sh.broken = true; battle.trace.push({ t: "SHIELD_EXPIRE", id: k.id, shield: sh.id, remaining: GameMath.display(sh.value) }); }
  setNote(k, N_SHIELD, null);
  for (const v of frostbittenBy(battle, k)) {
    for (const st of v.statuses.filter(s => s.def.id === FROST_ID && s.sourceId === k.id)) v.expireStatus(st);
    battle.trace.push({ t: "STATUS_EXPIRE", id: v.id, status: FROST_ID, name: "霜冻", reason: "ENDED_ON_LOSE:" + reason });
  }
}

export function gainWing(battle: any, k: Entity, reason: string): void {
  if (wingOf(k)) {   // a fresh Wing replaces the old one without ending anything
    for (const st of k.statuses.filter(s => s.def.id === WING_ID)) k.expireStatus(st);
    const old = wingShield(k);
    if (old) old.broken = true;
  }
  const initDef = Number(k.base?.def ?? k.prop("def"));
  const value = initDef * FROSTY.wingRatio;
  const n = Number(noteValue(k, "362:wing-n=") ?? 0) + 1;
  setNote(k, "362:wing-n=", n);
  const sh: any = k.addShield({ value, sourceId: k.id, dispellable: false, id: "sh_362wing_" + k.id + "_" + n });
  setNote(k, N_SHIELD, sh.id);
  const a = k.addStatus(wingDef(), k.id, 1, PERSIST, [{ prop: "critRes", value: FROSTY.wingCritRes, mode: "FIXED" }], 1);
  battle.trace.push({ t: "SHIELD_APPLY", src: k.id, dst: k.id, value: GameMath.display(value), base: "def", ratio: FROSTY.wingRatio, skill: "永冬", reason, duration: null });
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: k.id, status: WING_ID, name: "蝉翼", category: StatusCategory.BUFF_MARK, duration: PERSIST, ref: "buff_3622_1", known: true, tag: (a as any)?.tag ?? null, skill: "永冬", reason });
}

/** Eternal Winter: 450% DEF, Frostbite, Cicada Wing. */
function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "362_03") return null;
  return { kind: "FROSTY_ETERNAL_WINTER", run: async (battle, k, hurt, primary) => {
    if (!isFrostyYuki(k)) return;
    const foes = (battle.enemiesOf(k.teamId) as Entity[]).filter(v => v.alive && !untargetableInBetting(v));
    const v = primary && primary.alive && isVictim(k, primary) ? primary : foes[0];
    if (v) {
      if (!hurt.includes(v)) hurt.push(v);
      await battle.withinResolution({ id: "HIT:" + (x.name ?? "永冬") + "#1", type: "HIT" }, async () => {
        await battle.damage(k, v, k.prop("def") * FROSTY.ultRatio, DamageType.NORMAL, 1, null);
      });
      if (v.alive && k.alive) {
        for (const st of v.statuses.filter(s => s.def.id === FROST_ID)) v.expireStatus(st);
        await applyContested(battle, k, v, frostDef(), null, PERSIST, [], { skill: "永冬", ref: "tips_3621" });
      }
    }
    if (k.alive) gainWing(battle, k, "永冬");
  } };
}

// ───────────────────────── Breath cast (revive → Herald of Spring) ─────────────────────────

const BREATH_TARGET = new WeakMap<Entity, Entity>();
function wrapBreath(k: Entity): void {
  const sk = skillById(k, "362_02");
  if (!sk || sk.__frostyYuki || typeof sk.execute !== "function") return;
  Object.defineProperty(sk, "__frostyYuki", { value: true, enumerable: false });
  const orig = sk.execute;
  sk.execute = async (b: any, self: Entity, tgt: Entity, ctx?: any, opts?: any) => {
    if (tgt) BREATH_TARGET.set(self, tgt);
    try { return await orig(b, self, tgt, ctx, opts); } finally { BREATH_TARGET.delete(self); }
  };
}

/** Revives every condensed ally (100% max HP), +100% bar to the selected one, then Breath becomes Herald of Spring. */
export async function castBreath(battle: any, k: Entity, picked: Entity | undefined): Promise<number> {
  const cond = condensedOf(battle, k);
  if (heraldOf(k) || !cond.length) return 0;
  const sel = picked && cond.includes(picked) ? picked : [...cond].sort((a, b) => atkForTargeting(b) - atkForTargeting(a))[0];
  battle.trace.push({ t: "SUBCAST", actor: k.id, ref: "362_02", skill: "息吹", target: sel.id, clause: "复活所有凝结形态的友方式神" });
  let n = 0;
  for (const e of cond) if (await battle.revive(e, e.maxHp * FROSTY.reviveHp)) n++;
  if (sel.alive) shiftBar(battle, sel, FROSTY.reviveBar, "息吹");
  setNote(k, N_COND, null);
  setNote(k, N_HERALD, 1);
  for (const st of k.statuses.filter(s => s.def.id === FLOWER_ID || s.def.id === L3_SPD_ID)) k.expireStatus(st);
  battle.trace.push({ t: "SKILL_REPLACE", actor: k.id, from: "息吹", to: "春告", effect: "友方全体伤害提升20%，速度提升20点（唯一生效）" });
  syncAuras(battle);
  return n;
}

async function afterCast(battle: any, k: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || x?.id !== "362_02" || !isFrostyYuki(k)) return false;
  if (k.alive) await castBreath(battle, k, BREATH_TARGET.get(k));
  return true;
}

// ───────────────────────── AI ─────────────────────────

/** Breath: only with a condensed ally and before the replacement. Eternal Winter: no enemy Frostbitten. */
function gate(battle: any, k: Entity, sk: any): string | null {
  if (!bettingActive() || !isFrostyYuki(k)) return null;
  const id = sk?.ir?.id;
  if (id === "362_02") {
    if (heraldOf(k)) return "REPLACED_BY_HERALD_OF_SPRING";
    return condensedOf(battle, k).length ? null : "NO_CONDENSED_ALLY";
  }
  if (id === "362_03") return enemyFrostbitten(battle, k) ? "ENEMY_FROSTBITTEN" : null;
  return null;
}

/** KB AI row 362 (hand-written): Eternal Winter; disarmed and onibi-short ⇒ Breath (revive); else Jade Echo. */
function ruleSkill(battle: any, k: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isFrostyYuki(k)) return null;
  const basic = skillById(k, "362_01"), breath = skillById(k, "362_02"), ult = skillById(k, "362_03");
  const can = (sk: any) => !!sk && !gate(battle, k, sk) && (!(costOf(sk) > 0) || battle.teams[k.teamId].orbs.canPay(costOf(sk)));
  if (can(ult)) return { skill: ult, rule: "蝉冰雪女: 否则 → 永冬 (KB AI)" };
  if (k.hasStatus("disarm") && can(breath)) return { skill: breath, rule: "蝉冰雪女: 鬼火不足且被缴械 → 息吹（复活凝结友方） (KB AI)" };
  return basic ? { skill: basic, rule: "蝉冰雪女: " + (enemyFrostbitten(battle, k) ? "敌方存在霜冻" : "鬼火不足") + " → 玉响" } : null;
}

// ───────────────────────── installation ─────────────────────────

function installUnit(battle: any, k: Entity): void {
  const reg = (code: string, ev: string, fn: (ctx: any) => Promise<void> | void) =>
    registerOwnerHandler(battle, "betting:362:" + code + ":" + k.id, k.id, ev, fn, "ALL", { passive: true });
  reg("condense", EV.DEATH, (ctx: any) => onAllyDeath(battle, k, ctx?.target));
  reg("flowers", EV.TURN_END, async (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (!a || !turnAction(ctx) || isSummonUnit(a) || !breathActive(battle, k)) return;
    await addFlowers(battle, k, a.id === k.id ? FROSTY.flowerOwnTurn : FROSTY.flowerPerTurn, a.id === k.id ? "L5 自身回合结束" : "回合结束");
  });
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isFrostyYuki);
  if (!units.length) return out;
  flowerDef(); wingDef(); frostDef(); defAuraDef(); l3SpdDef(); heraldDef();
  ensureGlobalHandler(battle, "betting:362:upper-hand", EV.BATTLE_START, () => {
    for (const k of battle.allEntities() as Entity[]) if (k.alive && isFrostyYuki(k) && !wingOf(k)) gainWing(battle, k, "L5 先机");
    syncAuras(battle);
  });
  ensureGlobalHandler(battle, "betting:362:turn-start", EV.TURN_START, (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (a && turnAction(ctx) && isFrostyYuki(a) && (wingOf(a) || frostbittenBy(battle, a).length)) loseWing(battle, a, "TURN_START");
    syncAuras(battle);
  });
  ensureGlobalHandler(battle, "betting:362:wing-hit", EV.AFTER_DAMAGE, (ctx: any) => {
    const t: Entity | undefined = ctx?.input?.target;
    if (!t || !isFrostyYuki(t) || !wingOf(t)) return;
    const sh = wingShield(t);
    if (!sh || sh.broken || !(sh.value > 0)) loseWing(battle, t, "SHIELD_BROKEN");
  });
  ensureGlobalHandler(battle, "betting:362:death", EV.DEATH, (ctx: any) => {
    const t: Entity | undefined = ctx?.target;
    if (t && isFrostyYuki(t)) loseWing(battle, t, "DEAD");
    syncAuras(battle);
  });
  ensureGlobalHandler(battle, "betting:362:revive", EV.REVIVE, () => syncAuras(battle));
  ensureGlobalHandler(battle, "betting:362:aura", EV.ACTION_END, () => syncAuras(battle));
  for (const k of units) {
    installUnit(battle, k);
    wrapBreath(k);
    out.push({ entityId: k.id, mechanic: "Breath (unique: +30% DEF aura, Ice Flowers 1/turn (3 own turn), 6 ⇒ Extreme Cold 450% DEF indirect to all but self (+50% Frostbitten, −30% allies), condensed allies, +50 SPD each, cast revive 100% HP +100% bar ⇒ Herald of Spring +20% dmg +20 SPD) · Eternal Winter 450% DEF + Frostbite (bar lock) + Cicada Wing 585% initial DEF, +100% Crit RES, Upper Hand · KB AI hand-written" });
  }
  syncAuras(battle);
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "362_02": { note: "息吹: DEF aura, Ice Flowers / Extreme Cold, condensed form, revive and Herald of Spring run in betting-frosty-yuki-onna.ts (compiled: Ice Flower on every ally and a 1% pull of every ally)", patch: { statusRefConditionOnly: [0], timeline: [], targeting: ["自身"] } },
    "362_03": { note: "永冬: 450% DEF (compiled ATK), Frostbite until her next turn (compiled 1 source turn), Cicada Wing shield, L2..L5 run in betting-frosty-yuki-onna.ts", patch: { statusRefConditionOnly: [0, 1], controlRefs: [], endOnLose: null, castGate: null } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  gate,
  install,
};
