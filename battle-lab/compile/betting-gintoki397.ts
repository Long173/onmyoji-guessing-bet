// compile/betting-gintoki397.ts — 坂田银时 (collab SSR 397, Global "Gintoki Sakata") at max skill level. MAX (betting) only.
//
// Sources: data/kb/shikigami.full.json 397_01..397_03 (+ upgrade lines), buff_3972_1 糖分 ("每层糖分提升10%效果抵抗、
// 5%效果命中、5%防御和5%攻击"), tips_2 基础概率 / 11 唯一效果 / 27 可行动状态 / 100 嘲讽 / 105 封印 / 111 挑衅; vdlonmyoji hero
// 397 (awakened passive identical; sub-skill 3974 糖分追击: "对目标造成攻击198%伤害并提升自身5%行动条，封印目标，持续1个
// 回合"); KB AI row 397 ("3技能" always; basic "优先选择血量低于20%的单位"); duiyi.json has no AI note.
// Before this module the L5 taunt of the basic attack was missing, the 3-onibi skill rolled its control once at the L1
// chance (12% provoke on everybody, then a taunt without a chance on everybody), and the passive did not run.
//   洞爷湖斩击 (397_01) · 125% ATK (L5, compiled, kept), then 20% base chance to taunt the target for 1 turn (afterCast).
//   银白之魂 (397_03, 3 onibi) · 3 hits of 72% ATK (L4) on every enemy; each hit has an 18% (L5) base chance to provoke
//        the selected target / taunt each other enemy for 1 turn (damageHook).
//   糖分 (397_02, passive, Effective Exclusively per side, sealed by passive suppression) · battle start and each of his turn
//        starts: +6 Sugar. An enemy enters taunt / provoke (from any source) while he can act: 1 Sugar absorbed, heal of
//        150% ATK, +7% ATK for good (max 15), then 糖分追击 on that enemy: 198% ATK, +5% own action bar, souls sealed 1 turn.
//        Each Sugar: +10% effect RES, +5% effect hit, +5% DEF, +5% ATK.
//   嘲讽 / 挑衅 from him · the victim's forced basic attack hits him (tips_100 / 111; the engine only forces the skill).
//   AI   · KB rules compiled correctly (kept). The KB has no target rule for the 3-onibi skill: first enemy.
// Readings (unverified — listed in the coverage note):
//   · "上限15层" closes the clause of both Sugar and the +7% ATK: both are capped at 15 (conservative).
//   · "进入" = the enemy did not carry that same control before; refreshing it does not trigger again. A provoke on a
//     taunted enemy does.
//   · Triggers are resolved after the skill that applied the control; an enemy already defeated then gives nothing.
//   · No Sugar left = no trigger at all.
//   · The seal has no written chance: it lands unless resisted (betting resist policy). It is dispellable.
//   · 糖分追击 is a normal attack skill (crits, triggers souls), run as a pseudo turn.
// Not modelled: 297% against monsters (PvE).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus, stacksOn,
  applyContested, controlsOn, entityById, shiftBar, targetableFoes, untargetableInBetting, isVictim
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";

export const GINTOKI = Object.freeze({
  basicTaunt: 0.2, ultHits: 3, ultRatio: 72, ultControl: 0.18, controlTurns: 1,
  sugarGain: 6, sugarCap: 15, sugarRes: 0.1, sugarHit: 0.05, sugarDef: 0.05, sugarAtk: 0.05,
  heal: 1.5, atkUp: 0.07, atkCap: 15, chaseRatio: 198, chaseBar: 0.05, sealTurns: 1,
});
export const SUGAR_ID = "bet:3972_1", ATK_ID = "bet:397_atk", SEAL_ID = "bet:397_seal";
export const CHASE = "糖分追击";
const PASSIVE = "糖分";
const TAUNT = "taunt", PROVOKE = "provoke";

const sugarDef = () => markDef({ id: SUGAR_ID, name: "糖分", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "【增益、印记】每层糖分提升10%效果抵抗、5%效果命中、5%防御和5%攻击。" }, StatusBook);
const atkDef = () => markDef({ id: ATK_ID, name: "糖分·攻击提升", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "吸收糖分：永久提升7%攻击，上限15层。" }, StatusBook);
const sealDef = () => markDef({ id: SEAL_ID, name: "封印", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  suppressSoul: true, dispellable: true, removable: true, desc: "糖分追击：御魂效果失效，持续1回合。" }, StatusBook);

export const isGintoki = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "397_02") && !!skillById(e, "397_03");
export const sugarOf = (o: Entity): number => stacksOn(o, SUGAR_ID, o.id);
export const atkStacksOf = (o: Entity): number => stacksOn(o, ATK_ID, o.id);
const bearerTurns = (battle: any, v: Entity, n: number): number => n + (inOwnTurn(battle, v) ? 1 : 0);

/** Effective Exclusively: only the living Gintoki with the lowest unit id of a side runs the passive. */
const isActiveOwner = (battle: any, o: Entity): boolean =>
  o.alive && !(battle.teams[o.teamId].members as Entity[]).some(m => m.alive && m.id < o.id && isGintoki(m));

// ───────────────────────── Sugar ─────────────────────────

export function setSugar(battle: any, o: Entity, n: number, reason: string): void {
  const now = setStackedStatus(o, sugarDef(), n, GINTOKI.sugarCap, o.id, [
    { prop: "efr", value: GINTOKI.sugarRes, mode: "FIXED" }, { prop: "efh", value: GINTOKI.sugarHit, mode: "FIXED" },
    { prop: "def", value: GINTOKI.sugarDef, mode: "ADD_RATE" }, { prop: "atk", value: GINTOKI.sugarAtk, mode: "ADD_RATE" },
  ]);
  battle.trace.push({ t: "STACKS", id: o.id, status: SUGAR_ID, name: "糖分", stacks: now, reason });
}

function gainSugar(battle: any, o: Entity, reason: string): void {
  if (isActiveOwner(battle, o)) setSugar(battle, o, sugarOf(o) + GINTOKI.sugarGain, reason);
}

const chaseSkill = Object.freeze({
  name: CHASE, cost: 0, selectable: false, index: -1,
  ir: Object.freeze({ id: "397_04", charId: 397, name: CHASE, cost: 0, hits: 1, damage: [{ ratio: GINTOKI.chaseRatio, type: DamageType.NORMAL, base: "atk" }] }),
  execute: async (battle: any, o: Entity, v: Entity): Promise<void> => {
    battle.trace.push({ t: "SKILL_CAST", actor: o.id, skill: CHASE, cost: 0, target: v.id, hits: 1 });
    await battle.withinResolution({ id: "HIT:" + CHASE + "#1", type: "HIT" }, () =>
      battle.damage(o, v, o.prop("atk") * GINTOKI.chaseRatio / 100, DamageType.NORMAL, 1, null));
    if (!o.alive) return;
    shiftBar(battle, o, GINTOKI.chaseBar, CHASE);
    await applyContested(battle, o, v, sealDef(), null, bearerTurns(battle, v, GINTOKI.sealTurns), [], { skill: CHASE, ref: "tips_105" });
  },
});

/** An enemy entered taunt / provoke. Returns true when a Sugar was absorbed. */
export async function onStatusAdd(battle: any, o: Entity, ctx: any): Promise<boolean> {
  const v: Entity | undefined = ctx?.entity;
  if (!v?.alive || v.teamId === o.teamId || ctx.merged || (ctx.status !== TAUNT && ctx.status !== PROVOKE)) return false;
  if (v.statuses.filter(s => s.def.id === ctx.status).length > 1) return false;   // already taunted by another source
  if (!isActiveOwner(battle, o) || isActionPrevented(o.statusDefs()) || controlsOn(o).length > 0) return false;
  const sugar = sugarOf(o);
  if (sugar <= 0) return false;
  battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: PASSIVE, target: v.id, effect: "敌方进入嘲讽/挑衅：吸收1层糖分并追击" });
  setSugar(battle, o, sugar - 1, "吸收");
  battle.heal(o, o, o.prop("atk") * GINTOKI.heal);
  setStackedStatus(o, atkDef(), atkStacksOf(o) + 1, GINTOKI.atkCap, o.id, [{ prop: "atk", value: GINTOKI.atkUp, mode: "ADD_RATE" }]);
  await battle.runPseudoTurn(o, TurnType.PSEUDO_TURN, { skill: chaseSkill, target: v });
  return true;
}

/** tips_100 / 111: the forced basic attack of a unit he taunted goes to him. */
function forceTarget(battle: any, ctx: any): void {
  const actor: Entity | undefined = ctx?.actor;
  if (!actor || ctx.skill || ctx.target || !inOwnTurn(battle, actor)) return;
  const forced = actor.statuses.find(s => s.def.forcesBasicAttack);   // the one the engine obeys
  if (!forced || (forced.def.id !== TAUNT && forced.def.id !== PROVOKE)) return;
  const src = entityById(battle, forced.sourceId);
  if (!src?.alive || src.teamId === actor.teamId || !isGintoki(src) || untargetableInBetting(src)) return;
  ctx.target = src;
}

// ───────────────────────── hooks ─────────────────────────

const control = (battle: any, o: Entity, v: Entity, id: string, chance: number, skill: string): Promise<boolean> =>
  applyContested(battle, o, v, bearerTurnControl(id), chance, bearerTurns(battle, v, GINTOKI.controlTurns), [], { skill, ref: "CONTROL:" + id });

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "397_03") return null;
  return {
    kind: "GINTOKI397_SILVER_SOUL",
    run: async (battle, o, hurt, primary) => {
      const foes = targetableFoes(battle, o);
      const chosen = primary?.alive && isVictim(o, primary) ? primary : foes[0];
      if (!chosen) return;
      const victims = [chosen, ...foes.filter(f => f.id !== chosen.id)];
      hurt.push(...victims);
      const ratio = Number(x.damage?.[0]?.ratioMax ?? GINTOKI.ultRatio) / 100;
      for (let h = 1; h <= GINTOKI.ultHits && o.alive; h++) {
        await battle.withinResolution({ id: "HIT:" + x.name + "#" + h, type: "HIT" }, async () => {
          for (const v of victims) {
            if (!v.alive || !o.alive) continue;
            await battle.damage(o, v, o.prop("atk") * ratio, DamageType.NORMAL, 1, x.lifesteal ?? null);
            if (v.alive && o.alive) await control(battle, o, v, v.id === chosen.id ? PROVOKE : TAUNT, GINTOKI.ultControl, x.name);
          }
        });
      }
    },
  };
}

async function afterCast(battle: any, o: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || x?.id !== "397_01" || !isGintoki(o)) return false;
  if (o.alive && target?.alive && target.teamId !== o.teamId) await control(battle, o, target, TAUNT, GINTOKI.basicTaunt, x.name);
  return true;
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  for (const o of entities.filter(isGintoki)) {
    const tag = "betting:397:";
    installTurnTracker(battle);
    registerOwnerHandler(battle, tag + "start:" + o.id, o.id, EV.BATTLE_START, () => gainSugar(battle, o, "战斗开始"));
    registerOwnerHandler(battle, tag + "turn:" + o.id, o.id, EV.TURN_START, () => gainSugar(battle, o, "回合开始"));
    registerOwnerHandler(battle, tag + "chase:" + o.id, o.id, EV.STATUS_ADD, async ctx => { await onStatusAdd(battle, o, ctx); }, "ALL");
    ensureGlobalHandler(battle, tag + "forced", EV.SKILL_SELECT, ctx => forceTarget(battle, ctx));
    out.push({ entityId: o.id, mechanic: "+6 Sugar at battle / turn start (max 15) · enemy enters taunt / provoke: -1 Sugar, heal 150% ATK, +7% ATK (max 15), chase 198% + 5% bar + soul seal · basic 20% taunt · 3 x 72% on all, 18% provoke / taunt per hit" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: {
    "397_02": { note: "糖分: Sugar, heal, ATK and the chase are run by betting-gintoki397.ts", patch: { statusRefConditionOnly: [0], heal: [] } },
    "397_03": { note: "银白之魂: provoke / taunt rolled per hit by betting-gintoki397.ts", patch: { controlRefs: [] } },
  },
  damageHook, afterCast, install,
};
