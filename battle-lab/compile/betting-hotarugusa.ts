// compile/betting-hotarugusa.ts — 萤草 (R 238, Global "Kusa") at max skill level, awakened. MAX (betting) mode only.
// (betting-kusa.ts is the SP 渺念萤草 555 kit — a different unit.)
//
// Sources: data/kb/shikigami.json 238_01..238_03, buffs 2384_1 祝福种子 / 2383_1 光合作用, tips_11 唯一效果;
// data/kb/en-text.json (Global, same meaning); data/kb/ai.json row 238 ("3技能" unconditional, 3技能 target: lowest HP
// ratio). Before this module only the compiled actives ran: 吸取 healed 30% of her MAX HP (the text: 30% of the damage
// dealt), 生花 did nothing (passives are off on the betting path), 治愈之光 ran one instant 26% tick instead of the
// 2-turn 光合作用, and no 祝福种子 existed (no +120% ATK, no heal echo).
//   吸取 (238_01) · 125% ATK to an enemy, lifesteal 30% of the damage; L5: cast outside her own turn (counters) the
//        damage is doubled (+100%).
//   生花 (238_02, passive) · attacked by an enemy (direct damage; indirect / conduction / soul / reflect / status ticks
//        excluded): heal 19% ATK, once per attack (enemy action). Attacker's live ATK lower than hers ⇒ she takes 30%
//        less damage and counterattacks it (吸取 via the engine counter = a pseudo turn ⇒ "outside her turn" ⇒ 250%),
//        at most once per turn (any unit's turn, keyed by battle.turn) and 5 times between two of her own turn starts.
//   治愈之光 (238_03, 2 onibi) · 104% ATK heal to all allies (compiled slot kept); then 光合作用 on every ally for 2 of
//        the bearer's turns: after each of its actions it heals 26% of Kusa's ATK (snapshot at cast); the first
//        INDIRECT damage it takes in each turn is converted into an equal recovery. One 祝福种子 is given to an ally.
//   祝福种子 · battle start: she carries 2, each +60% of her base (KB, soul-free) ATK. A cast gives a seed to the ally
//        (not herself) with the lowest HP ratio that has none; at most 5 seeds exist (her 2 included). Whenever she
//        receives healing (HEAL, not 恢复), every other living seed carrier recovers the same amount.
// Readings (unverified — noted in the report):
//   · "将祝福种子给予友方目标" read as giving a NEW seed (her own 2 stay, her ATK bonus stays): otherwise the
//     "at most 5" cap could never matter (she only ever has 2).
//   · Echo amount = her requested heal (before her heal reduction / max-HP cap), as 恢复 (no crit, no heal-down).
//   · Heals here do not crit (the compiled heals do not either).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { targetableFoes,
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, kbBaseAtk,
  setStackedStatus, stacksOn, noteValue, setNote, untargetableInBetting, STATUS_TICK_TAG, isVictim
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";

export const HOTARU = Object.freeze({
  basicRatio: 125, offTurnBonus: 1.0, lifesteal: 0.3,
  attackedHeal: 0.19, reduction: 0.3, counterPerOwnTurn: 5,
  seedAtk: 0.6, startSeeds: 2, seedCap: 5,
  photoHeal: 0.26, photoTurns: 2,
});
export const SEED_ID = "bet:2384_1", PHOTO_ID = "bet:2383_1";
const N_ATTACK = "238:attack:", N_COUNTER_TURN = "238:counterTurn:", N_COUNTERS = "238:counters:";

const seedDef = () => markDef({ id: SEED_ID, name: "祝福种子", category: StatusCategory.COMMON_MARK,
  durationPolicy: "GLOBAL", dispellable: false, removable: false,
  desc: "【通用、状态】每个祝福种子可提升萤草60%攻击力。给予友方后，当萤草受到治疗时，对拥有此状态的友方恢复等量的生命。最多存在5个" }, StatusBook);
const photoDef = () => markDef({ id: PHOTO_ID, name: "光合作用", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】行动后治疗萤草攻击26%的生命，每回合首次受到的间接伤害将被转化为等量的恢复值。" }, StatusBook);

export const isHotarugusa = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "238_02") && !!skillById(e, "238_03");
export const seedsOn = (e: Entity): number => stacksOn(e, SEED_ID);
const allies = (battle: any, e: Entity): Entity[] =>
  (battle.teams[e.teamId].members as Entity[]).filter(m => m.alive && !isSummonUnit(m));
const seedsInPlay = (battle: any, k: Entity): number =>
  (battle.teams[k.teamId].members as Entity[]).filter(m => m.alive).reduce((n, m) => n + stacksOn(m, SEED_ID, k.id), 0);

/** Her own seeds: n × 60% of her base ATK (FIXED, so souls do not scale it). */
function setOwnSeeds(k: Entity, n: number): void {
  setStackedStatus(k, seedDef(), n, HOTARU.seedCap, k.id, [{ prop: "atk", value: kbBaseAtk(k) * HOTARU.seedAtk, mode: "FIXED" }]);
}

/** 治愈之光 after the compiled heal: 光合作用 on all allies + one seed. */
export function healingLight(battle: any, k: Entity, skill: string): void {
  if (!k.alive) return;
  const tick = k.prop("atk") * HOTARU.photoHeal;
  for (const a of allies(battle, k)) {
    for (const st of [...a.statuses]) if (st.def.id === PHOTO_ID) a.expireStatus(st);
    a.addStatus(photoDef(), k.id, 1, HOTARU.photoTurns, [], 1);
    setNote(a, "238:photoTick:", tick);
    battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: a.id, status: PHOTO_ID, name: "光合作用", category: StatusCategory.BUFF_STATE, duration: HOTARU.photoTurns, known: true, skill, note: "行动后治疗 " + GameMath.display(tick) });
  }
  if (seedsInPlay(battle, k) >= HOTARU.seedCap) return;
  const pool = allies(battle, k).filter(a => a.id !== k.id && seedsOn(a) === 0);
  if (!pool.length) return;
  const t = pool.reduce((x, y) => (y.hp / y.maxHp < x.hp / x.maxHp ? y : x));
  setStackedStatus(t, seedDef(), 1, 1, k.id, []);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: t.id, status: SEED_ID, name: "祝福种子", category: StatusCategory.COMMON_MARK, duration: null, known: true, skill, note: "给予友方（萤草受到治疗时恢复等量生命）" });
}

const isDirectAttack = (ctx: any): boolean => {
  const t = ctx?.result?.type ?? ctx?.input?.type;
  const tag = String(ctx?.input?.skillTag ?? "");
  return t !== DamageType.INDIRECT && t !== DamageType.CONDUCTION && !tag.startsWith("soul:") && !tag.startsWith("reflect:")
    && !tag.startsWith(STATUS_TICK_TAG);
};
const weakerAttacker = (k: Entity, src: Entity): boolean => src.prop("atk") < k.prop("atk");

/** 生花 after a hit on her: heal once per attack, counter (1 per turn, 5 per own-turn window). */
async function onAttacked(battle: any, k: Entity, ctx: any): Promise<void> {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target;
  if (!src || dst?.id !== k.id || !k.alive || src.teamId === k.teamId || !isDirectAttack(ctx)) return;
  const action = battle.turn + ":" + src.id;
  if (noteValue(k, N_ATTACK) === action) return;   // once per attack
  setNote(k, N_ATTACK, action);
  const amt = k.prop("atk") * HOTARU.attackedHeal;
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "生花", effect: "受到攻击：治疗攻击19%的生命", target: k.id });
  await battle.heal(k, k, amt, { crit: false });
  if (!src.alive || !weakerAttacker(k, src) || untargetableInBetting(src) || isActionPrevented(k.statusDefs())) return;
  if (noteValue(k, N_COUNTER_TURN) === String(battle.turn)) return;
  const used = Number(noteValue(k, N_COUNTERS) ?? 0);
  if (used >= HOTARU.counterPerOwnTurn) return;
  if (await battle.counterAttack(k, src.id)) {
    setNote(k, N_COUNTER_TURN, battle.turn);
    setNote(k, N_COUNTERS, used + 1);
  }
}

function damageHook(x: any): any {
  if (!bettingActive() || x?.id !== "238_01") return null;
  return {
    kind: "HOTARU_DRAIN",
    run: async (battle: any, k: Entity, hurt: Entity[], primary?: Entity) => {
      const v = primary?.alive && isVictim(k, primary) ? primary
        : (targetableFoes(battle, k)[0] ?? null);
      if (!v) return;
      hurt.push(v);
      const ratio = Number(x.damage?.[0]?.ratioMax ?? HOTARU.basicRatio) / 100 * (inOwnTurn(battle, k) ? 1 : 1 + HOTARU.offTurnBonus);
      await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, () =>
        battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL, 1, { ratio: HOTARU.lifesteal }));
    },
  };
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || x?.id !== "238_03" || !isHotarugusa(self)) return false;
  healingLight(battle, self, x.name);
  return true;
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isHotarugusa);
  if (!units.length) return out;
  installTurnTracker(battle);
  // 光合作用 (a buff on the bearer, not her passive): heal after the bearer's action; first indirect hit per turn → recovery.
  ensureGlobalHandler(battle, "betting:238:photo-heal", EV.ACTION_END, async (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (!a?.alive || (ctx.type !== "NORMAL" && ctx.type !== "NEW_TURN")) return;
    const st = a.statuses.find(s => s.def.id === PHOTO_ID);
    if (!st) return;
    const src = battle.allEntities().find((e: Entity) => e.id === st.sourceId) ?? a;
    await battle.heal(src, a, Number(noteValue(a, "238:photoTick:") ?? 0), { crit: false });
  });
  ensureGlobalHandler(battle, "betting:238:photo-convert", EV.BEFORE_DAMAGE, async (ctx: any) => {
    const dst: Entity | undefined = ctx?.input?.target;
    const t = ctx?.result?.type ?? ctx?.input?.type;
    if (!dst?.alive || t !== DamageType.INDIRECT || !dst.statuses.some(s => s.def.id === PHOTO_ID)) return;
    if (noteValue(dst, "238:photoConv:") === String(battle.turn)) return;
    const amt = Number(ctx.result?.final ?? 0);
    if (!(amt > 0)) return;
    setNote(dst, "238:photoConv:", battle.turn);
    ctx.result.final = 0;
    battle.trace.push({ t: "PASSIVE_PROC", actor: dst.id, skill: "光合作用", effect: "间接伤害转化为恢复", amount: GameMath.display(amt) });
    await battle.heal(dst, dst, amt, { recover: true });
  });
  for (const k of units) {
    setOwnSeeds(k, HOTARU.startSeeds);
    battle.trace.push({ t: "STACKS", id: k.id, status: SEED_ID, name: "祝福种子", stacks: HOTARU.startSeeds, reason: "战斗开始时携带2个（每个+60%攻击）" });
    const reg = (code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive: boolean) =>
      registerOwnerHandler(battle, "betting:238:" + code + ":" + k.id, k.id, code, fn, range, { passive });
    // 生花 (passive): 30% damage reduction against a weaker attacker; heal + counter after the hit.
    reg(EV.BEFORE_DAMAGE, (ctx: any) => {
      const src: Entity | undefined = ctx?.input?.source;
      if (ctx?.input?.target?.id !== k.id || !src || src.teamId === k.teamId || !isDirectAttack(ctx) || !weakerAttacker(k, src)) return;
      ctx.result.final *= 1 - HOTARU.reduction;
    }, "ALL", true);
    reg(EV.AFTER_DAMAGE, (ctx: any) => onAttacked(battle, k, ctx), "ALL", true);
    reg(EV.TURN_START, (ctx: any) => {
      if (ctx?.actor?.id === k.id && (ctx.type === "NORMAL" || ctx.type === "NEW_TURN")) setNote(k, N_COUNTERS, 0);
    }, "SELF", true);
    // 祝福种子 echo (the seed's own rule, not her passive).
    reg(EV.HEAL, async (ctx: any) => {
      if (ctx?.target?.id !== k.id || ctx.recover) return;
      const amt = Number(ctx.base ?? ctx.amount ?? 0) * Number(ctx.crit ?? 1);
      if (!(amt > 0)) return;
      for (const a of allies(battle, k)) {
        if (a.id === k.id || stacksOn(a, SEED_ID, k.id) === 0) continue;
        battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "祝福种子", effect: "萤草受到治疗：种子持有者恢复等量生命", target: a.id, amount: GameMath.display(amt) });
        await battle.heal(k, a, amt, { recover: true });
      }
    }, "ALL", false);
    out.push({ entityId: k.id, mechanic: "吸取 (125%, lifesteal 30%, ×2 outside her turn) · 生花 (heal 19% ATK per attack; weaker attacker ⇒ −30% damage + counter, 1/turn, 5/own turn) · 治愈之光 光合作用 HoT 26% ATK × 2 turns + indirect→recovery · 祝福种子 (2 × +60% base ATK, given seeds echo her heals, max 5)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "238_01": { note: "吸取: 125% + lifesteal 30% of the damage (not 30% max HP), ×2 outside her turn — betting-hotarugusa.ts damage hook", patch: { heal: [] } },
    "238_03": { note: "治愈之光: 104% ATK instant heal kept; 光合作用 HoT and 祝福种子 run by betting-hotarugusa.ts (compiled instant 26% tick and status slots removed)",
      patch: { heal: [{ ratio: 87, base: "atk", ratioMax: 104 }], statusRefConditionOnly: [0, 1, 2, 3] } },
  }),
  damageHook,
  afterCast,
  install,
};

