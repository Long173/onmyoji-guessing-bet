// compile/betting-kodokushi216.ts — 巫蛊师 (R 216, Global "Kodokushi") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 216_01..216_03 (+ upgrade lines), buff 2163_1 蛊蚀 ("可与巫蛊师其他技能产生额外效果"), tips 2
// 基础概率; vdlonmyoji hero 216 (same text); KB AI row 216 (duel note: none); 17173 guide (2016-10-24): a puppet only uses basic
// attacks, stays after Kodokushi is defeated, and the enemy has to destroy it before that shikigami can be revived.
// Before this module every basic attack applied 蛊蚀, 蛊蚀 was counted on Kodokushi's turns, the +20% and the puppets did nothing.
//   施蛊 (216_01) · 120% ATK (L5), +20% damage on a bearer of 蛊蚀.
//   迷魂蛊 (216_02, passive, sealed by passive suppression) · an enemy shikigami that falls while it bears 蛊蚀 becomes a puppet on
//        Kodokushi's side: 30% of Kodokushi's max HP (L4), 50% of the ATK (L5).
//   Puppet · uses the basic attack of the defeated shikigami (its ATK ratio and hits, no other effect) on a random enemy.
//   魔蛊毒爆 (216_03, 2 onibi) · 131% ATK (L5) on every enemy (compiled, kept), then 40% base chance of 蛊蚀 for 3 of its turns.
//   AI   · KB rows (compiled, kept): 魔蛊毒爆 whenever affordable, else 施蛊 (below 20% HP first).
// Readings (unverified — listed in the coverage note):
//   · Whoever defeats the bearer. Kodokushi has to be alive. A unit that revives at once gives no puppet, a summon neither.
//   · HP and ATK come from Kodokushi's panel (souls included, battle buffs not); DEF, SPD, crit, crit damage, effect hit and
//     effect RES are the panel of the defeated unit. No souls, no passives. The puppet starts at the beginning of the bar.
//   · Several puppets may stand; they take no summon slot, do not advance the onibi gauge and do not count for victory.
//   · Two Kodokushi: the puppet belongs to the one whose 蛊蚀 landed first; one puppet per defeated unit.
// Not modelled: nothing duel-relevant.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  applyContested, bettingActive, ensureGlobalHandler, entityById, isSummonUnit, isVictim, markDef, passiveSuppressed, PERSIST, skillById,
  targetableFoes,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const KODOKUSHI = Object.freeze({ basicRatio: 120, guBonus: 1.2, guChance: 0.4, guTurns: 3, puppetHp: 0.3, puppetAtk: 0.5, puppetRatio: 100 });
export const GU_ID = "bet:2163_1", BLOCK_ID = "bet:216_puppet_block";
const BASIC = "216_01", PASSIVE_ID = "216_02", BURST = "216_03", PASSIVE = "迷魂蛊", GU = "蛊蚀";
const N_PUPPET = "kodokushi216:puppet-of=";

export const guDef = () => markDef({ id: GU_ID, name: GU, category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN", dispellable: true, removable: true,
  desc: "【减益、状态】驱动蛊虫，可与巫蛊师其他技能产生额外效果。" }, StatusBook);
const blockDef = () => markDef({ id: BLOCK_ID, name: "傀儡占位", category: StatusCategory.DEBUFF_MARK, blocksRevive: true,
  desc: "迷魂蛊：成为傀儡的式神，在傀儡被击败前无法被复活。" }, StatusBook);

export const isKodokushi = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE_ID) && !!skillById(e, BURST);
export const isPuppet = (e: Entity): boolean => isSummonUnit(e) && (e.notes ?? []).some(n => n.startsWith(N_PUPPET));

// ───────────────────────── puppets ─────────────────────────

/** ATK ratio (%) and hits of the unit's basic attack at max level; 100% x 1 when it does not scale with ATK. */
function basicShape(v: Entity): { ratio: number; hits: number } {
  const ir = (v.skills ?? []).find((s: any) => s?.cost === 0 && s.ir?.damage?.length)?.ir;
  const slot = ir?.damage?.[0];
  if (!slot || (slot.base ?? "atk") !== "atk") return { ratio: KODOKUSHI.puppetRatio, hits: 1 };
  return { ratio: Number(slot.ratioMax ?? slot.ratio ?? KODOKUSHI.puppetRatio), hits: Math.max(1, Number(ir.hits ?? 1)) };
}

function puppetBasic(v: Entity): any {
  const { ratio, hits } = basicShape(v), name = v.name + "·傀儡普攻";
  return {
    name, cost: 0, selectable: true, index: 0,
    ir: Object.freeze({ id: "216_puppet_01", charId: 216, name, cost: 0, hits, targeting: ["敌方目标"], damage: [{ ratio, type: DamageType.NORMAL, base: "atk" }] }),
    pickTarget: (battle: any, p: Entity): Entity | null => {
      const foes = targetableFoes(battle, p);
      if (!foes.length) return null;
      battle.rng.expect("puppet_target");
      const chosen = battle.rng.pick(foes) as Entity;
      battle.trace.push({ t: "AI_TARGET", actor: p.id, skill: name, mode: "ENEMY_ONE", pool: "ENEMY", rule: "傀儡: 随机敌方", applied: true, chosen: chosen.id });
      return chosen;
    },
    execute: async (battle: any, p: Entity, foe: Entity): Promise<void> => {
      battle.trace.push({ t: "SKILL_CAST", actor: p.id, skill: name, cost: 0, target: foe.id, hits });
      for (let h = 1; h <= hits && foe.alive && p.alive; h++) {
        await battle.withinResolution({ id: "HIT:" + name + "#" + h, type: "HIT" }, () =>
          battle.damage(p, foe, p.prop("atk") * ratio / 100, DamageType.NORMAL, 1, null));
      }
    },
  };
}

/** Panel of the puppet: HP and ATK from Kodokushi, the rest from the defeated unit. */
const puppetPanel = (k: Entity, v: Entity): any => {
  const panel = { ...v.base, hp: Number(k.base.hp ?? k.maxHp) * KODOKUSHI.puppetHp, atk: Number(k.base.atk ?? 0) * KODOKUSHI.puppetAtk };
  return { id: k.id, teamId: k.teamId, base: panel };
};

function raisePuppet(battle: any, k: Entity, v: Entity): void {
  const team = battle.teams[k.teamId], slots = team.summonSlots, owner = puppetPanel(k, v);
  team.summonSlots = Number.MAX_SAFE_INTEGER;   // puppets do not take the summon slot
  let p: Entity | null = null;
  try {
    p = battle.addSummon(owner, {
      tipsId: "216_puppet", name: v.name + "·傀儡", hp: null, inheritInitialStats: true, noAction: false, suppressSoul: true, suppressPassive: true,
      immuneTo: [], inherit: [], spdBonus: 0, onDefeatRevive: null, victoryRule: null, oncePerTarget: false, maxEntries: null,
      evidence: "216_02：带有蛊蚀的敌方阵亡时，成为受控制的傀儡一同作战；继承巫蛊师30%生命值，50%攻击（满级）",
    }, { skills: [puppetBasic(v)] });
  } finally { team.summonSlots = slots; }
  if (!p) return;
  for (const stat of ["cri", "crid", "efh", "efr"]) p.base[stat] = Number(owner.base[stat] ?? p.base[stat]);
  p.caps.occupiesSummonSlot = false;
  p.caps.advancesOrbGauge = false;
  p.notes.push(N_PUPPET + v.id);
  v.addStatus(blockDef(), p.id, 1, PERSIST, [], 1);
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: PASSIVE, target: v.id, effect: "带有蛊蚀的敌方阵亡：成为傀儡一同作战", summon: p.id });
}

/** The puppet is gone: the defeated unit can be revived again. */
function liftBlock(battle: any, p: Entity): void {
  const note = p.notes.find(n => n.startsWith(N_PUPPET));
  const v = note ? entityById(battle, Number(note.slice(N_PUPPET.length))) : null;
  for (const st of (v?.statuses ?? []).filter(s => s.def.id === BLOCK_ID && s.sourceId === p.id)) v!.expireStatus(st);
}

/** KILLED comes after the self-revives: the unit is really defeated. */
function onKilled(battle: any, ctx: any): void {
  const v: Entity | undefined = ctx?.target;
  if (!bettingActive() || !v?.dead) return;
  if (isPuppet(v)) { liftBlock(battle, v); return; }
  if (isSummonUnit(v) || v.transformed) return;
  const marks = v.statuses.filter(s => s.def.id === GU_ID);
  const owner = marks.map(s => entityById(battle, s.sourceId))
    .find(k => !!k && k.alive && k.teamId !== v.teamId && isKodokushi(k) && !passiveSuppressed(k));
  marks.forEach(s => v.expireStatus(s));
  if (owner) raisePuppet(battle, owner, v);
}

// ───────────────────────── hooks ─────────────────────────

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== BASIC) return null;
  return {
    kind: "KODOKUSHI216_CAST_GU",
    run: async (battle, k, hurt, primary) => {
      const v = primary?.alive && isVictim(k, primary) ? primary : targetableFoes(battle, k)[0];
      if (!v) return;
      hurt.push(v);
      const ratio = Number(x.damage?.[0]?.ratioMax ?? KODOKUSHI.basicRatio) / 100;
      await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, () =>
        battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL, v.hasStatus(GU_ID) ? KODOKUSHI.guBonus : 1, x.lifesteal ?? null));
    },
  };
}

async function afterCast(battle: any, k: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || x?.id !== BURST || !isKodokushi(k)) return false;
  for (const v of targetableFoes(battle, k)) {
    if (!k.alive) break;
    const turns = KODOKUSHI.guTurns + (inOwnTurn(battle, v) ? 1 : 0);
    await applyContested(battle, k, v, guDef(), KODOKUSHI.guChance, turns, [], { skill: x.name, ref: "buff_2163_1", cap: 1 });
  }
  return true;
}

function install(battle: any, entities: Entity[]): Installed {
  const units = bettingActive() ? entities.filter(isKodokushi) : [];
  if (!units.length) return [];
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:216:killed", EV.KILLED, (ctx: any) => onKilled(battle, ctx));
  return units.map(k => ({ entityId: k.id, mechanic: "施蛊 +20% on 蛊蚀 · 魔蛊毒爆: 40% base chance of 蛊蚀 (3 bearer turns) on all · an enemy that falls with 蛊蚀 becomes a puppet (30% HP, 50% ATK, basic attack only)" }));
}

export const KIT: BettingKit = Object.freeze({
  patches: Object.freeze({
    [BASIC]: { note: "施蛊: 蛊蚀 is a condition of the +20% damage, not applied by the basic (betting-kodokushi216.ts)", patch: { statusRefConditionOnly: [0] } },
    [PASSIVE_ID]: { note: "迷魂蛊: puppets run in betting-kodokushi216.ts", patch: { statusRefConditionOnly: [0] } },
    [BURST]: { note: "魔蛊毒爆: 蛊蚀 counted on the bearer's turns by betting-kodokushi216.ts", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook, afterCast, install,
});
