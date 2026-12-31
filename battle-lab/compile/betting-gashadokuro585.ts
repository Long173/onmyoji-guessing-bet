// compile/betting-gashadokuro585.ts — 荒骷髅 (SSR 585, Global "Odokuro", wiki "Gashadokuro") at max skill level. MAX mode only.
//
// Sources: data/kb/shikigami.json 585_01..03, buff 5852_1 血色之花, tips_11 唯一效果 / 18 真实伤害 / 21 失去 / 5832 时之隙 /
// 5851 平氏铁壁, data/kb/ai.json row 585, vdlonmyoji hero 585 (same text; its awakened line — lost HP goes into the
// Iron Wall — is already in the KB). Before this module the AI cast 花吻烈魂 on an enemy every turn, 黄泉战旗 never came
// out (row 2 did not compile; aimed at himself for 2 x 8% ATK) and no part of the flower existed.
//   骸袭 (585_01) · 125% ATK (L5, compiled ratio), kept.
//   花吻烈魂 (585_02, 2 onibi, tips_11: one per team) · battle start: the ally with the highest ATK gets the Bloodstained Flower.
//        Flower: 50% (L4) of the damage taken by a bearer other than Odokuro is taken by him as HP loss instead; the
//        bearer's first lethal damage is negated, and then (L3) the bearer gets an Iron Wall worth all the HP Odokuro
//        has lost so far. L5: at the end of the bearer's turn Odokuro acts in a time rift (out-of-turn action chosen by
//        his AI, onibi paid), at most once until his next own turn starts.
//        Odokuro never dies from losing HP (stays at 1); the lost HP is stored in his Iron Wall (shield, at most 50% of
//        his initial max HP). [Cast] moves the flower to a non-summon ally.
//   黄泉战旗 (585_03, 2 onibi; -2 in a time rift, L3) · loses 30% of his max HP, then 2 hits on the target: true damage equal to
//        8% / 30% (L4) of the HP he is missing, each at most 1200% of his initial ATK. L5: an enemy shikigami dies =>
//        max HP +35% of the base value, and as much HP recovered.
//   AI (KB rows, hand-written) · highest-ATK ally without the flower => 花吻烈魂 on it; with it => 黄泉战旗 on the enemy with
//        the most HP; not affordable => 骸袭.
// Readings (unverified):
//   · The split is made on the damage after DEF / modifiers and before the bearer's shields. At 1 HP he has nothing left
//     to lose and stops sharing (user ruling 2026-12-24); above 1 HP he takes the whole half, however little HP he has. Damage that cannot be shared (indirect, 孤立, marked unshared) and damage already
//     moved by another share are not split.
//   · "攻击最高" = targeting ATK (panel + permanent kit bonuses), Odokuro included ("自身外友方携带者" implies he can carry it).
//   · "首次" = once per carrier per battle, also when the flower comes back to it. "失去生命总量" = everything he has lost
//     through HP loss this battle, under the same 50% cap (tips_5851).
//   · The flower is a neutral status: neither dispellable nor stopped by sealing him; it ends when its bearer dies and it
//     stays when Odokuro dies (then nothing is shared). His own survival, the storing and the time rift are passive (sealed by 压制).
//   · Iron Walls are not dispellable and have no duration. "初始" = panel value; "基础值" = awakened level-40 max HP
//     without souls (14924.52) x the betting HP scale.
//   · 已损失生命 = max HP - current HP, read at each hit (the 30% just lost included).
//   · Enemies can counterattack what he does in a time rift, as in the rifts of Himiko 583 (user ruling 2026-12-24).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, HpMutation, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, PERSIST, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, noteValue, setNote,
  atkForTargeting, targetableFoes,
} from "./betting-shared.ts";
import { bettingHpScale } from "./betting-policies.ts";
import { isShareDamage } from "./betting-amezaiku.ts";

export const ODOKURO = Object.freeze({
  share: 0.5, wallCap: 0.5, hpCost: 0.3, hits: Object.freeze([0.08, 0.3]), capAtk: 12, riftDiscount: 2,
  growth: 0.35, baseMaxHp: 14924.52,
});
export const FLOWER_ID = "bet:5852_1", WARD_ID = "bet:585_ward";
const FLOWER_SKILL = "花吻烈魂", BANNER_SKILL = "黄泉战旗", WALL = "平氏铁壁", FLOWER = "血色之花";
const WALL_TAG = "585wall";
const N_LOST = "585:lost=", N_WARD = "585:ward=", N_RIFT = "585:rift=";
/** Ahead of every other handler of the same event. */
const FIRST = 1000;

const flowerDef = () => markDef({ id: FLOWER_ID, name: FLOWER, category: StatusCategory.COMMON_MARK,
  desc: "【通用、状态】自身外友方携带者受到伤害时，荒骷髅以失去生命的形式分担伤害的50%，携带者免疫首次受到的致命伤害。" }, StatusBook);
const wardDef = () => markDef({ id: WARD_ID, name: "血色之花·免死", category: StatusCategory.COMMON_MARK, preventsLethal: "FULL",
  desc: "血色之花：免疫首次受到的致命伤害。" }, StatusBook);

export const isOdokuro = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "585_02") && !!skillById(e, "585_03");
const initialHp = (o: Entity): number => Number(o.base.hp ?? o.maxHp);
const isSealed = (battle: any, o: Entity): boolean => !!battle.bus.suppressProvider?.(o.id)?.passive;
export const hasFlower = (e: Entity): boolean => e.hasStatus(FLOWER_ID);
/** HP he has lost through HP loss (not damage) this battle. */
export const totalLost = (o: Entity): number => Number(noteValue(o, N_LOST) ?? 0);

/** Odokuros acting in a time rift right now. */
const inRift = new WeakSet<Entity>();

// ───────────────────────── Iron Wall ─────────────────────────

const wallOf = (e: Entity): any => (e.shields as any[]).find(s => !s.broken && String(s.id).startsWith("sh_" + WALL_TAG)) ?? null;
export const wallValue = (e: Entity): number => Number(wallOf(e)?.value ?? 0);

/** Adds stored HP to the Iron Wall of `dst`, up to 50% of Odokuro's initial max HP. */
function storeWall(battle: any, o: Entity, dst: Entity, amount: number, reason: string): void {
  const wall = wallOf(dst), before = Number(wall?.value ?? 0);
  const value = Math.min(initialHp(o) * ODOKURO.wallCap, before + amount);
  if (!dst.alive || !(value > before)) return;
  if (wall) wall.value = value;
  else dst.addShield({ value, sourceId: o.id, dispellable: false, tag: WALL_TAG });
  battle.trace.push({ t: "SHIELD_APPLY", src: o.id, dst: dst.id, value: GameMath.display(value - before), base: null, ratio: null, skill: FLOWER_SKILL, reason, total: GameMath.display(value) });
}

const routed = new WeakSet<Entity>();

/**
 * HP losses of `o` stop at 1 HP and fill his Iron Wall. The override sits on the prototype chain (as in
 * betting-loongjue573.ts): kits that replace mutateHp for one write `delete` it afterwards.
 */
function routeLoss(battle: any, o: Entity): void {
  if (routed.has(o)) return;
  routed.add(o);
  const proto = Object.getPrototypeOf(o);
  const layer = Object.create(proto);
  layer.mutateHp = function (this: Entity, kind: HpMutation, amount: number, src: string) {
    if (kind !== HpMutation.LOSS) return proto.mutateHp.call(this, kind, amount, src);
    const sealed = isSealed(battle, this);
    const r = proto.mutateHp.call(this, kind, sealed ? amount : Math.min(amount, Math.max(0, this.hp - 1)), src);
    if (!(r.applied > 0)) return r;
    setNote(this, N_LOST, totalLost(this) + r.applied);
    if (!sealed) storeWall(battle, this, this, r.applied, "HP_LOSS_STORED");
    return r;
  };
  Object.setPrototypeOf(o, layer);
}

/** Odokuro loses HP; while his passive is sealed this can kill him. */
async function loseOwnHp(battle: any, o: Entity, amount: number, killerId: number): Promise<void> {
  if (!o.alive || !(amount > 0)) return;
  battle.lose(o, amount);
  if (o.hpZero && !o.dead) await battle.resolveLethal(o, killerId);
}

// ───────────────────────── Bloodstained Flower ─────────────────────────

const teamUnits = (battle: any, o: Entity): Entity[] => (battle.teams[o.teamId].members as Entity[]).filter(m => m.alive && !isSummonUnit(m));
const highestAtk = (pool: Entity[]): Entity | null =>
  pool.length ? pool.reduce((a, b) => (atkForTargeting(b) > atkForTargeting(a) ? b : a)) : null;

function dropFlower(e: Entity): void {
  for (const st of e.statuses.filter(s => s.def.id === FLOWER_ID || s.def.id === WARD_ID)) e.expireStatus(st);
}

/** Moves the flower to `dst` (nothing happens when it already has it). */
export function placeFlower(battle: any, o: Entity, dst: Entity): void {
  if (!dst.alive || isSummonUnit(dst) || dst.teamId !== o.teamId || hasFlower(dst)) return;
  for (const m of battle.teams[o.teamId].members as Entity[]) {
    if (!hasFlower(m)) continue;
    dropFlower(m);
    battle.trace.push({ t: "STATUS_REMOVE", id: m.id, status: FLOWER_ID, name: FLOWER, by: "REMOVE", side: "ALLY", what: "TRANSFER", src: o.id, skill: FLOWER_SKILL });
  }
  const st = dst.addStatus(flowerDef(), o.id, 1, PERSIST, [], 1);
  if (noteValue(dst, N_WARD) === null) dst.addStatus(wardDef(), o.id, 1, PERSIST, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: o.id, dst: dst.id, status: FLOWER_ID, name: FLOWER, category: StatusCategory.COMMON_MARK, duration: PERSIST, ref: "5852_1", known: true, tag: st.tag, skill: FLOWER_SKILL });
}

/** A hit lands on the bearer (after immunity, before shields): half of it becomes Odokuro's HP loss. */
async function shareDamage(battle: any, o: Entity, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!v || !res || ctx.cancelled || v.id === o.id || v.teamId !== o.teamId || !o.alive || !hasFlower(v)) return;
  if (!(res.final > 0) || res.canBeShared === false || isShareDamage(ctx) || v.statuses.some(s => s.def.name === "孤立")) return;
  if (o.hp <= 1) return;
  const moved = res.final * ODOKURO.share;
  res.final -= moved;
  battle.trace.push({ t: "DAMAGE_SHARED", src: ctx.input.source.id, from: v.id, to: o.id, ratio: ODOKURO.share, amount: Math.round(moved), skill: FLOWER });
  await loseOwnHp(battle, o, moved, ctx.input.source.id);
}

function onWardSpent(battle: any, o: Entity, v: Entity): void {
  setNote(v, N_WARD, "used");
  battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: FLOWER, target: v.id, effect: "携带者免疫首次致命伤害，获得等同于荒骷髅失去生命总量的平氏铁壁" });
  storeWall(battle, o, v, totalLost(o), WALL);
}

/** L5: the bearer's turn ends => Odokuro acts in a time rift, once until his next own turn starts. */
async function enterRift(battle: any, o: Entity, ctx: any): Promise<void> {
  const a: Entity | undefined = ctx?.actor;
  if (!a?.alive || !o.alive || a.teamId !== o.teamId || !hasFlower(a) || noteValue(o, N_RIFT) !== null) return;
  if (!targetableFoes(battle, o).length) return;
  setNote(o, N_RIFT, "used");
  battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: FLOWER_SKILL, target: a.id, effect: "血色之花携带者回合结束：进入时之隙" });
  inRift.add(o);
  try { await battle.runPseudoTurn(o, TurnType.ACTION_ONLY); } finally { inRift.delete(o); }
}

// ───────────────────────── Underworld Banner (黄泉战旗) ─────────────────────────

/** True damage of one hit: part of the missing HP, at most 1200% of the initial ATK. */
export const bannerDamage = (o: Entity, part: number): number =>
  Math.min(Math.max(0, o.maxHp - o.hp) * part, Number(o.base.atk ?? 0) * ODOKURO.capAtk);

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "585_03") return null;
  return {
    kind: "ODOKURO_BANNER",
    run: async (battle, o, hurt, primary) => {
      await loseOwnHp(battle, o, o.maxHp * ODOKURO.hpCost, o.id);
      if (!primary || primary.teamId === o.teamId) return;
      hurt.push(primary);
      for (const [i, part] of ODOKURO.hits.entries()) {
        if (!o.alive || !primary.alive) return;
        await battle.withinResolution({ id: "HIT:" + (x.name ?? BANNER_SKILL) + "#" + (i + 1), type: "HIT" },
          () => battle.damage(o, primary, bannerDamage(o, part), DamageType.TRUE));
      }
    },
  };
}

/** L5: an enemy shikigami died => max HP +35% of the base value and as much HP recovered. */
async function onEnemyDeath(battle: any, o: Entity, v: Entity | undefined): Promise<void> {
  if (!v || !o.alive || o.hpZero || v.teamId === o.teamId || isSummonUnit(v)) return;
  const inc = ODOKURO.baseMaxHp * bettingHpScale() * ODOKURO.growth, before = o.maxHp;
  o.maxHp += inc;
  battle.trace.push({ t: "MAX_HP_CHANGE", id: o.id, before: GameMath.display(before), after: GameMath.display(o.maxHp), ratio: ODOKURO.growth, skill: BANNER_SKILL });
  await battle.heal(o, o, inc, { recover: true });
}

// ───────────────────────── AI, cost, cast ─────────────────────────

function ruleSkill(battle: any, o: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isOdokuro(o)) return null;
  const top = highestAtk(teamUnits(battle, o));
  const isMissing = !!top && !hasFlower(top);
  const sk = skillById(o, isMissing ? "585_02" : "585_03"), cost = costOf(sk);
  if (!(cost > 0) || battle.teams[o.teamId].orbs.canPay(cost))
    return { skill: sk, rule: isMissing ? "荒骷髅: 友方攻击最高单位没有血色之花 → 花吻烈魂 (KB AI)" : "荒骷髅: 友方攻击最高单位已有血色之花 → 黄泉战旗 (KB AI)" };
  const basic = skillById(o, "585_01");
  return basic ? { skill: basic, rule: "荒骷髅: 鬼火不足 → 骸袭" } : null;
}

function target(o: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || !isOdokuro(o)) return null;
  if (x?.id === "585_02") {
    // The candidate list of an ally skill leaves the caster out.
    const top = highestAtk([o, ...cands.filter(v => v.id !== o.id)].filter(v => v.alive && v.teamId === o.teamId && !isSummonUnit(v)));
    return top ? { target: top, rule: "荒骷髅: 友方攻击最高的单位 (KB)" } : null;
  }
  if (x?.id !== "585_03") return null;
  const foes = cands.filter(v => v.alive && v.teamId !== o.teamId);
  return foes.length ? { target: foes.reduce((a, b) => (b.hp > a.hp ? b : a)), rule: "荒骷髅: 优先选择血量高的敌方单位 (KB)" } : null;
}

function cost(_battle: any, o: Entity, sk: any, base: number): number {
  if (!bettingActive() || (sk?.ir ?? sk)?.id !== "585_03" || !inRift.has(o)) return base;
  return Math.max(0, base - ODOKURO.riftDiscount);
}

function afterCast(battle: any, o: Entity, x: any, dst?: Entity): boolean {
  if (!bettingActive() || x?.id !== "585_02" || !isOdokuro(o)) return false;
  if (dst) placeFlower(battle, o, dst);
  return true;
}

// ───────────────────────── installation ─────────────────────────

function installFlower(battle: any, o: Entity): void {
  const id = (what: string) => "betting:585:" + what + ":" + o.id;
  routeLoss(battle, o);
  // BATTLE_START is dispatched once per unit: re-evaluated each time, since other kits add permanent ATK there.
  ensureGlobalHandler(battle, id("start"), EV.BATTLE_START, () => {
    const top = highestAtk(teamUnits(battle, o));
    if (top) placeFlower(battle, o, top);
  });
  // The flower is a status on its bearer: sealing Odokuro does not stop the share (a dead Odokuro shares nothing).
  if (!battle.bus.hasHandler(id("share"))) {
    battle.bus.register({ id: id("share"), ownerId: o.id, code: EV.DAMAGE, range: "ALL", priority: FIRST, passive: false,
      fn: (ctx: any) => shareDamage(battle, o, ctx) });
  }
  /** Damage instances that met an unspent ward (kernel DamageInput). */
  const warded = new WeakSet<object>();
  const isWarded = (v: Entity | undefined): boolean => !!v && v.teamId === o.teamId && v.hasStatus(WARD_ID);
  ensureGlobalHandler(battle, id("ward"), EV.BEFORE_DAMAGE, (ctx: any) => { if (isWarded(ctx?.input?.target)) warded.add(ctx.input); });
  ensureGlobalHandler(battle, id("ward-spent"), EV.AFTER_DAMAGE, (ctx: any) => {
    const v: Entity | undefined = ctx?.input?.target;
    if (!v || !warded.delete(ctx.input) || isWarded(v) || !v.alive || v.hpZero || !hasFlower(v)) return;
    onWardSpent(battle, o, v);
  });
  ensureGlobalHandler(battle, id("bearer-death"), EV.DEATH, (ctx: any) => {
    const v: Entity | undefined = ctx?.target;
    if (v?.dead && v.teamId === o.teamId) dropFlower(v);
  });
  ensureGlobalHandler(battle, id("rift-reset"), EV.TURN_START, (ctx: any) => { if (ctx?.actor?.id === o.id) setNote(o, N_RIFT, null); });
  registerOwnerHandler(battle, id("rift"), o.id, EV.TURN_END, (ctx: any) => enterRift(battle, o, ctx), "ALL");
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const flowerTeams = new Set<number>();
  for (const o of entities.filter(isOdokuro)) {
    registerOwnerHandler(battle, "betting:585:growth:" + o.id, o.id, EV.DEATH, (ctx: any) => onEnemyDeath(battle, o, ctx?.target), "ALL", { passive: false });
    if (flowerTeams.has(o.teamId)) {
      out.push({ entityId: o.id, mechanic: "黄泉战旗 only (花吻烈魂: tips_11, another Odokuro of the team runs it)" });
      continue;
    }
    flowerTeams.add(o.teamId);
    flowerDef(); wardDef();
    installFlower(battle, o);
    out.push({ entityId: o.id, mechanic: "血色之花 (50% share as HP loss, first lethal negated + Iron Wall, time rift at the bearer's turn end) · Iron Wall stores lost HP (50% cap) · 黄泉战旗 8% / 30% missing HP true damage · +35% base max HP per enemy death" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "585_02": { note: "花吻烈魂: an ally skill (the compiled one had no scope and hit an enemy); flower, Iron Wall and time rift are run by betting-gashadokuro585.ts", patch: { targeting: ["友方目标"], statusRefConditionOnly: [0, 1] } },
    "585_03": { note: "黄泉战旗: aimed at an enemy (compiled: himself, from 自身已损失生命); HP cost and the 2 true-damage hits are run by betting-gashadokuro585.ts damageHook", patch: { targeting: ["敌方目标"], damage: [{ ratio: 8, type: "TRUE", base: "atk" }] } },
  }),
  cost,
  damageHook,
  afterCast,
  ruleSkill,
  target,
  install,
};
