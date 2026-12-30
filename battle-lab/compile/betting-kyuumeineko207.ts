// compile/betting-kyuumeineko207.ts — 九命猫 (R 207, Global / wiki "Kyuumei Neko") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 207_01..207_03 (+ upgrade lines), buffs 2072_1 猫妖·九命 / 2073_1 猫妖·复仇, tips 20 恢复;
// vdlonmyoji hero 207 (the awakened 九命 is the KB text: no line missing, no sub-skill); KB AI row 207; duel note 207
// ("技能目标随机"); kamigame.jp 九命猫 page: after a revive 4 stacks must be gathered again, any number of revives; the
// revenge acts at the turn start of the marked enemy and the mark does not disappear when it acts.
// Before this module the passive did nothing in betting mode (no stacks, no revive, no revenge).
//   猫爪 (207_01) · 125% ATK (L5): compiled, kept.
//   九命 (207_02, passive, sealed by passive suppression) · each crit: +1 猫妖·九命 (max 4). Defeated with 4: revives at once
//        with 20% of max HP (recovery) and casts 报复 on a random enemy. Every defeat: 猫妖·复仇 on the damage source.
//   猫妖·复仇 [debuff, mark] · at each turn start of its bearer she casts 报复 on it without onibi; 报复 ignores 100 DEF of it.
//   报复 (207_03, 2 onibi) · 3 hits of 89% ATK (L5): compiled, kept.
//   AI · KB row (compiled, kept): 报复 whenever affordable, else 猫爪 (a unit below 30% HP first). 报复 on a random enemy
//        (duel note, over the KB rule "above 40% HP first").
// Readings (unverified — listed in the coverage note):
//   · A crit on an enemy counts, one stack per critical hit; stacks are lost at every defeat (the revive uses them).
//   · The cast after the revive costs no onibi, like every triggered cast (the text writes "无消耗" only for the revenge).
//   · A defeated Kyuumei Neko does not cast: the mark acts only while she is on the field and able to act.
//   · The mark is a debuff: contested by effect RES, not dispellable, no duration, gone with its bearer's defeat. It keeps
//     acting while her passive is sealed (rule of the mark). A summon that defeats her is marked; an ally or herself is not.
//   · The 100 ignored DEF covers every 报复 on the bearer, paid ones included. The mark is placed after the revive and its cast.
// Not modelled: nothing duel-relevant.
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { applySelfRevive } from "../kernel/self-revive.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  applyContested, bettingActive, entityById, ensureGlobalHandler, isSummonUnit, markDef, passiveSuppressed, PERSIST,
  registerOwnerHandler, setStackedStatus, skillById, stacksOn, targetableFoes, untargetableInBetting,
} from "./betting-shared.ts";
import { currentHit } from "./betting-scope.ts";

export const KYUUMEI = Object.freeze({ cap: 4, revivePercent: 20, ignoredDef: 100 });
export const LIVES_ID = "bet:2072_1", REVENGE_ID = "bet:2073_1";
const PASSIVE_ID = "207_02", RETALIATE_ID = "207_03";
const PASSIVE = "九命", LIVES = "猫妖·九命", REVENGE = "猫妖·复仇";
/** DEF constant of the kernel formula 300 / (300 + DEF). */
const DEF_CONSTANT = 300;

const livesDef = () => markDef({ id: LIVES_ID, name: LIVES, category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】这就是本喵能一直出场的原因！" }, StatusBook);
const revengeDef = () => markDef({ id: REVENGE_ID, name: REVENGE, category: StatusCategory.DEBUFF_MARK,
  desc: "【减益、印记】回合开始后，九命猫对其施放1次无消耗的「报复」；「报复」造成伤害时无视目标100点防御。" }, StatusBook);

export const isKyuumei = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE_ID) && !!skillById(e, RETALIATE_ID);
export const livesOf = (c: Entity): number => stacksOn(c, LIVES_ID, c.id);
export const hasRevengeOf = (v: Entity, c: Entity): boolean => v.statuses.some(s => s.def.id === REVENGE_ID && s.sourceId === c.id);

/** Battle of each installed unit (the target hook has no battle argument). */
const BATTLE_OF = new WeakMap<Entity, any>();

function setLives(c: Entity, n: number): number {
  return setStackedStatus(c, livesDef(), n, KYUUMEI.cap, c.id, []);
}

function onCrit(battle: any, c: Entity, ctx: any): void {
  const dst: Entity | undefined = ctx?.input?.target;
  if (!bettingActive() || ctx?.input?.source?.id !== c.id || !ctx.result?.isCrit || !dst || dst.teamId === c.teamId) return;
  const before = livesOf(c);
  if (before >= KYUUMEI.cap) return;
  const now = setLives(c, before + 1);
  battle.trace.push({ t: "STACKS", id: c.id, status: LIVES_ID, name: LIVES, stacks: now, before, skill: PASSIVE, reason: "CRIT", ref: "buff_2072_1" });
}

/** Free 报复 on `v`, out of her turn. */
async function retaliate(battle: any, c: Entity, v: Entity, clause: string): Promise<void> {
  const sk = skillById(c, RETALIATE_ID);
  if (!sk || !c.alive || !v.alive || untargetableInBetting(v) || isActionPrevented(c.statusDefs())) return;
  battle.trace.push({ t: "SUBCAST", actor: c.id, ref: RETALIATE_ID, skill: sk.name, target: v.id, clause });
  await battle.runPseudoTurn(c, TurnType.PSEUDO_TURN, { skill: sk, target: v, free: true });
}

async function onDefeat(battle: any, c: Entity, killerId: number | null): Promise<void> {
  const isSealed = passiveSuppressed(c);
  const revive = isSealed ? null : await applySelfRevive(battle, c, {
    hpPercent: KYUUMEI.revivePercent, consumeStacks: true, requireStacks: { statusRef: LIVES_ID, n: KYUUMEI.cap },
    channel: "RECOVER", clause: "阵亡时，若拥有4层猫妖·九命，则会立即复活并恢复生命上限20%的生命",
  });
  setLives(c, 0);
  if (isSealed) return;
  if (revive?.fired) {
    const foes = targetableFoes(battle, c);
    if (foes.length) {
      battle.rng.expect("kyuumei_revive_target");
      await retaliate(battle, c, battle.rng.pick(foes) as Entity, "九命：复活后对随机敌方目标施放『报复』");
    }
  }
  const killer = entityById(battle, killerId);
  if (!killer?.alive || killer.teamId === c.teamId) return;
  await applyContested(battle, c, killer, revengeDef(), null, PERSIST, [], { skill: PASSIVE, ref: "buff_2073_1" });
}

function dropRevenge(v: Entity): void {
  for (const st of v.statuses.filter(s => s.def.id === REVENGE_ID)) v.expireStatus(st);
}

/** Turn start of a marked unit: each Kyuumei Neko that marked it retaliates. */
async function onTurnStart(battle: any, cats: Entity[], ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.actor;
  if (!bettingActive() || !v || (ctx.type !== TurnType.NORMAL && ctx.type !== TurnType.NEW_TURN)) return;
  for (const c of cats) if (hasRevengeOf(v, c)) await retaliate(battle, c, v, "猫妖·复仇：回合开始后施放1次无消耗的「报复」");
}

/** 报复 ignores 100 DEF of a unit under 猫妖·复仇 (on top of any other ignored DEF). */
function onBeforeDamage(battle: any, ctx: any): void {
  const c: Entity | undefined = ctx?.input?.source, v: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!bettingActive() || !c || !v || !res || ctx.input.skillTag || !isKyuumei(c) || !hasRevengeOf(v, c)) return;
  // The HIT scope, not the SKILL scope: an onibi-short 报复 resolves as 猫爪 inside the scope of 报复.
  if (!currentHit(battle).hit?.startsWith("HIT:" + skillById(c, RETALIATE_ID)?.name + "#")) return;
  const old = Number(res.defenseMultiplier);
  if (!(old > 0) || !(old < 1)) return;
  const counted = DEF_CONSTANT / old - DEF_CONSTANT;
  const next = DEF_CONSTANT / (DEF_CONSTANT + Math.max(0, counted - KYUUMEI.ignoredDef));
  res.final *= next / old;
  res.defenseMultiplier = next;
}

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== RETALIATE_ID || !cands.length || !isKyuumei(self)) return null;
  const battle = BATTLE_OF.get(self);
  if (!battle) return null;
  battle.rng.expect("kyuumei_target");
  return { target: battle.rng.pick(cands) ?? cands[0], rule: "九命猫: 技能目标随机 (duel note)" };
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const cats = entities.filter(isKyuumei);
  if (!cats.length) return [];
  ensureGlobalHandler(battle, "betting:207:pierce", EV.BEFORE_DAMAGE, (ctx: any) => onBeforeDamage(battle, ctx));
  ensureGlobalHandler(battle, "betting:207:turn-start", EV.TURN_START, (ctx: any) => onTurnStart(battle, cats, ctx));
  ensureGlobalHandler(battle, "betting:207:death", EV.DEATH, async (ctx: any) => {
    const v: Entity | undefined = ctx?.target;
    if (!bettingActive() || !v) return;
    dropRevenge(v);
    if (cats.includes(v)) await onDefeat(battle, v, ctx.killerId ?? null);
  });
  return cats.map(c => {
    BATTLE_OF.set(c, battle);
    registerOwnerHandler(battle, "betting:207:crit:" + c.id, c.id, EV.AFTER_DAMAGE, (ctx: any) => onCrit(battle, c, ctx), "ALL");
    return { entityId: c.id, mechanic: "九命 +1 stack per crit (max 4); defeated with 4: revive at 20% max HP + free 报复 on a random enemy; every defeat marks the damage source: free 报复 at each of its turn starts, ignoring 100 DEF" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "207_02": { note: "九命: crit stacks, revive, its 报复 and 猫妖·复仇 run in betting-kyuumeineko207.ts", patch: { statusRefConditionOnly: [0, 1, 2], selfRevive: null, subCasts: [], sourceBearerRefs: [] } },
  }),
  target,
  install,
};
