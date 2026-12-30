// compile/betting-orochi325.ts — 八岐大蛇 (SSR 325, Global "Orochi") at max skill level. MAX (betting) mode only.
// Not 神堕八岐大蛇 383 (betting-fallen-god-orochi.ts).
//
// Sources: data/kb/shikigami.full.json 325_01..325_03 (+ upgrades), buffs 3251_1 魔 (Demon) / 3253_1 五感尽失 (Loss of
// Senses) / 3255_1 不洁之力 (Unclean Power), tips_15 维持, tips_3252 转化 ("counts as defeated, cannot be revived"),
// tips_3253 蛇魔 (Serpent Demon: special summon, advances the onibi gauge); vdlonmyoji hero/325.json (sub-skills 3254
// 神愤之炎, 3255 八岐之影, 3256 毒液, 3257 凝视 — texts absent from the KB); data/kb/ai.json row 325; duel aiText "鬼火不足
// 才会放二技能，目标随机"; kamigame.jp Orochi page (per-snake bonuses add up; Gaze: this attack ignores 20% DEF).
//   魂魄碎裂 Soul Shatter (325_01) · 115% ATK (L4, compiled ratio). L5: with at least 1 Serpent Demon the attack ignores
//        20% of the target's DEF (凝视 Gaze).
//   不洁之力 Unclean Power (325_02, 0 onibi) · an ally shikigami gets Unclean Power for 2 of Orochi's turns: immune to
//        damage, +30% damage, +30 SPD; L5: it takes a new turn at once. When the mark ends the bearer is converted:
//        it counts as defeated, cannot be revived, and a Serpent Demon joins the team. An enemy shikigami killed by a
//        bearer also becomes a Serpent Demon of Orochi's team.
//        Serpent Demon: all panel stats of the converted unit + 20% of Orochi's; own turns, casts Venom.
//        L2 / L3: each living Serpent Demon gives Orochi and every Serpent Demon +20% DEF, +20% effect RES, +10 SPD.
//        L4: Orochi inherits the 4-piece soul effect of the first ally converted by Unclean Power.
//        Awakened: each attack of Orochi or a Serpent Demon puts 1 Demon on the target; at 3 it detonates for 211% of
//        Orochi's ATK (indirect); Orochi and the Serpent Demon with the lowest HP ratio each absorb that much HP.
//   神念之影 Shadow of Divine Thought (325_03, 3 onibi) · each Serpent Demon puts Loss of Senses (souls and passives
//        off) on a random enemy until the turn ends; 183% ATK (L4) to all enemies; then the 5 Serpent Demons with the
//        highest ATK use Venom once each on a random enemy.
//        L5 神愤之炎 Flames of Divine Wrath: no other ally shikigami alive (duels have no Onmyoji) ⇒ all remaining
//        onibi is spent as well, each point repeats the Venom round once.
//   毒液 Venom (3256) · 100% of the Serpent Demon's ATK; after the turn ends Orochi +10% action bar (each use).
//   AI (hand-written: the target of 325_02 is random in duels, not the KB "highest ATK ally") · 325_03 when affordable,
//        else 325_02 when it has a target, else Soul Shatter (KB rule "HP below 10% first", compiled).
// Readings (unverified):
//   · Gaze is a flat 20%, whatever the number of Serpent Demons.
//   · 维持 2 turns cast in his own turn = until the end of his 2nd following turn (same count as the other 维持 kits).
//   · Orochi dies ⇒ his running marks end at once (nobody counts them any more) and the bearers are converted.
//   · Panel stats (souls included, battle buffs not) are inherited; a Serpent Demon appears with full HP, action bar 0,
//     no souls, no passives, and does not use the summon slot. It never counts for victory (user ruling).
//   · "指定敌方式神" = the selected target of the cast the bearer kills with (user ruling 2026-12-24): other enemies killed by
//     the same all-enemy skill, and kills outside a skill (damage over time), convert nothing. Skipped when the victim
//     revives at once.
//   · Loss of Senses goes through the usual effect RES contest with Orochi's effect hit.
//   · A converted unit triggers "ally defeated" effects but is not the first blood of the battle.
//   · A Serpent Demon on its own turn attacks a random enemy.
// Not modelled: 八岐之影 (replaces 325_02 when alone or with 6+ Serpent Demons): it takes the Onmyoji's place and the KB AI
//   casts it only while the Onmyoji is present, so it never happens in a duel; 325_02 is simply blocked then.
import { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { healTarget } from "../kernel/damage.ts";
import { grantExtraTurn } from "../kernel/extra-turn.ts";
import { restoreStats } from "../kernel/steal.ts";
import { customSoulFor } from "../soul/custom-effects.ts";
import { installSoulEffects } from "../soul/effect-system.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, ensureGlobalHandler, noteValue, setNote, shiftBar, targetableFoes,
  entityById, applyContested, setStackedStatus, stacksOn, PERSIST,
} from "./betting-shared.ts";
import { castRecordOf } from "./cast-record.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { fourPieceOf } from "./betting-returner-ebisu.ts";
import { randomHitTarget } from "./betting-random-hit.ts";

export const OROCHI325 = Object.freeze({
  basicRatio: 115, gazeIgnore: 0.2,
  markTurns: 2, markDmg: 0.3, markSpd: 30,
  snakeShare: 0.2, snakeDef: 0.2, snakeEfr: 0.2, snakeSpd: 10, replaceAt: 6,
  demonCap: 3, demonRatio: 211,
  ultRatio: 183, venomUsers: 5,
  venomRatio: 100, venomBar: 0.1,
});
export const UNCLEAN_ID = "bet:3255_1", DEMON_ID = "bet:3251_1", SENSES_ID = "bet:3253_1";
export const VENOM_ID = "325_3256";
const VENOM = "毒液", SKILL2 = "不洁之力", SKILL3 = "神念之影", WRATH = "神愤之炎";
const N_SNAKE = "orochi325:snake-of=", N_SOUL = "orochi325:soul=";
const AURA_SRC = "orochi325:aura:";
const STATS = ["atk", "hp", "def", "spd", "cri", "crid", "efh", "efr"] as const;
/** Serpent Demon ids start here inside the team's 900+ block, away from the length-based ids of other summons. */
const SNAKE_ID_OFFSET = 20;
const DEF_CONSTANT = 300;
/** Souls without a hand-written installer whose effect can still fire after the battle start (data/kb/soul.json). */
const GENERIC_SOULS: ReadonlyMap<string, any> = new Map([
  ["招财猫", { id: 7, name: "招财猫", suit: "", type: 0, desc: "回合开始时，有50%的概率获得2点鬼火。" }],
  ["无刀取", { id: 56, name: "无刀取", suit: "", type: 0, desc: "回合结束后，永久提升15%的伤害，最高不超过45%。" }],
]);

const uncleanDef = () => markDef({ id: UNCLEAN_ID, name: "不洁之力", category: StatusCategory.BUFF_MARK, durationPolicy: "SOURCE_TURN",
  immuneTo: ["DAMAGE"], desc: "【增益、印记】免疫伤害，提升30%伤害和30点速度。此印记消失时，拥有者将被转化为蛇魔。携带者击败敌方式神时，将其转化为蛇魔。" }, StatusBook);
const demonDef = () => markDef({ id: DEMON_ID, name: "魔", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】叠加至3层时引爆，对目标造成八岐大蛇攻击211%的间接伤害，并使八岐大蛇和当前生命比例最低的蛇魔吸取等量生命值。" }, StatusBook);
/** GLOBAL, 1 = gone at the end of the running turn ("直到回合结束"). */
const sensesDef = () => markDef({ id: SENSES_ID, name: "五感尽失", category: StatusCategory.DEBUFF_MARK, durationPolicy: "GLOBAL",
  suppressSoul: true, suppressPassive: true, desc: "【减益、印记】式神所配戴御魂效果失效，式神被动技能失效。" }, StatusBook);

export const isOrochi325 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "325_02") && !!skillById(e, "325_03");
export const isSnake = (e: Entity): boolean => isSummonUnit(e) && noteValue(e, N_SNAKE) !== null;
const ownerOf = (battle: any, s: Entity): Entity | null => {
  const id = noteValue(s, N_SNAKE);
  return id === null ? null : entityById(battle, Number(id));
};
export const snakesOf = (battle: any, o: Entity): Entity[] =>
  ((battle.teams[o.teamId]?.summons ?? []) as Entity[]).filter(s => s.alive && noteValue(s, N_SNAKE) === String(o.id));
/** Living ally shikigami other than Orochi. */
const otherAllies = (battle: any, o: Entity): Entity[] =>
  (battle.teams[o.teamId].members as Entity[]).filter(m => m.alive && m.id !== o.id && !isSummonUnit(m));
const markFrom = (e: Entity, o: Entity) => e.statuses.find(s => s.def.id === UNCLEAN_ID && s.sourceId === o.id);
const ratioOf = (e: Entity): number => e.hp / Math.max(1, e.maxHp);
export const inheritedSoulOf = (o: Entity): string | null => noteValue(o, N_SOUL);

function pickRandom(battle: any, pool: Entity[], tag: string): Entity | null {
  if (pool.length <= 1) return pool[0] ?? null;
  battle.rng.expect("orochi325:" + tag);
  return battle.rng.pick(pool) ?? pool[0];
}

// ───────────────────────── Demon (awakened) ─────────────────────────

async function detonate(battle: any, o: Entity, v: Entity): Promise<void> {
  battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: "魔", effect: "魔叠加至3层引爆：攻击211%间接伤害", target: v.id });
  const res = await battle.damage(o, v, o.prop("atk") * OROCHI325.demonRatio / 100, DamageType.INDIRECT, 1, null);
  const absorbed = Number(res?.applied ?? 0);
  if (!(absorbed > 0)) return;
  if (o.alive) await healTarget(battle, o, o, absorbed);
  const low = snakesOf(battle, o).reduce<Entity | null>((best, s) => (!best || ratioOf(s) < ratioOf(best) ? s : best), null);
  if (low) await healTarget(battle, o, low, absorbed);
}

/** An attack of Orochi or a Serpent Demon landed on `v`: +1 Demon, detonation at 3. */
export async function addDemon(battle: any, o: Entity, v: Entity): Promise<void> {
  if (!o.alive || !v.alive || v.teamId === o.teamId) return;
  const next = stacksOn(v, DEMON_ID, o.id) + 1;
  const full = next >= OROCHI325.demonCap;
  setStackedStatus(v, demonDef(), full ? 0 : next, OROCHI325.demonCap, o.id, []);
  battle.trace.push({ t: "STACKS", id: v.id, status: DEMON_ID, name: "魔", stacks: next, reason: "ATTACK" });
  if (full) await detonate(battle, o, v);
}

// ───────────────────────── Venom ─────────────────────────

/** Venoms used in the running turn, per Orochi: each gives him +10% bar once the turn ends. */
const pendingBar = new WeakMap<Entity, number>();

export async function venom(battle: any, s: Entity, v: Entity | null, why: string): Promise<void> {
  const o = ownerOf(battle, s);
  if (!s.alive || !v?.alive || !o) return;
  battle.trace.push({ t: "SKILL_CAST", actor: s.id, skill: VENOM, cost: 0, target: v.id, hits: 1, reason: why });
  await battle.withinResolution({ id: "SKILL:" + VENOM, type: "SKILL" }, () =>
    battle.withinResolution({ id: "HIT:" + VENOM + "#1", type: "HIT" }, () =>
      battle.damage(s, v, s.prop("atk") * OROCHI325.venomRatio / 100, DamageType.NORMAL, 1, null)));
  pendingBar.set(o, (pendingBar.get(o) ?? 0) + 1);
  await addDemon(battle, o, v);
}

const makeVenomSkill = (): any => ({
  name: VENOM, cost: 0, selectable: true, index: 0,
  ir: Object.freeze({ id: VENOM_ID, charId: 325, name: VENOM, cost: 0, hits: 1, targeting: ["敌方目标"],
    damage: [{ ratio: OROCHI325.venomRatio, type: DamageType.NORMAL, base: "atk" }] }),
  pickTarget: (battle: any, s: Entity): Entity | null => {
    const v = pickRandom(battle, targetableFoes(battle, s), "venom_target");
    battle.trace.push({ t: "AI_TARGET", actor: s.id, skill: VENOM, mode: "ENEMY_ONE", pool: "ENEMY", rule: "蛇魔: 随机敌方", applied: !!v, chosen: v?.id ?? null });
    return v;
  },
  execute: async (battle: any, s: Entity, v: Entity): Promise<void> => {
    if (bettingActive()) await venom(battle, s, v, "蛇魔的回合");
  },
});

// ───────────────────────── Serpent Demons ─────────────────────────

/** L2 / L3: every living Serpent Demon strengthens Orochi and all Serpent Demons. */
function syncAura(battle: any, o: Entity): void {
  const snakes = snakesOf(battle, o), n = snakes.length, source = AURA_SRC + o.id;
  for (const e of [o, ...snakes]) {
    e.removeModifiersBySource(source);
    if (n === 0) continue;
    e.addModifier({ prop: "def", value: OROCHI325.snakeDef * n, mode: "ADD_RATE", source });
    e.addModifier({ prop: "efr", value: OROCHI325.snakeEfr * n, mode: "FIXED", source });
    e.addModifier({ prop: "spd", value: OROCHI325.snakeSpd * n, mode: "FIXED", source });
  }
}

/** Runs `create` with the team padded so that Battle.addSummon (length-based ids) gives a free Serpent Demon id. */
function withFreeSnakeId(battle: any, teamId: number, create: () => Entity | null): Entity | null {
  const team = battle.teams[teamId];
  const len = team.summons.length, slots = team.summonSlots, base = 900 + teamId * 50 + 1;
  const used = new Set((team.summons as Entity[]).map(s => s.id));
  let at = SNAKE_ID_OFFSET;
  while (used.has(base + at)) at++;
  const pads = Array.from({ length: Math.max(0, at - len) }, () => {
    const pad = new Entity(-1, "pad", teamId, {});
    pad.alive = false;
    return pad;
  });
  team.summons.push(...pads);
  team.summonSlots = Number.MAX_SAFE_INTEGER;   // a converted unit keeps its own place, not the summon slot
  try { return create(); } finally {
    team.summons.splice(len, pads.length);
    team.summonSlots = slots;
  }
}

/** A Serpent Demon with the panel of `from` + 20% of Orochi's panel. */
export function spawnSnake(battle: any, o: Entity, from: Entity): Entity | null {
  const base: Record<string, number> = Object.fromEntries(
    STATS.map(p => [p, Number(from.base[p] ?? 0) + Number(o.base[p] ?? 0) * OROCHI325.snakeShare]));
  const template: any = { id: o.id, teamId: o.teamId, base };
  const s = withFreeSnakeId(battle, o.teamId, () => battle.addSummon(template, {
    tipsId: "3253", name: "蛇魔", hp: null, inheritInitialStats: true, noAction: false, suppressSoul: true, suppressPassive: true,
    immuneTo: [], inherit: [], spdBonus: 0, onDefeatRevive: null, victoryRule: null, oncePerTarget: false, maxEntries: null,
    evidence: "3255_1：蛇魔继承其所有属性并额外附加八岐大蛇20%所有属性",
  }, { skills: [makeVenomSkill()] }));
  if (!s) return null;
  for (const p of ["cri", "crid", "efh", "efr"]) s.base[p] = base[p];
  s.caps.occupiesSummonSlot = false;
  setNote(s, N_SNAKE, o.id);
  syncAura(battle, o);
  return s;
}

/** L4: the 4-piece soul effect of the first converted ally (battle-start effects do not fire again). */
function inheritSoul(battle: any, o: Entity, from: Entity): void {
  if (inheritedSoulOf(o) !== null) return;
  const soul = fourPieceOf(from);
  setNote(o, N_SOUL, soul?.name ?? "");
  if (!soul || fourPieceOf(o)?.name === soul.name) return;
  const installer = customSoulFor(soul.name), generic = GENERIC_SOULS.get(soul.name);
  if (installer) installer({ battle, owner: o, soulId: soul.id, name: soul.name, fired: () => {} });
  else if (generic) {
    // The generic installer walks every wearer: show it a battle whose only member is Orochi.
    const teams = battle.teams.map((t: any) => Object.create(t, { members: { value: t.id === o.teamId ? [o] : [] } }));
    installSoulEffects(Object.create(battle, { teams: { value: teams } }), [{ soulId: generic.id, name: soul.name, pieces: 4, desc: generic.desc }], new Map([[generic.id, generic]]));
  }
  battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: SKILL2, effect: "继承首个被转化友方的四件套御魂效果：" + soul.name, target: from.id, supported: !!(installer || generic) });
}

/** 转化 of an ally: counts as defeated, no revive, a Serpent Demon joins the team. */
export async function convertAlly(battle: any, o: Entity, a: Entity): Promise<void> {
  if (!a.alive || isSummonUnit(a) || a.id === o.id) return;
  a.transformed = true;   // Battle.revive refuses transformed units
  a.alive = false; a.dead = true; a.hp = 0; a.hpZero = true;
  battle.timeline.remove(a.id);
  battle.recordKill(null, a.id);
  battle.trace.push({ t: "DEATH", id: a.id, killer: null, reason: "CONVERTED" });
  battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: SKILL2, effect: "不洁之力消失：友方转化为蛇魔（视同被击败，无法复活）", target: a.id });
  restoreStats(battle, a.id, "DEATH");
  spawnSnake(battle, o, a);
  inheritSoul(battle, o, a);
  await battle.bus.dispatch(EV.DEATH, { target: a, killerId: null }, a.id, a.teamId, (id: number) => battle.teamOf(id));
}

/** true when `v` is the selected target of the cast `killer` is resolving. */
function isSelectedTarget(battle: any, killer: Entity, v: Entity): boolean {
  const cast = [...(battle.resolutionStack ?? [])].reverse()
    .filter((s: any) => s?.type === "SKILL")
    .map((s: any) => castRecordOf(killer, String(s.id).replace(/^SKILL:/, "")))
    .find(Boolean);
  return cast?.targetId === v.id;
}

/** The enemy shikigami a bearer selected and killed joins Orochi's side as a Serpent Demon. */
function convertEnemy(battle: any, o: Entity, v: Entity): void {
  if (!v.dead || v.transformed || isSummonUnit(v)) return;
  v.transformed = true;
  battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: SKILL2, effect: "不洁之力携带者击败敌方式神：将其转化为蛇魔", target: v.id });
  spawnSnake(battle, o, v);
}

// ───────────────────────── casts ─────────────────────────

async function soulShatter(battle: any, o: Entity, x: any, hurt: Entity[], primary?: Entity): Promise<void> {
  const v = primary?.alive ? primary : targetableFoes(battle, o)[0];
  if (!v) return;
  hurt.push(v);
  const gazing = snakesOf(battle, o).length > 0;
  const def = Math.max(0, v.prop("def"));
  const pierce = gazing ? (DEF_CONSTANT + def) / (DEF_CONSTANT + def * (1 - OROCHI325.gazeIgnore)) : 1;
  if (gazing) battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: "凝视", effect: "蛇魔凝视目标：该次攻击无视20%防御", target: v.id });
  const ratio = Number(x.damage?.[0]?.ratioMax ?? OROCHI325.basicRatio) / 100;
  await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, () =>
    battle.damage(o, v, o.prop("atk") * ratio, DamageType.NORMAL, pierce, x.lifesteal ?? null));
  await addDemon(battle, o, v);
}

/** Flames of Divine Wrath: spends all remaining onibi, returns the number of extra Venom rounds. */
function spendForWrath(battle: any, o: Entity): number {
  if (otherAllies(battle, o).length) return 0;
  const pool = battle.teams[o.teamId].orbs, before = Number(pool.current), n = Math.floor(before);
  if (n <= 0) return 0;
  pool.pay(n, "orb", "COST");
  battle.queueEvent(EV.ORB_COST, { battle, team: o.teamId, actor: o.id, skill: WRATH, amount: n, before, after: pool.current }, o.id, o.teamId);
  battle.trace.push({ t: "ORB_PAY", team: o.teamId, actor: o.id, skill: WRATH, amount: n, before, after: pool.current });
  return n;
}

async function divineThought(battle: any, o: Entity, x: any, hurt: Entity[]): Promise<void> {
  for (const _snake of snakesOf(battle, o)) {
    const v = pickRandom(battle, targetableFoes(battle, o), "senses_target");
    if (v && !v.hasStatus(SENSES_ID)) await applyContested(battle, o, v, sensesDef(), null, 1, [], { skill: SKILL3, ref: "buff_3253_1" });
  }
  const ratio = Number(x.damage?.[0]?.ratioMax ?? OROCHI325.ultRatio) / 100;
  const foes = targetableFoes(battle, o);
  hurt.push(...foes);
  await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, async () => {
    for (const v of foes) if (v.alive && o.alive) await battle.damage(o, v, o.prop("atk") * ratio, DamageType.NORMAL, 1, x.lifesteal ?? null);
  });
  for (const v of foes) await addDemon(battle, o, v);
  const rounds = 1 + spendForWrath(battle, o);
  for (let r = 0; r < rounds; r++) {
    const users = snakesOf(battle, o).sort((a, b) => b.prop("atk") - a.prop("atk")).slice(0, OROCHI325.venomUsers);
    for (const s of users) {
      const v = pickRandom(battle, targetableFoes(battle, o), "enslave_target");
      await venom(battle, s, v && randomHitTarget(battle, s, v), "役使");
    }
  }
}

function damageHook(x: any): Hook | null {
  if (!bettingActive()) return null;
  if (x?.id === "325_01") return { kind: "OROCHI325_BASIC", run: (b, o, hurt, primary) => soulShatter(b, o, x, hurt, primary) };
  if (x?.id === "325_03") return { kind: "OROCHI325_THOUGHT", run: (b, o, hurt) => divineThought(b, o, x, hurt) };
  return null;
}

function afterCast(battle: any, o: Entity, x: any, target?: Entity): boolean {
  if (!bettingActive() || x?.id !== "325_02" || !isOrochi325(o)) return false;
  const a = target;
  if (!a?.alive || a.teamId !== o.teamId || a.id === o.id || isSummonUnit(a)) return true;
  const turns = OROCHI325.markTurns + (inOwnTurn(battle, o) ? 1 : 0);
  const running = markFrom(a, o);
  if (running) running.remaining = Math.max(running.remaining, turns);
  else a.addStatus(uncleanDef(), o.id, 1, turns, [
    { prop: "dmgDealtB", value: OROCHI325.markDmg, mode: "FIXED" }, { prop: "spd", value: OROCHI325.markSpd, mode: "FIXED" },
  ], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: o.id, dst: a.id, status: UNCLEAN_ID, name: "不洁之力", category: StatusCategory.BUFF_MARK, duration: turns, ref: "buff_3255_1", known: true, skill: SKILL2 });
  grantExtraTurn(battle, a, SKILL2);
  return true;
}

// ───────────────────────── AI ─────────────────────────

const battleOf = new WeakMap<Entity, any>();

/** 325_02 is replaced by 八岐之影 (needs the Onmyoji: never in a duel) when alone or with 6+ Serpent Demons. */
function gate(battle: any, o: Entity, sk: any): string | null {
  if (!bettingActive() || (sk?.ir ?? sk)?.id !== "325_02" || !battle || !o || !isOrochi325(o)) return null;
  if (!otherAllies(battle, o).length) return "REPLACED_BY_SHADOW_OF_YAMATA: 无其他友方式神存活";
  return snakesOf(battle, o).length >= OROCHI325.replaceAt ? "REPLACED_BY_SHADOW_OF_YAMATA: 蛇魔≥6" : null;
}

function ruleSkill(battle: any, o: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isOrochi325(o)) return null;
  const ult = skillById(o, "325_03"), power = skillById(o, "325_02"), basic = skillById(o, "325_01");
  const canPay = (sk: any) => battle.teams[o.teamId].orbs.canPay(costOf(sk));
  if (canPay(ult)) return { skill: ult, rule: "八岐大蛇: 优先 → " + (otherAllies(battle, o).length ? SKILL3 : WRATH) + " (KB AI)" };
  if (!gate(battle, o, power) && canPay(power)) return { skill: power, rule: "八岐大蛇: 鬼火不足 → 不洁之力 (KB AI / duiyi)" };
  return basic ? { skill: basic, rule: "八岐大蛇: 均不可用 → 普攻 (KB AI)" } : null;
}

/** Unclean Power: random ally (duel notes). */
function target(o: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "325_02" || !isOrochi325(o)) return null;
  const battle = battleOf.get(o);
  const t = battle ? pickRandom(battle, cands.filter(m => m.alive && m.id !== o.id && m.teamId === o.teamId && !isSummonUnit(m)), "unclean_target") : null;
  return t ? { target: t, rule: "八岐大蛇: 不洁之力目标随机 (duiyi)" } : null;
}

// ───────────────────────── installation ─────────────────────────

async function onMarkEnd(battle: any, units: Entity[], ctx: any): Promise<void> {
  const a: Entity | undefined = ctx?.entity;
  if (!bettingActive() || ctx?.status !== UNCLEAN_ID || !a?.alive || a.hasStatus(UNCLEAN_ID)) return;
  const o = units.find(u => u.teamId === a.teamId);
  if (o) await convertAlly(battle, o, a);
}

async function onDeath(battle: any, units: Entity[], ctx: any): Promise<void> {
  const t: Entity | undefined = ctx?.target;
  if (!bettingActive() || !t) return;
  if (isSnake(t)) {
    const o = ownerOf(battle, t);
    if (o) syncAura(battle, o);
    return;
  }
  if (units.includes(t) && !t.alive) {
    for (const a of otherAllies(battle, t)) {
      const st = markFrom(a, t);
      if (st && a.expireStatus(st)) await convertAlly(battle, t, a);
    }
    return;
  }
  const killer = entityById(battle, ctx.killerId ?? null);
  const o = killer && killer.teamId !== t.teamId ? units.find(u => markFrom(killer, u)) : undefined;
  if (o && killer && isSelectedTarget(battle, killer, t)) convertEnemy(battle, o, t);
}

function onTurnEnd(battle: any, units: Entity[], ctx: any): void {
  if (!bettingActive() || !(ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN")) return;
  for (const o of units) {
    const n = pendingBar.get(o) ?? 0;
    if (!n) continue;
    pendingBar.delete(o);
    if (o.alive) shiftBar(battle, o, OROCHI325.venomBar * n, VENOM);
  }
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isOrochi325);
  if (!units.length) return [];
  for (const o of units) battleOf.set(o, battle);
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:325:mark-expire", EV.STATUS_EXPIRE, (ctx: any) => onMarkEnd(battle, units, ctx));
  ensureGlobalHandler(battle, "betting:325:mark-remove", EV.STATUS_REMOVE, (ctx: any) => onMarkEnd(battle, units, ctx));
  ensureGlobalHandler(battle, "betting:325:death", EV.DEATH, (ctx: any) => onDeath(battle, units, ctx));
  ensureGlobalHandler(battle, "betting:325:turn-end", EV.TURN_END, (ctx: any) => onTurnEnd(battle, units, ctx));
  return units.map(o => ({ entityId: o.id, mechanic: "不洁之力 (ally immune to damage, +30% damage, +30 SPD for 2 of his turns, new turn; then converted into a 蛇魔: its panel + 20% of Orochi's, 毒液 100%; enemies killed by a bearer too) · each 蛇魔 +20% DEF / +20% RES / +10 SPD · 魔 (3 stacks: 211% indirect, absorbed) · 凝视 -20% DEF · 神念之影 183% all + 五感尽失 + up to 5 毒液 · 神愤之炎 when alone" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "325_02": { note: "不洁之力: Unclean Power and Demon run in betting-orochi325.ts (the compiled marks landed together on the cast target with no conversion)",
      patch: { statusRefConditionOnly: [0, 1] } },
    "325_03": { note: "神念之影: Loss of Senses (1 random enemy per 蛇魔, not all enemies) and the Venom round run in betting-orochi325.ts",
      patch: { statusRefConditionOnly: [0], targeting: ["敌方全体"] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  gate,
  target,
  install,
};
