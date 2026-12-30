// compile/betting-kainin329.ts — 海忍 (SR 329, Kainin) at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 329_01..329_03 (+ upgrade lines), buffs 3291_1 弱点 (Weakness) / 3294_1 潜影 (Stealth),
// tips_3294 暗中守护 (Shadow Guard) / 11 / 20 / 2 / 103; data/kb/ai.json row 329; vdlonmyoji hero/329 (same text; its awakened
// 影回 line is already in the KB). kamigame.jp 陰陽師/式神/海忍 (JP server, read 2026-12-24) for what the KB leaves open: every
// normal attack adds Weakness, the follow-up after a consumed Weakness rolls again and may chain without end, passive seals stop
// the follow-ups, the +50% belongs to the Stealth before the ambush.
// Before this module: 影出 hit every enemy for 80% + 120% with every cast and no Weakness effect; 影回 did nothing; 潜影 was an
// immediate 100% hit without guard, ambush, stats or bar.
//   影出 (329_01) · 100% ATK (L5) ignoring 40% DEF, then +1 Weakness (max 3) on the target. The attack that brings it to 3: all
//        consumed, 120% ATK on every enemy instead, no enemy souls / passives.
//   影回 (329_02, passive) · after her normal attack 30% (L2) to repeat it on the same target, at most 3 times (L4) per target;
//        Weakness consumed => a normal attack on another random enemy (new target, new limit). L5: 30% for +1 Weakness on an
//        enemy after its own turn. Sealed by passive suppression.
//   潜影 (329_03, 0 onibi) · Shadow Guard on an ally and Stealth on herself (+30% effect RES, +30 SPD — L4) for 1 turn. First
//        attack on the guarded ally => ambush on the attacker: 100% ATK, restores as much HP (tips_20), 100% base chance to
//        confuse it 1 turn, then +50% bar (L3). Stealth: follow-up chance +50% until her next attack ends (L5).
//   AI (hand-written, the KB cast row did not compile) · Stealth up => 影出, else 潜影. KB target rows compiled, kept.
// Readings (unverified — listed in the coverage note):
//   · The attack that would add the third stack is itself the burst (user ruling 2026-12-24); a target brought to 3 by the L5
//     turn-end Weakness bursts at the next attack on it.
//   · The 120% hit replaces the first sentence: it does not ignore DEF, and the 影出 upgrades do not raise it.
//   · "Another" enemy: with no other enemy left there is no free attack, only the normal repeat roll.
//   · The guard ends with her Stealth; both last through her next turn. The guard is hidden from enemies, hence undispellable.
//   · The +50% covers one whole chain of normal attacks; an ambush is an attack too and uses it up.
//   · The ambush comes after the attacker's action, is no normal attack (no Weakness, no follow-up), is lost while she cannot act.
//   · tips_11: the first Kainin of a team runs Weakness.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus, stacksOn, noteValue,
  setNote, targetableFoes, shiftBar, entityById, applyContested, passiveSuppressed, untargetableInBetting, withEnemiesSuppressed,
  STATUS_TICK_TAG, isVictim
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn, currentSkillOf } from "./betting-scope.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";

export const KAININ = Object.freeze({
  basicRatio: 100, defIgnore: 0.4, burstRatio: 120, weakCap: 3, repeat: 0.3, repeatMax: 3, turnWeak: 0.3,
  ambushRatio: 100, confuse: 1, confuseTurns: 1, bar: 0.5, res: 0.3, spd: 30, stealthTurns: 1, stealthRepeat: 0.5,
});
/** Safety stop of the endless chain (normal attacks started by one normal attack). */
const CHAIN_LIMIT = 60;
const DEF_CONSTANT = 300;
export const WEAK_ID = "bet:3291_1", STEALTH_ID = "bet:3294_1", GUARD_ID = "bet:tips_3294";
const N_BONUS = "329:stealthBonus=";
const BASIC = "影出", FOLLOW = "影回", STEALTH = "潜影";

const weakDef = () => markDef({ id: WEAK_ID, name: "弱点", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】海忍已经洞悉了她的敌人。上限3层；海忍攻击带有3层的目标时全部消耗，改为攻击敌方全体。" }, StatusBook);
const stealthDef = () => markDef({ id: STEALTH_ID, name: STEALTH, category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、印记】提升30%效果抵抗、30点速度（L4）。" }, StatusBook);
const guardDef = () => markDef({ id: GUARD_ID, name: "暗中守护", category: StatusCategory.COMMON_MARK, durationPolicy: "SOURCE_TURN",
  desc: "海忍特殊机制，此守护仅友方可见：首次受到攻击时，海忍偷袭攻击来源。" }, StatusBook);

export const isKainin = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "329_01") && !!skillById(e, "329_03");
export const hasStealth = (e: Entity): boolean => stacksOn(e, STEALTH_ID) > 0;
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;

interface Ambush { readonly kainin: Entity; readonly attacker: Entity }
interface KitState { weakOwners: readonly Entity[]; ambushes: readonly Ambush[] }
const STATE = new WeakMap<object, KitState>();
const stateOf = (battle: any): KitState => STATE.get(battle) ?? { weakOwners: [], ambushes: [] };
const patchState = (battle: any, patch: Partial<KitState>): void => { STATE.set(battle, { ...stateOf(battle), ...patch }); };

// ───────────────────────── Weakness ─────────────────────────

/** Weakness is shared by the team's Kainins: kept under the one that runs it (tips_11). */
const runsWeakness = (battle: any, k: Entity): boolean => stateOf(battle).weakOwners.some(o => o.id === k.id);
export const weaknessOn = (v: Entity, k: Entity): number => stacksOn(v, WEAK_ID, k.id);

function setWeakness(battle: any, k: Entity, v: Entity, n: number, skill: string): void {
  const before = weaknessOn(v, k);
  const stacks = setStackedStatus(v, weakDef(), n, KAININ.weakCap, k.id, []);
  if (stacks !== before) battle.trace.push({ t: "STACKS", id: v.id, src: k.id, status: WEAK_ID, name: "弱点", stacks, before, skill, ref: "buff_3291_1" });
}

function onEnemyTurnEnd(battle: any, k: Entity, ctx: any): void {
  const v: Entity | undefined = ctx?.actor;
  if (!v?.alive || v.teamId === k.teamId || !isRealTurn(ctx.type) || untargetableInBetting(v)) return;
  battle.rng.expect("kainin329_turn_weakness");
  if (battle.rng.testHit(KAININ.turnWeak)) setWeakness(battle, k, v, weaknessOn(v, k) + 1, FOLLOW);
}

// ───────────────────────── 影出 ─────────────────────────

/** Kainins whose 100% hit (40% DEF ignored) is being resolved. */
const piercing = new WeakSet<Entity>();
/** Kainins whose latest normal attack consumed Weakness. */
const burst = new WeakSet<Entity>();

function pierce(ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!src || !dst || !res || !piercing.has(src) || ctx.input.type !== DamageType.NORMAL) return;
  const old = Number(res.defenseMultiplier), def = Math.max(0, dst.prop("def"));
  if (!(old > 0) || !(def > 0)) return;
  const next = DEF_CONSTANT / (DEF_CONSTANT + def * (1 - KAININ.defIgnore));
  res.final *= next / old;
  res.defenseMultiplier = next;
}

async function burstAll(battle: any, k: Entity, v: Entity, name: string, hurt: Entity[]): Promise<void> {
  setWeakness(battle, k, v, 0, name);
  burst.add(k);
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: name, target: v.id, effect: "消耗3层弱点：改为对敌方全体造成攻击120%伤害，不触发敌方御魂及被动" });
  await withEnemiesSuppressed(battle, k, { soul: true, passive: true }, () =>
    battle.withinResolution({ id: "HIT:" + name + "#1", type: "HIT" }, async () => {
      for (const foe of targetableFoes(battle, k)) {
        if (!foe.alive) continue;
        if (!hurt.includes(foe)) hurt.push(foe);
        await battle.damage(k, foe, k.prop("atk") * KAININ.burstRatio / 100, DamageType.NORMAL, 1, null);
      }
    }));
}

async function shadowStrike(battle: any, k: Entity, x: any, hurt: Entity[], primary?: Entity): Promise<void> {
  burst.delete(k);
  const v = primary?.alive && isVictim(k, primary) ? primary : targetableFoes(battle, k)[0];
  if (!v) return;
  const name = x.name ?? BASIC;
  const marks = isKainin(k) && runsWeakness(battle, k);
  if (marks && weaknessOn(v, k) + 1 >= KAININ.weakCap) return burstAll(battle, k, v, name, hurt);
  if (!hurt.includes(v)) hurt.push(v);
  const ratio = Number(x.damage?.[0]?.ratioMax ?? KAININ.basicRatio) / 100;
  await battle.withinResolution({ id: "HIT:" + name + "#1", type: "HIT" }, async () => {
    piercing.add(k);
    try { await battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL, 1, null); } finally { piercing.delete(k); }
  });
  if (marks && v.alive) setWeakness(battle, k, v, weaknessOn(v, k) + 1, name);
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "329_01") return null;
  return { kind: "KAININ329_STRIKE", run: (battle, k, hurt, primary) => shadowStrike(battle, k, x, hurt, primary) };
}

// ───────────────────────── 影回 ─────────────────────────

/** Kainins inside a chain of follow-up attacks (one loop drives the whole chain). */
const chaining = new WeakSet<Entity>();

/** Chance to repeat her normal attack; +50% while the Stealth bonus is unspent. */
export const repeatChance = (k: Entity): number =>
  KAININ.repeat + (hasStealth(k) && noteValue(k, N_BONUS) !== null ? KAININ.stealthRepeat : 0);

/** Next attack of the chain: another random enemy after a burst, the same target on a successful roll, else null. */
function nextTarget(battle: any, k: Entity, v: Entity, repeats: number): { target: Entity; repeats: number } | null {
  if (burst.has(k)) {
    const others = targetableFoes(battle, k).filter(e => e.id !== v.id);
    if (others.length) {
      battle.rng.expect("kainin329_other_target");
      return { target: battle.rng.pick(others) as Entity, repeats: 0 };
    }
  }
  if (!v.alive || untargetableInBetting(v) || repeats >= KAININ.repeatMax) return null;
  battle.rng.expect("kainin329_repeat");
  return battle.rng.testHit(repeatChance(k)) ? { target: v, repeats: repeats + 1 } : null;
}

async function followUps(battle: any, k: Entity, first: Entity, skill: any): Promise<void> {
  let step: { target: Entity; repeats: number } = { target: first, repeats: 0 };
  for (let n = 0; n < CHAIN_LIMIT; n++) {
    if (!k.alive || passiveSuppressed(k) || isActionPrevented(k.statusDefs())) return;
    const next = nextTarget(battle, k, step.target, step.repeats);
    if (!next) return;
    battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: FOLLOW, target: next.target.id, repeats: next.repeats,
      effect: next.repeats ? "对同一目标再次普攻" : "消耗弱点后：普攻另一随机敌方目标" });
    burst.delete(k);
    await battle.runPseudoTurn(k, TurnType.PSEUDO_TURN, { skill, target: next.target });
    step = next;
  }
}

async function onBasicEnd(battle: any, k: Entity, ctx: any): Promise<void> {
  if (ctx?.actor?.id !== k.id || ctx.skill?.ir?.id !== "329_01" || chaining.has(k)) return;
  const v: Entity | undefined = ctx.target;
  if (!v || v.teamId === k.teamId) return;
  chaining.add(k);
  try { await followUps(battle, k, v, ctx.skill); } finally { chaining.delete(k); }
  setNote(k, N_BONUS, null);
}

// ───────────────────────── 潜影 ─────────────────────────

function afterCast(battle: any, self: Entity, x: any, target?: Entity): boolean {
  if (!bettingActive() || x?.id !== "329_03" || !isKainin(self)) return false;
  const ally = target?.alive && target.teamId === self.teamId ? target : self;
  const turns = KAININ.stealthTurns + (inOwnTurn(battle, self) ? 1 : 0);
  // A recast moves the guard.
  for (const e of battle.teams[self.teamId].aliveAll() as Entity[]) {
    for (const st of e.statuses.filter(s => s.def.id === GUARD_ID && s.sourceId === self.id)) e.expireStatus(st);
  }
  setStackedStatus(ally, guardDef(), 1, 1, self.id, [], turns);
  setStackedStatus(self, stealthDef(), 1, 1, self.id,
    [{ prop: "efr", value: KAININ.res, mode: "FIXED" }, { prop: "spd", value: KAININ.spd, mode: "FIXED" }], turns);
  setNote(self, N_BONUS, 1);
  for (const [dst, def] of [[ally, guardDef()], [self, stealthDef()]] as const) {
    battle.trace.push({ t: "STATUS_APPLY", src: self.id, dst: dst.id, status: def.id, name: def.name, category: def.category, duration: turns, known: true, skill: STEALTH });
  }
  return true;
}

/** First attack on a guarded ally: the guard is spent, the ambush waits for the end of the attacker's action. */
function onGuardedHit(battle: any, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target;
  if (!src || !dst || src.teamId === dst.teamId || String(ctx.input.skillTag ?? "").startsWith(STATUS_TICK_TAG)) return;
  if (!currentSkillOf(battle, src)) return;
  for (const st of dst.statuses.filter(s => s.def.id === GUARD_ID)) {
    const kainin = entityById(battle, st.sourceId);
    dst.expireStatus(st);
    if (kainin) patchState(battle, { ambushes: [...stateOf(battle).ambushes, { kainin, attacker: src }] });
  }
}

async function onAttackerDone(battle: any, ctx: any): Promise<void> {
  const mine = stateOf(battle).ambushes.filter(a => a.attacker.id === ctx?.actor?.id);
  if (!mine.length) return;
  patchState(battle, { ambushes: stateOf(battle).ambushes.filter(a => !mine.includes(a)) });
  for (const a of mine) await ambush(battle, a);
}

async function ambush(battle: any, { kainin: k, attacker: v }: Ambush): Promise<void> {
  if (!k.alive || !v.alive || untargetableInBetting(v)) return;
  if (isActionPrevented(k.statusDefs())) {
    battle.trace.push({ t: "PASSIVE_SKIPPED", actor: k.id, skill: STEALTH, target: v.id, reason: "ACTION_PREVENTED" });
    return;
  }
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: STEALTH, target: v.id, effect: "暗中守护目标首次受到攻击：偷袭攻击来源" });
  const res = await battle.withinResolution({ id: "HIT:" + STEALTH + "#1", type: "HIT" }, () =>
    battle.damage(k, v, k.prop("atk") * KAININ.ambushRatio / 100, DamageType.NORMAL, 1, null));
  setNote(k, N_BONUS, null);
  if (!k.alive) return;
  const dealt = Number(res?.applied ?? 0) + Number(res?.absorbed ?? 0);
  if (dealt > 0) await battle.heal(k, k, dealt, { recover: true });
  const turns = KAININ.confuseTurns + (inOwnTurn(battle, v) ? 1 : 0);
  await applyContested(battle, k, v, bearerTurnControl("confuse"), KAININ.confuse, turns, [], { skill: STEALTH, ref: "tips_103" });
  shiftBar(battle, k, KAININ.bar, STEALTH);
}

// ───────────────────────── AI, install ─────────────────────────

/** KB AI row 329. */
function ruleSkill(_battle: any, k: Entity): { skill: any; rule: string } | null {
  if (!bettingActive() || !isKainin(k)) return null;
  return hasStealth(k)
    ? { skill: skillById(k, "329_01"), rule: "海忍: 有潜影 → 影出 (KB AI)" }
    : { skill: skillById(k, "329_03"), rule: "海忍: 无潜影 → 潜影 (KB AI)" };
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isKainin);
  if (!units.length) return [];
  installTurnTracker(battle);
  patchState(battle, { weakOwners: units.filter((k, i) => units.findIndex(u => u.teamId === k.teamId) === i) });
  ensureGlobalHandler(battle, "betting:329:pierce", EV.BEFORE_DAMAGE, ctx => pierce(ctx));
  ensureGlobalHandler(battle, "betting:329:guard", EV.AFTER_DAMAGE, ctx => onGuardedHit(battle, ctx));
  // ACTION_END covers attacks that end without SKILL_END.
  for (const code of [EV.SKILL_END, EV.ACTION_END]) {
    ensureGlobalHandler(battle, "betting:329:ambush:" + code, code, ctx => onAttackerDone(battle, ctx));
  }
  return units.map(k => {
    // Not passive for the bus: a sealed 影回 still lets the attack use up the Stealth bonus (followUps checks the seal).
    registerOwnerHandler(battle, "betting:329:follow:" + k.id, k.id, EV.SKILL_END, ctx => onBasicEnd(battle, k, ctx), "SELF", { passive: false });
    if (runsWeakness(battle, k)) {
      registerOwnerHandler(battle, "betting:329:turn-weakness:" + k.id, k.id, EV.TURN_END, ctx => onEnemyTurnEnd(battle, k, ctx), "ALL");
    }
    return { entityId: k.id, mechanic: "影出 100% (ignores 40% DEF), Weakness: 3 stacks → 120% on all · 影回 30% repeat (max 3 per target), another random enemy after a burst, 30% Weakness at enemy turn end · 潜影 guard + Stealth, ambush 100% + recover + Confusion + 50% bar · KB AI (hand-written)" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "329_01": { note: "影出: one 100% hit (L5) on the target; Weakness and the 120% burst run in betting-kainin329.ts (compiled 80% + 120% on every enemy removed)",
      patch: { damage: [{ ratio: 100, ratioMax: 100, type: "NORMAL", base: "atk" }], targeting: ["敌方目标"], statusRefConditionOnly: [0, 1] } },
    "329_02": { note: "影回: follow-ups and turn-end Weakness run in betting-kainin329.ts", patch: { statusRefConditionOnly: [0] } },
    "329_03": { note: "潜影: guard, Stealth and ambush run in betting-kainin329.ts (compiled immediate hit / Confusion / Stealth removed); targets one ally",
      patch: { damage: [], controlRefs: [], statusRefConditionOnly: [0], targeting: ["友方目标"] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  install,
};
