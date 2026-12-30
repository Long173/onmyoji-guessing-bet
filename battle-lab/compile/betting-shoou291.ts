// compile/betting-shoou291.ts — 书翁 (SR 291, Global "Bukkuman", wiki "Shoyou") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 291_01..291_03 (+ upgrade lines), buffs 2911_1 天书·攻心 (Heavenly Book: Mind Strike) /
// 2912_1 天书·无隙 (Heavenly Book: Flawless), tips_1 解除 / tips_3 控制效果 / tips_5 间接伤害 / tips_7 先机 / tips_15 维持;
// data/kb/en-text.json; data/kb/ai.json + duiyi.json; vdlonmyoji hero/291.json (its awakened line, the 先机 of 云游, is in the KB).
// Before this module: both Heavenly Books were inert, 云游 dispelled one status (buffs included) from EVERY ally, the
// 先机 line ran on every cast, every L2-L5 line of 云游 / 万象之书 was missing.
//   墨染 Ink Dye (291_01) · 125% ATK (L5), compiled, kept.
//   云游 Wandering the Clouds (291_02, 2 onibi) · heal 8% max HP, 1 control effect removed (dispellable or removable), Flawless
//        1 sustained turn; L5 another ally with the lowest HP ratio: heal 8% + Flawless; L3 a free level-1 万象之书 on the
//        enemy with the lowest HP ratio (80% ATK, Mind Strike at 50%). Awakened 先机: Flawless on himself.
//   万象之书 Book of Phenomena (291_03, 2 onibi) · Mind Strike, then 80% ATK; L5 another enemy with the lowest HP ratio: 80% ATK,
//        then Mind Strike; L3 a free level-1 云游 on the ally with the lowest HP ratio (heal 8%, control removal, Flawless at 15%).
//   Flawless · each non-transferred hit is limited to 9% (L4; level 1: 15%) of the bearer's max HP.
//   Mind Strike · records the damage taken; when it ends: indirect damage = 100% (L4; level 1: 50%) of the record, at most
//        1200% of his max HP.
//   AI (KB + duel notes) · an ally (himself included) below 30% HP => 云游, else 万象之书, basic when onibi is short; targets:
//        lowest HP ratio. Hand-written: the skill choice (the compiled "高于30%" row never chose 万象之书) and the 云游 target
//        (the engine's ally candidates leave the caster out); the enemy targets are compiled.
// Readings (unverified):
//   · 维持 1 turn = until the end of his NEXT turn (SOURCE_TURN 2 ticks, like the other 维持 kits); the 先机 one ends with his
//     first turn.
//   · "生命上限8%" = 8% of HIS max HP (L5 says 书翁生命上限; engine reading elsewhere), no crit.
//   · Mind Strike has no written chance: contested by effect RES. It records HP loss + shield-absorbed damage of every source.
//     Its own cast hit counts on the main target (applied first), not on the L5 target (text order: damage, then the book).
//   · The settlement is normal indirect damage: DEF, crit and damage modifiers apply to it; the 1200% cap is on its base.
//   · Mind Strike re-applied while active: the old record settles at once and a new one starts. Dispelled: no settlement.
//   · When he is defeated his turns stop: Mind Strike settles at once, Flawless ends.
//   · Both Flawless levels on one ally: the stricter limit counts.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import type { StatusDef } from "../kernel/status.ts";
import { StatusBook } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, ensureGlobalHandler, applyContested, controlsOn, entityById,
  noteValue, setNote, targetableFoes, STATUS_TICK_TAG, isVictim
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const SHOOU = Object.freeze({
  heal: 0.08, sustain: 1, hitRatio: 0.8,
  healBelow: 0.3, flawless: 0.09, flawlessL1: 0.15, strike: 1, strikeL1: 0.5, strikeCap: 12,
});
export const FLAWLESS_ID = "bet:2912_1", FLAWLESS_L1_ID = "bet:2912_1:L1", STRIKE_ID = "bet:2911_1";
export const SETTLE_TAG = STATUS_TICK_TAG + "291";
const BASIC = "291_01", WANDER = "291_02", PHENOMENA = "291_03";
const WANDER_NAME = "云游", PHENOMENA_NAME = "万象之书";
/** After the damage modifiers of the other kits (priority 0), before the "last word" handlers. */
const CAP_PRIORITY = -50;

const flawlessDef = (id: string, cap: number): StatusDef => markDef({ id, name: "天书·无隙", category: StatusCategory.BUFF_STATE,
  durationPolicy: "SOURCE_TURN", dispellable: true, removable: true,
  desc: `【增益、状态】受到非传导伤害时，承受伤害不超过生命上限${GameMath.display(cap * 100)}%。` }, StatusBook);
const strikeDef = (): StatusDef => markDef({ id: STRIKE_ID, name: "天书·攻心", category: StatusCategory.DEBUFF_STATE,
  durationPolicy: "SOURCE_TURN", dispellable: true, removable: true,
  desc: "【减益、状态】记录所受到的伤害，结算时，造成等同记录值的间接伤害（100%，技能等级1时50%；不超过书翁生命上限1200%）。" }, StatusBook);

export const isShoou = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, WANDER) && !!skillById(e, PHENOMENA);
const hpRatio = (e: Entity): number => (e.maxHp > 0 ? e.hp / e.maxHp : 0);
const lowest = (pool: Entity[]): Entity | null =>
  pool.reduce<Entity | null>((a, b) => (!a || hpRatio(b) < hpRatio(a) ? b : a), null);
const allies = (battle: any, s: Entity): Entity[] =>
  (battle.teams[s.teamId].aliveMembers() as Entity[]).filter(m => !isSummonUnit(m));
const sustainTurns = (battle: any, s: Entity): number => SHOOU.sustain + (inOwnTurn(battle, s) ? 1 : 0);

// ───────────────────────── Flawless ─────────────────────────

function grantFlawless(battle: any, s: Entity, dst: Entity, maxLevel: boolean, turns: number, skill: string): void {
  if (!dst.alive) return;
  const def = maxLevel ? flawlessDef(FLAWLESS_ID, SHOOU.flawless) : flawlessDef(FLAWLESS_L1_ID, SHOOU.flawlessL1);
  const st = dst.addStatus(def, s.id, 1, turns, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: s.id, dst: dst.id, status: def.id, name: def.name, category: def.category, duration: turns, ref: "2912_1", known: true, tag: st.tag, skill });
}

/** Share of max HP one hit may deal to `e` (null = no Flawless). */
export function flawlessLimit(e: Entity): number | null {
  if (e.hasStatus(FLAWLESS_ID)) return SHOOU.flawless;
  return e.hasStatus(FLAWLESS_L1_ID) ? SHOOU.flawlessL1 : null;
}

function capHit(battle: any, ctx: any): void {
  const v: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!v || !res || ctx.cancelled || res.type === DamageType.CONDUCTION) return;
  const limit = flawlessLimit(v);
  if (limit === null || !(res.final > v.maxHp * limit)) return;
  const ratio = 1 - (v.maxHp * limit) / res.final;
  res.final = v.maxHp * limit;
  battle.trace.push({ t: "DAMAGE_REDUCED", id: v.id, by: "天书·无隙", ratio });
}

// ───────────────────────── Mind Strike ─────────────────────────

interface StrikeRecord { readonly ratio: number; readonly taken: number }
const notePrefix = (sourceId: number): string => "shoou291:strike:" + sourceId + "=";

export function strikeRecord(v: Entity, sourceId: number): StrikeRecord | null {
  const raw = noteValue(v, notePrefix(sourceId));
  if (raw === null) return null;
  const [ratio, taken] = raw.split(":").map(Number);
  return { ratio, taken };
}
const saveRecord = (v: Entity, sourceId: number, r: StrikeRecord | null): void =>
  setNote(v, notePrefix(sourceId), r === null ? null : r.ratio + ":" + r.taken);
const strikeOn = (v: Entity, sourceId: number) => v.statuses.find(st => st.def.id === STRIKE_ID && st.sourceId === sourceId);

async function settle(battle: any, s: Entity, v: Entity, rec: StrikeRecord | null, reason: string): Promise<void> {
  if (!rec || !(rec.taken > 0) || !v.alive) return;
  const base = Math.min(rec.taken * rec.ratio, s.maxHp * SHOOU.strikeCap);
  battle.trace.push({ t: "PASSIVE_PROC", actor: s.id, skill: "天书·攻心", target: v.id, effect: `结算（${reason}）：记录 ${GameMath.display(rec.taken)}，间接伤害 ${GameMath.display(base)}` });
  await dealDamage(battle, { source: s, target: v, base, rate: 1, type: DamageType.INDIRECT, skillTag: SETTLE_TAG });
}

async function applyStrike(battle: any, s: Entity, v: Entity, ratio: number, skill: string): Promise<void> {
  if (!v.alive || !s.alive) return;
  const old = strikeOn(v, s.id) ? strikeRecord(v, s.id) : null;
  if (!await applyContested(battle, s, v, strikeDef(), null, sustainTurns(battle, s), [], { skill, ref: "2911_1" })) return;
  saveRecord(v, s.id, { ratio, taken: 0 });
  await settle(battle, s, v, old, "REAPPLIED");
}

function recordDamage(ctx: any): void {
  const v: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!v || !res || ctx.input.skillTag === SETTLE_TAG) return;
  const taken = Number(res.applied ?? 0) + Number(res.absorbed ?? 0);
  if (!(taken > 0)) return;
  for (const st of v.statuses.filter(x => x.def.id === STRIKE_ID)) {
    const rec = strikeRecord(v, st.sourceId);
    if (rec) saveRecord(v, st.sourceId, { ...rec, taken: rec.taken + taken });
  }
}

/** Mind Strike left `v`: an expiry settles the record, a dispel drops it. */
async function onStrikeGone(battle: any, units: Entity[], ctx: any, isExpiry: boolean): Promise<void> {
  const v: Entity | undefined = ctx?.entity;
  if (ctx?.status !== STRIKE_ID || !v) return;
  for (const s of units) {
    const rec = strikeRecord(v, s.id);
    if (!rec || strikeOn(v, s.id)) continue;
    saveRecord(v, s.id, null);
    if (isExpiry) await settle(battle, s, v, rec, "DURATION");
  }
}

async function onDefeated(battle: any, s: Entity): Promise<void> {
  for (const e of battle.allEntities() as Entity[]) {
    for (const st of e.statuses.filter(x => x.sourceId === s.id && [FLAWLESS_ID, FLAWLESS_L1_ID, STRIKE_ID].includes(x.def.id))) {
      if (!e.expireStatus(st)) continue;
      battle.trace.push({ t: "STATUS_EXPIRE", id: e.id, status: st.def.id, name: st.def.name, reason: "SOURCE_DEFEATED" });
      if (st.def.id !== STRIKE_ID) continue;
      const rec = strikeRecord(e, s.id);
      saveRecord(e, s.id, null);
      await settle(battle, s, e, rec, "SOURCE_DEFEATED");
    }
  }
}

// ───────────────────────── casts ─────────────────────────

/** 驱散或解除: the oldest control effect that can be dispelled or removed. */
function removeControl(battle: any, s: Entity, dst: Entity, skill: string): void {
  const st = controlsOn(dst).find(x => x.def.dispellable || x.def.removable);
  if (!st || !dst.expireStatus(st)) return;
  const row = { status: st.def.id, name: st.def.name, by: st.def.dispellable ? "DISPEL" : "REMOVE", side: "ALLY", what: "CONTROL", src: s.id, skill };
  battle.trace.push({ t: "STATUS_REMOVE", id: dst.id, ...row });
  battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: dst, ...row }, dst.id, dst.teamId);
}

async function aid(battle: any, s: Entity, dst: Entity, maxLevel: boolean, cleanse: boolean): Promise<void> {
  await battle.heal(s, dst, s.maxHp * SHOOU.heal, { crit: false });
  if (cleanse) removeControl(battle, s, dst, WANDER_NAME);
  grantFlawless(battle, s, dst, maxLevel, sustainTurns(battle, s), WANDER_NAME);
}

const hit = (battle: any, s: Entity, v: Entity, segment: number): Promise<void> =>
  battle.withinResolution({ id: "HIT:" + PHENOMENA_NAME + "#" + segment, type: "HIT" }, async () => {
    if (v.alive && s.alive) await battle.damage(s, v, s.prop("atk") * SHOOU.hitRatio, DamageType.NORMAL, 1, null);
  });

const traceFreeCast = (battle: any, s: Entity, ref: string, skill: string, target: Entity): void =>
  battle.trace.push({ t: "SUBCAST", actor: s.id, ref, skill, target: target.id, clause: "Lv.3：免消耗施放（技能等级1）" });

/** L3 of 云游: level-1 万象之书, no onibi. */
async function freePhenomena(battle: any, s: Entity): Promise<void> {
  const v = lowest(targetableFoes(battle, s));
  if (!v || !s.alive) return;
  traceFreeCast(battle, s, PHENOMENA, PHENOMENA_NAME, v);
  await battle.withinResolution({ id: "SKILL:" + PHENOMENA_NAME, type: "SKILL" }, async () => {
    await applyStrike(battle, s, v, SHOOU.strikeL1, PHENOMENA_NAME);
    await hit(battle, s, v, 1);
  });
}

/** L3 of 万象之书: level-1 云游, no onibi. */
async function freeWander(battle: any, s: Entity): Promise<void> {
  const dst = lowest(allies(battle, s));
  if (!dst || !s.alive) return;
  traceFreeCast(battle, s, WANDER, WANDER_NAME, dst);
  await aid(battle, s, dst, false, true);
}

async function castWander(battle: any, s: Entity, target: Entity | undefined): Promise<void> {
  const main = target?.alive && target.teamId === s.teamId ? target : lowest(allies(battle, s)) ?? s;
  await aid(battle, s, main, true, true);
  const other = lowest(allies(battle, s).filter(m => m.id !== main.id));
  if (other) await aid(battle, s, other, true, false);
  await freePhenomena(battle, s);
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== PHENOMENA) return null;
  return {
    kind: "SHOOU291_PHENOMENA",
    run: async (battle, s, hurt, primary) => {
      const main = primary?.alive && isVictim(s, primary) ? primary : lowest(targetableFoes(battle, s));
      if (!main) return;
      const other = lowest(targetableFoes(battle, s).filter(v => v.id !== main.id));
      hurt.push(main, ...(other ? [other] : []));
      await applyStrike(battle, s, main, SHOOU.strike, PHENOMENA_NAME);
      await hit(battle, s, main, 1);
      if (!other) return;
      await hit(battle, s, other, 2);
      await applyStrike(battle, s, other, SHOOU.strike, PHENOMENA_NAME);
    },
  };
}

async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || !isShoou(self) || (x?.id !== WANDER && x?.id !== PHENOMENA)) return false;
  if (x.id === WANDER) await castWander(battle, self, target);
  else await freeWander(battle, self);
  return true;
}

function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isShoou(self)) return null;
  const needsHeal = allies(battle, self).some(m => hpRatio(m) < SHOOU.healBelow);
  const sk = skillById(self, needsHeal ? WANDER : PHENOMENA);
  const cost = costOf(sk);
  if (!(cost > 0) || battle.teams[self.teamId].orbs.canPay(cost))
    return { skill: sk, rule: needsHeal ? "书翁: 存在友方生命低于30% → 云游 (KB AI)" : "书翁: 所有友方生命高于30% → 万象之书 (KB AI)" };
  const basic = skillById(self, BASIC);
  return basic ? { skill: basic, rule: "书翁: 鬼火不足 → 墨染" } : null;
}

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== WANDER || !isShoou(self)) return null;
  const pick = lowest([self, ...cands.filter(c => c.id !== self.id && c.teamId === self.teamId && c.alive && !isSummonUnit(c))]);
  return pick ? { target: pick, rule: "书翁: 云游 → 生命比例最低的友方（含自身，KB AI）" } : null;
}

// ───────────────────────── install ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isShoou);
  if (!units.length) return [];
  installTurnTracker(battle);
  if (!battle.bus.hasHandler("betting:291:cap")) {
    battle.bus.register({ id: "betting:291:cap", ownerId: 0, code: EV.BEFORE_DAMAGE, range: "ALL", priority: CAP_PRIORITY, passive: false,
      fn: async (ctx: any) => { capHit(battle, ctx); } });
  }
  ensureGlobalHandler(battle, "betting:291:record", EV.AFTER_DAMAGE, recordDamage);
  ensureGlobalHandler(battle, "betting:291:expire", EV.STATUS_EXPIRE, (ctx: any) => onStrikeGone(battle, units, ctx, true));
  ensureGlobalHandler(battle, "betting:291:remove", EV.STATUS_REMOVE, (ctx: any) => onStrikeGone(battle, units, ctx, false));
  ensureGlobalHandler(battle, "betting:291:defeated", EV.DEATH, async (ctx: any) => {
    const s = units.find(u => u.id === ctx?.target?.id);
    if (s) await onDefeated(battle, s);
  });
  ensureGlobalHandler(battle, "betting:291:start", EV.BATTLE_START, () => {
    for (const s of units) {
      if (entityById(battle, s.id)?.alive && !s.hasStatus(FLAWLESS_ID)) grantFlawless(battle, s, s, true, SHOOU.sustain, WANDER_NAME + "·先机");
    }
  });
  return units.map(s => ({ entityId: s.id, mechanic: "云游 heal 8% / 1 control removed / Flawless (hits ≤ 9% max HP) on 2 allies + free level-1 万象之书 · 万象之书 80% + Mind Strike (100% of the damage taken) on 2 enemies + free level-1 云游 · 先机 Flawless" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [WANDER]: { note: "云游: heal, control removal, Flawless, 先机, L3 and L5 run in betting-shoou291.ts (compiled: 1 status dispelled from every ally, 先机 on every cast)", patch: { heal: [], purge: [], statusRefConditionOnly: [0, 1], targeting: ["友方目标"] } },
    [PHENOMENA]: { note: "万象之书: Mind Strike (record + settlement), the L5 second enemy and the L3 free 云游 run in betting-shoou291.ts (compiled Mind Strike was inert)", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  target,
  install,
};
