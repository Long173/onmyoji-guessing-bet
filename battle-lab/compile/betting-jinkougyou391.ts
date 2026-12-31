// compile/betting-jinkougyou391.ts — 寻香行 (SSR 391, Jinkougyou) at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 391_01..391_03 (+ upgrade lines), buffs 3912_1 心香 (Heart Incense) and 3913_1 缚魂香
// (Soul-Binding Incense), tips_11 唯一效果 / tips_15 维持 / tips_7 先机; data/kb/ai.json row 391 + duel note; vdlonmyoji hero/391
// (user-trusted): same text, its awakened line of 菩提愿 only concerns monsters. onmyojicltl.wordpress.com (page of 2025-09-06),
// the only text of 失神 (Daze): "[mark, debuff] the bearer that reaches the end of the action bar skips the turn and loses the
// mark"; its "-35% DEF at the first Daze", "realm of 4 turns" and "3 stacks" are struck out there, so they are not modelled.
// Before this module: 缚梦明香 did nothing and was never cast ("未开启明香境" does not compile); 菩提愿 always left an inert
// 1-turn 缚魂香 on every enemy; no stack, burst, DEF loss, Daze, DEF-gap bonus or +12%.
//   御香引 (391_01) · 125% ATK (L5).
//   缚梦明香 (391_02, 2 onibi (L4), one per side) · opens 明香境 for 3 of Jinkougyou's turns; L5: free cast at battle start. In it:
//        · after the turn of another non-summon ally: +1 心香; at 5 they are used up for 43% ATK indirect on every enemy;
//        · every enemy hit by one of the two attacks: 40% base chance (contested) of 1 缚魂香: base DEF -10% (L3) for the rest of the
//          battle, max 5 times; at 3 stacks they turn into 失神 (next turn skipped) and deal 231% ATK indirect;
//        · +1% damage dealt per 1% the enemy's DEF is below Jinkougyou's.
//   菩提愿 (391_03, 3 onibi) · 100% ATK indirect on every enemy, +12% per enemy fewer than at battle start (max 60%); cast in the realm:
//        it lasts 1 turn longer (L2).
// AI (user ruling 2026-12-31, KB row): 缚梦明香 only while the realm is closed, else 菩提愿; basic when short of onibi,
//        on an enemy below 20% HP or in Daze first (KB row, hand-written: its "或带有失神" does not compile).
// Readings (unverified — listed in the coverage note):
//   · 菩提愿 keeps extending the realm, so 缚梦明香 is rarely cast again (the duel note "3, 3, 2" is not followed).
//   · Realm turns are Jinkougyou's own real turns; opened in the own turn, that turn is not counted (engine convention).
//   · Only the two attacks are "攻击敌方时"; the 43% and 231% bursts leave no 缚魂香. Soul damage gets the DEF-gap bonus.
//   · The change into 失神 is not contested again (as 阎魔之目 of 385); a debuff-immune target gets no Daze, but the 231%.
//   · "基础防御" = the DEF panel the bearer started with (engine rate on DEF). 缚魂香 stacks have no duration and leave the realm.
//   · Daze stops a normal turn only (not an extra turn), and still works after Jinkougyou's death. The realm closes on that death.
//   · Active-skill effects: passive suppression does not stop them.
// Not modelled: "对怪物必定附加" (monsters only).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, findImmuneStatus } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  PERSIST, applyContested, bettingActive, ensureGlobalHandler, isSummonUnit, isVictim, markDef, registerOwnerHandler,
  setStackedStatus, skillById, stacksOn, targetableFoes,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const JINKOUGYOU = Object.freeze({
  basicRatio: 125, vowRatio: 100, realmTurns: 3, vowExtend: 1,
  heartCap: 5, heartRatio: 43, bindP: 0.4, bindCap: 3, bindRatio: 231, defLoss: -0.1, defLossCap: 5,
  perMissing: 0.12, missingMax: 0.6, aiLowHp: 0.2,
});
export const REALM_ID = "bet:391_realm", HEART_ID = "bet:3912_1", BIND_ID = "bet:3913_1";
export const LOSS_ID = "bet:391_def", DAZE_ID = "bet:391_daze", SKIP_ID = "bet:391_skip";
const BASIC_ID = "391_01", REALM_SKILL_ID = "391_02", VOW_ID = "391_03";
const REALM = "缚梦明香", HEART = "心香", BIND = "缚魂香", DAZE = "失神";

const realmDef = (): StatusDef => markDef({ id: REALM_ID, name: "明香境", category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  desc: "『缚梦明香』开启的明香境，维持3回合（施放『菩提愿』时增加1回合）。" }, StatusBook);
const heartDef = (): StatusDef => markDef({ id: HEART_ID, name: HEART, category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】累计5层时，消耗当前层数，对敌方群体造成攻击43%间接伤害。" }, StatusBook);
const bindDef = (): StatusDef => markDef({ id: BIND_ID, name: BIND, category: StatusCategory.DEBUFF_MARK,
  desc: "【减益、印记】累计3层时，消耗当前层数转化成失神并对敌方目标造成攻击231%间接伤害。" }, StatusBook);
const lossDef = (): StatusDef => markDef({ id: LOSS_ID, name: "缚魂香·防御降低", category: StatusCategory.DEBUFF_MARK,
  desc: "每次获得缚魂香时，永久降低10%基础防御，可叠加5层（L3）。" }, StatusBook);
export const dazeDef = (): StatusDef => markDef({ id: DAZE_ID, name: DAZE, category: StatusCategory.DEBUFF_MARK,
  desc: "【减益、印记】携带者到达行动条终点时，跳过该回合并移除此印记。" }, StatusBook);
const skipDef = (): StatusDef => markDef({ id: SKIP_ID, name: "失神·跳过回合", category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  preventsAction: true, desc: "失神：跳过本回合。" }, StatusBook);

export const isJinkougyou = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, BASIC_ID) && !!skillById(e, REALM_SKILL_ID);
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;
const shikigamiOf = (battle: any, teamId: number): Entity[] => (battle.teams[teamId].members as Entity[]).filter(m => !isSummonUnit(m));
/** 唯一效果: the one Jinkougyou of the side whose 缚梦明香 works. */
const activeOf = (battle: any, teamId: number): Entity | undefined => shikigamiOf(battle, teamId).find(m => m.alive && isJinkougyou(m));

export const heartOn = (k: Entity): number => stacksOn(k, HEART_ID, k.id);
export const bindOn = (v: Entity, k: Entity): number => stacksOn(v, BIND_ID, k.id);

const traceApply = (battle: any, src: Entity, dst: Entity, def: StatusDef, duration: number, skill: string): void =>
  battle.trace.push({ t: "STATUS_APPLY", src: src.id, dst: dst.id, status: def.id, name: def.name, category: def.category, duration, ref: def.id, known: true, skill });

// ───────────────────────── 明香境 ─────────────────────────

const realmStatus = (k: Entity) => k.statuses.find(s => s.def.id === REALM_ID);
export const realmLeft = (k: Entity): number => realmStatus(k)?.remaining ?? 0;
export const realmOn = (battle: any, k: Entity): boolean => k.alive && !!realmStatus(k) && activeOf(battle, k.teamId) === k;

function openRealm(battle: any, k: Entity): void {
  if (activeOf(battle, k.teamId) !== k) {
    battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: REALM, effect: "唯一效果：同侧已有生效的寻香行，明香境不开启" });
    return;
  }
  const turns = JINKOUGYOU.realmTurns + (inOwnTurn(battle, k) ? 1 : 0);
  k.addStatus(realmDef(), k.id, 1, turns, [], 1);
  traceApply(battle, k, k, realmDef(), turns, REALM);
}

function closeRealm(k: Entity): void {
  const st = realmStatus(k);
  if (st) k.expireStatus(st);
}

function extendRealm(battle: any, k: Entity): void {
  const st = realmStatus(k);
  if (!st || !realmOn(battle, k)) return;
  st.remaining += JINKOUGYOU.vowExtend;
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: REALM, effect: "施放菩提愿：明香境维持增加1回合", remaining: st.remaining });
}

// ───────────────────────── damage and marks ─────────────────────────

const hit = (battle: any, k: Entity, v: Entity, ratio: number, type: DamageType, lifesteal: any = null): Promise<any> =>
  battle.damage(k, v, k.prop("atk") * ratio / 100, type, 1, lifesteal);

/** One more 心香; the 5th uses them up for the burst. */
async function gainHeart(battle: any, k: Entity): Promise<void> {
  const n = setStackedStatus(k, heartDef(), heartOn(k) + 1, JINKOUGYOU.heartCap, k.id, []);
  battle.trace.push({ t: "STACKS", id: k.id, status: HEART_ID, name: HEART, stacks: n, skill: REALM, reason: "友方回合结束" });
  if (n < JINKOUGYOU.heartCap) return;
  setStackedStatus(k, heartDef(), 0, JINKOUGYOU.heartCap, k.id, []);
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: HEART, effect: "5层心香：对敌方群体造成攻击43%间接伤害" });
  await battle.withinResolution({ id: "HIT:" + HEART + "#1", type: "HIT" }, async () => {
    for (const v of targetableFoes(battle, k)) if (v.alive) await hit(battle, k, v, JINKOUGYOU.heartRatio, DamageType.INDIRECT);
  });
}

function daze(battle: any, k: Entity, v: Entity): void {
  if (v.hasStatus(DAZE_ID)) return;
  const def = dazeDef();
  const imm = findImmuneStatus(v, def, battle.policies?.immune?.debuffCoversControl ?? true);
  if (imm) {
    battle.trace.push({ t: "IMMUNE", src: k.id, dst: v.id, status: def.id, name: def.name, by: imm.def.id, kind: imm.kind, consumed: imm.consumed, ref: def.id, skill: BIND });
    return;
  }
  v.addStatus(def, k.id, 1, PERSIST, [], 1);
  traceApply(battle, k, v, def, PERSIST, BIND);
}

/** 40% of 1 缚魂香 on an attacked enemy: DEF loss, then 失神 and the 231% at 3 stacks. */
async function bind(battle: any, k: Entity, v: Entity): Promise<void> {
  if (!v.alive || v.teamId === k.teamId || !realmOn(battle, k)) return;
  if (!await applyContested(battle, k, v, bindDef(), JINKOUGYOU.bindP, PERSIST, [], { skill: REALM, ref: "buff_3913_1", cap: JINKOUGYOU.bindCap })) return;
  // The cap of 5 is the target's: stacks left by another Jinkougyou count too.
  const lost = v.statuses.filter(s => s.def.id === LOSS_ID).reduce((n, s) => n + s.stacks, 0);
  if (lost < JINKOUGYOU.defLossCap) setStackedStatus(v, lossDef(), stacksOn(v, LOSS_ID, k.id) + 1, JINKOUGYOU.defLossCap, k.id, [{ prop: "def", value: JINKOUGYOU.defLoss, mode: "ADD_RATE" }]);
  if (bindOn(v, k) < JINKOUGYOU.bindCap) return;
  setStackedStatus(v, bindDef(), 0, JINKOUGYOU.bindCap, k.id, []);
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: BIND, target: v.id, effect: "3层缚魂香：转化成失神并造成攻击231%间接伤害" });
  daze(battle, k, v);
  await battle.withinResolution({ id: "HIT:" + BIND + "#1", type: "HIT" }, () => hit(battle, k, v, JINKOUGYOU.bindRatio, DamageType.INDIRECT));
}

const ratioOf = (x: any, fallback: number): number => Number(x?.damage?.[0]?.ratioMax ?? x?.damage?.[0]?.ratio ?? fallback);

/** L5 of 菩提愿: 12% per enemy shikigami fewer than at battle start. */
function missingBonus(battle: any, k: Entity): number {
  const foes = shikigamiOf(battle, 1 - k.teamId);
  return Math.min(JINKOUGYOU.missingMax, JINKOUGYOU.perMissing * foes.filter(v => !v.alive).length);
}

async function attack(battle: any, k: Entity, x: any, victims: Entity[], ratio: number, type: DamageType, hurt: Entity[]): Promise<void> {
  hurt.push(...victims.filter(v => !hurt.includes(v)));
  await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, async () => {
    for (const v of victims) if (v.alive) await hit(battle, k, v, ratio, type, x.lifesteal ?? null);
  });
  for (const v of victims) if (k.alive) await bind(battle, k, v);
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || (x?.id !== BASIC_ID && x?.id !== VOW_ID)) return null;
  if (x.id === VOW_ID) {
    return {
      kind: "JINKOUGYOU391_VOW",
      run: (battle, k, hurt) => attack(battle, k, x, targetableFoes(battle, k),
        ratioOf(x, JINKOUGYOU.vowRatio) * (1 + missingBonus(battle, k)), DamageType.INDIRECT, hurt),
    };
  }
  return {
    kind: "JINKOUGYOU391_BASIC",
    run: async (battle, k, hurt, primary) => {
      const v = primary?.alive && isVictim(k, primary) ? primary : targetableFoes(battle, k)[0];
      if (v) await attack(battle, k, x, [v], ratioOf(x, JINKOUGYOU.basicRatio), DamageType.NORMAL, hurt);
    },
  };
}

function afterCast(battle: any, k: Entity, x: any): boolean {
  if (!bettingActive() || !isJinkougyou(k)) return false;
  if (x?.id === REALM_SKILL_ID) { openRealm(battle, k); return true; }
  if (x?.id !== VOW_ID) return false;
  extendRealm(battle, k);
  return true;
}

// ───────────────────────── AI ─────────────────────────

function ruleSkill(battle: any, k: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isJinkougyou(k)) return null;
  const basic = skillById(k, BASIC_ID), realm = skillById(k, REALM_SKILL_ID), vow = skillById(k, VOW_ID);
  const can = (sk: any): boolean => !!sk && (!(costOf(sk) > 0) || battle.teams[k.teamId].orbs.canPay(costOf(sk)));
  const isActive = activeOf(battle, k.teamId) === k;
  const isRealmDue = isActive && !realmOn(battle, k);
  if (isRealmDue && can(realm)) return { skill: realm, rule: "寻香行: 未开启明香境 → 缚梦明香 (KB AI)" };
  if (!isRealmDue && can(vow)) return { skill: vow, rule: "寻香行: 明香境中 → 菩提愿 (KB AI)" };
  return { skill: basic, rule: "寻香行: 鬼火不足 → 御香引" };
}

const hpRatio = (e: Entity): number => (e.maxHp > 0 ? e.hp / e.maxHp : 0);

/** KB row: an enemy below 20% HP or in Daze first; lowest HP ratio among them (else among all, as the compiled rules do). */
function target(k: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== BASIC_ID || !isJinkougyou(k)) return null;
  const foes = cands.filter(v => v.alive && v.teamId !== k.teamId);
  const first = foes.filter(v => hpRatio(v) < JINKOUGYOU.aiLowHp || v.hasStatus(DAZE_ID));
  const pool = first.length ? first : foes;
  if (!pool.length) return null;
  return { target: pool.reduce((a, b) => (hpRatio(b) < hpRatio(a) ? b : a)), rule: "寻香行: 御香引优先选择血量低于20%或带有失神的单位 (KB)" };
}

// ───────────────────────── installation ─────────────────────────

/** The bearer reached the end of the action bar: Daze goes and this turn is skipped. */
function skipDazed(battle: any, v: Entity): void {
  const st = v.statuses.find(s => s.def.id === DAZE_ID);
  if (!st || !v.expireStatus(st)) return;
  battle.trace.push({ t: "STATUS_EXPIRE", id: v.id, status: DAZE_ID, name: DAZE, reason: "TRIGGERED" });
  v.addStatus(skipDef(), st.sourceId, 1, 1, [], 1);
}

/** 明香境: +1% damage dealt per 1% the enemy's DEF is below Jinkougyou's. */
function defGapBonus(battle: any, k: Entity, ctx: any): void {
  const v: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (ctx?.input?.source !== k || !v || !res || v.teamId === k.teamId || !realmOn(battle, k)) return;
  const own = k.prop("def");
  if (own > 0) res.final *= 1 + Math.max(0, (own - v.prop("def")) / own);
}

function installUnit(battle: any, k: Entity): void {
  const reg = (key: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL"): void =>
    registerOwnerHandler(battle, "betting:391:" + key + ":" + k.id, k.id, code, fn, range, { passive: false });
  reg("upper-hand", EV.BATTLE_START, () => { if (activeOf(battle, k.teamId) === k) openRealm(battle, k); }, "SELF");
  reg("heart", EV.TURN_END, async (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (!a || a === k || a.teamId !== k.teamId || isSummonUnit(a) || !isRealTurn(ctx.type) || !realmOn(battle, k)) return;
    await gainHeart(battle, k);
  }, "ALL");
  reg("def-gap", EV.BEFORE_DAMAGE, ctx => defGapBonus(battle, k, ctx), "SELF");
}

function install(battle: any, entities: Entity[]): Installed {
  const units = bettingActive() ? entities.filter(isJinkougyou) : [];
  if (!units.length) return [];
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:391:daze", EV.TURN_START, (ctx: any) => {
    if (ctx?.actor?.alive && ctx.type === TurnType.NORMAL) skipDazed(battle, ctx.actor);
  });
  ensureGlobalHandler(battle, "betting:391:death", EV.DEATH, (ctx: any) => { if (ctx?.target && isJinkougyou(ctx.target)) closeRealm(ctx.target); });
  return units.map(k => {
    installUnit(battle, k);
    return { entityId: k.id, mechanic: "明香境 (one per side, opened at battle start, 3 own turns, +1 per 菩提愿): 心香 5 ⇒ 43% indirect on all · 缚魂香 40%: DEF -10% (max 5), 3 ⇒ 失神 + 231% · +1% damage per 1% DEF gap · 菩提愿 +12% per missing enemy" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [REALM_SKILL_ID]: { note: "缚梦明香: 明香境, 心香 and 缚魂香 run in betting-jinkougyou391.ts", patch: { statusRefConditionOnly: [0, 1] } },
    [VOW_ID]: { note: "菩提愿: the certain 缚魂香 is for monsters only; the 40% one runs in betting-jinkougyou391.ts", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  target,
  install,
};
