// compile/betting-oshiroibaba.ts — 粉婆婆 (SR 384, Global "Oshiroibaba") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 384_01..384_03 (+ upgrade lines), buff 3843_1 粉妆 (Powdered Makeup:
// "【减益、状态】上限7层，持续2回合。回合开始前每层造成攻击45%的间接伤害，满7层时，回合结束后减少5层并有100%基础概率
// 封印御魂效果，持续1回合。"); data/kb/en-text.json (Global: Cheek Color: Snow / Eye Color: Rouge / Lip Color: Crimson,
// same meaning); data/kb/ai.json row 384 (cast skill 3, no condition).
// Before this module the compiled IR cast Lip Color: Crimson as an immediate 45% ATK indirect hit on every enemy and
// applied the KB Powdered Makeup twice (4 stacks, no damage over time, soul seal from the first stack, counted on
// Oshiroibaba's turns); Cheek Color: Snow L5, the whole Eye Color: Rouge passive and the L2-L4 lines did nothing.
//   颊之色·雪 Cheek Color: Snow (384_01) · 100% ATK (L5, compiled, kept) on the target; L5 the attack applies 1 stack of
//        Powdered Makeup (contested, afterCast on the enemy her basic attack damaged).
//   眸之色·嫣 Eye Color: Rouge (384_02) · passive (sealed by passive suppression): each time a bearer of her Powdered
//        Makeup receives HP recovery (heal / recovery) or an action bar increase, +1 stack (cap 7), at most 2 stacks per
//        bearer per action; every stack on a unit cuts the damage that unit deals to Oshiroibaba by 5%.
//   唇之色·赤 Lip Color: Crimson (384_03, 2 onibi — L5, generated patch) · 3 stacks of Powdered Makeup on every enemy
//        (contested), 2 bearer turns (+1 when applied in the bearer's own turn), cap 7. Powdered Makeup: at the start
//        of each of the bearer's turns, stacks × 45% of Oshiroibaba's ATK as one indirect damage instance; L3 with 4 or
//        more stacks it ignores 30 DEF; at the end of the bearer's turn with 7 stacks: L4 Oshiroibaba recovers 8% of
//        her max HP, 5 stacks are removed and the bearer's souls are sealed for 1 of its turns (100% base chance,
//        contested). L2: when Oshiroibaba is hit by an enemy's basic attack, 1 stack (L2, base 3) is removed from every
//        enemy (once per attacker per action).
//   AI (KB, compiled, kept) · Lip Color: Crimson whenever affordable, else the basic attack.
// Readings (unverified — listed in the coverage note):
//   · "4层以上" = 4 or more stacks; "每层…忽视30点防御" = the tick ignores 30 DEF (not 30 per stack), the stacks tick as
//     one damage instance (one crit roll).
//   · "每次最多附加2层" = at most 2 extra stacks per bearer per action (heal + bar increase in one action ⇒ 2); a heal
//     on a full-HP bearer still counts; the extra stacks are not contested and keep the current duration.
//   · Powdered Makeup outlives Oshiroibaba (the ticks keep using her ATK); the soul seal is a dispellable debuff; the
//     basic-attack removal counts only enemy skills of 0 onibi (basic attacks, counters with the basic attack).
//   · A new Powdered Makeup application (skill 3 / basic L5) refreshes the duration to 2 bearer turns.
// Engine note: the onibi-short fallback of Lip Color: Crimson never reaches its damage hook (nothing applied); the
// basic attack's L5 stack runs in afterCast (also when it is the fallback of skill 3).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage, healTarget } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, applyContested,
  setStackedStatus, stacksOn, entityById, untargetableInBetting, passiveSuppressed, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker, currentSkillOf } from "./betting-scope.ts";
import { onBarIncrease } from "./betting-bar.ts";

export const OSHIROI = Object.freeze({
  basicStacks: 1, castStacks: 3, cap: 7, turns: 2,
  tickRatio: 0.45, defIgnore: 30, defIgnoreAt: 4,
  fullAt: 7, fullDrop: 5, sealP: 1, sealTurns: 1, fullHeal: 0.08,
  cutPerStack: 0.05, extraPerAction: 2, hitRemove: 1,
});
export const POWDER_ID = "bet:3843_1", SEAL_ID = "bet:384_soulseal";
const TICK_TAG = STATUS_TICK_TAG + "384";

export const powderDef = () => markDef({ id: POWDER_ID, name: "粉妆", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true,
  desc: "【减益、状态】上限7层，持续2回合。回合开始前每层造成攻击45%的间接伤害（4层以上忽视30点防御），满7层时，回合结束后减少5层并有100%基础概率封印御魂效果，持续1回合。" } as any, StatusBook);
export const sealDef = () => markDef({ id: SEAL_ID, name: "封印御魂", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, suppressSoul: true, desc: "粉妆满7层：御魂效果被封印，持续1回合。" } as any, StatusBook);

export const isOshiroibaba = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "384_02") && !!skillById(e, "384_03");
export const powderOn = (v: Entity, src: number | null = null): number => stacksOn(v, POWDER_ID, src);
const turnsFor = (battle: any, v: Entity, n: number): number => (inOwnTurn(battle, v) ? n + 1 : n);
const livingEnemies = (battle: any, k: Entity): Entity[] =>
  (battle.enemiesOf(k.teamId) as Entity[]).filter(e => e.alive && !untargetableInBetting(e));
const realTurn = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";

/** Contested Powdered Makeup application (stacks merge, cap 7, duration refreshed). */
export async function applyPowder(battle: any, k: Entity, v: Entity, stacks: number, skill: string): Promise<boolean> {
  return applyContested(battle, k, v, powderDef(), null, turnsFor(battle, v, OSHIROI.turns), [],
    { skill, ref: POWDER_ID, stacks, cap: OSHIROI.cap });
}

/** Sets the stack count of `k`'s Powdered Makeup on `v` without touching its duration (0 removes it). */
function setPowder(battle: any, k: number, v: Entity, n: number, skill: string): number {
  const next = setStackedStatus(v, powderDef(), n, OSHIROI.cap, k, [], 0);
  battle.trace.push({ t: "STACKS", id: v.id, status: POWDER_ID, name: "粉妆", stacks: next, src: k, skill });
  return next;
}

// ───────────────────────── Lip Color: Crimson ─────────────────────────

function crimson(x: any): Hook {
  const name = x.name ?? "唇之色·赤";
  return {
    kind: "OSHIROI384_CRIMSON",
    run: async (battle, k, hurt) => {
      for (const v of livingEnemies(battle, k)) {
        if (!hurt.includes(v)) hurt.push(v);
        if (v.alive && k.alive) await applyPowder(battle, k, v, OSHIROI.castStacks, name);
      }
    },
  };
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "384_03") return null;
  return crimson(x);
}

// ───────────────────────── Cheek Color: Snow L5 ─────────────────────────

/** Enemy last damaged by each Oshiroibaba's basic attack (read and cleared by afterCast). */
const LAST_HIT = new WeakMap<Entity, number>();

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || x?.id !== "384_01" || !isOshiroibaba(self)) return false;
  const id = LAST_HIT.get(self);
  LAST_HIT.delete(self);
  const v = id === undefined ? null : entityById(battle, id);
  if (v?.alive && self.alive && v.teamId !== self.teamId) await applyPowder(battle, self, v, OSHIROI.basicStacks, (x.name ?? "颊之色·雪") + "·L5");
  return false;
}

// ───────────────────────── Powdered Makeup (status rules) ─────────────────────────

/** DEF ignored by the tick being dealt right now (read by the BEFORE_DAMAGE handler). */
const TICK_IGNORE = new WeakMap<object, number>();

async function tickPowder(battle: any, v: Entity): Promise<void> {
  for (const st of v.statuses.filter(s => s.def.id === POWDER_ID)) {
    const src = entityById(battle, st.sourceId);
    if (!src || !v.alive || !(st.stacks > 0)) continue;
    const ignore = st.stacks >= OSHIROI.defIgnoreAt ? OSHIROI.defIgnore : 0;
    TICK_IGNORE.set(battle, ignore);
    try {
      await dealDamage(battle, { source: src, target: v, base: src.prop("atk") * OSHIROI.tickRatio * st.stacks, rate: 1, type: DamageType.INDIRECT, skillTag: TICK_TAG } as any);
    } finally { TICK_IGNORE.delete(battle); }
  }
}

function tickDefIgnore(battle: any, ctx: any): void {
  const ignore = TICK_IGNORE.get(battle) ?? 0;
  const res = ctx?.result, dst: Entity | undefined = ctx?.input?.target;
  if (!(ignore > 0) || !res || !dst || ctx?.input?.skillTag !== TICK_TAG) return;
  const old = Number(res.defenseMultiplier), def = Math.max(0, dst.prop("def"));
  if (!(old > 0 && old < 1 && def > 0)) return;
  const next = 300 / (300 + Math.max(0, def - ignore));
  res.final *= next / old;
  res.defenseMultiplier = next;
}

/** End of the bearer's turn with 7 stacks: L4 heal of the source, −5 stacks, soul seal (100% base, contested). */
async function fullPowder(battle: any, v: Entity): Promise<void> {
  for (const st of v.statuses.filter(s => s.def.id === POWDER_ID && s.stacks >= OSHIROI.fullAt)) {
    const src = entityById(battle, st.sourceId);
    if (!src) continue;
    if (src.alive) {
      battle.trace.push({ t: "PASSIVE_PROC", actor: src.id, skill: "唇之色·赤·L4", target: v.id, effect: "粉妆7层的目标回合结束，恢复自身8%生命上限" });
      await healTarget(battle, src, src, src.maxHp * OSHIROI.fullHeal, { recover: true });
    }
    if (!v.alive) continue;
    setPowder(battle, src.id, v, st.stacks - OSHIROI.fullDrop, "粉妆·满层");
    // Applied at the bearer's turn end: +1 so the seal covers its next turn (the tick follows this event).
    await applyContested(battle, src, v, sealDef(), OSHIROI.sealP, OSHIROI.sealTurns + 1, [], { skill: "粉妆·满层", ref: SEAL_ID });
  }
}

// ───────────────────────── Eye Color: Rouge (passive) ─────────────────────────

/** Extra stacks granted per bearer in the running action (key "bearer:source"). */
const EXTRA = new WeakMap<object, Map<string, number>>();
const extraOf = (battle: any): Map<string, number> => {
  let m = EXTRA.get(battle);
  if (!m) { m = new Map(); EXTRA.set(battle, m); }
  return m;
};

function rougeExtra(battle: any, k: Entity, v: Entity | undefined, why: string): void {
  if (!v?.alive || !k.alive || v.teamId === k.teamId || passiveSuppressed(k)) return;
  const n = powderOn(v, k.id);
  if (!(n > 0)) return;
  const key = v.id + ":" + k.id, m = extraOf(battle), done = m.get(key) ?? 0;
  if (done >= OSHIROI.extraPerAction) return;
  m.set(key, done + 1);
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "眸之色·嫣", target: v.id, effect: why + "，额外附加1层粉妆" });
  setPowder(battle, k.id, v, n + 1, "眸之色·嫣");
}

function damageCut(k: Entity, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, res = ctx?.result;
  if (ctx?.input?.target?.id !== k.id || !src || !res || res.ignoresModifiers || passiveSuppressed(k)) return;
  const n = powderOn(src, k.id);
  if (n > 0) res.final *= Math.max(0, 1 - OSHIROI.cutPerStack * n);
}

// ───────────────────────── L2: hit by a basic attack ─────────────────────────

const HIT_SEEN = new WeakMap<object, Set<string>>();
const hitSeen = (battle: any): Set<string> => {
  let s = HIT_SEEN.get(battle);
  if (!s) { s = new Set(); HIT_SEEN.set(battle, s); }
  return s;
};

function onDamage(battle: any, k: Entity, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target;
  if (!src || !dst) return;
  const tag = String(ctx?.input?.skillTag ?? "");
  if (src.id === k.id && dst.teamId !== k.teamId && ctx?.result?.type === DamageType.NORMAL && !tag.startsWith(STATUS_TICK_TAG)) {
    LAST_HIT.set(k, dst.id);   // Cheek Color: Snow L5 target
    return;
  }
  if (dst.id !== k.id || src.teamId === k.teamId) return;
  const sk = currentSkillOf(battle, src);
  if (!sk || Number(sk.cost) !== 0) return;
  const key = k.id + ":" + src.id + ":" + sk.name;
  if (hitSeen(battle).has(key)) return;
  hitSeen(battle).add(key);
  const foes = livingEnemies(battle, k).filter(v => powderOn(v, k.id) > 0);
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "唇之色·赤·L2", target: src.id, effect: "受到普通攻击，移除敌方全体1层粉妆" });
  for (const v of foes) setPowder(battle, k.id, v, powderOn(v, k.id) - OSHIROI.hitRemove, "唇之色·赤·L2");
}

// ───────────────────────── install ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isOshiroibaba);
  if (!units.length) return out;
  installTurnTracker(battle);
  const clearWindows = () => { extraOf(battle).clear(); hitSeen(battle).clear(); };
  ensureGlobalHandler(battle, "betting:384:window", EV.ACTION_START, clearWindows);
  ensureGlobalHandler(battle, "betting:384:tick", EV.TURN_START, async (ctx: any) => {
    clearWindows();
    const v: Entity | undefined = ctx?.actor;
    if (v?.alive && realTurn(ctx)) await tickPowder(battle, v);
  });
  ensureGlobalHandler(battle, "betting:384:full", EV.TURN_END, async (ctx: any) => {
    const v: Entity | undefined = ctx?.actor;
    if (v && realTurn(ctx)) await fullPowder(battle, v);
  });
  ensureGlobalHandler(battle, "betting:384:defignore", EV.BEFORE_DAMAGE, (ctx: any) => tickDefIgnore(battle, ctx));
  for (const k of units) {
    registerOwnerHandler(battle, "betting:384:cut:" + k.id, k.id, EV.BEFORE_DAMAGE, (ctx: any) => damageCut(k, ctx), "ALL", { passive: true });
    registerOwnerHandler(battle, "betting:384:heal:" + k.id, k.id, EV.HEAL, (ctx: any) => rougeExtra(battle, k, ctx?.target, "受到生命回复"), "ALL", { passive: true });
    registerOwnerHandler(battle, "betting:384:recover:" + k.id, k.id, EV.RECOVER, (ctx: any) => rougeExtra(battle, k, ctx?.target, "受到生命回复"), "ALL", { passive: true });
    onBarIncrease(battle, "384:rouge:" + k.id, (v: Entity) => rougeExtra(battle, k, v, "行动条增加"));
    registerOwnerHandler(battle, "betting:384:hit:" + k.id, k.id, EV.DAMAGE, (ctx: any) => onDamage(battle, k, ctx), "ALL", { passive: false });
    out.push({ entityId: k.id, mechanic: "颊之色·雪 100% + L5 1 Powdered Makeup · 眸之色·嫣 passive (+1 stack per heal / bar increase, ≤2 per action; −5% damage to her per stack) · 唇之色·赤 3 stacks on every enemy (2 turns, cap 7): 45% ATK per stack at the bearer's turn start (≥4 stacks ignore 30 DEF), 7 stacks at turn end ⇒ heal her 8%, −5 stacks, soul seal 1 turn; hit by a basic attack ⇒ −1 stack on every enemy" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "384_02": { note: "眸之色·嫣: the extra stacks and the per-stack damage cut are a passive run in betting-oshiroibaba.ts (inert 3843_1 slots made condition-only)", patch: { statusRefConditionOnly: [0, 1, 2, 3] } },
    "384_03": { note: "唇之色·赤: Powdered Makeup (3 stacks, cap 7, 45% ATK per stack at the bearer's turn start, L3 DEF ignore, 7-stack soul seal + L4 heal) and the L2 basic-attack removal run in betting-oshiroibaba.ts (compiled immediate 45% indirect hit replaced by the damage hook; compiled double 3843_1 application and the 'remove any status x99' purge removed); cost 2 (L5) from the generated patch", patch: { statusRefConditionOnly: [0, 1], purge: [] } },
  }),
  damageHook,
  afterCast,
  install,
};
