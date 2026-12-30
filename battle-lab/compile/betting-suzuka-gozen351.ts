// compile/betting-suzuka-gozen351.ts — 铃鹿御前 (SSR 351, Global "Suzuka Gozen") at max skill level. MAX (betting) mode only.
// Not to be confused with 龙吟铃鹿御前 568 (betting-draconic-suzuka568.ts).
//
// Sources: data/kb/shikigami.full.json 351_01..351_03 (+ upgrade lines), buff_3512_1 义理之心; vdlonmyoji hero 351 (awakened
// 麓魂·极: "为友方全体附加麓障，持续1回合", missing in the KB); kamigame.jp page of 鈴鹿御前 (read 2026-12-24) for 麓障, whose
// text exists in neither: "[バフ、印]被ダメージが60%ダウンする。1回の攻撃で吸収するダメージは自身攻撃力の40%まで。攻撃を1回受けると
// 解除する"; KB AI row 351; duiyi.json ("敌方无生命低于20%者二技能目标随机").
// Before this module 麓魂·极 only dealt its damage and attached an inert 义理之心; the onibi stacks of 万羽浪行 did not exist.
//   逐影 (351_01)     · 125% ATK (L5), compiled, kept.
//   麓魂·极 (351_02, 2 onibi) · 211% ATK (compiled), then (afterCast):
//        义理之心 until her next turn starts: shield of 115% ATK that takes 5 attacks at most, +50% effect RES (L3), +100% crit
//        RES (L4), enemy skills cannot pick another target of her side. Shield gone = state gone.
//        L5: the attacked shikigami gets a new turn at once; when able to act it must use its normal attack on her.
//        麓障 on every ally (awakened, herself included), 1 bearer turn: damage taken -60%, at most 40% of Suzuka's ATK
//        cut per attack; removed after 1 attack.
//        L2: every ally +10% action bar.
//   万羽浪行 (351_03, 4 onibi) · 5 x 53% ATK on every enemy, 10% lifesteal, compiled, kept.
//        L5: each onibi spent by her side = +2% ATK and DEF, 50 stacks at most (whole battle).
//   AI  · KB skill rows compiled, kept: 万羽浪行 when affordable, else 麓魂·极, else 逐影. 麓魂·极 target (hand-written): lowest HP
//        below 20%, else a random enemy (duel note).
// Readings (unverified — listed in the coverage note):
//   · One hit = one attack (万羽浪行 itself "攻击敌方全体5次"), for both the 5 attacks of the shield and 麓障. Indirect damage and
//     status ticks are no attacks: 麓障 reduces them without being used up.
//   · "自身攻撃力" of 麓障 = Suzuka's current ATK, not the bearer's (user ruling 2026-12-30).
//   · 义理之心 redirects target picks only: all-enemy skills, random hits, counters and assists are unchanged.
//   · The new turn is played right after her current turn (engine queue). If she is gone by then the enemy acts freely.
//   · The onibi stacks are an upgrade of an active skill: passive suppression does not stop them; onibi spent while she is
//     defeated do not count. The onibi of a cast count after that cast (engine event order), not for its own damage.
// Not modelled: "对怪物无效" (PvE).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import { grantExtraTurn } from "../kernel/extra-turn.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus, stacksOn,
  entityById, shiftBar, noteValue, setNote, untargetableInBetting, PERSIST, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";

export const SUZUKA = Object.freeze({
  shieldAtk: 1.15, shieldAttacks: 5, heartRes: 0.5, heartCritRes: 1, allyBar: 0.1,
  wardCut: 0.6, wardAtkCap: 0.4, wardTurns: 1,
  onibiAtk: 0.02, onibiDef: 0.02, onibiCap: 50, aiLowHp: 0.2,
});
/** Own id: the KB def 3512_1 has a source-turn duration, this one ends by its own rules. */
export const HEART_ID = "bet:3512_1", WARD_ID = "bet:3512_ward", ONIBI_ID = "bet:351_onibi";
const SHIELD_TAG = "bet351heart";
const SKILL2 = "麓魂·极";
/** Notes on the attacked enemy: id of the Suzuka it must attack (granted / running new turn). */
const N_PENDING = "bet351:duel:", N_ACTIVE = "bet351:duelNow:";

const heartDef = () => markDef({ id: HEART_ID, name: "义理之心", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "【增益、印记】唯一效果。获得可吸收攻击115%伤害的护盾，期间敌方技能无法选择自身以外的友方目标；护盾最多承受5次攻击；护盾被击破时此状态提前解除。" }, StatusBook);
const wardDef = () => markDef({ id: WARD_ID, name: "麓障", category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  desc: "【增益、印记】受到的伤害降低60%，单次攻击最多抵挡铃鹿御前攻击40%的伤害；受到1次攻击后解除。" }, StatusBook);
const onibiDef = () => markDef({ id: ONIBI_ID, name: "万羽浪行·鬼火", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "友方全体每消耗1点鬼火，自身增加2%攻击和防御，上限50层。" }, StatusBook);

export const isSuzuka351 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "351_02") && !!skillById(e, "351_03");
export const heartOf = (e: Entity): any => e.statuses.find(s => s.def.id === HEART_ID) ?? null;
export const heartShieldOf = (e: Entity): any =>
  ((e.shields ?? []) as any[]).find(s => !s.broken && String(s.id).startsWith("sh_" + SHIELD_TAG)) ?? null;

// ───────────────────────── 义理之心 ─────────────────────────

export function endHeart(battle: any, o: Entity, reason: string): void {
  const sh = heartShieldOf(o);
  if (sh) {
    sh.broken = true;
    battle.trace.push({ t: "SHIELD_EXPIRE", id: o.id, shield: sh.id, remaining: GameMath.display(sh.value) });
  }
  const st = heartOf(o);
  if (!st || !o.expireStatus(st)) return;
  battle.trace.push({ t: "STATUS_EXPIRE", id: o.id, status: HEART_ID, name: "义理之心", reason });
  battle.queueEvent(EV.STATUS_EXPIRE, { battle, entity: o, status: HEART_ID, name: "义理之心", reason }, o.id, o.teamId);
}

function enterHeart(battle: any, o: Entity): void {
  endHeart(battle, o, "REFRESH");
  o.addStatus(heartDef(), o.id, 1, PERSIST, [
    { prop: "efr", value: SUZUKA.heartRes, mode: "FIXED" }, { prop: "critRes", value: SUZUKA.heartCritRes, mode: "FIXED" },
  ], 1);
  const value = o.prop("atk") * SUZUKA.shieldAtk;
  const sh: any = o.addShield({ value, sourceId: o.id, dispellable: false, tag: SHIELD_TAG });
  sh.attacksLeft = SUZUKA.shieldAttacks;
  sh.countedAt = 0;
  battle.trace.push({ t: "STATUS_APPLY", src: o.id, dst: o.id, status: HEART_ID, name: "义理之心", category: StatusCategory.BUFF_MARK, skill: SKILL2 });
  battle.trace.push({ t: "SHIELD_APPLY", src: o.id, dst: o.id, value: GameMath.display(value), base: "atk", ratio: SUZUKA.shieldAtk * 100, skill: SKILL2 });
}

/** A direct hit of a skill, as opposed to indirect damage and status ticks. */
const isAttack = (input: any): boolean =>
  input?.type === DamageType.NORMAL && !String(input?.skillTag ?? "").startsWith(STATUS_TICK_TAG);

/** After each damage on her: counts the attacks the shield took, ends the state with the shield. */
function settleHeart(battle: any, o: Entity, input: any): void {
  if (!heartOf(o)) return;
  const sh = heartShieldOf(o);
  if (!sh) { endHeart(battle, o, "SHIELD_BROKEN"); return; }
  const absorbed = sh.consumed > sh.countedAt;
  sh.countedAt = sh.consumed;
  if (!absorbed || !isAttack(input)) return;
  sh.attacksLeft--;
  if (sh.attacksLeft <= 0) endHeart(battle, o, "SHIELD_ATTACKS_USED");
}

/** The living, targetable unit of the other side that carries 义理之心. */
const heartHolder = (battle: any, attacker: Entity): Entity | null =>
  ((battle.teams[1 - attacker.teamId]?.members ?? []) as Entity[]).find(v => v.alive && !!heartOf(v) && !untargetableInBetting(v)) ?? null;

const wrapped = new WeakSet<object>();
/** Target picks of `actor`'s skills land on the 义理之心 bearer (re-checked: some kits ignore the candidate list). */
function lockPicks(actor: Entity | undefined): void {
  for (const sk of (actor?.skills ?? []) as any[]) {
    if (!sk?.pickTarget || wrapped.has(sk)) continue;
    const pick = sk.pickTarget;
    sk.pickTarget = (battle: any, self: Entity, enemies: Entity[]) => {
      const holder = bettingActive() ? heartHolder(battle, self) : null;
      if (!holder) return pick(battle, self, enemies);
      const chosen = pick(battle, self, [holder]);
      return chosen && chosen.teamId === holder.teamId ? holder : chosen;
    };
    wrapped.add(sk);
  }
}

// ───────────────────────── L5: new turn, forced normal attack ─────────────────────────

function onTurnStart(battle: any, ctx: any): void {
  const a: Entity | undefined = ctx?.actor;
  if (!a) return;
  if (heartOf(a)) endHeart(battle, a, "OWN_TURN_START");
  const owner = noteValue(a, N_PENDING);
  if (owner === null || ctx.type !== "NEW_TURN") return;
  setNote(a, N_PENDING, null);
  setNote(a, N_ACTIVE, owner);
}

function forceDuel(battle: any, ctx: any): void {
  const a: Entity | undefined = ctx?.actor;
  const id = a ? noteValue(a, N_ACTIVE) : null;
  if (!a || id === null || !inOwnTurn(battle, a)) return;
  setNote(a, N_ACTIVE, null);
  const o = entityById(battle, Number(id));
  const basic = a.skills.find((s: any) => Number(s.cost) === 0);
  if (!o?.alive || untargetableInBetting(o) || !basic || isActionPrevented(a.statusDefs())) return;
  ctx.skill = basic;
  ctx.target = o;
  battle.trace.push({ t: "SKILL_FORCED", actor: a.id, by: HEART_ID, reason: "义理之心", skill: basic.name, target: o.id });
}

// ───────────────────────── 麓障 ─────────────────────────

const wardOf = (e: Entity | undefined): any => e?.statuses.find(s => s.def.id === WARD_ID) ?? null;

/** Damage kept by 麓障 (at most 40% of Suzuka's ATK is cut). */
export const wardedDamage = (damage: number, suzukaAtk: number): number =>
  damage - Math.min(damage * SUZUKA.wardCut, suzukaAtk * SUZUKA.wardAtkCap);

function cutByWard(battle: any, ctx: any): void {
  const v: Entity | undefined = ctx?.input?.target;
  if (!v?.alive || ctx.cancelled || ctx.result.ignoresModifiers || !(ctx.result.final > 0)) return;
  const ward = wardOf(v);
  const suzuka = ward ? entityById(battle, ward.sourceId) : null;
  if (suzuka) ctx.result.final = wardedDamage(ctx.result.final, suzuka.prop("atk"));
}

function useWard(battle: any, ctx: any): void {
  const v: Entity | undefined = ctx?.input?.target;
  const st = wardOf(v);
  if (!v || !st || !isAttack(ctx.input) || !v.expireStatus(st)) return;
  battle.trace.push({ t: "STATUS_EXPIRE", id: v.id, status: WARD_ID, name: "麓障", reason: "ATTACKED" });
  battle.queueEvent(EV.STATUS_EXPIRE, { battle, entity: v, status: WARD_ID, name: "麓障", reason: "ATTACKED" }, v.id, v.teamId);
}

// ───────────────────────── hooks ─────────────────────────

function afterCast(battle: any, o: Entity, x: any, target?: Entity): boolean {
  if (!bettingActive() || x?.id !== "351_02" || !isSuzuka351(o)) return false;
  if (!o.alive) return true;
  enterHeart(battle, o);
  if (target?.alive && target.teamId !== o.teamId && !isSummonUnit(target)) {
    setNote(target, N_PENDING, o.id);
    grantExtraTurn(battle, target, SKILL2);
  }
  for (const m of battle.teams[o.teamId].aliveAll() as Entity[]) {
    const turns = SUZUKA.wardTurns + (inOwnTurn(battle, m) ? 1 : 0);
    m.addStatus(wardDef(), o.id, 1, turns, [], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: o.id, dst: m.id, status: WARD_ID, name: "麓障", category: StatusCategory.BUFF_MARK, duration: turns, skill: SKILL2 });
    shiftBar(battle, m, SUZUKA.allyBar, SKILL2);
  }
  return true;
}

export const onibiStacksOf = (o: Entity): number => stacksOn(o, ONIBI_ID, o.id);

function onOnibiSpent(battle: any, o: Entity, ctx: any): void {
  const n = Number(ctx?.amount ?? 0);
  const before = onibiStacksOf(o);
  if (ctx?.team !== o.teamId || !(n > 0) || before >= SUZUKA.onibiCap) return;
  const stacks = setStackedStatus(o, onibiDef(), before + n, SUZUKA.onibiCap, o.id, [
    { prop: "atk", value: SUZUKA.onibiAtk, mode: "ADD_RATE" }, { prop: "def", value: SUZUKA.onibiDef, mode: "ADD_RATE" },
  ]);
  battle.trace.push({ t: "STACKS", id: o.id, status: ONIBI_ID, name: "万羽浪行·鬼火", stacks, reason: "友方消耗鬼火" });
}

/** Battle of each installed Suzuka (the target hook has no battle argument). */
const BATTLE_OF = new WeakMap<Entity, any>();
const hpRatio = (e: Entity): number => e.hp / e.maxHp;

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "351_02" || !isSuzuka351(self)) return null;
  const battle = BATTLE_OF.get(self);
  const pool = cands.filter(v => v.alive && v.teamId !== self.teamId);
  if (!battle || !pool.length) return null;
  const low = pool.filter(v => hpRatio(v) < SUZUKA.aiLowHp);
  if (low.length) return { target: low.reduce((a, b) => (hpRatio(b) < hpRatio(a) ? b : a)), rule: "铃鹿御前: 优先选择血量低于20%的单位 (KB AI)" };
  battle.rng.expect("suzuka351_target");
  return { target: battle.rng.pick(pool) ?? pool[0], rule: "铃鹿御前: 无生命低于20%的敌方 → 随机敌方 (duel note)" };
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isSuzuka351);
  if (!units.length) return out;
  installTurnTracker(battle);
  // Rules of an active skill: global handlers, the ally wards outlive her.
  ensureGlobalHandler(battle, "betting:351:turn-start", EV.TURN_START, ctx => onTurnStart(battle, ctx));
  ensureGlobalHandler(battle, "betting:351:select", EV.SKILL_SELECT, ctx => { lockPicks(ctx?.actor); forceDuel(battle, ctx); });
  ensureGlobalHandler(battle, "betting:351:ward-cut", EV.BEFORE_DAMAGE, ctx => cutByWard(battle, ctx));
  ensureGlobalHandler(battle, "betting:351:after-damage", EV.AFTER_DAMAGE, ctx => {
    useWard(battle, ctx);
    if (ctx?.input?.target) settleHeart(battle, ctx.input.target, ctx.input);
  });
  for (const o of units) {
    BATTLE_OF.set(o, battle);
    registerOwnerHandler(battle, "betting:351:onibi:" + o.id, o.id, EV.ORB_COST, ctx => onOnibiSpent(battle, o, ctx), "ALL", { passive: false });
    ensureGlobalHandler(battle, "betting:351:death:" + o.id, EV.DEATH, ctx => { if (ctx?.target?.id === o.id) endHeart(battle, o, "DEATH"); });
    out.push({ entityId: o.id, mechanic: "麓魂·极: Heart of Duty (115% ATK shield / 5 attacks, +50% effect RES, +100% crit RES, enemy picks locked on her, until her next turn), target gets a new turn with a forced basic on her, 麓障 on all allies (-60% damage, max 40% ATK, 1 attack), +10% ally bar · +2% ATK / DEF per ally onibi spent (max 50)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "351_02": { note: "麓魂·极: 义理之心 (shield, RES, target lock, new turn), 麓障 and the ally bar run in betting-suzuka-gozen351.ts (inert 3512_1 slot removed)", patch: { statusRefConditionOnly: [0] } },
  }),
  afterCast, target, install,
};
