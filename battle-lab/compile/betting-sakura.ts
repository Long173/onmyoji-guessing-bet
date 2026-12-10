// compile/betting-sakura.ts — 樱花妖 (SR 267, Global "Sakura") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 267_01..267_03 (+ upgrade lines), buffs 2672_1 复苏之舞 (Revival Dance,
// "【增益、印记】提升40%治疗") / 2674_1 落樱 (Falling Petals, "【减益、状态】回合后造成间接伤害"), tips_11 唯一效果 /
// tips_17 无法动作 / tips_2 基础概率 / tips_5 间接伤害; data/kb/en-text.json (Global: Falling Sakura / Revival /
// Cherry Blossom Storm, same meaning); data/kb/ai.json row 267 + duel aiText. Whose max HP Falling Petals reads (the
// KB says only "生命上限9%（不超过樱花妖攻击370%）"): kamigame.jp 陰陽師/式神/桜の精 (JP server, read 2026-12-10) —
// "目標に最大HPの9%相当の間接ダメージ" = the target's max HP (the ATK cap only makes sense on the target's HP).
// Before this module the compiled IR healed Sakura herself 6% + 9% + 4% of her max HP on every Revival cast (the
// passive misread as cast heals), gave an inert 1-turn Revival Dance, and cast Cherry Blossom Storm as an immediate
// 19% ATK indirect hit (base ignored) with an inert Falling Petals, no healing reduction and no L5 refund.
//   樱落 Falling Sakura (267_01) · 125% ATK (L5, compiled, kept) on the target; KB target: below 20% HP first (compiled,
//        kept).
//   复苏 Revival (267_02, 2 onibi — L5, generated patch) · passive (sealed by passive suppression; tips_11 = first
//        Sakura of a team): while she can act (not under a tips_17 status), after another non-summon ally's action
//        that is not a turn (counter, assist, extra action: pseudo / action-only turns) it recovers 6% of its own max
//        HP; after its turn ends instead 9% of its max HP, and Sakura heals herself 4% of her max HP.
//        [Cast] Revival Dance on herself for 2 (L4) of her turns (+1 when cast in her own turn): her healing +100% (L3),
//        +50% effect RES (L2); undispellable (印记).
//   樱吹雪 Cherry Blossom Storm (267_03, 3 onibi) · attacks every enemy (no direct damage): dispels up to 3 buffs from
//        each, then 100% base chance (effect hit / RES contest) of −60% healing received (L4) for 2 bearer turns, then
//        Falling Petals for 1 bearer turn: at the end of the bearer's turn indirect damage of 19% (L3) of its max HP,
//        at most 370% of Sakura's ATK. L5: no buff dispelled on any enemy ⇒ +1 onibi refunded.
//   AI (KB, hand-written) · an ally below 70% HP, more than one ally left and no Revival Dance on her ⇒ Revival; every
//        ally at 70% HP or more ⇒ Cherry Blossom Storm; otherwise (or short of onibi) Falling Sakura.
// Readings (unverified — listed in the coverage note):
//   · "提升治疗" = Sakura's own healing output (her passive heals) ×2 under Revival Dance (L3 100%), not healing
//     received.
//   · AI rows are per-skill conditions: when an ally is below 70% but Revival is vetoed (Revival Dance held / alone),
//     neither row matches ⇒ basic attack. "友方单位" = living non-summon allies, Sakura included.
//   · tips_11 is applied per side (first Sakura of a team), as the other pool kits do.
//   · Falling Petals has no written chance: contested by effect RES like every enemy debuff (betting resist policy).
//     It ticks at the end of the bearer's own turns (not pseudo turns) from its current max HP and Sakura's current
//     ATK, also after her death. Heal reduction / Falling Petals count the bearer's turns (+1 in its own turn); a
//     recast refreshes them without doubling.
//   · The dispel takes the first 3 dispellable buffs in mount order (engine convention); L5 refund counts the whole
//     cast (no buff dispelled on any enemy).
// Engine note: Revival has no damage slot (no damage hook): Revival Dance runs in afterCast (an onibi-short fallback
// to the basic attack gives nothing).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnFlags } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { dealDamage, healTarget } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, applyContested,
  setStackedStatus, gainOrbs, entityById, untargetableInBetting, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const SAKURA = Object.freeze({
  healAction: 0.06, healTurn: 0.09, healSelf: 0.04,
  danceHeal: 1.0, danceRes: 0.5, danceTurns: 2,
  dispels: 3, healDown: 0.6, healDownP: 1, healDownTurns: 2,
  petalRatio: 19, petalCapAtk: 3.7, petalTurns: 1, refund: 1,
  aiHp: 0.7,
});
export const DANCE_ID = "bet:2672_1", PETALS_ID = "bet:2674_1", HEALDOWN_ID = "bet:267_healdown";

const danceDef = () => markDef({ id: DANCE_ID, name: "复苏之舞", category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  desc: "【增益、印记】提升100%治疗，提升50%效果抵抗（复苏 L2/L3/L4）。" } as any, StatusBook);
const healDownDef = () => markDef({ id: HEALDOWN_ID, name: "减疗", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "樱吹雪：受到的治疗效果降低60%，持续2回合。" } as any, StatusBook);
const petalsDef = () => markDef({ id: PETALS_ID, name: "落樱", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】回合后受到生命上限19%的间接伤害（不超过樱花妖攻击370%）。" } as any, StatusBook);

export const isSakura = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "267_02") && !!skillById(e, "267_03");
export const hasDance = (e: Entity): boolean => e.statuses.some(s => s.def.id === DANCE_ID);
/** Healing multiplier of her own heals (Revival Dance L3: +100%). */
export const healMult = (k: Entity): number => (hasDance(k) ? 1 + SAKURA.danceHeal : 1);

const livingEnemies = (battle: any, k: Entity): Entity[] =>
  (battle.enemiesOf(k.teamId) as Entity[]).filter(e => e.alive && !untargetableInBetting(e));
const livingAllies = (battle: any, k: Entity): Entity[] =>
  (battle.teams[k.teamId].members as Entity[]).filter(e => e.alive && !isSummonUnit(e));
const turnsFor = (battle: any, v: Entity, n: number): number => (inOwnTurn(battle, v) ? n + 1 : n);

/** Contested debuff that never doubles its effects: a re-application only refreshes it. */
async function applyOnce(battle: any, k: Entity, v: Entity, def: any, p: number | null, turns: number,
                         effects: Array<{ prop: string; value: number; mode: "FIXED" | "ADD_RATE" }>, skill: string): Promise<boolean> {
  const had = v.statuses.some(s => s.def.id === def.id && s.sourceId === k.id);
  return applyContested(battle, k, v, def, p, turnsFor(battle, v, turns), had ? [] : effects, { skill, ref: def.id });
}

/** Dispels up to `n` dispellable buffs of `v` (mount order). Returns how many went. */
export function dispelBuffs(battle: any, k: Entity, v: Entity, n: number, skill: string): number {
  let done = 0;
  for (const st of [...v.statuses]) {
    if (done >= n) break;
    if (!String(st.def.category).startsWith("BUFF") || !st.def.dispellable || !v.dispel(st.def.id)) continue;
    done++;
    battle.trace.push({ t: "STATUS_REMOVE", id: v.id, status: st.def.id, name: st.def.name, by: "DISPEL", side: "ENEMY", what: "BUFF", src: k.id, skill, order: "挂载顺序" });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: v, status: st.def.id, name: st.def.name, by: "DISPEL", side: "ENEMY", what: "BUFF", src: k.id, skill }, v.id, v.teamId);
  }
  return done;
}

// ───────────────────────── Cherry Blossom Storm ─────────────────────────

function petalRatio(src: Entity): number {
  const d = skillById(src, "267_03")?.ir?.damage?.[0];
  return Number(d?.ratioMax ?? d?.ratio ?? SAKURA.petalRatio) / 100;
}
/** Falling Petals tick on `v`: its max HP × 19%, at most 370% of the source's ATK. */
export const petalDamage = (src: Entity, v: Entity): number => Math.min(v.maxHp * petalRatio(src), src.prop("atk") * SAKURA.petalCapAtk);

function blossomStorm(x: any): Hook {
  const name = x.name ?? "樱吹雪";
  return {
    kind: "SAKURA267_BLOSSOM_STORM",
    run: async (battle, k, hurt) => {
      const foes = livingEnemies(battle, k);
      let dispelled = 0;
      for (const v of foes) {
        if (!hurt.includes(v)) hurt.push(v);
        dispelled += dispelBuffs(battle, k, v, SAKURA.dispels, name);
      }
      for (const v of foes) {
        if (!v.alive || !k.alive) continue;
        await applyOnce(battle, k, v, healDownDef(), SAKURA.healDownP, SAKURA.healDownTurns, [{ prop: "healDown", value: SAKURA.healDown, mode: "FIXED" }], name);
        await applyOnce(battle, k, v, petalsDef(), null, SAKURA.petalTurns, [], name);
      }
      if (dispelled === 0 && k.alive) {
        battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: name + "·L5", effect: "没有驱散任何增益，返还1点鬼火" });
        gainOrbs(battle, k, k.teamId, SAKURA.refund, name + "·L5");
      }
    },
  };
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "267_03") return null;
  return blossomStorm(x);
}

// ───────────────────────── Revival ─────────────────────────

export function grantDance(battle: any, k: Entity, skill: string): void {
  const turns = turnsFor(battle, k, SAKURA.danceTurns);
  setStackedStatus(k, danceDef(), 1, 1, k.id, [{ prop: "efr", value: SAKURA.danceRes, mode: "FIXED" }], turns);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: k.id, status: DANCE_ID, name: "复苏之舞", category: StatusCategory.BUFF_MARK, duration: turns, ref: DANCE_ID, known: true, skill });
}

function afterCast(battle: any, self: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== "267_02" || !isSakura(self)) return false;
  grantDance(battle, self, x.name ?? "复苏");
  return true;
}

async function passiveHeal(battle: any, k: Entity, a: Entity, ratio: number, selfRatio: number, why: string): Promise<void> {
  const m = healMult(k);
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "复苏", target: a.id, effect: why + "：治疗" + Math.round(ratio * 100) + "%生命上限" + (selfRatio ? "，自身" + Math.round(selfRatio * 100) + "%" : "") + (m > 1 ? "（复苏之舞×" + m + "）" : "") });
  if (a.alive) await healTarget(battle, k, a, a.maxHp * ratio * m);
  if (selfRatio && k.alive) await healTarget(battle, k, k, k.maxHp * selfRatio * m);
}

/** Another living non-summon ally of `k` acted, `k` alive and able to act. */
const healable = (k: Entity, a: Entity | undefined): a is Entity =>
  !!a && a.teamId === k.teamId && a.id !== k.id && !isSummonUnit(a) && k.alive && !isActionPrevented(k.statusDefs());

// ───────────────────────── AI ─────────────────────────

/** KB AI row 267 (per-skill conditions). */
function ruleSkill(battle: any, k: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isSakura(k)) return null;
  const revival = skillById(k, "267_02"), storm = skillById(k, "267_03"), basic = skillById(k, "267_01");
  const can = (sk: any) => !!sk && (!(costOf(sk) > 0) || battle.teams[k.teamId].orbs.canPay(costOf(sk)));
  const allies = livingAllies(battle, k);
  const low = allies.some(m => m.hp / m.maxHp < SAKURA.aiHp);
  if (low && allies.length > 1 && !hasDance(k) && can(revival)) {
    return { skill: revival, rule: "樱花妖: 友方单位血量低于70% → 复苏 (KB AI)" };
  }
  if (!low && can(storm)) return { skill: storm, rule: "樱花妖: 友方单位血量均高于70% → 樱吹雪 (KB AI)" };
  if (!basic) return null;
  const why = !low ? "鬼火不足" : allies.length <= 1 ? "仅剩自身，不会放复苏" : hasDance(k) ? "已有复苏之舞，不会放复苏" : "鬼火不足";
  return { skill: basic, rule: "樱花妖: " + why + " → 樱落" };
}

// ───────────────────────── install ─────────────────────────

const realTurn = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isSakura);
  if (!units.length) return out;
  installTurnTracker(battle);
  // Falling Petals: end of each of the bearer's own turns (outlives Sakura: the status keeps its source).
  ensureGlobalHandler(battle, "betting:267:petals", EV.TURN_END, async (ctx: any) => {
    const v: Entity | undefined = ctx?.actor;
    if (!v?.alive || !realTurn(ctx)) return;
    for (const st of v.statuses.filter(s => s.def.id === PETALS_ID)) {
      const src = entityById(battle, st.sourceId);
      if (!src || !v.alive) continue;
      await dealDamage(battle, { source: src, target: v, base: petalDamage(src, v), rate: 1, type: DamageType.INDIRECT, skillTag: STATUS_TICK_TAG + "267" } as any);
    }
  });
  const seen = new Set<number>();
  for (const k of units) {
    if (seen.has(k.teamId)) continue;   // 唯一效果: one Revival passive per side
    seen.add(k.teamId);
    registerOwnerHandler(battle, "betting:267:action:" + k.id, k.id, EV.ACTION_END, async (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (!healable(k, a) || (TurnFlags as any)[ctx?.type]?.triggersTurnEnd) return;
      await passiveHeal(battle, k, a, SAKURA.healAction, 0, "友方行动结束后");
    }, "ALL", { passive: true });
    registerOwnerHandler(battle, "betting:267:turn:" + k.id, k.id, EV.TURN_END, async (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (!healable(k, a)) return;
      await passiveHeal(battle, k, a, SAKURA.healTurn, SAKURA.healSelf, "友方回合结束后");
    }, "ALL", { passive: true });
    out.push({ entityId: k.id, mechanic: "樱落 125% · 复苏 passive (other ally action end 6% / turn end 9% + self 4%; cast Revival Dance 2 turns: heal +100%, RES +50%) · 樱吹雪 dispel 3 buffs, −60% healing 2 turns (100% base), Falling Petals 19% max HP (≤370% ATK) indirect at the bearer's turn end, L5 refund · KB AI (hand-written)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "267_02": { note: "复苏: the ally heals are a passive run in betting-sakura.ts (compiled cast heals 6% / 9% / 4% of her max HP on herself removed); Revival Dance (2 turns, +100% healing, +50% RES) granted in afterCast (inert 2672_1 slot removed); cost 2 (L5) from the generated patch", patch: { heal: [], statusRefConditionOnly: [0] } },
    "267_03": { note: "樱吹雪: dispel, −60% healing reduction, Falling Petals DoT (19% of the target's max HP, ≤370% ATK) and the L5 refund run in betting-sakura.ts (compiled immediate 19% ATK hit replaced by the damage hook; compiled dispel and inert 2674_1 slot removed)", patch: { purge: [], statusRefConditionOnly: [0] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  install,
};
