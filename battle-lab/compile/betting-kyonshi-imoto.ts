// compile/betting-kyonshi-imoto.ts — 跳跳妹妹 (R 226, Global "Kyonshi Imoto") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 226_01..226_03 (+ upgrade lines), buff 2262_1 萝莉正义 (Lolita Justice), buff 2266_1
// 快快长大 (Grow Up Fast: "攻击力提高20%，暴击提高20%，速度提高10点；最多叠加5层"), tips_10 邀战 (Challenge); data/kb/en-text.json
// (Global: Bad Guys Go Away / I Won't Play Anymore / Woof Woof, Charge); data/kb/ai.json row 226 (3技能 unconditional;
// 1技能 targets <20% HP first); duel aiText "没狗放狗，有狗技能". Tomato's skills: vdlonmyoji-web.vercel.app/data/hero/226.json
// (user-provided, fetched 2026-12-10; awakened 汪汪出击 with extra skills 4024 愤怒, 2267 跟我学, 4026 蛮横).
//   坏人走开 Bad Guys Go Away (226_01) · 2 hits of 63% ATK (L5, compiled ratio) on the target; KB target <20% HP first
//        (compiled). The hit loop is replaced only to add the L5 Challenge: after the hits, Tomato (if on the field)
//        uses Fury on the same target.
//   不玩了啦 I Won't Play Anymore (226_02, passive, sealed by passive suppression) · at the end of each of her own turns,
//        30% chance: every living non-summon ally gets Lolita Justice (+30% DEF, bet:2262_1) for 2 turns.
//        When she dies while Tomato is on the field she is revived at once (100% HP); the first revive has no cooldown,
//        each revive adds 1 turn to the cooldown of the next (1, 2, 3 … of her own turns).
//   汪汪出击 Woof Woof, Charge (226_03, 2 onibi) · no Tomato: summons Tomato (100% of her HP (L4), 80% of her ATK (L2),
//        100% SPD; no crit, no DEF, no souls / passives), who at once uses Fury on the enemy with the lowest HP ratio.
//        Fury 『愤怒』 = 100% of Tomato's ATK, single target (4024 "造成攻击100%伤害"). Tomato acts on its own turns (Fury on
//        the lowest-HP-ratio enemy). L3: each Tomato hit on an enemy dispels 1 random dispellable buff from it.
//        Tomato on the field: the skill is 『跟我学』 Follow My Lead (2267, 2 onibi): Tomato +1 Grow Up Fast (bet:2266_1,
//        +20% ATK, +20% crit, +10 SPD per stack, at most 5, permanent mark), then Tomato hits the designated enemy, then
//        the lowest-HP-ratio enemy, 125% of Tomato's ATK each (L3 dispel on each hit).
//        『蛮横』 Brute Force (4026, awakened): an enemy shikigami dies while Tomato is on the field ⇒ Tomato occupies its
//        position and recovers 100% of its HP; the occupied enemy cannot be revived (blocksRevive mark) while Tomato holds
//        the position. Summons are targetable (kernel enemiesOf), so Tomato can be hit and killed: then the skill is the
//        summon again, her revive condition fails, and the occupied enemy can be revived again.
//   AI   · KB row 226 compiled ("3技能" always, basic when short) — kept: no Tomato ⇒ summon, Tomato ⇒ Follow My Lead
//        ("没狗放狗，有狗技能"); no ruleSkill. Gated only while the summon slot is held by another summon (no Tomato).
// Readings (unverified — listed in the coverage note):
//   · Follow My Lead is cast by her but the hits are Tomato's (Tomato's ATK; "强化番茄属性，并攻击…"); the designated
//     target is her cast target (an enemy; the lowest-HP-ratio enemy when it is gone), the second hit re-picks the
//     lowest HP ratio after the first. It is not "her attack" for the L5 Challenge.
//   · Grow Up Fast: +20% ATK as a rate on Tomato's ATK, +20 points crit, +10 SPD, stacks kept while Tomato lives.
//   · Brute Force: enemy shikigami deaths only (a summon has no position to take); a new occupation moves Tomato, so
//     the previously occupied enemy can be revived again. Not modelled: the board position itself.
//   · The L5 Challenge = Tomato's Fury, after her basic hits only.
//   · Revive HP is not written: 100% max HP. Cooldown counts her own turn ends; it is checked at her death.
//   · "回合结束时" = the end of HER own turns; Lolita Justice lasts 2 turns of each bearer (+1 on herself because it
//     lands in her own turn end, which ticks right after). Re-applying refreshes it.
//   · Tomato does not advance the onibi gauge and does not take part in the victory count (engine summon defaults).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { healTarget } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, noteValue, setNote,
  passiveSuppressed, setStackedStatus, stacksOn, targetableFoes, entityById, PERSIST, isVictim
} from "./betting-shared.ts";

export const KYONSHI_IMOTO = Object.freeze({
  basicRatio: 63,
  ljChance: 0.3, ljTurns: 2, ljDef: 0.3,
  dogHp: 1.0, dogAtk: 0.8,
  furyRatio: 100, dispels: 1,
  followRatio: 125, growAtk: 0.2, growCri: 0.2, growSpd: 10, growCap: 5,
  bruteHeal: 1.0,
  reviveHp: 1.0, cdStep: 1,
});
export const LJ_ID = "bet:2262_1";
export const GROW_ID = "bet:2266_1";
export const OCCUPY_ID = "bet:226_occupy";
export const DOG_NOTE = "kyonshi226:dog-of=";
const N_REVIVES = "226:revives=", N_CD = "226:reviveCd=";

const ljDef = () => markDef({ id: LJ_ID, name: "萝莉正义", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】提升30%防御。（不玩了啦：回合结束时30%概率，友方全体，持续2回合）" }, StatusBook);
const growDef = () => markDef({ id: GROW_ID, name: "快快长大", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "【增益、印记】攻击力提高20%，暴击提高20%，速度提高10点；最多叠加5层。（跟我学）" }, StatusBook);
const occupyDef = () => markDef({ id: OCCUPY_ID, name: "番茄占位", category: StatusCategory.DEBUFF_MARK, durationPolicy: "GLOBAL",
  blocksRevive: true, desc: "蛮横：番茄占据阵亡敌方的位置，被占位的敌方无法被复活。" } as any, StatusBook);

export const isKyonshiImoto = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "226_02") && !!skillById(e, "226_03");
/** Her Tomato, if on the field. */
export const dogOf = (battle: any, k: Entity): Entity | null =>
  (battle.teams[k.teamId]?.summons ?? []).find((s: Entity) => s.alive && (s.notes ?? []).includes(DOG_NOTE + k.id)) ?? null;
export const isDog = (e: Entity): boolean => isSummonUnit(e) && (e.notes ?? []).some(s => s.startsWith(DOG_NOTE));
const ownerOfDog = (battle: any, d: Entity): Entity | null => {
  const n = (d.notes ?? []).find(s => s.startsWith(DOG_NOTE));
  return n ? entityById(battle, Number(n.slice(DOG_NOTE.length))) : null;
};
const slotFull = (battle: any, k: Entity): boolean => {
  const team = battle.teams[k.teamId];
  return (team.summons ?? []).filter((s: Entity) => s.alive && s.caps.occupiesSummonSlot).length >= (team.summonSlots ?? 1);
};
const lowestRatioFoe = (battle: any, k: Entity): Entity | null =>
  targetableFoes(battle, k).reduce<Entity | null>((best, e) => (!best || e.hp / e.maxHp < best.hp / best.maxHp ? e : best), null);
export const revivesOf = (k: Entity): number => Number(noteValue(k, N_REVIVES) ?? 0);
export const reviveCdOf = (k: Entity): number => Number(noteValue(k, N_CD) ?? 0);
export const growthOf = (d: Entity): number => stacksOn(d, GROW_ID);

// ───────────────────────── Tomato ─────────────────────────

/** L3: dispels 1 random dispellable buff from the enemy Tomato hit. */
function dispelRandomBuff(battle: any, d: Entity, v: Entity): void {
  const pool = v.statuses.filter(s => String(s.def.category).startsWith("BUFF") && s.def.dispellable);
  if (!pool.length) return;
  battle.rng.expect("kyonshi226:dispel");
  const st = pool.length === 1 ? pool[0] : battle.rng.pick(pool);
  if (!v.dispel(st.def.id)) return;
  battle.trace.push({ t: "DISPEL", src: d.id, dst: v.id, status: st.def.id, name: st.def.name, skill: "汪汪出击", clause: "番茄对敌方造成伤害时，驱散其随机1个增益状态" });
  battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: v, status: st.def.id, name: st.def.name, by: "DISPEL", side: "ENEMY", what: "BUFF", src: d.id, skill: "汪汪出击" }, v.id, v.teamId);
}

/** One Tomato hit of `ratio`% of its ATK on `v`, then the L3 dispel. */
async function tomatoHit(battle: any, d: Entity, v: Entity | null, ratio: number, skill: string, why: string): Promise<boolean> {
  if (!d?.alive || !v?.alive || v.teamId === d.teamId) return false;
  battle.trace.push({ t: "SUBCAST", actor: d.id, ref: "226_03", skill, target: v.id, clause: why });
  let hit = false;
  await battle.withinResolution({ id: "SKILL:" + skill, type: "SKILL" }, async () => {
    await battle.withinResolution({ id: "HIT:" + skill + "#1", type: "HIT" }, async () => {
      if (!d.alive || !v.alive) return;
      await battle.damage(d, v, d.prop("atk") * (ratio / 100), DamageType.NORMAL, 1, null);
      hit = true;
    });
    if (hit && v.alive && d.alive) dispelRandomBuff(battle, d, v);
  });
  return hit;
}

/** Fury: 100% of Tomato's ATK on `v` (4024), then the L3 dispel. */
export const fury = (battle: any, d: Entity, v: Entity | null, why: string): Promise<boolean> =>
  tomatoHit(battle, d, v, KYONSHI_IMOTO.furyRatio, "愤怒", why);

/** Woof Woof, Charge: Tomato on the field (100% HP, 80% ATK, 100% SPD). */
export function summonDog(battle: any, k: Entity): Entity | null {
  const d: Entity | null = battle.addSummon(k, {
    tipsId: "226_tomato", name: "番茄", hp: { prop: "hp", ratio: KYONSHI_IMOTO.dogHp }, inheritInitialStats: false,
    noAction: false, suppressSoul: true, suppressPassive: true, immuneTo: [], inherit: [{ prop: "atk", ratio: KYONSHI_IMOTO.dogAtk }],
    spdBonus: 0, onDefeatRevive: null, victoryRule: null, oncePerTarget: false, maxEntries: null,
    evidence: "226_03：番茄继承跳跳妹妹100%（L4）生命值，80%（L2）攻击和100%速度",
  }, { hasSkills: false });
  if (!d) return null;
  d.notes.push(DOG_NOTE + k.id);
  return d;
}

/** Follow My Lead: +1 Grow Up Fast on Tomato, then Tomato hits the designated enemy and the lowest-HP-ratio enemy. */
export async function followMyLead(battle: any, k: Entity, d: Entity, target: Entity | null | undefined): Promise<void> {
  const n = setStackedStatus(d, growDef(), growthOf(d) + 1, KYONSHI_IMOTO.growCap, k.id, [
    { prop: "atk", value: KYONSHI_IMOTO.growAtk, mode: "ADD_RATE" },
    { prop: "cri", value: KYONSHI_IMOTO.growCri, mode: "FIXED" },
    { prop: "spd", value: KYONSHI_IMOTO.growSpd, mode: "FIXED" },
  ]);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: d.id, status: GROW_ID, name: "快快长大", category: StatusCategory.BUFF_MARK, stacks: n, duration: PERSIST, ref: "buff_2266_1", known: true, skill: "跟我学" });
  const designated = target?.alive && isVictim(k, target) && target.caps.canBeTargeted !== false ? target : lowestRatioFoe(battle, k);
  await tomatoHit(battle, d, designated, KYONSHI_IMOTO.followRatio, "跟我学", "跟我学：番茄攻击指定敌方目标");
  await tomatoHit(battle, d, lowestRatioFoe(battle, d), KYONSHI_IMOTO.followRatio, "跟我学", "跟我学：番茄攻击生命比例最低的敌方目标");
}

// ───────────────────────── casts ─────────────────────────

/** Bad Guys Go Away: the compiled 2 hits, then the L5 Challenge (Tomato's Fury on the same target). */
function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "226_01") return null;
  return { kind: "KYONSHI_IMOTO_BASIC", run: async (battle, k, hurt, primary) => {
    const v = primary?.alive && isVictim(k, primary) ? primary : lowestRatioFoe(battle, k);
    if (!v) return;
    const d0 = x.damage?.[0];
    const ratio = Number(d0?.ratioMax ?? d0?.ratio ?? KYONSHI_IMOTO.basicRatio) / 100;
    if (!hurt.includes(v)) hurt.push(v);
    for (let h = 0; h < Math.max(1, Number(x.hits) || 1); h++) {
      await battle.withinResolution({ id: "HIT:" + (x.name ?? x.id) + "#" + (h + 1), type: "HIT" }, async () => {
        if (v.alive && k.alive) await battle.damage(k, v, k.prop("atk") * ratio, d0?.type ?? DamageType.NORMAL, 1, x.lifesteal ?? null);
      });
    }
    if (!isKyonshiImoto(k)) return;
    const d = dogOf(battle, k);
    if (d && v.alive) {
      battle.trace.push({ t: "CHALLENGE", src: k.id, actor: d.id, target: v.id, skill: "汪汪出击" });
      await fury(battle, d, v, "跳跳妹妹攻击时，将邀战番茄（L5）");
    }
  } };
}

/** Woof Woof, Charge (a real cast only): Tomato + an immediate Fury, or Follow My Lead while Tomato is on the field. */
async function afterCast(battle: any, k: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || x?.id !== "226_03" || !isKyonshiImoto(k)) return false;
  const dog = dogOf(battle, k);
  if (dog) { await followMyLead(battle, k, dog, target); return true; }
  const d = summonDog(battle, k);
  if (d) await fury(battle, d, lowestRatioFoe(battle, k), "召唤时立即使用『愤怒』攻击生命比例最低的敌方");
  return true;
}

/** No Tomato and the summon slot is held by another summon: nothing to summon. */
function gate(battle: any, k: Entity, sk: any): string | null {
  if (!bettingActive() || (sk?.ir?.id ?? sk?.id) !== "226_03" || !isKyonshiImoto(k)) return null;
  if (!dogOf(battle, k) && slotFull(battle, k)) return "跳跳妹妹: 召唤位已满";
  return null;
}

// ───────────────────────── Brute Force ─────────────────────────

/** Tomato leaves the position it held: that enemy can be revived again. */
function liftOccupation(battle: any, d: Entity): void {
  for (const e of battle.allEntities() as Entity[]) {
    for (const st of [...e.statuses]) if (st.def.id === OCCUPY_ID && st.sourceId === d.id) e.expireStatus(st);
  }
}

/** Brute Force: an enemy shikigami died ⇒ Tomato takes its position (no revive) and recovers 100% HP. */
async function bruteForce(battle: any, k: Entity, d: Entity, v: Entity): Promise<void> {
  liftOccupation(battle, d);
  v.addStatus(occupyDef(), d.id, 1, PERSIST, [], 1);
  battle.trace.push({ t: "PASSIVE_PROC", actor: d.id, skill: "蛮横", effect: "番茄占据阵亡敌方的位置并恢复自身100%生命，被占位的敌方无法被复活", target: v.id, owner: k.id });
  await healTarget(battle, d, d, d.maxHp * KYONSHI_IMOTO.bruteHeal, { recover: true });
}

// ───────────────────────── passive ─────────────────────────

function lolitaJustice(battle: any, k: Entity): void {
  battle.rng.expect("kyonshi226:lolita");
  if (!battle.rng.testHit(KYONSHI_IMOTO.ljChance)) return;
  const def = ljDef();
  for (const m of battle.teams[k.teamId].members as Entity[]) {
    if (!m.alive || isSummonUnit(m)) continue;
    for (const st of [...m.statuses]) if (st.def.id === LJ_ID) m.expireStatus(st);
    const turns = KYONSHI_IMOTO.ljTurns + (m.id === k.id ? 1 : 0);
    m.addStatus(def, k.id, 1, turns, [{ prop: "def", value: KYONSHI_IMOTO.ljDef, mode: "ADD_RATE" }], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: m.id, status: LJ_ID, name: "萝莉正义", category: def.category, duration: turns, ref: "buff_2262_1", known: true, skill: "不玩了啦", reason: "回合结束时30%概率" });
  }
}

async function tryRevive(battle: any, k: Entity): Promise<boolean> {
  if (!k.dead || !dogOf(battle, k) || passiveSuppressed(k) || reviveCdOf(k) > 0) return false;
  if (!(await battle.revive(k, k.maxHp * KYONSHI_IMOTO.reviveHp))) return false;
  const n = revivesOf(k) + 1;
  setNote(k, N_REVIVES, n);
  setNote(k, N_CD, n * KYONSHI_IMOTO.cdStep);
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "不玩了啦", effect: "番茄在场，马上复活（第 " + n + " 次，下次冷却 " + n + " 回合）", target: k.id });
  return true;
}

/** Global DEATH: her revive, Tomato's Brute Force, Tomato's fall (the occupied enemy is freed). */
async function onDeath(battle: any, units: Entity[], t: Entity | undefined): Promise<void> {
  if (!t) return;
  if (isDog(t)) { liftOccupation(battle, t); return; }
  if (isKyonshiImoto(t) && units.includes(t)) { await tryRevive(battle, t); return; }
  if (isSummonUnit(t) || !t.dead) return;
  for (const k of units) {
    const d = dogOf(battle, k);
    if (d && t.teamId !== k.teamId && t.dead) await bruteForce(battle, k, d, t);
  }
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isKyonshiImoto);
  for (const k of units) {
    registerOwnerHandler(battle, "betting:226:turn-end:" + k.id, k.id, EV.TURN_END, (ctx: any) => {
      if (ctx?.actor?.id !== k.id || !(ctx?.type === TurnType.NORMAL || ctx?.type === TurnType.NEW_TURN) || !k.alive) return;
      if (reviveCdOf(k) > 0) setNote(k, N_CD, reviveCdOf(k) - 1);
      lolitaJustice(battle, k);
    }, "SELF");
    out.push({ entityId: k.id, mechanic: "不玩了啦 (turn end 30%: all allies +30% DEF 2 turns; revive at 100% HP while Tomato is on the field, cooldown +1 per revive) · 汪汪出击 (Tomato 100% HP / 80% ATK / 100% SPD, Fury 100% on the lowest-HP-ratio enemy, L3 dispel 1 buff, L5 Challenge after her basic; Tomato out ⇒ 跟我学: +1 快快长大, 125% on the target + 125% on the lowest HP ratio; 蛮横: enemy dies ⇒ Tomato occupies it (no revive) and heals 100%)" });
  }
  if (units.length) {
    // Revive / Brute Force: the bus skips owner handlers while the owner is dead, so it is a global DEATH handler.
    ensureGlobalHandler(battle, "betting:226:revive", EV.DEATH, (ctx: any) => onDeath(battle, units, ctx?.target));
    ensureGlobalHandler(battle, "betting:226:dog-turn", EV.TURN_START, async (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (!a?.alive || !isDog(a)) return;
      if (!(ctx?.type === TurnType.NORMAL || ctx?.type === TurnType.NEW_TURN)) return;
      if (ownerOfDog(battle, a)) await fury(battle, a, lowestRatioFoe(battle, a), "番茄的回合：使用『愤怒』攻击生命比例最低的敌方");
    });
  }
  return out;
}

export const KIT: BettingKit = {
  damageHook,
  afterCast,
  gate,
  install,
};
