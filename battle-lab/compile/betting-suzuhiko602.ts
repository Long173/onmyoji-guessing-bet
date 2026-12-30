// compile/betting-suzuhiko602.ts — 天火命铃彦姬 (SP 602, Global "Ignis Suzuhikohime") at max skill level. MAX mode only.
//
// Sources: data/kb/shikigami.json 602_01..602_03, buffs 6022_1 心火 / 6024_1 火幕, tips_1 解除 / tips_3 控制效果 /
// tips_11 唯一效果; data/kb/ai.json row 602 (cast: 3技能, no condition; target: 1技能 prefers HP < 20%);
// onmyojicltl notes 2026-05-20 (CN notes, Vietnamese) for 火幕 re-gain and 『天火破妄』.
//   焚心照夜 (602_02, passive, 唯一效果 per side)
//     · battle start: 火幕 = shield 280% ATK (L4) until her next action (先机 curtain: ends, does not detonate);
//       every non-summon ally (herself included) gets 1 心火.
//     · 火幕 is regained (280% ATK) after each of her active skill casts (妖术 = any active skill except the basic
//       attack). A curtain not obtained through 先机 detonates at her next action: 65% of the remaining shield as
//       damage to every enemy.
//     · 心火 [buff, mark, undispellable]: +12% damage dealt, 12% damage reduction per stack. Stacks on her.
//       When a bearer's control effects are all gone (expire / removed) or the bearer dies, its 心火 moves to her.
//     · her turn end: one random ally's 心火 (uncontrolled bearers first) moves to her.
//     · L5: when a control effect on her disappears, 火幕 280% ATK (detonating) + 30% bar (once per round).
//     · [Cast] (cost 0): 解除 all control effects of the target (the KB AI never casts it; handled on the most
//       controlled ally if it is cast).
//   与我燎原 (602_03, 2 onibi) · moves the designated ally's 心火 to her (+20% bar on that ally), then 3 × 50% (L5) to
//       all enemies, ignoring enemy souls (L3). Designated ally = 心火 carrier, uncontrolled first, highest ATK.
//       As soon as no other ally carries 心火 (after any transfer) the skill is permanently replaced by 『天火破妄』:
//       unlock (once) = +100% bar and 解除 all controls on herself; 3 onibi; [Cast] 3 × 50% (L4) to all enemies, then
//       1 hit 240% (L5) on the main target (alive primary, else lowest HP), souls ignored (L3); then a control-immunity
//       state on herself through her next turn.
//   AI (KB, HIGH confidence) · 与我燎原 / 天火破妄 whenever onibi allows, otherwise 铃刀.
// Not modelled: the last 天火破妄 hit's target is not written (read: the main target).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, noteValue, setNote, registerOwnerHandler, isControlDef,
  setStackedStatus, stacksOn, controlsOn, clearControls, shiftBar, withEnemiesSuppressed, atkForTargeting, isVictim
} from "./betting-shared.ts";

export const SUZU602 = Object.freeze({
  curtainAtk: 2.8, detonate: 0.65, l5Bar: 0.3, heartDmg: 0.12, heartCut: 0.12, s3Ratio: 50, s3Hits: 3, s3Bar: 0.2, heartCap: 99,
  breakCost: 3, breakRatio: 50, breakHits: 3, breakFinal: 240, unlockBar: 1, wardTurns: 2,
});

export const HEART_ID = "6022_1";
export const CURTAIN_ID = "6024_1";
export const WARD_ID = "602_break_ward";
const TAG_SENKI = "602curtain:senki", TAG_BLAST = "602curtain:blast";
const N_REPLACED = "suzu602:replaced", N_L5 = "suzu602:l5turn=";

const heartDef = () => markDef({ id: HEART_ID, name: "心火", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "【增益、印记】提升12%伤害与12%减伤。携带者控制效果消失或阵亡时，其心火转移至天火命铃彦姬。" }, StatusBook);
const heartFx = [{ prop: "dmgDealtB", value: SUZU602.heartDmg, mode: "FIXED" as const }, { prop: "dmgTakenD", value: -SUZU602.heartCut, mode: "FIXED" as const }];
// TARGET_TURN, 2: ticks at the end of the casting turn, gone at the end of her next turn.
const wardDef = () => markDef({ id: WARD_ID, name: "天火破妄·免控", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  immuneTo: ["CONTROL"], desc: "天火破妄：免疫控制效果，持续至自身下回合结束。" }, StatusBook);

export const isSuzu602 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "602_02") && !!skillById(e, "602_03");
export const heartsOn = (e: Entity): number => stacksOn(e, HEART_ID);
export const isReplaced = (e: Entity): boolean => noteValue(e, N_REPLACED) !== null;

const allies = (battle: any, s: Entity): Entity[] =>
  (battle.teams[s.teamId].members as Entity[]).filter(m => m.alive && m.id !== s.id && !isSummonUnit(m));
const carriers = (battle: any, s: Entity): Entity[] => allies(battle, s).filter(m => heartsOn(m) > 0);
const enemies = (battle: any, s: Entity): Entity[] => battle.enemiesOf(s.teamId).filter((v: Entity) => v.alive);

function giveHeart(e: Entity, s: Entity, n: number): void {
  setStackedStatus(e, heartDef(), heartsOn(e) + n, SUZU602.heartCap, s.id, heartFx);
}

/** No other ally carries 心火 ⇒ 与我燎原 is permanently replaced by 天火破妄; unlock: +100% bar, 解除 own controls. */
function checkReplace(battle: any, s: Entity): void {
  if (isReplaced(s) || !s.alive || carriers(battle, s).length) return;
  setNote(s, N_REPLACED, 1);
  battle.trace.push({ t: "SKILL_REPLACE", actor: s.id, from: "与我燎原", to: "天火破妄", note: "其他友方均未携带心火 ⇒ 永久替换；解锁：行动条+100%，解除自身控制" });
  clearControls(battle, s, s, "天火破妄");
  shiftBar(battle, s, SUZU602.unlockBar, "天火破妄");
}

/** Moves every 心火 stack of `from` to her. */
function transfer(battle: any, s: Entity, from: Entity, reason: string): void {
  const n = heartsOn(from);
  if (!(n > 0) || !s.alive || from.id === s.id) return;
  for (const st of [...from.statuses]) if (st.def.id === HEART_ID) from.expireStatus(st);
  giveHeart(s, s, n);
  battle.trace.push({ t: "STATUS_TRANSFER", src: from.id, dst: s.id, status: HEART_ID, name: "心火", stacks: n, total: heartsOn(s), reason, skill: "焚心照夜" });
  checkReplace(battle, s);
}

function grantCurtain(battle: any, s: Entity, senki: boolean, reason: string): void {
  if (!s.alive) return;
  const value = s.prop("atk") * SUZU602.curtainAtk;
  const tag = senki ? TAG_SENKI : TAG_BLAST;
  const sh: any = s.addShield({ value, sourceId: s.id, dispellable: false, tag: tag.replace(":", "_") });
  sh.tag = tag;   // the kernel only uses `tag` to build the id: keep it on the shield to find the curtain again
  battle.trace.push({ t: "SHIELD_APPLY", src: s.id, dst: s.id, value: GameMath.display(value), base: "atk", ratio: SUZU602.curtainAtk * 100,
    skill: "焚心照夜", status: CURTAIN_ID, name: "火幕", reason, detonates: !senki });
}

/** Her next action: the 先机 curtain ends, any other curtain detonates (65% of the remaining shield to all enemies). */
async function curtainOnAction(battle: any, s: Entity): Promise<void> {
  for (const sh of [...(s.shields ?? [])] as any[]) {
    if (sh.broken || (sh.tag !== TAG_SENKI && sh.tag !== TAG_BLAST)) continue;
    const left = Math.max(0, Number(sh.value) || 0);
    sh.broken = true;
    battle.trace.push({ t: "SHIELD_EXPIRE", id: s.id, shield: sh.id, remaining: GameMath.display(left), name: "火幕", reason: "NEXT_ACTION" });
    if (sh.tag !== TAG_BLAST || !(left > 0)) continue;
    await battle.withinResolution({ id: "HIT:火幕引爆", type: "HIT" }, async () => {
      for (const v of enemies(battle, s)) await battle.damage(s, v, left * SUZU602.detonate, DamageType.NORMAL, 1, null);
    });
  }
}

async function aoe(battle: any, s: Entity, name: string, ratio: number, hits: number, hurt: Entity[]): Promise<void> {
  for (let n = 1; n <= hits && s.alive; n++) {
    await battle.withinResolution({ id: "HIT:" + name + "#" + n, type: "HIT" }, async () => {
      for (const v of enemies(battle, s)) {
        if (!hurt.includes(v)) hurt.push(v);
        await battle.damage(s, v, s.prop("atk") * (ratio / 100), DamageType.NORMAL, 1, null);
      }
    });
  }
}

/** 天火破妄: 3 × 50% to all, 240% on the main target, souls ignored; control immunity through her next turn. */
async function heavenlyFire(battle: any, s: Entity, hurt: Entity[], primary?: Entity): Promise<void> {
  await withEnemiesSuppressed(battle, s, { soul: true, passive: false }, async () => {
    await aoe(battle, s, "天火破妄", SUZU602.breakRatio, SUZU602.breakHits, hurt);
    const foes = enemies(battle, s);
    const t = primary && primary.alive && isVictim(s, primary) ? primary
      : foes.length ? foes.reduce((a, b) => (b.hp / b.maxHp < a.hp / a.maxHp ? b : a)) : null;
    if (!t || !s.alive) return;
    if (!hurt.includes(t)) hurt.push(t);
    await battle.withinResolution({ id: "HIT:天火破妄#final", type: "HIT" }, () =>
      battle.damage(s, t, s.prop("atk") * (SUZU602.breakFinal / 100), DamageType.NORMAL, 1, null));
  });
  if (!s.alive) return;
  for (const st of [...s.statuses]) if (st.def.id === WARD_ID) s.expireStatus(st);
  s.addStatus(wardDef(), s.id, 1, SUZU602.wardTurns, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: s.id, dst: s.id, status: WARD_ID, name: "天火破妄·免控", category: StatusCategory.BUFF_STATE,
    duration: SUZU602.wardTurns, ref: WARD_ID, known: true, skill: "天火破妄" });
}

export function suzu602DamageHook(x: any): { kind: string; run: (battle: any, self: Entity, hurt: Entity[], primary?: Entity) => Promise<void> } | null {
  if (!bettingActive() || x?.id !== "602_03") return null;
  return {
    kind: "BLAZE_THE_PLAINS",
    run: async (battle, s, hurt, primary) => {
      checkReplace(battle, s);
      if (isReplaced(s)) { await heavenlyFire(battle, s, hurt, primary); return; }
      const pool = carriers(battle, s);
      const free = pool.filter(m => controlsOn(m).length === 0);
      const t = (free.length ? free : pool).reduce((a, b) => (atkForTargeting(b) > atkForTargeting(a) ? b : a));
      shiftBar(battle, t, SUZU602.s3Bar, x.name);
      transfer(battle, s, t, "BLAZE_THE_PLAINS");   // may unlock 天火破妄 for the next casts
      await withEnemiesSuppressed(battle, s, { soul: true, passive: false }, () => aoe(battle, s, x.name, SUZU602.s3Ratio, SUZU602.s3Hits, hurt));
    },
  };
}

/** 天火破妄 costs 3 onibi. */
export function suzu602Cost(_battle: any, self: Entity, sk: any, base: number): number {
  // The AI passes the skill object (sk.ir.id), the cast path the IR itself (sk.id).
  if (!bettingActive() || (sk?.ir ?? sk)?.id !== "602_03" || !isSuzu602(self) || !isReplaced(self)) return base;
  return SUZU602.breakCost;
}

/** KB AI: 3技能 with no condition ⇒ 与我燎原 / 天火破妄 whenever affordable (and an enemy is up), otherwise 铃刀. */
export function suzu602RuleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isSuzu602(self)) return null;
  const s3 = skillById(self, "602_03");
  if (s3 && enemies(battle, self).length && battle.teams[self.teamId].orbs.canPay(costOf(s3))) {
    return { skill: s3, rule: "天火命铃彦姬: 鬼火足够 → " + (isReplaced(self) ? "天火破妄" : "与我燎原") + " (KB AI: 3技能)" };
  }
  return { skill: skillById(self, "602_01"), rule: "天火命铃彦姬: 鬼火不足 → 铃刀" };
}

/** End of an active cast (S2 / S3 / 天火破妄): 火幕 regained (detonates at her next action); S2 also 解除 controls. */
export function suzu602AfterCast(battle: any, self: Entity, x: any): boolean {
  if (!bettingActive() || (x?.id !== "602_02" && x?.id !== "602_03") || !isSuzu602(self)) return false;
  if (x.id === "602_02") {
    const pool = (battle.teams[self.teamId].members as Entity[]).filter(m => m.alive && controlsOn(m).length > 0);
    if (pool.length) clearControls(battle, pool.reduce((a, b) => (controlsOn(b).length > controlsOn(a).length ? b : a)), self, x.name);
  }
  grantCurtain(battle, self, false, "AFTER_CAST");
  return true;
}

function controlGone(ctx: any): Entity | null {
  const e: Entity | undefined = ctx?.entity;
  const def = ctx?.status ? StatusBook.get(String(ctx.status)) : undefined;
  if (!e || !def || !isControlDef(def)) return null;
  return e;
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const seen = new Set<number>();
  for (const s of entities.filter(isSuzu602)) {
    if (seen.has(s.teamId)) continue;   // 唯一效果
    seen.add(s.teamId);
    const reg = (code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL" = "ALL") =>
      registerOwnerHandler(battle, "betting:602:" + code + ":" + s.id, s.id, code, fn, range, { passive: true });
    reg(EV.BATTLE_START, () => {
      grantCurtain(battle, s, true, "BATTLE_START");
      for (const m of [s, ...allies(battle, s)]) giveHeart(m, s, 1);
      battle.trace.push({ t: "PASSIVE_PROC", id: s.id, skill: "焚心照夜", effect: "战斗开始：火幕（攻击280%）+ 全体友方心火" });
    }, "SELF");
    reg(EV.TURN_START, async (ctx: any) => { if (ctx?.actor?.id === s.id) await curtainOnAction(battle, s); });
    reg(EV.TURN_END, (ctx: any) => {
      if (ctx?.actor?.id !== s.id || !s.alive) return;
      const pool = carriers(battle, s);
      if (!pool.length) return;
      const free = pool.filter(m => controlsOn(m).length === 0);
      const cands = free.length ? free : pool;
      battle.rng.expect("suzu602_turn_end_heart");
      const m: Entity = cands.length === 1 ? cands[0] : battle.rng.pick(cands);
      transfer(battle, s, m, "TURN_END");
    });
    const onControlGone = (ctx: any) => {
      const e = controlGone(ctx);
      if (!e || e.teamId !== s.teamId || !s.alive || controlsOn(e).length > 0) return;
      if (e.id !== s.id) { transfer(battle, s, e, "CONTROL_GONE"); return; }
      // L5: a control effect on herself disappeared ⇒ 火幕 (detonating) + 30% bar, once per round.
      const key = String(battle.turn ?? 0);
      if (noteValue(s, N_L5) === key) return;
      setNote(s, N_L5, key);
      grantCurtain(battle, s, false, "L5_CONTROL_GONE");
      shiftBar(battle, s, SUZU602.l5Bar, "焚心照夜");
    };
    reg(EV.STATUS_EXPIRE, onControlGone);
    reg(EV.STATUS_REMOVE, onControlGone);
    // A bearer's death: the 心火 moves to her (the dead unit's statuses may already be cleared ⇒ remembered stacks).
    const lastSeen = new Map<number, number>();
    reg(EV.AFTER_DAMAGE, (ctx: any) => { const t: Entity | undefined = ctx?.input?.target; if (t && t.teamId === s.teamId) lastSeen.set(t.id, heartsOn(t)); });
    reg(EV.DEATH, (ctx: any) => {
      const v: Entity | undefined = ctx?.target;
      if (!v || v.id === s.id || v.teamId !== s.teamId || isSummonUnit(v) || !s.alive) return;
      const n = heartsOn(v) || lastSeen.get(v.id) || 0;
      for (const st of [...v.statuses]) if (st.def.id === HEART_ID) v.expireStatus(st);
      lastSeen.delete(v.id);
      if (n > 0) {
        giveHeart(s, s, n);
        battle.trace.push({ t: "STATUS_TRANSFER", src: v.id, dst: s.id, status: HEART_ID, name: "心火", stacks: n, total: heartsOn(s), reason: "BEARER_DIED", skill: "焚心照夜" });
      }
      checkReplace(battle, s);
    });
    out.push({ entityId: s.id, mechanic: "火幕 (先机 / after-cast + L5 detonation) · 心火 stacks + transfers · 与我燎原 / 天火破妄 (unlock, 3 onibi, final hit, control immunity) · KB AI" });
  }
  return out;
}

export const SUZU602_PATCHES = Object.freeze({
  "602_02": { note: "焚心照夜: 火幕 / 心火 are run by betting-suzuhiko602.ts (the compiled cast granted them to the target)", patch: { statusRefConditionOnly: [0, 1, 2], targeting: ["友方目标"] } },
  "602_03": { note: "与我燎原: 心火 transfer, the +20% bar on the designated ally and 天火破妄 are run by betting-suzuhiko602.ts (the compiled self pull / mark are removed)", patch: { statusRefConditionOnly: [0, 1], timeline: [] } },
});

export const KIT: BettingKit = Object.freeze({
  patches: SUZU602_PATCHES,
  cost: suzu602Cost,
  damageHook: suzu602DamageHook,
  afterCast: suzu602AfterCast,
  ruleSkill: suzu602RuleSkill,
  install,
});
