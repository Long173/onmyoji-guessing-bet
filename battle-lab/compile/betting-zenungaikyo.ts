// compile/betting-zenungaikyo.ts — 禅心云外镜 (SP 393, Global "Zen Ungaikyo") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 393_01..393_03 (+ upgrade lines), buff 3931_1 神镜庇佑 (Divine Mirror's
// Protection), tips_11 唯一效果 / tips_3933 翻转 (Flip: current HP and lost HP swap); data/kb/en-text.json (Global:
// Boundless Water / Clear Mind / All Dharmas Are Void); data/kb/ai.json row 393 (3技能可用时优先, 否则2技能; 1技能
// target <20% HP first; 2技能 target the ally with the most debuffs). The 2-turn cooldown of All Dharmas Are Void is
// not in the KB: it comes from the Vietnamese translation (onmyojicltl.wordpress.com "Kỹ năng Thiền Tâm Vân Ngoại
// Kính", "Hồi chiêu sau 2 lượt", read 2026-12-10). The base 云外镜 (betting-ungaikyo.ts, 344) shares no mechanic.
// Before this module: Boundless Water was a plain 125% hit; Clear Mind did nothing but cost 3 onibi; All Dharmas Are
// Void had no cooldown and its compiled rows put 3931_1 on one ally and purged every buff of the allies (misparse).
//   水无垠 Boundless Water (393_01) · 125% ATK (L5, compiled). L5: then every debuff / control / enemy mark on her loses
//        1 turn (expires at 0). KB target: an enemy below 20% HP first (lowest ratio).
//   心净明 Clear Mind (393_02, 3 onibi; passive part unique per side, sealed by passive suppression):
//        · battle start: every non-summon ally +25% Effect RES (until battle end, not dispellable);
//        · every 30% of her max HP lost: her skills cost 1 onibi less;
//        · at the start of each of her turns (if she can act): the HP of the living non-summon allies is redistributed
//          so every one of them has the same HP ratio (total HP / total max HP);
//        · cast: every debuff / control / enemy mark on the ally target loses 1 turn; L4 the target gains Effect RES =
//          30% of her initial Effect RES for 2 of its turns; L3 +30% action bar, L5 +100% instead when nothing was
//          shortened. KB target: the ally with the most debuffs.
//   万法皆空 All Dharmas Are Void (393_03, 3 onibi, cooldown 2 of her turns): every living non-summon ally loses 50%
//        of its current HP (HP loss) and gains Divine Mirror's Protection = undispellable shield of 50% of its max HP,
//        +60% Effect RES (L2). After 2 of her turns (the cast turn not counted): Flip of every living non-summon ally
//        (HP := max HP − HP, at least 20% of max HP, L3), then the protections are removed: each heals its bearer 75%
//        (L5) of the shield left. While the skill is on cooldown: every non-summon ally +25% SPD.
//        A protection that disappears (shield broken, or removed at the Flip) gives her +10 SPD for 1 turn.
//   AI (KB, hand-written: the compiled rule knows no cooldown) · All Dharmas Are Void when off cooldown and
//        affordable, otherwise Clear Mind when affordable, otherwise Boundless Water.
// Readings (unverified — listed in the coverage note):
//   · "2个回合后" = the end of her 2nd turn after the cast turn; the cooldown ends at the same moment (3-2-2 cycle).
//   · "初始效果抵抗" = her Effect RES at install (panel + souls, before any buff); "行动时" = her turn start.
//   · "减益状态、效果和印记" = DEBUFF_STATE / DEBUFF_MARK statuses, controls and COMMON_MARKs from an enemy; statuses
//     without a turn count are not shortened (and do not count as shortened).
//   · Clear Mind with no debuffed ally targets the highest-ATK non-summon ally other than herself (KB rule silent).
//   · The protection's heal is a normal heal (no crit); the +10 SPD does not stack (refresh). Flip / redistribution
//     set HP directly (neither damage nor heal). If she dies: the speed buff ends, the protections stay (no Flip).
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import { loseHp } from "../kernel/damage.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, noteValue, setNote,
  isControlDef, passiveSuppressed, shiftBar, PERSIST, untargetableInBetting,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { targetingAtk } from "./ai-compiler.ts";

export const ZEN = Object.freeze({
  startEfr: 0.25,           // 393_02: 战斗开始时，全体非召唤物友方 +25% 效果抵抗
  costStep: 0.3,            // 393_02: 自身生命比例每降低30%，鬼火 -1
  efrFromInitial: 0.3,      // 393_02 L4: 自身初始效果抵抗的30%
  efrTurns: 2,              // 393_02 L2: 持续2回合
  bar: 0.3,                 // 393_02 L3
  barNothing: 1.0,          // 393_02 L5: 未能减少 ⇒ 100%
  hpCut: 0.5,               // 393_03: 扣除当前生命50%
  shield: 0.5,              // 393_03: 最大生命50%的护盾
  mirrorEfr: 0.6,           // 393_03 L2
  flipFloor: 0.2,           // 393_03 L3
  shieldToHp: 0.75,         // 393_03 L5
  mirrorSpd: 10,            // buff_3931_1: 禅心云外镜 +10 速度，持续1回合
  flipAfter: 2,             // 393_03: 2个回合后翻转
  cooldown: 2,              // onmyojicltl: Hồi chiêu sau 2 lượt
  cdSpd: 0.25,              // 393_03: 冷却期间 +25% 速度
  lowHp: 0.2,               // KB AI: 1技能优先选择血量低于20%的单位
});
export const START_EFR_ID = "bet:393_startRes", TARGET_EFR_ID = "bet:393_clearMindRes", MIRROR_ID = "bet:3931_1";
export const CD_SPD_ID = "bet:393_voidSpd", MIRROR_SPD_ID = "bet:3931_spd";
export const N_EFR0 = "393:efr0=", N_VOID = "393:void=", N_SKIP = "393:voidSkip=";
const N_SHIELD = "393:mirrorShield=";
/** Statuses with this many turns left or more have no real turn count (PERSIST, ticked down by the engine). */
const UNTIMED = 1000;

const startEfrDef = () => markDef({ id: START_EFR_ID, name: "心净明·抵抗", category: StatusCategory.BUFF_STATE,
  desc: "betting-zenungaikyo: 心净明 — 战斗开始时，全体非召唤物友方增加25%效果抵抗（直到战斗结束）" }, StatusBook);
const targetEfrDef = () => markDef({ id: TARGET_EFR_ID, name: "心净明·初始抵抗", category: StatusCategory.BUFF_STATE,
  durationPolicy: "TARGET_TURN", dispellable: true, removable: true,
  desc: "【增益、状态】获得禅心云外镜初始效果抵抗30%的效果抵抗，持续2回合" }, StatusBook);
const mirrorDef = () => markDef({ id: MIRROR_ID, name: "神镜庇佑", category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】护盾，不可驱散。提升60%效果抵抗。消失时为携带者恢复剩余护盾量75%的生命；并为禅心云外镜自身提升10点速度，持续1个回合。" }, StatusBook);
const cdSpdDef = () => markDef({ id: CD_SPD_ID, name: "万法皆空·速度", category: StatusCategory.BUFF_STATE,
  desc: "betting-zenungaikyo: 万法皆空冷却期间，全体非召唤物友方提升25%速度" }, StatusBook);
const mirrorSpdDef = () => markDef({ id: MIRROR_SPD_ID, name: "神镜庇佑·速度", category: StatusCategory.BUFF_STATE,
  durationPolicy: "TARGET_TURN", dispellable: true, removable: true,
  desc: "【增益、状态】神镜庇佑消失：禅心云外镜提升10点速度，持续1回合" }, StatusBook);

export const isZen = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "393_02") && !!skillById(e, "393_03");
const skillIdOf = (sk: any): string => String((sk?.ir ?? sk)?.id ?? "");
const alliesOf = (battle: any, z: Entity): Entity[] =>
  (battle.teams[z.teamId].members as Entity[]).filter(m => m.alive && !isSummonUnit(m));
const ratio = (e: Entity): number => e.hp / Math.max(1, e.maxHp);
export const voidLeft = (z: Entity): number => Number(noteValue(z, N_VOID) ?? 0);
export const initialEfr = (z: Entity): number => Number(noteValue(z, N_EFR0) ?? z.prop("efr"));

// ───────────────────────── shortening debuffs ─────────────────────────

/** Debuff / control, or a common mark put by an enemy (statuses without a turn count excluded by the callers). */
const shortenable = (battle: any, e: Entity, st: any): boolean => {
  const d = st.def;
  if (String(d.category).startsWith("DEBUFF") || isControlDef(d)) return true;
  if (d.category !== StatusCategory.COMMON_MARK || !st.sourceId) return false;
  const team = battle.teamOf?.(st.sourceId);
  return typeof team === "number" && team >= 0 && team !== e.teamId;
};

/** Every debuff / control / enemy mark on `e` loses 1 turn (expires at 0). Returns how many were shortened. */
export function shortenDebuffs(battle: any, e: Entity, src: Entity, skill: string): number {
  let n = 0;
  for (const st of [...e.statuses]) {
    if (!shortenable(battle, e, st) || !(st.remaining < UNTIMED)) continue;
    n++;
    st.remaining--;
    battle.trace.push({ t: "STATUS_SHORTEN", id: e.id, status: st.def.id, name: st.def.name, remaining: st.remaining, src: src.id, skill });
    if (st.remaining > 0) continue;
    if (!e.expireStatus(st)) continue;
    battle.trace.push({ t: "STATUS_EXPIRE", id: e.id, status: st.def.id, reason: "SHORTENED", src: src.id, skill });
    battle.queueEvent(EV.STATUS_EXPIRE, { battle, entity: e, status: st.def.id, name: st.def.name, reason: "SHORTENED" }, e.id, e.teamId);
  }
  return n;
}

// ───────────────────────── 心净明 ─────────────────────────

/** Same HP ratio for every living non-summon ally (total HP / total max HP). */
export function redistribute(battle: any, z: Entity): void {
  const team = alliesOf(battle, z);
  if (team.length < 2) return;
  const r = team.reduce((a, m) => a + m.hp, 0) / Math.max(1, team.reduce((a, m) => a + m.maxHp, 0));
  const before = team.map(m => GameMath.display(m.hp));
  for (const m of team) m.hp = Math.min(m.maxHp, m.maxHp * r);
  battle.trace.push({ t: "PASSIVE_PROC", actor: z.id, skill: "心净明", effect: "行动时，重新分配非召唤物友方总生命，使生命百分比相同",
    ratio: GameMath.display(r * 100) / 100, ids: team.map(m => m.id), before, after: team.map(m => GameMath.display(m.hp)) });
}

/** Clear Mind cast on `t`: shorten its debuffs, L4 Effect RES buff, L3 / L5 action bar. */
export function clearMind(battle: any, z: Entity, t: Entity, name: string): void {
  if (!t?.alive) return;
  const n = shortenDebuffs(battle, t, z, name);
  const def = targetEfrDef();
  for (const old of t.statuses.filter(s => s.def.id === TARGET_EFR_ID)) t.expireStatus(old);
  const turns = ZEN.efrTurns + (inOwnTurn(battle, t) ? 1 : 0);
  const value = ZEN.efrFromInitial * initialEfr(z);
  t.addStatus(def, z.id, 1, turns, [{ prop: "efr", value, mode: "FIXED" }], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: z.id, dst: t.id, status: TARGET_EFR_ID, name: def.name, category: def.category, duration: turns, value, known: true, skill: name });
  shiftBar(battle, t, n > 0 ? ZEN.bar : ZEN.barNothing, name);
}

// ───────────────────────── 万法皆空 ─────────────────────────

const mirrorShieldOf = (e: Entity): any =>
  ((e.shields ?? []) as any[]).find(s => s.id === noteValue(e, N_SHIELD) && !s.broken) ?? null;

export async function dharmasVoid(battle: any, z: Entity, name: string): Promise<void> {
  setNote(z, N_VOID, ZEN.flipAfter);
  setNote(z, N_SKIP, inOwnTurn(battle, z) ? 1 : null);
  const mdef = mirrorDef(), sdef = cdSpdDef();
  for (const m of alliesOf(battle, z)) {
    loseHp(battle, m, m.hp * ZEN.hpCut);
    const old = mirrorShieldOf(m);
    if (old) old.broken = true;
    for (const st of m.statuses.filter(s => s.def.id === MIRROR_ID || s.def.id === CD_SPD_ID)) m.expireStatus(st);
    const value = m.maxHp * ZEN.shield;
    const sh: any = m.addShield({ value, sourceId: z.id, dispellable: false, tag: "bet3931" });
    setNote(m, N_SHIELD, sh.id);
    battle.trace.push({ t: "SHIELD_APPLY", src: z.id, dst: m.id, value: GameMath.display(value), base: "maxHp", ratio: ZEN.shield, skill: name, reason: "神镜庇佑", duration: null });
    m.addStatus(mdef, z.id, 1, PERSIST, [{ prop: "efr", value: ZEN.mirrorEfr, mode: "FIXED" }], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: z.id, dst: m.id, status: MIRROR_ID, name: mdef.name, category: mdef.category, ref: "buff_3931_1", known: true, skill: name });
    m.addStatus(sdef, z.id, 1, PERSIST, [{ prop: "spd", value: ZEN.cdSpd, mode: "ADD_RATE" }], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: z.id, dst: m.id, status: CD_SPD_ID, name: sdef.name, category: sdef.category, known: true, skill: name });
  }
}

/** Divine Mirror's Protection leaves `m`: heal 75% of the shield left (unless broken), Zen +10 SPD for 1 turn. */
async function loseMirror(battle: any, z: Entity | null, m: Entity, reason: string, ownTurnEnd = false): Promise<void> {
  const st = m.statuses.find(s => s.def.id === MIRROR_ID);
  if (!st) return;
  const sh = mirrorShieldOf(m);
  const left = sh ? Math.max(0, Number(sh.value) || 0) : 0;
  if (sh) sh.broken = true;
  setNote(m, N_SHIELD, null);
  m.expireStatus(st);
  battle.trace.push({ t: "STATUS_EXPIRE", id: m.id, status: MIRROR_ID, name: "神镜庇佑", reason, shieldLeft: GameMath.display(left) });
  const src = z ?? m;
  if (left > 0 && m.alive) await battle.heal(src, m, left * ZEN.shieldToHp, { crit: false });
  if (!z?.alive) return;
  const def = mirrorSpdDef();
  for (const old of z.statuses.filter(s => s.def.id === MIRROR_SPD_ID)) z.expireStatus(old);
  const turns = 1 + (ownTurnEnd || inOwnTurn(battle, z) ? 1 : 0);
  z.addStatus(def, z.id, 1, turns, [{ prop: "spd", value: ZEN.mirrorSpd, mode: "FIXED" }], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: z.id, dst: z.id, status: MIRROR_SPD_ID, name: def.name, category: def.category, duration: turns, known: true, skill: "神镜庇佑" });
}

/** Flip (tips_3933, L3 floor 20%) of every living non-summon ally, then the protections go and the cooldown ends. */
export async function flipAll(battle: any, z: Entity): Promise<void> {
  const team = alliesOf(battle, z);
  battle.trace.push({ t: "PASSIVE_PROC", actor: z.id, skill: "万法皆空", effect: "2个回合后翻转全体非召唤物友方的生命并移除神镜庇佑",
    before: team.map(m => GameMath.display(m.hp)) });
  for (const m of team) {
    const hp = Math.max(m.maxHp - m.hp, m.maxHp * ZEN.flipFloor);
    battle.trace.push({ t: "HP_FLIP", id: m.id, hpBefore: GameMath.display(m.hp), hpAfter: GameMath.display(hp), src: z.id });
    m.hp = Math.min(m.maxHp, hp);
  }
  for (const m of battle.teams[z.teamId].members as Entity[]) {
    if (m.statuses.some(s => s.def.id === MIRROR_ID && s.sourceId === z.id)) await loseMirror(battle, z, m, "FLIP", true);
  }
  endCooldownSpeed(battle, z);
}

function endCooldownSpeed(battle: any, z: Entity): void {
  for (const m of battle.teams[z.teamId].members as Entity[]) {
    for (const st of m.statuses.filter(s => s.def.id === CD_SPD_ID && s.sourceId === z.id)) {
      if (m.expireStatus(st)) battle.trace.push({ t: "STATUS_EXPIRE", id: m.id, status: CD_SPD_ID, reason: "COOLDOWN_END" });
    }
  }
}

// ───────────────────────── hooks ─────────────────────────

function cost(_battle: any, self: Entity, sk: any, base: number): number {
  if (!bettingActive() || !isZen(self) || !(base > 0)) return base;
  const id = skillIdOf(sk);
  if (id !== "393_02" && id !== "393_03") return base;
  if (passiveSuppressed(self)) return base;
  const steps = Math.floor((1 - ratio(self)) / ZEN.costStep + 1e-9);
  return Math.max(0, base - steps);
}

function gate(_battle: any, self: Entity, sk: any): string | null {
  if (!bettingActive() || !isZen(self) || skillIdOf(sk) !== "393_03") return null;
  return voidLeft(self) > 0 ? "COOLDOWN" : null;
}

function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isZen(self)) return null;
  const orbs = battle.teams[self.teamId].orbs;
  const can = (sk: any): boolean => { const c = costOf(sk); return !(c > 0) || orbs.canPay(c); };
  const s3 = skillById(self, "393_03"), s2 = skillById(self, "393_02"), s1 = skillById(self, "393_01");
  if (s3 && !gate(battle, self, s3) && can(s3)) return { skill: s3, rule: "禅心云外镜: 万法皆空可用时优先 (KB)" };
  if (s2 && can(s2)) return { skill: s2, rule: "禅心云外镜: 否则心净明 (KB)" };
  return s1 ? { skill: s1, rule: voidLeft(self) > 0 ? "禅心云外镜: 万法皆空冷却且鬼火不足 → 水无垠" : "禅心云外镜: 鬼火不足 → 水无垠" } : null;
}

const BATTLES = new WeakMap<Entity, any>();
const CAST_TARGET = new WeakMap<Entity, Entity>();
const debuffCount = (battle: any, e: Entity): number => e.statuses.filter(s => shortenable(battle, e, s) && s.remaining < UNTIMED).length;

/** Clear Mind target: the ally with the most debuffs (KB), else the highest-ATK non-summon ally other than her. */
export function clearMindTarget(battle: any, z: Entity): Entity {
  const team = alliesOf(battle, z);
  const most = [...team].sort((a, b) => debuffCount(battle, b) - debuffCount(battle, a) || ratio(a) - ratio(b))[0];
  if (most && debuffCount(battle, most) > 0) return most;
  const others = team.filter(m => m !== z);
  return others.reduce<Entity | null>((m, e) => (!m || targetingAtk(e) > targetingAtk(m) ? e : m), null) ?? z;
}

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || !isZen(self)) return null;
  if (x?.id === "393_01") {
    const low = cands.filter(c => c.alive && c.teamId !== self.teamId && !untargetableInBetting(c) && ratio(c) < ZEN.lowHp).sort((a, b) => ratio(a) - ratio(b));
    return low[0] ? { target: low[0], rule: "禅心云外镜: 水无垠优先选择血量低于20%的单位 (KB)" } : null;
  }
  if (x?.id !== "393_02") return null;
  const battle = BATTLES.get(self);
  if (!battle) return null;
  const t = clearMindTarget(battle, self);
  CAST_TARGET.set(self, t);
  return { target: t, rule: debuffCount(battle, t) > 0 ? "禅心云外镜: 心净明优先选择带有减益效果且数量最多的友方单位 (KB)" : "禅心云外镜: 无减益友方 → 攻击最高的其他友方" };
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || !isZen(self)) return false;
  const name = x?.name ?? "";
  if (x?.id === "393_01") { shortenDebuffs(battle, self, self, name || "水无垠"); return true; }
  if (x?.id === "393_02") {
    const picked = CAST_TARGET.get(self);
    CAST_TARGET.delete(self);
    clearMind(battle, self, picked?.alive && picked.teamId === self.teamId ? picked : clearMindTarget(battle, self), name || "心净明");
    return true;
  }
  if (x?.id === "393_03") { await dharmasVoid(battle, self, name || "万法皆空"); return true; }
  return false;
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  installTurnTracker(battle);
  const seen = new Set<number>();
  // A protection whose shield broke disappears (+10 SPD to its Zen).
  ensureGlobalHandler(battle, "betting:393:mirror-break", EV.AFTER_DAMAGE, async (ctx: any) => {
    const m: Entity | undefined = ctx?.input?.target;
    const st = m?.statuses.find(s => s.def.id === MIRROR_ID);
    if (!m || !st || mirrorShieldOf(m)) return;
    const z = (battle.allEntities() as Entity[]).find(e => e.id === st.sourceId) ?? null;
    await loseMirror(battle, z, m, "SHIELD_BROKEN");
  });
  ensureGlobalHandler(battle, "betting:393:death", EV.DEATH, (ctx: any) => {
    const z: Entity | undefined = ctx?.target;
    if (z && isZen(z)) endCooldownSpeed(battle, z);
  });
  for (const z of entities.filter(isZen)) {
    BATTLES.set(z, battle);
    if (noteValue(z, N_EFR0) === null) setNote(z, N_EFR0, z.prop("efr"));
    const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void, passive: boolean) =>
      registerOwnerHandler(battle, "betting:393:" + id + ":" + z.id, z.id, code, fn, "SELF", { passive });
    // All Dharmas Are Void: Flip / cooldown counted on her turn ends (the cast turn skipped).
    reg("void", EV.TURN_END, async (ctx: any) => {
      if (ctx?.actor?.id !== z.id || voidLeft(z) <= 0) return;
      if (noteValue(z, N_SKIP) !== null) { setNote(z, N_SKIP, null); return; }
      const left = voidLeft(z) - 1;
      setNote(z, N_VOID, left > 0 ? left : null);
      if (left <= 0) await flipAll(battle, z);
    }, false);
    if (seen.has(z.teamId)) continue;   // 唯一效果: one Clear Mind passive per side
    seen.add(z.teamId);
    reg("start-res", EV.BATTLE_START, () => {
      if (passiveSuppressed(z)) return;
      const def = startEfrDef();
      for (const m of alliesOf(battle, z)) {
        if (m.statuses.some(s => s.def.id === START_EFR_ID)) continue;
        m.addStatus(def, z.id, 1, PERSIST, [{ prop: "efr", value: ZEN.startEfr, mode: "FIXED" }], 1);
        battle.trace.push({ t: "STATUS_APPLY", src: z.id, dst: m.id, status: START_EFR_ID, name: def.name, category: def.category, known: true, skill: "心净明" });
      }
    }, true);
    reg("share", EV.TURN_START, (ctx: any) => {
      if (ctx?.actor?.id !== z.id || !z.alive || (ctx.type !== "NORMAL" && ctx.type !== "NEW_TURN")) return;
      if (isActionPrevented(z.statusDefs())) return;
      redistribute(battle, z);
    }, true);
    out.push({ entityId: z.id, mechanic: "水无垠 125% + L5 own debuffs -1 turn · 心净明 +25% RES at start, -1 onibi per 30% HP lost, HP shared at her turn start, cast: debuffs -1 turn + 30% initial RES 2 turns + 30%/100% bar · 万法皆空 -50% HP, 50% max-HP undispellable shield +60% RES, Flip after 2 turns (floor 20%), 75% of shield left healed, cooldown 2 (+25% SPD) · KB AI" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "393_03": { note: "万法皆空: shield, HP loss, Flip, cooldown and speed are run by betting-zenungaikyo.ts (compiled 3931_1 slots and the 'remove all ally buffs' purge misparse removed)", patch: { statusRefConditionOnly: [0, 1], purge: [] } },
  }),
  cost,
  gate,
  ruleSkill,
  target,
  afterCast,
  install,
};
