// compile/betting-kappa209.ts — 河童 (R 209, Global "Kappa") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 209_01..209_03 (+ upgrade lines), buff 2092_1 滋润 Nourished ("【增益、印记】每层提升15%
// 攻击"); vdlonmyoji hero 209 (the awakened 大河之歌 has a line the KB lacks: "对生命比例低于40%的敌方额外造成20%伤害");
// kamigame.jp 河童 page (same numbers and the same awakened line, "HPが40%以下の敵に20%の追加ダメージ"); KB AI row 209. duiyi.json has
// no AI note ("——").
// Before this module the passive did nothing in betting mode (no stack was ever gained) and the awakened line was missing.
//   水流弹 Water Bullet (209_01) · 91% ATK (L5), KB target rule (an enemy below 20% HP first): compiled, kept.
//   清流 Clear Stream (209_02, passive, sealed by passive suppression) · at the end of each action +1 滋润: +30% ATK (L4)
//        per stack, max 4 (+120%). Nothing uses the stacks up.
//   大河之歌 Song of the Great River (209_03, 3 onibi) · 112% ATK (L5) on every enemy (compiled, kept); awakened: +20%
//        damage to an enemy below 40% HP.
//   AI · KB row (compiled, kept): 大河之歌 whenever affordable, else 水流弹.
// Readings (unverified — listed in the coverage note):
//   · "额外造成20%伤害" = damage +20%, added to the other damage bonuses (112% -> 134.4%), not +20% ATK (132%). HP is checked
//     just before the hit, strictly below 40%.
//   · Every action counts, counterattacks included; a turn in which Kappa cannot act gives no stack.
//   · 滋润 has no written duration: it stays until the end of the battle or until it is dispelled (user ruling 2026-12-31: a buff
//     like any other, although the text calls it a mark). The stacks already gained keep working while the passive is sealed.
//   · The +20% belongs to the active skill: passive suppression does not stop it.
// Not modelled: nothing duel-relevant.
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, markDef, passiveSuppressed, registerOwnerHandler, setStackedStatus, skillById, stacksOn,
} from "./betting-shared.ts";
import { currentHit } from "./betting-scope.ts";

export const KAPPA = Object.freeze({ cap: 4, atkPerStack: 0.3, lowHp: 0.4, lowHpDamage: 0.2 });
export const NOURISHED_ID = "bet:2092_1";
const PASSIVE_ID = "209_02", RIVER_ID = "209_03";
const PASSIVE = "清流", NOURISHED = "滋润";

const nourishedDef = () => markDef({ id: NOURISHED_ID, name: NOURISHED, category: StatusCategory.BUFF_STATE, dispellable: true, removable: true,
  desc: "【增益，可驱散】每层提升30%攻击（上限4层）。（betting: 209 L4）" }, StatusBook);

export const isKappa = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE_ID) && !!skillById(e, RIVER_ID);
export const nourishedOn = (k: Entity): number => stacksOn(k, NOURISHED_ID, k.id);

/** Kappas that used a skill in the action now ending (a control received meanwhile does not undo the action). */
const acted = new WeakSet<Entity>();

/** 清流: +1 滋润 at the end of Kappa's action. */
function onActionEnd(battle: any, k: Entity, ctx: any): void {
  if (!bettingActive() || ctx?.actor?.id !== k.id || !acted.delete(k) || !k.alive || passiveSuppressed(k)) return;
  const before = nourishedOn(k);
  if (before >= KAPPA.cap) return;
  const stacks = setStackedStatus(k, nourishedDef(), before + 1, KAPPA.cap, k.id, [{ prop: "atk", value: KAPPA.atkPerStack, mode: "ADD_RATE" }]);
  battle.trace.push({ t: "STACKS", id: k.id, status: NOURISHED_ID, name: NOURISHED, before, stacks, skill: PASSIVE, reason: "行动结束", ref: "buff_2092_1" });
}

/** 大河之歌, awakened: +20% damage to a target below 40% HP (additive with the other damage bonuses). */
function onBeforeDamage(battle: any, k: Entity, ctx: any): void {
  const v: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!bettingActive() || ctx?.input?.source?.id !== k.id || !v || !res || ctx.input.skillTag || v.teamId === k.teamId) return;
  const river = skillById(k, RIVER_ID)?.name;
  // The HIT scope, not the SKILL scope: an onibi-short 大河之歌 resolves as 水流弹 inside the scope of 大河之歌.
  if (!currentHit(battle).hit?.startsWith("HIT:" + river + "#") || !(v.hp / v.maxHp < KAPPA.lowHp)) return;
  const bonus = 1 + k.prop("dmgDealtB");
  if (!(bonus > 0)) return;
  res.final *= (bonus + KAPPA.lowHpDamage) / bonus;
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: river, target: v.id, effect: "目标生命低于40%：额外造成20%伤害" });
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  return entities.filter(isKappa).map(k => {
    // Not registered as passives: `acted` must be cleared while sealed too (onActionEnd checks the suppression itself).
    registerOwnerHandler(battle, "betting:209:acted:" + k.id, k.id, EV.SKILL_END, () => { acted.add(k); }, "SELF", { passive: false });
    registerOwnerHandler(battle, "betting:209:nourish:" + k.id, k.id, EV.ACTION_END, ctx => onActionEnd(battle, k, ctx), "SELF", { passive: false });
    registerOwnerHandler(battle, "betting:209:low-hp:" + k.id, k.id, EV.BEFORE_DAMAGE, ctx => onBeforeDamage(battle, k, ctx), "SELF", { passive: false });
    return { entityId: k.id, mechanic: "清流: +1 滋润 at the end of each action (+30% ATK each, max 4) · 大河之歌 112% on all, +20% damage below 40% HP · KB AI" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [PASSIVE_ID]: { note: "清流: the 滋润 stacks run in betting-kappa209.ts (compiled: never gained, level-1 number)", patch: { statusRefConditionOnly: [0] } },
  }),
  install,
};
