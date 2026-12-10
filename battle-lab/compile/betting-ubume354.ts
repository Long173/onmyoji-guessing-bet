// compile/betting-ubume354.ts — 待宵姑获鸟 (SP 354, Global "Guardian Ubume") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 354_01..354_03 (+ upgrade lines), buff 3542_1 羽授 (Feather Grant), tips_11
// 唯一效果; data/kb/en-text.json (Global: Ink Wind / Ink Shadow / Ink Shadow Sword Light, Feather Grant / Feather
// Thought); kamigame.jp (JP server) for 羽念 Feather Thought, absent from the KB: "攻撃力が永久に5%アップ、最大5重";
// data/kb/ai.json row 354 (cast 3技能 always; 1技能 target <20% HP first; 3技能 target highest absolute HP).
// Before this module: Ink Wind was a plain 125% hit (no counter, no replacement), Ink Shadow put a 2-stack 3542_1 on
// her at each turn start that did nothing, Sword Light dealt 130% to all + 3 x 74% to the selected target with no
// retarget and no L5 bonuses.
//   墨风 Ink Wind (354_01) · 125% ATK (L5, compiled ratio; the damage loop is replaced). Counter of her normal attacks
//        (own turn or assist), 2 at battle start: after every 3, the next normal attack is replaced by Ink Shadow
//        Sword Light (full damage: L5 removes the −30%) on the same target, no onibi, and the counter restarts at 0.
//        KB target rule (an enemy below 20% HP first, lowest ratio): hand-written (the compiled row never resolved).
//   墨影 Ink Shadow (354_02, passive, tips_11: one Ubume per side) · at each of her turn starts (normal or new) she
//        gains 2 Feather Grant (no cap stated). The first normal attack of each ally in each turn (any action of that
//        ally: own turn, counter, assist), on an enemy that is still alive: she always assists (a pseudo turn: Ink Wind
//        on the same enemy, counter included) and consumes 1 Feather Grant; then that ally gains 1 Feather Thought
//        (+5% ATK per stack, max 5, until battle end). Sealed by passive suppression; no assist while she cannot act.
//   墨影剑光 Ink Shadow Sword Light (354_03, 3 onibi) · 130% ATK to every enemy (one hit each, L4), then 3 x 74% (L4)
//        to the selected target; if Ink Shadow defeated it, the sword qi hits the enemy with the highest HP instead.
//        L5: sword qi damage +10% per Ink Shadow crit and +15% per enemy Ink Shadow defeated (additive).
//        KB AI (cast whenever affordable, target highest absolute HP): compiled, kept.
// Readings (unverified — listed in the coverage note):
//   · The replacement resets the counter (cycle: 3 Ink Wind + 1 Sword Light); assists count as normal attacks and can
//     be the replaced one; the real 3-onibi cast does not touch the counter.
//   · Feather Grant has no cap; stacks carry over. "每回合" = each turn of the battle (battle.turn), per ally.
//   · An ally's basic that killed its target: no assist and no stack consumed. Allied summons do not trigger it.
//   · Feather Thought is not dispellable (category unknown). Her assists are pseudo turns that do not tick statuses.
//   · Sword qi stops if its target dies mid-volley; "highest HP" = current HP, ties to the first in team order.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, noteValue, setNote, setStackedStatus,
  stacksOn, untargetableInBetting,
} from "./betting-shared.ts";

export const UBUME354 = Object.freeze({
  basicRatio: 125,          // 354_01 L5
  startBasics: 2,           // 354_01: 战斗开始时，视为已经普攻2次
  replaceEvery: 3,          // 354_01: 每3次普攻后，下1次普攻会替换为『墨影剑光』
  replacedCut: 0,           // 354_01 L5: 不再降低30%
  grantPerTurn: 2,          // 354_02: 回合开始时，获得2层羽授
  grantCap: 99,             // no cap stated
  thoughtAtk: 0.05,         // 羽念: 攻击 +5% / 层 (kamigame.jp)
  thoughtCap: 5,
  shadowRatio: 130,         // 354_03 L4
  qiRatio: 74, qiHits: 3,   // 354_03 L4
  perCrit: 0.1, perKill: 0.15,   // 354_03 L5
  lowHp: 0.2,               // KB AI: 1技能优先选择血量低于20%的敌方
});
export const GRANT_ID = "bet:354_featherGrant";
export const THOUGHT_ID = "bet:354_featherThought";
export const NOTE_BASICS = "ubume354:basics=";
const NOTE_ALLY_TURN = "ubume354:basicTurn=";

const grantDef = () => markDef({ id: GRANT_ID, name: "羽授", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  dispellable: false, removable: false,
  desc: "【通用、印记】队友每回合首次普攻时，待宵姑获鸟必然协战并消耗1层羽授。协战后，该队友获得1层羽念。" }, StatusBook);
const thoughtDef = () => markDef({ id: THOUGHT_ID, name: "羽念", category: StatusCategory.BUFF_STATE, durationPolicy: "GLOBAL",
  dispellable: false, removable: false, desc: "攻击永久提升5%，最多叠加5层。（betting: kamigame.jp）" }, StatusBook);

export const isUbume354 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "354_02") && !!skillById(e, "354_03");
const enemiesOf = (battle: any, u: Entity): Entity[] =>
  (battle.enemiesOf(u.teamId) as Entity[]).filter(e => e.alive && !untargetableInBetting(e));
const isNormalAttack = (sk: any): boolean => /_01s?$/.test(String(sk?.ir?.id ?? ""));
export const basicsOf = (u: Entity): number => Number(noteValue(u, NOTE_BASICS) ?? UBUME354.startBasics);
export const grantsOf = (u: Entity): number => stacksOn(u, GRANT_ID, u.id);
export const setGrants = (u: Entity, n: number): number => setStackedStatus(u, grantDef(), n, UBUME354.grantCap, u.id, []);
export const thoughtsOf = (a: Entity, u: Entity): number => stacksOn(a, THOUGHT_ID, u.id);

// ───────────────────────── 墨影剑光 ─────────────────────────

/** Ink Shadow (all enemies), then the sword qi volley (selected target, or the highest-HP enemy if it fell). */
export async function swordLight(battle: any, u: Entity, primary: Entity | undefined, hurt: Entity[], name: string, cut = 0): Promise<{ crits: number; kills: number }> {
  const atk = u.prop("atk"), keep = 1 - cut;
  let crits = 0, kills = 0;
  for (const v of enemiesOf(battle, u)) {
    hurt.push(v);
    const r: any = await battle.withinResolution({ id: "HIT:" + name + "#ink:" + v.id, type: "HIT" },
      () => battle.damage(u, v, atk * (UBUME354.shadowRatio / 100) * keep, DamageType.NORMAL, 1, null));
    if (r?.isCrit) crits++;
    if (!v.alive) kills++;
  }
  let t = primary?.alive && primary.teamId !== u.teamId ? primary : null;
  if (!t) {
    const left = enemiesOf(battle, u);
    t = left.reduce<Entity | null>((m, e) => (!m || e.hp > m.hp ? e : m), null);
    if (t && primary) battle.trace.push({ t: "PASSIVE_PROC", actor: u.id, skill: name, effect: "所选目标被墨影击败，剑气攻击生命最高的敌方", target: t.id });
  }
  if (!t) return { crits, kills };
  const bonus = 1 + UBUME354.perCrit * crits + UBUME354.perKill * kills;
  if (!hurt.includes(t)) hurt.push(t);
  for (let i = 1; i <= UBUME354.qiHits && t.alive; i++) {
    await battle.withinResolution({ id: "HIT:" + name + "#qi" + i, type: "HIT" },
      () => battle.damage(u, t!, atk * (UBUME354.qiRatio / 100) * bonus * keep, DamageType.NORMAL, 1, null));
  }
  return { crits, kills };
}

function damageHook(x: any): any {
  if (!bettingActive()) return null;
  if (x?.id === "354_03") {
    return {
      kind: "UBUME354_SWORD_LIGHT",
      run: async (battle: any, u: Entity, hurt: Entity[], primary?: Entity) => { await swordLight(battle, u, primary, hurt, x.name ?? "墨影剑光"); },
    };
  }
  if (x?.id !== "354_01") return null;
  const name = x.name ?? "墨风";
  return {
    kind: "UBUME354_INK_WIND",
    run: async (battle: any, u: Entity, hurt: Entity[], primary?: Entity) => {
      const v = primary?.alive && primary.teamId !== u.teamId ? primary : enemiesOf(battle, u)[0];
      if (!v) return;
      if (isUbume354(u)) {
        const n = basicsOf(u);
        if (n >= UBUME354.replaceEvery) {
          setNote(u, NOTE_BASICS, 0);
          const sl = skillById(u, "354_03");
          battle.trace.push({ t: "PASSIVE_PROC", actor: u.id, skill: name, effect: "每3次普攻后，下1次普攻替换为『墨影剑光』", target: v.id });
          await swordLight(battle, u, v, hurt, sl?.name ?? "墨影剑光", UBUME354.replacedCut);
          return;
        }
        setNote(u, NOTE_BASICS, n + 1);
      }
      hurt.push(v);
      const ratio = Number(x.damage?.[0]?.ratioMax ?? UBUME354.basicRatio) / 100;
      await battle.withinResolution({ id: "HIT:" + name + "#1", type: "HIT" },
        () => battle.damage(u, v, u.prop("atk") * ratio, DamageType.NORMAL, 1, null));
    },
  };
}

/** KB target rule of Ink Wind (an enemy below 20% HP first, lowest ratio); the compiled row never resolved it. */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "354_01" || !isUbume354(self)) return null;
  const ratio = (e: Entity): number => e.hp / Math.max(1, e.maxHp);
  const low = cands.filter(c => c.alive && c.teamId !== self.teamId && ratio(c) < UBUME354.lowHp).sort((a, b) => ratio(a) - ratio(b));
  return low[0] ? { target: low[0], rule: "待宵姑获鸟: 墨风优先选择血量低于20%的敌方 (KB)" } : null;
}

// ───────────────────────── 墨影 协战 ─────────────────────────

const assisting = new WeakSet<object>();

/** An ally's normal attack: the first of that ally in this turn ⇒ assist (1 Feather Grant), then +1 Feather Thought. */
export async function onAllyBasic(battle: any, u: Entity, ctx: any): Promise<boolean> {
  const { actor, skill, target } = ctx ?? {};
  if (!actor || actor.id === u.id || actor.teamId !== u.teamId || isSummonUnit(actor) || !isNormalAttack(skill)) return false;
  if (!target || target.teamId === u.teamId) return false;
  const turn = String(battle.turn);
  if (noteValue(actor, NOTE_ALLY_TURN) === turn) return false;   // not its first normal attack this turn
  setNote(actor, NOTE_ALLY_TURN, turn);
  if (!u.alive || !target.alive || assisting.has(battle) || isActionPrevented(u.statusDefs()) || grantsOf(u) < 1) return false;
  const basic = skillById(u, "354_01");
  if (!basic) return false;
  setGrants(u, grantsOf(u) - 1);
  battle.trace.push({ t: "ASSIST", actor: u.id, ally: actor.id, target: target.id, skill: basic.name, clause: "羽授：队友每回合首次普攻时，必然协战" });
  assisting.add(battle);
  try { await battle.runPseudoTurn(u, TurnType.PSEUDO_TURN, { skill: basic, target }); } finally { assisting.delete(battle); }
  if (actor.alive) {
    const n = setStackedStatus(actor, thoughtDef(), thoughtsOf(actor, u) + 1, UBUME354.thoughtCap, u.id,
      [{ prop: "atk", value: UBUME354.thoughtAtk, mode: "ADD_RATE" }]);
    battle.trace.push({ t: "STATUS_APPLY", src: u.id, dst: actor.id, status: THOUGHT_ID, name: "羽念", category: StatusCategory.BUFF_STATE, stacks: n, known: true, skill: "墨影" });
  }
  return true;
}

const realTurn = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const seen = new Set<number>();
  for (const u of entities.filter(isUbume354)) {
    if (noteValue(u, NOTE_BASICS) === null) setNote(u, NOTE_BASICS, UBUME354.startBasics);
    if (seen.has(u.teamId)) continue;   // 唯一效果: one Ink Shadow per side
    seen.add(u.teamId);
    registerOwnerHandler(battle, "betting:354:grant:" + u.id, u.id, EV.TURN_START, (ctx: any) => {
      if (ctx?.actor?.id !== u.id || !u.alive || !realTurn(ctx)) return;
      const n = setGrants(u, grantsOf(u) + UBUME354.grantPerTurn);
      battle.trace.push({ t: "STATUS_APPLY", src: u.id, dst: u.id, status: GRANT_ID, name: "羽授", category: StatusCategory.BUFF_MARK, stacks: n, ref: "buff_3542_1", known: true, skill: "墨影" });
    });
    registerOwnerHandler(battle, "betting:354:assist:" + u.id, u.id, EV.SKILL_END, async (ctx: any) => { await onAllyBasic(battle, u, ctx); }, "ALL");
    out.push({ entityId: u.id, mechanic: "墨风 125%, 2 counted at start, every 4th normal attack = 墨影剑光 (full) · 墨影 +2 羽授 per turn start, ally's first basic each turn ⇒ assist (1 羽授) + 1 羽念 (+5% ATK, max 5) · 墨影剑光 130% all + 3x74% (retarget highest HP), L5 +10%/crit +15%/kill" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "354_02": { note: "墨影: Feather Grant stacks, assists and Feather Thought are run by betting-ubume354.ts (compiled 2-stack 3542_1 slot removed)", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  target,
  install,
};
