// compile/betting-momiji231.ts — 鬼女红叶 (SR 231, Global "Momiji") at max skill level. MAX mode only.
// NOT 388 (Heartseeker Momiji, betting-momiji.ts).
//
// Sources: data/kb/shikigami.json 231_01..231_03, buff 2312_1 红枫娃娃 (Red Maple Doll), tips_5 间接伤害;
// data/kb/ai.json row 231 (3技能 when ≥2 enemies alive or onibi > 5, else 普攻; 1技能 target HP < 30% first).
//   红枫 (231_01)    · 125% (compiled).
//   爆炸之咒 (231_02, passive — generic passives are OFF on the betting path, so this module runs it)
//     · each of her attacks (non-indirect damage she deals) puts 红枫娃娃 on the target for 2 bearer turns
//       (refreshed; dispellable debuff state).
//     · 红枫娃娃: after the bearer's normal attack, 50% chance to take indirect damage = 18% of its current HP,
//       capped at 250% of her ATK.
//     · L5: after the bearer casts an onibi-costing skill, 50% chance its side loses 1 onibi.
//     · a 红枫娃娃 bearer dies ⇒ every enemy's 红枫娃娃 is consumed (the dead one's included); per doll consumed,
//       42% ATK indirect damage to every enemy.
//   死亡之舞 (231_03) · 159% to all enemies (compiled) — every enemy hit gets a doll.
// Ambiguities: the KB upgrade lines (22%..30% doll damage, 60%..80% trigger chance) belong to an older version of
// the text; the current description + buff text (18% current HP, cap 250% ATK, 50%) is used, doll application 100%.
// The doll's HP-based hit goes through the normal INDIRECT formula (DEF and crit apply) with the cap on the base.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, drainOrbs } from "./betting-shared.ts";

export const MOMIJI231 = Object.freeze({
  dollTurns: 2, dollChance: 0.5, dollHpPct: 0.18, dollCapAtk: 2.5, drainChance: 0.5, burstRatio: 0.42,
});
export const DOLL_ID = "2312_1";

const dollDef = () => markDef({ id: DOLL_ID, name: "红枫娃娃", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true,
  desc: "【减益、状态】普攻后，有50%概率受到自身当前生命18%间接伤害（不超过鬼女红叶攻击250%）。施放消耗鬼火的技能后，50%概率削减1点鬼火。" }, StatusBook);

export const isMomiji231 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "231_02") && !!skillById(e, "231_03");
export const hasDoll = (e: Entity): boolean => e.statuses.some((s: any) => s.def.id === DOLL_ID);

const enemies = (battle: any, m: Entity): Entity[] => battle.enemiesOf(m.teamId).filter((v: Entity) => v.alive);

function applyDoll(battle: any, m: Entity, v: Entity): void {
  const st = v.statuses.find((s: any) => s.def.id === DOLL_ID);
  if (st) { st.remaining = Math.max(st.remaining, MOMIJI231.dollTurns); return; }
  v.addStatus(dollDef(), m.id, 1, MOMIJI231.dollTurns, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: m.id, dst: v.id, status: DOLL_ID, name: "红枫娃娃", category: StatusCategory.DEBUFF_STATE,
    duration: MOMIJI231.dollTurns, ref: DOLL_ID, known: true, skill: "爆炸之咒" });
}

const dropDoll = (v: Entity): void => { for (const st of [...v.statuses]) if (st.def.id === DOLL_ID) v.expireStatus(st); };

/** A doll bearer died: consume every enemy doll; per doll, 42% ATK indirect damage to every enemy. */
async function burst(battle: any, m: Entity, dead: Entity): Promise<void> {
  const live = enemies(battle, m).filter(hasDoll);
  const n = live.length + 1;
  for (const v of live) dropDoll(v);
  dropDoll(dead);
  battle.trace.push({ t: "PASSIVE_PROC", id: m.id, skill: "爆炸之咒", effect: "红枫娃娃引爆 ×" + n, dead: dead.id });
  for (let k = 1; k <= n && m.alive; k++) {
    await battle.withinResolution({ id: "HIT:爆炸之咒#" + k, type: "HIT" }, async () => {
      for (const v of enemies(battle, m)) await battle.damage(m, v, m.prop("atk") * MOMIJI231.burstRatio, DamageType.INDIRECT, 1, null);
    });
  }
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  for (const m of entities.filter(isMomiji231)) {
    const reg = (code: string, fn: (ctx: any) => Promise<void> | void) =>
      registerOwnerHandler(battle, "betting:231:" + code + ":" + m.id, m.id, code, fn, "ALL", { passive: true });
    reg(EV.AFTER_DAMAGE, (ctx: any) => {
      const inp = ctx?.input;
      if (!inp || inp.source?.id !== m.id || inp.type === DamageType.INDIRECT || !m.alive) return;
      const v: Entity = inp.target;
      if (!v?.alive || v.teamId === m.teamId) return;
      applyDoll(battle, m, v);
    });
    reg(EV.SKILL_END, async (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (!a || !a.alive || a.teamId === m.teamId || !m.alive || !hasDoll(a) || !ctx.skill) return;
      if (ctx.skill === a.skills[0]) {
        battle.rng.expect("momiji231_doll_hit:" + a.id);
        if (!battle.rng.testHit(MOMIJI231.dollChance)) return;
        const base = Math.min(a.hp * MOMIJI231.dollHpPct, m.prop("atk") * MOMIJI231.dollCapAtk);
        await battle.withinResolution({ id: "HIT:红枫娃娃", type: "HIT" }, () => battle.damage(m, a, base, DamageType.INDIRECT, 1, null));
      } else if (Number(ctx.skill.cost) > 0) {
        battle.rng.expect("momiji231_doll_drain:" + a.id);
        if (battle.rng.testHit(MOMIJI231.drainChance)) drainOrbs(battle, m, a.teamId, 1, "爆炸之咒");
      }
    });
    reg(EV.DEATH, async (ctx: any) => {
      const v: Entity | undefined = ctx?.target;
      if (!v || v.teamId === m.teamId || !m.alive || !hasDoll(v)) return;
      await burst(battle, m, v);
    });
    out.push({ entityId: m.id, mechanic: "红枫娃娃 on every hit · 50% 18%-current-HP hit after normal attacks · L5 50% onibi drain · death burst 42% ×dolls to all" });
  }
  return out;
}

export const KIT: BettingKit = Object.freeze({ install });
