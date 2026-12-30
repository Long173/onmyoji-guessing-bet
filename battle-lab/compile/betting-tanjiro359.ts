// compile/betting-tanjiro359.ts — 灶门炭治郎 (Demon Slayer collab SSR 359, Global "Tanjiro Kamado") at max skill level.
// MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 359_01 / 359_03 / 359_10 (+ upgrade lines), buff 3591_1 全集中 (Total Concentration);
// data/kb/en-text.json; data/kb/ai.json row 359; data/kb/duiyi.json ("AI picks by itself, smart"); vdlonmyoji hero 359
// `extra` (the 7 sub-skills, absent from the KB); kamigame.jp page of 竈門炭治郎 (CN data, read 2026-12-24) for three points only:
// Water Wheel also answers poison / indirect damage, Twisting Whirlpool has a cooldown of 2, Hinokami Kagura costs 0 onibi.
// Before this module: only the plain numbers ran (100%; 3 x 75% on all; 50/60/70/80/120%). No sub-skill existed, Total
// Concentration expired unused, and the KB AI rows named skills that are not in the skill table (泷壶, 火之神神乐).
//   壹之型·水面斩击 First Form (359_01) · by the target's current HP: < 30% Fifth Form, > 70% Seventh Form (100% ATK, damage
//        +40%); otherwise First Form 100% (L2).
//   贰之型·水车 Second Form: Water Wheel (sub-skill of 359_01) · each damage he takes while able to act: 30% chance, +20% per
//        20% of max HP lost (HP before the hit): that damage -70%, +1 Total Concentration, counter 60% ATK on its source.
//   叁之型·流流舞 Third Form (359_03, 3 onibi) · 3 x 75% on every enemy; with 3 or fewer enemies Eighth Form: Waterfall
//        Basin replaces it (4 x 75%, same cost).
//   陆之型·扭转旋涡 Sixth Form · his turn comes while he is controlled: every control removed and a new turn; cooldown 2.
//   玖之型 Ninth Form (L5) · Crit RES +30%; the turn end of any non-summon unit => his bar +3%.
//   拾之型·生生流转 Tenth Form (359_10, 3 onibi) · 50 / 60 / 70 / 80 / 120% (L5) on the target, the last hit x (1 + 30% per
//        stack), then +2 Total Concentration (awakened). End of each of his own turns: +1.
//   火之神神乐 Hinokami Kagura (at 9 stacks, once per battle, 0 onibi) · 50 / 60 / 70 / 80%, then true damage = 99% of the
//        target's max HP (at most 1000% ATK) that also lowers its max HP by the same amount. Runs as a variant of the 359_10 cast.
//   AI   · hand-written from KB row 359 (enemies counted without summons): Kagura as soon as it is unlocked, on a random
//        enemy; > 1 enemy => Third / Eighth Form; 1 enemy => Tenth Form; not enough onibi => First Form (no finishing bias).
// Readings (unverified — listed in the coverage note):
//   · Water Wheel rolls for every single damage instance (each hit of a multi-hit skill). Damage without modifiers (fixed)
//     is not reduced. Damage dealt inside a counter / assist (pseudo turn) can still be reduced and give the stack but gets no
//     counter (engine rule: counters do not chain); an ally's damage neither.
//   · Twisting Whirlpool takes the place of the controlled turn: he acts once, in the new turn (not twice). Its cooldown is
//     counted on his own turn ends after the turn it was used in (the new turn is the first).
//   · "回合后获得1层" = every own turn end (normal / new), whatever he cast: a line of its own in vdlonmyoji and kamigame.
//   · Total Concentration is capped at 9 (no cap is written) and is not consumed by Kagura; +30% multiplies the last hit.
//   · Kagura gives no stacks by itself; the max-HP loss equals the true damage after modifiers; the cap is 1000% ATK (user-trusted
//     vdlonmyoji; kamigame prints 100%). Ninth Form counts his own turns and both teams.
//   · The sub-skills belong to active skills: passive suppression does not stop them.
// Not modelled: Fourth Form: Striking Tide (exploration battles only).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import { grantExtraTurn } from "../kernel/extra-turn.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, noteValue, setNote, setStackedStatus, stacksOn,
  controlsOn, clearControls, shiftBar, targetableFoes, untargetableInBetting, isVictim
} from "./betting-shared.ts";

export const TANJIRO = Object.freeze({
  basicRatio: 100, formBonus: 0.4, lowHp: 0.3, highHp: 0.7,
  wheelChance: 0.3, wheelStep: 0.2, wheelPerStep: 0.2, wheelCut: 0.7, wheelRatio: 60,
  danceRatio: 75, danceHits: 3, basinHits: 4, basinMaxEnemies: 3,
  whirlpoolCooldown: 2, critRes: 0.3, bar: 0.03,
  fluxRatios: Object.freeze([50, 60, 70, 80, 120]), fluxStacks: 2, turnStacks: 1, stackBonus: 0.3,
  stackCap: 9, kaguraStacks: 9, kaguraHits: 4, kaguraMaxHp: 0.99, kaguraCapAtk: 10,
});
export const FOCUS_ID = "bet:3591_1", NINTH_ID = "bet:359_ninth";
const N_KAGURA = "359:kagura=", N_COOLDOWN = "359:whirlpool=";
const WHEEL = "贰之型·水车", FIFTH = "伍之型·旱天的慈雨", SEVENTH = "柒之型·雫波纹突", BASIN = "捌之型·滝壶";
const WHIRLPOOL = "陆之型·扭转旋涡", NINTH = "玖之型·水流飞沫·乱", KAGURA = "火之神神乐";
const EPS = 1e-9;

const focusDef = () => markDef({ id: FOCUS_ID, name: "全集中", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "【增益、印记】每层提高『生生流转』30%的末次伤害，9层时解锁『火之神神乐』。" }, StatusBook);
const ninthDef = () => markDef({ id: NINTH_ID, name: NINTH, category: StatusCategory.BUFF_STATE, durationPolicy: "GLOBAL",
  desc: "玖之型·水流飞沫·乱：暴击抵抗+30%，非召唤物的单位回合结束后行动条+3%。" }, StatusBook);

export const isTanjiro = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "359_03") && !!skillById(e, "359_10");
const realTurn = (ctx: any): boolean => ctx?.type === TurnType.NORMAL || ctx?.type === TurnType.NEW_TURN;
/** Enemies as the KB AI row counts them: living, summons excluded. */
export const enemyCount = (battle: any, t: Entity): number =>
  (battle.enemiesOf(t.teamId) as Entity[]).filter(v => v.alive && !isSummonUnit(v)).length;

// ───────────────────────── Total Concentration ─────────────────────────

export const focusOf = (t: Entity): number => stacksOn(t, FOCUS_ID, t.id);
export const kaguraReady = (t: Entity): boolean => focusOf(t) >= TANJIRO.kaguraStacks && noteValue(t, N_KAGURA) === null;

export function gainFocus(battle: any, t: Entity, n: number, skill: string): void {
  if (!t.alive) return;
  const before = focusOf(t);
  const now = setStackedStatus(t, focusDef(), before + n, TANJIRO.stackCap, t.id, []);
  if (now !== before) battle.trace.push({ t: "STACKS", id: t.id, status: FOCUS_ID, name: "全集中", stacks: now, before, skill, ref: "buff_3591_1" });
}

// ───────────────────────── damage loops ─────────────────────────

const variant = (battle: any, t: Entity, skill: string, name: string, reason: string): void => {
  battle.trace.push({ t: "SKILL_VARIANT", actor: t.id, skill, variant: name, reason });
};
const strike = (battle: any, t: Entity, v: Entity, ratio: number, x: any, hit: number): Promise<unknown> =>
  battle.withinResolution({ id: "HIT:" + x.name + "#" + hit, type: "HIT" },
    () => battle.damage(t, v, t.prop("atk") * ratio / 100, DamageType.NORMAL, 1, x.lifesteal ?? null));

/** The form used on a target at this HP ratio. */
export function basicForm(hpRatio: number): { name: string | null; mul: number } {
  if (hpRatio < TANJIRO.lowHp) return { name: FIFTH, mul: 1 + TANJIRO.formBonus };
  if (hpRatio > TANJIRO.highHp) return { name: SEVENTH, mul: 1 + TANJIRO.formBonus };
  return { name: null, mul: 1 };
}

async function basicStrike(battle: any, t: Entity, v: Entity, x: any): Promise<void> {
  const ratio = v.hp / v.maxHp;
  const form = basicForm(ratio);
  if (form.name) variant(battle, t, x.name, form.name, "目标生命" + Math.round(ratio * 100) + "%");
  await strike(battle, t, v, TANJIRO.basicRatio * form.mul, x, 1);
}

async function flowingDance(battle: any, t: Entity, x: any, hurt: Entity[]): Promise<void> {
  const n = enemyCount(battle, t);
  const isBasin = n <= TANJIRO.basinMaxEnemies;
  if (isBasin) variant(battle, t, x.name, BASIN, "敌方数量" + n);
  const foes = targetableFoes(battle, t);
  hurt.push(...foes.filter(v => !hurt.includes(v)));
  for (let h = 1; h <= (isBasin ? TANJIRO.basinHits : TANJIRO.danceHits); h++) {
    for (const v of foes) if (v.alive && t.alive) await strike(battle, t, v, TANJIRO.danceRatio, x, h);
  }
}

async function constantFlux(battle: any, t: Entity, v: Entity, x: any): Promise<void> {
  const last = TANJIRO.fluxRatios.length - 1;
  for (const [i, ratio] of TANJIRO.fluxRatios.entries()) {
    if (!v.alive || !t.alive) return;
    await strike(battle, t, v, i === last ? ratio * (1 + TANJIRO.stackBonus * focusOf(t)) : ratio, x, i + 1);
  }
}

async function kagura(battle: any, t: Entity, v: Entity, x: any): Promise<void> {
  setNote(t, N_KAGURA, "used");
  variant(battle, t, x.name, KAGURA, "全集中" + focusOf(t) + "层，每场战斗仅可使用一次");
  for (let i = 0; i < TANJIRO.kaguraHits; i++) {
    if (!v.alive || !t.alive) return;
    await strike(battle, t, v, TANJIRO.fluxRatios[i], x, i + 1);
  }
  if (!v.alive || !t.alive) return;
  const amount = Math.min(v.maxHp * TANJIRO.kaguraMaxHp, t.prop("atk") * TANJIRO.kaguraCapAtk);
  const res = await battle.withinResolution({ id: "HIT:" + x.name + "#" + (TANJIRO.kaguraHits + 1), type: "HIT" },
    () => battle.damage(t, v, amount, DamageType.TRUE, 1, x.lifesteal ?? null));
  const cut = Number(res?.final ?? 0);
  if (!v.alive || !(cut > 0)) return;
  const before = v.maxHp;
  v.maxHp = Math.max(1, before - cut);
  v.hp = Math.min(v.hp, v.maxHp);
  battle.trace.push({ t: "MAX_HP_CHANGE", id: v.id, before: GameMath.display(before), after: GameMath.display(v.maxHp), src: t.id, skill: KAGURA });
}

/** Units whose running 359_10 cast is Hinokami Kagura (read by afterCast). */
const kaguraCasts = new WeakSet<Entity>();

function damageHook(x: any): Hook | null {
  if (!bettingActive() || !["359_01", "359_03", "359_10"].includes(x?.id)) return null;
  return {
    kind: "TANJIRO359",
    run: async (battle, t, hurt, primary) => {
      if (x.id === "359_03") return flowingDance(battle, t, x, hurt);
      const v = primary?.alive && isVictim(t, primary) ? primary : targetableFoes(battle, t)[0];
      if (!v) return;
      if (!hurt.includes(v)) hurt.push(v);
      if (x.id === "359_01") return basicStrike(battle, t, v, x);
      if (!kaguraReady(t)) return constantFlux(battle, t, v, x);
      kaguraCasts.add(t);
      return kagura(battle, t, v, x);
    },
  };
}

/** Tenth Form: +2 stacks after the hits (none for Kagura). */
function afterCast(battle: any, self: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== "359_10" || !isTanjiro(self)) return false;
  if (!kaguraCasts.delete(self)) gainFocus(battle, self, TANJIRO.fluxStacks, x.name);
  return true;
}

function cost(_battle: any, self: Entity, sk: any, base: number): number {
  return bettingActive() && (sk?.ir ?? sk)?.id === "359_10" && isTanjiro(self) && kaguraReady(self) ? 0 : base;
}

// ───────────────────────── Water Wheel ─────────────────────────

/** Chance at this HP ratio: 30% + 20% per full 20% of max HP lost. */
export const wheelChance = (hpRatio: number): number =>
  Math.min(1, TANJIRO.wheelChance + TANJIRO.wheelPerStep * Math.max(0, Math.floor((1 - hpRatio) / TANJIRO.wheelStep + EPS)));

/** Damage instances (kernel DamageInput) answered by Water Wheel, until they land. */
const answered = new WeakSet<object>();

function wheelRoll(battle: any, t: Entity, ctx: any): void {
  const res = ctx?.result;
  if (ctx?.input?.target?.id !== t.id || !t.alive || !(Number(res?.final) > 0) || isActionPrevented(t.statusDefs())) return;
  const p = wheelChance(t.hp / t.maxHp);
  if (p < 1) {
    battle.rng.expect("tanjiro359_wheel");
    if (!battle.rng.testHit(p)) return;
  }
  if (!res.ignoresModifiers) res.final *= 1 - TANJIRO.wheelCut;
  answered.add(ctx.input);
}

const wheelSkill = Object.freeze({
  name: WHEEL, cost: 0, selectable: false, index: -1,
  ir: Object.freeze({ id: "359_02c", charId: 359, name: WHEEL, cost: 0, hits: 1, damage: [{ ratio: TANJIRO.wheelRatio, type: DamageType.NORMAL, base: "atk" }] }),
  execute: async (battle: any, t: Entity, v: Entity) => {
    battle.trace.push({ t: "SKILL_CAST", actor: t.id, skill: WHEEL, cost: 0, target: v?.id ?? null, hits: 1 });
    if (v?.alive) await strike(battle, t, v, TANJIRO.wheelRatio, { name: WHEEL }, 1);
  },
});

const inPseudoTurn = (battle: any): boolean => {
  const cur = battle.bus.currentEvent;
  return cur !== null && battle.bus.ancestry(cur).some((n: any) => n.code === TurnType.PSEUDO_TURN);
};

async function wheelAnswer(battle: any, t: Entity, ctx: any): Promise<void> {
  if (!ctx?.input || !answered.delete(ctx.input) || !t.alive || !(t.hp > 0)) return;
  const src: Entity | undefined = ctx.input.source;
  battle.trace.push({ t: "PASSIVE_PROC", actor: t.id, skill: WHEEL, target: src?.id ?? null, effect: "该次伤害-70%，全集中+1" });
  gainFocus(battle, t, 1, WHEEL);
  if (!src?.alive || !(src.hp > 0) || src.teamId === t.teamId || untargetableInBetting(src) || inPseudoTurn(battle)) return;
  battle.trace.push({ t: "COUNTER", actor: t.id, target: src.id, skill: WHEEL, turn: battle.turn });
  await battle.runPseudoTurn(t, TurnType.PSEUDO_TURN, { skill: wheelSkill, target: src });
}

// ───────────────────────── Twisting Whirlpool ─────────────────────────

/** Units whose running turn is taken by Twisting Whirlpool. */
const whirling = new WeakSet<Entity>();
/** No `execute`: the engine then plays the turn without any skill cast (no skill events, no souls). */
const whirlpoolAction = Object.freeze({ name: WHIRLPOOL, cost: 0, selectable: false, index: -1, ir: Object.freeze({ id: "359_06c", charId: 359, name: WHIRLPOOL, cost: 0, damage: [] }) });

function whirlpool(battle: any, t: Entity): void {
  whirling.delete(t);
  if (!t.alive || Number(noteValue(t, N_COOLDOWN) ?? 0) > 0 || !controlsOn(t).length) return;
  const n = clearControls(battle, t, t, WHIRLPOOL);
  if (!n) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: t.id, skill: WHIRLPOOL, effect: "解除" + n + "个控制，获得新的回合（冷却2回合）" });
  setNote(t, N_COOLDOWN, TANJIRO.whirlpoolCooldown);
  whirling.add(t);
  grantExtraTurn(battle, t, WHIRLPOOL);
}

function tickCooldown(t: Entity): void {
  if (whirling.delete(t)) return;   // the turn it was used in does not count
  const left = Number(noteValue(t, N_COOLDOWN) ?? 0);
  if (left > 0) setNote(t, N_COOLDOWN, left > 1 ? left - 1 : null);
}

// ───────────────────────── AI ─────────────────────────

const battleOf = new WeakMap<Entity, any>();

/** KB AI row 359. */
function ruleSkill(battle: any, t: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isTanjiro(t)) return null;
  const basic = skillById(t, "359_01"), dance = skillById(t, "359_03"), flux = skillById(t, "359_10");
  if (kaguraReady(t)) return { skill: flux, rule: "灶门炭治郎: 解锁火之神神乐时优先使用 (KB AI)" };
  const n = enemyCount(battle, t);
  const pick = n > 1 ? dance : flux;
  if (battle.teams[t.teamId].orbs.canPay(costOf(pick))) {
    const form = n > TANJIRO.basinMaxEnemies ? "流流舞" : n > 1 ? "泷壶" : "生生流转";
    return { skill: pick, rule: "灶门炭治郎: 敌方数量" + n + " → " + form + " (KB AI)" };
  }
  return basic ? { skill: basic, rule: "灶门炭治郎: 鬼火不足 → 普攻" } : null;
}

/** Hinokami Kagura: random target (KB). Other casts keep the engine default. */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "359_10" || !isTanjiro(self) || !kaguraReady(self)) return null;
  const pool = cands.filter(v => v.alive && v.teamId !== self.teamId && !untargetableInBetting(v));
  const battle = battleOf.get(self);
  if (!pool.length || !battle) return null;
  battle.rng.expect("tanjiro359_kagura_target");
  return { target: battle.rng.pick(pool) ?? pool[0], rule: "灶门炭治郎: 火之神神乐目标随机 (KB AI)" };
}

// ───────────────────────── installation ─────────────────────────

function grantNinth(t: Entity): void {
  if (t.alive && !t.hasStatus(NINTH_ID)) setStackedStatus(t, ninthDef(), 1, 1, t.id, [{ prop: "critRes", value: TANJIRO.critRes, mode: "FIXED" }]);
}

function onTurnEnd(battle: any, t: Entity, ctx: any): void {
  const actor: Entity | undefined = ctx?.actor;
  if (!actor || !t.alive || !realTurn(ctx)) return;
  if (actor.id === t.id) {
    tickCooldown(t);
    gainFocus(battle, t, TANJIRO.turnStacks, "拾之型·生生流转");
  }
  if (!isSummonUnit(actor)) shiftBar(battle, t, TANJIRO.bar, NINTH);
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  for (const t of entities.filter(isTanjiro)) {
    battleOf.set(t, battle);
    focusDef();
    grantNinth(t);
    const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void) =>
      registerOwnerHandler(battle, "betting:359:" + id + ":" + t.id, t.id, code, fn, "ALL", { passive: false });
    reg("wheel-roll", EV.BEFORE_DAMAGE, ctx => wheelRoll(battle, t, ctx));
    reg("wheel-answer", EV.AFTER_DAMAGE, ctx => wheelAnswer(battle, t, ctx));
    reg("turn-start", EV.TURN_START, ctx => { if (ctx?.actor?.id === t.id && realTurn(ctx)) whirlpool(battle, t); });
    reg("select", EV.SKILL_SELECT, ctx => {
      if (ctx?.actor?.id !== t.id || !whirling.has(t)) return;
      ctx.skill = whirlpoolAction;
      ctx.target = t;
    });
    reg("turn-end", EV.TURN_END, ctx => onTurnEnd(battle, t, ctx));
    reg("revive", EV.REVIVE, ctx => { if (ctx?.target?.id === t.id) grantNinth(t); });
    out.push({ entityId: t.id, mechanic: "First Form +40% below 30% / above 70% HP · Water Wheel 30% (+20% per 20% HP lost): damage -70%, counter 60%, +1 stack · Third Form 3 x 75%, Eighth Form 4 x 75% at <= 3 enemies · Whirlpool: controls removed + new turn, cooldown 2 · Ninth Form Crit RES 30%, +3% bar per unit turn · Tenth Form last hit +30% per stack, +2 stacks, +1 per own turn · Hinokami Kagura at 9 stacks once" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "359_03": { note: "叁之型·流流舞: plain all-enemy skill (the 2+1 segment workaround dropped); hits (3, or 4 with 滝壶 at 3 or fewer enemies) run in betting-tanjiro359.ts", patch: { targeting: ["敌方全体"], damageSegments: null } },
    "359_10": { note: "拾之型·生生流转: hits, the per-stack bonus of the last one, 全集中 and 火之神神乐 run in betting-tanjiro359.ts (compiled 1-turn 全集中 slots removed)", patch: { damageSegments: null, statusRefConditionOnly: [0, 1] } },
  }),
  cost,
  damageHook,
  afterCast,
  ruleSkill,
  target,
  install,
};
