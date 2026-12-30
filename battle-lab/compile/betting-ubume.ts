// compile/betting-ubume.ts — 姑获鸟 (SR 262, Global "Ubume") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 262_01..262_03 (+ upgrade lines), buff 2622_1 羽初 (Feather Origin), tips_9 协战
// (Assist); data/kb/en-text.json (Global: Umbrella Sword / Assist / Soaring Crane Slash, Feather Origin);
// data/kb/ai.json row 262 (cast 3技能 always; 1技能 target an enemy below 20% HP first).
// Before this module: Umbrella Sword dealt 96% (correct) without its 20% DEF ignore (recognized, never applied); Assist
// (a passive) did nothing — no assist, no Feather Origin; Soaring Crane Slash ran 3 x 41% to all + 108% on the target
// (compiled segments, correct) without the L5 200% cleave.
//   伞剑 Umbrella Sword (262_01) · 96% ATK (L5) on the target, ignoring 20% of its DEF (damage loop replaced so the DEF
//        ignore applies to this skill only, also when it is cast as an assist).
//   协战 Assist (262_02, passive) · when an ally uses a normal attack on an enemy that is still alive, 30% chance (60%
//        with Feather Origin) that she uses Umbrella Sword on the same enemy (pseudo turn, statuses not ticked).
//        Feather Origin (2622_1, General / Mark): while her total ATK is the highest among allied non-summon units she
//        holds it — damage dealt +100%, assist chance 60%. Re-checked at battle start, at every turn start and every
//        skill start (any unit), and before each assist roll. Sealed by passive suppression (no assist, no mark).
//        The EXP line is out of battle (ignored).
//   天翔鹤斩 Soaring Crane Slash (262_03, 3 onibi) · 3 x 41% ATK to every enemy (L5), then a cleave of 108% ATK (L5) on
//        the target; L5: 200% instead if the target is below 60% HP or is the last enemy standing (checked at the
//        cleave, after the 3 waves). Damage loop replaced (same HIT scope names as the compiled segments).
//   AI   · KB row 262: Soaring Crane Slash whenever affordable, else Umbrella Sword; Umbrella Sword targets an enemy
//        below 20% HP first — both compiled correctly (checked in AI_DECISION rows), kept.
// Readings (unverified — listed in the coverage note):
//   · "友方" = any other allied unit (summons included, as tips_9 words it); the ally's normal attack is a skill whose
//     id ends in _01. One roll per ally normal attack; no assist if that attack already defeated the target.
//   · Assists never chain: no assist from a normal attack made inside a pseudo turn (assists, counters, extra casts).
//   · "总攻击最高": ties count as highest; only living allies are compared. The mark is re-evaluated at the event
//     points above (not continuously within one skill).
//   · The cleave targets the selected enemy; if the waves defeated it, a random living enemy (then the 60% / last-
//     target check applies to that one). The 200% replaces the 108% (not added to it).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, passiveSuppressed,
  untargetableInBetting, PERSIST, isVictim
} from "./betting-shared.ts";
import { randomHitTarget } from "./betting-random-hit.ts";

export const UBUME262 = Object.freeze({
  basicRatio: 96,          // 262_01 L5
  defIgnore: 0.2,          // 262_01: 无视20%防御
  assist: 0.3,             // 262_02: 30%概率协战
  assistMarked: 0.6,       // 2622_1: 协战概率提升至60%
  markDmg: 1,              // 2622_1: 提升100%伤害
  waveRatio: 41, waves: 3, // 262_03 L5: 全体伤害 41% x 3
  cleaveRatio: 108,        // 262_03 L5: 劈斩 108%
  cleaveBoosted: 200,      // 262_03 L5: 目标生命值低于60%或是最后1个目标 ⇒ 200%
  cleaveHp: 0.6,
});
export const FEATHER_ID = "bet:262_featherOrigin";
const DEF_CONSTANT = 300;   // kernel/damage.ts defenseMultiplier = 300 / (300 + def)

const featherDef = () => markDef({ id: FEATHER_ID, name: "羽初", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  dispellable: false, removable: false,
  desc: "【通用、印记】提升100%伤害，协战概率提升至60%。（betting: 姑获鸟总攻击为友方非召唤物单位中最高时持有）" }, StatusBook);

export const isUbume262 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "262_02") && !!skillById(e, "262_03");
const enemiesOf = (battle: any, u: Entity): Entity[] =>
  (battle.enemiesOf(u.teamId) as Entity[]).filter(e => e.alive && !untargetableInBetting(e));
const isNormalAttack = (sk: any): boolean => /_01s?$/.test(String(sk?.ir?.id ?? ""));
export const hasFeather = (u: Entity): boolean => u.statuses.some(s => s.def.id === FEATHER_ID && s.sourceId === u.id);

// ───────────────────────── 羽初 Feather Origin ─────────────────────────

/** true when her total ATK is the highest (ties included) among living allied non-summon units. */
export function featherHolds(battle: any, u: Entity): boolean {
  if (!u.alive || passiveSuppressed(u)) return false;
  const mine = u.prop("atk");
  return (battle.teams[u.teamId].members as Entity[]).every(m => m.id === u.id || !m.alive || isSummonUnit(m) || m.prop("atk") <= mine);
}

/** Adds / removes Feather Origin to match the condition. Returns whether she holds it. */
export function refreshFeather(battle: any, u: Entity, why: string): boolean {
  if (!u.alive) return false;
  const want = featherHolds(battle, u), has = hasFeather(u);
  if (want && !has) {
    u.addStatus(featherDef(), u.id, 1, PERSIST, [{ prop: "dmgDealtB", value: UBUME262.markDmg, mode: "FIXED" }], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: u.id, dst: u.id, status: FEATHER_ID, name: "羽初", category: StatusCategory.BUFF_MARK, ref: "buff_2622_1", known: true, skill: "协战", reason: why });
  } else if (!want && has) {
    const st = u.statuses.find(s => s.def.id === FEATHER_ID && s.sourceId === u.id);
    if (st) u.expireStatus(st);
    battle.trace.push({ t: "PASSIVE_PROC", actor: u.id, skill: "协战", effect: "总攻击不再是友方最高，失去羽初", reason: why });
  }
  return want;
}

// ───────────────────────── damage ─────────────────────────

/** Units whose Umbrella Sword hit is running (its 20% DEF ignore applies). */
const piercing = new WeakSet<Entity>();

function onBeforeDamage(u: Entity, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!src || !dst || !res || src.id !== u.id || dst.teamId === u.teamId || !piercing.has(u)) return;
  const old = Number(res.defenseMultiplier), def = Math.max(0, dst.prop("def"));
  if (!(old > 0) || !(def > 0)) return;
  const next = DEF_CONSTANT / (DEF_CONSTANT + def * (1 - UBUME262.defIgnore));
  res.final *= next / old;
  res.defenseMultiplier = next;
}

async function umbrellaSword(battle: any, u: Entity, x: any, hurt: Entity[], primary?: Entity): Promise<void> {
  const v = primary?.alive && isVictim(u, primary) ? primary : enemiesOf(battle, u)[0];
  if (!v) return;
  hurt.push(v);
  const ratio = Number(x.damage?.[0]?.ratioMax ?? UBUME262.basicRatio) / 100;
  piercing.add(u);
  try {
    await battle.withinResolution({ id: "HIT:" + (x.name ?? "伞剑") + "#1", type: "HIT" },
      () => battle.damage(u, v, u.prop("atk") * ratio, DamageType.NORMAL, 1, null));
  } finally { piercing.delete(u); }
}

async function craneSlash(battle: any, u: Entity, x: any, hurt: Entity[], primary?: Entity): Promise<void> {
  const name = x.name ?? "天翔鹤斩";
  for (let h = 1; h <= UBUME262.waves; h++) {
    const all = enemiesOf(battle, u);
    if (!all.length) return;
    await battle.withinResolution({ id: "HIT:" + name + "#1." + h, type: "HIT" }, async () => {
      for (const v of all) {
        if (!v.alive) continue;
        if (!hurt.includes(v)) hurt.push(v);
        await battle.damage(u, v, u.prop("atk") * (UBUME262.waveRatio / 100), DamageType.NORMAL, 1, null);
      }
    });
  }
  const left = enemiesOf(battle, u);
  let t: Entity | null = primary?.alive && isVictim(u, primary) && left.includes(primary) ? primary : null;
  if (!t && left.length) {
    battle.rng.expect("ubume262_cleave_retarget");
    t = randomHitTarget(battle, u, battle.rng.pick(left) ?? left[0]);
    if (t) battle.trace.push({ t: "PASSIVE_PROC", actor: u.id, skill: name, effect: "所选目标已被击败，劈斩随机敌方", target: t.id });
  }
  if (!t) return;
  const boosted = t.hp / Math.max(1, t.maxHp) < UBUME262.cleaveHp || left.length === 1;
  if (boosted) battle.trace.push({ t: "PASSIVE_PROC", actor: u.id, skill: name, effect: "目标生命值低于60%或是最后1个目标，劈斩伤害提升至200%", target: t.id });
  const ratio = (boosted ? UBUME262.cleaveBoosted : UBUME262.cleaveRatio) / 100;
  if (!hurt.includes(t)) hurt.push(t);
  await battle.withinResolution({ id: "HIT:" + name + "#2.1", type: "HIT" },
    () => battle.damage(u, t!, u.prop("atk") * ratio, DamageType.NORMAL, 1, null));
}

function damageHook(x: any): any {
  if (!bettingActive()) return null;
  if (x?.id === "262_01") return { kind: "UBUME262_UMBRELLA_SWORD", run: (b: any, u: Entity, hurt: Entity[], p?: Entity) => umbrellaSword(b, u, x, hurt, p) };
  if (x?.id === "262_03") return { kind: "UBUME262_CRANE_SLASH", run: (b: any, u: Entity, hurt: Entity[], p?: Entity) => craneSlash(b, u, x, hurt, p) };
  return null;
}

// ───────────────────────── 协战 Assist ─────────────────────────

const assisting = new WeakSet<object>();

const inPseudoTurn = (battle: any): boolean => {
  const cur = battle.bus?.currentEvent ?? null;
  return cur !== null && battle.bus.ancestry(cur).some((n: any) => n.code === TurnType.PSEUDO_TURN);
};

/** An ally's normal attack on a living enemy: 30% (60% with Feather Origin) ⇒ Umbrella Sword on the same enemy. */
export async function onAllyBasic(battle: any, u: Entity, ctx: any): Promise<boolean> {
  const { actor, skill, target } = ctx ?? {};
  if (!actor || actor.id === u.id || actor.teamId !== u.teamId || !isNormalAttack(skill)) return false;
  if (!target || target.teamId === u.teamId || !target.alive || !u.alive) return false;
  if (assisting.has(battle) || inPseudoTurn(battle) || isActionPrevented(u.statusDefs()) || passiveSuppressed(u)) return false;
  const basic = skillById(u, "262_01");
  if (!basic) return false;
  const p = refreshFeather(battle, u, "ASSIST_CHECK") ? UBUME262.assistMarked : UBUME262.assist;
  battle.rng.expect("ubume262_assist");
  if (!battle.rng.testHit(p)) return false;
  battle.trace.push({ t: "ASSIST", actor: u.id, ally: actor.id, target: target.id, skill: basic.name, chance: p, clause: "协战：友方普攻敌方目标时一起普攻" });
  assisting.add(battle);
  try { await battle.runPseudoTurn(u, TurnType.PSEUDO_TURN, { skill: basic, target }); } finally { assisting.delete(battle); }
  return true;
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  for (const u of entities.filter(isUbume262)) {
    const tag = "betting:262:";
    for (const code of [EV.BATTLE_START, EV.TURN_START, EV.SKILL_START]) {
      ensureGlobalHandler(battle, tag + "feather:" + code + ":" + u.id, code, () => { refreshFeather(battle, u, code); });
    }
    registerOwnerHandler(battle, tag + "assist:" + u.id, u.id, EV.SKILL_END, async (ctx: any) => { await onAllyBasic(battle, u, ctx); }, "ALL");
    registerOwnerHandler(battle, tag + "pierce:" + u.id, u.id, EV.BEFORE_DAMAGE, (ctx: any) => { onBeforeDamage(u, ctx); }, "ALL", { passive: false });
    refreshFeather(battle, u, "INSTALL");
    out.push({ entityId: u.id, mechanic: "伞剑 96% ignoring 20% DEF · 协战 30% assist (60% with 羽初) · 羽初 (highest ATK among allies) +100% damage · 天翔鹤斩 3 x 41% all + 108% cleave (200% if <60% HP or last enemy)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "262_02": { note: "协战: the assist roll and Feather Origin (2622_1) are run by betting-ubume.ts (compiled status slot of the never-cast passive removed)", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  install,
};
