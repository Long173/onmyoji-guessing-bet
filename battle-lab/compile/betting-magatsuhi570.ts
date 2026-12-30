// compile/betting-magatsuhi570.ts — 祸津神 (SSR 570, Global "Magatsuhi") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 570_01..570_03 (+ upgrade lines); buffs 5702_1 咒纱 (Curse Veil), 5703_1 咒蚀 (Curse
// Corrosion); tips_15 / 18 / 20 / 21; data/kb/ai.json row 570; data/kb/en-text.json. vdlonmyoji hero/570 has the same skill
// text (no awakened line). The duel note only holds win rate and panels.
// Before this module: the Veils were inert, 祷言 gave an endless dispellable shield, 祸咒 was castable from turn 1 and dealt
// 20% of her ATK (not max HP); no unlock, Corrosion, HP loss or L2-L5 rule; the KB row "解锁前" did not resolve.
//   低语 (570_01) · 125% ATK (L5, compiled, kept).
//   祷言 (570_02, 2 onibi) · 7 Curse Veils at battle start. Cast: -1 Veil and a shield of 10% of her max HP on an ally; in her
//        own turn -2 Veils and 20%. Undispellable, 2 bearer turns. L3: every ally +40% damage for 2 bearer turns.
//        Veil: single-target damage on her => -1 Veil and 45% of it as true damage to every enemy (no souls / passives).
//        L2: above 3 Veils immune to control and banishment. L4: with a Veil, shielded allies +27% crit damage.
//        L5: a non-summon ally takes a hit above 10% of its max HP => free cast on it at once (once per action).
//        Last Veil gone: +100% effect RES, +50% bar, 25% max HP recovered, 祸咒 unlocked.
//   祸咒 (570_03, 3 onibi, locked until then) · 20% (L4) of her max HP to every enemy, Corrosion on the target, then every unit
//        loses 10% of its max HP (at most 900% of her initial ATK). Corrosion: damage and HP loss of hers is dealt to the
//        bearer as true damage (no souls / passives). L5: attacked by an enemy => after that action a free cast at half the
//        damage ratio on the attacker, enemy souls / passives not triggered, once until her next turn start.
//   AI (hand-written, KB rows): locked => 祷言 on the ally with the lowest HP value (herself included); unlocked => 祸咒 (KB
//        target rule); onibi short => basic.
// Readings (unverified — listed in the coverage note):
//   · The L5 free 祷言 needs a Veil: it stops once the last one is gone (user ruling 2026-12-24).
//   · The 10% HP loss of 祸咒 can kill any unit, allies and herself included (user ruling 2026-12-24); a unit that cannot die
//     by a status keeps 1 HP. Summons lose HP too. All losses land first, then the deaths are resolved, enemies first.
//   · "单体伤害" = the running hit is not an all-enemy hit (as Komatsumaru): every hit of a multi-hit attack costs a Veil.
//   · Damage amounts include the part absorbed by shields. A lethal hit triggers nothing.
//   · 祸咒: her own 10% loss comes after the Corrosion, so it also hits the bearer.
//   · Corrosion (维持 = her turns) lasts to the end of her next turn; it can be resisted.
//   · One 祷言 shield per bearer: a new one keeps the larger value and restarts the duration.
//   · The L5 reactions need her uncontrolled and are sealed by passive suppression; the Veil and Corrosion marks are not.
// Not modelled: tips_11 uniqueness (one copy per lineup).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureShieldTicker, grantTimedShield, setStackedStatus,
  stacksOn, shiftBar, controlsOn, noteValue, setNote, targetableFoes, foeUnits, applyContested, withEnemiesSuppressed,
  untargetableInBetting, STATUS_TICK_TAG, PERSIST, isVictim
} from "./betting-shared.ts";
import { currentHit, inOwnTurn, installTurnTracker, isAoeHit } from "./betting-scope.ts";

export const MAGATSUHI = Object.freeze({
  veils: 7, castVeils: 1, ownTurnVeils: 2, shield: 0.1, ownTurnShield: 0.2, shieldTurns: 2,
  reflect: 0.45, immuneAbove: 3, teamDamage: 0.4, teamTurns: 2, critDamage: 0.27, bigHit: 0.1,
  goneRes: 1, goneBar: 0.5, unlockHeal: 0.25,
  curse: 0.2, counterFactor: 0.5, corrosionTurns: 1, hpLoss: 0.1, hpLossCapAtk: 9,
});
export const VEIL_ID = "bet:5702_1", CORROSION_ID = "bet:5703_1", WARD_ID = "bet:570_ward", RES_ID = "bet:570_res", FURY_ID = "bet:570_fury";
export const SHIELD_TAG = "bet570prayer";
const PRAYER = "祷言", CURSE = "祸咒", VEIL = "咒纱", CORROSION = "咒蚀";
const N_UNLOCKED = "bet:570:unlocked:", N_COUNTERED = "bet:570:countered:";
/** Damage dealt by the marks: true damage that triggers no passive, so no Veil / Corrosion answers it. */
const MARK_TAG = "bet570:";
const TURN_NODES: ReadonlySet<string> = new Set(["TURN", TurnType.PSEUDO_TURN, TurnType.ACTION_ONLY]);

const veilDef = () => markDef({ id: VEIL_ID, name: VEIL, category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】上限7层；自身受到单体伤害时，减少1层对全体敌方造成此伤害45%的真实伤害。层数归零后，效果抵抗提升100%并提升50%行动条。" }, StatusBook);
const wardDef = () => markDef({ id: WARD_ID, name: "祷言·免控", category: StatusCategory.BUFF_MARK, immuneTo: ["CONTROL", "BANISH"],
  desc: "咒纱高于3层：免疫控制效果与放逐。" }, StatusBook);
const resDef = () => markDef({ id: RES_ID, name: "咒纱归零", category: StatusCategory.BUFF_MARK, desc: "咒纱层数归零：效果抵抗提升100%。" }, StatusBook);
const furyDef = () => markDef({ id: FURY_ID, name: "祷言·增伤", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "祷言施放时：友方全体伤害提升40%，持续2回合。" }, StatusBook);
const corrosionDef = () => markDef({ id: CORROSION_ID, name: CORROSION, category: StatusCategory.DEBUFF_MARK, durationPolicy: "SOURCE_TURN",
  dispellable: true, removable: true, desc: "【减益、印记】每当祸津神受到伤害与失去生命时，携带者受到等量真实伤害。" }, StatusBook);

export const isMagatsuhi = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "570_02") && !!skillById(e, "570_03");
export const veilsOf = (m: Entity): number => stacksOn(m, VEIL_ID, m.id);
export const isUnlocked = (m: Entity): boolean => noteValue(m, N_UNLOCKED) !== null;
const hasShield = (e: Entity): boolean => (e.shields ?? []).some(s => !s.broken && s.value > 0);
const isMarkDamage = (ctx: any): boolean => String(ctx?.input?.skillTag ?? "").startsWith(MARK_TAG);
const damageTaken = (ctx: any): number => Number(ctx?.result?.applied ?? 0) + Number(ctx?.result?.absorbed ?? 0);
const bearerTurns = (battle: any, e: Entity, n: number): number => (inOwnTurn(battle, e) ? n + 1 : n);

/** Runs `fn` with the souls and passives of every unit silenced ("不触发敌我双方的御魂与被动"). */
async function withAllSuppressed(battle: any, fn: () => Promise<void>): Promise<void> {
  const bus = battle.bus, prev = bus.suppressProvider;
  bus.suppressProvider = (id: number) => (id === 0 ? prev?.(id) ?? { passive: false, soul: false } : { passive: true, soul: true });
  try { await fn(); } finally { bus.suppressProvider = prev; }
}

async function markDamage(battle: any, m: Entity, targets: Entity[], amount: number, name: string): Promise<void> {
  if (!(amount > 0)) return;
  await withAllSuppressed(battle, () => battle.withinResolution({ id: "SKILL:" + name, type: "SKILL" }, async () => {
    for (const v of targets) {
      if (v.alive) await dealDamage(battle, { source: m, target: v, base: amount, rate: 1, type: DamageType.TRUE, skillTag: MARK_TAG + name, noSoul: true });
    }
  }));
}

// ───────────────────────── Curse Veil ─────────────────────────

async function setVeils(battle: any, m: Entity, n: number, reason: string): Promise<void> {
  const before = veilsOf(m);
  const now = setStackedStatus(m, veilDef(), n, MAGATSUHI.veils, m.id, []);
  setStackedStatus(m, wardDef(), now > MAGATSUHI.immuneAbove ? 1 : 0, 1, m.id, []);
  battle.trace.push({ t: "STACKS", id: m.id, status: VEIL_ID, name: VEIL, stacks: now, skill: PRAYER, reason });
  if (before > 0 && now === 0) await unlock(battle, m);
}

/** The last Veil is gone: +100% RES, 祸咒 unlocked with 25% max HP recovered, +50% bar. */
async function unlock(battle: any, m: Entity): Promise<void> {
  setNote(m, N_UNLOCKED, 1);
  setStackedStatus(m, resDef(), 1, 1, m.id, [{ prop: "efr", value: MAGATSUHI.goneRes, mode: "FIXED" }]);
  battle.trace.push({ t: "PASSIVE_PROC", actor: m.id, skill: CURSE, target: m.id, effect: "咒纱归零：解锁祸咒，恢复25%生命，效果抵抗+100%，行动条+50%" });
  await battle.heal(m, m, m.maxHp * MAGATSUHI.unlockHeal, { recover: true });
  shiftBar(battle, m, MAGATSUHI.goneBar, VEIL);
}

async function onHerDamage(battle: any, m: Entity, ctx: any): Promise<void> {
  const src: Entity | undefined = ctx?.input?.source, taken = damageTaken(ctx);
  if (ctx?.input?.target?.id !== m.id || m.hpZero || !(taken > 0) || isMarkDamage(ctx)) return;
  const isSingle = !src || !isAoeHit(battle, src);
  await corrode(battle, m, taken);
  if (!isSingle || veilsOf(m) <= 0) return;
  await setVeils(battle, m, veilsOf(m) - 1, "受到单体伤害");
  await markDamage(battle, m, targetableFoes(battle, m), taken * MAGATSUHI.reflect, VEIL);
}

/** L4: crit damage +27% for a shielded ally while a Veil exists. */
function boostCrit(m: Entity, ctx: any): void {
  const res = ctx?.result, src: Entity | undefined = ctx?.input?.source;
  if (!res?.isCrit || !(res.critMultiplier > 0) || src?.teamId !== m.teamId || veilsOf(m) <= 0 || !hasShield(src)) return;
  const next = res.critMultiplier + MAGATSUHI.critDamage, k = next / res.critMultiplier;
  res.final *= k;
  res.raw *= k;
  res.critMultiplier = next;
}

// ───────────────────────── 祷言 Prayer ─────────────────────────

/** One Prayer shield per bearer and caster: the larger value stays, the duration restarts. */
function shieldAlly(battle: any, m: Entity, a: Entity, ratio: number): void {
  const value = m.maxHp * ratio, turns = bearerTurns(battle, a, MAGATSUHI.shieldTurns);
  const old: any = (a.shields ?? []).find(s => !s.broken && s.sourceId === m.id && String(s.id).includes(SHIELD_TAG));
  if (!old) {
    grantTimedShield(battle, m, a, value, turns, { tag: SHIELD_TAG, skill: PRAYER, reason: "祷言", base: "maxHp", ratio: ratio * 100, dispellable: false });
    return;
  }
  old.value = Math.max(old.value, value);
  old.ttl = Math.max(Number(old.ttl ?? 0), turns);
  battle.trace.push({ t: "SHIELD_REFRESH", src: m.id, dst: a.id, shield: old.id, kept: GameMath.display(old.value), offered: GameMath.display(value), skill: PRAYER, duration: old.ttl });
}

async function prayer(battle: any, m: Entity, target?: Entity): Promise<void> {
  const own = inOwnTurn(battle, m);
  const a = target?.alive && target.teamId === m.teamId ? target : m;
  shieldAlly(battle, m, a, own ? MAGATSUHI.ownTurnShield : MAGATSUHI.shield);
  for (const u of battle.teams[m.teamId].aliveAll() as Entity[]) {
    const turns = bearerTurns(battle, u, MAGATSUHI.teamTurns);
    setStackedStatus(u, furyDef(), 1, 1, m.id, [{ prop: "dmgDealtB", value: MAGATSUHI.teamDamage, mode: "FIXED" }], turns);
    battle.trace.push({ t: "STATUS_APPLY", src: m.id, dst: u.id, status: FURY_ID, name: "祷言·增伤", category: StatusCategory.BUFF_STATE, duration: turns, known: true, skill: PRAYER });
  }
  if (veilsOf(m) > 0) await setVeils(battle, m, veilsOf(m) - (own ? MAGATSUHI.ownTurnVeils : MAGATSUHI.castVeils), own ? "自身回合内施放" : "施放");
}

/** Id of the innermost running action (a counter nested in a turn is its own action). */
function actionKey(battle: any): string {
  const cur = battle.bus.currentEvent;
  const node = cur === null ? undefined : (battle.bus.ancestry(cur) as any[]).filter(n => TURN_NODES.has(n.code)).at(-1);
  return battle.turn + ":" + (node?.seq ?? "none");
}

/** L5: a non-summon ally took a hit above 10% of its max HP => free 祷言 on it at once. */
async function onAllyDamage(battle: any, m: Entity, ctx: any, answered: { action: string | null }): Promise<void> {
  const a: Entity | undefined = ctx?.input?.target;
  if (!a || a.teamId !== m.teamId || isSummonUnit(a) || !a.alive || a.hpZero || m.hpZero) return;
  if (veilsOf(m) <= 0 || isMarkDamage(ctx) || !(damageTaken(ctx) > a.maxHp * MAGATSUHI.bigHit) || controlsOn(m).length) return;
  const key = actionKey(battle), sk = skillById(m, "570_02");
  if (answered.action === key || !sk) return;
  answered.action = key;
  battle.trace.push({ t: "SUBCAST", actor: m.id, ref: "570_02", skill: PRAYER, target: a.id, clause: "友方受到超过最大生命10%的伤害时，立即无消耗对其施放（每次行动限1次）" });
  await battle.withinResolution({ id: "SKILL:" + PRAYER, type: "SKILL" }, () => sk.execute(battle, m, a, undefined, { free: true }));
}

// ───────────────────────── 祸咒 Curse of Calamity ─────────────────────────

/** Curse Corrosion: the bearer takes what she took / lost. */
async function corrode(battle: any, m: Entity, amount: number): Promise<void> {
  const bearers = foeUnits(battle, m).filter(v => v.statuses.some(s => s.def.id === CORROSION_ID && s.sourceId === m.id));
  if (bearers.length) await markDamage(battle, m, bearers, amount, CORROSION);
}

/** Read-only check: kernel findPreventLethal uses up a layer. */
const cannotDie = (u: Entity): boolean => u.statuses.some(s => !!s.def.preventsLethal);

/** Every unit loses 10% of its max HP (cap 900% of her initial ATK); the loss can kill. */
async function drainAll(battle: any, m: Entity): Promise<void> {
  const cap = Number(m.base.atk) * MAGATSUHI.hpLossCapAtk;
  const units = [...targetableFoes(battle, m), ...(battle.teams[m.teamId].aliveAll() as Entity[])].filter(u => u.alive && !u.hpZero);
  for (const u of units) {
    const loss = Math.min(u.maxHp * MAGATSUHI.hpLoss, cap, cannotDie(u) ? u.hp - 1 : u.hp);
    if (loss > 0) battle.lose(u, loss);
  }
  for (const u of units) if (u.hpZero && !u.dead) await battle.resolveLethal(u, m.id);
}

/** Units whose running 祸咒 is the L5 counter (half damage ratio). */
const countering = new WeakSet<Entity>();

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "570_03") return null;
  return {
    kind: "MAGATSUHI570_CURSE",
    run: async (battle, m, hurt, primary) => {
      const foes = targetableFoes(battle, m);
      const target = primary?.alive && isVictim(m, primary) ? primary : foes[0];
      if (!target) return;
      const ratio = MAGATSUHI.curse * (countering.has(m) ? MAGATSUHI.counterFactor : 1);
      await battle.withinResolution({ id: "HIT:" + CURSE + "#1", type: "HIT" }, async () => {
        for (const v of [target, ...foes.filter(f => f.id !== target.id)]) {
          if (!v.alive) continue;
          if (!hurt.includes(v)) hurt.push(v);
          await battle.damage(m, v, m.maxHp * ratio, DamageType.NORMAL, 1, null);
        }
      });
      await applyContested(battle, m, target, corrosionDef(), null, bearerTurns(battle, m, MAGATSUHI.corrosionTurns), [], { skill: CURSE, ref: "5703_1" });
      await drainAll(battle, m);
    },
  };
}

/** Enemy whose skill hit her in the running action, or null. */
function attackerOf(battle: any, m: Entity, ctx: any): Entity | null {
  const src: Entity | undefined = ctx?.input?.source;
  if (ctx?.input?.target?.id !== m.id || !src || src.teamId === m.teamId || untargetableInBetting(src) || isMarkDamage(ctx)) return null;
  if (String(ctx.input.skillTag ?? "").startsWith(STATUS_TICK_TAG) || !currentHit(battle).skill) return null;
  return damageTaken(ctx) > 0 ? src : null;
}

/** L5: after the enemy action that hit her, a free half-ratio 祸咒 on the attacker (once until her turn start). */
async function counterCurse(battle: any, m: Entity, v: Entity): Promise<void> {
  const sk = skillById(m, "570_03");
  if (!sk || !isUnlocked(m) || noteValue(m, N_COUNTERED) !== null || !v.alive || controlsOn(m).length) return;
  setNote(m, N_COUNTERED, 1);
  battle.trace.push({ t: "COUNTER", actor: m.id, target: v.id, skill: CURSE, turn: battle.turn, reason: "受到敌方攻击" });
  countering.add(m);
  try {
    await withEnemiesSuppressed(battle, m, { soul: true, passive: true }, () => battle.runPseudoTurn(m, TurnType.PSEUDO_TURN, { skill: sk, target: v, free: true }));
  } finally { countering.delete(m); }
}

// ───────────────────────── casts and AI ─────────────────────────

async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || x?.id !== "570_02" || !isMagatsuhi(self) || !self.alive) return false;
  await prayer(battle, self, target);
  return false;
}

function gate(_battle: any, self: Entity, sk: any): string | null {
  if (!bettingActive() || sk?.ir?.id !== "570_03" || !self || !isMagatsuhi(self)) return null;
  return isUnlocked(self) ? null : "LOCKED: 咒纱层数未归零";
}

/** KB AI: 祷言 until the unlock, 祸咒 afterwards; basic attack when the onibi is short. */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isMagatsuhi(self)) return null;
  const why = isUnlocked(self) ? "已解锁" : "解锁前";
  const sk = skillById(self, isUnlocked(self) ? "570_03" : "570_02"), cost = costOf(sk);
  if (!(cost > 0) || battle.teams[self.teamId].orbs.canPay(cost)) return { skill: sk, rule: "祸津神: " + why + " → " + sk.name + " (KB AI)" };
  const basic = skillById(self, "570_01");
  return basic ? { skill: basic, rule: "祸津神: " + why + "，鬼火不足 → " + basic.name } : null;
}

/** KB: 祷言 "优先选择绝对血量更低的友方" (candidates leave her out; she is an ally target too). */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "570_02" || !isMagatsuhi(self)) return null;
  const pool = [...cands.filter(c => c.alive && c.teamId === self.teamId && c.id !== self.id), self];
  return { target: pool.reduce((a, b) => (b.hp < a.hp ? b : a)), rule: "优先选择绝对血量更低的友方" };
}

function installOne(battle: any, m: Entity): void {
  const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive: boolean) =>
    registerOwnerHandler(battle, "betting:570:" + id + ":" + m.id, m.id, code, fn, range, { passive });
  const answered: { action: string | null } = { action: null };
  let attacker: Entity | null = null;
  reg("opening", EV.BATTLE_START, () => setVeils(battle, m, MAGATSUHI.veils, "战斗开始"), "SELF", false);
  reg("crit", EV.BEFORE_DAMAGE, ctx => boostCrit(m, ctx), "ALL", false);
  reg("veil", EV.AFTER_DAMAGE, ctx => onHerDamage(battle, m, ctx), "ALL", false);
  reg("loss", EV.HP_LOSS, ctx => (ctx?.target?.id === m.id && m.alive ? corrode(battle, m, Number(ctx.amount ?? 0)) : undefined), "ALL", false);
  reg("prayer", EV.AFTER_DAMAGE, ctx => onAllyDamage(battle, m, ctx, answered), "ALL", true);
  reg("attacked", EV.AFTER_DAMAGE, ctx => { attacker = attackerOf(battle, m, ctx) ?? attacker; }, "ALL", true);
  reg("turn", EV.TURN_START, () => setNote(m, N_COUNTERED, null), "SELF", false);
  reg("counter", EV.ACTION_END, async ctx => {
    if (!attacker || ctx?.actor?.id !== attacker.id) return;
    const v = attacker;
    attacker = null;
    await counterCurse(battle, m, v);
  }, "ALL", true);
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isMagatsuhi);
  if (!units.length) return [];
  installTurnTracker(battle);
  ensureShieldTicker(battle);
  return units.map(m => {
    installOne(battle, m);
    return { entityId: m.id, mechanic: "咒纱 7 Veils (single hit => -1, 45% true damage to all; > 3 control immunity; 0 => +100% RES, +50% bar, 25% HP, 祸咒) · 祷言 20% / 10% max-HP shield, team +40% damage, free on hits > 10% · 祸咒 20% max HP, Corrosion, -10% max HP for all, half-ratio counter" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "570_02": { note: "祷言: Veils, the timed undispellable shield and the team buff run in betting-magatsuhi570.ts (compiled endless shield and inert 5702_1 slots removed)", patch: { statusRefConditionOnly: [0, 1, 2], shield: [], targeting: ["友方目标"] } },
    "570_03": { note: "祸咒: max-HP damage, Corrosion on the target only and the HP loss run in betting-magatsuhi570.ts damage hook (inert 5702_1 / 5703_1 slots removed)", patch: { statusRefConditionOnly: [0, 1], heal: [], targeting: ["敌方全体"] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  gate,
  target,
  install,
};
