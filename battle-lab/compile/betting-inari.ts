// compile/betting-inari.ts — 稻荷神御馔津 (SP 326, Global "Inari Miketsu") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.json 326_01..326_03 (+ upgrade lines), tips_2 基础概率 / tips_3 控制效果 / tips_7 先机 /
// tips_11 唯一效果 / tips_104 沉默 / tips_105 封印 / tips_106 压制 / tips_117 缚足; data/kb/ai.json row 326.
// Before this module only parts of the compiled skills ran: 狐铃 had no debuff (RANDOM_ONE_OF skipped), 日曜界 had
// +20 SPD only (no RES, push 20% not 25%, no dispel), 月影界 had +20% ATK only (no DEF, no self SPD/RES, no counter,
// no 先机). This module runs all of it.
//   狐铃 (326_01) · 95% ATK (compiled ratio) + 100% base chance (effect hit / resist, one roll) to put ONE random
//        debuff of 沉默 / 封印 (souls off) / 压制 (passives off) / 缚足 (bar locked, undispellable), 1 turn — counted
//        on the BEARER's turns (it covers the victim's next turn; the counter's 2 turns cover its next two).
//        Target (KB AI): an enemy below 10% HP first (lowest ratio), else the default target.
//   狐狩·日曜界 (326_02, 3 onibi) · barrier: every ally +20 SPD, +20% RES. After each ally turn end: the front-most
//        OTHER ally (furthest on the action bar) +25% bar, and (L4: 100%) dispel 1 debuff or control from it.
//   狐狩·月影界 (326_03, 3 onibi) · barrier: every ally +30% ATK, +30% DEF; she gets +30 SPD, +30% RES more. After
//        each enemy turn end: 狐铃 on that enemy (no soul trigger, the enemies' passives do not react), its debuff
//        lasts 2 turns. 先机 (L5): cast for free at battle start.
//   AI (KB) · 日曜界 first, 月影界 if 日曜界 cannot be cast, else basic attack. Both cost 3, so in practice she casts
//        日曜界 every time she has 3 onibi (matches the duel encyclopedia: "只会用二技能"); left to the KB rules.
// Readings (unverified — listed in the coverage note):
//   · "存在1回合" = until her next own turn start (as 御馔津 304's 狐狩界); the barrier also ends when she dies.
//     One barrier at a time: opening one closes the other.
//   · "行动条最前端的另一友方" = the ally with the most bar, other than the one whose turn just ended (summons count).
//     Locked bar (缚足) ⇒ no bar gained ⇒ no dispel ("友方增加行动条时").
//   · Dispel picks the first dispellable debuff / control on the ally (status order); undispellable controls stay.
//   · The counter needs her alive and able to act (not frozen / stunned …), as 304's 一矢·封魔.
//   · tips_11 唯一效果 (two 稻荷神 on one side) is not modelled: a lineup has five different shikigami.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { targetableFoes,
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, noteValue, setNote, applyContested,
  withEnemiesSuppressed, untargetableInBetting, shiftBar, isDebuffOrControl, PERSIST, isVictim
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const INARI = Object.freeze({
  bellRatio: 95, bellChance: 1, bellTurns: 1, counterTurns: 2, lowHp: 0.1,
  sunSpd: 20, sunEfr: 0.2, sunPush: 0.25, sunDispelChance: 1,
  moonAtk: 0.3, moonDef: 0.3, moonSelfSpd: 30, moonSelfEfr: 0.3,
});
export type Barrier = "sun" | "moon";
export const SUN_ID = "bet:326_sun", MOON_ID = "bet:326_moon", MOON_SELF_ID = "bet:326_moonSelf";
const N_BARRIER = "326:barrier:";
const COUNTER_TAG = "326:moonCounter";

const sunDef = () => markDef({ id: SUN_ID, name: "日曜结界", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "betting-inari: 狐狩·日曜界（+20速度 / +20%效果抵抗）" }, StatusBook);
const moonDef = () => markDef({ id: MOON_ID, name: "月影结界", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "betting-inari: 狐狩·月影界（+30%攻击 / +30%防御）" }, StatusBook);
const moonSelfDef = () => markDef({ id: MOON_SELF_ID, name: "月影结界·自身", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "betting-inari: 狐狩·月影界 L3（自身 +30速度 / +30%效果抵抗）" }, StatusBook);
const sealDef = () => markDef({ id: "bet:326_seal", name: "封印", category: StatusCategory.DEBUFF_STATE, suppressSoul: true,
  dispellable: true, removable: true, durationPolicy: "TARGET_TURN", desc: "betting-inari: 狐铃 封印（御魂失效；按携带者回合计）" }, StatusBook);
const suppressDef = () => markDef({ id: "bet:326_suppress", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true,
  dispellable: true, removable: true, durationPolicy: "TARGET_TURN", desc: "betting-inari: 狐铃 压制（被动失效；按携带者回合计）" }, StatusBook);

/**
 * 狐铃's four debuffs, in the skill text's order (tips_104 / 105 / 106 / 117). All are counted on the BEARER's turns
 * ("持续1回合" = through the bearer's next turn): the default SOURCE_TURN / GLOBAL counts ended them at the end of
 * her own turn (or the very next action), before the victim ever acted.
 */
const bellDebuffs = () => [
  { def: bearerTurnControl("silence"), ref: "tips_104" },
  { def: sealDef(), ref: "tips_105" },
  { def: suppressDef(), ref: "tips_106" },
  { def: bearerTurnControl("boundFeet"), ref: "tips_117" },
];

export const isInari = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "326_02") && !!skillById(e, "326_03");
export const barrierOf = (m: Entity): Barrier | null => noteValue(m, N_BARRIER) as Barrier | null;
const allies = (battle: any, m: Entity): Entity[] => (battle.teams[m.teamId].members as Entity[]).filter(a => a.alive);
const dropAura = (e: Entity, id: string, src: number) => {
  const st = e.statuses.find(s => s.def.id === id && s.sourceId === src);
  if (st) e.expireStatus(st);
};

/** Closes her barrier (if any) and removes its auras. */
export function closeBarrier(battle: any, m: Entity, why: string): void {
  const b = barrierOf(m);
  if (!b) return;
  setNote(m, N_BARRIER, null);
  for (const a of battle.teams[m.teamId].members as Entity[]) {
    dropAura(a, SUN_ID, m.id);
    dropAura(a, MOON_ID, m.id);
    dropAura(a, MOON_SELF_ID, m.id);
  }
  battle.trace.push({ t: "FIELD_EXPIRE", src: m.id, name: b === "sun" ? "日曜结界" : "月影结界", reason: why });
}

/** Opens a barrier (closing the other one first) and puts its auras on every living ally. */
export function openBarrier(battle: any, m: Entity, b: Barrier, why: string): void {
  if (!m.alive) return;
  closeBarrier(battle, m, "新结界替换");
  setNote(m, N_BARRIER, b);
  for (const a of allies(battle, m)) {
    if (b === "sun") a.addStatus(sunDef(), m.id, 1, PERSIST, [
      { prop: "spd", value: INARI.sunSpd, mode: "FIXED" }, { prop: "efr", value: INARI.sunEfr, mode: "FIXED" }], 1);
    else a.addStatus(moonDef(), m.id, 1, PERSIST, [
      { prop: "atk", value: INARI.moonAtk, mode: "ADD_RATE" }, { prop: "def", value: INARI.moonDef, mode: "ADD_RATE" }], 1);
  }
  if (b === "moon") m.addStatus(moonSelfDef(), m.id, 1, PERSIST, [
    { prop: "spd", value: INARI.moonSelfSpd, mode: "FIXED" }, { prop: "efr", value: INARI.moonSelfEfr, mode: "FIXED" }], 1);
  battle.trace.push({ t: "FIELD_APPLY", src: m.id, name: b === "sun" ? "日曜结界" : "月影结界", duration: 1, reason: why });
}

/**
 * 狐铃's random debuff (one roll for the pick, then the usual chance / resist contest). Counted on the bearer's
 * turns; landed during the bearer's own turn (the 月影界 counter at its turn end) the running turn's tick takes
 * one off, so it gets +1 to still cover `turns` of its next turns.
 */
async function bellDebuff(battle: any, m: Entity, v: Entity, turns: number, skill: string, inBearerTurn: boolean): Promise<void> {
  if (!v?.alive) return;
  const list = bellDebuffs();
  battle.rng.expect("326_bell_pick");
  const pick = list[battle.rng.int(0, list.length - 1)];
  await applyContested(battle, m, v, pick.def, INARI.bellChance, turns + (inBearerTurn ? 1 : 0), [], { skill, ref: pick.ref });
}

/** One 狐铃 strike on `v` (the active cast and the 月影界 counter share it). */
async function bellStrike(battle: any, m: Entity, v: Entity, counter: boolean): Promise<void> {
  const ratio = Number(skillById(m, "326_01")?.ir?.damage?.[0]?.ratioMax ?? INARI.bellRatio) / 100;
  const skill = counter ? "狐铃·月影界" : "狐铃";
  const hit = () => battle.withinResolution({ id: "HIT:" + skill + "#1", type: "HIT" }, () => counter
    ? dealDamage(battle, { source: m, target: v, base: m.prop("atk") * ratio, rate: 1, type: DamageType.NORMAL, skillTag: COUNTER_TAG, noSoul: true } as any)
    : battle.damage(m, v, m.prop("atk") * ratio, DamageType.NORMAL, 1, null));
  if (counter) await withEnemiesSuppressed(battle, m, { soul: true, passive: true }, hit);
  else await hit();
  // The counter always fires at the end of the victim's own turn (explicit: the turn tracker may already have closed).
  await bellDebuff(battle, m, v, counter ? INARI.counterTurns : INARI.bellTurns, skill, counter || inOwnTurn(battle, v));
}

/** 日曜界 per ally turn end: +25% bar to the front-most other ally, then dispel 1 debuff / control from it. */
export function sunPush(battle: any, m: Entity, actor: Entity): void {
  const cands = allies(battle, m).filter(a => a.id !== actor.id && battle.timeline.get(a.id));
  if (!cands.length) return;
  const front = cands.reduce((a, b) => (battle.timeline.get(b.id).pos > battle.timeline.get(a.id).pos ? b : a), cands[0]);
  const locked = !!battle.timeline.isLocked?.(front.id);
  shiftBar(battle, front, INARI.sunPush, "狐狩·日曜界");
  if (locked) return;
  battle.rng.expect("326_sun_dispel");
  if (!battle.rng.testHit(INARI.sunDispelChance)) return;
  const st = front.statuses.find(s => s.def.dispellable && isDebuffOrControl(s.def));
  if (!st || !front.dispel(st.def.id)) return;
  battle.trace.push({ t: "STATUS_REMOVE", id: front.id, status: st.def.id, name: st.def.name, by: "DISPEL", side: "ALLY", src: m.id, skill: "狐狩·日曜界" });
  battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: front, status: st.def.id, name: st.def.name, by: "DISPEL", side: "ALLY", src: m.id, skill: "狐狩·日曜界" }, front.id, front.teamId);
}

function damageHook(x: any): any {
  if (!bettingActive() || x?.id !== "326_01") return null;
  return {
    kind: "INARI_BELL",
    run: async (battle: any, m: Entity, hurt: Entity[], primary?: Entity) => {
      const v = primary?.alive && isVictim(m, primary) ? primary
        : (targetableFoes(battle, m)[0] ?? null);
      if (!v) return;
      hurt.push(v);
      await bellStrike(battle, m, v, false);
    },
  };
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || !isInari(self) || (x?.id !== "326_02" && x?.id !== "326_03")) return false;
  openBarrier(battle, self, x.id === "326_02" ? "sun" : "moon", x.name);
  return true;
}

/** KB target rule for 狐铃: an enemy below 10% HP first (lowest ratio); otherwise the default target. */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "326_01" || !isInari(self)) return null;
  const low = cands.filter(c => c.alive && c.teamId !== self.teamId && c.hp / c.maxHp < INARI.lowHp);
  if (!low.length) return null;
  const t = low.reduce((a, b) => (b.hp / b.maxHp < a.hp / a.maxHp ? b : a), low[0]);
  return { target: t, rule: "稻荷神御馔津: 狐铃优先选择血量低于10%的单位 (KB)" };
}

const turnAction = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  if (entities.some(isInari)) installTurnTracker(battle);
  for (const m of entities.filter(isInari)) {
    const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive: boolean) =>
      registerOwnerHandler(battle, "betting:326:" + id + ":" + m.id, m.id, code, fn, range, { passive });
    // 先机 (L5): 月影界 at battle start (an active skill: not stopped by passive seals).
    reg("senki", EV.BATTLE_START, () => openBarrier(battle, m, "moon", "狐狩·月影界·先机"), "SELF", false);
    reg("barrier-end", EV.TURN_START, (ctx: any) => {
      if (ctx?.actor?.id === m.id && turnAction(ctx)) closeBarrier(battle, m, "御馔津回合开始");
    }, "SELF", false);
    reg("death", EV.DEATH, (ctx: any) => { if (ctx?.target?.id === m.id) closeBarrier(battle, m, "御馔津阵亡"); }, "ALL", false);
    reg("barrier-turn", EV.ACTION_END, async (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (!a || !turnAction(ctx) || !m.alive) return;
      const b = barrierOf(m);
      if (b === "sun" && a.teamId === m.teamId) sunPush(battle, m, a);
      if (b !== "moon" || a.teamId === m.teamId || !a.alive || untargetableInBetting(a)) return;
      if (isActionPrevented(m.statusDefs())) return;
      battle.trace.push({ t: "PASSIVE_PROC", actor: m.id, skill: "狐狩·月影界", target: a.id, effect: "敌方回合结束后施放狐铃" });
      await bellStrike(battle, m, a, true);
    }, "ALL", false);
    out.push({ entityId: m.id, mechanic: "狐铃 (95% + one random of silence / seal / suppress / bound feet, 100% base, 1 turn; <10% HP target first) · 日曜界 (+20 SPD / +20% RES, ally turn end: front-most other ally +25% bar + dispel 1) · 月影界 (先机; +30% ATK / DEF, self +30 SPD / +30% RES, enemy turn end: 狐铃 counter, 2-turn debuff) · barrier to her next turn" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "326_02": { note: "日曜界: barrier, RES aura, 25% push and dispel run by betting-inari.ts (compiled field and the cast-time 20% bar removed)", patch: { field: null, timeline: [] } },
    "326_03": { note: "月影界: barrier, DEF / self SPD-RES, counter and 先机 run by betting-inari.ts (compiled field removed)", patch: { field: null } },
  }),
  damageHook,
  afterCast,
  target,
  install,
};
