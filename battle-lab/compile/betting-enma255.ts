// compile/betting-enma255.ts — 阎魔 (SSR 255, Global "Enma") at max skill level. MAX (betting) mode only.
// (Not 大夜摩天阎魔 Yamalord Enma 385 — that unit is betting-enma.ts.)
//
// Sources: data/kb/shikigami.full.json 255_01..255_03 (+ upgrade lines), buff 2554_1 驰魂 (Galloping Soul), tips_104 沉默 /
// tips_107 变形; vdlonmyoji hero 255 (same text, no awakened line, no sub-skill); data/kb/ai.json row 255 (3技能 always; targets
// below 40% / 20% HP first); data/kb/duiyi.json ("an enemy below 40% HP exists ⇒ the lowest HP ratio").
// Before this module 夺魂 did nothing at all (no Galloping Soul, no White Imp, no Morph).
//   鬼面 (255_01) · 125% ATK (L5) on one enemy (compiled, kept).
//   夺魂 (255_02, passive, sealed by passive suppression)
//        Galloping Soul: the enemy has an imp ⇒ Enma takes 50% less damage; no imp ⇒ she deals 50% more.
//        An enemy shikigami dies ⇒ 1 White Imp in its position (10% of her HP, 50% of her ATK). On its next action it
//        sacrifices itself: 100% of its ATK on every enemy, enemy souls and passives do not trigger. While it holds the
//        position that enemy cannot be revived.
//        怨魂重压 has a 70% base chance (L5) to Morph the target into a Black Imp for 1 turn.
//   怨魂重压 (255_03, 3 onibi) · 255% ATK (L5) on one enemy, 100% base chance of Silence for 2 turns.
//   AI · KB rows compiled correctly (kept): 怨魂重压 whenever affordable, else 鬼面 (below 20% HP first). Target of
//        怨魂重压: hand-written (duel notes), lowest HP ratio when an enemy is below 40%; else the compiled choice.
// Readings (unverified — listed in the coverage note):
//   · "敌方有小鬼" = a White Imp of her side on the field (鬼使白 210's 白色小鬼 included) or an enemy her side's Enma has Morphed.
//   · Galloping Soul multiplies with other damage modifiers; it is read at each damage instance and does not change the
//     imp's own damage. Fixed damage takes no modifiers.
//   · Only shikigami deaths leave an imp (a summon has no position). An enemy that revives itself on death leaves none.
//   · The imp's hit is normal damage (not called indirect), no crit, 0 DEF, her base SPD, action bar from 0; it takes no
//     summon slot and gives no onibi. An imp that cannot act waits. Imps stay when Enma dies.
//   · Silence and Morph count the bearer's turns (+1 when landing inside the bearer's own turn), rolled separately.
// Not modelled: the board position itself.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import { removeSummon } from "../kernel/summon.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  applyContested, bettingActive, ensureGlobalHandler, entityById, isSummonUnit, markDef, noteValue, passiveSuppressed,
  registerOwnerHandler, skillById, targetableFoes, untargetableInBetting, withEnemiesSuppressed, PERSIST, isVictim
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { isImp as isShiroImp } from "./betting-shiro-mujou.ts";
import { BODY_ID as CANNOT_BE_OCCUPIED_ID } from "./betting-waverider-arakawa334.ts";

export const ENMA255 = Object.freeze({
  crushRatio: 255, silenceChance: 1, silenceTurns: 2, morphChance: 0.7, morphTurns: 1,
  cut: 0.5, boost: 0.5, impHp: 0.1, impAtk: 0.5, impRatio: 100, lowHp: 0.4,
});
export const SOUL_ID = "bet:2554_1", BLOCK_ID = "bet:255_imp_block", IMP_NOTE = "enma255:imp-for=";
const PASSIVE = "夺魂";
const MORPH = "morph";
/** After the default handlers, so an on-death revive of the victim resolves first. */
const DEATH_PRIORITY = -10;

const soulDef = () => markDef({ id: SOUL_ID, name: "驰魂", category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】当敌方有小鬼时阎魔获得50%减伤，反之提升50%伤害。" }, StatusBook);
const blockDef = () => markDef({ id: BLOCK_ID, name: "小鬼占位", category: StatusCategory.DEBUFF_MARK,
  blocksRevive: true, desc: "夺魂：被小鬼占位的敌方无法被复活。" }, StatusBook);

export const isEnma255 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "255_02") && !!skillById(e, "255_03");
export const isWhiteImp = (e: Entity): boolean => isSummonUnit(e) && noteValue(e, IMP_NOTE) !== null;

/** The enemy side has an imp: a White Imp in one of its positions, or a unit Morphed into a Black Imp. */
export function enemyHasImp(battle: any, m: Entity): boolean {
  const own = battle.teams[m.teamId];
  if ((own.summons as Entity[]).some(s => s.alive && (isWhiteImp(s) || isShiroImp(s)))) return true;
  const enmas = new Set((own.members as Entity[]).filter(isEnma255).map(e => e.id));
  return (battle.teams[1 - m.teamId].aliveAll() as Entity[])
    .some(v => v.statuses.some(s => s.def.id === MORPH && enmas.has(s.sourceId)));
}

// ───────────────────────── 怨魂重压 ─────────────────────────

const turnsFor = (battle: any, v: Entity, n: number): number => (inOwnTurn(battle, v) ? n + 1 : n);

function soulCrush(x: any): Hook {
  const name = x.name ?? "怨魂重压";
  return {
    kind: "ENMA255_SOUL_CRUSH",
    run: async (battle, m, hurt, primary) => {
      const v = primary?.alive && isVictim(m, primary) ? primary : targetableFoes(battle, m)[0];
      if (!v) return;
      if (!hurt.includes(v)) hurt.push(v);
      const ratio = Number(x.damage?.[0]?.ratioMax ?? ENMA255.crushRatio) / 100;
      await battle.withinResolution({ id: "HIT:" + name + "#1", type: "HIT" },
        () => battle.damage(m, v, m.prop("atk") * ratio, DamageType.NORMAL, 1, null));
      if (!v.alive || !m.alive) return;
      await applyContested(battle, m, v, bearerTurnControl("silence"), ENMA255.silenceChance,
        turnsFor(battle, v, ENMA255.silenceTurns), [], { skill: name, ref: "CONTROL:silence" });
      if (!isEnma255(m) || passiveSuppressed(m)) return;
      await applyContested(battle, m, v, bearerTurnControl(MORPH), ENMA255.morphChance,
        turnsFor(battle, v, ENMA255.morphTurns), [], { skill: PASSIVE, ref: "CONTROL:" + MORPH });
    },
  };
}

// ───────────────────────── White Imp ─────────────────────────

/** Puts a White Imp in the position of the dead enemy `v`; null when nothing can stand there. */
export function summonImp(battle: any, m: Entity, v: Entity): Entity | null {
  if (v.statuses.some(s => s.def.id === BLOCK_ID || s.def.id === CANNOT_BE_OCCUPIED_ID)) return null;
  const team = battle.teams[m.teamId];
  const slots = team.summonSlots ?? 1;
  team.summonSlots = slots + 1;   // imps do not take the summon slot
  let imp: Entity | null = null;
  try {
    imp = battle.addSummon(m, {
      tipsId: "255_imp", name: "白色小鬼", hp: { prop: "hp", ratio: ENMA255.impHp }, inheritInitialStats: false,
      noAction: false, suppressSoul: true, suppressPassive: true, immuneTo: [], inherit: [{ prop: "atk", ratio: ENMA255.impAtk }],
      spdBonus: 0, onDefeatRevive: null, victoryRule: null, oncePerTarget: false, maxEntries: null,
      evidence: "255_02：小鬼继承阎魔10%生命值，50%攻击；下次行动时牺牲并对敌方全体造成攻击100%伤害",
    }, { hasSkills: false });
  } finally {
    team.summonSlots = slots;
  }
  if (!imp) return null;
  imp.caps.occupiesSummonSlot = false;
  imp.caps.advancesOrbGauge = false;
  imp.notes.push(IMP_NOTE + v.id);
  v.addStatus(blockDef(), imp.id, 1, PERSIST, [], 1);
  battle.trace.push({ t: "PASSIVE_PROC", actor: m.id, skill: PASSIVE, effect: "敌方阵亡：在其位置召唤白色小鬼，被占位的敌方无法被复活", target: v.id });
  return imp;
}

/** The imp leaves: the enemy it occupied can be revived again. */
function liftBlock(battle: any, imp: Entity): void {
  const id = noteValue(imp, IMP_NOTE);
  const v = id === null ? null : entityById(battle, Number(id));
  for (const st of [...(v?.statuses ?? [])]) if (st.def.id === BLOCK_ID && st.sourceId === imp.id) v!.expireStatus(st);
}

/** The imp's action: sacrifice, 100% of its ATK on every enemy; no enemy soul or passive reacts. */
async function impTurn(battle: any, imp: Entity): Promise<void> {
  if (imp.statuses.some(s => s.def.preventsAction)) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: imp.id, skill: PASSIVE, effect: "白色小鬼牺牲，对敌方全体造成攻击100%伤害" });
  const base = imp.prop("atk") * ENMA255.impRatio / 100;
  await withEnemiesSuppressed(battle, imp, { soul: true, passive: true }, () =>
    battle.withinResolution({ id: "SKILL:夺魂·小鬼", type: "SKILL" }, async () => {
      await battle.withinResolution({ id: "HIT:夺魂·小鬼#1", type: "HIT" }, async () => {
        for (const v of targetableFoes(battle, imp)) {
          if (v.alive) await dealDamage(battle, { source: imp, target: v, base, rate: 1, type: DamageType.NORMAL, noSoul: true });
        }
      });
    }));
  await removeSummon(battle, imp, "IMP_SACRIFICE");
  liftBlock(battle, imp);
}

// ───────────────────────── Galloping Soul ─────────────────────────

function gallopingSoul(battle: any, m: Entity, ctx: any): void {
  const res = ctx?.result;
  const dst: Entity | undefined = ctx?.input?.target;
  if (!bettingActive() || !res || res.ignoresModifiers || !dst) return;
  const dealt = ctx.input.source?.id === m.id && dst.teamId !== m.teamId;
  if (!dealt && dst.id !== m.id) return;
  const hasImp = enemyHasImp(battle, m);
  if (dealt && !hasImp) res.final *= 1 + ENMA255.boost;
  if (!dealt && hasImp) res.final *= 1 - ENMA255.cut;
}

// ───────────────────────── AI target / install ─────────────────────────

/** 怨魂重压: an enemy below 40% HP exists ⇒ the lowest HP ratio (duel notes); otherwise the compiled choice. */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "255_03" || !isEnma255(self)) return null;
  const ratio = (v: Entity): number => v.hp / v.maxHp;
  const low = cands.filter(v => v.alive && v.teamId !== self.teamId && !untargetableInBetting(v) && ratio(v) < ENMA255.lowHp);
  if (!low.length) return null;
  return { target: low.reduce((a, b) => (ratio(b) < ratio(a) ? b : a)), rule: "阎魔: 敌方生命低于40%时选生命比例最低者 (duiyi)" };
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isEnma255);
  if (!units.length) return [];
  installTurnTracker(battle);
  // Global: an imp outlives Enma.
  ensureGlobalHandler(battle, "betting:255:imp-turn", EV.TURN_START, async (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (a?.alive && isWhiteImp(a)) await impTurn(battle, a);
  });
  ensureGlobalHandler(battle, "betting:255:imp-dead", EV.DEATH, (ctx: any) => {
    const v: Entity | undefined = ctx?.target;
    if (v && isWhiteImp(v)) liftBlock(battle, v);
  });
  return units.map(m => {
    if (!m.hasStatus(SOUL_ID)) m.addStatus(soulDef(), m.id, 1, PERSIST, [], 1);
    registerOwnerHandler(battle, "betting:255:soul:" + m.id, m.id, EV.BEFORE_DAMAGE, (ctx: any) => gallopingSoul(battle, m, ctx), "ALL");
    const deathId = "betting:255:enemy-death:" + m.id;
    if (!battle.bus.hasHandler(deathId)) battle.bus.register({
      id: deathId, ownerId: m.id, code: EV.DEATH, range: "ALL", priority: DEATH_PRIORITY, passive: true, source: "PASSIVE" as const,
      fn: async (ctx: any) => {
        const v: Entity | undefined = ctx?.target;
        if (!v || !m.alive || !v.dead || v.teamId === m.teamId || isSummonUnit(v)) return;
        summonImp(battle, m, v);
      },
    });
    return { entityId: m.id, mechanic: "驰魂 (enemy has an imp ⇒ -50% damage taken, else +50% dealt) · White Imp on each enemy death (10% HP, 50% ATK, 100% on all at its next action, blocks revive) · 怨魂重压 255%, Silence 2 turns, 70% base Morph 1 turn" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "255_02": { note: "夺魂: Galloping Soul, the White Imps and the Morph run from betting-enma255.ts (inert compiled damage / control / status slots removed)", patch: { damage: [], controlRefs: [], statusRefConditionOnly: [0] } },
    "255_03": { note: "怨魂重压: Silence is applied by the damage hook of betting-enma255.ts so that it lasts the bearer's turns", patch: { controlRefs: [] } },
  }),
  damageHook: (x: any) => (bettingActive() && x?.id === "255_03" ? soulCrush(x) : null),
  target,
  install,
};
