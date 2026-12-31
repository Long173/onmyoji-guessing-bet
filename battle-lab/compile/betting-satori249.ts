// compile/betting-satori249.ts — 觉 (R 249, Global "Satori") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 249_01..249_03 (+ upgrade lines), buff 2492_1 记仇 Grudge ("【减益、状态】觉攻击此敌方时，造成
// 额外15%伤害"), tips 2 基础概率; vdlonmyoji hero 249 (awakening unlocks 记仇 itself: same text, no extra line; its short text says
// "受到攻击时，有概率下次对攻击者造成额外伤害", i.e. the NEXT attack); kamigame.jp 覚 page (same numbers, no duration, no stacking
// rule); KB AI row 249. duiyi.json has no AI note ("——").
// Before this module the passive did nothing in betting mode: no 记仇 was ever applied and there was no damage bonus.
//   棒打 Club Smash (249_01) · 125% ATK (L5), KB target rule (an enemy below 20% HP first): compiled, kept.
//   记仇 Grudge (249_02, passive without upgrades, sealed by passive suppression) · attacked by an enemy: 40% base chance of
//        记仇 on the attacker. Satori's attack on a bearer deals +15% damage and uses the mark up.
//   棒球炸弹 Baseball Bomb (249_03, 3 onibi) · 160% ATK (L5) on every enemy: compiled, kept.
//   AI · KB rows (compiled, kept): 2 or more enemies, or more than 5 onibi => 棒球炸弹; otherwise 棒打.
// Readings (unverified — listed in the coverage note):
//   · No full text gives 记仇 a duration. Only the short text does ("下次"), so the next attack on the bearer uses it up;
//     until then it stays (no countdown, dispellable). Alternative: +15% until dispelled = drop spendGrudge below.
//   · One stack at most (no text says it stacks).
//   · One roll per attack (one skill cast), not per hit. Conduction, indirect, soul, reflected and damage-over-time damage
//     is no attack. A counterattack on Satori is one.
//   · The +15% adds to the other damage bonuses and covers Satori's own skills (counterattacks included), not soul damage.
//     While the passive is sealed there is no bonus and the mark is kept.
//   · Another Satori's mark gives nothing: each one remembers its own attackers.
// Not modelled: nothing duel-relevant.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  applyContested, bettingActive, isSummonUnit, markDef, PERSIST, registerOwnerHandler, skillById, STATUS_TICK_TAG,
} from "./betting-shared.ts";

export const SATORI = Object.freeze({ grudgeChance: 0.4, grudgeDamage: 0.15 });
export const GRUDGE_ID = "bet:2492_1";
const PASSIVE_ID = "249_02", BOMB_ID = "249_03";
const GRUDGE = "记仇";

const grudgeDef = () => markDef({ id: GRUDGE_ID, name: GRUDGE, category: StatusCategory.DEBUFF_STATE, dispellable: true, removable: true,
  desc: "【减益、状态】觉攻击此敌方时，造成额外15%伤害。（betting: 249，攻击后移除）" }, StatusBook);

export const isSatori = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE_ID) && !!skillById(e, BOMB_ID);
const grudgeOf = (v: Entity, k: Entity) => v.statuses.find(s => s.def.id === GRUDGE_ID && s.sourceId === k.id);
export const hasGrudgeOf = (v: Entity, k: Entity): boolean => !!grudgeOf(v, k);

/** Skill casts that already rolled 记仇 (key = the cast's own resolution scope object). */
const ROLLED = new WeakMap<Entity, WeakSet<object>>();
const NOT_AN_ATTACK = ["soul:", "reflect:", STATUS_TICK_TAG];

/** The skill cast this damage belongs to, or null when it is no attack. */
function attackOf(battle: any, ctx: any): object | null {
  const type = ctx.result?.type ?? ctx.input.type, tag = String(ctx.input.skillTag ?? "");
  if (type === DamageType.CONDUCTION || type === DamageType.INDIRECT || NOT_AN_ATTACK.some(p => tag.startsWith(p))) return null;
  return [...(battle.resolutionStack ?? [])].reverse().find((s: any) => s?.type === "SKILL") ?? null;
}

async function onAttacked(battle: any, k: Entity, ctx: any): Promise<void> {
  const src: Entity | undefined = ctx?.input?.source;
  if (!bettingActive() || ctx?.input?.target?.id !== k.id || !src || src.teamId === k.teamId || !k.alive || !src.alive) return;
  const attack = attackOf(battle, ctx);
  if (!attack) return;
  const rolled = ROLLED.get(k) ?? new WeakSet<object>();
  ROLLED.set(k, rolled);
  if (rolled.has(attack)) return;
  rolled.add(attack);
  await applyContested(battle, k, src, grudgeDef(), SATORI.grudgeChance, PERSIST, [], { skill: GRUDGE, ref: "buff_2492_1" });
}

/** Takes the 记仇 of `k` off `v`; false when there is none. */
function spendGrudge(battle: any, k: Entity, v: Entity): boolean {
  const st = grudgeOf(v, k);
  if (!st || !v.expireStatus(st)) return false;
  const row = { status: GRUDGE_ID, name: GRUDGE, by: "CONSUMED", src: k.id, skill: GRUDGE };
  battle.trace.push({ t: "STATUS_REMOVE", id: v.id, ...row });
  battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: v, ...row }, v.id, v.teamId);
  return true;
}

/** Satori's skill damage on a bearer: +15% (additive with the other damage bonuses), the mark is used up. */
function onBeforeDamage(battle: any, k: Entity, ctx: any): void {
  const v: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!bettingActive() || ctx?.input?.source?.id !== k.id || !v || !res || ctx.cancelled || v.teamId === k.teamId) return;
  if (ctx.input.skillTag || res.type !== DamageType.NORMAL || !spendGrudge(battle, k, v)) return;
  const bonus = 1 + k.prop("dmgDealtB");
  if (bonus > 0) res.final *= (bonus + SATORI.grudgeDamage) / bonus;
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  return entities.filter(isSatori).map(k => {
    registerOwnerHandler(battle, "betting:249:attacked:" + k.id, k.id, EV.AFTER_DAMAGE, ctx => onAttacked(battle, k, ctx), "ALL");
    registerOwnerHandler(battle, "betting:249:bonus:" + k.id, k.id, EV.BEFORE_DAMAGE, ctx => onBeforeDamage(battle, k, ctx));
    return { entityId: k.id, mechanic: "记仇: attacked => 40% base chance to mark the attacker; Satori's next attack on a bearer +15% damage · 棒打 125% · 棒球炸弹 160% on all · KB AI" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [PASSIVE_ID]: { note: "记仇: the mark and its damage bonus run in betting-satori249.ts (compiled: never applied, no bonus)", patch: { statusRefConditionOnly: [0, 1], sourceBearerRefs: [] } },
  }),
  install,
};
