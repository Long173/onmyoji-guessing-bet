// compile/betting-ki.ts — 季 (SSR 392, Global "Ki") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.json 392_01..392_03 (+ upgrade lines), buffs 3928_1 四季流转 (Turning Seasons) /
// 3922_1 岁时生息 (Seasonal Renewal), tips_3922 季灵 (Seasonal Spirit) / tips_15 维持 / tips_20 恢复 / tips_11 唯一效果;
// data/kb/en-text.json (Global, same meaning); data/kb/ai.json row 392. The four season variants of 『四时一隅』 and
// 『四季大葬』 are missing from the KB: they come from the Vietnamese translation the user pointed to (2026-12-10,
// onmyojicltl.wordpress.com "Kỹ năng Quý"). Before this module only the compiled damage ran: 弥天叶唳 as 3 × (30% +
// 120%) on everyone, no Corner, no stacks, no Spirit, no Renewal, crits allowed.
//   四色堇 (392_01) · 125% ATK (compiled). KB target rule: an enemy below 20% HP first (lowest ratio).
//   华落四时生 (392_02, 2 onibi) · cannot crit; every 1% crit DMG above the 150% base ⇒ +1% damage dealt (all her damage is
//        non-crit) and +0.5% crit RES (permanent, battle-start panel). Cast: lose 24% max HP (keeps 1), open the
//        『四时一隅』 Corner for 3 of her turns (L3, sustained; a new cast replaces it, with its season), +1 Turning
//        Seasons. Inside the Corner she cannot be healed / recovered except by Spring. Allied 妖术 (any active skill
//        but a normal attack) ⇒ at the end of that action 1 Seasonal Spirit on an enemy. Season ≠ previous cast ⇒
//        Seasonal Renewal 2 turns; season = previous cast ⇒ +1 onibi (L4). L5: Upper Hand Spring.
//     · Spring: on opening heal self 24% max HP, every other ally 8% of its max HP; each allied 妖术 ⇒ that ally and Ki
//        healed 8% of their max HP.
//     · Autumn: the Seasonal Spirit hits for 120% (instead of 40%) of Ki's ATK.
//     · Summer / Winter: not modelled — her AI only ever picks Autumn (KB) and the Upper Hand is Spring.
//   四季流转 (Turning Seasons) · max 4, +5% ATK each; every gain ⇒ immune to the next lethal hit (one charge, refreshed).
//   岁时生息 (Seasonal Renewal) · every non-lethal hit she takes is undone (HP back to its value before the hit).
//        L2: while it lasts, damage taken −1% per 1% of her HP lost (decides whether a hit is lethal).
//   季灵 (Seasonal Spirit) · lowest-HP-ratio non-summon enemy without one, max 3 on the field. After each unit's
//        action: 40% (Autumn 120%) of Ki's ATK on its bearer; gone after 3 hits.
//   弥天叶唳 (392_03, 3 onibi) · 3 × 30% to all enemies + per 24% HP ratio lost 1 × 120% on the lowest-HP-ratio enemy.
//        At 4 Turning Seasons: 『四季大葬』 = 3 × 40% to all + per 24% lost 1 × 120% on each of the 3 lowest-ratio enemies.
//        L5: every Seasonal Spirit on the field hits its bearer once at the cast, no hit used up.
//   AI (KB) · Turning Seasons < 4 or no Corner ⇒ Corner: Autumn; else skill 3 (四季大葬 once unlocked).
// Readings (unverified — listed in the coverage note):
//   · No Renewal on the very first cast (no previous season to compare with): Spring (Upper Hand) → Autumn gives it.
//   · The Spirit is attached at the end of any action in which an ally cast a 妖术 while the Corner is open at that
//     action's end — Ki's own Corner-opening cast included. Spirits on the field hit first, the new one after.
//   · "After any unit acts" = normal / new turns (counters and free casts excluded). Spirits stay after the Corner
//     closes and vanish when Ki dies.
//   · The Corner's heal block covers every other heal and recovery; Renewal's undo is not a heal.
//   · Turning Seasons at 4 stacks still counts as a gain (lethal-hit charge refreshed).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage, healTarget, loseHp } from "../kernel/damage.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { targetableFoes, foeUnits,
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, noteValue, setNote,
  untargetableInBetting, setStackedStatus, stacksOn, gainOrbs, PERSIST,
} from "./betting-shared.ts";
import { isOnmyojutsu } from "./betting-omoikane.ts";

export const KI = Object.freeze({
  s1LowHp: 0.2,
  baseCrid: 1.5, critResPerCrid: 0.5,
  sacrifice: 0.24, cornerTurns: 3, renewalTurns: 2, stackCap: 4, atkPerStack: 0.05, sameSeasonOrbs: 1,
  springSelf: 0.24, springAlly: 0.08, springOnJutsu: 0.08,
  spiritRatio: 40, autumnSpiritRatio: 120, spiritHits: 3, spiritCap: 3,
  leafAoe: 30, burialAoe: 40, aoeHits: 3, extraRatio: 120, hpStep: 0.24, burialTargets: 3,
});
export type Season = "spring" | "autumn";
export const STACK_ID = "bet:3928_1", GUARD_ID = "bet:3928_guard", RENEWAL_ID = "bet:3922_1", SPIRIT_ID = "bet:3922_spirit";
export const CORNER_ID = "bet:392_corner", TRAIT_ID = "bet:392_trait";
const N_SEASON = "392:season:", N_LAST = "392:lastSeason:", N_JUTSU = "392:jutsu:";
const SEASON_NAME: Record<Season, string> = { spring: "四时一隅·春", autumn: "四时一隅·秋" };

const stackDef = () => markDef({ id: STACK_ID, name: "四季流转", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】上限4层，每层提升自身5%攻击。每次获得时使自身免疫下1次受到的致命伤害。" }, StatusBook);
const guardDef = () => markDef({ id: GUARD_ID, name: "四季流转·免死", category: StatusCategory.COMMON_MARK, preventsLethal: "FULL",
  desc: "betting-ki: 四季流转每次获得时，免疫下1次受到的致命伤害（不叠加）" }, StatusBook);
const renewalDef = () => markDef({ id: RENEWAL_ID, name: "岁时生息", category: StatusCategory.BUFF_MARK, durationPolicy: "SOURCE_TURN",
  desc: "【增益、印记】未受到致命伤害时，将生命复原至伤害前。(L2: 自身生命每降低1%，减伤提升1%)" }, StatusBook);
const spiritDef = () => markDef({ id: SPIRIT_ID, name: "季灵", category: StatusCategory.COMMON_MARK,
  desc: "任意目标行动后，对附加目标造成季攻击40%的伤害（秋：120%），攻击3次后消失。" }, StatusBook);
const cornerDef = () => markDef({ id: CORNER_ID, name: "四时一隅", category: StatusCategory.COMMON_MARK, durationPolicy: "SOURCE_TURN",
  desc: "【维持】季的四时一隅：自身无法被四时一隅·春之外的效果治疗或恢复生命；友方施放妖术后为敌方附加季灵。" }, StatusBook);
const traitDef = () => markDef({ id: TRAIT_ID, name: "华落四时生·无法暴击", category: StatusCategory.COMMON_MARK,
  desc: "无法暴击，相比基础每提升1%暴击伤害，自身造成的非暴击伤害提升1%，暴击抵抗提升0.5%。" }, StatusBook);

export const isKi = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "392_02") && !!skillById(e, "392_03");
export const turningSeasons = (m: Entity): number => stacksOn(m, STACK_ID, m.id);
export const cornerOpen = (m: Entity): boolean => m.statuses.some(s => s.def.id === CORNER_ID && s.sourceId === m.id);
export const seasonOf = (m: Entity): Season | null => (cornerOpen(m) ? (noteValue(m, N_SEASON) as Season | null) : null);
export const hasRenewal = (m: Entity): boolean => m.statuses.some(s => s.def.id === RENEWAL_ID);
export const spiritHitsLeft = (v: Entity, m: Entity): number => stacksOn(v, SPIRIT_ID, m.id);
const hpRatio = (e: Entity): number => e.hp / e.maxHp;
const enemiesOf = (battle: any, m: Entity): Entity[] =>
  targetableFoes(battle, m);
const alliesOf = (battle: any, m: Entity): Entity[] => (battle.teams[m.teamId].members as Entity[]).filter(e => e.alive);
const byRatio = (a: Entity, b: Entity): number => hpRatio(a) - hpRatio(b);
const turnAction = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";

/** A heal that the Corner lets through (Spring only). */
async function springHeal(battle: any, m: Entity, dst: Entity, ratio: number): Promise<void> {
  if (!dst.alive) return;
  const was = dst.caps.receivesHeal;
  if (dst.id === m.id) dst.caps.receivesHeal = true;
  try { await healTarget(battle, m, dst, dst.maxHp * ratio); } finally { dst.caps.receivesHeal = was; }
}

function closeCorner(m: Entity): void {
  setNote(m, N_SEASON, null);
  m.caps.receivesHeal = true;
}

/** +1 Turning Seasons and a fresh lethal-hit charge. */
function gainSeasonStack(battle: any, m: Entity, skill: string): void {
  const n = setStackedStatus(m, stackDef(), turningSeasons(m) + 1, KI.stackCap, m.id, [{ prop: "atk", value: KI.atkPerStack, mode: "ADD_RATE" }]);
  if (!m.statuses.some(s => s.def.id === GUARD_ID)) m.addStatus(guardDef(), m.id, 1, PERSIST, [], 1);
  battle.trace.push({ t: "STACKS", id: m.id, status: STACK_ID, name: "四季流转", stacks: n, skill, note: "免疫下1次致命伤害" });
}

/** 华落四时生: sacrifice, Corner (season), Turning Seasons, Renewal / onibi, Spring heals. */
export async function openCorner(battle: any, m: Entity, season: Season, skill: string): Promise<void> {
  if (!m.alive) return;
  const cut = Math.min(m.maxHp * KI.sacrifice, m.hp - 1);
  if (cut > 0) loseHp(battle, m, cut);
  const prev = noteValue(m, N_LAST);
  setNote(m, N_LAST, season);
  const old = m.statuses.find(s => s.def.id === CORNER_ID && s.sourceId === m.id);
  if (old) m.expireStatus(old);
  m.addStatus(cornerDef(), m.id, 1, KI.cornerTurns, [], 1);
  setNote(m, N_SEASON, season);
  m.caps.receivesHeal = false;
  battle.trace.push({ t: "STATUS_APPLY", src: m.id, dst: m.id, status: CORNER_ID, name: SEASON_NAME[season], category: StatusCategory.COMMON_MARK, duration: KI.cornerTurns, known: true, skill, previous: prev });
  gainSeasonStack(battle, m, skill);
  if (prev && prev !== season) {
    const st = m.statuses.find(s => s.def.id === RENEWAL_ID);
    if (st) m.expireStatus(st);
    m.addStatus(renewalDef(), m.id, 1, KI.renewalTurns, [], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: m.id, dst: m.id, status: RENEWAL_ID, name: "岁时生息", category: StatusCategory.BUFF_MARK, duration: KI.renewalTurns, ref: "buff_3922_1", known: true, skill });
  } else if (prev === season) {
    gainOrbs(battle, m, m.teamId, KI.sameSeasonOrbs, skill + "·L4");
  }
  if (season !== "spring") return;
  await springHeal(battle, m, m, KI.springSelf);
  for (const a of alliesOf(battle, m)) if (a.id !== m.id) await springHeal(battle, m, a, KI.springAlly);
}

/** Seasonal Spirit on the lowest-HP-ratio non-summon enemy without one (max 3 on the field). */
export function attachSpirit(battle: any, m: Entity, why: string): Entity | null {
  const foes = enemiesOf(battle, m).filter(e => !isSummonUnit(e));
  if (foes.filter(e => spiritHitsLeft(e, m) > 0).length >= KI.spiritCap) return null;
  const free = foes.filter(e => spiritHitsLeft(e, m) === 0).sort(byRatio);
  const v = free[0];
  if (!v) return null;
  v.addStatus(spiritDef(), m.id, KI.spiritHits, PERSIST, [], KI.spiritHits);
  battle.trace.push({ t: "STATUS_APPLY", src: m.id, dst: v.id, status: SPIRIT_ID, name: "季灵", category: StatusCategory.COMMON_MARK, stacks: KI.spiritHits, ref: "tips_3922", known: true, skill: why });
  return v;
}

/** One Seasonal Spirit hit; `consume` uses one of its 3 hits. */
export async function spiritStrike(battle: any, m: Entity, v: Entity, consume: boolean, why: string): Promise<void> {
  const st = v.statuses.find(s => s.def.id === SPIRIT_ID && s.sourceId === m.id);
  if (!st || !v.alive || !m.alive) return;
  const ratio = seasonOf(m) === "autumn" ? KI.autumnSpiritRatio : KI.spiritRatio;
  battle.trace.push({ t: "PASSIVE_PROC", actor: m.id, skill: "季灵", target: v.id, effect: ratio + "%攻击", reason: why, consume });
  await dealDamage(battle, { source: m, target: v, base: m.prop("atk") * ratio / 100, rate: 1, type: DamageType.NORMAL, skillTag: "季灵" } as any);
  await battle.drainEvents();
  if (!consume) return;
  st.stacks = Number(st.stacks ?? 1) - 1;
  if (st.stacks > 0 || !v.statuses.includes(st)) return;
  v.expireStatus(st);
  battle.trace.push({ t: "STATUS_EXPIRE", id: v.id, status: SPIRIT_ID, name: "季灵", reason: "攻击3次后消失" });
}

const spiritBearers = (battle: any, m: Entity): Entity[] =>
  foeUnits(battle, m).filter(e => spiritHitsLeft(e, m) > 0);

/** One hit of `ratio`% ATK through the normal damage path. */
const strike = (battle: any, m: Entity, v: Entity, ratio: number, name: string, i: number) =>
  battle.withinResolution({ id: "HIT:" + name + "#" + i, type: "HIT" }, () =>
    battle.damage(m, v, m.prop("atk") * ratio / 100, DamageType.NORMAL, 1, null));

/** Extra hits earned by the HP ratio she has lost (one per full 24%). */
export const extraHits = (m: Entity): number => Math.floor((1 - hpRatio(m)) / KI.hpStep + 1e-9);

/** 弥天叶唳 / 四季大葬. */
export async function leafWail(battle: any, m: Entity, hurt: Entity[], name: string): Promise<void> {
  const burial = turningSeasons(m) >= KI.stackCap;
  const label = burial ? "四季大葬" : name;
  const extra = extraHits(m);
  battle.trace.push({ t: "SKILL_FORM", actor: m.id, skill: label, replaces: burial ? name : null, extra, turningSeasons: turningSeasons(m) });
  for (const v of spiritBearers(battle, m)) await spiritStrike(battle, m, v, false, label + "·L5");
  for (let i = 1; i <= KI.aoeHits; i++) {
    for (const v of enemiesOf(battle, m)) {
      if (!hurt.includes(v)) hurt.push(v);
      await strike(battle, m, v, burial ? KI.burialAoe : KI.leafAoe, label, i);
    }
  }
  for (let k = 1; k <= extra; k++) {
    const targets = enemiesOf(battle, m).sort(byRatio).slice(0, burial ? KI.burialTargets : 1);
    for (const v of targets) await strike(battle, m, v, KI.extraRatio, label + "·追加", k);
  }
}

function damageHook(x: any): any {
  if (!bettingActive() || x?.id !== "392_03") return null;
  return {
    kind: "KI_LEAF_WAIL",
    run: async (battle: any, m: Entity, hurt: Entity[]) => leafWail(battle, m, hurt, x.name ?? "弥天叶唳"),
  };
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || !isKi(self) || x?.id !== "392_02") return false;
  await openCorner(battle, self, "autumn", SEASON_NAME.autumn);
  return true;
}

/** KB AI: Turning Seasons < 4 or no Corner ⇒ Corner: Autumn; otherwise skill 3. */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isKi(self)) return null;
  const corner = skillById(self, "392_02"), wail = skillById(self, "392_03"), basic = skillById(self, "392_01");
  const pay = (sk: any): boolean => !!sk && battle.teams[self.teamId].orbs.canPay(costOf(sk));
  if (turningSeasons(self) < KI.stackCap || !cornerOpen(self)) {
    if (pay(corner)) return { skill: corner, rule: "季: 四季流转<4层或没有四时一隅 → 四时一隅·秋 (KB AI)" };
  } else if (pay(wail)) {
    return { skill: wail, rule: "季: 否则 → 3技能（四季大葬已解锁则优先） (KB AI)" };
  }
  return basic ? { skill: basic, rule: "季: 鬼火不足 → 四色堇" } : null;
}

/** KB target rule for 四色堇: an enemy below 20% HP first (lowest ratio). */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "392_01" || !isKi(self)) return null;
  const low = cands.filter(c => c.alive && c.teamId !== self.teamId && hpRatio(c) < KI.s1LowHp).sort(byRatio);
  return low[0] ? { target: low[0], rule: "季: 四色堇优先选择血量低于20%的单位 (KB)" } : null;
}

/** Passive part of 华落四时生 (battle-start panel): no crit, crit DMG above base ⇒ damage dealt and crit RES. */
function installTrait(battle: any, m: Entity): number {
  const st = m.statuses.find(s => s.def.id === TRAIT_ID);
  if (st) return Number(st.effects.find(e => e.prop === "dmgDealtB")?.value ?? 0);   // installed once
  const over = Math.max(0, m.prop("crid") - KI.baseCrid);
  m.addStatus(traitDef(), m.id, 1, PERSIST, [
    { prop: "cri", value: -10, mode: "FIXED" },
    { prop: "dmgDealtB", value: over, mode: "FIXED" },
    { prop: "critRes", value: over * KI.critResPerCrid, mode: "FIXED" },
  ], 1);
  battle.trace.push({ t: "PASSIVE_PROC", actor: m.id, skill: "华落四时生", effect: "无法暴击；非暴击伤害+" + (over * 100).toFixed(0) + "%，暴击抵抗+" + (over * KI.critResPerCrid * 100).toFixed(0) + "%" });
  return over;
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  for (const m of entities.filter(isKi)) {
    const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive: boolean) =>
      registerOwnerHandler(battle, "betting:392:" + id + ":" + m.id, m.id, code, fn, range, { passive });
    const over = installTrait(battle, m);
    // L5 先机: 『四时一隅·春』 (a cast of the active skill, no onibi).
    reg("senki", EV.BATTLE_START, () => openCorner(battle, m, "spring", SEASON_NAME.spring + "·先机"), "SELF", false);
    reg("corner-expire", EV.STATUS_EXPIRE, (ctx: any) => { if (ctx?.status === CORNER_ID && ctx?.entity?.id === m.id) closeCorner(m); }, "ALL", false);
    // Allied 妖术: remembered for the end of the action; Spring heals at once.
    reg("jutsu", EV.SKILL_END, async (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (!a || a.teamId !== m.teamId || !isOnmyojutsu(ctx?.skill)) return;
      const ids = (noteValue(m, N_JUTSU) ?? "").split(",").filter(Boolean);
      if (!ids.includes(String(a.id))) setNote(m, N_JUTSU, [...ids, a.id].join(","));
      if (seasonOf(m) !== "spring") return;
      await springHeal(battle, m, a, KI.springOnJutsu);
      if (a.id !== m.id) await springHeal(battle, m, m, KI.springOnJutsu);
    }, "ALL", false);
    // After each action: existing Spirits hit, then a new Spirit if an ally cast a 妖术 with the Corner open.
    reg("action-end", EV.ACTION_END, async (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (!a || !m.alive) return;
      if (turnAction(ctx)) for (const v of spiritBearers(battle, m)) await spiritStrike(battle, m, v, true, "行动后 (actor " + a.id + ")");
      const ids = (noteValue(m, N_JUTSU) ?? "").split(",").filter(Boolean);
      if (!ids.includes(String(a.id))) return;
      setNote(m, N_JUTSU, ids.filter(i => i !== String(a.id)).join(",") || null);
      if (cornerOpen(m)) attachSpirit(battle, m, "四时一隅：友方施放妖术");
    }, "ALL", false);
    // Seasonal Renewal: L2 damage reduction, then the non-lethal hit is undone.
    reg("renewal-dr", EV.BEFORE_DAMAGE, (ctx: any) => {
      if (ctx?.input?.target?.id !== m.id || !hasRenewal(m) || !ctx.result) return;
      ctx.result.final *= Math.max(0, hpRatio(m));
    }, "ALL", false);
    reg("renewal-undo", EV.AFTER_DAMAGE, (ctx: any) => {
      const applied = Number(ctx?.result?.applied ?? 0);
      if (ctx?.input?.target?.id !== m.id || !hasRenewal(m) || !m.alive || m.hpZero || !(applied > 0)) return;
      const before = m.hp;
      m.hp = Math.min(m.maxHp, m.hp + applied);
      battle.trace.push({ t: "PASSIVE_PROC", actor: m.id, skill: "岁时生息", effect: "未受到致命伤害：生命复原至伤害前", hpBefore: before, hpAfter: m.hp });
    }, "ALL", false);
    reg("death", EV.DEATH, (ctx: any) => {
      if (ctx?.target?.id !== m.id) return;
      closeCorner(m);
      for (const v of spiritBearers(battle, m)) {
        const st = v.statuses.find(s => s.def.id === SPIRIT_ID && s.sourceId === m.id);
        if (st) v.expireStatus(st);
      }
    }, "ALL", false);
    out.push({ entityId: m.id, mechanic: "华落四时生 (no crit, +" + (over * 100).toFixed(0) + "% damage / +" + (over * KI.critResPerCrid * 100).toFixed(0) + "% crit RES from crit DMG; −24% HP ⇒ Corner 3 turns, heal block but Spring, Turning Seasons +5% ATK & lethal-hit charge, Renewal on a season change, +1 onibi on the same season, Seasonal Spirits 40% / Autumn 120% ×3, Spring heals, L5 先机 Spring) · 弥天叶唳 / 四季大葬 (3 × 30% / 40% AoE + 120% per 24% HP lost on 1 / 3 lowest-ratio enemies, L5 Spirit hits) · KB AI (Autumn until 4 stacks, then skill 3)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "392_02": { note: "华落四时生: Corner, seasons, stacks, Renewal and Spirits run by betting-ki.ts (compiled status slots removed)", patch: { statusRefConditionOnly: [0, 1] } },
    "392_03": { note: "弥天叶唳 / 四季大葬: run by betting-ki.ts (compiled 3 × (30% + 120%) on everyone removed)", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  target,
  install,
};
