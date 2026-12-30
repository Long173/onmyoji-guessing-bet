// compile/betting-koi.ts — 鲤鱼精 (R 206, Global "Koi") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 206_01..206_03 (+ upgrade lines), tips_6 护盾 (Shield) / tips_2 基础概率 /
// tips_110 禁锢 (Bind: "only normal attacks; enough damage breaks it"); data/kb/en-text.json (Global, same meaning);
// data/kb/ai.json row 206. No buff entries exist for Koi and the Vietnamese translation site has no Koi page
// (checked 2026-12-10). Before this module only the compiled 115% Tail Whip, an untimed 18% shield and a 2-turn Bind
// counted on Koi's own turns ran: no dispel, no Effect HIT, no indirect-damage cut, no cage HP, no crit cut, no
// turn-end damage.
//   尾鞭 Tail Whip (206_01) · 115% ATK (L4/L5, hit run here) + L3 dispel 1 buff (first dispellable BUFF status on the
//        target, mount order). KB target rule: effective HP ratio = HP ratio − 20% when the unit has a buff; units
//        whose effective ratio is below 20% first (lowest).
//   泡泡之盾 Bubble Shield (206_02, 3 onibi) · every non-summon ally: Shield of 18% (L4) of Koi's max HP + Effect HIT
//        +10%, 2 turns counted on the bearer's turns. The shield and the buff are one effect: the shield breaking ends
//        the buff, the buff expiring / being dispelled ends the shield. A new cast replaces the old bubble.
//        L5: while the bubble lasts, indirect damage taken −50%.
//   泡泡之牢 Bubble Prison (206_03, 3 onibi) · 100% base chance (effect HIT vs RES) to Bind the target for 2 turns
//        (bearer's turns; normal attacks only) and −20% crit. The cage absorbs 180% (L5) of Koi's ATK: it is a
//        non-dispellable shield on the bound enemy; when it breaks the Bind ends (and the crit cut with it); when the
//        Bind ends any other way the cage goes too. L2/L4: after each turn of the bound enemy, 63% of Koi's ATK on it.
//   AI (KB) · any non-summon ally without Koi's shield ⇒ Bubble Shield; all have it ⇒ Bubble Prison on the enemy with
//        the highest crit rate; onibi short ⇒ Tail Whip.
// Readings (unverified — listed in the coverage note):
//   · "12–18% of max HP" is Koi's max HP (the compiled reading), not each ally's own.
//   · Effect HIT +10% and the L5 indirect cut belong to the shield: they end when the shield breaks.
//   · The cage is a shield on the bound enemy, so any damage it takes (Koi's side included) chips it; the −20% crit
//     ends with the Bind. The 63% turn-end hit goes through the normal damage path (absorbed by the cage first) and
//     stops when Koi is dead.
//   · "在回合后" = after the bound enemy's own turn (each turn end while bound, both turns).
//   · Tail Whip's dispel takes statuses only (plain kernel shields are not statuses); a Bubble Shield on the target
//     counts as a buff (dispelling it breaks its shield).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, noteValue, setNote,
  untargetableInBetting, applyContested, entityById, isVictim
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { inOwnTurn } from "./betting-scope.ts";

export const KOI = Object.freeze({
  whipRatio: 115, whipDispel: 1, lowHp: 0.2, buffPenalty: 0.2,
  bubbleRatio: 0.18, bubbleTurns: 2, bubbleEfh: 0.1, indirectCut: 0.5,
  prisonChance: 1, prisonTurns: 2, cageRatio: 1.8, critCut: -0.2, tickRatio: 63,
});
export const BUBBLE_ID = "bet:206_bubble";
export const BUBBLE_TAG = "206bubble", CAGE_TAG = "206cage";
const N_CAGE = "206:cage:";
/** Target of Koi's current 泡泡之牢 cast (captured by the wrapped execute, read by afterCast). */
const PRISON_TARGET = new WeakMap<object, Entity>();

const bubbleDef = () => markDef({ id: BUBBLE_ID, name: "泡泡之盾", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN", dispellable: true, removable: true,
  desc: "【增益、状态】护盾：吸收鲤鱼精生命上限18%的伤害，提升10%效果命中，持续2回合；护盾存在时获得50%间接伤害减免。" }, StatusBook);

export const isKoi = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "206_02") && !!skillById(e, "206_03");
const shieldPrefix = (tag: string) => "sh_" + tag + "_";
/** Live (unbroken) shield with `tag` on `e` (optionally from `src`). */
export const liveShield = (e: Entity, tag: string, src: number | null = null): any =>
  ((e?.shields ?? []) as any[]).find(sh => !sh.broken && String(sh.id).startsWith(shieldPrefix(tag)) && (src === null || sh.sourceId === src)) ?? null;
export const hasBubble = (e: Entity): boolean => !!liveShield(e, BUBBLE_TAG);
const bubbleStatus = (e: Entity): any => e.statuses.find(s => s.def.id === BUBBLE_ID) ?? null;
export const prisonBind = (e: Entity, k: Entity | number): any => {
  const id = typeof k === "number" ? k : k.id;
  return e.statuses.find(s => s.def.id === "bind" && s.sourceId === id) ?? null;
};
const alliesOf = (battle: any, k: Entity): Entity[] =>
  (battle.teams[k.teamId].members as Entity[]).filter(e => e.alive && !isSummonUnit(e));
const hpRatio = (e: Entity): number => e.hp / e.maxHp;
const hasBuff = (e: Entity): boolean => e.statuses.some(s => String(s.def.category).startsWith("BUFF"));

/** One hit of `ratio`% of Koi's ATK through the normal damage path. */
const strike = (battle: any, k: Entity, v: Entity, ratio: number, name: string, i: number) =>
  battle.withinResolution({ id: "HIT:" + name + "#" + i, type: "HIT" }, () =>
    battle.damage(k, v, k.prop("atk") * ratio / 100, DamageType.NORMAL, 1, null));

// ───────────────────────── 尾鞭 Tail Whip ─────────────────────────

/** L3: dispel the first dispellable buff status on `v` (mount order). Returns the removed status id or null. */
export function dispelOneBuff(battle: any, k: Entity, v: Entity, skill: string): string | null {
  if (!v?.alive) return null;
  const st = v.statuses.find(s => String(s.def.category).startsWith("BUFF") && s.def.dispellable);
  if (!st || !v.expireStatus(st)) return null;
  battle.trace.push({ t: "STATUS_REMOVE", id: v.id, status: st.def.id, name: st.def.name, by: "DISPEL", side: "ENEMY", what: "BUFF", src: k.id, skill, order: "挂载顺序" });
  battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: v, status: st.def.id, name: st.def.name, by: "DISPEL", side: "ENEMY", what: "BUFF", src: k.id, skill }, v.id, v.teamId);
  return st.def.id;
}

function damageHook(x: any): any {
  if (!bettingActive() || x?.id !== "206_01") return null;
  const ratio = Number(x.damage?.[0]?.ratioMax ?? KOI.whipRatio);
  return {
    kind: "KOI_TAIL_WHIP",
    run: async (battle: any, k: Entity, hurt: Entity[], primary?: Entity) => {
      const v = primary?.alive && isVictim(k, primary) ? primary : null;
      if (!v) return;
      hurt.push(v);
      await strike(battle, k, v, ratio, x.name ?? "尾鞭", 1);
      dispelOneBuff(battle, k, v, (x.name ?? "尾鞭") + "·L3");
    },
  };
}

// ───────────────────────── 泡泡之盾 Bubble Shield ─────────────────────────

function dropBubble(e: Entity): void {
  const st = bubbleStatus(e);
  if (st) e.expireStatus(st);
  for (const sh of (e.shields ?? []) as any[]) if (!sh.broken && String(sh.id).startsWith(shieldPrefix(BUBBLE_TAG))) sh.broken = true;
}

/** Bubble on every non-summon ally: shield 18% of Koi's max HP + Effect HIT +10%, 2 bearer turns. */
export function bubbleShield(battle: any, k: Entity, skill: string): Entity[] {
  const value = k.maxHp * KOI.bubbleRatio;
  const out: Entity[] = [];
  for (const a of alliesOf(battle, k)) {
    dropBubble(a);
    const st = a.addStatus(bubbleDef(), k.id, 1, KOI.bubbleTurns, [{ prop: "efh", value: KOI.bubbleEfh, mode: "FIXED" }], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: a.id, status: BUBBLE_ID, name: "泡泡之盾", category: StatusCategory.BUFF_STATE, duration: KOI.bubbleTurns, ref: "tips_6", known: true, tag: st.tag, skill });
    a.addShield({ value, sourceId: k.id, dispellable: true, tag: BUBBLE_TAG });
    battle.trace.push({ t: "SHIELD_APPLY", src: k.id, dst: a.id, value: Math.round(value), base: "maxHp", ratio: KOI.bubbleRatio * 100, skill, duration: KOI.bubbleTurns });
    out.push(a);
  }
  return out;
}

/** The bubble's shield and buff end together. */
function syncBubble(battle: any, e: Entity): void {
  const st = bubbleStatus(e), sh = liveShield(e, BUBBLE_TAG);
  if (st && !sh) {
    e.expireStatus(st);
    battle.trace.push({ t: "STATUS_REMOVE", id: e.id, status: BUBBLE_ID, name: "泡泡之盾", by: "SHIELD_BROKEN", src: st.sourceId, skill: "泡泡之盾" });
  } else if (!st && sh) {
    sh.broken = true;
    battle.trace.push({ t: "SHIELD_EXPIRE", id: e.id, shield: sh.id, remaining: Math.round(sh.value), skill: "泡泡之盾" });
  }
}

// ───────────────────────── 泡泡之牢 Bubble Prison ─────────────────────────

function dropPrison(e: Entity, kId: number): void {
  const st = prisonBind(e, kId);
  if (st) e.expireStatus(st);
  const sh = liveShield(e, CAGE_TAG, kId);
  if (sh) sh.broken = true;
  setNote(e, N_CAGE, null);
}

/** Bind 2 bearer turns (−20% crit) + a cage of 180% of Koi's ATK on `v`. Returns true when the Bind landed. */
export async function bubblePrison(battle: any, k: Entity, v: Entity, skill: string): Promise<boolean> {
  if (!v?.alive || v.teamId === k.teamId) return false;
  dropPrison(v, k.id);
  const turns = KOI.prisonTurns + (inOwnTurn(battle, v) ? 1 : 0);
  const landed = await applyContested(battle, k, v, bearerTurnControl("bind"), KOI.prisonChance, turns,
    [{ prop: "cri", value: KOI.critCut, mode: "FIXED" }], { skill, ref: "tips_110" });
  if (!landed) return false;
  const value = k.prop("atk") * KOI.cageRatio;
  v.addShield({ value, sourceId: k.id, dispellable: false, tag: CAGE_TAG });
  setNote(v, N_CAGE, k.id);
  battle.trace.push({ t: "SHIELD_APPLY", src: k.id, dst: v.id, value: Math.round(value), base: "atk", ratio: KOI.cageRatio * 100, skill, reason: "禁锢（牢笼吸收量）", duration: turns });
  return true;
}

/** The cage and its Bind end together. */
function syncCage(battle: any, e: Entity): void {
  const src = noteValue(e, N_CAGE);
  if (src === null) return;
  const kId = Number(src);
  const st = prisonBind(e, kId), sh = liveShield(e, CAGE_TAG, kId);
  if (st && sh) return;
  setNote(e, N_CAGE, null);
  if (st && e.expireStatus(st)) {
    battle.trace.push({ t: "STATUS_REMOVE", id: e.id, status: "bind", name: "禁锢", by: "CAGE_BROKEN", side: "ENEMY", what: "CONTROL", src: kId, skill: "泡泡之牢" });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: e, status: "bind", name: "禁锢", by: "CAGE_BROKEN", side: "ENEMY", what: "CONTROL", src: kId, skill: "泡泡之牢" }, e.id, e.teamId);
  }
  if (sh) {
    sh.broken = true;
    battle.trace.push({ t: "SHIELD_EXPIRE", id: e.id, shield: sh.id, remaining: Math.round(sh.value), skill: "泡泡之牢" });
  }
}

const syncAll = (battle: any, e: Entity | null | undefined): void => {
  if (!e) return;
  syncBubble(battle, e);
  syncCage(battle, e);
};

// ───────────────────────── kit hooks ─────────────────────────

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || !isKoi(self)) return false;
  if (x?.id === "206_02") {
    bubbleShield(battle, self, x.name ?? "泡泡之盾");
    return true;
  }
  if (x?.id === "206_03") {
    const v = PRISON_TARGET.get(self);
    PRISON_TARGET.delete(self);
    if (v) await bubblePrison(battle, self, v, x.name ?? "泡泡之牢");
    return true;
  }
  return false;
}

/** KB AI: any non-summon ally without Koi's shield ⇒ skill 2; all have it ⇒ skill 3; onibi short ⇒ skill 1. */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isKoi(self)) return null;
  const shield = skillById(self, "206_02"), prison = skillById(self, "206_03"), whip = skillById(self, "206_01");
  const pay = (sk: any): boolean => !!sk && battle.teams[self.teamId].orbs.canPay(costOf(sk));
  const missing = alliesOf(battle, self).some(a => !hasBubble(a));
  if (missing && pay(shield)) return { skill: shield, rule: "鲤鱼精: 任一友方没有鲤鱼精的护盾 → 泡泡之盾 (KB AI)" };
  if (!missing && pay(prison)) return { skill: prison, rule: "鲤鱼精: 所有友方拥有鲤鱼精的护盾 → 泡泡之牢 (KB AI)" };
  return whip ? { skill: whip, rule: "鲤鱼精: 鬼火不足 → 尾鞭" } : null;
}

/** KB target rules: 尾鞭 low HP (buffed units count 20% lower); 泡泡之牢 highest crit. */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || !isKoi(self)) return null;
  const foes = cands.filter(c => c.alive && c.teamId !== self.teamId && !untargetableInBetting(c));
  if (x?.id === "206_03") {
    const best = [...foes].sort((a, b) => b.prop("cri") - a.prop("cri"))[0];
    return best ? { target: best, rule: "鲤鱼精: 泡泡之牢优先选择暴击属性高的单位 (KB)" } : null;
  }
  if (x?.id === "206_01") {
    const eff = (e: Entity): number => hpRatio(e) - (hasBuff(e) ? KOI.buffPenalty : 0);
    const low = foes.filter(e => eff(e) < KOI.lowHp).sort((a, b) => eff(a) - eff(b));
    return low[0] ? { target: low[0], rule: "鲤鱼精: 尾鞭优先选择血量低于20%的单位（带增益的单位血量按-20%计） (KB)" } : null;
  }
  return null;
}

/** Captures the target of 泡泡之牢 (afterCast has none). Idempotent. */
function wrapPrison(k: Entity): void {
  const sk = skillById(k, "206_03");
  if (!sk || sk.__koi || typeof sk.execute !== "function") return;
  Object.defineProperty(sk, "__koi", { value: true, enumerable: false });
  const orig = sk.execute;
  sk.execute = async (b: any, self: Entity, tgt: Entity, ctx?: any, opts?: any) => {
    if (tgt) PRISON_TARGET.set(self, tgt);
    try { return await orig(b, self, tgt, ctx, opts); } finally { PRISON_TARGET.delete(self); }
  };
}

function installGlobal(battle: any): void {
  // L5: indirect damage −50% while the bubble lasts (the bubble outlives Koi).
  ensureGlobalHandler(battle, "betting:206:indirect-cut", EV.BEFORE_DAMAGE, (ctx: any) => {
    const dst: Entity | undefined = ctx?.input?.target;
    const res = ctx?.result;
    if (!dst || !res || res.type !== DamageType.INDIRECT || res.ignoresModifiers) return;
    if (!bubbleStatus(dst) || !hasBubble(dst)) return;
    res.final *= 1 - KOI.indirectCut;
  });
  ensureGlobalHandler(battle, "betting:206:sync:break", EV.SHIELD_BREAK, (ctx: any) => syncAll(battle, ctx?.target));
  ensureGlobalHandler(battle, "betting:206:sync:remove", EV.STATUS_REMOVE, (ctx: any) => syncAll(battle, ctx?.entity));
  ensureGlobalHandler(battle, "betting:206:sync:expire", EV.STATUS_EXPIRE, (ctx: any) => syncAll(battle, ctx?.entity));
  ensureGlobalHandler(battle, "betting:206:sync:action", EV.ACTION_END, () => {
    for (const e of battle.allEntities() as Entity[]) syncAll(battle, e);
  });
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const kois = entities.filter(isKoi);
  if (!kois.length) return out;
  installGlobal(battle);
  for (const k of kois) {
    wrapPrison(k);
    // 泡泡之牢 L2/L4: after each turn of an enemy in her cage, 63% of her ATK on it.
    registerOwnerHandler(battle, "betting:206:prison-tick:" + k.id, k.id, EV.TURN_END, async (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (!a || !a.alive || !k.alive || a.teamId === k.teamId) return;
      syncCage(battle, a);
      if (!prisonBind(a, k) || !liveShield(a, CAGE_TAG, k.id)) return;
      battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "泡泡之牢·L2", target: a.id, effect: KOI.tickRatio + "%攻击（禁锢目标回合后）" });
      await strike(battle, k, a, KOI.tickRatio, "泡泡之牢·回合后", 1);
      await battle.drainEvents();
    }, "ALL", { passive: false });
    out.push({ entityId: k.id, mechanic: "尾鞭 115% + L3 dispel 1 buff · 泡泡之盾 (non-summon allies: shield 18% of Koi's max HP + Effect HIT +10%, 2 bearer turns, L5 indirect damage −50%) · 泡泡之牢 (100% base Bind 2 bearer turns, −20% crit, cage = 180% ATK shield that frees the target when broken, L2/L4 63% after each bound enemy turn) · KB AI / targets" });
  }
  return out;
}

/** Test helper: the Koi that owns the cage on `e` (null when none). */
export const cageOwner = (battle: any, e: Entity): Entity | null => {
  const v = noteValue(e, N_CAGE);
  return v === null ? null : entityById(battle, Number(v));
};

export const KIT: BettingKit = {
  patches: Object.freeze({
    "206_02": { note: "泡泡之盾: the timed shield (Koi's max HP 18%), Effect HIT +10% and the L5 indirect cut run in betting-koi.ts (compiled untimed shield removed)", patch: { shield: [] } },
    "206_03": { note: "泡泡之牢: Bind on the bearer's turns, cage (180% ATK), −20% crit and the L2/L4 63% turn-end hit run in betting-koi.ts (compiled Koi-turn Bind removed; the generated patch already removed the misplaced self-shield)", patch: { controlRefs: [], shield: [] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  target,
  install,
};
