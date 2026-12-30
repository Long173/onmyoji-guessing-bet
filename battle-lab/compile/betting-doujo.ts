// compile/betting-doujo.ts — 童女 (R 213, Global "Doujo") 命之祭献 at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.json 213_03 (CN), data/kb/en-text.json skill:213_03 (Global, same text); the match-5
// replay (matches/2026-11-23e-lineup.en.json, Blue Doujo, 25431 max HP).
//   命之祭献 (213_03) · text: "牺牲30%当前生命，为除自身外的友方全体治疗生命上限10%生命并获得[buff_2133_1]，持续1回合。
//                     若自身生命比例低于30%，同时治疗自身及获得[buff_2133_1]"; L2 治疗增至15%, L3 生命恢复额外+50%,
//                     L4 消耗的生命比例降低为20%.
//                   · The compiled IR (plus skill-patches.gen.ts) healed every ally for 22.5% of Doujo's max HP
//                     (5722) and never took the sacrifice.
//                   · Replay: 7 casts; each one heals every other ally by the SAME amount (so the base is Doujo's,
//                     not the target's), and the amount falls as her HP drops: 2304, 2016, 1728, 1144, 1152 —
//                     about 10% of her current HP each time (= 50% of the 20% she sacrifices), never 2543+
//                     (10% of max HP) and never 5722. The replay wins over the max-HP reading.
//   Modelled (after the IR statuses are applied, from bettingAfterCast):
//     1. HP before = her current HP; she loses 20% of it (L4; 失去: no shield, no damage events).
//     2. Every other living ally is healed for 10% of that HP (heal channel: Pearl / heal reduction apply; no crit,
//        as in the replay where all simultaneous heals were identical).
//     3. If her HP ratio was below 30% (checked before the sacrifice), she heals herself the same amount.
//     4. Every ally healed that way also gets 命之护佑 [buff_2133_1]: +20% effect RES for 1 turn (awakened, vdlonmyoji
//        hero/213.json); she gets it only when she healed herself.
//   The IR heal and status slots are removed (DOUJO_PATCHES): the compiled slots gave every ally the buff twice.
//   羽衣 Feather Robe (213_02, passive) · each damage taken is cut by 5% of her max HP (L5), at most 40% of that damage.
//        Same rule as Oguna 212: after every other modifier, before shields; not HP loss. The compiled shield never ran.
//   AI (unchanged): KB "友方单位血量低于60%时 → 3技能, 否则普攻".
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory } from "../kernel/types.ts";
import type { StatusDef } from "../kernel/status.ts";
import { StatusBook } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import type { Installed } from "./betting-m7.ts";
import { bettingActive, isSummonUnit, markDef, skillById } from "./betting-shared.ts";

export const DOUJO = Object.freeze({
  sacrifice: 0.2,     // 213_03 L4: 消耗的生命比例降低为20%
  healOfHp: 0.1,      // replay: heal = 10% of her current HP (= 50% of the sacrificed HP)
  selfBelow: 0.3,     // 213_03: 若自身生命比例低于30%，同时治疗自身
  guardRes: 0.2, guardTurns: 1,          // buff_2133_1: 提升20%效果抵抗，持续1回合
  blockMaxHp: 0.05, blockCap: 0.4,       // 213_02 L5: 5% of max HP, at most 40% of the damage
});

export const isDoujo = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "213_03");

/** IR patch (MAX): the heal is run by betting-doujo.ts (current-HP based, after the sacrifice). */
export const DOUJO_PATCHES = Object.freeze({
  "213_03": { note: "命之祭献: sacrifice 20% current HP and heal 10% of it to every other ally are run by betting-doujo.ts", patch: { heal: [], statusRefConditionOnly: [0, 1] } },
  "213_02": { note: "羽衣: the per-hit block runs in betting-doujo.ts (the compiled shield was never granted)", patch: { shield: [] } },
});

export const GUARD_ID = "bet:213:guard";
/** Runs after every other damage modifier. */
const LAST = -1000;
const guardDef = (): StatusDef => markDef({
  id: GUARD_ID, name: "命之护佑", category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN", dispellable: true, removable: true,
  desc: "【增益、印记】提升20%效果抵抗。",
}, StatusBook);

function grantGuard(battle: any, self: Entity, ally: Entity, skill: string): void {
  const running = ally.statuses.find(s => s.def.id === GUARD_ID);
  if (running) ally.expireStatus(running);
  ally.addStatus(guardDef(), self.id, 1, DOUJO.guardTurns, [{ prop: "efr", value: DOUJO.guardRes, mode: "FIXED" }], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: self.id, dst: ally.id, status: GUARD_ID, name: "命之护佑",
    category: StatusCategory.BUFF_MARK, duration: DOUJO.guardTurns, ref: "2133_1", known: true, skill });
}

function block(battle: any, d: Entity, ctx: any): void {
  if (ctx?.input?.target?.id !== d.id || ctx.cancelled || !bettingActive()) return;
  const damage = Number(ctx.result.final);
  const cut = Math.min(d.maxHp * DOUJO.blockMaxHp, damage * DOUJO.blockCap);
  if (!(cut > 0)) return;
  ctx.result.final = damage - cut;
  battle.trace.push({ t: "PASSIVE_PROC", actor: d.id, skill: "羽衣", effect: "抵挡伤害 " + GameMath.display(cut), target: d.id });
}

/** 羽衣 (213_02), MAX mode; sealed by passive suppression. */
export function installDoujo(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isDoujo);
  for (const d of units) {
    const id = "betting:213:robe:" + d.id;
    if (battle.bus.hasHandler(id)) continue;
    battle.bus.register({ id, ownerId: d.id, code: EV.BEFORE_DAMAGE, range: "ALL", priority: LAST, passive: true, source: "PASSIVE",
      fn: async (ctx: any) => { block(battle, d, ctx); } });
  }
  return units.map(d => ({ entityId: d.id, mechanic: "羽衣 blocks 5% max HP per hit (max 40%)" }));
}

/** After 命之祭献 (MAX): sacrifice, then the heals. Returns true when it handled the cast. */
export async function doujoAfterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || x?.id !== "213_03" || !self.alive) return false;
  const hp0 = self.hp;
  const lowSelf = self.maxHp > 0 && hp0 / self.maxHp < DOUJO.selfBelow;
  const loss = hp0 * DOUJO.sacrifice;
  const amount = hp0 * DOUJO.healOfHp;
  battle.trace.push({ t: "DOUJO_SACRIFICE", actor: self.id, skill: x.name, hpBefore: GameMath.display(hp0),
    sacrifice: GameMath.display(loss), heal: GameMath.display(amount), healsSelf: lowSelf });
  if (loss > 0) battle.lose(self, loss);
  const allies: Entity[] = battle.teams[self.teamId].aliveMembers();
  for (const m of allies) {
    if (m.id === self.id && !lowSelf) continue;
    if (!m.alive) continue;
    if (amount > 0) await battle.heal(self, m, amount, { crit: false });
    grantGuard(battle, self, m, x.name);
  }
  return true;
}
