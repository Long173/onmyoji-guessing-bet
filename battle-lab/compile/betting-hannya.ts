// compile/betting-hannya.ts — 御怨般若 (SP 331, Global "Vengeful Hannya") at max skill level. MAX mode only.
//
// November 2026 rework (user decision 2026-12-31: applied before it reaches Global).
//
// Sources, in order: official patch notes of 2026-12-08 (live 9 Dec) with the fixes of 12-15 / 12-29 and the official hero
// database; biligame wiki 2026-12 (same text); guidemyoji test-server notes 2026-11-03, -10, -24; data/kb
// (3312_1 仇恨印记, 3318_1 仇恨蔓延, tips_14 庇护, tips_105 / 106) for what the rework left alone.
// data/kb/shikigami.json still holds the text from before the rework.
//   仇恨印记 (3312_1)   · max 9; per stack 5% damage reduction (no effect RES any more). Reaching 9: remove all control
//                        effects, +45% action bar and (L4) 庇护 for 1 turn: blocks every control and banish of one skill.
//                        No gain while 封印结界 is open.
//                        Gains: 恨返 +1, 予愿必还 +3, non-summon ally defeated +3 (L2), 先机 +6 (L5), each enemy with
//                        仇恨蔓延 attacked +1, an enemy triggering a soul effect +1 (at most once for the battle start
//                        and once per action). An enemy crit gives nothing any more. The marks survive Hannya's defeat.
//   积重难返 (331_02)   · 0 onibi (L3), castable with 9 marks and no field; the marks stay. Opens 封印结界 with 9 demon
//                        masks: every enemy has its passive skills suppressed (压制), its souls sealed (封印) and -20% SPD.
//                        1 mask breaks at the end of each non-summon enemy turn. The last mask closes the field, removes
//                        all marks and puts 仇恨蔓延 (damage dealt -35%, 2 turns) on all enemies.
//   恨返 (331_01)       · 125% ATK; with the field open: 2 hits of 100% with 15% lifesteal each.
//   予愿必还 (331_03)   · 3 × 7% of the own max HP on the target, then 7% to all enemies (twice with the field open); each
//                        hit at most 200% of the initial ATK. L5: cast with the field open => +2 demon masks (max 9).
//   AI                 · KB: 积重难返 first (available = 9 marks, field closed), else 予愿必还 (lowest HP ratio
//                        enemy), else 恨返.
// The soul rule listens to EV.SOUL_PROC (ctx { owner, turn }, `turn` stamped when the soul acts, 0 at the battle start),
//   queued by soul/custom-effects.ts announceSoulProc.
// Readings (unverified):
//   · 仇恨蔓延 is a debuff without a written chance (the final text dropped "100% base chance"): it goes through the engine's
//     normal debuff contest (effect hit / effect RES).
//   · "持续N回合" = the bearer's own turns (tips_15: only 维持 counts the source's turns); the enemy whose turn end closes the
//     field gets one more tick, because that turn is still running.
//   · "初始攻击" = the panel ATK (e.base.atk), max HP = the live battle max HP. The cap is applied before DEF and crit.
//   · Any action counts for the soul rule, not only enemy ones; every activation the soul layer reports counts.
// Assumptions: enemies never use 怨恨袪除 (the 1-onibi skill that replaces their passive; no AI rule exists for it); the
// field closes without 仇恨蔓延 (marks kept) if Hannya is defeated; an enemy entering the battle after the cast is not in the field.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import {
  bettingActive, PERSIST, isSummonUnit, skillById, markDef, noteValue, setNote, registerOwnerHandler,
  stacksOn, setStackedStatus, shiftBar, clearControls, isVictim, applyContested
} from "./betting-shared.ts";
import { inOwnTurn } from "./betting-scope.ts";

export const HANNYA = Object.freeze({
  markCap: 9,
  markCut: 0.05,           // 3312_1: 每层获得5%伤害减免
  fullBar: 0.45,           //         达到上限时增加45%行动条
  shelterTurns: 1,         // 331_02 L4
  masks: 9,
  fieldSpd: -0.2,          // 封印结界: 敌方全体速度降低20%
  hatredDealt: -0.35, hatredTurns: 2,   // 仇恨蔓延
  basicRatio: 125, fieldBasicRatio: 100, fieldBasicHits: 2, fieldLifesteal: 0.15,
  ultTarget: 0.07, ultAll: 0.07, ultHits: 3,   // 331_03 L4 / L3: own max HP
  ultCap: 2,               // 不超过初始攻击200%
  ultMasks: 2,             // 331_03 L5
  senkiMarks: 6, allyDeathMarks: 3, ultMarks: 3, basicMarks: 1, soulMarks: 1,
});

export const MARK_ID = "3312_1";
export const HATRED_ID = "3318_1";
export const SEAL_ID = "331_field";
export const HANNYA_SHELTER_ID = "331_shelter";
/** "A soul effect acted" (see the header). */
export const SOUL_PROC_CODE = EV.SOUL_PROC;
const NOTE_MASKS = "hannya331:masks=", NOTE_SOUL = "hannya331:soul=";

const markDefOf = () => markDef({ id: MARK_ID, name: "仇恨印记", category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  desc: "【通用、印记】御怨般若的特殊机制，上限9层，每层获得5%伤害减免。达到上限时解除自身所有控制效果并增加45%行动条。开启封印结界时无法获得。" }, StatusBook);
const hatredDef = () => markDef({ id: HATRED_ID, name: "仇恨蔓延", category: StatusCategory.DEBUFF_STATE, dispellable: true, removable: true, durationPolicy: "TARGET_TURN",
  desc: "【减益、状态】降低35%伤害。" }, StatusBook);
const sealDef = () => markDef({ id: SEAL_ID, name: "封印结界", category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  suppressPassive: true, suppressSoul: true,
  desc: "封印结界：被动技能视为受到压制、御魂效果视为受到封印，速度降低20%。（betting: 结界关闭时移除）" }, StatusBook);
const shelterDef = () => markDef({ id: HANNYA_SHELTER_ID, name: "庇护", category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  immuneTo: ["CONTROL", "BANISH"], consumeOnImmune: true, desc: "【通用，状态】可抵挡单次技能当中的所有控制效果和放逐（betting: 抵挡后于该行动结束时移除）。" }, StatusBook);

export const isHannya331 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "331_02") && !!skillById(e, "331_01");
export const hatredMarks = (h: Entity): number => stacksOn(h, MARK_ID, h.id);
export const masksLeft = (h: Entity): number => Number(noteValue(h, NOTE_MASKS) ?? 0);
export const fieldOpen = (h: Entity): boolean => masksLeft(h) > 0;
const aliveEnemies = (battle: any, e: Entity): Entity[] => battle.enemiesOf(e.teamId).filter((v: Entity) => v.alive);
const hpRatio = (e: Entity): number => (e.maxHp > 0 ? e.hp / e.maxHp : 0);

function dropOwn(h: Entity, id: string): boolean {
  const own = h.statuses.filter(s => s.def.id === id);
  for (const st of own) h.expireStatus(st);
  return own.length > 0;
}

function setMarks(h: Entity, n: number): number {
  return setStackedStatus(h, markDefOf(), n, HANNYA.markCap, h.id, [{ prop: "dmgTakenD", value: -HANNYA.markCut, mode: "FIXED" }]);
}

/** L4: a fresh 庇护 for 1 of Hannya's turns (the running own turn not counted). */
function grantShelter(battle: any, h: Entity): void {
  dropOwn(h, HANNYA_SHELTER_ID);
  const def = shelterDef();
  const turns = HANNYA.shelterTurns + (inOwnTurn(battle, h) ? 1 : 0);
  const a = h.addStatus(def, h.id, 1, turns, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: h.id, dst: h.id, status: def.id, name: def.name, category: def.category, duration: turns, ref: "tips_14", known: true, tag: a.tag, skill: "积重难返" });
}

/** Adds Hatred Marks (none while the field is open); reaching 9 clears controls, gives +45% bar and 庇护. */
export function gainMarks(battle: any, h: Entity, n: number, reason: string): number {
  if (!h.alive || !(n > 0) || fieldOpen(h)) return hatredMarks(h);
  const before = hatredMarks(h);
  if (before >= HANNYA.markCap) return before;
  const after = setMarks(h, before + n);
  battle.trace.push({ t: "STATUS_APPLY", src: h.id, dst: h.id, status: MARK_ID, name: "仇恨印记", category: StatusCategory.COMMON_MARK, duration: PERSIST, ref: MARK_ID, known: true, stacks: after, threshold: HANNYA.markCap, reason, skill: "积重难返" });
  if (after >= HANNYA.markCap) {
    clearControls(battle, h, h, "仇恨印记");
    shiftBar(battle, h, HANNYA.fullBar, "仇恨印记");
    grantShelter(battle, h);
  }
  return after;
}

// ───────────────────────── 封印结界 ─────────────────────────

function openField(battle: any, h: Entity): void {
  setNote(h, NOTE_MASKS, HANNYA.masks);
  const def = sealDef();
  for (const v of aliveEnemies(battle, h)) {
    if (v.statuses.some(s => s.def.id === SEAL_ID && s.sourceId === h.id)) continue;
    const a = v.addStatus(def, h.id, 1, PERSIST, [{ prop: "spd", value: HANNYA.fieldSpd, mode: "ADD_RATE" }], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: h.id, dst: v.id, status: SEAL_ID, name: def.name, category: def.category, duration: PERSIST, ref: "tips_3312", known: true, tag: a.tag, skill: "积重难返" });
  }
  battle.trace.push({ t: "FIELD_OPEN", owner: h.id, name: "封印结界", masks: HANNYA.masks, skill: "积重难返" });
}

/** Closes the field; `closer` = the enemy whose turn end broke the last mask (null: Hannya was defeated, no 仇恨蔓延, marks kept). */
async function closeField(battle: any, h: Entity, closer: Entity | null): Promise<void> {
  setNote(h, NOTE_MASKS, null);
  // Every enemy, also one that is untargetable or defeated right now: no seal may outlive the field.
  for (const v of (battle.allEntities() as Entity[]).filter(e => e.teamId !== h.teamId)) {
    for (const st of [...v.statuses]) {
      if (st.def.id !== SEAL_ID || st.sourceId !== h.id || !v.expireStatus(st)) continue;
      battle.trace.push({ t: "STATUS_EXPIRE", id: v.id, status: SEAL_ID, reason: "FIELD_CLOSED" });
    }
  }
  battle.trace.push({ t: "FIELD_CLOSE", owner: h.id, name: "封印结界", reason: closer ? "MASKS_BROKEN" : "OWNER_DEFEATED" });
  if (!closer || !h.alive) return;
  const marks = hatredMarks(h);
  if (marks > 0) {
    setMarks(h, 0);
    battle.trace.push({ t: "STACKS_CONSUMED", id: h.id, status: MARK_ID, name: "仇恨印记", from: marks, to: 0, reason: "FIELD_CLOSED", skill: "积重难返" });
  }
  for (const v of aliveEnemies(battle, h)) {
    // The status clock of the closing turn still runs after TURN_END: one more tick for that enemy.
    const turns = HANNYA.hatredTurns + (v.id === closer.id ? 1 : 0);
    await applyContested(battle, h, v, hatredDef(), null, turns,
      [{ prop: "dmgDealtB", value: HANNYA.hatredDealt, mode: "FIXED" }], { skill: "积重难返", ref: HATRED_ID, tag: HATRED_ID + ":封印结界:" + v.id });
  }
}

/** 予愿必还 L5: a cast with the field open restores 2 demon masks (max 9). */
function refillMasks(battle: any, h: Entity): void {
  if (!fieldOpen(h)) return;
  const before = masksLeft(h), after = Math.min(HANNYA.masks, before + HANNYA.ultMasks);
  if (after === before) return;
  setNote(h, NOTE_MASKS, after);
  battle.trace.push({ t: "FIELD_MASK", owner: h.id, by: h.id, left: after, name: "封印结界", reason: "ULT_L5" });
}

// ───────────────────────── skills ─────────────────────────

type Hook = { kind: string; run: (battle: any, self: Entity, hurt: Entity[], primary?: Entity) => Promise<void> };

/** Enemies with 仇恨蔓延 hit by the running cast (transient, per caster). */
const hatredHit = new WeakMap<object, Set<number>>();

async function hit(battle: any, self: Entity, v: Entity, base: number, id: string, hurt: Entity[], lifesteal: { ratio: number } | null): Promise<void> {
  await battle.withinResolution({ id, type: "HIT" }, async () => {
    if (!v.alive) return;
    if (!hurt.includes(v)) hurt.push(v);
    if (v.hasStatus(HATRED_ID)) (hatredHit.get(self) ?? hatredHit.set(self, new Set()).get(self)!).add(v.id);
    await battle.damage(self, v, base, DamageType.NORMAL, 1, lifesteal);
  });
}

const atkPart = (self: Entity, percent: number): number => self.prop("atk") * (percent / 100);
/** Part of the own max HP, at most 200% of the initial ATK. */
const hpPart = (self: Entity, ratio: number): number => Math.min(self.maxHp * ratio, Number(self.base.atk ?? 0) * HANNYA.ultCap);

/** Damage hooks for 331_01 (field branch) and 331_03 (max-HP hits, second wave in the field). */
export function hannyaDamageHook(x: any): Hook | null {
  if (x?.id === "331_01") return {
    kind: "HANNYA_BASIC",
    run: async (battle, self, hurt, primary) => {
      const t = primary?.alive && isVictim(self, primary) ? primary : aliveEnemies(battle, self)[0];
      if (!t) return;
      if (!fieldOpen(self)) { await hit(battle, self, t, atkPart(self, HANNYA.basicRatio), "HIT:" + x.name + "#1", hurt, null); return; }
      for (let i = 0; i < HANNYA.fieldBasicHits; i++) {
        await hit(battle, self, t, atkPart(self, HANNYA.fieldBasicRatio), "HIT:" + x.name + "#" + (i + 1), hurt, { ratio: HANNYA.fieldLifesteal });
      }
    },
  };
  if (x?.id === "331_03") return {
    kind: "HANNYA_ULT",
    run: async (battle, self, hurt, primary) => {
      const t = primary?.alive && isVictim(self, primary) ? primary : aliveEnemies(battle, self)[0];
      for (let i = 0; i < HANNYA.ultHits && t; i++) await hit(battle, self, t, hpPart(self, HANNYA.ultTarget), "HIT:" + x.name + "#1." + (i + 1), hurt, null);
      const waves = fieldOpen(self) ? 2 : 1;
      for (let w = 0; w < waves; w++) {
        for (const v of aliveEnemies(battle, self)) await hit(battle, self, v, hpPart(self, HANNYA.ultAll), "HIT:" + x.name + "#2." + (w + 1), hurt, null);
      }
    },
  };
  return null;
}

/** 积重难返 needs 9 marks and a closed field. */
export function hannyaGate(self: Entity, sk: any): string | null {
  if (sk?.ir?.id !== "331_02") return null;
  if (fieldOpen(self)) return "FIELD_OPEN";
  return hatredMarks(self) >= HANNYA.markCap ? null : "NEEDS_9_MARKS";
}

/** KB AI: 积重难返 first, else 予愿必还, else 恨返. */
export function hannyaRuleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isHannya331(self)) return null;
  const canPay = (sk: any) => { const c = costOf(sk); return !(c > 0) || battle.teams[self.teamId].orbs.canPay(c); };
  const field = skillById(self, "331_02");
  if (field && !hannyaGate(self, field) && canPay(field)) return { skill: field, rule: "御怨般若: 仇恨印记满9层 → 积重难返 (KB AI)" };
  const ult = skillById(self, "331_03");
  if (ult && canPay(ult)) return { skill: ult, rule: "御怨般若: 积重难返不可用 → 予愿必还 (KB AI)" };
  const basic = skillById(self, "331_01");
  return basic ? { skill: basic, rule: "御怨般若: 鬼火不足 → 恨返" } : null;
}

/** 予愿必还 targets the enemy with the lowest HP ratio (KB). */
export function hannyaTarget(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "331_03" || !cands.length || cands.some(c => c.teamId === self.teamId)) return null;
  const target = cands.reduce((a, b) => (hpRatio(b) < hpRatio(a) ? b : a), cands[0]);
  return { target, rule: "御怨般若: 予愿必还优先选择血量百分比最低的敌方单位 (KB)" };
}

export function hannyaAfterCast(battle: any, self: Entity, x: any): boolean {
  if (!["331_01", "331_02", "331_03"].includes(x?.id)) return false;
  if (x.id === "331_02") { openField(battle, self); return true; }
  const hated = hatredHit.get(self)?.size ?? 0;
  hatredHit.delete(self);
  gainMarks(battle, self, x.id === "331_03" ? HANNYA.ultMarks : HANNYA.basicMarks, "CAST");
  if (hated > 0) gainMarks(battle, self, hated, "HATRED_TARGETS");
  if (x.id === "331_03") refillMasks(battle, self);
  return true;
}

/** IR patches (MAX): marks, the field and the branches are run by betting-hannya.ts. */
export const HANNYA_PATCHES = Object.freeze({
  "331_01": { note: "恨返: +1 仇恨印记 is granted by betting-hannya.ts (no gain while the field is open)", patch: { statusRefConditionOnly: [0] } },
  "331_02": { note: "积重难返: 封印结界, the marks and 仇恨蔓延 are run by betting-hannya.ts", patch: { statusRefConditionOnly: [0, 1, 2, 3, 4] } },
  "331_03": { note: "予愿必还: the max-HP hits, +3 仇恨印记 and the L5 masks are run by betting-hannya.ts", patch: { statusRefConditionOnly: [0] } },
});

export function installHannya(battle: any, entities: Entity[]): Array<{ entityId: number; mechanic: string }> {
  const out: Array<{ entityId: number; mechanic: string }> = [];
  if (!bettingActive()) return out;
  for (const h of entities.filter(isHannya331)) {
    const reg = (code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL" = "ALL") =>
      registerOwnerHandler(battle, "betting:331:" + code + ":" + h.id, h.id, code, fn, range);
    reg(EV.BATTLE_START, () => { if (hatredMarks(h) === 0 && !fieldOpen(h)) gainMarks(battle, h, HANNYA.senkiMarks, "SENKI"); }, "SELF");
    // An enemy soul effect: +1, once for the battle start (turn 0) and once per action.
    reg(SOUL_PROC_CODE, (ctx: any) => {
      const owner: Entity | undefined = ctx?.owner;
      if (!owner || owner.teamId === h.teamId) return;
      const action = String(ctx.turn ?? battle.turn);
      if (noteValue(h, NOTE_SOUL) === action) return;
      setNote(h, NOTE_SOUL, action);
      gainMarks(battle, h, HANNYA.soulMarks, "ENEMY_SOUL");
    });
    // 庇护 that blocked a control lasts until the whole action ends (a counterattack inside the skill does not end it).
    registerOwnerHandler(battle, "betting:331:shelter:" + h.id, h.id, EV.ACTION_END, () => {
      const st = h.statuses.find(s => s.def.id === HANNYA_SHELTER_ID);
      if (!st || st.stacks > 0 || (battle.resolutionStack ?? []).some((r: any) => r?.type === "SKILL")) return;
      h.expireStatus(st);
      battle.trace.push({ t: "STATUS_REMOVE", id: h.id, status: st.def.id, name: st.def.name, by: "CONSUMED", side: "ALLY", what: "BUFF", src: h.id, skill: "积重难返" });
    }, "ALL", { passive: false });
    // The field comes from a cast: sealed passives stop neither its mask count nor its end.
    registerOwnerHandler(battle, "betting:331:own-defeat:" + h.id, h.id, EV.DEATH, async (ctx: any) => {
      if (ctx?.target?.id === h.id && !h.alive && fieldOpen(h)) await closeField(battle, h, null);
    }, "ALL", { passive: false });
    reg(EV.DEATH, (ctx: any) => {
      const v: Entity | undefined = ctx?.target;
      if (!v || v.alive || v.id === h.id) return;
      if (v.teamId === h.teamId && !isSummonUnit(v)) gainMarks(battle, h, HANNYA.allyDeathMarks, "ALLY_DEFEATED");
    });
    registerOwnerHandler(battle, "betting:331:masks:" + h.id, h.id, EV.TURN_END, async (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (!a || a.teamId === h.teamId || isSummonUnit(a) || !fieldOpen(h)) return;
      const left = masksLeft(h) - 1;
      battle.trace.push({ t: "FIELD_MASK", owner: h.id, by: a.id, left: Math.max(0, left), name: "封印结界" });
      if (left > 0) { setNote(h, NOTE_MASKS, left); return; }
      await closeField(battle, h, a);
    }, "ALL", { passive: false });
    out.push({ entityId: h.id, mechanic: "仇恨印记 · 庇护 · 封印结界 (压制/封印/速度-20%) · 仇恨蔓延 · 恨返/予愿必还 branches" });
  }
  return out;
}
