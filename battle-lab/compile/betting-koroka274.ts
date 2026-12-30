// compile/betting-koroka274.ts — 古笼火 (R 274, Global "Koroka") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.json 274_01..274_03 (+ upgrade lines), buff 2743_1 恶戏状态, tips_2 基础概率 / 104 沉默;
// data/kb/ai.json row 274; duel note ("onibi when hit is luck, may help the enemy"); vdlonmyoji hero/274.json (the awakened
// line of 274_02, onibi at 0, is already in the KB; no sub-skills).
//   火风车 (274_01) · 125% ATK (L5) and the KB target rule (an enemy below 20% HP first): compiled, kept.
//   灵运 (274_02, passive, sealed by passive suppression) · attacked: 30% (L3) to gain 1 onibi; acting with 0 onibi: +1 onibi.
//   恶戏之火 (274_03, 3 onibi) · any unit but herself: 100% base chance (certain on an ally) of 恶戏状态 for 2 turns:
//        the bearer is silenced AND deals 30% (L5) more damage.
//   AI (KB) · 274_03 whenever affordable (compiled, kept); target hand-written: an enemy that is not silenced first.
// Readings (unverified — listed in the coverage note):
//   · 恶戏状态's damage bonus belongs to its bearer, an enemy included (both halves of the buff describe the bearer).
//   · The onibi is rolled once per enemy attack (one skill cast), not per hit; conduction, indirect, soul, reflected and
//     damage-over-time damage is no attack; the attack that defeats her gives nothing.
//   · 行动时 = the start of her own turn (extra turns included, counterattacks not), and only when she is able to act.
//   · 恶戏状态 lasts 2 of the bearer's turns, a new cast refreshes it; dispellable (compiled definition, kept).
//   · Several unsilenced enemies: the first candidate (engine default; the KB gives no further order).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook, findImmuneStatus, isActionPrevented } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, applyContested, setStackedStatus, gainOrbs, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const KOROKA = Object.freeze({ hitChance: 0.3, onibi: 1, mischiefChance: 1, mischiefTurns: 2, mischiefDamage: 0.3 });
export const MISCHIEF_ID = "bet:2743_1";
const LUCK = "274_02", MISCHIEF = "274_03";
const LUCK_NAME = "灵运", MISCHIEF_NAME = "恶戏状态";

export const mischiefDef = (): StatusDef => markDef({ id: MISCHIEF_ID, name: MISCHIEF_NAME, category: StatusCategory.DEBUFF_MARK,
  durationPolicy: "TARGET_TURN", dispellable: true, removable: true, preventsSkill: true, desc: "【减益、印记】沉默，提升30%伤害。" }, StatusBook);

export const isKoroka = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, LUCK) && !!skillById(e, MISCHIEF);
const isSilenced = (e: Entity): boolean => e.statuses.some(s => s.def.id === "silence" || (s.def.preventsSkill && /沉默/.test(s.def.desc)));

// ───────────────────────── 恶戏之火 ─────────────────────────

/** An ally cannot resist it (必定命中), but an immunity still stops it. */
function applyToAlly(battle: any, k: Entity, v: Entity, turns: number, skill: string): boolean {
  const def = mischiefDef();
  const imm = findImmuneStatus(v, def, battle.policies?.immune?.debuffCoversControl ?? true);
  if (imm) {
    battle.trace.push({ t: "IMMUNE", src: k.id, dst: v.id, status: def.id, name: def.name, by: imm.def.id, kind: imm.kind, consumed: imm.consumed, ref: "2743_1", skill });
    return false;
  }
  v.addStatus(def, k.id, 1, turns, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: v.id, status: def.id, name: def.name, category: def.category, duration: turns, ref: "2743_1", known: true, skill });
  return true;
}

const afterCast: BettingKit["afterCast"] = async (battle, k, x, target) => {
  if (!bettingActive() || x?.id !== MISCHIEF || !isKoroka(k)) return false;
  if (!target?.alive || target.id === k.id) return true;
  const turns = KOROKA.mischiefTurns + (inOwnTurn(battle, target) ? 1 : 0);
  const landed = target.teamId === k.teamId
    ? applyToAlly(battle, k, target, turns, x.name)
    : await applyContested(battle, k, target, mischiefDef(), KOROKA.mischiefChance, turns, [], { skill: x.name, ref: "2743_1" });
  // The bonus is set here, not in addStatus: a merged addStatus would add it a second time.
  if (landed) setStackedStatus(target, mischiefDef(), 1, 1, k.id, [{ prop: "dmgDealtB", value: KOROKA.mischiefDamage, mode: "FIXED" }], turns);
  return true;
};

const target: BettingKit["target"] = (self, x, cands) => {
  if (!bettingActive() || x?.id !== MISCHIEF || !isKoroka(self)) return null;
  const foes = cands.filter(v => v.alive && v.teamId !== self.teamId);
  if (!foes.length) return null;
  const free = foes.find(v => !isSilenced(v));
  return free
    ? { target: free, rule: "古笼火: 优先没有沉默的敌方单位 (KB AI)" }
    : { target: foes[0], rule: "古笼火: 敌方全部沉默 → 敌方单位 (KB AI)" };
};

// ───────────────────────── 灵运 (passive) ─────────────────────────

/** Attacks that already rolled the onibi (key = the cast's own resolution scope object). */
const ROLLED = new WeakMap<Entity, WeakSet<object>>();
const NOT_AN_ATTACK = ["soul:", "reflect:", STATUS_TICK_TAG];

function onAttacked(battle: any, k: Entity, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source;
  if (ctx?.input?.target?.id !== k.id || !src || src.teamId === k.teamId || !k.alive || k.hpZero) return;
  const type = ctx.result?.type ?? ctx.input.type, tag = String(ctx.input.skillTag ?? "");
  if (type === DamageType.CONDUCTION || type === DamageType.INDIRECT || NOT_AN_ATTACK.some(p => tag.startsWith(p))) return;
  const attack: object | undefined = [...(battle.resolutionStack ?? [])].reverse().find((s: any) => s?.type === "SKILL");
  if (!attack) return;
  const rolled = ROLLED.get(k) ?? new WeakSet<object>();
  ROLLED.set(k, rolled);
  if (rolled.has(attack)) return;
  rolled.add(attack);
  battle.rng.expect("koroka274_onibi");
  if (battle.rng.testHit(KOROKA.hitChance)) gainOrbs(battle, k, k.teamId, KOROKA.onibi, LUCK_NAME);
}

function onOwnTurn(battle: any, k: Entity, ctx: any): void {
  if (ctx?.actor?.id !== k.id || !k.alive || isActionPrevented(k.statusDefs())) return;
  if (battle.teams[k.teamId].orbs.current === 0) gainOrbs(battle, k, k.teamId, KOROKA.onibi, LUCK_NAME);
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isKoroka);
  if (!units.length) return [];
  installTurnTracker(battle);
  return units.map(k => {
    registerOwnerHandler(battle, "betting:274:attacked:" + k.id, k.id, EV.AFTER_DAMAGE, ctx => onAttacked(battle, k, ctx), "ALL");
    registerOwnerHandler(battle, "betting:274:turn:" + k.id, k.id, EV.TURN_START, ctx => onOwnTurn(battle, k, ctx));
    return { entityId: k.id, mechanic: "灵运 attacked: 30% +1 onibi; own turn at 0 onibi: +1 · 恶戏之火 silence + 30% damage dealt on the target, 2 turns" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [LUCK]: { note: "灵运: runs in betting-koroka274.ts (compiled: never triggered)", patch: { orb: { gain: 0, cost: 0 } } },
    [MISCHIEF]: { note: "恶戏之火: an enemy target (compiled: herself, from 除自身外); 恶戏状态 runs in betting-koroka274.ts (compiled: no silence, no damage bonus, counted on her turns)", patch: { targeting: ["敌方目标"], statusRefConditionOnly: [0] } },
  }),
  afterCast,
  target,
  install,
};
