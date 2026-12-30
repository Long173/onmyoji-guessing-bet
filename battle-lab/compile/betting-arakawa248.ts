// compile/betting-arakawa248.ts — 荒川之主 (SSR 248, Global "Lord Arakawa") at max skill level. MAX (betting) mode only.
// (The SP version, 334, is betting-waverider-arakawa334.ts.)
//
// Sources: data/kb/shikigami.full.json 248_01..248_03 (+ upgrade lines), tips_2 基础概率 / 11 唯一效果 / 15 维持 / 19 孤立 /
// 2483 君临; vdlonmyoji hero 248 (same text, no awakened line, no sub-skill); KB AI row 248 + duel note ("skills pick the
// lowest HP share"). The mark buff_12482_1 逐流 is missing from the KB and from vdlonmyoji: its text comes from the Global
// patch note of 2025-06-25 (onmyoji.fandom.com, Adjustments/Shikigami) and the skill page Arakawa_no_Aruji/Main, both read
// 2026-12-24: "General, Mark: decreases DEF by 20%. Ignores 120 DEF when dealing damage. After accumulating damage equal to
// 50% of his own max HP, uses Swallow on an enemy with no onibi cost (max once per turn)". L2 / L3 / L5 match the KB lines.
// (kamigame.jp still shows the version before that patch.)
// Before this module: the damage of both active skills and the KB AI were right; the passive did nothing (unknown mark) and
// 吞噬 gave neither 孤立 nor 君临.
//   游鱼 Swimming Fish (248_01) · 125% ATK (L5) — compiled, kept; KB target rule kept.
//   逐流 Chasing the Current (248_02, passive, sealed by passive suppression; one per team, tips_11) ·
//        his critical damage to an enemy: +20% damage and 20% lifesteal (L4).
//        Mark from the start of battle: DEF -20%; his damage ignores 120 DEF; damage taken adds up and at 30% of his max HP
//        (L3) he casts 吞噬 without onibi, at most once per turn; a push of his action bar becomes +30% bar, at most twice
//        until his next own turn starts (L5).
//   吞噬 Swallow (248_03, 3 onibi) · 53% ATK, 100% base chance of 孤立 for 2 bearer turns, then 270% ATK (L5). Then 君临 for 2
//        turns: each later 吞噬 also attacks the 2 enemies with the lowest HP twice each, 100% ATK per attack.
//   AI   · KB row 248 compiled correctly (吞噬 whenever affordable, on the lowest HP share), kept.
// Readings (unverified — listed in the coverage note):
//   · "Accumulating damage" does not say dealt or taken: TAKEN (the conservative one). HP really lost to damage counts, not
//     what a shield absorbed. The count restarts at 0 when 吞噬 is cast.
//   · The free 吞噬 comes at the end of the running turn, on the AI target; Unable to act or to use skills: the count is
//     kept and the next damage tries again. "Per turn" = the turn of any unit.
//   · The 吞噬 that gives 君临 has no follow-up itself; a later one refreshes it. "The 2 enemies ... 2 attacks" = 2 each.
//   · While his passive is suppressed only the DEF loss of the mark stays.
// Not modelled: an isolated unit cannot be selected by its allies.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, canCastSkill, isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  PERSIST, applyContested, bettingActive, ensureGlobalHandler, isSummonUnit, markDef, noteValue, passiveSuppressed,
  registerOwnerHandler, setNote, setStackedStatus, skillById, targetableFoes, isVictim
} from "./betting-shared.ts";
import { countedDef, setCountedDef } from "./betting-pierce.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { onBarAdjust } from "./betting-bar.ts";
import { castRecordOf } from "./cast-record.ts";

export const ARAKAWA = Object.freeze({
  critBonus: 0.2, critLifesteal: 0.2,
  defLoss: 0.2, defIgnore: 120, freeCastAt: 0.3, barGain: 0.3, barUses: 2,
  firstRatio: 53, secondRatio: 270, isolateChance: 1, isolateTurns: 2,
  reignTurns: 2, reignTargets: 2, reignHits: 2, reignRatio: 100,
});
export const FLOW_ID = "bet:12482_1", REIGN_ID = "bet:2483", ISOLATE_ID = "bet:248_isolate";
const FLOW_SKILL = "248_02", SWALLOW_ID = "248_03", PASSIVE = "逐流", REIGN = "君临", ISOLATION = "孤立";
const N_TAKEN = "bet248:taken=", N_CAST_TURN = "bet248:castTurn=", N_BAR = "bet248:bar=";
/** Isolation is read before damage sharing; the free cast comes after every other turn-end effect. */
const FIRST_PRIORITY = 100, LAST_PRIORITY = -100;

const flowDef = () => markDef({ id: FLOW_ID, name: PASSIVE, category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】防御降低20%；造成伤害时无视120点防御；累计伤害达到生命上限30%后无消耗施放吞噬（每回合1次）；受到行动条击退效果时，改为增加30%行动条（自身回合开始前限2次）。" }, StatusBook);
const reignDef = () => markDef({ id: REIGN_ID, name: REIGN, category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  desc: "施放「吞噬」时，额外对生命最低的2个敌方目标追击2次，每次造成攻击100%伤害。" }, StatusBook);
const isolateDef = () => markDef({ id: ISOLATE_ID, name: ISOLATION, category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true,
  desc: "【减益、状态】孤立（tips_19）：最多只有1个敌方目标被孤立；受到的伤害无法被分担、代替承受。" }, StatusBook);

export const isArakawa = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, FLOW_SKILL) && !!skillById(e, SWALLOW_ID);
export const takenOf = (k: Entity): number => Number(noteValue(k, N_TAKEN) ?? 0);
const hasFlow = (k: Entity): boolean => k.alive && k.hasStatus(FLOW_ID);
const realTurn = (ctx: any): boolean => ctx?.type === TurnType.NORMAL || ctx?.type === TurnType.NEW_TURN;

/** Unit whose turn is closing while a free 吞噬 runs: its durations are counted right after. */
const closing = new WeakMap<object, number>();
const ownTurnTicks = (battle: any, e: Entity): number => (inOwnTurn(battle, e) || closing.get(battle) === e.id ? 1 : 0);

// ───────────────────────── 逐流: damage ─────────────────────────

function onOwnDamage(k: Entity, ctx: any): void {
  const input = ctx?.input, res = ctx?.result;
  if (!bettingActive() || !input || !res || input.source.id !== k.id || input.target.teamId === k.teamId) return;
  const old = Number(res.defenseMultiplier);
  if (hasFlow(k) && old > 0 && old < 1) {
    // Start from the DEF still counted, so that it adds up with another "ignores DEF" effect.
    setCountedDef(ctx, countedDef(res) - ARAKAWA.defIgnore);
  }
  if (!res.isCrit) return;
  res.final *= 1 + ARAKAWA.critBonus;
  input.lifesteal = { ratio: Number(input.lifesteal?.ratio ?? 0) + ARAKAWA.critLifesteal };
}

// ───────────────────────── 逐流: free 吞噬 ─────────────────────────

/** Units whose count was raised to the threshold since the last turn end. */
const ready = new WeakSet<Entity>();
const thresholdOf = (k: Entity): number => k.maxHp * ARAKAWA.freeCastAt;

function onDamageTaken(k: Entity, ctx: any): void {
  const applied = Number(ctx?.result?.applied ?? 0);
  if (!bettingActive() || ctx?.input?.target?.id !== k.id || !(applied > 0) || !hasFlow(k)) return;
  setNote(k, N_TAKEN, takenOf(k) + applied);
  if (takenOf(k) >= thresholdOf(k)) ready.add(k);
}

async function freeSwallow(battle: any, k: Entity, ctx: any): Promise<void> {
  if (!bettingActive() || !realTurn(ctx) || !ready.has(k)) return;
  ready.delete(k);
  const sk = skillById(k, SWALLOW_ID), foes = targetableFoes(battle, k), defs = k.statusDefs();
  if (!hasFlow(k) || !(k.hp > 0) || !sk || !foes.length || Number(noteValue(k, N_CAST_TURN) ?? -1) === battle.turn) return;
  if (isActionPrevented(defs) || !canCastSkill(defs) || defs.some((d: any) => d.forcesBasicAttack)) return;
  const target: Entity = sk.pickTarget?.(battle, k, foes) ?? foes[0];
  setNote(k, N_TAKEN, 0);
  setNote(k, N_CAST_TURN, battle.turn);
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: PASSIVE, target: target.id, effect: "累计受到伤害达到生命上限30%：无消耗施放吞噬" });
  closing.set(battle, ctx.actor.id);
  try { await battle.runPseudoTurn(k, TurnType.PSEUDO_TURN, { skill: sk, target, free: true }); } finally { closing.delete(battle); }
}

// ───────────────────────── 逐流: action bar ─────────────────────────

const barWrapped = new WeakSet<object>();

/** A push of his bar becomes +30%. betting-bar.ts only adjusts increases, so its hook is extended for decreases. */
function installBar(battle: any, owners: Entity[]): void {
  onBarAdjust(battle, "248:flow", (_e: Entity, p: number) => p);   // makes sure the shared hook exists
  const hook = battle.timeline.shiftHook;
  if (!hook || barWrapped.has(hook)) return;
  barWrapped.add(hook);
  const shared = hook.adjust;
  hook.adjust = (id: number, percent: number): number => {
    const k = percent < 0 ? owners.find(o => o.id === id) : undefined;
    if (!k || !bettingActive() || !hasFlow(k) || passiveSuppressed(k)) return shared(id, percent);
    const used = Number(noteValue(k, N_BAR) ?? 0);
    if (used >= ARAKAWA.barUses) return shared(id, percent);
    setNote(k, N_BAR, used + 1);
    battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: PASSIVE, target: k.id, effect: "行动条击退改为增加30%行动条（第" + (used + 1) + "次）" });
    return shared(id, ARAKAWA.barGain);
  };
}

// ───────────────────────── 吞噬 ─────────────────────────

const ratioOf = (x: any, slot: number, fallback: number): number =>
  Number(x?.damage?.[slot]?.ratioMax ?? x?.damage?.[slot]?.ratio ?? fallback) / 100;

const strike = (battle: any, k: Entity, v: Entity, ratio: number, name: string, no: string): Promise<unknown> =>
  battle.withinResolution({ id: "HIT:" + name + "#" + no, type: "HIT" }, () =>
    battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL, 1, null));

async function isolate(battle: any, k: Entity, v: Entity, skill: string): Promise<void> {
  if (!v.alive || !k.alive) return;
  const landed = await applyContested(battle, k, v, isolateDef(), ARAKAWA.isolateChance, ARAKAWA.isolateTurns + ownTurnTicks(battle, v), [], { skill, ref: "tips_19" });
  if (!landed) return;
  for (const o of battle.teams[v.teamId].aliveAll() as Entity[]) {
    if (o.id === v.id) continue;
    for (const st of o.statuses.filter(s => s.def.name === ISOLATION)) o.expireStatus(st);   // at most 1 isolated enemy
  }
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== SWALLOW_ID) return null;
  return {
    kind: "ARAKAWA248_SWALLOW",
    run: async (battle, k, hurt, primary) => {
      const v = primary?.alive && isVictim(k, primary) ? primary : targetableFoes(battle, k)[0];
      if (!v) return;
      hurt.push(v);
      await strike(battle, k, v, ratioOf(x, 0, ARAKAWA.firstRatio), x.name, "1");
      await isolate(battle, k, v, x.name);
      if (v.alive && k.alive) await strike(battle, k, v, ratioOf(x, 1, ARAKAWA.secondRatio), x.name, "2");
    },
  };
}

async function followUp(battle: any, k: Entity): Promise<void> {
  const targets = [...targetableFoes(battle, k)].sort((a, b) => a.hp - b.hp).slice(0, ARAKAWA.reignTargets);
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: REIGN, target: targets[0]?.id ?? null, effect: "对生命最低的2个敌方目标各追击2次" });
  for (const v of targets) {
    for (let h = 1; h <= ARAKAWA.reignHits; h++) {
      if (v.alive && k.alive) await strike(battle, k, v, ARAKAWA.reignRatio / 100, REIGN, v.id + "." + h);
    }
  }
}

async function afterCast(battle: any, k: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || x?.id !== SWALLOW_ID || !isArakawa(k)) return false;
  if (castRecordOf(k, x.name)?.fellBack || !k.alive) return true;
  if (k.hasStatus(REIGN_ID)) await followUp(battle, k);
  if (!k.alive) return true;
  const turns = ARAKAWA.reignTurns + ownTurnTicks(battle, k);
  setStackedStatus(k, reignDef(), 1, 1, k.id, [], turns);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: k.id, status: REIGN_ID, name: REIGN, category: StatusCategory.COMMON_MARK, duration: turns, ref: "tips_2483", known: true, skill: x.name });
  return true;
}

// ───────────────────────── install ─────────────────────────

function installOwner(battle: any, k: Entity): void {
  const tag = "betting:248:";
  registerOwnerHandler(battle, tag + "start:" + k.id, k.id, EV.BATTLE_START, () => {
    setStackedStatus(k, flowDef(), 1, 1, k.id, [{ prop: "def", value: -ARAKAWA.defLoss, mode: "ADD_RATE" }], PERSIST);
  });
  registerOwnerHandler(battle, tag + "damage:" + k.id, k.id, EV.BEFORE_DAMAGE, (ctx: any) => onOwnDamage(k, ctx));
  registerOwnerHandler(battle, tag + "taken:" + k.id, k.id, EV.AFTER_DAMAGE, (ctx: any) => onDamageTaken(k, ctx), "ALL");
  registerOwnerHandler(battle, tag + "turn:" + k.id, k.id, EV.TURN_START, (ctx: any) => {
    if (ctx?.actor?.id === k.id && realTurn(ctx)) setNote(k, N_BAR, null);
  }, "SELF", { passive: false });
  const free = tag + "free:" + k.id;
  if (battle.bus.hasHandler(free)) return;
  battle.bus.register({ id: free, ownerId: k.id, code: EV.TURN_END, range: "ALL", priority: LAST_PRIORITY, passive: true, source: "PASSIVE",
    fn: async (ctx: any) => { await freeSwallow(battle, k, ctx); } });
}

function install(battle: any, entities: Entity[]): Installed {
  const units = bettingActive() ? entities.filter(isArakawa) : [];
  if (!units.length) return [];
  installTurnTracker(battle);
  const isolated = "betting:248:isolated";
  if (!battle.bus.hasHandler(isolated)) {
    battle.bus.register({ id: isolated, ownerId: 0, code: EV.BEFORE_DAMAGE, range: "ALL", priority: FIRST_PRIORITY, passive: false,
      fn: async (ctx: any) => { if (ctx?.result && ctx.input?.target?.hasStatus(ISOLATE_ID)) ctx.result.canBeShared = false; } });
  }
  const owners = units.filter((k, i) => units.findIndex(u => u.teamId === k.teamId) === i);   // tips_11: one per team
  owners.forEach(k => installOwner(battle, k));
  installBar(battle, owners);
  return units.map(k => ({ entityId: k.id, mechanic: "逐流: crit +20% damage, 20% lifesteal; mark: DEF -20%, ignores 120 DEF, 30% max HP taken => free 吞噬 (once per turn), push => +30% bar (2 per own turn) · 吞噬 53% + Isolation 2 turns + 270%, 君临 2 turns: 2 x 100% on each of the 2 lowest-HP enemies" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [FLOW_SKILL]: { note: "逐流: '+20% damage on crit' was compiled as a 20% ATK hit and the mark is unknown to the KB; both run in betting-arakawa248.ts", patch: { damage: [], statusRefConditionOnly: [0] } },
  }),
  damageHook, afterCast, install,
};
