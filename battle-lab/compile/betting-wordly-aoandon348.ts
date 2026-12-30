// compile/betting-wordly-aoandon348.ts — 浮世青行灯 (SP 348, Global "Wordly Aoandon") at max skill level. MAX (betting) only.
// (Not 青行灯 Aoandon 266 — that SSR unit is betting-aoandon.ts.)
//
// Sources: data/kb/shikigami.full.json 348_01..348_03 (+ upgrade lines), buff_3481_1 掠火 / buff_3483_1 不熄, tips_11 唯一效果;
// data/kb/en-text.json (Global: Floating Light / Lonely Lamp Lights the Night / Lamp of Death's Decree, Fire Plunder,
// Undying, Fleeting World's Final Tale); KB AI row 348; duel note ("百层大招可宣判胜利"); vdlonmyoji hero 348 (`extra`:
// 浮世终话, 3 onibi, "消耗收集的全部鬼火，连续攻击敌方全体4次，每次造成攻击1200%伤害，伤害平均分配给全体敌方").
// Before this module: Fire Plunder and Undying were inert marks, the passive did nothing (its "2点鬼火" compiled to a
// self gain), Lamp of Death's Decree marked everybody and hit its target twice (125% + 106%), the extra skill was missing.
//   浮光 Floating Light (348_01) · 120% ATK (L5, compiled, kept), then Fire Plunder on the target.
//   掠火 Fire Plunder (debuff mark, 2 bearer turns, never on summons) · the bearer's first skill cast costs +1 onibi and
//        removes it.
//   茕灯焕夜 Lonely Lamp (348_02, passive, one per side, sealed by passive suppression) · collects onibi:
//        every onibi her side gains, overflow included (L2); 1 per skill cast of another ally (L3); every onibi a Fire
//        Plunder bearer pays for its skill (L4); Fire Plunder on a target that already has it drains 2 onibi, collected.
//        L5: her side's onibi-bar reward +1; at the end of her own turn the onibi bar advances 1 extra slot.
//        Every 30 collected: one free Lamp of Death's Decree. From 100 collected: Final Tale is available.
//   不熄 Undying (common mark, max 100, undispellable, kept through death) · +1 stack per onibi collected; each stack gives
//        every ally +1% ATK and +1% DEF while she is on the field.
//   告死暝灯 Lamp of Death's Decree (348_03, 3 onibi) · 231% ATK on the target, 125% on every other enemy (L5, one hit each);
//        Fire Plunder on the target (必定: no RES contest) and on 2 random others, unmarked ones first.
//   浮世终话 Fleeting World's Final Tale (348_04, 3 onibi) · consumes everything collected; 4 hits of 1200% ATK, each split
//        evenly among the living enemies.
//   AI (hand-written cast rule, KB) · Final Tale once unlocked, else Lamp of Death's Decree, else (onibi short) Floating
//        Light. Targets: compiled KB rules (basic: < 20% HP first; skill 3: > 40% HP first), kept.
// Readings (unverified, listed in the coverage note):
//   · "施放技能" = an active skill other than the normal attack: basics neither trigger nor remove Fire Plunder and give no
//     L3 onibi. Free / assist casts are casts (they remove the mark, but pay nothing). Ally summons give no L3 onibi.
//   · One counter serves the 30 and the 100 milestones; Final Tale sets it to 0 (30-progress included), Undying stays.
//   · A free cast that comes up while she cannot act or cannot use skills is lost.
//   · Fire Plunder without "必定" is contested by effect RES like every written-chance-free debuff.
//   · tips_11: the living Wordly Aoandon with the lowest unit id of each side collects.
//   · The battle's initial onibi are not "gained".
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, canCastSkill, findImmuneStatus, isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import { castRecordOf, recordCast } from "./cast-record.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus, targetableFoes,
  applyContested, drainOrbs, payOrFallback, passiveSuppressed, noteValue, setNote, PERSIST, isVictim
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";

export const WORDLY348 = Object.freeze({
  mainRatio: 231, otherRatio: 125, randomMarks: 2,
  plunderTurns: 2, plunderCost: 1, plunderDrain: 2,
  allyCastOnibi: 1, gaugeBonus: 1, gaugePush: 1,
  freeEvery: 30, unlockAt: 100, undyingCap: 100, undyingRate: 0.01,
  taleCost: 3, taleHits: 4, taleRatio: 1200,
});
export const PLUNDER_ID = "bet:3481_1", UNDYING_ID = "bet:3483_1", TALE_ID = "348_04", TALE_NAME = "浮世终话";
const LAMP_ID = "348_03", PASSIVE_NAME = "茕灯焕夜";
/** Internal queue code: the free casts wait for the next event drain (gains are synchronous). */
const FREE_EVENT = "BETTING_348_FREE_CAST";
const N_COUNT = "348:onibi=", N_STACKS = "348:undying=", N_PENDING = "348:pending=";
/** Skills that cost "as much onibi as there is": the extra onibi never makes them unaffordable. */
const PAY_WHAT_IS_LEFT = new Set(["565_03"]);

const plunderDef = () => markDef({ id: PLUNDER_ID, name: "掠火", category: StatusCategory.DEBUFF_MARK, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、印记】首次施放技能额外消耗1点鬼火并解除此状态，持续2回合，对怪物、召唤物无效。" }, StatusBook);
const undyingDef = () => markDef({ id: UNDYING_ID, name: "不熄", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】每收集过1点鬼火获得1层，上限100层。复活后维持死亡前层数，层数不清零。每层提升全体友方1%攻击和1%防御。" }, StatusBook);

export const isWordly = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "348_02") && !!skillById(e, LAMP_ID);
const noteNum = (e: Entity, key: string): number => Number(noteValue(e, key) ?? 0);
export const collected = (m: Entity): number => noteNum(m, N_COUNT);
export const undying = (m: Entity): number => noteNum(m, N_STACKS);
export const hasPlunder = (e: Entity): boolean => e.statuses.some(s => s.def.id === PLUNDER_ID);
const taleReady = (m: Entity): boolean => collected(m) >= WORDLY348.unlockAt;
const auraSource = (m: Entity): string => "bet348:" + m.id + ":";
const sideOf = (battle: any, m: Entity): Entity[] => {
  const t = battle.teams[m.teamId];
  return [...t.members, ...(t.summons ?? [])] as Entity[];
};

/** "施放技能": an active skill other than the normal attack. */
function isSkillCast(sk: any): boolean {
  const x = sk?.ir ?? sk;
  const id = String(x?.id ?? "");
  return !!id && !id.endsWith("_01") && Number(sk?.cost ?? x?.cost ?? 0) >= 0;
}

/** tips_11: the one Wordly Aoandon of a side whose passive works right now, or null. */
function collectorOf(battle: any, teamId: number): Entity | null {
  if (!bettingActive()) return null;
  const m = (battle.teams[teamId].members as Entity[]).filter(e => e.alive && isWordly(e)).sort((a, b) => a.id - b.id)[0];
  return m && !passiveSuppressed(m) ? m : null;
}

// ───────────────────────── Undying / collection ─────────────────────────

/** Undying on her and its aura on her side, rebuilt from the notes (idempotent). */
export function refreshUndying(battle: any, m: Entity): void {
  const n = undying(m), src = auraSource(m);
  if (m.alive && n > 0) setStackedStatus(m, undyingDef(), n, WORDLY348.undyingCap, m.id, []);
  for (const a of sideOf(battle, m)) {
    a.removeModifiersBySource(src);
    if (!m.alive || !a.alive || n <= 0) continue;
    for (const prop of ["atk", "def"]) a.addModifier({ prop, value: WORDLY348.undyingRate * n, mode: "ADD_RATE", source: src + prop });
  }
}

/** Final Tale is in her skill table exactly while at least 100 onibi are collected. */
function syncTable(battle: any, m: Entity): void {
  const has = !!skillById(m, TALE_ID);
  if (has === taleReady(m)) return;
  m.skills = has ? m.skills.filter((s: any) => s?.ir?.id !== TALE_ID) : [...m.skills, finalTale(skillById(m, LAMP_ID))];
  battle.trace.push({ t: "SKILL_TABLE_SWAP", id: m.id, form: has ? "浮世终话·已施放" : "浮世终话", skills: m.skills.map((s: any) => s.name) });
}

/** Collects `n` onibi: counter, Undying, a free cast per 30, Final Tale from 100. */
export function collect(battle: any, m: Entity, n: number, why: string): void {
  if (!(n > 0)) return;
  const before = collected(m), after = before + n;
  setNote(m, N_COUNT, after);
  setNote(m, N_STACKS, Math.min(WORDLY348.undyingCap, undying(m) + n));
  battle.trace.push({ t: "ONIBI_COLLECTED", actor: m.id, amount: n, before, after, undying: undying(m), skill: PASSIVE_NAME, reason: why });
  refreshUndying(battle, m);
  syncTable(battle, m);
  const every = WORDLY348.freeEvery;
  const casts = Math.floor(after / every) - Math.floor(before / every);
  if (casts <= 0) return;
  setNote(m, N_PENDING, noteNum(m, N_PENDING) + casts);
  battle.queueEvent(FREE_EVENT, { battle, actor: m }, m.id, m.teamId);
}

/** Units whose free casts are being resolved (a nested drain leaves the work to the outer loop). */
const resolving = new WeakSet<Entity>();

async function castPending(battle: any, m: Entity): Promise<void> {
  if (!bettingActive() || resolving.has(m)) return;
  resolving.add(m);
  try {
    while (m.alive && noteNum(m, N_PENDING) > 0) {
      setNote(m, N_PENDING, noteNum(m, N_PENDING) - 1);
      await castFree(battle, m);
    }
  } finally { resolving.delete(m); }
}

async function castFree(battle: any, m: Entity): Promise<void> {
  const sk = skillById(m, LAMP_ID), foes = targetableFoes(battle, m);
  if (!sk || !foes.length) return;
  const defs = m.statusDefs();
  if (isActionPrevented(defs) || !canCastSkill(defs)) {
    battle.trace.push({ t: "PASSIVE_SKIPPED", actor: m.id, skill: PASSIVE_NAME, reason: "CONTROLLED", lost: sk.name });
    return;
  }
  const target: Entity = sk.pickTarget?.(battle, m, foes) ?? foes[0];
  battle.trace.push({ t: "SUBCAST", actor: m.id, ref: LAMP_ID, skill: sk.name, target: target.id, free: true, clause: "每收集30点鬼火立即施放1次无消耗的『告死暝灯』" });
  await battle.runPseudoTurn(m, TurnType.PSEUDO_TURN, { skill: sk, target, free: true });
}

// ───────────────────────── onibi pools ─────────────────────────

/** Onibi each pool has paid as skill costs so far (read as differences around one cast). */
const costPaid = new WeakMap<object, number>();
const paidSoFar = (battle: any, teamId: number): number => costPaid.get(battle.teams[teamId].orbs) ?? 0;

/** Pool methods are wrapped because rewards, souls and fields gain onibi without a common event. */
function wrapPool(battle: any, teamId: number): void {
  const pool = battle.teams[teamId].orbs;
  if (pool.__w348) return;
  const own = (key: string, value: unknown) => Object.defineProperty(pool, key, { value, enumerable: false, configurable: true, writable: true });
  own("__w348", true);
  const gain0 = pool.gain.bind(pool), pay0 = pool.pay.bind(pool), reward0 = pool.rewardForCycle.bind(pool);
  own("gain", (n: number, kind: any = "orb") => {
    const g = gain0(n, kind);
    const m = kind === "orb" ? collectorOf(battle, teamId) : null;
    if (m) collect(battle, m, n, "友方获得鬼火（含溢出）");
    return g;
  });
  own("pay", (n: number, kind: any = "orb", purpose: any = "DEDUCT") => {
    const done = pay0(n, kind, purpose);
    if (done && kind === "orb" && purpose === "COST") costPaid.set(pool, (costPaid.get(pool) ?? 0) + n);
    return done;
  });
  own("rewardForCycle", () => {
    const n = reward0();
    return n > 0 && collectorOf(battle, teamId) ? n + WORDLY348.gaugeBonus : n;
  });
}

// ───────────────────────── Fire Plunder ─────────────────────────

/** Fire Plunder on `v`; on a target that already has it, 2 onibi are drained and collected (passive). */
async function plunder(battle: any, m: Entity, v: Entity | null | undefined, skill: string, guaranteed: boolean): Promise<void> {
  if (!v?.alive || v.teamId === m.teamId || isSummonUnit(v)) return;
  const again = hasPlunder(v), def = plunderDef();
  const turns = WORDLY348.plunderTurns + (inOwnTurn(battle, v) ? 1 : 0);
  if (guaranteed) {
    const imm = findImmuneStatus(v, def, battle.policies?.immune?.debuffCoversControl ?? true);
    if (imm) {
      battle.trace.push({ t: "IMMUNE", src: m.id, dst: v.id, status: def.id, name: def.name, by: imm.def.id, kind: imm.kind, consumed: imm.consumed, ref: "buff_3481_1", skill });
      return;
    }
    const a = v.addStatus(def, m.id, 1, turns, [], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: m.id, dst: v.id, status: def.id, name: def.name, category: def.category, duration: turns, ref: "buff_3481_1", known: true, tag: (a as any)?.tag ?? null, skill });
  } else if (!(await applyContested(battle, m, v, def, null, turns, [], { skill, ref: "buff_3481_1" }))) return;
  if (!again || collectorOf(battle, m.teamId)?.id !== m.id) return;
  collect(battle, m, drainOrbs(battle, m, v.teamId, WORDLY348.plunderDrain, PASSIVE_NAME), "再次施加掠火");
}

function cost(battle: any, self: Entity, sk: any, base: number): number {
  if (!bettingActive() || !(base >= 0) || !isSkillCast(sk) || !hasPlunder(self)) return base;
  const next = base + WORDLY348.plunderCost;
  if (!PAY_WHAT_IS_LEFT.has(String((sk?.ir ?? sk)?.id))) return next;
  return Math.min(next, Math.max(base, Number(battle?.teams?.[self.teamId]?.orbs?.current ?? 0)));
}

/** One running action: was the actor marked when it began, and what had its side paid by then. */
interface Frame { readonly actorId: number; readonly marked: boolean; readonly paid: number }
const frames = new WeakMap<object, readonly Frame[]>();

function openFrame(battle: any, ctx: any): void {
  const a: Entity | undefined = ctx?.actor;
  if (!a) return;
  frames.set(battle, [...(frames.get(battle) ?? []), { actorId: a.id, marked: hasPlunder(a), paid: paidSoFar(battle, a.teamId) }]);
}

/** The chosen skill ended as the basic attack (onibi short). Hand-written skills keep no cast record. */
function fellBack(a: Entity, sk: any, type: unknown, paid: number): boolean {
  const rec = castRecordOf(a, sk?.name);
  if (rec) return rec.fellBack;
  return type !== TurnType.PSEUDO_TURN && Number(sk?.cost ?? 0) > 0 && paid === 0;
}

function onSkillEnd(battle: any, ctx: any): void {
  const a: Entity | undefined = ctx?.actor;
  if (!bettingActive() || !a || !isSkillCast(ctx?.skill)) return;
  const frame = (frames.get(battle) ?? []).at(-1);
  const mine = frame?.actorId === a.id ? frame : null;
  const paid = mine ? paidSoFar(battle, a.teamId) - mine.paid : 0;
  if (fellBack(a, ctx.skill, ctx.type, paid)) return;
  if (mine?.marked) {
    for (const st of [...a.statuses]) {
      if (st.def.id !== PLUNDER_ID || !a.expireStatus(st)) continue;
      battle.trace.push({ t: "STATUS_REMOVE", id: a.id, status: PLUNDER_ID, name: "掠火", by: "CONSUMED", src: st.sourceId, skill: ctx.skill.name });
    }
    const foe = collectorOf(battle, 1 - a.teamId);
    if (foe) collect(battle, foe, paid, "掠火单位施放技能消耗");
  }
  const m = collectorOf(battle, a.teamId);
  if (m && m.id !== a.id && !isSummonUnit(a)) collect(battle, m, WORDLY348.allyCastOnibi, "其他友方施放技能");
}

// ───────────────────────── skills ─────────────────────────

/** Lamp of Death's Decree: 231% on the target, 125% on the others, then the marks. */
function lamp(x: any): Hook {
  return {
    kind: "WORDLY348_LAMP",
    run: async (battle, m, hurt, primary) => {
      const foes = targetableFoes(battle, m);
      const main = primary?.alive && isVictim(m, primary) ? primary : foes[0];
      if (!main) return;
      const all = [main, ...foes.filter(v => v !== main)];
      hurt.push(...all.filter(v => !hurt.includes(v)));
      await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, async () => {
        for (const v of all) {
          if (!v.alive) continue;
          await battle.damage(m, v, m.prop("atk") * (v === main ? WORDLY348.mainRatio : WORDLY348.otherRatio) / 100, DamageType.NORMAL, 1, x.lifesteal ?? null);
        }
      });
      await plunder(battle, m, main, x.name, true);
      for (const v of pickOthers(battle, all.slice(1))) await plunder(battle, m, v, x.name, false);
    },
  };
}

/** Two random other enemies, those without Fire Plunder first (it does not work on summons). */
function pickOthers(battle: any, others: Entity[]): Entity[] {
  const picked: Entity[] = [];
  while (picked.length < WORDLY348.randomMarks) {
    const left = others.filter(v => v.alive && !isSummonUnit(v) && !picked.includes(v));
    const fresh = left.filter(v => !hasPlunder(v));
    const pool = fresh.length ? fresh : left;
    if (!pool.length) break;
    battle.rng.expect("wordly348_mark");
    picked.push(battle.rng.pick(pool) as Entity);
  }
  return picked;
}

function damageHook(x: any): Hook | null {
  return bettingActive() && x?.id === LAMP_ID ? lamp(x) : null;
}

let costFn: ((battle: any, self: Entity, sk: any) => number) | null = null;
async function costOfSkill(battle: any, self: Entity, sk: any): Promise<number> {
  costFn ??= (await import("./betting-mechanics.ts")).bettingCostOf;
  return Number(costFn(battle, self, sk));
}

/** 4 hits of 1200% ATK, each split evenly among the enemies alive when it starts. */
async function strikeTale(battle: any, m: Entity): Promise<void> {
  for (let h = 1; h <= WORDLY348.taleHits && m.alive; h++) {
    const foes = targetableFoes(battle, m);
    if (!foes.length) return;
    await battle.withinResolution({ id: "HIT:" + TALE_NAME + "#" + h, type: "HIT" }, async () => {
      for (const v of foes) {
        if (v.alive) await battle.damage(m, v, m.prop("atk") * WORDLY348.taleRatio / 100 / foes.length, DamageType.NORMAL, 1, null);
      }
    });
  }
}

/** The extra skill, built on Lamp of Death's Decree (same all-enemy scope and AI profile). */
function finalTale(lampSkill: any): any {
  const ir = { ...lampSkill.ir, id: TALE_ID, name: TALE_NAME, cost: WORDLY348.taleCost, hits: WORDLY348.taleHits,
    damage: [{ ratio: WORDLY348.taleRatio, type: DamageType.NORMAL, base: "atk" }], statusRefs: [], statusRefConditionOnly: [],
    statusRefClauses: [], levelScale: [], targeting: ["敌方全体"],
    sentences: [{ text: "消耗收集的全部鬼火，连续攻击敌方全体4次，每次造成攻击1200%伤害，伤害平均分配给全体敌方", kind: "PARSED" }] };
  const sk: any = {
    name: TALE_NAME, cost: WORDLY348.taleCost, selectable: true, index: 3, aiProfile: lampSkill.aiProfile, ir,
    pickTarget: (_battle: any, _self: Entity, enemies: Entity[]) => (enemies ?? []).find(v => v.alive) ?? null,
    execute: async (battle: any, self: Entity, target: Entity, _ctx?: any, opts?: { free?: boolean }) => {
      self.usedSkills.add(TALE_NAME);
      const need = await costOfSkill(battle, self, sk), free = !!opts?.free;
      battle.trace.push({ t: "SKILL_CAST", actor: self.id, skill: TALE_NAME, cost: need, target: target?.id ?? null, hits: WORDLY348.taleHits });
      const paid = await payOrFallback(battle, self, sk, need, target, free);
      recordCast(self, TALE_NAME, { targetId: target?.id ?? -1, paid: paid && !free ? need : 0, fellBack: !paid });
      if (!paid) return;
      battle.trace.push({ t: "ONIBI_CONSUMED", actor: self.id, amount: collected(self), skill: TALE_NAME });
      setNote(self, N_COUNT, 0);
      await strikeTale(battle, self);
      syncTable(battle, self);
    },
  };
  return sk;
}

async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || x?.id !== "348_01" || !isWordly(self)) return false;
  await plunder(battle, self, target, x.name, false);
  return false;
}

/** KB AI: Final Tale once unlocked, else Lamp of Death's Decree; the basic attack when onibi are short. */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isWordly(self)) return null;
  syncTable(battle, self);
  const can = (sk: any): boolean => !!sk && battle.teams[self.teamId].orbs.canPay(costOf(sk));
  const tale = skillById(self, TALE_ID), lampSkill = skillById(self, LAMP_ID), basic = skillById(self, "348_01");
  if (can(tale)) return { skill: tale, rule: "浮世青行灯: 解锁后 → 浮世终话 (KB AI)" };
  if (!tale && can(lampSkill)) return { skill: lampSkill, rule: "浮世青行灯: 未解锁4技能 → 告死暝灯 (KB AI)" };
  return basic ? { skill: basic, rule: "浮世青行灯: 鬼火不足 → 浮光" } : null;
}

// ───────────────────────── installation ─────────────────────────

function onOwnTurnEnd(battle: any, m: Entity, ctx: any): void {
  if (ctx?.actor?.id !== m.id || (ctx.type !== TurnType.NORMAL && ctx.type !== TurnType.NEW_TURN)) return;
  if (collectorOf(battle, m.teamId)?.id === m.id) battle.advanceOrbGauge(m.teamId, WORDLY348.gaugePush, PASSIVE_NAME + "·L5", m.id);
}

function installGlobals(battle: any, units: Entity[]): void {
  installTurnTracker(battle);
  for (const teamId of [0, 1]) wrapPool(battle, teamId);
  ensureGlobalHandler(battle, "betting:348:open", EV.SKILL_SELECT, (ctx: any) => openFrame(battle, ctx));
  ensureGlobalHandler(battle, "betting:348:close", EV.ACTION_END, () => { frames.set(battle, (frames.get(battle) ?? []).slice(0, -1)); });
  ensureGlobalHandler(battle, "betting:348:cast", EV.SKILL_END, (ctx: any) => onSkillEnd(battle, ctx));
  const refreshAll = () => { for (const m of units) refreshUndying(battle, m); };
  ensureGlobalHandler(battle, "betting:348:turn", EV.TURN_START, refreshAll);   // summons that entered meanwhile
  ensureGlobalHandler(battle, "betting:348:revive", EV.REVIVE, refreshAll);
  ensureGlobalHandler(battle, "betting:348:death", EV.DEATH, (ctx: any) => {
    const m = units.find(u => u.id === ctx?.target?.id);
    if (!m) return;
    setNote(m, N_PENDING, null);
    refreshUndying(battle, m);
  });
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isWordly);
  if (!units.length) return [];
  plunderDef(); undyingDef();
  installGlobals(battle, units);
  return units.map(m => {
    registerOwnerHandler(battle, "betting:348:free:" + m.id, m.id, FREE_EVENT, () => castPending(battle, m), "SELF", { passive: false });
    registerOwnerHandler(battle, "betting:348:turn-end:" + m.id, m.id, EV.TURN_END, (ctx: any) => onOwnTurnEnd(battle, m, ctx), "SELF", { passive: true });
    syncTable(battle, m);
    refreshUndying(battle, m);
    return { entityId: m.id, mechanic: "掠火 Fire Plunder (+1 onibi on the next skill; re-applied ⇒ -2 onibi) · 茕灯焕夜 collects ally gains / overflow / ally casts / marked costs: 不熄 +1% ATK & DEF to allies per onibi (max 100), every 30 a free 告死暝灯, 100 ⇒ 浮世终话 4 × 1200% split · onibi bar reward +1, +1 slot at her turn end" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "348_01": { note: "浮光: Fire Plunder (bearer turns, extra cost, repeat drain) is applied by betting-wordly-aoandon348.ts", patch: { statusRefConditionOnly: [0] } },
    "348_02": { note: "茕灯焕夜: '扣除2点鬼火' is a drain of the enemy side and the marks are run by betting-wordly-aoandon348.ts, not a self gain", patch: { orb: { gain: 0, cost: -1 }, statusRefConditionOnly: [0, 1, 2] } },
    "348_03": { note: "告死暝灯: 231% target / 125% others in one hit each; Fire Plunder on the target and 2 random others (betting-wordly-aoandon348.ts)",
      patch: { damage: [{ ratio: WORDLY348.mainRatio, type: "NORMAL", base: "atk" }, { ratio: WORDLY348.otherRatio, type: "NORMAL", base: "atk" }], damageSegments: null, statusRefConditionOnly: [0, 1, 2] } },
  }),
  cost,
  damageHook,
  afterCast,
  ruleSkill,
  install,
};
