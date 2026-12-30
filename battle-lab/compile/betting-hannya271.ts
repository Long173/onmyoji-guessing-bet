// compile/betting-hannya271.ts — 般若 (SR 271, Global "Hannya") at max skill level. MAX (betting) mode only.
// (Not 御怨般若 Vengeful Hannya 331 — that SP unit is betting-hannya.ts.)
//
// Sources: data/kb/shikigami.full.json 271_01..271_03 (+ upgrade lines), buff 2712_1 鬼面 (Demon Mask: "式神所配戴御魂
// 效果失效，觉醒后，额外使式神被动技能失效"), tips_2 基础概率; data/kb/en-text.json (Global: Mask of the Demon / Heart of
// Jealousy / Demon Assault, same meaning); data/kb/ai.json row 271 (cast 3技能 whenever possible; 1技能 targets an enemy
// below 20% HP first — compiled correctly, kept); duel aiText "放三技能后两回合普攻". The KB has no text for the frenzy
// attack 『鬼之爪』 Demon Claw: kamigame.jp (JP server, 2026-12-10) "尖った爪を使って目標を2回攻撃する。毎回攻撃力の90%
// 相当のダメージを与える" (2 hits × 90%, the KB upgrade lines raise it to 108% at L5) and "鬼襲 … クールタイム 2".
// Before this module: Mask of the Demon and Demon Assault dealt their compiled max-level damage (120% / 130% on every
// enemy, kept), but the frenzy did not exist (the engine cannot swap a skill table: the clause was reported unmodelled),
// Demon Assault had no cooldown (the KB AI spammed it every 3 onibi) and Heart of Jealousy — a passive — never applied
// its Demon Mask.
//   鬼之假面 Mask of the Demon (271_01) · 120% ATK (L5) on the target (compiled ratio). While Frenzied it is replaced by
//        『鬼之爪』 Demon Claw: 2 hits × 108% ATK (L5) on the same target (stops if the target dies). Damage loop replaced.
//   嫉恨之心 Heart of Jealousy (271_02, passive, sealed by passive suppression) · each hit of her attacks (Mask of the
//        Demon / Demon Claw, Demon Assault on every enemy) on an enemy that survives it: 40% base chance (effect hit /
//        RES contest, immunity) to apply 鬼面 Demon Mask for 2 bearer turns: the bearer's soul effects AND (awakened)
//        passive skills are suppressed (StatusDef suppressSoul / suppressPassive through the bus suppression check).
//        Dispellable debuff state. Inert compiled 2712_1 slot made condition-only (patch).
//   鬼袭 Demon Assault (271_03, 3 onibi) · 130% ATK (L5) on every enemy (compiled, kept); then (afterCast, so an
//        onibi-short fallback basic does not) she becomes Frenzied for 2 of her own turns (Demon Claw replaces her
//        basic) and Demon Assault goes on a 2-turn cooldown (betting gate "COOLDOWN"; the AI then basic-attacks).
//   AI (KB) · Demon Assault whenever affordable and off cooldown, else Mask of the Demon / Demon Claw on an enemy
//        below 20% HP first (compiled rule, kept; the cooldown is a gate, not a rule).
// Readings (unverified — listed in the coverage note):
//   · "攻击时" rolls once per hit on each enemy hit (Demon Claw = up to 2 rolls), the Yamawaro 243 convention; only
//     hits of her active skills count (indirect / soul / support damage never roll); the enemy must survive the hit.
//     A landing on an enemy already wearing her Demon Mask refreshes it.
//   · Demon Mask lands after the hit (it does not seal the passive / souls that react to the very hit that applied it).
//   · Frenzy and cooldown "2回合" = her next 2 own turns after the cast (counted at her real TURN_END, +1 when cast in
//     her own turn; counters / pseudo turns do not burn them): matches the duel note "两回合普攻". Frenzy is a stance:
//     neither dispellable nor removable. Demon Claw also replaces counter / assist basics while Frenzied.
//   · Demon Mask durations count the bearer's turns (+1 when landing in its own turn).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import { bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, applyContested, noteValue, setNote,
  PERSIST, untargetableInBetting, isVictim } from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn, currentSkillOf, isSupportDamage } from "./betting-scope.ts";

export const HANNYA271 = Object.freeze({ basicRatio: 120, clawRatio: 108, clawHits: 2, assaultRatio: 130,
  maskChance: 0.4, maskTurns: 2, frenzyTurns: 2, cooldown: 2 });
export const MASK_ID = "bet:2712_1", FRENZY_ID = "bet:271_frenzy";
const N_FRENZY = "hannya271:frenzy=", N_CD = "hannya271:cd=";
const ATTACK_SKILLS: ReadonlySet<string> = new Set(["271_01", "271_03"]);

const maskDef = () => markDef({ id: MASK_ID, name: "鬼面", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, suppressSoul: true, suppressPassive: true,
  desc: "【减益、状态】式神所配戴御魂效果失效，觉醒后，额外使式神被动技能失效。" } as any, StatusBook);
const frenzyDef = () => markDef({ id: FRENZY_ID, name: "狂暴", category: StatusCategory.BUFF_STATE, durationPolicy: "GLOBAL",
  desc: "狂暴：普攻替换为『鬼之爪』（攻击目标2次，每次造成攻击108%伤害），持续2回合（自身回合）。" } as any, StatusBook);

export const isHannya271 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "271_02") && !!skillById(e, "271_03");
export const isFrenzied = (e: Entity): boolean => !!e?.statuses?.some(s => s.def.id === FRENZY_ID);
/** Demon Assault cooldown (own turns left), 0 when ready. */
export const assaultCooldown = (e: Entity): number => Number(noteValue(e, N_CD) ?? 0);
export const frenzyTurnsLeft = (e: Entity): number => (isFrenzied(e) ? Number(noteValue(e, N_FRENZY) ?? 0) : 0);

// ───────────────────────── Heart of Jealousy: Demon Mask ─────────────────────────

/** 40% base chance (contested) of Demon Mask for 2 bearer turns on a hit enemy. */
export function demonMask(battle: any, h: Entity, v: Entity, skill: string): Promise<boolean> {
  const turns = HANNYA271.maskTurns + (inOwnTurn(battle, v) ? 1 : 0);
  return applyContested(battle, h, v, maskDef(), HANNYA271.maskChance, turns, [], { skill, ref: "buff_2712_1" });
}

async function onHit(battle: any, h: Entity, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.input?.target;
  if (!bettingActive() || ctx?.input?.source?.id !== h.id || !v || v.teamId === h.teamId || !v.alive || !(v.hp > 0)) return;
  if (ctx?.result?.type === DamageType.INDIRECT || isSupportDamage(ctx)) return;
  const sk = currentSkillOf(battle, h);
  if (!sk || !ATTACK_SKILLS.has(String(sk.ir?.id))) return;
  await demonMask(battle, h, v, "嫉恨之心");
}

// ───────────────────────── Mask of the Demon / Demon Claw ─────────────────────────

const hitOnce = (battle: any, h: Entity, v: Entity, ratio: number, name: string, n: number): Promise<unknown> =>
  battle.withinResolution({ id: "HIT:" + name + "#" + n, type: "HIT" },
    () => battle.damage(h, v, h.prop("atk") * ratio / 100, DamageType.NORMAL, 1, null));

function basic(x: any): Hook {
  return {
    kind: "HANNYA271_BASIC",
    run: async (battle, h, hurt, primary) => {
      const v = primary?.alive && isVictim(h, primary) ? primary
        : (battle.enemiesOf(h.teamId) as Entity[]).find(e => e.alive && !untargetableInBetting(e));
      if (!v) return;
      if (!hurt.includes(v)) hurt.push(v);
      if (!(isHannya271(h) && isFrenzied(h))) {
        await hitOnce(battle, h, v, Number(x.damage?.[0]?.ratioMax ?? HANNYA271.basicRatio), x.name ?? "鬼之假面", 1);
        return;
      }
      battle.trace.push({ t: "SKILL_SWAP", actor: h.id, from: x.name ?? "鬼之假面", to: "鬼之爪", reason: "狂暴" });
      for (let n = 1; n <= HANNYA271.clawHits && h.alive && v.alive; n++) await hitOnce(battle, h, v, HANNYA271.clawRatio, "鬼之爪", n);
    },
  };
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "271_01") return null;
  return basic(x);
}

// ───────────────────────── Demon Assault: frenzy + cooldown ─────────────────────────

function afterCast(battle: any, self: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== "271_03" || !isHannya271(self) || !self.alive) return false;
  const turns = (n: number) => n + (inOwnTurn(battle, self) ? 1 : 0);
  for (const st of [...self.statuses]) if (st.def.id === FRENZY_ID) self.expireStatus(st);
  const def = frenzyDef();
  const a = self.addStatus(def, self.id, 1, PERSIST, [], 1);   // counted on her own turns (N_FRENZY, TURN_END handler)
  setNote(self, N_FRENZY, turns(HANNYA271.frenzyTurns));
  setNote(self, N_CD, turns(HANNYA271.cooldown));
  battle.trace.push({ t: "STATUS_APPLY", src: self.id, dst: self.id, status: FRENZY_ID, name: def.name, category: def.category, duration: HANNYA271.frenzyTurns, ref: FRENZY_ID, known: true, tag: (a as any)?.tag ?? null, skill: x.name });
  return true;
}

/** One of her own turns ended: frenzy and cooldown count down (pseudo turns never reach TURN_END). */
function tick(battle: any, h: Entity): void {
  const cd = assaultCooldown(h);
  if (cd > 0) setNote(h, N_CD, cd > 1 ? cd - 1 : null);
  const left = Number(noteValue(h, N_FRENZY) ?? 0);
  if (!(left > 0)) return;
  const st = h.statuses.find(s => s.def.id === FRENZY_ID);
  if (!st) { setNote(h, N_FRENZY, null); return; }
  if (left > 1) { setNote(h, N_FRENZY, left - 1); return; }
  setNote(h, N_FRENZY, null);
  h.expireStatus(st);
  battle.trace.push({ t: "STATUS_EXPIRE", id: h.id, status: FRENZY_ID, name: "狂暴", reason: "DURATION" });
  battle.queueEvent(EV.STATUS_EXPIRE, { battle, entity: h, status: FRENZY_ID, name: "狂暴", reason: "DURATION" }, h.id, h.teamId);
}

function gate(_battle: any, self: Entity, sk: any): string | null {
  if (!bettingActive() || sk?.ir?.id !== "271_03" || !isHannya271(self)) return null;
  return assaultCooldown(self) > 0 ? "COOLDOWN" : null;
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isHannya271);
  if (!units.length) return out;
  installTurnTracker(battle);
  for (const h of units) {
    registerOwnerHandler(battle, "betting:271:mask:" + h.id, h.id, EV.AFTER_DAMAGE, (ctx: any) => onHit(battle, h, ctx), "ALL");
    registerOwnerHandler(battle, "betting:271:turn-end:" + h.id, h.id, EV.TURN_END, (ctx: any) => {
      if (bettingActive() && ctx?.actor?.id === h.id) tick(battle, h);
    }, "SELF", { passive: false });
    out.push({ entityId: h.id, mechanic: "嫉恨之心 40% base Demon Mask (souls + passives sealed, 2 bearer turns) per hit · 鬼袭 130% all → Frenzy 2 own turns (鬼之爪 2 × 108%) + 2-turn cooldown" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "271_02": { note: "嫉恨之心: the per-hit 40% Demon Mask runs from betting-hannya271.ts (inert compiled 2712_1 slot made condition-only)", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  afterCast,
  gate,
  install,
};
