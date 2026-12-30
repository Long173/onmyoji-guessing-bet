// compile/betting-draconic-suzuka568.ts — 龙吟铃鹿御前 (SP 568, Global "Draconic Suzuka Gozen") at max skill level.
// MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 568_01..568_03 (+ upgrade lines), buffs 5681_1 麓魂, tips_11 唯一效果 / tips_7 先机 /
// tips_28 固定伤害; vdlonmyoji hero/568 (same text, no awakened or extra lines); data/kb/ai.json row 568. No duel notes and no
// Global text for her. Before this module only the damage of 破刃 and 远征 ran: no 麓魂, no fixed damage, no shield defense, no
// crit DMG buff, no debuff immunity.
//   麓魂·破刃 (568_01) · 120% ATK (compiled, kept). L5: while any enemy has a shield she takes 50% less damage.
//   麓魂·共赴 (568_02, passive, one per side) · each damage of hers that a shield absorbs (partly or fully) => fixed damage on the
//        target, 10% of its max HP, at most 120% of her initial ATK, ignoring shields. At battle start (L5) and at each of her turn
//        starts every other ally gets 3 麓魂.
//   麓魂 (5681_1, max 3) · an attack consumes 1 and raises the bearer's ATK to 155% (L4) of its initial ATK for that attack.
//   麓魂·远征 (568_03, 2 onibi — L3) · +100% crit DMG for 1 turn (L5), then 3 x 80% ATK (L4) on every enemy; immune to debuffs
//        while attacking.
//   AI (compiled, kept) · 远征 whenever the onibi allow it, else 破刃; 破刃 targets an enemy below 20% HP first.
// Readings (unverified — listed in the coverage note):
//   · "提升攻击至初始攻击的155%" raises the ATK TO that value: ATK buffs already on the bearer count towards it, and a bearer already
//     above it gains nothing (the stack is still used).
//   · "初始攻击" = the panel ATK (e.base.atk), as in the other kits.
//   · One stack per attacking skill cast (kernel SKILL_START), counterattacks and assists included. Follow-up hits outside a cast
//     use no stack and get no bonus. "友方全体" includes allied summons.
//   · The fixed damage is per damage instance (up to 3 per enemy for 远征) and also follows damage from her souls.
//   · The shield defense belongs to her normal attack skill: passive suppression does not stop it. Fixed damage ignores it (tips_28).
//   · "攻击时" of the debuff immunity = from the first to the last hit of 远征.
//   · 麓魂 already given stays when she dies.
import type { Entity } from "../kernel/entity.ts";
import { isAttackSkill } from "../kernel/battle.ts";
import { dealDamage } from "../kernel/damage.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus, foeUnits,
  targetableFoes, PERSIST, isVictim
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const SUZUKA568 = Object.freeze({
  dmgCut: 0.5, fixedHp: 0.1, fixedCapAtk: 1.2, soulStacks: 3, soulCap: 3, soulAtk: 1.55, hits: 3, ratio: 80, crid: 1, cridTurns: 1,
});
export const SOUL_ID = "5681_1", CRID_ID = "bet:568:crid", WARD_ID = "bet:568:ward";
const PASSIVE = "麓魂·共赴", EXPEDITION = "麓魂·远征", BASIC = "麓魂·破刃", SOUL = "麓魂";
const BOOST_SRC = "betting:568:soul-atk:";

const soulDef = () => markDef({ id: SOUL_ID, name: SOUL, category: StatusCategory.BUFF_MARK, dispellable: true, removable: true,
  desc: "【增益、印记】铃鹿山之魂，上限3层。攻击时消耗1层并提升攻击至初始攻击的155%" }, StatusBook);
const cridDef = () => markDef({ id: CRID_ID, name: "远征·暴伤提升", category: StatusCategory.BUFF_STATE, dispellable: true, removable: true,
  durationPolicy: "TARGET_TURN", desc: "【增益、状态】暴击伤害提升100%，持续1回合。" }, StatusBook);
const wardDef = () => markDef({ id: WARD_ID, name: "远征·免疫减益", category: StatusCategory.COMMON_MARK, immuneTo: ["DEBUFF"],
  desc: "施放麓魂·远征攻击时免疫减益效果。" }, StatusBook);

export const isSuzuka568 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "568_02") && !!skillById(e, "568_03");
const hasShield = (e: Entity): boolean => ((e.shields ?? []) as any[]).some(s => !s.broken && Number(s.value) > 0);
/** 唯一效果: only the first living one of a side runs 麓魂·共赴. */
const isActiveCopy = (battle: any, s: Entity): boolean =>
  (battle.teams[s.teamId].members as Entity[]).find(e => e.alive && isSuzuka568(e))?.id === s.id;

// ───────────────────────── 麓魂 ─────────────────────────

/** 3 麓魂 on every other ally. */
export function grantSouls(battle: any, s: Entity): void {
  if (!s.alive || !isActiveCopy(battle, s)) return;
  const def = soulDef();
  for (const a of battle.teams[s.teamId].aliveAll() as Entity[]) {
    if (a.id === s.id) continue;
    setStackedStatus(a, def, SUZUKA568.soulStacks, SUZUKA568.soulCap, s.id, []);
    battle.trace.push({ t: "STATUS_APPLY", src: s.id, dst: a.id, status: SOUL_ID, name: SOUL, category: def.category, known: true, stacks: SUZUKA568.soulStacks, skill: PASSIVE });
  }
}

/** Flat ATK that brings `e` to 155% of its initial ATK, its other ATK effects included (0 when already there). */
export function soulAtkBonus(e: Entity): number {
  const missing = Number(e.base.atk ?? 0) * SUZUKA568.soulAtk - e.prop("atk");
  if (!(missing > 0)) return 0;
  const rate = e.effects.reduce((t, x) => (x.prop === "atk" && x.mode === "ADD_RATE" ? t + x.value : t), 0);
  return 1 + rate > 0 ? missing / (1 + rate) : 0;
}

/** Running attacks of each unit, innermost last: the source tag of the bonus, or null for an attack without 麓魂. */
const attacks = new WeakMap<Entity, readonly (string | null)[]>();

function onAttackStart(battle: any, ctx: any): void {
  const e: Entity | undefined = ctx?.actor;
  if (!e) return;
  const running = attacks.get(e) ?? [];
  const st = e.statuses.find(s => s.def.id === SOUL_ID && s.stacks > 0);
  if (!st) { attacks.set(e, [...running, null]); return; }
  const tag = BOOST_SRC + running.length;
  const bonus = soulAtkBonus(e);
  const left = setStackedStatus(e, st.def, st.stacks - 1, SUZUKA568.soulCap, st.sourceId, []);
  if (bonus > 0) e.effects.push({ prop: "atk", value: bonus, mode: "FIXED", source: tag });
  attacks.set(e, [...running, tag]);
  battle.trace.push({ t: "STACKS", id: e.id, status: SOUL_ID, name: SOUL, stacks: left, skill: SOUL, reason: "攻击时消耗1层，攻击+" + Math.round(bonus) });
}

function onAttackEnd(ctx: any): void {
  const e: Entity | undefined = ctx?.actor;
  // SKILL_END also fires for skills that are not attacks (no matching start).
  if (!e || !isAttackSkill(ctx.skill)) return;
  const running = attacks.get(e) ?? [];
  const tag = running.at(-1);
  if (tag) e.effects = e.effects.filter(x => x.source !== tag);
  attacks.set(e, running.slice(0, -1));
}

// ───────────────────────── fixed damage on absorption ─────────────────────────

export const fixedDamage = (s: Entity, v: Entity): number =>
  Math.min(v.maxHp * SUZUKA568.fixedHp, Number(s.base.atk ?? 0) * SUZUKA568.fixedCapAtk);

/** The next fixed damage written to `v` skips its shields. Returns the undo for a damage that never landed. */
function pierceShields(v: Entity): () => void {
  const host = v as any;
  const undo = () => { delete host.mutateHp; };
  host.mutateHp = (kind: any, amount: number, src: string) => {
    if (src !== `dmg:${DamageType.FIXED}`) return Object.getPrototypeOf(v).mutateHp.call(v, kind, amount, src);
    undo();
    const hidden = (v.shields as any[]).filter(s => !s.broken);
    for (const s of hidden) s.broken = true;
    try { return v.mutateHp(kind, amount, src); } finally { for (const s of hidden) s.broken = false; }
  };
  return undo;
}

async function onOwnDamage(battle: any, s: Entity, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.input?.target;
  if (ctx?.input?.source?.id !== s.id || !(Number(ctx?.result?.absorbed) > 0)) return;
  if (!v?.alive || v.hpZero || v.teamId === s.teamId || !isActiveCopy(battle, s)) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: s.id, skill: PASSIVE, target: v.id, effect: "伤害被吸收：目标最大生命10%固定伤害，无视护盾" });
  const undo = pierceShields(v);
  try {
    await dealDamage(battle, { source: s, target: v, base: fixedDamage(s, v), rate: 1, type: DamageType.FIXED, skillTag: PASSIVE });
  } finally { undo(); }
}

/** 破刃 L5: 50% less damage while any enemy has a shield. */
function onDamageTaken(battle: any, s: Entity, ctx: any): void {
  const res = ctx?.result;
  if (ctx?.cancelled || ctx?.input?.target?.id !== s.id || !res || res.ignoresModifiers || !(res.final > 0)) return;
  if (!foeUnits(battle, s).some(hasShield)) return;
  const mul = 1 - SUZUKA568.dmgCut;
  res.final *= mul;
  battle.trace.push({ t: "DAMAGE_BOOST", src: ctx.input.source?.id ?? null, dst: s.id, by: BASIC, mul, reason: "敌方目标拥有护盾" });
}

// ───────────────────────── 麓魂·远征 ─────────────────────────

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "568_03") return null;
  return {
    kind: "SUZUKA568_EXPEDITION",
    run: async (battle, s, hurt, primary) => {
      // `hurt` arrives empty: the hook fills it (the chosen enemy first, then the others).
      const chosen = primary?.alive && isVictim(s, primary) ? [primary] : [];
      hurt.push(...new Set([...chosen, ...targetableFoes(battle, s)]));
      const turns = SUZUKA568.cridTurns + (inOwnTurn(battle, s) ? 1 : 0);
      const crid = cridDef();
      setStackedStatus(s, crid, 1, 1, s.id, [{ prop: "crid", value: SUZUKA568.crid, mode: "FIXED" }], turns);
      battle.trace.push({ t: "STATUS_APPLY", src: s.id, dst: s.id, status: CRID_ID, name: crid.name, category: crid.category, duration: turns, known: true, skill: EXPEDITION });
      setStackedStatus(s, wardDef(), 1, 1, s.id, [], PERSIST);
      const ratio = Number(x.damage?.[0]?.ratioMax ?? SUZUKA568.ratio) / 100;
      try {
        for (let h = 1; h <= Math.max(1, Number(x.hits ?? SUZUKA568.hits)); h++) {
          await battle.withinResolution({ id: "HIT:" + x.name + "#" + h, type: "HIT" }, async () => {
            for (const v of hurt) if (v.alive) await battle.damage(s, v, s.prop("atk") * ratio, DamageType.NORMAL, 1, null);
          });
        }
      } finally { setStackedStatus(s, wardDef(), 0, 1, s.id, []); }
    },
  };
}

// ───────────────────────── install ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isSuzuka568);
  if (!units.length) return [];
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:568:attack-start", EV.SKILL_START, (ctx: any) => onAttackStart(battle, ctx));
  ensureGlobalHandler(battle, "betting:568:attack-end", EV.SKILL_END, (ctx: any) => onAttackEnd(ctx));
  return units.map(s => {
    registerOwnerHandler(battle, "betting:568:upper-hand:" + s.id, s.id, EV.BATTLE_START, () => grantSouls(battle, s));
    registerOwnerHandler(battle, "betting:568:turn-start:" + s.id, s.id, EV.TURN_START, (ctx: any) => { if (ctx?.actor?.id === s.id) grantSouls(battle, s); });
    registerOwnerHandler(battle, "betting:568:absorbed:" + s.id, s.id, EV.AFTER_DAMAGE, (ctx: any) => onOwnDamage(battle, s, ctx));
    registerOwnerHandler(battle, "betting:568:shield-defense:" + s.id, s.id, EV.BEFORE_DAMAGE, (ctx: any) => onDamageTaken(battle, s, ctx), "ALL", { passive: false });
    return { entityId: s.id, mechanic: "麓魂 ×3 on every other ally (先机 + her turn starts): an attack raises ATK to 155% initial · absorbed damage => 10% max HP fixed (≤120% initial ATK), ignores shields · −50% damage taken while an enemy has a shield · 远征 +100% crit DMG, debuff immunity while attacking" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "568_02": { note: "麓魂·共赴: 麓魂, 先机 and the fixed damage run in betting-draconic-suzuka568.ts (inert compiled 10% ATK fixed hit and 125% 麓魂 slot removed)", patch: { damage: [], statusRefConditionOnly: [0] } },
  }),
  damageHook,
  install,
};
