// compile/betting-panharmonic-kinnara579.ts — 瑶音紧那罗 (SP 579, "Panharmonic Kinnara") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 579_01..579_03 (+ upgrade lines), tips_5792 玄象 (the biwa), tips_11 唯一效果, KB AI row 579;
// vdlonmyoji hero/579 (user-trusted) and onmyojicltl.wordpress.com (test server, 2025-01-15): same text and numbers. An SP has no
// awakened text. Timing of the biwa: 9game.cn guide, "assists 3 times after the ally with the highest ATK has attacked".
// Before this module: the whole passive did nothing (no biwa, no buffs, no bonus on 世间之曲); both attacks were right.
//   浴音而生 (579_01) · 125% ATK (L5), compiled hit kept.
//   与世同奏 (579_02, passive, unique per side, sealed by passive suppression) · the biwa wakes at the battle start and after each
//        of Kinnara's turns. Each awakening, for 2 turns: Kinnara +100% Crit RES (L2) and +100% effect RES (L3), all allies
//        +160 DEF (L4). Awake, it attacks 3 times for 62% of Kinnara's ATK in the turn of the living non-summon ally with the
//        highest initial ATK (Kinnara included), then sleeps. Each performance: 世间之曲 +12% coefficient, max +24% (L5).
//   世间之曲 (579_03, 3 onibi) · 6 x 100% ATK (L4) on one target, +12% / +24% from the biwa. L5 is a monster-only line.
//   AI · compiled KB rows kept: 世间之曲 whenever affordable, on the enemy with the highest HP; basic below 20% HP first.
// Readings (unverified — listed in the coverage note):
//   · "每次回合结束后" = after Kinnara's own turns (new turns included). An awakening while still awake refreshes the buffs.
//   · The biwa plays after that ally's action, also when the ally is controlled or Kinnara cannot act; not in pseudo turns.
//   · "Chosen target" = the enemy the ally aimed a single-target skill at; all-enemy / ally skills or a defeated target choose
//     nothing: then the lowest HP ratio, looked up again for each of the 3 attacks.
//   · The attacks are normal damage of Kinnara (DEF, crit, souls). "每次攻击后" = after each performance, not each of its 3 attacks
//     (user ruling 2026-12-31); it lasts until the end of the battle.
//   · "初始攻击" = the panel ATK (e.base.atk); ties go to team order. The buffs are 状态: they can be dispelled.
//   · Unique effect: with two copies in a team only the first living one has a working passive.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, type StatusDef } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, ensureGlobalHandler, entityById, isSummonUnit, isVictim, markDef, noteValue, registerOwnerHandler, setNote,
  setStackedStatus, skillById, targetableFoes, untargetableInBetting,
} from "./betting-shared.ts";
import { castRecordOf } from "./cast-record.ts";
import { targetModeOf } from "./skill-compiler.ts";

export const PAN_KINNARA = Object.freeze({
  biwaRatio: 62, biwaHits: 3, critRes: 1, effectRes: 1, allyDef: 160, buffTurns: 2,
  songRatio: 100, songHits: 6, songPerAttack: 12, songMaxStacks: 2,
});
const BASIC_ID = "579_01", PASSIVE_ID = "579_02", SONG_ID = "579_03", PASSIVE = "与世同奏", BIWA = "玄象";
export const CRIT_RES_ID = "bet:579_crit_res", EFFECT_RES_ID = "bet:579_effect_res", DEF_ID = "bet:579_def";
/** On Kinnara: the biwa is awake / attacks counted for 世间之曲. */
const N_AWAKE = "bet579:awake=", N_SONG = "bet579:song=";

const buffDef = (id: string, desc: string): StatusDef => markDef({ id, name: PASSIVE, category: StatusCategory.BUFF_STATE,
  dispellable: true, removable: true, durationPolicy: "TARGET_TURN", desc }, StatusBook);
const critResDef = () => buffDef(CRIT_RES_ID, "【增益、状态】提升100%暴击抵抗");
const effectResDef = () => buffDef(EFFECT_RES_ID, "【增益、状态】提升100%效果抵抗");
const defDef = () => buffDef(DEF_ID, "【增益、状态】提升160点防御");

export const isPanKinnara = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, BASIC_ID) && !!skillById(e, PASSIVE_ID);
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;
const initialAtk = (e: Entity): number => Number(e.base.atk ?? 0);
const members = (battle: any, teamId: number): Entity[] => (battle.teams[teamId].members as Entity[]).filter(m => m.alive && !isSummonUnit(m));
/** 唯一效果: the first living Kinnara of the side is the one whose passive works. */
const isWorking = (battle: any, k: Entity): boolean => members(battle, k.teamId).find(isPanKinnara) === k;

// ───────────────────────── the biwa ─────────────────────────

export const isAwake = (k: Entity): boolean => noteValue(k, N_AWAKE) !== null;
export const setAwake = (k: Entity, awake: boolean): void => setNote(k, N_AWAKE, awake ? 1 : null);
export const songBonus = (k: Entity): number => Number(noteValue(k, N_SONG) ?? 0);
export const setSongBonus = (k: Entity, n: number): void => setNote(k, N_SONG, Math.min(PAN_KINNARA.songMaxStacks, n));

function buff(battle: any, k: Entity, v: Entity, def: StatusDef, prop: string, value: number, duration: number): void {
  setStackedStatus(v, def, 1, 1, k.id, [{ prop, value, mode: "FIXED" }], duration);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: v.id, status: def.id, name: def.name, category: def.category, duration, ref: PASSIVE_ID, known: true, skill: PASSIVE });
}

/** `atTurnEnd`: Kinnara's own turn is about to tick, so Kinnara's buffs get one turn more. */
function awaken(battle: any, k: Entity, atTurnEnd: boolean): void {
  if (!bettingActive() || !k.alive || !isPanKinnara(k) || !isWorking(battle, k)) return;
  setAwake(k, true);
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: PASSIVE, effect: "唤醒琵琶玄象" });
  const turns = (v: Entity): number => PAN_KINNARA.buffTurns + (atTurnEnd && v === k ? 1 : 0);
  buff(battle, k, k, critResDef(), "critRes", PAN_KINNARA.critRes, turns(k));
  buff(battle, k, k, effectResDef(), "efr", PAN_KINNARA.effectRes, turns(k));
  for (const ally of battle.teams[k.teamId].aliveAll() as Entity[]) buff(battle, k, ally, defDef(), "def", PAN_KINNARA.allyDef, turns(ally));
}

/** Units off the field (hidden, banished) have no turn: the next strongest counts. */
const topAlly = (battle: any, k: Entity): Entity | undefined =>
  members(battle, k.teamId).filter(m => !(m.notes ?? []).some(n => n.startsWith("offField:"))).reduce<Entity | undefined>((best, m) => (!best || initialAtk(m) > initialAtk(best) ? m : best), undefined);

const lowestRatio = (foes: readonly Entity[]): Entity | undefined =>
  foes.reduce<Entity | undefined>((low, v) => (!low || v.hp / v.maxHp < low.hp / low.maxHp ? v : low), undefined);

/** Enemy aimed at in the running real turn, per battle (null = nobody chosen). */
const chosenTarget = new WeakMap<object, number | null>();

function onSkillEnd(battle: any, ctx: any): void {
  const { actor, skill, target, type } = ctx ?? {};
  if (!actor || !target || !isRealTurn(type)) return;
  const isAimed = targetModeOf(skill?.ir ?? {}) === "ENEMY_ONE" || !!castRecordOf(actor, skill?.name)?.fellBack;
  chosenTarget.set(battle, isAimed && target.teamId !== actor.teamId ? target.id : null);
}

function biwaTarget(battle: any, k: Entity): Entity | undefined {
  const chosen = entityById(battle, chosenTarget.get(battle) ?? null);
  return chosen?.alive && !untargetableInBetting(chosen) ? chosen : lowestRatio(targetableFoes(battle, k));
}

const strike = (battle: any, k: Entity, v: Entity, ratio: number, id: string, lifesteal: any): Promise<unknown> =>
  battle.withinResolution({ id: "HIT:" + id, type: "HIT" }, () =>
    battle.damage(k, v, k.prop("atk") * ratio / 100, DamageType.NORMAL, 1, lifesteal ?? null));

/** The turn of the ally with the highest initial ATK: 3 attacks, then the biwa sleeps. */
async function perform(battle: any, k: Entity, ctx: any): Promise<void> {
  const actor: Entity | undefined = ctx?.actor;
  if (!bettingActive() || !actor || actor.teamId !== k.teamId || !isRealTurn(ctx.type) || !isAwake(k)) return;
  if (!isPanKinnara(k) || !isWorking(battle, k) || topAlly(battle, k) !== actor || !targetableFoes(battle, k).length) return;
  setAwake(k, false);
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: BIWA, ally: actor.id, effect: "协助攻击3次，攻击后沉眠" });
  await battle.withinResolution({ id: "SKILL:" + BIWA, type: "SKILL" }, async () => {
    for (let n = 1; n <= PAN_KINNARA.biwaHits && k.alive; n++) {
      const v = biwaTarget(battle, k);
      if (!v) return;
      await strike(battle, k, v, PAN_KINNARA.biwaRatio, `${BIWA}#${n}`, null);
    }
  });
  setSongBonus(k, songBonus(k) + 1);
}

// ───────────────────────── 世间之曲 ─────────────────────────

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== SONG_ID) return null;
  return {
    kind: "PAN_KINNARA579_SONG",
    run: async (battle, k, hurt, primary) => {
      const v = primary?.alive && isVictim(k, primary) ? primary : targetableFoes(battle, k)[0];
      if (!v) return;
      hurt.push(v);
      const ratio = Number(x.damage?.[0]?.ratioMax ?? PAN_KINNARA.songRatio) + PAN_KINNARA.songPerAttack * songBonus(k);
      for (let n = 1; n <= PAN_KINNARA.songHits && k.alive && v.alive; n++) await strike(battle, k, v, ratio, `${x.name}#${n}`, x.lifesteal);
    },
  };
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const units = bettingActive() ? entities.filter(isPanKinnara) : [];
  if (!units.length) return [];
  ensureGlobalHandler(battle, "betting:579:turn-start", EV.TURN_START, (ctx: any) => { if (isRealTurn(ctx?.type)) chosenTarget.set(battle, null); });
  ensureGlobalHandler(battle, "betting:579:chosen", EV.SKILL_END, (ctx: any) => onSkillEnd(battle, ctx));
  return units.map(k => {
    registerOwnerHandler(battle, "betting:579:start:" + k.id, k.id, EV.BATTLE_START, () => awaken(battle, k, false));
    registerOwnerHandler(battle, "betting:579:wake:" + k.id, k.id, EV.TURN_END, (ctx: any) => { if (isRealTurn(ctx?.type)) awaken(battle, k, true); });
    registerOwnerHandler(battle, "betting:579:biwa:" + k.id, k.id, EV.ACTION_END, (ctx: any) => perform(battle, k, ctx), "ALL");
    return {
      entityId: k.id,
      mechanic: "与世同奏: biwa awake at battle start and after each own turn (Kinnara +100% Crit RES and effect RES, team DEF +160, 2 turns); 3 x 62% in the turn of the ally with the highest initial ATK · 世间之曲 6 x 100%, +12% per biwa performance (max +24%)",
    };
  });
}

export const KIT: BettingKit = { damageHook, install };
