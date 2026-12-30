// compile/betting-miketsu.ts — 御馔津 (SSR 304, Global "Miketsu") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.json 304_01..304_03, buff 3041_1 灵符, tips_7 先机 / tips_104 沉默 / tips_105 封印 /
// tips_106 压制; data/kb/en-text.json (Global, same meaning); data/kb/ai.json row 304. Before this module only the
// compiled actives ran: no 一矢·封魔 at all (passive off), 狐狩界 had no 先机 and its 灵符 had no effect, and
// 燃爆·破魔箭 was a flat 195% (stacks ignored).
//   一矢 (304_01) · 100% ATK (compiled, unchanged). 一矢·封魔 (its passive clause): after every enemy action (the
//        enemy's NORMAL / NEW_TURN action end), 5% chance (40% while 狐狩界 stands) to strike that enemy for 100% ATK
//        (no soul trigger, the enemies' passives do not react) and, with 100% base chance (effect hit / resist
//        contest, one roll), 沉默 + 封印 (souls off) + 压制 (passives off) + 75% healing reduction for 1 turn.
//        Needs her alive, able to act and not passive-sealed.
//   狐狩界 (304_02, 3 onibi) · barrier until her next turn start (40% 封魔 chance) and +4 灵符 (cap 12). 先机: cast for
//        free at battle start.
//   灵符 · per stack, every ally +3% DEF, +2% damage dealt, +1 SPD (stacks live on her; the aura follows the count,
//        cleared on her death).
//   燃爆·破魔箭 (304_03, 3 onibi) · 195% ATK × (1 + 25% per 灵符 consumed); consumes all 灵符.
//   AI (KB) · no 灵符 ⇒ 狐狩界; with 灵符 ⇒ 50% 狐狩界 / 50% 燃爆·破魔箭; basic attack when onibi are short.
// Readings (unverified — noted in the report):
//   · "且在施放时将获得4层灵符" = on casting 狐狩界 (the compiler's statusStacks slot reads the same; the KB AI rows
//     "无灵符时 → 2技能" only make sense if the barrier itself gives them).
//   · "存在1回合" = until her next own turn start. Debuff duration (unstated) = 1 turn, counted on the BEARER's turns
//     (applied at its turn end ⇒ it covers its next turn).
//   · "不触发其御魂及被动" read as: the strike triggers no souls and the target side's passives do not react.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { targetableFoes,
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus,
  stacksOn, noteValue, setNote, applyContested, withEnemiesSuppressed, untargetableInBetting, isVictim
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { inOwnTurn } from "./betting-scope.ts";

export const MIKETSU = Object.freeze({
  sealChance: 0.05, barrierChance: 0.4, sealRatio: 100, sealTurns: 1, healDown: 0.75,
  talismanGain: 4, talismanCap: 12, perDef: 0.03, perDmg: 0.02, perSpd: 1,
  s3Ratio: 195, s3PerStack: 0.25,
});
export const TALISMAN_ID = "bet:3041_1", AURA_ID = "bet:3041_aura";
const N_BARRIER = "304:barrier:";
const SEAL_TAG = "304:demonSeal";

const talismanDef = () => markDef({ id: TALISMAN_ID, name: "灵符", category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  desc: "【通用、印记】每层使友方全体提升3%防御、2%伤害、1点速度。上限12层。" }, StatusBook);
const auraDef = () => markDef({ id: AURA_ID, name: "灵符·加护", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "betting-miketsu: 御馔津的灵符（每层 +3%防御 / +2%伤害 / +1速度）" }, StatusBook);
// 一矢·封魔's effects are counted on the BEARER's turns (markDef's default GLOBAL count ended them at the very next
// action end, i.e. the end of the victim's current turn, before it acted again).
const sealDef = () => markDef({ id: "bet:304_seal", name: "封印", category: StatusCategory.DEBUFF_STATE, suppressSoul: true,
  dispellable: true, removable: true, durationPolicy: "TARGET_TURN", desc: "betting-miketsu: 一矢·封魔 封印（御魂失效；按携带者回合计）" }, StatusBook);
const suppressDef = () => markDef({ id: "bet:304_suppress", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true,
  dispellable: true, removable: true, durationPolicy: "TARGET_TURN", desc: "betting-miketsu: 一矢·封魔 压制（被动失效；按携带者回合计）" }, StatusBook);
const healDownDef = () => markDef({ id: "bet:304_healdown", name: "减疗", category: StatusCategory.DEBUFF_STATE,
  dispellable: true, removable: true, durationPolicy: "TARGET_TURN", desc: "betting-miketsu: 一矢·封魔 减疗75%（按携带者回合计）" }, StatusBook);

export const isMiketsu = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "304_02") && !!skillById(e, "304_03");
export const talismansOn = (m: Entity): number => stacksOn(m, TALISMAN_ID, m.id);
export const barrierUp = (m: Entity): boolean => noteValue(m, N_BARRIER) === "1";

/** Sets her 灵符 count and rebuilds the ally aura. */
export function setTalismans(battle: any, m: Entity, n: number, why: string): number {
  const next = setStackedStatus(m, talismanDef(), n, MIKETSU.talismanCap, m.id, []);
  const per = m.alive ? next : 0;
  for (const a of battle.teams[m.teamId].members as Entity[]) {
    if (!a.alive) continue;
    setStackedStatus(a, auraDef(), per, MIKETSU.talismanCap, m.id, [
      { prop: "def", value: MIKETSU.perDef, mode: "ADD_RATE" },
      { prop: "dmgDealtB", value: MIKETSU.perDmg, mode: "FIXED" },
      { prop: "spd", value: MIKETSU.perSpd, mode: "FIXED" },
    ]);
  }
  battle.trace.push({ t: "STACKS", id: m.id, status: TALISMAN_ID, name: "灵符", stacks: next, reason: why });
  return next;
}

/** 狐狩界: barrier until her next turn start + 4 灵符. */
export function foxBarrier(battle: any, m: Entity, why: string): void {
  if (!m.alive) return;
  setNote(m, N_BARRIER, 1);
  battle.trace.push({ t: "FIELD_APPLY", src: m.id, name: "狐狩界", duration: 1, note: "一矢·封魔 概率提升至40%", reason: why });
  setTalismans(battle, m, talismansOn(m) + MIKETSU.talismanGain, why);
}

/**
 * 一矢·封魔 on the enemy that just acted. `inBearerTurn`: fired at the end of the victim's own turn (the handler always
 * is), whose tick takes one off ⇒ +1 so the effects still cover its next turn.
 */
export async function demonSeal(battle: any, m: Entity, v: Entity, inBearerTurn = inOwnTurn(battle, v)): Promise<void> {
  if (!m.alive || !v?.alive) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: m.id, skill: "一矢·封魔", target: v.id, effect: "敌方行动后施放" });
  const ratio = Number(skillById(m, "304_01")?.ir?.damage?.[0]?.ratioMax ?? MIKETSU.sealRatio) / 100;
  await withEnemiesSuppressed(battle, m, { soul: true, passive: true }, async () => {
    await battle.withinResolution({ id: "HIT:一矢·封魔#1", type: "HIT" }, () =>
      dealDamage(battle, { source: m, target: v, base: m.prop("atk") * ratio, rate: 1, type: DamageType.NORMAL, skillTag: SEAL_TAG, noSoul: true } as any));
  });
  if (!v.alive) return;
  const turns = MIKETSU.sealTurns + (inBearerTurn ? 1 : 0);
  if (!await applyContested(battle, m, v, bearerTurnControl("silence"), 1, turns, [], { skill: "一矢·封魔", ref: "tips_104" })) return;
  for (const [def, eff] of [[sealDef(), []], [suppressDef(), []], [healDownDef(), [{ prop: "healDown", value: MIKETSU.healDown, mode: "FIXED" as const }]]] as const) {
    const a = v.addStatus(def, m.id, 1, turns, eff as any, 1);
    battle.trace.push({ t: "STATUS_APPLY", src: m.id, dst: v.id, status: def.id, name: def.name, category: def.category, duration: turns, known: true, tag: (a as any)?.tag ?? null, skill: "一矢·封魔" });
  }
}

function damageHook(x: any): any {
  if (!bettingActive() || x?.id !== "304_03") return null;
  return {
    kind: "MIKETSU_BURST",
    run: async (battle: any, m: Entity, hurt: Entity[], primary?: Entity) => {
      const v = primary?.alive && isVictim(m, primary) ? primary
        : (targetableFoes(battle, m)[0] ?? null);
      if (!v) return;
      hurt.push(v);
      const n = talismansOn(m);
      setTalismans(battle, m, 0, x.name + "：消耗所有灵符");
      const ratio = Number(x.damage?.[0]?.ratioMax ?? MIKETSU.s3Ratio) / 100 * (1 + MIKETSU.s3PerStack * n);
      await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, () =>
        battle.damage(m, v, m.prop("atk") * ratio, DamageType.NORMAL, 1, null));
    },
  };
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || x?.id !== "304_02" || !isMiketsu(self)) return false;
  foxBarrier(battle, self, x.name);
  return true;
}

/** KB AI: no 灵符 ⇒ 狐狩界; else 50% 狐狩界 / 50% 燃爆·破魔箭; short of onibi ⇒ basic. */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isMiketsu(self)) return null;
  const orbs = battle.teams[self.teamId].orbs.current;
  const s2 = skillById(self, "304_02"), s3 = skillById(self, "304_03"), s1 = skillById(self, "304_01");
  const can = (sk: any) => sk && costOf(sk) <= orbs;
  if (talismansOn(self) === 0) {
    if (can(s2)) return { skill: s2, rule: "友方御馔津均无灵符时 → 2技能" };
    return { skill: s1, rule: "无灵符、鬼火不足 → 普攻" };
  }
  battle.rng.expect("304_ai");
  const pick = battle.rng.testHit(0.5) ? s2 : s3;
  if (can(pick)) return { skill: pick, rule: pick === s2 ? "存在灵符，50%概率 → 2技能" : "50%概率 → 3技能" };
  return { skill: s1, rule: "鬼火不足 → 普攻" };
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  for (const m of entities.filter(isMiketsu)) {
    const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive: boolean) =>
      registerOwnerHandler(battle, "betting:304:" + id + ":" + m.id, m.id, code, fn, range, { passive });
    // 先机 狐狩界 (an active skill: not stopped by passive seals).
    reg("senki", EV.BATTLE_START, () => foxBarrier(battle, m, "狐狩界·先机"), "SELF", false);
    reg("barrier-end", EV.TURN_START, (ctx: any) => {
      if (ctx?.actor?.id !== m.id || (ctx.type !== "NORMAL" && ctx.type !== "NEW_TURN") || !barrierUp(m)) return;
      setNote(m, N_BARRIER, null);
      battle.trace.push({ t: "FIELD_EXPIRE", src: m.id, name: "狐狩界" });
    }, "SELF", false);
    // 一矢·封魔 (passive clause of 一矢).
    reg("seal", EV.ACTION_END, async (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (!a?.alive || a.teamId === m.teamId || (ctx.type !== "NORMAL" && ctx.type !== "NEW_TURN")) return;
      if (!m.alive || isActionPrevented(m.statusDefs()) || untargetableInBetting(a)) return;
      battle.rng.expect("304_seal");
      if (!battle.rng.testHit(barrierUp(m) ? MIKETSU.barrierChance : MIKETSU.sealChance)) return;
      await demonSeal(battle, m, a, true);
    }, "ALL", true);
    out.push({ entityId: m.id, mechanic: "一矢·封魔 (5% / 40% in barrier after each enemy action: 100% + silence/seal/suppress/−75% heal 1 turn) · 狐狩界 (先机, barrier to her next turn, +4 灵符 cap 12: +3% DEF / +2% dmg / +1 SPD per stack to allies) · 燃爆·破魔箭 (+25% per 灵符 consumed) · KB AI" });
  }
  // 灵符 aura ends with her.
  if (out.length) ensureGlobalHandler(battle, "betting:304:death", EV.DEATH, (ctx: any) => {
    const t: Entity | undefined = ctx?.target;
    if (t && isMiketsu(t) && talismansOn(t) > 0) setTalismans(battle, t, 0, "御馔津阵亡");
  });
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "304_01": { note: "一矢: the silence (with seal / suppress / heal-down) belongs to 一矢·封魔, run by betting-miketsu.ts; the compiled slot put a 100% caster-turn silence on every basic attack", patch: { controlRefs: [] } },
    "304_02": { note: "狐狩界: barrier, 先机 and the 灵符 aura run by betting-miketsu.ts (compiled field / status slot removed)", patch: { field: null, statusRefConditionOnly: [0], statusStacks: null, statusCaps: null } },
    "304_03": { note: "燃爆·破魔箭: +25% per 灵符 consumed — betting-miketsu.ts damage hook (compiled status slot removed)", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  install,
};
