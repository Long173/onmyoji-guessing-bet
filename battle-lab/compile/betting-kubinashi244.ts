// compile/betting-kubinashi244.ts — 首无 (R 244, Global "Kubinashi") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 244_01..244_03 (+ upgrade lines); data/kb/en-text.json (Global); vdlonmyoji hero/244.json
// (awakening = the passive 冥火, same text as the KB: no line missing, no sub-skill); kamigame.jp 首なし (same numbers; stops at
// 2022-05-27); data/kb/ai.json row 244; duiyi.json has no AI note for 244.
// Before this module: 冥火 did nothing in a duel (compiled steal slot of a passive that is never cast) and 虚无 counted the
// target's full DEF (the "ignore 40%" was recognised but never applied).
//   重击 Heavy Strike (244_01) · 125% ATK (L5), compiled, kept.
//   冥火 Netherfire (244_02, passive, sealed by passive suppression) · damage dealt steals 40 points of the target's crit for 1 turn, from
//        one target at a time.
//   虚无 Void (244_03, 3 onibi) · 246% ATK (L5), ignores 40% of the target's DEF.
//   AI (KB, compiled and kept) · 虚无 whenever affordable (the KB has no target row for it: first enemy, engine default), else 重击
//        on an enemy below 40% HP first.
// Readings (unverified — listed in the coverage note):
//   · "偷取目标40%暴击" = 40 flat points of crit (user ruling 2026-12-31). An enemy with less counts as 0 while Kubinashi still gains 40, as in
//     Hououbi's kit (252).
//   · It lands after the hit (the first hit does not profit), without a contest (no chance written); debuff immunity stops it.
//   · Only the damage of Kubinashi's own skills steals (counters and assists included), not soul damage: user ruling 2026-12-24
//     on the same wording, Jr Ootengu 315.
//   · Another target hit: the old one gets its crit back at once and the steal moves. An immune target
//     leaves the running steal alone. The same target again: refreshed, never stacked.
//   · 1 turn on each bearer's own turns, a running turn not counted: the target plays its next turn with less crit, Kubinashi
//     the next turn with more. Two separate dispellable statuses. The target falls: Kubinashi keeps the gain until it runs out.
//     Kubinashi falls: the crit goes back (kernel restoreStats).
//   · DEF ignore multiplies with other cuts (网切: 55% x 60% of the DEF counts).
// Not modelled: nothing.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, StatusCategory, EV } from "../kernel/types.ts";
import { StatusBook, findImmuneStatus } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import { bettingActive, isSummonUnit, markDef, registerOwnerHandler, skillById } from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { countedDef, registerPierce, setCountedDef } from "./betting-pierce.ts";

export const KUBINASHI = Object.freeze({ steal: 0.4, stealTurns: 1, voidRatio: 246, defIgnore: 0.4 });
const NETHERFIRE = "244_02", VOID = "244_03";
const NETHERFIRE_NAME = "冥火";
/** After 网切 (soul handlers: priority 20), which recomputes the hit from the full DEF. */
const VOID_PIERCE_PRIORITY = 10;
/** Kernel prefixes steal_up_ / steal_down_: kernel/steal.ts gives the stats back when Kubinashi falls. */
export const STOLEN_ID = "steal_up_cri:244", ROBBED_ID = "steal_down_cri:244";

const stolenDef = (): StatusDef => markDef({ id: STOLEN_ID, name: "偷取·暴击", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "betting-kubinashi244: 冥火 偷取目标40%暴击，持续1回合" }, StatusBook);
const robbedDef = (): StatusDef => markDef({ id: ROBBED_ID, name: "被偷取·暴击", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "betting-kubinashi244: 被冥火偷取40%暴击，持续1回合" }, StatusBook);

export const isKubinashi = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, NETHERFIRE) && !!skillById(e, VOID);
const isUp = (e: Entity): boolean => e.alive && e.hp > 0;
/** "n turns" on the bearer's own turns: a turn already running is not counted. */
const bearerTurns = (battle: any, e: Entity, n: number): number => n + (inOwnTurn(battle, e) ? 1 : 0);

// ───────────────────────── 冥火 ─────────────────────────

const robbedBy = (v: Entity, k: Entity): any => v.statuses.find(s => s.def.id === ROBBED_ID && s.sourceId === k.id) ?? null;

/** Damage of Kubinashi's own skills: souls, reflections and other kits' extra damages carry a skillTag. */
const isSkillDamage = (ctx: any): boolean =>
  !ctx?.input?.skillTag && ctx?.input?.type === DamageType.NORMAL && Number(ctx?.result?.final ?? 0) > 0;

/** "同时间内只能对一个目标生效": every other victim gets its crit back. */
function releaseOthers(battle: any, k: Entity, keep: Entity): void {
  for (const e of battle.allEntities() as Entity[]) {
    const st = e === keep ? null : robbedBy(e, k);
    if (st && e.expireStatus(st)) battle.trace.push({ t: "STEAL_RETURN", id: e.id, status: ROBBED_ID, from: k.id, reason: "NEW_TARGET" });
  }
}

/** Replaces the steal status `def` that Kubinashi put on `e` (addStatus would add the amounts up). */
function putSteal(battle: any, k: Entity, e: Entity, def: StatusDef, value: number): void {
  const old = e.statuses.find(s => s.def.id === def.id && s.sourceId === k.id);
  if (old) e.expireStatus(old);
  const duration = bearerTurns(battle, e, KUBINASHI.stealTurns);
  e.addStatus(def, k.id, 1, duration, [{ prop: "cri", value, mode: "FIXED" }], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: e.id, status: def.id, name: def.name, category: def.category, duration, known: true, skill: NETHERFIRE_NAME });
}

function stealCrit(battle: any, k: Entity, ctx: any): void {
  const v: Entity | undefined = ctx?.input?.target;
  if (!bettingActive() || !v || v === k || !isSkillDamage(ctx) || !isUp(k) || !isUp(v)) return;
  const amount = KUBINASHI.steal;
  const def = robbedDef();
  const imm = findImmuneStatus(v, def, battle.policies?.immune?.debuffCoversControl ?? true);
  if (imm) {
    battle.trace.push({ t: "IMMUNE", src: k.id, dst: v.id, status: def.id, name: def.name, by: imm.def.id, kind: imm.kind, consumed: imm.consumed, skill: NETHERFIRE_NAME });
    return;
  }
  releaseOthers(battle, k, v);
  putSteal(battle, k, v, def, -amount);
  putSteal(battle, k, k, stolenDef(), amount);
  battle.trace.push({ t: "STAT_STEAL", src: k.id, dst: v.id, prop: "cri", toTarget: amount, toActor: amount, skill: NETHERFIRE_NAME });
}

// ───────────────────────── 虚无 ─────────────────────────

/** Units whose next damage is the hit of 虚无 (set right before it, taken by the first BEFORE_DAMAGE). */
const voidHit = new WeakSet<Entity>();

function pierce(ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source;
  if (!bettingActive() || !src || !voidHit.delete(src)) return;
  setCountedDef(ctx, countedDef(ctx.result) * (1 - KUBINASHI.defIgnore));
}

async function castVoid(battle: any, k: Entity, x: any, hurt: Entity[], v?: Entity): Promise<void> {
  if (!v?.alive) return;
  if (!hurt.includes(v)) hurt.push(v);
  const ratio = Number(x.damage?.[0]?.ratioMax ?? x.damage?.[0]?.ratio ?? KUBINASHI.voidRatio) / 100;
  await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, async () => {
    voidHit.add(k);
    try { await battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL, 1, null); }
    finally { voidHit.delete(k); }
  });
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== VOID) return null;
  return { kind: "KUBINASHI244_VOID", run: (battle, k, hurt, primary) => castVoid(battle, k, x, hurt, primary) };
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isKubinashi);
  if (!units.length) return [];
  installTurnTracker(battle);
  registerPierce(battle, "betting:244:pierce", pierce, VOID_PIERCE_PRIORITY);
  for (const k of units) registerOwnerHandler(battle, "betting:244:steal:" + k.id, k.id, EV.AFTER_DAMAGE, ctx => stealCrit(battle, k, ctx));
  return units.map(k => ({ entityId: k.id, mechanic: "冥火: skill damage steals 40 crit points for 1 bearer turn, one target at a time · 虚无: 246% ATK, 40% DEF ignored" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [NETHERFIRE]: { note: "冥火: the crit steal runs in betting-kubinashi244.ts (compiled slot of the never-cast passive removed)", patch: { steals: [] } },
  }),
  damageHook,
  install,
};
