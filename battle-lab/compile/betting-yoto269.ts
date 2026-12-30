// compile/betting-yoto269.ts — 妖刀姬 (SSR 269, Global "Yoto Hime") at max skill level. MAX (betting) mode only.
// (Not 妖刀姬·绯夜猎刃 Scarlet Nightedge 593 — that UR unit is betting-yoto.ts; not 赤影妖刀姬 Akakage 328.)
//
// Sources: data/kb/shikigami.full.json 269_01..269_03 (+ upgrade lines), buff 2693_1 妖华; data/kb/en-text.json (Global:
// Ominous Blade / Hidden Edge / Slaughter, status Mystic Bloom, skill "Hundred Flowers in Disarray"); data/kb/ai.json
// row 269 (cast 3技能 unconditionally; 1技能 targets an enemy below 20% HP first; 3技能 "百花缭乱未解锁时，优先选择生命比例
// 最低的；百花缭乱解锁后，对生命值最高的单位使用百花缭乱"); duel aiText "百花缭乱随机目标，下一次会选择上次目标". The KB has no
// text for 『百花缭乱』 Hundred Flowers in Disarray: Vietnamese translation onmyojicltl.wordpress.com ("Yêu Đao Cơ",
// 2026-12-10) "Tấn công 1 mục tiêu 6 lần mỗi lần gây 60% sát thương", Lv2..Lv5 65 / 70 / 75 / 80%, 3 onibi.
// Before this module: Ominous Blade and the 6 × 58% of Slaughter were compiled, but Slaughter never switched target on
// a kill (nor the L5 +2 hits), the passive (MECHANIC_UNPARSED crit line, never-cast passive) did nothing, Mystic Bloom
// was never entered and Hundred Flowers in Disarray did not exist.
//   不祥之刃 Ominous Blade (269_01) · 120% ATK (L5, compiled, unchanged); KB target <20% HP first (compiled).
//   幽锋 Hidden Edge (269_02, passive, sealed by passive suppression) · each damage instance she deals that crits:
//        Crit DMG +10% permanently (L5), at most +200% (20 stacks, undispellable). At the start of each of her own turns,
//        if her Crit DMG is at least 350%: she permanently enters 妖华 Mystic Bloom (buff mark, undispellable).
//   妖华 Mystic Bloom (buff_2693_1) · her attacks ignore 50% of the target's DEF. Every 8 onibi her side spends (her own
//        casts included): if she is alive and able to act, a free Hundred Flowers in Disarray (pseudo turn) on a random
//        enemy, the target of her last actively cast Hundred Flowers first; this cast's coefficient is halved
//        (6 × 40%); the counter is then cleared. Not sealed by passive suppression (it is the mark's rule).
//   杀戮 Slaughter (269_03, 3 onibi) · 6 hits × 58% ATK (L5) on the target; when a hit defeats it and hits remain, the
//        rest go to the living enemy with the lowest HP; L5: each switch adds 2 hits. Damage loop replaced.
//        In Mystic Bloom it is replaced by 『百花缭乱』 Hundred Flowers in Disarray (3 onibi): 6 hits × 80% ATK (L5).
//   AI · KB cast rule compiled (3技能 whenever affordable, kept). Target (hand-written `target`, the compiled rule could
//        not tell the two states apart): Slaughter → lowest HP ratio enemy; Hundred Flowers → highest current HP enemy.
// Readings (unverified — listed in the coverage note):
//   · Hidden Edge counts every crit damage instance of hers (each hit of a multi-hit; counters / free casts too); the
//     gain applies to the next hits of the same cast. The 350% check uses her total current Crit DMG.
//   · Mystic Bloom: the onibi count starts when she enters it; spends while she cannot act keep accumulating and fire
//     at the next spend she can act on (one free cast per trigger, overflow above 8 cleared).
//   · Hundred Flowers in Disarray keeps Slaughter's switch-on-kill rule (lowest HP enemy) without the L5 +2 hits;
//     the Vietnamese text gives no switch line. "50% DEF" per the KB (the Vietnamese text says 50 points).
//   · "生命最低" (switch) = lowest current HP; "生命值最高" (AI) = highest current HP; "生命比例最低" = lowest HP ratio.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, noteValue, setNote,
  setStackedStatus, stacksOn, passiveSuppressed, untargetableInBetting, PERSIST, isVictim
} from "./betting-shared.ts";

export const YOTO269 = Object.freeze({
  slashRatio: 58, slashHits: 6, switchBonus: 2,
  flowerRatio: 80, flowerHits: 6, freeFactor: 0.5,
  cridPer: 0.1, cridStacks: 20, bloomCrid: 3.5,
  defIgnore: 0.5, onibiPerFree: 8,
});
export const EDGE_ID = "bet:269_edge", BLOOM_ID = "bet:2693_1";
export const FLOWERS = "百花缭乱";
const N_COUNT = "yoto269:onibi=", N_LAST = "yoto269:last=";
const DEF_CONSTANT = 300;   // kernel/damage.ts defenseMultiplier = 300 / (300 + def)

const edgeDef = () => markDef({ id: EDGE_ID, name: "幽锋·暴伤", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "幽锋：造成伤害暴击时，暴击伤害永久增加10%，最多增加200%。" }, StatusBook);
const bloomDef = () => markDef({ id: BLOOM_ID, name: "妖华", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "【增益、印记】攻击时无视50%的防御。友方每消耗8点鬼火，若自身处于可行动状态，对随机敌方目标无消耗施放一次『百花缭乱』，优先选择上一次主动施放『百花缭乱』攻击的目标，本次攻击伤害系数减半，触发后清空鬼火消耗计数。" }, StatusBook);

export const isYoto269 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "269_02") && !!skillById(e, "269_03");
export const inBloom = (e: Entity): boolean => !!e?.statuses?.some(s => s.def.id === BLOOM_ID);
export const edgeStacks = (e: Entity): number => stacksOn(e, EDGE_ID, e.id);
export const onibiCount = (e: Entity): number => Number(noteValue(e, N_COUNT) ?? 0);
export const lastFlowerTarget = (e: Entity): number | null => {
  const v = noteValue(e, N_LAST);
  return v === null ? null : Number(v);
};
const hpRatio = (e: Entity): number => (e.maxHp > 0 ? e.hp / e.maxHp : 0);
const livingFoes = (battle: any, y: Entity): Entity[] =>
  (battle.enemiesOf(y.teamId) as Entity[]).filter(e => e.alive && !untargetableInBetting(e));

/** Units running a free (halved) Hundred Flowers right now. */
const freeCasting = new WeakSet<Entity>();

// ───────────────────────── Hidden Edge ─────────────────────────

function onCrit(battle: any, y: Entity, ctx: any): void {
  const res = ctx?.result, dst: Entity | undefined = ctx?.input?.target;
  if (!bettingActive() || ctx?.input?.source?.id !== y.id || !res?.isCrit || !dst || dst.teamId === y.teamId) return;
  const n = edgeStacks(y);
  if (n >= YOTO269.cridStacks) return;
  const next = setStackedStatus(y, edgeDef(), n + 1, YOTO269.cridStacks, y.id, [{ prop: "crid", value: YOTO269.cridPer, mode: "FIXED" }]);
  battle.trace.push({ t: "STACKS_GAINED", id: y.id, status: EDGE_ID, name: "幽锋", stacks: next, crid: y.prop("crid"), skill: "幽锋" });
}

/** Start of her own turn: Crit DMG ≥ 350% ⇒ Mystic Bloom for good. */
export function checkBloom(battle: any, y: Entity): boolean {
  if (!y.alive || inBloom(y) || passiveSuppressed(y) || !(y.prop("crid") >= YOTO269.bloomCrid - 1e-9)) return false;
  const def = bloomDef();
  const a = y.addStatus(def, y.id, 1, PERSIST, [], 1);
  setNote(y, N_COUNT, 0);
  battle.trace.push({ t: "STATUS_APPLY", src: y.id, dst: y.id, status: BLOOM_ID, name: def.name, category: def.category, duration: PERSIST, ref: "buff_2693_1", known: true, tag: (a as any)?.tag ?? null, skill: "幽锋", crid: y.prop("crid") });
  return true;
}

// ───────────────────────── Mystic Bloom ─────────────────────────

function pierce(y: Entity, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!bettingActive() || !src || !dst || !res || src.id !== y.id || dst.teamId === y.teamId || !inBloom(y)) return;
  const old = Number(res.defenseMultiplier), def = Math.max(0, dst.prop("def"));
  if (!(old > 0) || !(def > 0)) return;
  const next = DEF_CONSTANT / (DEF_CONSTANT + def * (1 - YOTO269.defIgnore));
  res.final *= next / old;
  res.defenseMultiplier = next;
}

/** Free-cast target: the last actively cast Hundred Flowers target if it can be hit, else a random enemy. */
function freeTarget(battle: any, y: Entity): Entity | null {
  const pool = livingFoes(battle, y);
  if (!pool.length) return null;
  const last = lastFlowerTarget(y);
  const hit = pool.find(e => e.id === last);
  if (hit) return hit;
  battle.rng.expect("yoto269_flowers_target");
  return battle.rng.pick(pool) as Entity;
}

async function onSpend(battle: any, y: Entity, ctx: any): Promise<void> {
  if (!bettingActive() || !y.alive || !inBloom(y) || Number(ctx?.team) !== y.teamId) return;
  const n = onibiCount(y) + Math.max(0, Number(ctx?.amount ?? 0));
  setNote(y, N_COUNT, n);
  if (n < YOTO269.onibiPerFree || freeCasting.has(y) || isActionPrevented(y.statusDefs())) return;
  const sk = skillById(y, "269_03"), target = freeTarget(battle, y);
  if (!sk || !target) return;
  setNote(y, N_COUNT, 0);
  battle.trace.push({ t: "SUBCAST", actor: y.id, ref: "269_03", skill: FLOWERS, target: target.id, onibi: n,
    clause: "妖华：友方每消耗8点鬼火，无消耗施放一次『百花缭乱』，本次攻击伤害系数减半" });
  freeCasting.add(y);
  try { await battle.runPseudoTurn(y, TurnType.PSEUDO_TURN, { skill: sk, target, free: true }); }
  finally { freeCasting.delete(y); }
}

// ───────────────────────── Slaughter / Hundred Flowers in Disarray ─────────────────────────

/** Living enemy with the lowest current HP (switch target), excluding `not`. */
function lowestHp(battle: any, y: Entity, not: Entity | null): Entity | null {
  const pool = livingFoes(battle, y).filter(e => e !== not);
  return pool.length ? pool.reduce((a, b) => (b.hp < a.hp ? b : a)) : null;
}

function slaughter(x: any): Hook {
  return {
    kind: "YOTO269_SLAUGHTER",
    run: async (battle, y, hurt, primary) => {
      const bloom = isYoto269(y) && inBloom(y);
      const free = bloom && freeCasting.has(y);
      const name = bloom ? FLOWERS : (x.name ?? "杀戮");
      const ratio = bloom ? YOTO269.flowerRatio * (free ? YOTO269.freeFactor : 1)
        : Number(x.damage?.[0]?.ratioMax ?? YOTO269.slashRatio);
      let v: Entity | null = primary?.alive && isVictim(y, primary) ? primary : lowestHp(battle, y, null);
      if (!v) return;
      if (bloom) {
        battle.trace.push({ t: "SKILL_SWAP", actor: y.id, from: x.name ?? "杀戮", to: FLOWERS, reason: "妖华", free, ratio });
        if (!free) setNote(y, N_LAST, v.id);
      }
      let left = bloom ? YOTO269.flowerHits : YOTO269.slashHits, n = 0;
      while (left > 0 && y.alive && v) {
        const target: Entity = v;
        left--; n++;
        if (!hurt.includes(target)) hurt.push(target);
        await battle.withinResolution({ id: "HIT:" + name + "#" + n, type: "HIT" },
          () => battle.damage(y, target, y.prop("atk") * ratio / 100, x.damage?.[0]?.type ?? DamageType.NORMAL, 1, x.lifesteal ?? null));
        if (target.alive && target.hp > 0) continue;
        if (left <= 0) break;
        v = lowestHp(battle, y, target);
        if (!v) break;
        if (!bloom) left += YOTO269.switchBonus;
        battle.trace.push({ t: "RETARGET", actor: y.id, from: target.id, to: v.id, skill: name, hitsLeft: left });
      }
    },
  };
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "269_03") return null;
  return slaughter(x);
}

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "269_03" || !isYoto269(self)) return null;
  const pool = cands.filter(c => c.alive && c.teamId !== self.teamId);
  if (!pool.length) return null;
  if (inBloom(self)) return { target: pool.reduce((a, b) => (b.hp > a.hp ? b : a)), rule: "妖刀姬: 百花缭乱解锁后，对生命值最高的单位使用百花缭乱 (KB)" };
  return { target: pool.reduce((a, b) => (hpRatio(b) < hpRatio(a) ? b : a)), rule: "妖刀姬: 百花缭乱未解锁时，杀戮优先选择生命比例最低的 (KB)" };
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  for (const y of entities.filter(isYoto269)) {
    const reg = (code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive: boolean) =>
      registerOwnerHandler(battle, "betting:269:" + code + ":" + y.id, y.id, code, fn, range, { passive });
    reg(EV.AFTER_DAMAGE, (ctx: any) => onCrit(battle, y, ctx), "ALL", true);
    reg(EV.TURN_START, (ctx: any) => {
      if (bettingActive() && ctx?.actor?.id === y.id && (ctx.type === "NORMAL" || ctx.type === "NEW_TURN")) checkBloom(battle, y);
    }, "SELF", true);
    reg(EV.BEFORE_DAMAGE, (ctx: any) => pierce(y, ctx), "ALL", false);
    reg(EV.ORB_COST, (ctx: any) => onSpend(battle, y, ctx), "ALL", false);
    out.push({ entityId: y.id, mechanic: "幽锋 crit → Crit DMG +10% (max +200%), ≥350% at turn start → 妖华 (ignore 50% DEF, every 8 ally onibi a free 百花缭乱 at half coefficient) · 杀戮 6 × 58% switch-on-kill (+2 hits per switch) / 百花缭乱 6 × 80%" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "269_02": { note: "幽锋: crit stacking and the Mystic Bloom entry run from betting-yoto269.ts (inert compiled 2693_1 slot made condition-only)", patch: { statusRefConditionOnly: [0] } },
    "269_03": { note: "杀戮: Mystic Bloom is the unlock condition of Hundred Flowers in Disarray (betting-yoto269.ts), not an effect of the cast", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  target,
  install,
};
