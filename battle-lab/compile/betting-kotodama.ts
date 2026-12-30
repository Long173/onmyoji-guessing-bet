// compile/betting-kotodama.ts — 言灵 (SSR 399, Global "Kotodama") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.json 399_01..399_03 (+ upgrade lines), buffs 3991_1 墨灵 (Ink Spirit) / 3993_1 义火
// (Righteous Flame) / 3997_1 言盾 (Word Shield), tips_11 唯一效果 / tips_104 沉默 / tips_7 先机; data/kb/en-text.json
// (Global, same meaning); data/kb/ai.json row 399 (cast skill 3). The replacement skill 「诳默」 (Deceptive Silence) is
// not in the KB: "the skill has no effect at all" comes from the Vietnamese translation (onmyojicltl.wordpress.com
// "Kỹ năng Ngôn Linh", 2026-12-10). Before this module only the compiled 100–125% / 210% damage ran: no Righteous
// Flame, no Ink Spirit, no Spoken Manifest, and the passive's "gain 3 onibi" misparse.
//   言动 (399_01) · 125% ATK (compiled) + L5 20% base chance to Silence the target for 1 turn.
//   语罪 (399_02, passive) · immune to Silence. First Righteous Flame given in the battle: +1. Each time the enemy team
//        gains more than 3 onibi at once: +2 Ink Spirit. Each non-summon enemy turn end: +1 Ink Spirit. L3 Upper Hand:
//        +3 Ink Spirit. L2 Spoken Manifest also grants a Word Shield of 14% max HP for 2 of her turns (undispellable).
//        L5 Spoken Manifest deals 115%.
//   墨灵 (Ink Spirit) · max 8, each +8% effect RES and 6% damage reduction. On reaching 8, unless she is unable to act:
//        all stacks consumed ⇒ 「言现」 Spoken Manifest (out of turn): 115% ATK to every enemy, then 2 Righteous Flame.
//   义火 (Righteous Flame, on the enemy onibi bar) · max 5. Each point gained turns one enemy onibi into Righteous Flame
//        ("infect"); when there is not enough onibi to infect: one 80% hit + 100% base Silence (1 turn) on the
//        non-summon enemy closest to acting. The bar holds onibi + Righteous Flame ≤ its cap. Enemy skill costs are
//        paid with Righteous Flame first. Each non-summon enemy turn end: 30% ATK × points on that enemy. A skill whose
//        whole cost is paid with Righteous Flame becomes 「诳默」 Deceptive Silence (cost spent, nothing happens).
//        399_03 L3: per point consumed by a normal cast, 40% base chance to Silence the caster for 1 turn.
//        399_03 L5: per point consumed, that cast deals 30% less damage.
//   真言奥秘 (399_03, 3 onibi) · 210% to all enemies (compiled), then 2 Righteous Flame to the enemy. L2: non-summon
//        allies get +30% ATK on their normal attacks for 2 of her turns. Monster-only lines (extra 100% hit, 55%) skipped.
//   AI (KB) · cast 真言奥秘 whenever affordable (compiled rule, unchanged).
// Readings (unverified — listed in the coverage note):
//   · Righteous Flame not backed by onibi is still added (the shortfall hit is the penalty); it can then be spent
//     like onibi (mixed casts) or turn a cast into Deceptive Silence.
//   · A Silence that lands in the bearer's own turn (399_03 L3 on the caster) lasts through its next turn.
//   · Righteous Flame stays on the bar after Kotodama dies (still paid first, Deceptive Silence still happens); its
//     30% turn-end damage and the Ink Spirit gains stop with her.
//   · Deceptive Silence still counts as an action with a skill (SKILL_START / SKILL_END fire for the original skill).
//   · "Gains more than 3 onibi" = more than 3 actually gained in one gain (the bar refill counts).
import { MISCHIEF_ID } from "./betting-koroka274.ts";
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { targetableFoes,
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, noteValue, setNote,
  untargetableInBetting, setStackedStatus, stacksOn, applyContested, grantTimedShield, ensureShieldTicker,
  passiveSuppressed,
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { inOwnTurn } from "./betting-scope.ts";

export const KOTODAMA = Object.freeze({
  rfCap: 5, firstBonus: 1, castRf: 2, manifestRf: 2,
  shortRatio: 80, shortSilence: 1, tickRatio: 30,
  inkCap: 8, inkEfr: 0.08, inkCut: 0.06, bigGain: 3, inkOnBigGain: 2, inkPerEnemyTurn: 1, inkUpperHand: 3,
  manifestRatio: 115, shieldRatio: 0.14, shieldTurns: 2,
  basicAtk: 0.3, basicAtkTurns: 2, rfSilence: 0.4, rfCutPer: 0.3, s1Silence: 0.2,
});
export const INK_ID = "bet:3991_1", BASIC_ATK_ID = "bet:3993_basicAtk";
const MANIFEST_EV = "BET_399_MANIFEST";
const N_FIRST = "399:firstRf:", N_CUT = "399:rfCut:";
const BASIC_ATK_SRC = "bet:399:basicAtk:";

const inkDef = () => markDef({ id: INK_ID, name: "墨灵", category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】上限8层，每层增加8%效果抵抗和6%的减伤。每获得8层，若未处于无法动作，消耗所有层数，施放言现。" }, StatusBook);
const basicAtkDef = () => markDef({ id: BASIC_ATK_ID, name: "真言奥秘·普攻增攻", category: StatusCategory.BUFF_MARK, durationPolicy: "SOURCE_TURN",
  desc: "betting-kotodama: 真言奥秘 L2 — 普攻时提升攻击30%，持续2回合（言灵的回合）" }, StatusBook);

/** The Kotodama whose Righteous Flame runs in this battle (唯一效果: the first one installed). */
const OWNER = new WeakMap<object, Entity>();
let costFn: ((battle: any, self: Entity, sk: any) => number) | null = null;

export const isKotodama = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "399_02") && !!skillById(e, "399_03");
export const inkStacks = (k: Entity): number => stacksOn(k, INK_ID, k.id);
const foeTeamOf = (k: Entity): number => (k.teamId === 0 ? 1 : 0);
export const rfOf = (battle: any, teamId: number): number => Number(battle.teams[teamId].orbs.righteousFire ?? 0);
const enemiesOf = (battle: any, k: Entity): Entity[] =>
  targetableFoes(battle, k);

/** Effective cost through the betting chain (loaded lazily: betting-mechanics imports this module's hub). */
async function costOf(battle: any, self: Entity, sk: any): Promise<number> {
  costFn ??= (await import("./betting-mechanics.ts")).bettingCostOf;
  return Number(costFn(battle, self, sk));
}

/** One hit of `ratio`% of Kotodama's ATK through the normal damage path. */
const strike = (battle: any, k: Entity, v: Entity, ratio: number, name: string, i: number) =>
  battle.withinResolution({ id: "HIT:" + name + "#" + i, type: "HIT" }, () =>
    battle.damage(k, v, k.prop("atk") * ratio / 100, DamageType.NORMAL, 1, null));

/** Statuses that silence: the shared one and Koroka's Mischief (its +30% damage goes with it). */
const SILENCE_IDS = new Set(["silence", MISCHIEF_ID]);

/** 1-turn Silence counted on the bearer's turns (lasts through its next turn when it lands in its own turn). */
async function silence(battle: any, src: Entity, v: Entity, p: number, skill: string): Promise<boolean> {
  if (!v?.alive) return false;
  return applyContested(battle, src, v, bearerTurnControl("silence"), p, inOwnTurn(battle, v) ? 2 : 1, [], { skill, ref: "tips_104" });
}

// ───────────────────────── Ink Spirit / Spoken Manifest ─────────────────────────

/** +n Ink Spirit (passive 语罪); reaching 8 queues Spoken Manifest. */
export function inkGain(battle: any, k: Entity, n: number, why: string): void {
  if (!k.alive || passiveSuppressed(k)) return;
  const next = setStackedStatus(k, inkDef(), inkStacks(k) + n, KOTODAMA.inkCap, k.id, [
    { prop: "efr", value: KOTODAMA.inkEfr, mode: "FIXED" },
    { prop: "dmgTakenD", value: -KOTODAMA.inkCut, mode: "FIXED" },
  ]);
  battle.trace.push({ t: "STACKS", id: k.id, status: INK_ID, name: "墨灵", stacks: next, gained: n, skill: why });
  if (next >= KOTODAMA.inkCap) battle.queueEvent(MANIFEST_EV, { battle, owner: k, reason: why }, k.id, k.teamId);
}

/** 言现: consume 8 Ink Spirit ⇒ Word Shield (L2), 115% to every enemy, 2 Righteous Flame. */
export async function spokenManifest(battle: any, k: Entity, why: string): Promise<void> {
  if (!k.alive || inkStacks(k) < KOTODAMA.inkCap) return;
  if (isActionPrevented(k.statusDefs())) {
    battle.trace.push({ t: "PASSIVE_BLOCKED", actor: k.id, skill: "言现", reason: "无法动作：墨灵保留8层" });
    return;
  }
  setStackedStatus(k, inkDef(), 0, KOTODAMA.inkCap, k.id, []);
  const foes = enemiesOf(battle, k);
  battle.trace.push({ t: "SKILL_CAST", actor: k.id, skill: "言现", cost: 0, target: foes[0]?.id ?? null, hits: 1, outOfTurn: true, reason: why });
  grantTimedShield(battle, k, k, k.maxHp * KOTODAMA.shieldRatio, KOTODAMA.shieldTurns,
    { tag: "399word", skill: "言现", reason: "语罪 L2 言盾", base: "maxHp", ratio: KOTODAMA.shieldRatio * 100, dispellable: false });
  await battle.withinResolution({ id: "SKILL:言现", type: "SKILL" }, async () => {
    for (const v of foes) if (v.alive) await strike(battle, k, v, KOTODAMA.manifestRatio, "言现", 1);
  });
  await battle.drainEvents();
  await giveRf(battle, k, KOTODAMA.manifestRf, "言现");
}

// ───────────────────────── Righteous Flame ─────────────────────────

/** Gives the enemy team `n` Righteous Flame (first time +1): infects onibi, shortfall ⇒ 80% hit + Silence. */
export async function giveRf(battle: any, k: Entity, n: number, why: string): Promise<void> {
  const team = foeTeamOf(k);
  const pool = battle.teams[team].orbs;
  let amount = n;
  if (noteValue(k, N_FIRST) === null) {
    setNote(k, N_FIRST, 1);
    if (!passiveSuppressed(k)) amount += KOTODAMA.firstBonus;
  }
  const rf = rfOf(battle, team);
  const add = Math.min(amount, KOTODAMA.rfCap - rf);
  if (!(add > 0)) {
    battle.trace.push({ t: "RF_GAIN", team, src: k.id, skill: why, requested: amount, added: 0, infected: 0, rf, reason: "义火已满5层" });
    return;
  }
  const orbBefore = pool.orb;
  const infected = Math.min(add, orbBefore);
  pool.orb = orbBefore - infected;
  pool.righteousFire = rf + add;
  pool.history.push(`infect:${infected}/${add}`);
  battle.trace.push({ t: "RF_GAIN", team, src: k.id, skill: why, requested: amount, added: add, infected, orbBefore, orbAfter: pool.orb, rf: pool.righteousFire });
  if (infected < add) await shortfall(battle, k, why);
}

/** Not enough onibi infected: 80% hit + 100% base Silence on the non-summon enemy closest to acting. */
async function shortfall(battle: any, k: Entity, why: string): Promise<void> {
  const pos = (e: Entity): number => Number(battle.timeline.get(e.id)?.pos ?? 0);
  const front = enemiesOf(battle, k).filter(e => !isSummonUnit(e)).sort((a, b) => pos(b) - pos(a))[0];
  if (!front) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "义火", target: front.id, effect: "未侵染足量鬼火：80%伤害 + 沉默", reason: why });
  if (k.alive) {
    await strike(battle, k, front, KOTODAMA.shortRatio, "义火", 1);
    await battle.drainEvents();
  }
  await silence(battle, k, front, KOTODAMA.shortSilence, "义火");
}

/** The enemy onibi pool: Righteous Flame pays first, and the bar holds onibi + Righteous Flame ≤ its cap. */
function wrapPool(battle: any, k: Entity, teamId: number): void {
  const pool = battle.teams[teamId].orbs;
  if (pool.__rf) return;
  Object.defineProperty(pool, "__rf", { value: true, enumerable: false });
  if (typeof pool.righteousFire !== "number") pool.righteousFire = 0;
  const canPay0 = pool.canPay.bind(pool), pay0 = pool.pay.bind(pool), gain0 = pool.gain.bind(pool);
  pool.canPay = (n: number) => canPay0(n) || (n > 0 && pool.orb + pool.righteousFire >= n);
  pool.pay = (n: number, kind: any = "orb", purpose: any = "DEDUCT") => {
    const rf = Number(pool.righteousFire ?? 0);
    if (kind !== "orb" || purpose !== "COST" || !(n > 0) || !(rf > 0)) return pay0(n, kind, purpose);
    const r = Math.min(rf, n);
    if (n - r > 0 && !canPay0(n - r)) return pay0(n, kind, purpose);
    pool.righteousFire = rf - r;
    battle.trace.push({ t: "RF_SPEND", team: teamId, amount: r, before: rf, after: pool.righteousFire, skill: "义火" });
    return n - r > 0 ? pay0(n - r, kind, purpose) : true;
  };
  pool.gain = (req: number, kind: any = "orb") => {
    const g = gain0(req, kind);
    if (kind !== "orb") return g;
    const room = Math.max(0, pool.policy.maxOrb - Number(pool.righteousFire ?? 0));
    let res = g;
    if (pool.orb > room) {
      const cut = pool.orb - room;
      pool.orb = room;
      res = { ...g, gained: g.gained - cut, overflow: g.overflow + cut };
      battle.trace.push({ t: "RF_BAR_CAP", team: teamId, cut, rf: pool.righteousFire, orb: pool.orb });
    }
    if (res.gained > KOTODAMA.bigGain) inkGain(battle, k, KOTODAMA.inkOnBigGain, "敌方获得" + res.gained + "点鬼火");
    return res;
  };
}

/** 诳默: the whole cost is Righteous Flame ⇒ the cost is spent and the skill does nothing. */
function deceptiveSilence(battle: any, self: Entity, sk: any, cost: number, target: Entity | null): void {
  const pool = battle.teams[self.teamId].orbs;
  const before = pool.righteousFire;
  pool.righteousFire = before - cost;
  battle.trace.push({ t: "SKILL_CAST", actor: self.id, skill: "诳默", replaces: sk.name, cost, target: target?.id ?? null, hits: 0 });
  battle.trace.push({ t: "RF_SPEND", team: self.teamId, amount: cost, before, after: pool.righteousFire, skill: "诳默" });
  battle.trace.push({ t: "SKILL_REPLACED", actor: self.id, skill: sk.name, by: "诳默", reason: "仅消耗义火：技能无效果" });
}

/** Wraps an enemy's active skills: Deceptive Silence, the L5 damage cut and the L3 Silence on the caster. */
function wrapSkills(battle: any, k: Entity, e: Entity): void {
  for (const sk of (e.skills ?? []) as any[]) {
    if (sk.__rf || typeof sk.execute !== "function") continue;
    Object.defineProperty(sk, "__rf", { value: true, enumerable: false });
    const orig = sk.execute;
    sk.execute = async (b: any, self: Entity, target: Entity, ctx?: any, opts?: any) => {
      const pass = () => orig(b, self, target, ctx, opts);
      if (!bettingActive() || opts?.free || opts?.statusOnly || ctx !== undefined) return pass();
      const pool = b.teams[self.teamId].orbs;
      const rf = Number(pool.righteousFire ?? 0);
      if (!(rf > 0)) return pass();
      const cost = await costOf(b, self, sk);
      if (!(cost > 0) || !pool.canPay(cost)) return pass();
      if (rf >= cost) return deceptiveSilence(b, self, sk, cost, target);
      setNote(self, N_CUT, rf);
      try { await pass(); } finally { setNote(self, N_CUT, null); }
      const spent = rf - Number(pool.righteousFire ?? 0);
      for (let i = 0; i < spent; i++) {
        if (await silence(b, k, self, KOTODAMA.rfSilence, "真言奥秘·L3 (义火)")) break;
      }
    };
  }
}

// ───────────────────────── kit hooks ─────────────────────────

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || !isKotodama(self) || x?.id !== "399_03") return false;
  if (OWNER.get(battle) === self) await giveRf(battle, self, KOTODAMA.castRf, x.name ?? "真言奥秘");
  for (const a of (battle.teams[self.teamId].members as Entity[]).filter(m => m.alive && !isSummonUnit(m))) {
    const old = a.statuses.find(s => s.def.id === BASIC_ATK_ID);
    if (old) a.expireStatus(old);
    a.addStatus(basicAtkDef(), self.id, 1, KOTODAMA.basicAtkTurns, [], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: self.id, dst: a.id, status: BASIC_ATK_ID, name: "普攻时提升攻击30%", category: StatusCategory.BUFF_MARK, duration: KOTODAMA.basicAtkTurns, known: true, skill: "真言奥秘·L2" });
  }
  return true;
}

const isBasic = (sk: any): boolean => !!sk && sk.cost === 0 && /_01$/.test(String(sk.ir?.id ?? sk.id ?? ""));

/** Allies' normal attacks while 真言奥秘 L2 lasts (+30% ATK for that action) and the L5 damage cut (global). */
function installGlobal(battle: any): void {
  ensureGlobalHandler(battle, "betting:399:basic-atk:on", EV.SKILL_START, (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (!a || !isBasic(ctx?.skill) || !a.statuses.some(s => s.def.id === BASIC_ATK_ID)) return;
    a.addModifier({ prop: "atk", value: KOTODAMA.basicAtk, mode: "ADD_RATE", source: BASIC_ATK_SRC + a.id });
  });
  ensureGlobalHandler(battle, "betting:399:basic-atk:off", EV.ACTION_END, (ctx: any) => {
    ctx?.actor?.removeModifiersBySource?.(BASIC_ATK_SRC);
  });
  ensureGlobalHandler(battle, "betting:399:rf-cut", EV.BEFORE_DAMAGE, (ctx: any) => {
    const src: Entity | undefined = ctx?.input?.source;
    const n = src ? Number(noteValue(src, N_CUT) ?? 0) : 0;
    if (!(n > 0) || !ctx.result) return;
    ctx.result.final *= Math.max(0, 1 - KOTODAMA.rfCutPer * n);
  });
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  // 唯一效果: one Kotodama per battle. Re-installing is harmless (every wrap / handler below is idempotent).
  const k = OWNER.get(battle) ?? entities.find(isKotodama);
  if (!k) return out;
  OWNER.set(battle, k);
  const foe = foeTeamOf(k);
  wrapPool(battle, k, foe);
  for (const e of battle.teams[foe].members as Entity[]) wrapSkills(battle, k, e);
  ensureShieldTicker(battle);
  installGlobal(battle);
  const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive: boolean) =>
    registerOwnerHandler(battle, "betting:399:" + id + ":" + k.id, k.id, code, fn, range, { passive });
  const enemyTurnEnd = (ctx: any): Entity | null => {
    const a: Entity | undefined = ctx?.actor;
    return a && a.teamId === foe && !isSummonUnit(a) ? a : null;
  };
  // 语罪 L3 先机: +3 Ink Spirit.
  reg("senki", EV.BATTLE_START, () => inkGain(battle, k, KOTODAMA.inkUpperHand, "语罪·先机"), "SELF", true);
  // Righteous Flame: 30% × points at each non-summon enemy turn end (her ATK; stops with her).
  reg("rf-tick", EV.TURN_END, async (ctx: any) => {
    const a = enemyTurnEnd(ctx);
    const rf = rfOf(battle, foe);
    if (!a || !a.alive || !(rf > 0)) return;
    battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "义火", target: a.id, effect: KOTODAMA.tickRatio * rf + "%攻击", rf });
    await strike(battle, k, a, KOTODAMA.tickRatio * rf, "义火·回合结束", 1);
    await battle.drainEvents();
  }, "ALL", false);
  // 语罪: +1 Ink Spirit per non-summon enemy turn end.
  reg("ink-turn", EV.TURN_END, (ctx: any) => {
    const a = enemyTurnEnd(ctx);
    if (a) inkGain(battle, k, KOTODAMA.inkPerEnemyTurn, "敌方回合结束 (" + a.id + ")");
  }, "ALL", true);
  reg("manifest", MANIFEST_EV, (ctx: any) => spokenManifest(battle, k, String(ctx?.reason ?? "墨灵8层")), "ALL", false);
  // 语罪: immune to Silence.
  reg("silence-immune", EV.STATUS_ADD, (ctx: any) => {
    if (ctx?.entity?.id !== k.id || !SILENCE_IDS.has(String(ctx?.status))) return;
    for (const st of [...k.statuses]) {
      if (!SILENCE_IDS.has(st.def.id) || !k.expireStatus(st)) continue;
      battle.trace.push({ t: "IMMUNE", src: st.sourceId, dst: k.id, status: st.def.id, name: st.def.name, by: "语罪", kind: "SILENCE", consumed: false, ref: "tips_104", skill: "语罪" });
    }
  }, "ALL", true);
  // 言动 L5: 20% base chance to Silence the target.
  reg("s1-silence", EV.SKILL_END, async (ctx: any) => {
    if (ctx?.actor?.id !== k.id || (ctx?.skill?.ir?.id ?? ctx?.skill?.id) !== "399_01") return;
    const v: Entity | undefined = ctx?.target;
    if (v && v.teamId === foe) await silence(battle, k, v, KOTODAMA.s1Silence, "言动·L5");
  }, "ALL", false);
  out.push({ entityId: k.id, mechanic: "义火 (enemy bar, max 5; infects onibi, shortfall ⇒ 80% + Silence on the front enemy; paid first; 30% × points per enemy turn end; whole cost in 义火 ⇒ 诳默; L3 40% Silence per point spent, L5 −30% damage per point) · 墨灵 (+8% RES / 6% DR per stack; +1 per enemy turn, +2 per >3 onibi gain, 先机 +3; 8 ⇒ 言现 115% AoE + 2 义火 + 14% shield) · immune to Silence · 言动 L5 20% Silence · 真言奥秘 2 义火 + allies' normal attacks +30% ATK" });
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "399_02": { note: "语罪: Ink Spirit, Righteous Flame and the Silence immunity run in betting-kotodama.ts (compiled '+3 onibi' and status slot removed)", patch: { orb: { gain: 0, cost: -1 }, statusRefConditionOnly: [0] } },
    "399_03": { note: "真言奥秘: Righteous Flame and the L2 / L3 / L5 lines run in betting-kotodama.ts (compiled status slot removed)", patch: { statusRefConditionOnly: [0] } },
  }),
  afterCast,
  install,
};
