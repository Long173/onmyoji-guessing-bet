// compile/betting-otakemaru333.ts — 大岳丸 (SSR 333, Global "Otakemaru") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 333_01..333_03 (+ upgrade lines), buffs 3332_1 覆土之力 / 3334_1 无尽剑狱, tips_109 放逐,
// tips_9 协战; vdlonmyoji hero/333.json (user-trusted): sub-skill 3334 麓鸣·斩 and the awakened 麓鸣·轰 ("使下3次协战概率提升至100%，
// 并继承伤害强化效果"), both missing from the KB; onmyojicltl (official text of 2025-12-10): same; kamigame.jp 大嶽丸 (2022-08-10,
// no longer maintained): "効果抵抗に関係なく、確実に放逐する". KB AI row 333.
// Before this module: the target was neither banished nor left out of the wave and took the rock at once, 覆土之力 had no effect,
// and the borrowed stats, the bar gain, 麓鸣·斩, the assists and the added rock damage were missing.
//   麓鸣·轰 (333_01) · 125% ATK (L5). While the own prison is open it is 麓鸣·斩: 125% that triggers no soul or passive of the
//        target and is added to the coming rock; 50% to assist an ally's basic attack, certain for the first 3 assists of a prison.
//   覆土之术 (333_02, passive) · battle start: 覆土之力, -40% damage taken (L5).
//   无尽剑狱 (333_03, 3 onibi, not while the own prison is open) · banishes the target until the end of Otakemaru's next turn;
//        Otakemaru gains 30% of its initial ATK and DEF meanwhile (at most 50% of the own ones). Then the stone wave: 312% ATK (L3)
//        on every enemy, 10% less per target already hit.
//        Closing: a rock on the banished one, 358% ATK + 12% of the wave's damage (L5) + the damage of 麓鸣·斩 (each at most 600% ATK),
//        no soul or passive of the target, not shared; Otakemaru +70% bar (L4), the gained stats go.
//        It closes at once when Otakemaru falls or every other enemy is down. One enemy left or a target immune to control: no
//        prison, the wave deals double damage to that target.
//   Banished (tips_109): cannot act or be picked, bar position frozen, passives and souls off, immune to damage, healing, buffs
//        and debuffs. It still counts for victory.
// AI · KB rows, compiled: 无尽剑狱 whenever affordable and no prison is open; else the basic, a unit below 20% HP first. The target
//        row of 无尽剑狱 (highest current HP, points and not percent, as in the duel note) did not compile: written here.
// Readings (unverified):
//   · Contested by effect RES (user ruling 2026-12-31); an immunity to control, debuffs or banishment stops it too.
//   · The wave's falloff is additive (100%, 90%, 80%...), in field order; a target that cannot be banished is hit first.
//   · The added damage joins the rock before crit and DEF. The wave share and the slashes have their own 600% cap.
//   · The rock is normal damage (the text does not call it indirect): it can crit and triggers Otakemaru's souls.
//   · The rock also falls when the prison closes because Otakemaru is defeated.
//   · Otakemaru hidden by an ally (Kuzunoha) or sealed (Susanoo) has no turn left to end the prison: it closes at once, rock included.
//   · "Every other enemy": shikigami, banished or not, and summons that can be picked.
//   · Assists answer basics of allies' real turns only, like every assist kit here. They come from an active skill: passive
//     suppression does not stop them. 覆土之力 stays once given.
//   · A cast forced while the prison is open does nothing.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, findImmuneStatus, isActionPrevented } from "../kernel/status.ts";
import { reportResist, rollStatusContest } from "../kernel/resist.ts";
import type { ActiveStatus, StatusDef } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { DamageInput } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  PERSIST, bettingActive, ensureGlobalHandler, entityById, isSummonUnit, isVictim, markDef, noteValue, registerOwnerHandler,
  setNote, shiftBar, skillById, targetableFoes, untargetableInBetting,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { castRecordOf } from "./cast-record.ts";

export const OTAKEMARU = Object.freeze({
  basicRatio: 125, assistP: 0.5, sureAssists: 3, armor: 0.4,
  steal: 0.3, stealCap: 0.5, waveRatio: 312, falloff: 0.1, blockedFactor: 2,
  rockRatio: 358, waveShare: 0.12, extraCap: 6, closeBar: 0.7,
});
export const ARMOR_ID = "bet:3332_1", PRISON_ID = "bet:3334_1", POWER_ID = "bet:333_power";
const BASIC = "333_01", PASSIVE = "333_02", PRISON = "333_03";
const PRISON_NAME = "无尽剑狱", SLASH_NAME = "麓鸣·斩";
/** healTarget and the on-field checks of other kits read this prefix. */
const OFF_FIELD = "offField:form:";
/** Off-field notes of banishments that end by themselves: an enemy's prison (109) and Gaki's swallow (2143). */
const BANISH_NOTES: ReadonlySet<string> = new Set(["109", "2143"]);
/** Bar position of the banished unit ("none" = it was not on the bar). */
const N_POS = "otakemaru333:pos=";
/** Before every handler that shares or moves damage. */
const FIRST = 1000;

const armorDef = (): StatusDef => markDef({ id: ARMOR_ID, name: "覆土之力", category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】受到的伤害下降40%" }, StatusBook);
const powerDef = (): StatusDef => markDef({ id: POWER_ID, name: PRISON_NAME + "·属性", category: StatusCategory.COMMON_MARK,
  desc: "剑狱开启期间，获得目标初始攻击和防御的30%（不超过自身初始攻击和防御50%）" }, StatusBook);
const BANISH_DESC = "放逐：无法动作，不可被选中，行动条位置被锁定，被动技能及配戴御魂效果失效，免疫伤害、治疗、增益及减益效果。";
/** A general mark: neither control cleanses nor debuff dispels of other kits can take it off. */
const prisonDef = (): StatusDef => markDef({ id: PRISON_ID, name: PRISON_NAME, category: StatusCategory.COMMON_MARK, desc: BANISH_DESC,
  preventsAction: true, locksTimeline: true, suppressPassive: true, suppressSoul: true, banish: true,
  immuneTo: ["DAMAGE", "DEBUFF", "CONTROL", "BANISH"] }, StatusBook);
/** What an immunity of the target is checked against (never applied itself). */
const ATTEMPT: StatusDef = Object.freeze({ id: PRISON_ID, name: PRISON_NAME, category: StatusCategory.DEBUFF_MARK, desc: BANISH_DESC,
  dispellable: false, removable: false, preventsAction: true, preventsSkill: false, forcesBasicAttack: false, suppressPassive: true,
  suppressSoul: true, locksTimeline: true, durationPolicy: "GLOBAL", banish: true }) as StatusDef;

export const isOtakemaru = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE) && !!skillById(e, PRISON);
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;

// ───────────────────────── the prison ─────────────────────────

interface Prison {
  readonly targetId: number;
  /** Own turn ends still to come before the regular closing. */
  readonly turnEnds: number;
  readonly sureAssists: number;
  readonly waveDamage: number;
  readonly slashDamage: number;
}
const prisons = new WeakMap<Entity, Prison>();
/** Otakemarus whose wave / slash is being resolved: "all others down" waits until its damage is counted. */
const resolving = new WeakSet<Entity>();

const update = (o: Entity, change: (p: Prison) => Partial<Prison>): void => {
  const p = prisons.get(o);
  if (p) prisons.set(o, Object.freeze({ ...p, ...change(p) }));
};
export const isImprisoned = (v: Entity): boolean => v.hasStatus(PRISON_ID);
export const prisonerOf = (battle: any, o: Entity): Entity | null => entityById(battle, prisons.get(o)?.targetId ?? null);

/** Another living enemy besides `v`: any shikigami, or a summon that can be picked. */
const hasOtherFoe = (battle: any, o: Entity, v: Entity): boolean => {
  const team = battle.teams[1 - o.teamId];
  return [...team.aliveMembers(), ...team.targetableSummons()].some((e: Entity) => e !== v);
};

const guarded = new WeakSet<Entity>();
/** Every status goes through Entity.addStatus: buffs and debuffs stop there while the unit is banished. */
function guardStatuses(battle: any, v: Entity): void {
  if (guarded.has(v)) return;
  guarded.add(v);
  const add = v.addStatus.bind(v);
  v.addStatus = (def, sourceId, stacks = 1, duration = 1, effects = [], cap = null): ActiveStatus => {
    if (!isImprisoned(v) || !/^(BUFF|DEBUFF)/.test(String(def.category))) return add(def, sourceId, stacks, duration, effects, cap);
    battle.trace.push({ t: "IMMUNE", src: sourceId, dst: v.id, status: def.id, name: def.name, by: PRISON_ID, kind: "OFF_FIELD" });
    return { def, sourceId, stacks, cap, remaining: duration, effects: [], tag: "blocked:" + def.id };
  };
}

function banish(battle: any, o: Entity, v: Entity): void {
  const pos: number | undefined = battle.timeline.get(v.id)?.pos;
  guardStatuses(battle, v);
  v.addStatus(prisonDef(), o.id, 1, PERSIST, [], 1);
  setNote(v, N_POS, pos ?? "none");
  setNote(v, OFF_FIELD, "109");
  v.setTargetable(false, "BANISHED");
  battle.timeline.remove(v.id);   // position frozen: it goes back there when the prison closes
  battle.trace.push({ t: "STATUS_APPLY", src: o.id, dst: v.id, status: PRISON_ID, name: PRISON_NAME, category: StatusCategory.DEBUFF_MARK, duration: 1, ref: "buff_3334_1", known: true, skill: PRISON_NAME });
}

function release(battle: any, v: Entity, reason: string): void {
  const st = v.statuses.find(s => s.def.id === PRISON_ID);
  if (!st) return;
  const pos = noteValue(v, N_POS);
  v.expireStatus(st);
  setNote(v, N_POS, null);
  setNote(v, OFF_FIELD, null);
  v.setTargetable(true, "PRISON_CLOSED");
  if (v.alive && pos !== null && pos !== "none" && !battle.timeline.has(v.id)) battle.timeline.add(v.id, () => v.speed, Number(pos));
  battle.trace.push({ t: "STATUS_EXPIRE", id: v.id, status: PRISON_ID, name: PRISON_NAME, reason });
}

/** 30% of the target's initial ATK and DEF, at most 50% of the own initial ones. */
function gainStats(o: Entity, v: Entity): void {
  const share = (prop: "atk" | "def"): number => Math.min(OTAKEMARU.steal * v.base[prop], OTAKEMARU.stealCap * o.base[prop]);
  o.addStatus(powerDef(), o.id, 1, PERSIST, (["atk", "def"] as const).map(prop => ({ prop, value: share(prop), mode: "FIXED" as const })), 1);
}

function loseStats(o: Entity): void {
  for (const st of o.statuses.filter(s => s.def.id === POWER_ID)) o.expireStatus(st);
}

/** Opens the prison on `v`; false = one enemy left, a resisted attempt or an immune target (double wave damage). */
async function openPrison(battle: any, o: Entity, v: Entity): Promise<boolean> {
  if (!hasOtherFoe(battle, o, v)) return false;
  const contest = rollStatusContest(battle, o, v, ATTEMPT, null, "status_prob:otakemaru333", "resist:otakemaru333");
  if (contest.outcome !== "LAND") {
    await reportResist(battle, o, v, ATTEMPT, contest, { probability: null, duration: 1, ref: PRISON_ID, skill: PRISON_NAME });
    return false;
  }
  const imm = findImmuneStatus(v, ATTEMPT, battle.policies?.immune?.debuffCoversControl ?? true);
  if (imm) {
    battle.trace.push({ t: "IMMUNE", src: o.id, dst: v.id, status: PRISON_ID, name: PRISON_NAME, by: imm.def.id, kind: imm.kind, consumed: imm.consumed, skill: PRISON_NAME });
    return false;
  }
  banish(battle, o, v);
  gainStats(o, v);
  prisons.set(o, Object.freeze({
    targetId: v.id, turnEnds: inOwnTurn(battle, o) ? 2 : 1, sureAssists: OTAKEMARU.sureAssists, waveDamage: 0, slashDamage: 0,
  }));
  return true;
}

// ───────────────────────── damage ─────────────────────────

/** Damage of the falling rock: cannot be shared. */
const unshared = new WeakSet<DamageInput>();

/** One hit that triggers no soul and no passive of `v`; returns the damage dealt. */
async function silentHit(battle: any, o: Entity, v: Entity, base: number, isShared: boolean): Promise<number> {
  const input: DamageInput = { source: o, target: v, base, rate: 1, type: DamageType.NORMAL };
  if (!isShared) unshared.add(input);
  const bus = battle.bus, prev = bus.suppressProvider;
  bus.suppressProvider = (id: number) => (id === v.id ? { passive: true, soul: true } : prev?.(id) ?? { passive: false, soul: false });
  try { return Number((await dealDamage(battle, input)).final) || 0; } finally { bus.suppressProvider = prev; }
}

/** The prison closes: the target is back, the rock falls on it, Otakemaru gains bar and loses the stats. */
async function closePrison(battle: any, o: Entity, reason: string): Promise<void> {
  const p = prisons.get(o), v = prisonerOf(battle, o);
  if (!p) return;
  prisons.delete(o);
  if (v) release(battle, v, reason);
  if (v?.alive) {
    const atk = o.prop("atk"), cap = OTAKEMARU.extraCap * atk;
    const base = atk * OTAKEMARU.rockRatio / 100 + Math.min(cap, OTAKEMARU.waveShare * p.waveDamage) + Math.min(cap, p.slashDamage);
    await battle.withinResolution({ id: "HIT:落石#1", type: "HIT" }, () => silentHit(battle, o, v, base, false));
  }
  if (o.alive) shiftBar(battle, o, OTAKEMARU.closeBar, PRISON_NAME);
  loseStats(o);
}

/** Runs a wave or a slash, then closes the prison if nobody else is left. */
async function resolveThenCheck(battle: any, o: Entity, run: () => Promise<void>): Promise<void> {
  resolving.add(o);
  try { await run(); } finally { resolving.delete(o); }
  await closeIfAlone(battle, o);
}

async function closeIfAlone(battle: any, o: Entity): Promise<void> {
  const v = prisonerOf(battle, o);
  if (v && !resolving.has(o) && !hasOtherFoe(battle, o, v)) await closePrison(battle, o, "被放逐目标之外的敌方全部死亡");
}

/** The stone wave; `blocked` = the target that could not be banished (hit first, double damage). */
async function stoneWave(battle: any, o: Entity, x: any, hurt: Entity[], blocked: Entity | null): Promise<void> {
  const foes = targetableFoes(battle, o);
  const order = blocked ? [blocked, ...foes.filter(f => f !== blocked)] : foes;
  hurt.push(...order);
  let hitCount = 0;
  await battle.withinResolution({ id: "HIT:" + x.name + "#1.1", type: "HIT" }, async () => {
    for (const f of order) {
      if (!f.alive) continue;
      const factor = Math.max(0, 1 - OTAKEMARU.falloff * hitCount) * (f === blocked ? OTAKEMARU.blockedFactor : 1);
      hitCount++;
      const res = await battle.damage(o, f, o.prop("atk") * OTAKEMARU.waveRatio / 100 * factor, DamageType.NORMAL, 1, null);
      update(o, p => ({ waveDamage: p.waveDamage + (Number(res?.final) || 0) }));
    }
  });
}

async function castPrison(battle: any, o: Entity, x: any, hurt: Entity[], primary?: Entity): Promise<void> {
  if (!primary?.alive || prisons.has(o)) return;
  const blocked = !untargetableInBetting(primary) && await openPrison(battle, o, primary) ? null : primary;
  await resolveThenCheck(battle, o, () => stoneWave(battle, o, x, hurt, blocked));
}

async function castBasic(battle: any, o: Entity, x: any, hurt: Entity[], primary?: Entity): Promise<void> {
  const v = primary?.alive && isVictim(o, primary) ? primary : targetableFoes(battle, o)[0];
  if (!v) return;
  hurt.push(v);
  const base = o.prop("atk") * OTAKEMARU.basicRatio / 100;
  await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, async () => {
    if (!prisons.has(o)) { await battle.damage(o, v, base, DamageType.NORMAL, 1, null); return; }
    battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: SLASH_NAME, target: v.id, effect: "剑狱开启：『麓鸣·轰』替换为『麓鸣·斩』" });
    await resolveThenCheck(battle, o, async () => {
      const dealt = await silentHit(battle, o, v, base, true);
      update(o, p => ({ slashDamage: p.slashDamage + dealt }));
    });
  });
}

function damageHook(x: any): Hook | null {
  if (!bettingActive()) return null;
  if (x?.id === BASIC) return { kind: "OTAKEMARU333_BASIC", run: (battle, o, hurt, primary) => castBasic(battle, o, x, hurt, primary) };
  if (x?.id === PRISON) return { kind: "OTAKEMARU333_PRISON", run: (battle, o, hurt, primary) => castPrison(battle, o, x, hurt, primary) };
  return null;
}

const gate = (_battle: any, self: Entity, sk: any): string | null =>
  (bettingActive() && sk?.ir?.id === PRISON && prisons.has(self) ? "PRISON_OPEN" : null);

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== PRISON || !cands.length || !isOtakemaru(self)) return null;
  return { target: cands.reduce((a, b) => (b.hp > a.hp ? b : a)), rule: "大岳丸: 优先选择当前血量最高的敌方单位 (KB)" };
}

// ───────────────────────── assists, closing ─────────────────────────

/** The skill that ended was a normal attack (an onibi-short skill falls back to one). */
const wasBasic = (actor: Entity, sk: any): boolean =>
  /_01s?$/.test(String(sk?.ir?.id ?? "")) || !!castRecordOf(actor, sk?.name)?.fellBack;

async function onAllyBasic(battle: any, o: Entity, ctx: any): Promise<void> {
  const { actor, skill, target, type } = ctx ?? {};
  const p = prisons.get(o);
  if (!bettingActive() || !p || !actor || actor.id === o.id || actor.teamId !== o.teamId || !isRealTurn(type)) return;
  if (!target?.alive || target.teamId === o.teamId || untargetableInBetting(target)) return;
  const basic = skillById(o, BASIC);
  if (!basic || !wasBasic(actor, skill) || isActionPrevented(o.statusDefs())) return;
  const isSure = p.sureAssists > 0;
  if (!isSure) {
    battle.rng.expect("otakemaru333_assist");
    if (!battle.rng.testHit(OTAKEMARU.assistP)) return;
  }
  update(o, q => ({ sureAssists: Math.max(0, q.sureAssists - 1) }));
  battle.trace.push({ t: "ASSIST", actor: o.id, ally: actor.id, target: target.id, skill: SLASH_NAME, chance: isSure ? 1 : OTAKEMARU.assistP, clause: "麓鸣·斩：获得50%概率协战（剑狱开启后下3次为100%）" });
  await battle.runPseudoTurn(o, TurnType.PSEUDO_TURN, { skill: basic, target });
}

async function onTurnEnd(battle: any, ctx: any): Promise<void> {
  const o: Entity | undefined = ctx?.actor;
  if (!bettingActive() || !o || !isRealTurn(ctx.type) || !prisons.has(o)) return;
  update(o, p => ({ turnEnds: p.turnEnds - 1 }));
  if (prisons.get(o)!.turnEnds <= 0) await closePrison(battle, o, "大岳丸下一个回合结束");
}

/** Hidden by an ally or sealed (not banished by an enemy): no own turn would ever end the prison, so it closes at once. */
const hasLeftField = (o: Entity): boolean => !o.alive || (o.notes ?? []).some(n => n.startsWith(OFF_FIELD) && !BANISH_NOTES.has(n.slice(OFF_FIELD.length)));

async function onActionEnd(battle: any, units: readonly Entity[]): Promise<void> {
  if (!bettingActive()) return;
  for (const o of units) if (prisons.has(o) && hasLeftField(o)) await closePrison(battle, o, "大岳丸离场");
}

async function onDeath(battle: any, units: readonly Entity[], ctx: any): Promise<void> {
  const dead: Entity | undefined = ctx?.target;
  if (!bettingActive() || !dead || dead.alive) return;
  for (const o of units) {
    const v = prisonerOf(battle, o);
    if (!v) continue;
    if (dead === v) {   // defeated inside (HP loss): no rock left to fall
      prisons.delete(o);
      release(battle, v, "DEFEATED");
      loseStats(o);
    } else if (dead === o) await closePrison(battle, o, "大岳丸死亡");
    else await closeIfAlone(battle, o);
  }
}

function giveArmor(battle: any, o: Entity): void {
  if (!bettingActive() || o.hasStatus(ARMOR_ID)) return;
  const def = armorDef();
  o.addStatus(def, o.id, 1, PERSIST, [{ prop: "dmgTakenD", value: -OTAKEMARU.armor, mode: "FIXED" }], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: o.id, dst: o.id, status: ARMOR_ID, name: def.name, category: def.category, duration: PERSIST, ref: "buff_3332_1", known: true, skill: "覆土之术" });
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const units = bettingActive() ? entities.filter(isOtakemaru) : [];
  if (!units.length) return [];
  installTurnTracker(battle);
  // Global: the prison comes from an active skill and must still close when Otakemaru is sealed or defeated.
  ensureGlobalHandler(battle, "betting:333:turn-end", EV.TURN_END, (ctx: any) => onTurnEnd(battle, ctx));
  ensureGlobalHandler(battle, "betting:333:left-field", EV.ACTION_END, () => onActionEnd(battle, units));
  ensureGlobalHandler(battle, "betting:333:death", EV.DEATH, (ctx: any) => onDeath(battle, units, ctx));
  if (!battle.bus.hasHandler("betting:333:unshared")) {
    battle.bus.register({ id: "betting:333:unshared", ownerId: 0, code: EV.BEFORE_DAMAGE, range: "ALL", priority: FIRST, passive: false,
      fn: async (ctx: any) => { if (ctx?.result && unshared.has(ctx.input)) ctx.result.canBeShared = false; } });
  }
  return units.map(o => {
    registerOwnerHandler(battle, "betting:333:armor:" + o.id, o.id, EV.BATTLE_START, () => giveArmor(battle, o));
    registerOwnerHandler(battle, "betting:333:assist:" + o.id, o.id, EV.SKILL_END, (ctx: any) => onAllyBasic(battle, o, ctx), "ALL", { passive: false });
    return { entityId: o.id, mechanic: "覆土之力 -40% damage taken · 无尽剑狱: banish until the end of the next own turn, +30% of the target's initial ATK / DEF (cap 50% own), wave 312% -10% per target (x2 when not opened), rock 358% + 12% wave + slashes, +70% bar · 麓鸣·斩 silent 125%, assists 3 x 100% then 50%" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "333_02": { note: "覆土之术: 覆土之力 (-40% damage taken) is given by betting-otakemaru333.ts", patch: { statusRefConditionOnly: [0] } },
    "333_03": { note: "无尽剑狱: banish, borrowed stats, wave and rock run in betting-otakemaru333.ts (compiled: the rock fell at once, nobody was banished)", patch: { statusRefConditionOnly: [0, 1], castGate: null } },
  }),
  damageHook,
  gate,
  target,
  install,
};
