// compile/betting-wenren-yixuan553.ts — 闻人翊悬 (collab SSR 553, Global "Wenren Yixuan") at max skill level.
// MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 553_01..553_03 (+ upgrade lines), buffs 5532_1 火浣 (Firecloth) / 5536_1 昭神形态
// (Deity Form), tips_1 解除 / tips_11 唯一效果 / tips_20 恢复; vdlonmyoji hero 553 for the two Deity Form skills 5534 焰缚
// and 5536 焰力千钧 (missing from the KB; no awakened text line exists there); KB AI row 553 (3技能 unconditionally).
// Before this module: 火拳 2 x 50% and the AI were right; 焰力千钧 always sent its extra hit to the first enemy; both casts
// put an inert Deity Form on her that expired at once; the whole passive (stacks, bar, form, lethal save) never ran.
//   火拳 (553_01) · 2 x 50% ATK (L5); in Deity Form 焰缚: 1 x 150% ATK (L5).
//   火浣重重 (553_02, passive, sealed by passive suppression) · each damage she deals to an enemy and (L4) each damage she
//        takes: +1 Firecloth, +4% ATK and +4% DEF each (L3), cap 25. Every 5th stack: +20% bar. On reaching 25: every
//        control effect on her removed, recovers 80% of her max HP, +100% bar, Deity Form for the rest of the battle.
//        L5 (tips_11: one per team): a lethal hit does nothing to her HP and sets Firecloth to 25.
//   焰力千钧 (553_03, 3 onibi) · 150% ATK on every enemy + 1 x 150% on a random enemy (L5); in Deity Form 2 x 90% on every
//        enemy (L4) + 3 x 120%, each on a random enemy (L5).
//   AI   · KB row 553 (焰力千钧 whenever affordable, else the basic attack) compiled correctly, kept.
// Readings (unverified — listed in the coverage note):
//   · One stack per damage instance (per hit and per target; damage fully absorbed by a shield counts), whatever its type.
//   · "每获得5层" = the count passes a multiple of 5; a lethal save pays every multiple passed on the way to 25.
//   · Firecloth and Deity Form never end and cannot be dispelled (no duration written), so 25 is reached once. The lethal
//     save needs room for a gain: it works only below 25 stacks, hence at most once per battle.
//   · A cast keeps the version it started with when Deity Form begins during its hits.
//   · Each extra hit picks its own random living enemy (targetable summons included).
// Not modelled: the Burn (灼烧) added by damage dealt in Deity Form — no source gives its damage or duration.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { healTarget } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, noteValue, setNote,
  setStackedStatus, stacksOn, clearControls, shiftBar, targetableFoes, PERSIST, isVictim
} from "./betting-shared.ts";
import { randomHitTarget } from "./betting-random-hit.ts";

export const WENREN = Object.freeze({
  basicRatio: 50, basicHits: 2, bindRatio: 150,
  ultAll: 150, ultAllHits: 1, ultRandom: 150, ultRandomHits: 1,
  formAll: 90, formAllHits: 2, formRandom: 120, formRandomHits: 3,
  cap: 25, perStack: 0.04, step: 5, stepBar: 0.2, fullHeal: 0.8, fullBar: 1,
});
export const CLOTH_ID = "bet:5532_1", FORM_ID = "bet:5536_1", GUARD_ID = "bet:553_guard";
const N_SAVED = "553:saved=";
const PASSIVE = "火浣重重", BIND = "焰缚";

const clothDef = () => markDef({ id: CLOTH_ID, name: "火浣", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "【增益、印记】每层提升自身4%的攻击与防御（L3），上限25层。" }, StatusBook);
const formDef = () => markDef({ id: FORM_ID, name: "昭神形态", category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  desc: "【通用、状态】闻人翊悬释放自身的火行之力，所有技能大幅增强。" }, StatusBook);
const guardDef = () => markDef({ id: GUARD_ID, name: "火浣重重·免死", category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  preventsLethal: "FULL", desc: "火浣重重 L5：受到致命伤害时，免疫此次伤害并获得火浣至25层。" }, StatusBook);

export const isWenren = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "553_02") && !!skillById(e, "553_03");
export const clothOf = (e: Entity): number => stacksOn(e, CLOTH_ID, e.id);
export const inDeityForm = (e: Entity): boolean => e.statuses.some(s => s.def.id === FORM_ID);

// ───────────────────────── Firecloth / Deity Form ─────────────────────────

const PER_STACK = [
  { prop: "atk", value: WENREN.perStack, mode: "ADD_RATE" as const },
  { prop: "def", value: WENREN.perStack, mode: "ADD_RATE" as const },
];

/** +n Firecloth (cap 25): +20% bar per multiple of 5 passed, Deity Form on reaching the cap. */
export async function gainCloth(battle: any, w: Entity, n: number): Promise<void> {
  if (!w.alive || !(n > 0)) return;
  const before = clothOf(w);
  const now = setStackedStatus(w, clothDef(), before + n, WENREN.cap, w.id, PER_STACK);
  if (now === before) return;
  battle.trace.push({ t: "STACKS", id: w.id, status: CLOTH_ID, name: "火浣", stacks: now, before, skill: PASSIVE, ref: "buff_5532_1" });
  const steps = Math.floor(now / WENREN.step) - Math.floor(before / WENREN.step);
  for (let i = 0; i < steps; i++) shiftBar(battle, w, WENREN.stepBar, PASSIVE);
  if (now >= WENREN.cap && !inDeityForm(w)) await enterDeityForm(battle, w);
}

async function enterDeityForm(battle: any, w: Entity): Promise<void> {
  // The status comes first: nothing below may start the entry a second time.
  const def = formDef();
  const st = w.addStatus(def, w.id, 1, PERSIST, [], 1);
  battle.trace.push({ t: "STATE_SWITCH", id: w.id, state: "昭神形态", skill: PASSIVE });
  battle.trace.push({ t: "STATUS_APPLY", src: w.id, dst: w.id, status: FORM_ID, name: def.name, category: def.category, duration: PERSIST, ref: "buff_5536_1", known: true, tag: st.tag, skill: PASSIVE });
  clearControls(battle, w, w, PASSIVE);
  await healTarget(battle, w, w, w.maxHp * WENREN.fullHeal, { recover: true });
  shiftBar(battle, w, WENREN.fullBar, PASSIVE);
}

// ───────────────────────── lethal save (L5) ─────────────────────────

/** Before each damage on her: the kernel guard is up only while the save can work (below 25, passive not sealed). */
function syncGuard(battle: any, w: Entity): void {
  const sealed = !!battle.bus.suppressProvider?.(w.id)?.passive;
  const isReady = w.alive && !sealed && noteValue(w, N_SAVED) === null && clothOf(w) < WENREN.cap;
  const guard = w.statuses.find(s => s.def.id === GUARD_ID);
  if (isReady && !guard) w.addStatus(guardDef(), w.id, 1, PERSIST, [], 1);
  if (!isReady && guard) w.expireStatus(guard);
}

/** The kernel consumed the guard on this damage (UNDYING, HP back to its value before the hit). */
async function onGuardSpent(battle: any, w: Entity): Promise<void> {
  setNote(w, N_SAVED, "used");
  battle.trace.push({ t: "PASSIVE_PROC", actor: w.id, skill: PASSIVE, effect: "受到致命伤害：免疫此次伤害，火浣至25层" });
  await gainCloth(battle, w, WENREN.cap - clothOf(w));
}

function installLethalSave(battle: any, w: Entity): void {
  /** Damage instances that met a raised guard (kernel DamageInput). */
  const guarded = new WeakSet<object>();
  ensureGlobalHandler(battle, "betting:553:guard:" + w.id, EV.BEFORE_DAMAGE, (ctx: any) => {
    if (ctx?.input?.target?.id !== w.id) return;
    syncGuard(battle, w);
    if (w.statuses.some(s => s.def.id === GUARD_ID)) guarded.add(ctx.input);
  });
  ensureGlobalHandler(battle, "betting:553:saved:" + w.id, EV.AFTER_DAMAGE, async (ctx: any) => {
    if (!ctx?.input || !guarded.delete(ctx.input) || !w.alive || w.hpZero) return;
    if (noteValue(w, N_SAVED) !== null || w.statuses.some(s => s.def.id === GUARD_ID)) return;
    await onGuardSpent(battle, w);
  });
}

// ───────────────────────── damage loops ─────────────────────────

const strike = (battle: any, w: Entity, v: Entity, ratio: number, x: any, seg: number, hit: number): Promise<unknown> =>
  battle.withinResolution({ id: "HIT:" + (x.name ?? x.id) + "#" + seg + "." + hit, type: "HIT" },
    () => battle.damage(w, v, w.prop("atk") * ratio / 100, DamageType.NORMAL, 1, x.lifesteal ?? null));

async function basic(battle: any, w: Entity, x: any, hurt: Entity[], primary?: Entity): Promise<void> {
  const v = primary?.alive && isVictim(w, primary) ? primary : targetableFoes(battle, w)[0];
  if (!v) return;
  if (!hurt.includes(v)) hurt.push(v);
  const isForm = inDeityForm(w);
  if (isForm) battle.trace.push({ t: "SKILL_VARIANT", actor: w.id, skill: x.name, variant: BIND, reason: "昭神形态" });
  const ratio = isForm ? WENREN.bindRatio : WENREN.basicRatio;
  for (let h = 1; h <= (isForm ? 1 : WENREN.basicHits); h++) {
    if (v.alive && w.alive) await strike(battle, w, v, ratio, x, 1, h);
  }
}

async function ultimate(battle: any, w: Entity, x: any, hurt: Entity[]): Promise<void> {
  const isForm = inDeityForm(w);
  if (isForm) battle.trace.push({ t: "SKILL_VARIANT", actor: w.id, skill: x.name, variant: "焰力千钧（强化）", reason: "昭神形态" });
  const [all, allHits, random, randomHits] = isForm
    ? [WENREN.formAll, WENREN.formAllHits, WENREN.formRandom, WENREN.formRandomHits]
    : [WENREN.ultAll, WENREN.ultAllHits, WENREN.ultRandom, WENREN.ultRandomHits];
  const foes = targetableFoes(battle, w);
  hurt.push(...foes.filter(v => !hurt.includes(v)));
  for (let h = 1; h <= allHits; h++) {
    for (const v of foes) if (v.alive && w.alive) await strike(battle, w, v, all, x, 1, h);
  }
  for (let h = 1; h <= randomHits; h++) {
    const pool = targetableFoes(battle, w);
    if (!pool.length || !w.alive) return;
    battle.rng.expect("random_target:553_03");
    const v: Entity = randomHitTarget(battle, w, pool.length === 1 ? pool[0] : battle.rng.pick(pool));
    if (!hurt.includes(v)) hurt.push(v);
    await strike(battle, w, v, random, x, 2, h);
  }
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || (x?.id !== "553_01" && x?.id !== "553_03")) return null;
  return {
    kind: "WENREN553",
    run: (battle, w, hurt, primary) => (x.id === "553_01" ? basic(battle, w, x, hurt, primary) : ultimate(battle, w, x, hurt)),
  };
}

// ───────────────────────── installation ─────────────────────────

/** +1 per damage instance dealt to an enemy, +1 per damage instance taken (L4). */
async function onDamage(battle: any, w: Entity, ctx: any): Promise<void> {
  const src: Entity | undefined = ctx?.input?.source, v: Entity | undefined = ctx?.input?.target;
  const amount = Number(ctx?.result?.applied ?? 0) + Number(ctx?.result?.absorbed ?? 0);
  if (!src || !v || !(amount > 0) || !w.alive || w.hpZero) return;
  const isDealt = src.id === w.id && v.teamId !== w.teamId;
  if (isDealt || v.id === w.id) await gainCloth(battle, w, 1);
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isWenren);
  if (!units.length) return [];
  clothDef(); formDef(); guardDef();
  const savers = new Set<number>();
  return units.map(w => {
    registerOwnerHandler(battle, "betting:553:cloth:" + w.id, w.id, EV.AFTER_DAMAGE, (ctx: any) => onDamage(battle, w, ctx), "ALL", { passive: true });
    const isSaver = !savers.has(w.teamId);   // tips_11: one lethal save per team
    if (isSaver) { savers.add(w.teamId); installLethalSave(battle, w); }
    return { entityId: w.id, mechanic: "Firecloth +1 per damage dealt / taken (+4% ATK / DEF, cap 25), +20% bar per 5; at 25: controls removed, recovers 80% max HP, +100% bar, Deity Form (basic 150%; ultimate 2 x 90% all + 3 x 120% random)" + (isSaver ? "; lethal hit below 25 stacks ignored => 25 stacks" : "") };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "553_01": { note: "火拳 / 焰缚: 2 x 50%, in Deity Form 1 x 150%, run by betting-wenren-yixuan553.ts (inert 1-turn Deity Form slot removed)", patch: { statusRefConditionOnly: [0] } },
    "553_02": { note: "火浣重重: stacks, bar, Deity Form and the lethal save run by betting-wenren-yixuan553.ts (compiled pulls / status slots of the never-cast passive removed)", patch: { timeline: [], statusRefConditionOnly: [0, 1, 2] } },
    "553_03": { note: "焰力千钧: 150% all + 150% random, in Deity Form 2 x 90% all + 3 x 120% random, run by betting-wenren-yixuan553.ts (compiled extra hit on the primary target and inert Deity Form slot removed)", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  install,
};
