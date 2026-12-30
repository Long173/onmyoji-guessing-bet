// compile/betting-takiyashahime.ts — 泷夜叉姬 (SSR 338, Global "Takiyashahime") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 338_01..338_03 (+ upgrade lines), buff 3382_1 月之庇护 (Moon's Protection: "可抵挡1次
// 控制效果"); data/kb/en-text.json (Global: Radiant Sever / Moon Arcana / Shadowless Setting Sun, effects Plunder / Flowing
// Stream / Swift Wind / Immovable); data/kb/ai.json row 338 (cast 3技能 always; 1技能 targets an enemy below 20% HP first —
// both compiled, kept); duel aiText "根据敌方情况自动切换群攻单体的侵略或疾风". The KB has no text for the second form
// 『胧月无眠』 Sleepless Hazy Moon nor for Moon Arcana's cooldown: the Vietnamese translation
// onmyojicltl.wordpress.com/2024/05/19/ky-nang-lang-da-xoa-co/ (2026-12-10): "Tấn công đơn mục tiêu 5 lần mỗi lần gây 50%
// sát thương" (L2..L5 53 / 55 / 58 / 63%), Moon Arcana "Hồi chiêu sau 2 lượt" (L5 -1) and "Mỗi lần chỉ được chọn 1 hiệu ứng"
// (one effect at a time). Game expert (user, 2026-12-10): the single-target form (Sleepless Hazy Moon + Swift Wind) only
// when exactly 1 enemy (living non-summon) remains; otherwise Setting Sun + Plunder.
// Before this module: Radiant Sever 125% and Shadowless Setting Sun 12/24/136% on every enemy (generated IR patch) were
// right; Moon Arcana did nothing (its sentence was unparsed), the second form and all four effects did not exist.
//   曜断 Radiant Sever (338_01) · 125% ATK (L5, compiled, kept). Not a Moon Arcana attack (no effect applies).
//        Awakened (vdlonmyoji 3381 awake "战斗开始时获得5层新月祝福"): 5 stacks at battle start; the stack effect is only on
//        the Vietnamese page above: each +20% crit RES (critRes); at her turn end 1 stack becomes +20% damage dealt.
//   月之奥义 Moon Arcana (338_02, 0 onibi, cooldown 2 - 1 (L5) = 1 of her turns) · switches the form of her skill 3 and
//        attaches ONE effect: 侵掠 Plunder (ignores 180 DEF of a target above 50% HP), 飞流 Flowing Stream (L2: each attack
//        dispels 1 buff of the target, none ⇒ the target's bar -5%), 风疾 Swift Wind (L3: +30% damage to a target below
//        50% HP), 不动 Immovable (L4: the damage does not trigger the target's souls; she gains Moon's Protection for 1
//        turn, blocks 1 control). Folded into her skill-3 cast (see readings): never chosen as an action (gate).
//   月之奥义 skill 3 (338_03, 3 onibi), damage loop replaced:
//        一式 残阳无影 Shadowless Setting Sun · every enemy 12%, 24%, 136% (L5) ATK (segments from the generated patch).
//        二式 胧月无眠 Sleepless Hazy Moon (onmyojicltl) · 5 × 63% (L5) ATK on one enemy (stops if it dies).
//   AI · KB: skill 3 whenever affordable, else Radiant Sever (compiled, kept). The switch (duel aiText + user): when the
//        cooldown allows, the single form with Swift Wind when exactly 1 living non-summon enemy remains, else the AoE
//        form with Plunder; Hazy Moon hits the lowest-HP-ratio enemy below 50% (non-summons first; else the chosen
//        target).
// Readings (unverified — listed in the coverage note):
//   · Moon Arcana does not use her turn: the switch happens at the start of her skill-3 cast when its cooldown is over
//     and the AI wants another form / effect (an actual cast of 338_02, e.g. a forced one, switches the same way).
//     Cooldown 1 = the switch is unavailable during her next own turn. Battle start: Setting Sun + Plunder.
//   · The AI only picks Plunder / Swift Wind (duel aiText); Flowing Stream and Immovable are modelled but never chosen.
//   · "1 enemy remains" counts living non-summon enemies, untargetable ones included; its HP does not matter.
//   · Plunder / Swift Wind read the target's HP ratio before each hit; exactly 50% gets neither.
//   · Flowing Stream: once per target per cast (at its first hit), not per hit; bar push 5%.
//   · Immovable: Moon's Protection granted at each Moon Arcana cast under Immovable, 1 bearer turn (+1 in her own turn).
//   · 新月祝福: the converted damage stacks last for the battle; the conversion runs at the end of her own turns.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import { bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, noteValue, setNote, shiftBar, setStackedStatus, stacksOn,
  untargetableInBetting } from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";
import { dispelOneBuff } from "./betting-koi.ts";

export const TAKI = Object.freeze({
  sunRatios: [12, 24, 136],   // 338_03 L5
  moonHits: 5, moonRatio: 63, // 胧月无眠 L5 (onmyojicltl)
  plunderDef: 180, hpLine: 0.5, swiftBonus: 0.3, streamPush: 0.05, protectTurns: 1,
  cooldown: 1,                // 2 turns, L5 -1
  blessings: 5, blessCritRes: 0.2, blessDmg: 0.2,
  singleFoes: 1,              // user: single form only when exactly 1 living non-summon enemy remains
});
export type Form = "SUN" | "MOON";
export type Effect = "PLUNDER" | "STREAM" | "SWIFT" | "IMMOVABLE";
const EFFECTS: readonly Effect[] = ["PLUNDER", "STREAM", "SWIFT", "IMMOVABLE"];
const EFFECT_NAME: Record<Effect, string> = { PLUNDER: "侵掠", STREAM: "飞流", SWIFT: "风疾", IMMOVABLE: "不动" };
const SUN = "残阳无影", MOON = "胧月无眠", ARCANA = "月之奥义";
export const PROTECT_ID = "bet:3382_1";
export const BLESS_ID = "338_blessing";
export const BLESS_DMG_ID = "338_blessing_dmg";
const N_FORM = "taki338:form=", N_EFFECT = "taki338:effect=", N_CD = "taki338:cd=";
const DEF_CONSTANT = 300;   // kernel/damage.ts defenseMultiplier = 300 / (300 + def)

const protectDef = () => markDef({ id: PROTECT_ID, name: "月之庇护", category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  immuneTo: ["CONTROL"], consumeOnImmune: true, desc: "【增益、印记】可抵挡1次控制效果。" } as any, StatusBook);

const blessDef = () => markDef({ id: BLESS_ID, name: "新月祝福", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "【增益、印记】每层提升20%暴击抵抗；回合结束时，1层转化为提升20%伤害。" }, StatusBook);
const blessDmgDef = () => markDef({ id: BLESS_DMG_ID, name: "新月祝福·增伤", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "由新月祝福转化：每层提升20%伤害。" }, StatusBook);

export const isTakiyasha = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "338_02") && !!skillById(e, "338_03");
export const formOf = (e: Entity): Form => (noteValue(e, N_FORM) === "MOON" ? "MOON" : "SUN");
export const effectOf = (e: Entity): Effect => {
  const v = noteValue(e, N_EFFECT) as Effect | null;
  return v && EFFECTS.includes(v) ? v : "PLUNDER";
};
/** Moon Arcana switch cooldown (own turns left), 0 when ready. */
export const switchCooldown = (e: Entity): number => Number(noteValue(e, N_CD) ?? 0);
const foesOf = (battle: any, e: Entity): Entity[] =>
  (battle.enemiesOf(e.teamId) as Entity[]).filter(v => v.alive && !untargetableInBetting(v));
const ratioOf = (e: Entity): number => e.hp / Math.max(1, e.maxHp);

// ───────────────────────── Moon Arcana: the switch ─────────────────────────

/** Form + effect the AI wants now: single + Swift Wind when exactly 1 living non-summon enemy remains, else AoE + Plunder. */
export function wantedStance(battle: any, t: Entity): { form: Form; effect: Effect } {
  const left = (battle.enemiesOf(t.teamId) as Entity[]).filter(v => v.alive && !isSummonUnit(v)).length;
  return left === TAKI.singleFoes ? { form: "MOON", effect: "SWIFT" } : { form: "SUN", effect: "PLUNDER" };
}

/** Sets the form and effect (one effect at a time) and starts the cooldown. */
export function switchArcana(battle: any, t: Entity, form: Form, effect: Effect, why: string): void {
  setNote(t, N_FORM, form);
  setNote(t, N_EFFECT, effect);
  setNote(t, N_CD, TAKI.cooldown + (inOwnTurn(battle, t) ? 1 : 0));
  battle.trace.push({ t: "SUBCAST", actor: t.id, ref: "338_02", skill: ARCANA, target: t.id,
    clause: "切换月之奥义：" + (form === "SUN" ? SUN : MOON) + "·" + EFFECT_NAME[effect] + "（" + why + "）" });
}

/** Switch if the cooldown is over and the AI wants another stance. */
function maybeSwitch(battle: any, t: Entity, why: string): void {
  if (switchCooldown(t) > 0) return;
  const w = wantedStance(battle, t);
  if (w.form === formOf(t) && w.effect === effectOf(t)) return;
  switchArcana(battle, t, w.form, w.effect, why);
}

// ───────────────────────── Moon Arcana attacks ─────────────────────────

/** Units whose Moon Arcana hit is running, with the attached effect. */
const striking = new WeakMap<Entity, Effect>();

function onBeforeDamage(t: Entity, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!bettingActive() || !src || !dst || !res || src.id !== t.id || dst.teamId === t.teamId) return;
  const eff = striking.get(t);
  if (eff === "PLUNDER" && ratioOf(dst) > TAKI.hpLine) {
    const old = Number(res.defenseMultiplier), def = Math.max(0, dst.prop("def"));
    if (!(old > 0) || !(def > 0)) return;
    const next = DEF_CONSTANT / (DEF_CONSTANT + Math.max(0, def - TAKI.plunderDef));
    res.final *= next / old;
    res.defenseMultiplier = next;
  } else if (eff === "SWIFT" && ratioOf(dst) < TAKI.hpLine && !res.ignoresModifiers) {
    res.final *= 1 + TAKI.swiftBonus;
  }
}

function hit(battle: any, t: Entity, v: Entity, ratio: number, id: string, eff: Effect): Promise<unknown> {
  return battle.withinResolution({ id: "HIT:" + id, type: "HIT" }, () => dealDamage(battle, {
    source: t, target: v, base: t.prop("atk") * ratio / 100, rate: 1, type: DamageType.NORMAL,
    ...(eff === "IMMOVABLE" ? { noSoul: true } : {}) } as any));
}

/** Flowing Stream, once per target per cast: dispel 1 buff, none ⇒ bar -5%. */
function stream(battle: any, t: Entity, v: Entity, seen: Set<number>, name: string): void {
  if (seen.has(v.id) || !v.alive) return;
  seen.add(v.id);
  if (dispelOneBuff(battle, t, v, name + "·" + EFFECT_NAME.STREAM)) return;
  shiftBar(battle, v, -TAKI.streamPush, name + "·" + EFFECT_NAME.STREAM);
}

function moonTarget(battle: any, t: Entity, eff: Effect, primary?: Entity): Entity | null {
  const foes = foesOf(battle, t);
  if (eff === "SWIFT") {
    const pool = foes.some(v => !isSummonUnit(v)) ? foes.filter(v => !isSummonUnit(v)) : foes;
    const low = pool.filter(v => ratioOf(v) < TAKI.hpLine).sort((a, b) => ratioOf(a) - ratioOf(b));
    if (low[0]) return low[0];
  }
  if (primary?.alive && primary.teamId !== t.teamId && !untargetableInBetting(primary)) return primary;
  return [...foes].sort((a, b) => ratioOf(a) - ratioOf(b))[0] ?? null;
}

function protect(battle: any, t: Entity): void {
  for (const st of t.statuses.filter(s => s.def.id === PROTECT_ID)) t.expireStatus(st);
  const turns = TAKI.protectTurns + (inOwnTurn(battle, t) ? 1 : 0);
  const a = t.addStatus(protectDef(), t.id, 1, turns, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: t.id, dst: t.id, status: PROTECT_ID, name: "月之庇护", category: StatusCategory.BUFF_MARK,
    duration: turns, ref: "buff_3382_1", known: true, tag: (a as any)?.tag ?? null, skill: ARCANA + "·" + EFFECT_NAME.IMMOVABLE });
}

async function arcana(battle: any, t: Entity, x: any, hurt: Entity[], primary?: Entity): Promise<void> {
  if (!isTakiyasha(t)) {   // not her (copied skill): plain Setting Sun
    for (const [i, r] of TAKI.sunRatios.entries())
      for (const v of foesOf(battle, t)) { if (!hurt.includes(v)) hurt.push(v); await hit(battle, t, v, r, SUN + "#" + (i + 1) + ".1", "PLUNDER"); }
    return;
  }
  maybeSwitch(battle, t, "施放月之奥义");
  const eff = effectOf(t), seen = new Set<number>();
  if (eff === "IMMOVABLE") protect(battle, t);
  striking.set(t, eff);
  try {
    if (formOf(t) === "SUN") {
      const segs: any[] = Array.isArray(x?.damageSegments) && x.damageSegments.length === 3 ? x.damageSegments : [];
      const ratios = segs.length ? segs.map(s => Number(s.ratio)) : TAKI.sunRatios;
      for (const [i, r] of ratios.entries()) {
        let h = 0;
        for (const v of foesOf(battle, t)) {
          if (!t.alive) return;
          if (!hurt.includes(v)) hurt.push(v);
          if (eff === "STREAM") stream(battle, t, v, seen, SUN);
          if (v.alive) await hit(battle, t, v, r, (x?.name ?? SUN) + "#" + (i + 1) + "." + (++h), eff);
        }
      }
      return;
    }
    const v = moonTarget(battle, t, eff, primary);
    if (!v) return;
    hurt.push(v);
    battle.trace.push({ t: "SKILL_SWAP", actor: t.id, from: x?.name ?? SUN, to: MOON, reason: ARCANA, target: v.id });
    for (let n = 1; n <= TAKI.moonHits && t.alive && v.alive; n++) {
      if (eff === "STREAM") stream(battle, t, v, seen, MOON);
      if (v.alive) await hit(battle, t, v, TAKI.moonRatio, MOON + "#" + n, eff);
    }
  } finally { striking.delete(t); }
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "338_03") return null;
  return { kind: "TAKIYASHA_MOON_ARCANA", run: (battle, t, hurt, primary) => arcana(battle, t, x, hurt, primary) };
}

// ───────────────────────── cast / cooldown / gate ─────────────────────────

/** A real cast of 338_02 (never chosen by the AI) switches like the folded switch. */
function afterCast(battle: any, self: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== "338_02" || !isTakiyasha(self)) return false;
  maybeSwitch(battle, self, "施放");
  return false;
}

function setBlessing(battle: any, t: Entity, n: number): void {
  setStackedStatus(t, blessDef(), n, TAKI.blessings, t.id, [{ prop: "critRes", value: TAKI.blessCritRes, mode: "FIXED" }]);
  const dmg = setStackedStatus(t, blessDmgDef(), TAKI.blessings - n, TAKI.blessings, t.id, [{ prop: "dmgDealtB", value: TAKI.blessDmg, mode: "FIXED" }]);
  battle.trace.push({ t: "STACKS_SET", id: t.id, status: BLESS_ID, name: "新月祝福", to: n, converted: dmg, skill: "曜断" });
}

/** Her turn end: 1 新月祝福 stack becomes +20% damage dealt. */
function convertBlessing(battle: any, t: Entity): void {
  const n = stacksOn(t, BLESS_ID, t.id);
  if (n > 0) setBlessing(battle, t, n - 1);
}

function tick(t: Entity): void {
  const cd = switchCooldown(t);
  if (cd > 0) setNote(t, N_CD, cd > 1 ? cd - 1 : null);
}

function gate(_battle: any, self: Entity, sk: any): string | null {
  if (!bettingActive() || sk?.ir?.id !== "338_02" || !isTakiyasha(self)) return null;
  return "SWITCH_FOLDED_INTO_SKILL3";
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isTakiyasha);
  if (!units.length) return out;
  protectDef();
  installTurnTracker(battle);
  for (const t of units) {
    registerOwnerHandler(battle, "betting:338:arcana-dmg:" + t.id, t.id, EV.BEFORE_DAMAGE, (ctx: any) => onBeforeDamage(t, ctx), "ALL", { passive: false });
    registerOwnerHandler(battle, "betting:338:turn-end:" + t.id, t.id, EV.TURN_END, (ctx: any) => {
      if (!bettingActive() || ctx?.actor?.id !== t.id) return;
      tick(t);
      convertBlessing(battle, t);
    }, "SELF", { passive: false });
    registerOwnerHandler(battle, "betting:338:blessing:" + t.id, t.id, EV.BATTLE_START, () => {
      if (!t.hasStatus(BLESS_ID) && !t.hasStatus(BLESS_DMG_ID)) setBlessing(battle, t, TAKI.blessings);
    }, "SELF", { passive: false });
    out.push({ entityId: t.id, mechanic: "月之奥义 switch (cooldown 1, folded into skill 3): 残阳无影 12/24/136% all or 胧月无眠 5 × 63% single · one effect: 侵掠 ignore 180 DEF (>50% HP) / 飞流 dispel 1 buff or -5% bar / 风疾 +30% (<50% HP) / 不动 no soul trigger + Moon's Protection 1 turn · 5 新月祝福 (20% crit RES each, 1 per turn end becomes +20% damage)" });
  }
  return out;
}

export const KIT: BettingKit = {
  damageHook,
  afterCast,
  gate,
  install,
};
