// compile/betting-syaoran588.ts — 李小狼 (SSR 588, collab, "Syaoran Li") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 588_01..588_03 (+ upgrade lines), buff 5882_1 (Talisman), tips_7 / tips_11 / tips_20;
// vdlonmyoji hero 588 (same text; the recovery per talisman is its awakened line, already in the KB; no sub-skill);
// data/kb/ai.json row 588; duiyi.json (no AI note). No rule links this unit to Sakura Kinomoto 587.
// Before this module there were no talismans at all: no cheaper cast, no damage cut, no recovery, no max-HP cut, and
// Thunder was a plain 315% hit for 3 onibi.
//   火神招来 Fire (588_01) · 125% ATK (L5, compiled, kept).
//   魔力追踪 Tracking (588_02, passive, unique per side, sealed by passive suppression)
//        +1 talisman: battle start (L5), end of each own turn (100%, L2), another ally casting a skill in its own turn (L3).
//        Each one gained after battle start: +15% action bar (L4). Each one consumed: recovers 65% ATK.
//        A talisman (max 3): Thunder costs 1 onibi less, -15% damage taken.
//   雷帝招来 Thunder (588_03, 3 onibi) · consumes all talismans; each cuts the target's max HP by 11% of its initial value
//        (at most 235% of initial ATK) for 5 turns; then 315% ATK (L4) + 40 points per talisman (L3).
//        L5: the target's non-crit damage is reduced by 1% per 1% of max HP cut.
//   AI · compiled KB rows kept: Thunder whenever affordable, on the enemy with the highest HP; else Fire.
// Readings (decided here; the user cannot check collab units):
//   · The coefficient bonus is +40 points per talisman (355 / 395 / 435%), not x1.4.
//   · A new cut does not add to the one still on the target: the larger stays and the 5 turns (the target's own) start again.
//   · The cut has no written chance and no named status: it always lands (debuff immunity stops it) and cannot be dispelled, like the other max-HP cuts of
//     this simulator. When it ends the max HP comes back, the lost HP does not.
//   · L5 counts whole percents of the initial max HP really cut (after the ATK cap) and covers every non-crit damage of the
//     target except fixed damage.
//   · A talisman refused at the cap gives no action bar. Basic attacks, counters and assists are not skill casts.
//   · The mark itself (cheaper cast, damage cut) and its consumption go on under passive suppression; the recovery does not.
// Not modelled: nothing (the monster exception has no meaning in duels).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import type { StatusDef } from "../kernel/status.ts";
import { findImmuneStatus, StatusBook } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import { castRecordOf } from "./cast-record.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, ensureGlobalHandler, isSummonUnit, isVictim, markDef, noteValue, passiveSuppressed, registerOwnerHandler,
  setNote, setStackedStatus, shiftBar, skillById, stacksOn, targetableFoes,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const SYAORAN = Object.freeze({
  cap: 3, damageCut: 0.15, bar: 0.15, recoverAtk: 0.65,
  maxHpCut: 0.11, maxHpCutAtkCap: 2.35, cutTurns: 5, ratio: 315, ratioPerTalisman: 40,
});
export const TALISMAN_ID = "bet:5882_1", CUT_ID = "bet:588:max-hp";
const PASSIVE_ID = "588_02", THUNDER_ID = "588_03", PASSIVE = "魔力追踪";
/** On the target, per Syaoran: max HP taken away. */
const N_CUT = "bet588:cut:";

const talismanDef = (): StatusDef => markDef({ id: TALISMAN_ID, name: "道符", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】每张使『雷帝招来』鬼火消耗-1、受到的伤害-15%，上限3张。" }, StatusBook);
const cutDef = (): StatusDef => markDef({ id: CUT_ID, name: "雷帝招来·生命上限降低", category: StatusCategory.DEBUFF_STATE,
  durationPolicy: "TARGET_TURN", desc: "生命上限降低；每降低1%，造成的非暴击伤害降低1%。" }, StatusBook);

export const isSyaoran = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE_ID) && !!skillById(e, THUNDER_ID);
export const talismansOf = (e: Entity): number => stacksOn(e, TALISMAN_ID, e.id);
export const setTalismans = (k: Entity, n: number): number =>
  setStackedStatus(k, talismanDef(), n, SYAORAN.cap, k.id, [{ prop: "dmgTakenD", value: -SYAORAN.damageCut, mode: "FIXED" }]);
/** Unique per side: the first living one of the team runs the passive. */
const holdsPassive = (battle: any, k: Entity): boolean =>
  (battle.teams[k.teamId].members as Entity[]).find(e => e.alive && isSyaoran(e)) === k;

// ───────────────────────── talismans ─────────────────────────

function gainTalisman(battle: any, k: Entity, reason: string, withBar: boolean): void {
  const before = talismansOf(k);
  if (!bettingActive() || !k.alive || before >= SYAORAN.cap || !holdsPassive(battle, k)) return;
  const stacks = setTalismans(k, before + 1);
  battle.trace.push({ t: "STACKS", id: k.id, src: k.id, status: TALISMAN_ID, name: "道符", stacks, skill: PASSIVE, reason });
  if (withBar) shiftBar(battle, k, SYAORAN.bar, PASSIVE);
}

/** Uses up every talisman; returns how many there were. */
async function consumeTalismans(battle: any, k: Entity): Promise<number> {
  const n = talismansOf(k);
  if (n === 0) return 0;
  setTalismans(k, 0);
  battle.trace.push({ t: "STACKS", id: k.id, src: k.id, status: TALISMAN_ID, name: "道符", stacks: 0, skill: PASSIVE, reason: "CONSUMED" });
  if (!passiveSuppressed(k) && holdsPassive(battle, k)) await battle.heal(k, k, k.prop("atk") * SYAORAN.recoverAtk * n, { recover: true });
  return n;
}

const isRealTurn = (ctx: any): boolean => ctx?.type === TurnType.NORMAL || ctx?.type === TurnType.NEW_TURN;

/** An active KB skill other than the basic attack that did not fall back to it. */
function isSpellCast(actor: Entity, sk: any): boolean {
  const id = String(sk?.ir?.id ?? "");
  return /^\d+_\d+$/.test(id) && !id.endsWith("_01") && Number(sk.cost) >= 0 && !castRecordOf(actor, sk.name)?.fellBack;
}

function onAllyCast(battle: any, k: Entity, ctx: any): void {
  const a: Entity | undefined = ctx?.actor;
  // One SKILL_END per real turn, so "at most 1 per turn" needs no counter.
  if (!a || a.id === k.id || a.teamId !== k.teamId || !isRealTurn(ctx) || !isSpellCast(a, ctx.skill)) return;
  gainTalisman(battle, k, "友方施放妖术", true);
}

// ───────────────────────── max-HP cut ─────────────────────────

const initialHp = (v: Entity): number => Number(v.base.hp ?? v.maxHp);
const cutBy = (v: Entity, srcId: number): number => Number(noteValue(v, N_CUT + srcId + "=") ?? 0);
const cutStatuses = (v: Entity) => v.statuses.filter(s => s.def.id === CUT_ID);
/** Whole percents of the initial max HP taken from `v` by Thunder. */
export const cutPercentOf = (v: Entity): number => {
  const total = cutStatuses(v).reduce((sum, s) => sum + cutBy(v, s.sourceId), 0);
  return Math.floor(total / initialHp(v) * 100 + 1e-6);
};

function moveMaxHp(battle: any, v: Entity, next: number, srcId: number): void {
  const before = v.maxHp;
  v.maxHp = next;
  v.hp = Math.min(v.hp, next);
  battle.trace.push({ t: "MAX_HP_CHANGE", id: v.id, before: GameMath.display(before), after: GameMath.display(next), src: srcId, skill: "雷帝招来" });
}

function cutMaxHp(battle: any, k: Entity, v: Entity, talismans: number): void {
  const perCard = Math.min(initialHp(v) * SYAORAN.maxHpCut, Number(k.base.atk ?? 0) * SYAORAN.maxHpCutAtkCap);
  const def = cutDef(), duration = SYAORAN.cutTurns + (inOwnTurn(battle, v) ? 1 : 0);
  const immune = findImmuneStatus(v, def, true);
  if (immune) {
    battle.trace.push({ t: "IMMUNE", src: k.id, dst: v.id, status: CUT_ID, name: def.name, by: immune.def.id, kind: immune.kind, consumed: immune.consumed, ref: THUNDER_ID, skill: "雷帝招来" });
    return;
  }
  v.addStatus(def, k.id, 1, duration, [], 1);
  const had = cutBy(v, k.id);
  const extra = Math.min(v.maxHp - 1, perCard * talismans - had);
  if (extra > 0) {
    moveMaxHp(battle, v, v.maxHp - extra, k.id);
    setNote(v, N_CUT + k.id + "=", had + extra);
  }
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: v.id, status: CUT_ID, name: def.name, category: def.category, duration, ref: THUNDER_ID, known: true, skill: "雷帝招来" });
}

/** Max HP missing from `v` through Thunder right now (forms with their own max HP carry it over). */
export const maxHpCutOn = (v: Entity): number =>
  (v.notes ?? []).filter(n => n.startsWith(N_CUT)).reduce((sum, n) => sum + Number(n.slice(n.indexOf("=") + 1)), 0);

function onCutGone(battle: any, ctx: any): void {
  if (ctx?.entity && ctx.status === CUT_ID) settleCuts(battle, ctx.entity);
}

/** The status is gone (expired or removed): its max HP comes back. */
export function settleCuts(battle: any, v: Entity): void {
  const live = new Set(cutStatuses(v).map(s => String(s.sourceId)));
  for (const note of (v.notes ?? []).filter(n => n.startsWith(N_CUT))) {
    const [srcId, value] = note.slice(N_CUT.length).split("=");
    if (live.has(srcId)) continue;
    setNote(v, N_CUT + srcId + "=", null);
    moveMaxHp(battle, v, v.maxHp + Number(value), Number(srcId));
  }
}

function weakenNonCrit(ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, res = ctx?.result;
  if (!bettingActive() || !src || !res || res.isCrit || res.ignoresModifiers || !(res.final > 0) || !cutStatuses(src).length) return;
  res.final *= Math.max(0, 1 - cutPercentOf(src) / 100);
}

// ───────────────────────── Thunder ─────────────────────────

const cost: BettingKit["cost"] = (_battle, self, sk, base) =>
  (bettingActive() && (sk?.ir ?? sk)?.id === THUNDER_ID && isSyaoran(self) ? Math.max(0, base - talismansOf(self)) : base);

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== THUNDER_ID) return null;
  return {
    kind: "SYAORAN588_THUNDER",
    run: async (battle, k, hurt, primary) => {
      const v = primary?.alive && isVictim(k, primary) ? primary : targetableFoes(battle, k)[0];
      if (!v) return;
      if (!hurt.includes(v)) hurt.push(v);
      const n = await consumeTalismans(battle, k);
      if (n > 0) cutMaxHp(battle, k, v, n);
      const points = Number(x.damage?.[0]?.ratioMax ?? SYAORAN.ratio) + SYAORAN.ratioPerTalisman * n;
      await battle.withinResolution({ id: `HIT:${x.name}#1`, type: "HIT" }, () =>
        battle.damage(k, v, k.prop("atk") * points / 100, DamageType.NORMAL, 1, x.lifesteal ?? null));
    },
  };
}

// ───────────────────────── install ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const units = bettingActive() ? entities.filter(isSyaoran) : [];
  if (!units.length) return [];
  installTurnTracker(battle);
  // Rules of the cut, not of Syaoran: they go on after Syaoran is defeated or sealed.
  for (const code of [EV.STATUS_EXPIRE, EV.STATUS_REMOVE]) ensureGlobalHandler(battle, "betting:588:cut-gone:" + code, code, (ctx: any) => onCutGone(battle, ctx));
  ensureGlobalHandler(battle, "betting:588:non-crit", EV.BEFORE_DAMAGE, weakenNonCrit);
  for (const k of units) {
    registerOwnerHandler(battle, "betting:588:start:" + k.id, k.id, EV.BATTLE_START, () => gainTalisman(battle, k, "先机", false));
    registerOwnerHandler(battle, "betting:588:turn-end:" + k.id, k.id, EV.TURN_END, (ctx: any) => {
      if (ctx?.actor?.id === k.id && isRealTurn(ctx)) gainTalisman(battle, k, "回合结束", true);
    });
    registerOwnerHandler(battle, "betting:588:ally-cast:" + k.id, k.id, EV.SKILL_END, (ctx: any) => onAllyCast(battle, k, ctx), "ALL");
  }
  return units.map(k => ({
    entityId: k.id,
    mechanic: "道符 (max 3): start, own turn end, allied casts; +15% bar each; -1 onibi and -15% damage taken each · 雷帝招来 consumes them: 65% ATK recovery, -11% max HP (≤235% ATK) 5 turns, +40 points each on 315%, target's non-crit damage -1% per 1%",
  }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [PASSIVE_ID]: { note: "魔力追踪: talismans and their recovery run in betting-syaoran588.ts", patch: { heal: [], statusRefConditionOnly: [0, 1] } },
    [THUNDER_ID]: { note: "雷帝招来: talismans, the max-HP cut and the hit run in betting-syaoran588.ts", patch: { statusRefConditionOnly: [0] } },
  }),
  cost,
  damageHook,
  install,
};
