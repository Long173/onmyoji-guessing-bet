// compile/betting-nekogawa.ts — 猫川 (SSR 569, Global "Nekogawa") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 569_01..569_03 (+ upgrade lines), tips_5691 别馆私汤 (Private Villa Spring),
// tips_20 恢复 (recovery), tips_3 控制效果, tips_7 先机 (Upper Hand); data/kb/en-text.json (Global: Test the Temperature /
// Welling Spring / Marrow Cleansing, same meaning); KB AI row 569 ("存在猫砂盆 → 普攻", "不存在猫砂盆 → 3技能"; 1技能
// "优先选择血量低于40%的敌方单位"). Before this module the compiled IR placed the spring (HP 550% ATK, 100% DEF, immune to
// debuffs / controls, no action) but nothing else: no aura, no passing heal, no Spring Cat attacks, no recast effect,
// no L2..L5 lines; the passive carried two ally DISPEL slots that never ran.
//   探温 Test the Temperature (569_01) · 2 × 62% ATK (L5, compiled ratio) on the target; ×2 coefficient (124%) while
//        his Private Villa Spring is on the field.
//   泉涌 Welling Spring (569_02, passive, sealed by passive suppression) · an ally (non-summon) passing the spring on the
//        action bar (the 70% mark) gets hot spring healing: recovers 98% of Nekogawa's ATK (×2 for himself, L2) and 100%
//        (L5) dispels 1 dispellable control, else 1 dispellable debuff.
//   洗筋伐髓 Marrow Cleansing (569_03, 2 onibi) · summons the spring (tips_5691: fixed at 70% of the bar, HP 550% of
//        his ATK, 100% DEF, immune to debuffs / controls, no action). While it is on the field: his basic coefficient
//        ×2 and every ally's basic-attack damage +50% (L4). Summoned again ⇒ the spring recovers 100% HP and every ally
//        gets one hot spring healing. L3: when he passes the spring he counts as reaching the end of the bar (acts at
//        once). L5 Upper Hand: cast at battle start (free).
//   Spring Cat (tips_5691) · while the spring can act (always: immune to controls), every 6 basic attacks used by
//        allies ⇒ 6 hits of 125% ATK on random enemies, enemy souls not triggered, then the spring is summoned again
//        (the recast effect above).
//   AI (KB, hand-written) · spring on the field ⇒ basic; else Marrow Cleansing (onibi permitting; not when another
//        summon holds the team's slot); else basic. Basic target: compiled (below 40% HP first, kept).
// Readings (unverified, listed in the coverage note):
//   · "Passing" = moving forward across 70% of the bar, by natural advance or a bar pull (a push back below and a new
//     crossing heals again); crossings are healed at the next safe point (the next turn start / skill end / action
//     end), in crossing-time order. The bar wrapper is per battle (same technique as betting-enmusubi.ts).
//   · L3 jump: his bar is set to the end when he crosses 70%; a locked bar (bind / banish) does not jump.
//   · The passive seal stops the passing heal only (not the aura, the L3 jump, the Spring Cat or the recast heal);
//     the recast heal is not doubled for him (L2 names passing only).
//   · Spring Cat hits: Nekogawa is the damage source (his current ATK, crit, own souls), NORMAL damage, one random
//     targetable enemy per hit. Basic attacks counted = attack skills ending _01 with 0 onibi used by non-summon
//     allies (him, counters and assists included); the count restarts at every (re)summon.
//   · "+50% basic-attack damage" is a separate final multiplier.
//   · The spring is removed when Nekogawa dies (the passive / its source is gone); a revived Nekogawa casts it again.
// The spring is a targetable summon: enemies can hit and destroy it (its HP / DEF matter).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV } from "../kernel/types.ts";
import { healTarget } from "../kernel/damage.ts";
import { isActionPrevented } from "../kernel/status.ts";
import { removeSummon } from "../kernel/summon.ts";
import { GOAL } from "../kernel/timeline.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, registerOwnerHandler, ensureGlobalHandler, noteValue, setNote,
  isControlDef, isDebuffOrControl, passiveSuppressed, withEnemiesSuppressed, untargetableInBetting, isVictim
} from "./betting-shared.ts";
import { currentSkillOf } from "./betting-scope.ts";
import { randomHitTarget } from "./betting-random-hit.ts";

export const NEKO = Object.freeze({
  basicRatio: 62, auraBasicMult: 2, allyBasicDmg: 0.5,
  healAtk: 0.98, selfHealMult: 2, dispelChance: 1,
  line: 0.7, catEvery: 6, catHits: 6, catRatio: 1.25,
  springHpAtk: 5.5, springDef: 1,
});

export const SPRING_TIPS = "5691";
const N_BASICS = "569:basics=";
const EPS = 1e-6;
const LINE = GOAL * NEKO.line;

export const isNekogawa = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "569_02") && !!skillById(e, "569_03");
const isBasic = (sk: any): boolean => !!sk && Number(sk.cost) === 0 && /_01$/.test(String(sk.ir?.id ?? sk.id ?? ""));
const find = (battle: any, id: number): Entity | null => (battle.allEntities() as Entity[]).find(x => x.id === id) ?? null;

/** The living Private Villa Spring of this Nekogawa, or null. */
export function springOf(battle: any, k: Entity): Entity | null {
  return ((battle.teams[k.teamId]?.summons ?? []) as Entity[])
    .find(s => s.alive && (s.notes ?? []).includes("summon:" + SPRING_TIPS) && (s.notes ?? []).includes("summon:owner=" + k.id)) ?? null;
}

/** Living Nekogawa of this team whose spring is on the field (first one), with the spring. */
function teamSpring(battle: any, teamId: number): { k: Entity; s: Entity } | null {
  for (const k of (battle.teams[teamId]?.members ?? []) as Entity[]) {
    if (!k.alive || !isNekogawa(k)) continue;
    const s = springOf(battle, k);
    if (s) return { k, s };
  }
  return null;
}

export const basicsCounted = (s: Entity | null): number => (s ? Number(noteValue(s, N_BASICS) ?? 0) : 0);

const foesOf = (battle: any, k: Entity): Entity[] =>
  (battle.enemiesOf(k.teamId) as Entity[]).filter(e => e.alive && !isSummonUnit(e) && !untargetableInBetting(e));

// ───────────────────────── hot spring healing ─────────────────────────

function dispelOne(battle: any, k: Entity, m: Entity, skill: string): boolean {
  const pool = m.statuses.filter(s => s.def.dispellable && isDebuffOrControl(s.def));
  const st = pool.find(s => isControlDef(s.def)) ?? pool[0];
  if (!st || !m.dispel(st.def.id)) return false;
  const what = isControlDef(st.def) ? "CONTROL" : "DEBUFF";
  battle.trace.push({ t: "STATUS_REMOVE", id: m.id, status: st.def.id, name: st.def.name, by: "DISPEL", side: "ALLY", what, src: k.id, skill });
  battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: m, status: st.def.id, name: st.def.name, by: "DISPEL", side: "ALLY", what, src: k.id, skill }, m.id, m.teamId);
  return true;
}

/** Hot spring healing: recovers 98% of Nekogawa's ATK (× mult), then 100% (L5) dispels 1 control, else 1 debuff. */
export async function hotSpring(battle: any, k: Entity, m: Entity, mult: number, why: string): Promise<number> {
  if (!m.alive) return 0;
  const healed = await healTarget(battle, k, m, k.prop("atk") * NEKO.healAtk * mult, { recover: true });
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "泉涌", target: m.id, effect: "温泉疗愈：恢复猫川攻击98%" + (mult !== 1 ? "×" + mult : "") + "的生命并驱散1个控制/减益", healed, reason: why });
  if (NEKO.dispelChance >= 1 || battle.rng.testHit(NEKO.dispelChance)) dispelOne(battle, k, m, "泉涌");
  return healed;
}

// ───────────────────────── spring: summon / recast ─────────────────────────

async function summonSpring(battle: any, k: Entity, why: string): Promise<Entity | null> {
  const s: Entity | null = battle.addSummon(k, {
    tipsId: SPRING_TIPS, name: "别馆私汤", hp: { prop: "atk", ratio: NEKO.springHpAtk }, inheritInitialStats: false,
    noAction: true, suppressSoul: false, suppressPassive: false, immuneTo: ["DEBUFF", "CONTROL"],
    inherit: [{ prop: "def", ratio: NEKO.springDef }], spdBonus: null, auras: [],
    evidence: "tips_5691：固定在行动条70%的位置，免疫减益和控制效果，继承猫川攻击550%的生命值和100%防御，无法行动。",
  }, { hasSkills: false });
  if (!s) {
    battle.trace.push({ t: "SUBCAST", actor: k.id, ref: "569_03", skill: "洗筋伐髓", clause: "召唤别馆私汤失败（召唤位已占用）", reason: why });
    return null;
  }
  setNote(s, N_BASICS, 0);
  battle.trace.push({ t: "SUBCAST", actor: k.id, ref: "569_03", skill: "洗筋伐髓", summon: s.id, clause: "召唤别馆私汤（行动条70%）", reason: why });
  return s;
}

/** "再次召唤别馆私汤时": the spring recovers 100% HP and every ally gets one hot spring healing. */
export async function resummon(battle: any, k: Entity, s: Entity, why: string): Promise<void> {
  setNote(s, N_BASICS, 0);
  battle.trace.push({ t: "SUBCAST", actor: k.id, ref: "569_03", skill: "洗筋伐髓", summon: s.id, clause: "再次召唤别馆私汤：恢复其100%生命，友方全体享受1次温泉疗愈", reason: why });
  await healTarget(battle, k, s, s.maxHp, { recover: true });
  for (const m of (battle.teams[k.teamId].members as Entity[]).filter(a => a.alive && !isSummonUnit(a))) {
    if (!k.alive) break;
    await hotSpring(battle, k, m, 1, why);
  }
}

/** Marrow Cleansing: summon the spring, or the recast effect when it is already on the field. */
export async function castMarrow(battle: any, k: Entity, why: string): Promise<void> {
  if (!k.alive) return;
  const s = springOf(battle, k);
  if (s) await resummon(battle, k, s, why);
  else await summonSpring(battle, k, why);
}

/** Spring Cat: 6 × 125% ATK on random enemies (enemy souls suppressed), then the spring is summoned again. */
export async function springCat(battle: any, k: Entity, s: Entity): Promise<void> {
  setNote(s, N_BASICS, 0);
  battle.trace.push({ t: "PASSIVE_PROC", actor: s.id, skill: "泉水化猫", effect: "友方普攻6次：泉水化猫攻击6次，每次对随机敌方造成攻击125%伤害（不触发敌方御魂）", owner: k.id });
  await withEnemiesSuppressed(battle, k, { soul: true, passive: false }, () =>
    battle.withinResolution({ id: "SKILL:泉水化猫", type: "SKILL" }, async () => {
      for (let h = 0; h < NEKO.catHits; h++) {
        const pool = foesOf(battle, k);
        if (!pool.length || !k.alive) break;
        battle.rng.expect("nekogawa569_cat");
        const v: Entity = randomHitTarget(battle, k, battle.rng.pick(pool) ?? pool[0]);
        await battle.withinResolution({ id: "HIT:泉水化猫#" + (h + 1), type: "HIT" },
          () => battle.damage(k, v, k.prop("atk") * NEKO.catRatio, DamageType.NORMAL, 1, null));
      }
    }));
  if (k.alive && s.alive) await resummon(battle, k, s, "泉水化猫");
}

// ───────────────────────── action bar: passing the spring ─────────────────────────

interface BarState { pending: Array<{ id: number; t: number }> }
const barStates = new WeakMap<object, BarState>();
const barOf = (battle: any): BarState => {
  let st = barStates.get(battle);
  if (!st) { st = { pending: [] }; barStates.set(battle, st); }
  return st;
};

function noteCrossing(battle: any, id: number, t: number): void {
  const e = find(battle, id);
  if (!e?.alive || isSummonUnit(e) || !teamSpring(battle, e.teamId)) return;
  barOf(battle).pending.push({ id, t });
}

/** Heals the queued crossings (crossing-time order). */
export async function flushSpring(battle: any): Promise<void> {
  const st = barOf(battle);
  if (!st.pending.length) return;
  const list = st.pending.splice(0).sort((a, b) => a.t - b.t);
  for (const { id } of list) {
    const e = find(battle, id);
    if (!e?.alive) continue;
    const ts = teamSpring(battle, e.teamId);
    if (!ts) continue;
    if (passiveSuppressed(ts.k)) {
      battle.trace.push({ t: "PASSIVE_SKIPPED", actor: ts.k.id, skill: "泉涌", target: e.id, reason: "PASSIVE_SUPPRESSED" });
      continue;
    }
    await hotSpring(battle, ts.k, e, e.id === ts.k.id ? NEKO.selfHealMult : 1, "经过别馆私汤");
  }
}

const wrappedTl = new WeakSet<object>();
/** advance(): crossings of the 70% mark, L3 (Nekogawa reaching the spring arrives at once); shift(): pulls across it. */
function wrapTimeline(battle: any): void {
  const tl = battle.timeline;
  if (!tl || wrappedTl.has(tl)) return;
  wrappedTl.add(tl);
  const origAdvance = tl.advance.bind(tl);
  const origShift = tl.shift.bind(tl);
  const jumpers = (): Entity[] => [0, 1].map(t => teamSpring(battle, t)?.k).filter((k): k is Entity => !!k);
  tl.advance = (): number | null => {
    if (!bettingActive() || (!teamSpring(battle, 0) && !teamSpring(battle, 1))) return origAdvance();
    const snap = (tl.all() as any[]).map(e => ({ e, pos: Number(e.pos), v: Number(e.velocity()) || EPS }));
    let minT = Infinity;
    for (const x of snap) minT = Math.min(minT, (GOAL - x.pos) / x.v);
    if (!isFinite(minT)) return origAdvance();
    let jump: any = null, tJ = Infinity;
    for (const k of jumpers()) {
      const x = snap.find(y => y.e.id === k.id);
      if (!x || x.pos >= LINE - EPS || tl.isLocked(k.id)) continue;
      const t = (LINE - x.pos) / x.v;
      if (t <= minT + EPS && t < tJ) { tJ = t; jump = x; }
    }
    const dt = jump ? tJ : minT;
    for (const x of snap) if (x.pos < LINE - EPS && x.pos + x.v * dt >= LINE - EPS) noteCrossing(battle, x.e.id, (LINE - x.pos) / x.v);
    if (!jump) return origAdvance();
    for (const x of snap) x.e.pos = Math.min(x.pos + x.v * tJ, GOAL);
    jump.e.pos = GOAL;
    battle.trace.push({ t: "TIMELINE_SHIFT", id: jump.e.id, direction: "pull", percent: 1 - NEKO.line, posBefore: LINE, posAfter: GOAL, applied: true, skill: "洗筋伐髓·L3", note: "经过别馆私汤，视为到达行动条终点" });
    const id = origAdvance();
    tl.lastDt = tJ + (Number(tl.lastDt) || 0);
    return id;
  };
  tl.shift = (id: number, percent: number): boolean => {
    const before = tl.get(id)?.pos ?? null;
    const moved = origShift(id, percent);
    if (!moved || before === null || !bettingActive()) return moved;
    const ent = tl.get(id);
    if (!ent || !(before < LINE - EPS && ent.pos >= LINE - EPS)) return moved;
    const e = find(battle, id);
    const ts = e ? teamSpring(battle, e.teamId) : null;
    if (!e || !ts) return moved;
    noteCrossing(battle, id, 0);
    if (ts.k.id === id && !tl.isLocked(id) && ent.pos < GOAL) {
      const at = ent.pos;
      ent.pos = GOAL;
      battle.trace.push({ t: "TIMELINE_SHIFT", id, direction: "pull", percent: (GOAL - at) / GOAL, posBefore: at, posAfter: GOAL, applied: true, skill: "洗筋伐髓·L3", note: "经过别馆私汤，视为到达行动条终点" });
    }
    return moved;
  };
}

// ───────────────────────── hooks ─────────────────────────

/** Test the Temperature: 2 × 62%, ×2 while the spring is on the field (the +50% basic damage is the global hook). */
function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "569_01") return null;
  return { kind: "NEKOGAWA_BASIC", run: async (battle, k, hurt, primary) => {
    const v = primary && primary.alive && isVictim(k, primary) ? primary : foesOf(battle, k)[0];
    if (!v) return;
    if (!hurt.includes(v)) hurt.push(v);
    const d = x.damage?.[0];
    const base = Number(d?.ratioMax ?? d?.ratio ?? NEKO.basicRatio) / 100;
    for (let h = 0; h < Math.max(1, Number(x.hits) || 1); h++) {
      await battle.withinResolution({ id: "HIT:" + (x.name ?? x.id) + "#" + (h + 1), type: "HIT" }, async () => {
        if (!v.alive || !k.alive) return;
        const mult = isNekogawa(k) && springOf(battle, k) ? NEKO.auraBasicMult : 1;
        await battle.damage(k, v, k.prop("atk") * base * mult, d?.type ?? DamageType.NORMAL, 1, x.lifesteal ?? null);
      });
    }
  } };
}

async function afterCast(battle: any, k: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || x?.id !== "569_03" || !isNekogawa(k)) return false;
  await castMarrow(battle, k, "洗筋伐髓");
  return true;
}

/** KB AI row 569 (hand-written: the compiled rows cannot read "存在猫砂盆"). */
function ruleSkill(battle: any, k: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isNekogawa(k)) return null;
  const basic = skillById(k, "569_01"), ult = skillById(k, "569_03");
  if (springOf(battle, k)) return basic ? { skill: basic, rule: "猫川: 存在别馆私汤 → 普攻 (KB AI)" } : null;
  const team = battle.teams[k.teamId];
  const slotBusy = (team.summons ?? []).filter((s: Entity) => s.alive && s.caps.occupiesSummonSlot).length >= (team.summonSlots ?? 1);
  const can = !!ult && !slotBusy && (!(costOf(ult) > 0) || team.orbs.canPay(costOf(ult)));
  if (can) return { skill: ult, rule: "猫川: 不存在别馆私汤 → 洗筋伐髓 (KB AI)" };
  return basic ? { skill: basic, rule: slotBusy ? "猫川: 召唤位已占用 → 探温" : "猫川: 鬼火不足 → 探温" } : null;
}

// ───────────────────────── installation ─────────────────────────

function installGlobal(battle: any): void {
  wrapTimeline(battle);
  for (const code of [EV.TURN_START, EV.SKILL_END, EV.ACTION_END, EV.TURN_END]) {
    ensureGlobalHandler(battle, "betting:569:flush:" + code, code, () => flushSpring(battle));
  }
  // Every ally's basic-attack damage +50% (L4) while the spring is on the field.
  ensureGlobalHandler(battle, "betting:569:basic-dmg", EV.BEFORE_DAMAGE, (ctx: any) => {
    const src: Entity | undefined = ctx?.input?.source, res = ctx?.result;
    if (!src || !res || !(Number(res.final ?? 0) > 0) || !teamSpring(battle, src.teamId)) return;
    if (!isBasic(currentSkillOf(battle, src))) return;
    res.final *= 1 + NEKO.allyBasicDmg;
  });
  // Spring Cat: count allies' basic attacks; the 6th one triggers the cats once that skill ends.
  ensureGlobalHandler(battle, "betting:569:count", EV.SKILL_START, (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (!a || isSummonUnit(a) || !isBasic(ctx?.skill)) return;
    const ts = teamSpring(battle, a.teamId);
    if (!ts || isActionPrevented(ts.s.statusDefs())) return;
    setNote(ts.s, N_BASICS, basicsCounted(ts.s) + 1);
  });
  ensureGlobalHandler(battle, "betting:569:cat", EV.SKILL_END, async () => {
    for (const t of [0, 1]) {
      const ts = teamSpring(battle, t);
      if (ts && basicsCounted(ts.s) >= NEKO.catEvery && !isActionPrevented(ts.s.statusDefs())) await springCat(battle, ts.k, ts.s);
    }
  });
  // The spring leaves with Nekogawa.
  ensureGlobalHandler(battle, "betting:569:death", EV.DEATH, async (ctx: any) => {
    const k: Entity | undefined = ctx?.target;
    if (!k || !isNekogawa(k)) return;
    const s = springOf(battle, k);
    if (s) await removeSummon(battle, s, "OWNER_DEATH");
  });
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isNekogawa);
  if (!units.length) return out;
  installGlobal(battle);
  for (const k of units) {
    // L5 Upper Hand: Marrow Cleansing at battle start (an active-skill rule: not sealed).
    registerOwnerHandler(battle, "betting:569:senki:" + k.id, k.id, EV.BATTLE_START, () => castMarrow(battle, k, "先机"), "SELF", { passive: false });
    out.push({ entityId: k.id, mechanic: "Private Villa Spring at 70% of the bar (L5 Upper Hand summon): his basic ×2, allies' basic damage +50%, passing ⇒ recover 98% ATK (×2 self) + dispel 1 control/debuff, L3 he arrives at once; 6 ally basics ⇒ Spring Cat 6 × 125% random (no enemy souls) + resummon (spring full HP, all allies healed) · KB AI hand-written" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "569_02": { note: "泉涌: hot spring healing (passing the spring, 98% ATK, x2 self, 100% dispel) runs from betting-nekogawa.ts (compiled ally DISPEL slots of the never-cast passive removed)", patch: { purge: [] } },
    "569_03": { note: "洗筋伐髓: the spring, its aura, the recast heal, L3 bar jump, L5 Upper Hand and the Spring Cat run from betting-nekogawa.ts (compiled ON_CAST placement removed so a recast cannot be mistaken for a summon)", patch: { forms: [] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  install,
};
