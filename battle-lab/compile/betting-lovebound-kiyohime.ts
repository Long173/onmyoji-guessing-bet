// compile/betting-lovebound-kiyohime.ts — 缚骨清姬 (SP 352, Global "Lovebound Kiyohime") at max skill level. MAX (betting)
// mode only.
//
// Sources: data/kb/shikigami.full.json 352_01..352_03 (+ upgrade lines), buffs 99_1 中毒 (Poison) / 3522_1 怨 (Grudge) /
// 3523_1 瞳蛊 (Pupil Gu) / 3526_1 怨火 (Grudge Flame), tips_3522 蛇灵 (Serpent Spirit) / tips_11 / tips_15; data/kb/en-text.json
// (Global, same meaning); KB AI row 352 + duel note "先选择攻击最高敌方放蛇，三技能随机". The replacement skill 『爱怨灼身』
// (Scorching Love and Grudge) is not in the KB: it comes from the Vietnamese translation
// onmyojicltl.wordpress.com/2024/03/18/ky-nang-phuoc-cot-thanh-co/ (2026-12-10). Before this module the compiled IR put
// inert Poison / Pupil Gu statuses (no effect), cast Bone Corrosion as two 1-turn Grudge marks on HERSELF with no
// summon, and the compiled AI never picked Bone Corrosion.
//   缠心 Heart Entwined (352_01) · 100% (L4) ATK on the target. Each of her attacks (basic, Gaze, Scorching): Lv.5
//        Poison on the target for 5 bearer turns (−10% SPD; indirect damage taken counts as −50 DEF) and −50 DEF until
//        the end of the battle (max −500).
//   蚀骨 Bone Corrosion (352_02, 0 onibi, once per round) · Grudge on a non-summon enemy (KB: highest ATK) and summons
//        the Serpent Spirit (untargetable, inherits her attributes, evicts the summon in her side's slot). Serpent turn:
//        200% ATK on the Grudge bearer + Grudge Flame (1 bearer turn). L2 each serpent attack: her +30% bar. L3 strikes
//        once on summon. L4 while it is on the field she takes −40% damage. L5 after each Grudge bearer turn: one more
//        strike. Grudge bearer dies ⇒ the serpent returns: her controls are removed, she absorbs 40% of the bearer's
//        attributes (absorbed HP / ATK at most her own), Gaze is replaced by Scorching Love and Grudge.
//        She takes lethal damage with the serpent out ⇒ it pounces: the Grudge bearer afterwards loses max HP equal to
//        the damage it takes (down to 20%), then she and the serpent die.
//   怨 Grudge (3522_1, general mark) · total ATK −30%, −0.5% more and +1% damage taken per 1% HP lost (vs battle-start
//        max HP).
//   怨火 Grudge Flame (3526_1, debuff mark) · before the bearer acts: indirect damage = 99% of her ATK.
//   降蛊之瞳 Gaze of Curse Subjugation (352_03, 3 onibi) · 3 × 100% (L4) on the target, each hit +1 Pupil Gu (max 3,
//        maintained 2 of her turns).
//   瞳蛊 Pupil Gu (3523_1) · a heal on the bearer is nullified (−1 stack); L3 also an action-bar increase; L5 each
//        trigger −8% max HP (down to 20% of the battle-start max HP).
//   爱怨灼身 Scorching Love and Grudge (wiki; replaces Gaze, 3 onibi) · 3 × 100% (L4) on the target, each hit +1 Pupil
//        Gu (1 of her turns) and L5 −7% max HP (down to 20%); then Grudge Flame on every enemy for 3 bearer turns.
//   AI (hand-written) · no serpent on the field and not cast this round ⇒ Bone Corrosion; else Gaze / Scorching when
//        affordable; else basic. Basic target: compiled (below 20% HP first); Gaze: compiled (KB "random").
// Readings (unverified, listed in the coverage note):
//   · "Each attack" = each of her attack casts, once on the main target. One Poison per Kiyohime (refreshed); Poison is
//     contested by effect RES, the permanent DEF reduction is not (undispellable). Pupil Gu / Grudge Flame are
//     contested debuffs, Grudge (general mark) is not.
//   · Grudge's ATK reduction is applied to the bearer's outgoing damage (not to its heals / shields); it stays after her
//     death. Grudge Flame damage comes from her (the serpent inherits her attributes), also after the serpent left.
//   · Max-HP cuts: 8% / 7% of the current max HP; pounce = the damage's final value. Absorbed HP raises max and current HP.
//   · Scorching Love and Grudge's all-enemy Grudge Flame (3 turns) is from the wiki summary only.
//   · "每回目限施放1次" = once per referee round (fallback: per turn, see betting-fengyang.ts).
//   · Pupil Gu turns count her turn ends (SOURCE_TURN), +1 when applied in her own turn (that turn end not counted).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import { GameMath } from "../kernel/gamemath.ts";
import { removeSummon } from "../kernel/summon.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, applyContested,
  setStackedStatus, stacksOn, shiftBar, entityById, noteValue, setNote, clearControls, atkForTargeting,
  untargetableInBetting, PERSIST, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { onBarAdjust } from "./betting-bar.ts";

export const KIYO = Object.freeze({
  basicRatio: 100, poisonTurns: 5, poisonLevel: 5, poisonDefPerLevel: 10, poisonSpd: -0.1, defDown: 50, defDownCap: 10,
  grudgeAtk: 0.3, grudgeAtkPerPct: 0.005, grudgeTakenPerPct: 0.01,
  serpentRatio: 200, serpentBar: 0.3, serpentGuard: 0.4, flameRatio: 0.99, flameTurns: 1, absorb: 0.4,
  gazeRatio: 100, gazeHits: 3, guCap: 3, guTurns: 2, guMaxHpCut: 0.08, maxHpFloor: 0.2,
  scorchGuTurns: 1, scorchMaxHpCut: 0.07, scorchFlameTurns: 3,
});
export const POISON_ID = "bet:352_poison", DEFDOWN_ID = "bet:352_defdown", GRUDGE_ID = "bet:3522_1", GU_ID = "bet:3523_1";
export const FLAME_ID = "bet:3526_1", POUNCE_ID = "bet:352_pounce";
export const SCORCH_NAME = "爱怨灼身";
const N_SERPENT = "352:serpent=", N_GRUDGE = "352:grudge=", N_REPLACED = "352:replaced", N_ROUND = "352:round=";
const N_OWNER = "352:serpent-of=";
const DEF_CONSTANT = 300;

const poisonDef = () => markDef({ id: POISON_ID, name: "中毒", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】5级中毒：降低10%速度，受到间接伤害时，视同降低50点防御，多个中毒可叠加计算。" } as any, StatusBook);
const defDownDef = () => markDef({ id: DEFDOWN_ID, name: "缠心·减防", category: StatusCategory.DEBUFF_MARK, durationPolicy: "GLOBAL",
  desc: "缠心 L5：每次攻击降低目标50点防御，持续至战斗结束（上限500点）。" } as any, StatusBook);
const grudgeDef = () => markDef({ id: GRUDGE_ID, name: "怨", category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  desc: "【通用、印记】总攻击降低30%，相对于初始生命上限每损失1%生命值，总攻击降低0.5%，受到的伤害增加1%。" } as any, StatusBook);
const guDef = () => markDef({ id: GU_ID, name: "瞳蛊", category: StatusCategory.DEBUFF_MARK, durationPolicy: "SOURCE_TURN",
  dispellable: true, removable: true, desc: "【减益、印记】受到治疗效果（L3：行动提前效果）时触发，消耗1层使其无效（L5：降低8%生命上限，最多降低至20%），上限3层。" } as any, StatusBook);
const flameDef = () => markDef({ id: FLAME_ID, name: "怨火", category: StatusCategory.DEBUFF_MARK, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、印记】行动前受到等同于施加者攻击99%的间接伤害。" } as any, StatusBook);
const pounceDef = () => markDef({ id: POUNCE_ID, name: "蚀骨·扑噬", category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  desc: "蚀骨：缚骨清姬受到致命伤害时扑向怨的目标，使其之后受到伤害时失去等量的生命上限（最多降低至20%）。" } as any, StatusBook);

export const isKiyohime = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "352_02") && !!skillById(e, "352_03");
export const isSerpent = (e: Entity): boolean => isSummonUnit(e) && noteValue(e, N_OWNER) !== null;
export const isReplaced = (k: Entity): boolean => noteValue(k, N_REPLACED) !== null;
export const poisonsOn = (e: Entity): number => e.statuses.filter(s => s.def.id === POISON_ID).length;
export const guOn = (e: Entity): number => e.statuses.filter(s => s.def.id === GU_ID).reduce((n, s) => n + (s.stacks ?? 1), 0);

const turnAction = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";
const turnsFor = (battle: any, v: Entity, n: number): number => (inOwnTurn(battle, v) ? n + 1 : n);
const foesOf = (battle: any, k: Entity): Entity[] =>
  (battle.enemiesOf(k.teamId) as Entity[]).filter(v => v.alive && !untargetableInBetting(v));

/** The living Serpent Spirit of `k`, or null. */
export function serpentOf(battle: any, k: Entity): Entity | null {
  const s = entityById(battle, noteValue(k, N_SERPENT) === null ? null : Number(noteValue(k, N_SERPENT)));
  return s && s.alive && (battle.teams[k.teamId].summons ?? []).includes(s) ? s : null;
}
/** The living Grudge bearer of `k`, or null. */
export function grudgeBearer(battle: any, k: Entity): Entity | null {
  const v = entityById(battle, noteValue(k, N_GRUDGE) === null ? null : Number(noteValue(k, N_GRUDGE)));
  return v && v.alive && v.statuses.some(s => s.def.id === GRUDGE_ID && s.sourceId === k.id) ? v : null;
}
const ownerOf = (battle: any, s: Entity): Entity | null => entityById(battle, Number(noteValue(s, N_OWNER)));

// ───────────────────────── max HP ─────────────────────────

/** Battle-start max HP (recorded at install; later units: their max HP when first seen). */
const initMax = new WeakMap<object, number>();
export const initialMaxHp = (e: Entity): number => {
  if (!initMax.has(e)) initMax.set(e, e.maxHp);
  return initMax.get(e)!;
};
/** Fraction of the battle-start max HP that is missing (0..1). */
export const lostFraction = (e: Entity): number => Math.max(0, Math.min(1, (initialMaxHp(e) - e.hp) / initialMaxHp(e)));

/** Lowers max HP by `amount`, never below 20% of the battle-start max HP. */
export function cutMaxHp(battle: any, e: Entity, amount: number, skill: string): number {
  if (!e?.alive || !(amount > 0)) return 0;
  const before = e.maxHp;
  const next = Math.max(Math.min(before, KIYO.maxHpFloor * initialMaxHp(e)), before - amount);
  if (next >= before) return 0;
  e.maxHp = next;
  if (e.hp > next) e.hp = next;
  battle.trace.push({ t: "MAX_HP_CHANGE", id: e.id, before: GameMath.display(before), after: GameMath.display(next), skill });
  return before - next;
}

// ───────────────────────── Heart Entwined (each attack) ─────────────────────────

/** Lv.5 Poison (contested, one per Kiyohime, refreshed) + −50 DEF until the end of battle (max −500). */
export async function onAttack(battle: any, k: Entity, v: Entity | null, skill: string): Promise<void> {
  if (!v?.alive || !k.alive || v.teamId === k.teamId) return;
  const had = v.statuses.some(s => s.def.id === POISON_ID && s.sourceId === k.id);
  await applyContested(battle, k, v, poisonDef(), null, turnsFor(battle, v, KIYO.poisonTurns),
    had ? [] : [{ prop: "spd", value: KIYO.poisonSpd, mode: "ADD_RATE" }], { skill, ref: "buff_99_1" });
  const n = setStackedStatus(v, defDownDef(), stacksOn(v, DEFDOWN_ID, k.id) + 1, KIYO.defDownCap, k.id, [{ prop: "def", value: -KIYO.defDown, mode: "FIXED" }]);
  battle.trace.push({ t: "STACKS", id: v.id, status: DEFDOWN_ID, name: "缠心·减防", stacks: n, def: -KIYO.defDown * n, skill });
}

async function hitOnce(battle: any, k: Entity, v: Entity, ratio: number, name: string, h: number): Promise<void> {
  await battle.withinResolution({ id: "HIT:" + name + "#" + h, type: "HIT" },
    () => battle.damage(k, v, k.prop("atk") * ratio / 100, DamageType.NORMAL, 1, null));
}

const mainTarget = (battle: any, k: Entity, primary: Entity | null): Entity | null =>
  primary?.alive && primary.teamId !== k.teamId ? primary : (foesOf(battle, k)[0] ?? null);

function basicHook(x: any): Hook {
  const name = x.name ?? "缠心";
  return {
    kind: "KIYO352_BASIC",
    run: async (battle, k, hurt, primary) => {
      const v = mainTarget(battle, k, primary ?? null);
      if (!v) return;
      if (!hurt.includes(v)) hurt.push(v);
      await hitOnce(battle, k, v, Number(x.damage?.[0]?.ratioMax ?? x.damage?.[0]?.ratio ?? KIYO.basicRatio), name, 1);
      if (isKiyohime(k)) await onAttack(battle, k, v, name);
    },
  };
}

// ───────────────────────── Pupil Gu ─────────────────────────

async function addGu(battle: any, k: Entity, v: Entity, turns: number, skill: string): Promise<void> {
  if (!v.alive) return;
  // Maintained on her turns (tips_15): +1 when cast in her own turn (that turn end does not count).
  await applyContested(battle, k, v, guDef(), null, turnsFor(battle, k, turns), [], { skill, ref: "buff_3523_1", stacks: 1, cap: KIYO.guCap });
}

/** A trigger: −1 stack, L5 −8% max HP. Synchronous (called from the heal / bar hooks). */
export function consumeGu(battle: any, v: Entity, why: string): boolean {
  const st = v.statuses.find(s => s.def.id === GU_ID);
  if (!st) return false;
  st.stacks = (st.stacks ?? 1) - 1;
  if (st.stacks <= 0) v.expireStatus(st);
  battle.trace.push({ t: "PASSIVE_PROC", actor: st.sourceId, skill: "瞳蛊", target: v.id, effect: why + "无效，消耗1层瞳蛊", left: Math.max(0, st.stacks) });
  cutMaxHp(battle, v, v.maxHp * KIYO.guMaxHpCut, "瞳蛊 L5");
  return true;
}

// ───────────────────────── Gaze / Scorching Love and Grudge ─────────────────────────

function gazeHook(x: any): Hook {
  return {
    kind: "KIYO352_GAZE",
    run: async (battle, k, hurt, primary) => {
      const mine = isKiyohime(k);
      const scorch = mine && isReplaced(k);
      const name = scorch ? SCORCH_NAME : (x.name ?? "降蛊之瞳");
      const ratio = Number(x.damage?.[0]?.ratioMax ?? KIYO.gazeRatio);
      const v = mainTarget(battle, k, primary ?? null);
      if (!v) return;
      if (scorch) battle.trace.push({ t: "SKILL_VARIANT", actor: k.id, skill: name, of: x.name, note: "蛇灵返回后，降蛊之瞳替换为爱怨灼身" });
      if (!hurt.includes(v)) hurt.push(v);
      for (let h = 1; h <= KIYO.gazeHits && k.alive && v.alive; h++) {
        await hitOnce(battle, k, v, ratio, name, h);
        if (!mine || !v.alive || !k.alive) continue;
        await addGu(battle, k, v, scorch ? KIYO.scorchGuTurns : KIYO.guTurns, name);
        if (scorch) cutMaxHp(battle, v, v.maxHp * KIYO.scorchMaxHpCut, SCORCH_NAME + " L5");
      }
      if (!mine || !k.alive) return;
      if (scorch) for (const f of foesOf(battle, k)) await addFlame(battle, k, f, KIYO.scorchFlameTurns, name);
      await onAttack(battle, k, v, name);
    },
  };
}

function syncTable(k: Entity): void {
  if (!isReplaced(k)) return;
  k.skills = k.skills.map((s: any) => (s?.ir?.id === "352_03" && s.name !== SCORCH_NAME ? { ...s, name: SCORCH_NAME } : s));
}

// ───────────────────────── Grudge Flame ─────────────────────────

async function addFlame(battle: any, k: Entity, v: Entity, turns: number, skill: string): Promise<void> {
  if (!v.alive) return;
  await applyContested(battle, k, v, flameDef(), null, turnsFor(battle, v, turns), [], { skill, ref: "buff_3526_1" });
}

async function flameTick(battle: any, v: Entity): Promise<void> {
  for (const st of v.statuses.filter(s => s.def.id === FLAME_ID)) {
    const src = entityById(battle, st.sourceId);
    if (!src || !v.alive) continue;
    battle.trace.push({ t: "PASSIVE_PROC", actor: src.id, skill: "怨火", target: v.id, effect: "行动前受到施加者攻击99%的间接伤害" });
    await dealDamage(battle, { source: src, target: v, base: src.prop("atk") * KIYO.flameRatio, rate: 1, type: DamageType.INDIRECT, skillTag: STATUS_TICK_TAG + "352" } as any);
  }
}

// ───────────────────────── Bone Corrosion / Serpent Spirit ─────────────────────────

const roundKey = (battle: any): string =>
  battle?.policies?.endgame?.mode === "REFEREE_ROUNDS" ? "r" + Number(battle.environment?.round ?? 0) : "t" + String(battle.turn ?? 0);

function placeGrudge(battle: any, k: Entity, v: Entity): void {
  const old = entityById(battle, noteValue(k, N_GRUDGE) === null ? null : Number(noteValue(k, N_GRUDGE)));
  for (const st of [...(old?.statuses ?? [])]) if (st.def.id === GRUDGE_ID && st.sourceId === k.id) old!.expireStatus(st);
  initialMaxHp(v);
  v.addStatus(grudgeDef(), k.id, 1, PERSIST, [], 1);
  setNote(k, N_GRUDGE, v.id);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: v.id, status: GRUDGE_ID, name: "怨", category: StatusCategory.COMMON_MARK, duration: PERSIST, ref: "buff_3522_1", known: true, skill: "蚀骨" });
}

export async function summonSerpent(battle: any, k: Entity): Promise<Entity | null> {
  const team = battle.teams[k.teamId];
  for (const s of [...(team.summons ?? [])] as Entity[]) {
    if (s.alive && s.caps.occupiesSummonSlot) await removeSummon(battle, s, "SERPENT_SUMMONED");
  }
  const s: Entity | null = battle.addSummon(k, {
    tipsId: "3522", name: "蛇灵", hp: null, inheritInitialStats: true, noAction: false, suppressSoul: true, suppressPassive: true,
    immuneTo: [], inherit: [], spdBonus: 0,
    evidence: "tips_3522：不可被攻击，继承缚骨清姬全部属性，被召唤时移除我方召唤物位置上的召唤物",
  }, { hasSkills: false });
  if (!s) return null;
  for (const p of ["atk", "def", "spd", "cri", "crid", "efh", "efr"]) (s.base as any)[p] = k.prop(p);
  s.setTargetable(false, "蛇灵：不可被攻击");
  s.caps.advancesOrbGauge = false;
  s.notes.push(N_OWNER + k.id);
  setNote(k, N_SERPENT, s.id);
  return s;
}

/** Serpent attack: 200% ATK on the Grudge bearer + Grudge Flame; L2 her +30% bar. */
export async function serpentStrike(battle: any, s: Entity, why: string): Promise<boolean> {
  const k = ownerOf(battle, s);
  const v = k ? grudgeBearer(battle, k) : null;
  if (!k || !v || !s.alive) return false;
  battle.trace.push({ t: "PASSIVE_PROC", actor: s.id, skill: "蛇灵", target: v.id, effect: "对带有怨的目标造成攻击200%伤害并附加怨火", reason: why });
  await battle.withinResolution({ id: "HIT:蛇灵#1", type: "HIT" },
    () => battle.damage(s, v, s.prop("atk") * KIYO.serpentRatio / 100, DamageType.NORMAL, 1, null));
  if (v.alive && k.alive) await addFlame(battle, k, v, KIYO.flameTurns, "蛇灵");
  if (k.alive) shiftBar(battle, k, KIYO.serpentBar, "蚀骨 L2");
  return true;
}

/** Bone Corrosion cast (run from SKILL_END: the compiled damage-less skill never reaches a damage hook). */
export async function castBone(battle: any, k: Entity, primary: Entity | null): Promise<void> {
  const pool = foesOf(battle, k).filter(v => !isSummonUnit(v));
  const v = primary?.alive && primary.teamId !== k.teamId && !isSummonUnit(primary) ? primary : (pool[0] ?? null);
  setNote(k, N_ROUND, roundKey(battle));
  if (!v) return;
  placeGrudge(battle, k, v);
  const s = await summonSerpent(battle, k);
  battle.trace.push({ t: "SUBCAST", actor: k.id, ref: "352_02", skill: "蚀骨", target: v.id, summon: s?.id ?? null, clause: "施加怨并召唤蛇灵" });
  if (s) await serpentStrike(battle, s, "L3 被召唤后立即攻击1次");
}

/** Bone Corrosion casts that ran to their end (afterCast), consumed by the SKILL_END handler. */
const completed = new WeakSet<object>();

/** Grudge bearer died: the serpent returns, controls removed, 40% of the bearer's attributes absorbed, skill swap. */
export async function serpentReturns(battle: any, k: Entity, v: Entity): Promise<void> {
  setNote(k, N_GRUDGE, null);
  const s = serpentOf(battle, k);
  if (!s || !k.alive) return;
  await removeSummon(battle, s, "SERPENT_RETURN");
  setNote(k, N_SERPENT, null);
  clearControls(battle, k, k, "蛇灵返回");
  const gains: Record<string, number> = {};
  for (const p of ["atk", "def", "spd", "cri", "crid", "efh", "efr"]) {
    const g = p === "atk" ? Math.min(KIYO.absorb * v.prop(p), k.prop(p)) : KIYO.absorb * v.prop(p);
    if (!(g > 0)) continue;
    k.addModifier({ prop: p, value: g, mode: "FIXED", source: "betting:352:absorb:" + v.id + ":" + p });
    gains[p] = GameMath.display(g);
  }
  const hp = Math.min(KIYO.absorb * v.maxHp, k.maxHp);
  k.maxHp += hp;
  k.hp = Math.min(k.maxHp, k.hp + hp);
  gains.hp = GameMath.display(hp);
  setNote(k, N_REPLACED, 1);
  syncTable(k);
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "蛇灵", target: v.id, effect: "蛇灵返回：移除控制，吸取目标40%全体属性，降蛊之瞳替换为爱怨灼身", gains });
}

async function onDeath(battle: any, ctx: any): Promise<void> {
  const t: Entity | undefined = ctx?.target;
  if (!t) return;
  for (const k of (battle.allEntities() as Entity[]).filter(isKiyohime)) {
    if (k.id === t.id) {
      const s = serpentOf(battle, k);
      const v = grudgeBearer(battle, k);
      if (s && v) {
        v.addStatus(pounceDef(), k.id, 1, PERSIST, [], 1);
        battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "蚀骨", target: v.id, effect: "受到致命伤害：扑向怨的目标，使其之后受到伤害时失去等量的生命上限" });
      }
      if (s) await removeSummon(battle, s, v ? "SERPENT_POUNCE" : "OWNER_DEAD");
      setNote(k, N_SERPENT, null);
      continue;
    }
    if (noteValue(k, N_GRUDGE) === String(t.id)) await serpentReturns(battle, k, t);
  }
}

// ───────────────────────── damage handlers ─────────────────────────

function onBeforeDamage(ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!src || !dst || !res || !(res.final > 0) || res.ignoresModifiers) return;
  // Poison: indirect damage counts as −50 DEF per Poison.
  const n = poisonsOn(dst);
  const old = Number(res.defenseMultiplier);
  if (res.type === DamageType.INDIRECT && n > 0 && old > 0) {
    const next = DEF_CONSTANT / (DEF_CONSTANT + Math.max(0, dst.prop("def") - KIYO.poisonDefPerLevel * KIYO.poisonLevel * n));
    res.final *= next / old;
    res.defenseMultiplier = next;
  }
  // Grudge: +1% damage taken / −0.5% ATK per 1% HP lost, −30% ATK.
  if (dst.hasStatus(GRUDGE_ID)) res.final *= 1 + KIYO.grudgeTakenPerPct * 100 * lostFraction(dst);
  if (src.hasStatus(GRUDGE_ID)) res.final *= Math.max(0, 1 - KIYO.grudgeAtk - KIYO.grudgeAtkPerPct * 100 * lostFraction(src));
}

function onAfterDamage(battle: any, ctx: any): void {
  const dst: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!dst?.alive || !res || !(res.final > 0) || !dst.hasStatus(POUNCE_ID)) return;
  cutMaxHp(battle, dst, res.final, "蚀骨·扑噬");
}

// ───────────────────────── install ─────────────────────────

const healHooked = new WeakSet<object>();

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isKiyohime);
  if (!units.length) return out;
  poisonDef(); defDownDef(); grudgeDef(); guDef(); flameDef(); pounceDef();
  installTurnTracker(battle);
  for (const e of battle.allEntities() as Entity[]) initialMaxHp(e);
  ensureGlobalHandler(battle, "betting:352:before-dmg", EV.BEFORE_DAMAGE, (ctx: any) => onBeforeDamage(ctx));
  ensureGlobalHandler(battle, "betting:352:after-dmg", EV.AFTER_DAMAGE, (ctx: any) => onAfterDamage(battle, ctx));
  ensureGlobalHandler(battle, "betting:352:death", EV.DEATH, (ctx: any) => onDeath(battle, ctx));
  ensureGlobalHandler(battle, "betting:352:turn-start", EV.TURN_START, async (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (!a?.alive || !turnAction(ctx)) return;
    if (isSerpent(a)) { await serpentStrike(battle, a, "蛇灵行动"); return; }
    if (a.hasStatus(FLAME_ID)) await flameTick(battle, a);
  });
  // L5: after the turn of a Grudge bearer, its serpent strikes once more.
  ensureGlobalHandler(battle, "betting:352:bearer-end", EV.TURN_END, async (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (!a?.alive || !turnAction(ctx) || !a.hasStatus(GRUDGE_ID)) return;
    for (const k of (battle.allEntities() as Entity[]).filter(isKiyohime)) {
      const s = serpentOf(battle, k);
      if (s && grudgeBearer(battle, k)?.id === a.id) await serpentStrike(battle, s, "L5 带有怨的目标回合结束后额外攻击1次");
    }
  });
  if (!healHooked.has(battle)) {
    healHooked.add(battle);
    (battle.healAmplifiers ??= []).push((_src: Entity, dst: Entity, base: number) =>
      (bettingActive() && base > 0 && guOn(dst) > 0 && consumeGu(battle, dst, "治疗") ? 0 : base));
  }
  onBarAdjust(battle, "352:pupil-gu", (e: Entity, p: number) => (p > 0 && guOn(e) > 0 && consumeGu(battle, e, "行动提前") ? 0 : p));
  for (const k of units) {
    registerOwnerHandler(battle, "betting:352:bone:" + k.id, k.id, EV.SKILL_END, async (ctx: any) => {
      if (ctx?.actor?.id !== k.id || ctx?.skill?.ir?.id !== "352_02" || !completed.has(k)) return;
      completed.delete(k);
      await castBone(battle, k, ctx?.target ?? null);
    }, "ALL", { passive: false });
    registerOwnerHandler(battle, "betting:352:guard:" + k.id, k.id, EV.BEFORE_DAMAGE, (ctx: any) => {
      const dst: Entity | undefined = ctx?.input?.target, res = ctx?.result;
      if (dst?.id !== k.id || !res || !(res.final > 0) || !serpentOf(battle, k)) return;
      res.final *= 1 - KIYO.serpentGuard;
    }, "ALL", { passive: false });
    out.push({ entityId: k.id, mechanic: "Heart Entwined 100% + per attack Lv.5 Poison 5 turns / −50 DEF (max 500) · Bone Corrosion (once per round: Grudge, Serpent Spirit 200% + Grudge Flame, L2 +30% bar, L3 strike on summon, L4 −40% damage taken, L5 strike after the bearer's turn; bearer death ⇒ return, controls removed, 40% attributes absorbed, Scorching Love and Grudge; lethal ⇒ pounce max-HP loss) · Gaze 3 × 100% + Pupil Gu (heal / bar-up nullified, L5 −8% max HP) · KB AI hand-written" });
  }
  return out;
}

// ───────────────────────── kit hooks ─────────────────────────

function damageHook(x: any): Hook | null {
  if (!bettingActive()) return null;
  if (x?.id === "352_01") return basicHook(x);
  if (x?.id === "352_03") return gazeHook(x);
  return null;
}

function afterCast(_battle: any, self: Entity, x: any): boolean {
  if (bettingActive() && x?.id === "352_02" && isKiyohime(self)) completed.add(self);
  return false;
}

/** Bone Corrosion: not with the serpent on the field, once per round, needs a non-summon enemy. */
function gate(battle: any, self: Entity, sk: any): string | null {
  if (!bettingActive() || sk?.ir?.id !== "352_02" || !isKiyohime(self)) return null;
  if (serpentOf(battle, self)) return "SERPENT_ON_FIELD";
  if (noteValue(self, N_ROUND) === roundKey(battle)) return "ONCE_PER_ROUND";
  return foesOf(battle, self).some(v => !isSummonUnit(v)) ? null : "NO_NON_SUMMON_ENEMY";
}

/** KB row 352 + duel note: place the serpent first, then Gaze (Scorching) when affordable, else basic. */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isKiyohime(self)) return null;
  syncTable(self);
  const basic = skillById(self, "352_01"), bone = skillById(self, "352_02"), gaze = skillById(self, "352_03");
  if (bone && gate(battle, self, bone) === null) return { skill: bone, rule: "缚骨清姬: 蛇灵不在场 → 蚀骨（先放蛇）" };
  if (gaze && battle.teams[self.teamId].orbs.canPay(costOf(gaze))) return { skill: gaze, rule: "缚骨清姬: 鬼火足够 → " + gaze.name };
  return basic ? { skill: basic, rule: "缚骨清姬: 鬼火不足 → 缠心" } : null;
}

/** Bone Corrosion target: highest-ATK non-summon enemy (KB). */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "352_02" || !isKiyohime(self)) return null;
  const pool = cands.filter(v => v.alive && v.teamId !== self.teamId && !isSummonUnit(v) && !untargetableInBetting(v));
  if (!pool.length) return null;
  return { target: pool.reduce((a, b) => (atkForTargeting(b) > atkForTargeting(a) ? b : a)), rule: "蚀骨: 优先选择敌方攻击最高的单位 (KB)" };
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "352_01": { note: "缠心: per-attack Lv.5 Poison / −50 DEF run in betting-lovebound-kiyohime.ts (inert compiled 99_1 slot removed)", patch: { statusRefConditionOnly: [0] } },
    "352_02": { note: "蚀骨: Grudge on the enemy + Serpent Spirit run in betting-lovebound-kiyohime.ts (compiled: two 1-turn Grudge marks on herself, no summon)", patch: { statusRefConditionOnly: [0, 1], targeting: ["敌方目标"] } },
    "352_03": { note: "降蛊之瞳 / 爱怨灼身: hits, Pupil Gu, Grudge Flame and the table swap run in betting-lovebound-kiyohime.ts (inert compiled 3523_1 slot removed)", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  afterCast,
  gate,
  ruleSkill,
  target,
  install,
};
