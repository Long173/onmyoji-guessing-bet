// compile/betting-menreiki311.ts — 面灵气 (SSR 311, Global "Menreiki") at max skill level. MAX (betting) mode only.
// Not Void Menreiki 366 (betting-void-menreiki.ts).
//
// Sources: data/kb/shikigami.full.json 311_01..311_03 (+ upgrade lines), buffs 3111_1 (Faceless) / 3113_1 (Kind Mask) /
// 3114_1 (Evil Mask), tips 5 / 7, KB AI row 311; vdlonmyoji hero/311.json (awakened skill 3: battle start line, missing in
// the KB). "+10% per Evil Mask" is additive in kamigame.jp 面霊気 ("130%（+悪面×10%）") and GameWith ("150%（+10%×仮面の数)"),
// read through a web search summary, 2026-12-24.
// Before this module the compiled IR hit at once with the basic, put masks on units for one turn without any count or
// conversion, pulled allies without a mask, never used the masks for her own stats and had no battle start release.
//   311_01 basic (0 onibi) · Faceless on the target for 1 bearer turn: 125% ATK (L5) indirect damage before that turn.
//   311_02 passive (sealed by passive suppression) · per Evil Mask on the field +20 SPD (L4), +10% damage dealt; per Kind
//        Mask +20% effect RES (L3), -10% damage taken. After an ally's action its Kind Mask gives it +10% action bar
//        (L5), then becomes an Evil Mask on an enemy (no Evil Mask first, then the lowest HP ratio; ties random).
//   311_03 (3 onibi) · recalls the 7 masks: allies with a Kind Mask +30% action bar (L5), enemies with an Evil Mask take
//        150% (L4) + 10% per Evil Mask ATK indirect damage. Then releases 7 masks: one Kind Mask per other ally, the
//        rest as Evil Masks (same enemy order). Awakened, once per side: 7 masks released at battle start.
//   AI · KB row (skill 3 whenever affordable; basic: units below 30% HP first), compiled, kept.
// Readings (unverified):
//   · The basic deals no immediate damage: its 125% is the Faceless tick ("回合开始前造成间接伤害"). Recasting before the
//     tick refreshes it (not written as stackable). It still ticks after her death, with her current ATK and modifiers.
//   · "After an ally's action" = the end of a real or extra turn, controlled turns included; not counters or assists.
//   · Masks still count for her stats while the skill 3 damage is dealt; they are recalled right after it.
//   · Masks are undispellable marks and cannot be resisted. A dead bearer's mask leaves the field until the next recall;
//     masks stay after her own death but do nothing.
//   · "Allies" / "enemies" include targetable summons.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import type { StatusDef } from "../kernel/status.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, applyContested,
  setStackedStatus, stacksOn, shiftBar, entityById, targetableFoes, passiveSuppressed, untargetableInBetting,
  PERSIST, STATUS_TICK_TAG, isVictim
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const MENREIKI = Object.freeze({
  masks: 7, facelessRatio: 1.25, facelessTurns: 1,
  evilSpd: 20, evilDamage: 0.1, kindRes: 0.2, kindReduction: -0.1, kindBar: 0.1,
  recallBar: 0.3, recallRatio: 1.5, recallPerEvil: 0.1,
});
export const FACELESS_ID = "bet:3111_1", KIND_ID = "bet:3113_1", EVIL_ID = "bet:3114_1";
const STAT_TAG = "bet:311:masks:";

const facelessDef = () => markDef({ id: FACELESS_ID, name: "无面", category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  desc: "【通用、印记】面灵气的白色面具，回合开始前造成攻击125%的间接伤害。" }, StatusBook);
const kindDef = () => markDef({ id: KIND_ID, name: "善面", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】面灵气的红色面具，附加于友方，不可叠加（betting-menreiki311.ts）。" }, StatusBook);
const evilDef = () => markDef({ id: EVIL_ID, name: "恶面", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】面灵气的黑色面具，附加于敌方，可以叠加（betting-menreiki311.ts）。" }, StatusBook);

export const isMenreiki = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "311_02") && !!skillById(e, "311_03");
const isRealTurn = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";
const hasKind = (m: Entity, a: Entity): boolean => stacksOn(a, KIND_ID, m.id) > 0;
const evilOn = (m: Entity, v: Entity): number => stacksOn(v, EVIL_ID, m.id);
const otherAllies = (battle: any, m: Entity): Entity[] =>
  (battle.teams[m.teamId].aliveAll() as Entity[]).filter(a => a.id !== m.id && a.alive && !untargetableInBetting(a));

/** Her masks on living units. */
export function masksOnField(battle: any, m: Entity): { kind: number; evil: number } {
  const alive = (battle.allEntities() as Entity[]).filter(e => e.alive);
  return { kind: alive.filter(e => hasKind(m, e)).length, evil: alive.reduce((n, e) => n + evilOn(m, e), 0) };
}

// ───────────────────────── her stats ─────────────────────────

/** Units whose masks are being recalled: their stats stay as they were until the skill 3 damage is done. */
const recalling = new WeakSet<Entity>();

function refreshStats(battle: any, m: Entity): void {
  if (recalling.has(m)) return;
  m.removeModifiersBySource(STAT_TAG + m.id);
  if (!m.alive || passiveSuppressed(m)) return;
  const { kind, evil } = masksOnField(battle, m);
  const add = (prop: string, value: number) => { if (value !== 0) m.addModifier({ prop, value, mode: "FIXED", source: STAT_TAG + m.id }); };
  add("spd", MENREIKI.evilSpd * evil);
  add("dmgDealtB", MENREIKI.evilDamage * evil);
  add("efr", MENREIKI.kindRes * kind);
  add("dmgTakenD", MENREIKI.kindReduction * kind);
}

// ───────────────────────── masks ─────────────────────────

function traceMask(battle: any, m: Entity, v: Entity, def: StatusDef, stacks: number, skill: string): void {
  battle.trace.push({ t: "STATUS_APPLY", src: m.id, dst: v.id, status: def.id, name: def.name, category: def.category, duration: PERSIST, ref: def.id, known: true, stacks, skill });
}

function removeMasks(battle: any, m: Entity, v: Entity, ids: readonly string[], reason: string): void {
  for (const st of v.statuses.filter(s => s.sourceId === m.id && ids.includes(s.def.id))) {
    if (v.expireStatus(st)) battle.trace.push({ t: "STATUS_EXPIRE", id: v.id, status: st.def.id, name: st.def.name, reason });
  }
}

/** One Evil Mask: enemies without one first, then the lowest HP ratio; ties are random. */
function putEvilMask(battle: any, m: Entity, skill: string): void {
  const foes = targetableFoes(battle, m);
  const clean = foes.filter(v => evilOn(m, v) === 0);
  const pool = clean.length ? clean : foes;
  if (!pool.length) return;
  const ratio = (v: Entity): number => v.hp / v.maxHp;
  const lowest = Math.min(...pool.map(ratio));
  const ties = pool.filter(v => ratio(v) === lowest);
  if (ties.length > 1) battle.rng.expect("menreiki311:evil");
  const v: Entity = ties.length === 1 ? ties[0] : battle.rng.pick(ties);
  traceMask(battle, m, v, evilDef(), setStackedStatus(v, evilDef(), evilOn(m, v) + 1, MENREIKI.masks, m.id, []), skill);
}

function releaseMasks(battle: any, m: Entity, skill: string): void {
  const kind = otherAllies(battle, m).slice(0, MENREIKI.masks);
  for (const a of kind) traceMask(battle, m, a, kindDef(), setStackedStatus(a, kindDef(), 1, 1, m.id, []), skill);
  for (let i = kind.length; i < MENREIKI.masks; i++) putEvilMask(battle, m, skill);
  refreshStats(battle, m);
}

/** After an ally's action: +10% bar, then its Kind Mask becomes an Evil Mask. */
function onAllyAction(battle: any, m: Entity, ctx: any): void {
  const a: Entity | undefined = ctx?.actor;
  if (!isRealTurn(ctx) || !a?.alive || !m.alive || a.teamId !== m.teamId || !hasKind(m, a)) return;
  const skill = skillById(m, "311_02")?.name ?? "轮回之面";
  shiftBar(battle, a, MENREIKI.kindBar, skill);
  removeMasks(battle, m, a, [KIND_ID], "CONVERTED");
  putEvilMask(battle, m, skill);
  refreshStats(battle, m);
}

// ───────────────────────── casts ─────────────────────────

async function castFaceless(battle: any, m: Entity, v: Entity, x: any): Promise<void> {
  const turns = MENREIKI.facelessTurns + (inOwnTurn(battle, v) ? 1 : 0);
  await applyContested(battle, m, v, facelessDef(), null, turns, [], { skill: x.name, ref: "buff_3111_1" });
}

async function castForbiddenMask(battle: any, m: Entity, x: any): Promise<void> {
  for (const a of otherAllies(battle, m)) if (hasKind(m, a)) shiftBar(battle, a, MENREIKI.recallBar, x.name);
  const marked = targetableFoes(battle, m).map(v => ({ v, evil: evilOn(m, v) })).filter(t => t.evil > 0);
  recalling.add(m);
  try {
    await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, async () => {
      for (const { v, evil } of marked) {
        if (!v.alive) continue;
        await battle.damage(m, v, m.prop("atk") * (MENREIKI.recallRatio + MENREIKI.recallPerEvil * evil), DamageType.INDIRECT, 1, null);
      }
    });
  } finally { recalling.delete(m); }
  for (const e of battle.allEntities() as Entity[]) removeMasks(battle, m, e, [KIND_ID, EVIL_ID], "RECALLED");
  if (m.alive) releaseMasks(battle, m, x.name);
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || (x?.id !== "311_01" && x?.id !== "311_03")) return null;
  return {
    kind: "MENREIKI311",
    run: async (battle, m, _hurt, primary) => {
      if (x.id === "311_03") return castForbiddenMask(battle, m, x);
      const v = primary?.alive && isVictim(m, primary) ? primary : targetableFoes(battle, m)[0];
      if (v) await castFaceless(battle, m, v, x);
    },
  };
}

// ───────────────────────── install ─────────────────────────

/** Before the bearer's turn (it outlives Menreiki). */
async function tickFaceless(battle: any, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.actor;
  if (!isRealTurn(ctx) || !v?.alive) return;
  for (const st of v.statuses.filter(s => s.def.id === FACELESS_ID)) {
    const m = entityById(battle, st.sourceId);
    if (!m || !v.alive) continue;
    await dealDamage(battle, { source: m, target: v, base: m.prop("atk") * MENREIKI.facelessRatio, rate: 1, type: DamageType.INDIRECT, skillTag: STATUS_TICK_TAG + "311" } as any);
  }
}

function installUnit(battle: any, m: Entity, opens: boolean): void {
  if (opens) {
    registerOwnerHandler(battle, "betting:311:start:" + m.id, m.id, EV.BATTLE_START,
      () => releaseMasks(battle, m, skillById(m, "311_03")?.name ?? "禁断之面"), "SELF", { passive: false });
  }
  registerOwnerHandler(battle, "betting:311:convert:" + m.id, m.id, EV.ACTION_END, (ctx: any) => onAllyAction(battle, m, ctx), "ALL");
  ensureGlobalHandler(battle, "betting:311:death:" + m.id, EV.DEATH, (ctx: any) => {
    if (ctx?.target && !ctx.target.alive) removeMasks(battle, m, ctx.target, [KIND_ID, EVIL_ID], "BEARER_DEAD");
    refreshStats(battle, m);
  });
  // Not passive handlers: they are what takes the stats away when her passive gets sealed.
  for (const code of [EV.STATUS_ADD, EV.STATUS_REMOVE, EV.STATUS_EXPIRE, EV.REVIVE, EV.TURN_START]) {
    ensureGlobalHandler(battle, "betting:311:stats:" + code + ":" + m.id, code, () => refreshStats(battle, m));
  }
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isMenreiki);
  if (!units.length) return [];
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:311:faceless", EV.TURN_START, (ctx: any) => tickFaceless(battle, ctx));
  for (const m of units) installUnit(battle, m, units.find(u => u.teamId === m.teamId) === m);
  return units.map(m => ({ entityId: m.id, mechanic: "7 masks (released at battle start): per Evil Mask +20 SPD, +10% damage; per Kind Mask +20% RES, -10% damage taken; Kind Mask after its bearer's action => +10% bar, becomes an Evil Mask · skill 3: +30% bar / 150% + 10% per Evil Mask indirect, masks released again · Faceless 125% indirect before the bearer's turn · KB AI (compiled)" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "311_01": { note: "注灵: Faceless and its tick run in betting-menreiki311.ts (inert compiled slot removed)", patch: { statusRefConditionOnly: [0] } },
    "311_02": { note: "轮回之面: mask stats, action bar and conversion run in betting-menreiki311.ts (compiled unconditional pull and mask slots removed)", patch: { statusRefConditionOnly: [0, 1, 2, 3], timeline: [] } },
    "311_03": { note: "禁断之面: recall, damage and release run in betting-menreiki311.ts (compiled pull and mask slots removed)", patch: { statusRefConditionOnly: [0, 1, 2, 3, 4], timeline: [], targeting: ["敌方全体"] } },
  }),
  damageHook,
  install,
};
