// compile/betting-uminochou.ts — 灵海蝶 (SR 382, Global "Uminochou") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 382_01..382_03 (+ upgrade lines), buff 3822_1 海灵 (Sea Spirit); data/kb/en-text.json
// (Global: Ripple Adornment / Spirit Patrol / Sea Heart Falls, same meaning); data/kb/ai.json row 382 (3技能 when an ally
// is below 75% HP; 1技能 targets an enemy below 20% HP first).
// Before this module: Ripple Adornment was right (125%, compiled); Spirit Patrol (a passive) did nothing — no Sea Spirit
// ever existed; Sea Heart Falls healed ONE ally (the first candidate, not the lowest ratio) for 16% without the per-Sea-
// Spirit bonus, the L3 self heal or the L5 DEF buff.
//   波缀 Ripple Adornment (382_01) · 125% ATK (L5, compiled ratio) on the target; KB target <20% HP first (compiled). Kept.
//   灵巡 Spirit Patrol (382_02, passive, sealed by passive suppression) · at the end of each of her own turns: Sea Spirit on
//        herself and on 2 random other non-summon allies (L4), 1 turn (each bearer's turns). L5 Upper Hand: Sea Spirit on
//        herself at battle start, 1 turn.
//        Sea Spirit (bet:3822_1, General / Mark) · takes effect once when its bearer is attacked by an enemy (direct
//        damage; indirect / conduction / soul / reflect / status ticks excluded), once per enemy per turn; disappears after
//        3 uses. Each use: one random effect of ATK -30%, SPD -25%, DEF -30%, Seal (souls off, L2) or Freeze (L3), then an
//        80% base chance (effect hit / RES contest, source = the mark's owner) to put it on the attacker for 1 turn.
//   海心落 Sea Heart Falls (382_03, 2 onibi) · heals the 2 non-summon allies (herself included) with the lowest HP ratio
//        for 16% (L4) of her max HP; +10% healing per ally bearing a Sea Spirit at her turn start (snapshot). L3: also
//        heals herself 16% of her max HP. L5: each healed target +20% DEF for 2 turns. Compiled heal slot removed (it ran
//        before); all of it runs in afterCast (an onibi-short cast falls back to the basic attack and heals nothing).
//   AI   · KB row 382: Sea Heart Falls when an ally (herself included) is below 75% HP, else Ripple Adornment — compiled
//        correctly (checked in AI_DECISION rows), kept.
// Readings (unverified — listed in the coverage note):
//   · "生命上限12%" = HER max HP (as the compiled heal slot read it); the text does not say whose.
//   · "本次治疗量增加10%" applies to every heal of the cast (the L3 self heal included). If she is one of the 2 lowest she
//     gets both heals. The L5 DEF buff goes to the 2 healed targets only.
//   · "回合开始前" = the count taken at her own turn start (NORMAL / NEW_TURN); a cast outside it counts live.
//   · "维持1回合" counts the bearer's turns (engine TARGET_TURN): her own mark, put on at her turn end, lasts through her
//     next turn (re-applied at its end); an ally's mark ends at that ally's next turn end. Re-applying replaces the mark
//     (uses reset to 3). The random allies exclude herself (she always gets one) and are drawn without repeats.
//   · The marks are statuses: they keep working when she is sealed or defeated (only the turn-end patrol stops).
//   · Debuffs on the attacker last 1 turn of the attacker; an attack made in its own real turn gets +1 so the debuff
//     reaches its next turn (that turn's end ticks it). Counter / assist pseudo turns tick nothing: no +1 there.
//     "Seal" = souls off (tips 封印).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, noteValue, setNote,
  applyContested, entityById, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";

export const UMINOCHOU = Object.freeze({
  basicRatio: 125,
  markAllies: 2, markTurns: 1, markUses: 3,
  procChance: 0.8, debuffTurns: 1, atkDown: 0.3, spdDown: 0.25, defDown: 0.3,
  healTargets: 2, healRatio: 0.16, perMark: 0.1, selfHeal: 0.16, defUp: 0.2, defTurns: 2,
});
export type SeaEffect = "ATK" | "SPD" | "DEF" | "SEAL" | "FREEZE";
/** Random pool at max level (L2 adds Seal, L3 adds Freeze). */
export const SEA_EFFECTS: readonly SeaEffect[] = Object.freeze(["ATK", "SPD", "DEF", "SEAL", "FREEZE"]);

export const SEA_ID = "bet:3822_1", ATK_DOWN_ID = "bet:382_atkDown", SPD_DOWN_ID = "bet:382_spdDown", DEF_DOWN_ID = "bet:382_defDown";
export const SEAL_ID = "bet:382_seal", DEF_UP_ID = "bet:382_defUp";
const N_USES = "382:seaUses=", N_HIT = "382:seaHit=", N_COUNT = "382:seaCount=";

const seaDef = () => markDef({ id: SEA_ID, name: "海灵", category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  desc: "【通用、印记】受到敌方攻击时生效1次，生效3次后消失，单个回合内受到同一敌方多次攻击只生效1次。生效时有80%基础概率使攻击者随机触发降低攻击30%、降低25%速度、降低30%防御、封印、冰冻中的1个效果，持续1回合。" }, StatusBook);
const debuff = (id: string, name: string, desc: string) => markDef({ id, name, category: StatusCategory.DEBUFF_STATE,
  durationPolicy: "TARGET_TURN", dispellable: true, removable: true, desc }, StatusBook);
const atkDownDef = () => debuff(ATK_DOWN_ID, "攻击降低", "【减益、状态】海灵：攻击降低30%，持续1回合。");
const spdDownDef = () => debuff(SPD_DOWN_ID, "速度降低", "【减益、状态】海灵：速度降低25%，持续1回合。");
const defDownDef = () => debuff(DEF_DOWN_ID, "防御降低", "【减益、状态】海灵：防御降低30%，持续1回合。");
const sealDef = () => markDef({ id: SEAL_ID, name: "封印", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  suppressSoul: true, dispellable: true, removable: true, desc: "【减益、状态】海灵：封印（御魂效果失效），持续1回合。" }, StatusBook);
const defUpDef = () => markDef({ id: DEF_UP_ID, name: "防御提升", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】海心落：防御提升20%，持续2回合。" }, StatusBook);

export const isUminochou = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "382_02") && !!skillById(e, "382_03");
const allies = (battle: any, e: Entity): Entity[] => (battle.teams[e.teamId].members as Entity[]).filter(m => m.alive && !isSummonUnit(m));
const turnAction = (ctx: any): boolean => ctx?.type === TurnType.NORMAL || ctx?.type === TurnType.NEW_TURN;
export const seaOn = (e: Entity): any => e.statuses.find(s => s.def.id === SEA_ID) ?? null;
export const seaUsesLeft = (e: Entity): number => (seaOn(e) ? UMINOCHOU.markUses - Number(noteValue(e, N_USES) ?? 0) : 0);
/** Allies (non-summon, alive) of `u` bearing a Sea Spirit right now. */
export const seaCount = (battle: any, u: Entity): number => allies(battle, u).filter(m => !!seaOn(m)).length;

// ───────────────────────── 灵巡 Spirit Patrol ─────────────────────────

/** Puts a (new) Sea Spirit on `m` for `turns` of its turns; uses reset to 3. */
export function attachSea(battle: any, u: Entity, m: Entity, turns: number, why: string): void {
  if (!m?.alive) return;
  for (const st of [...m.statuses]) if (st.def.id === SEA_ID) m.expireStatus(st);
  setNote(m, N_USES, 0);
  setNote(m, N_HIT, null);
  const def = seaDef();
  const a = m.addStatus(def, u.id, 1, turns, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: u.id, dst: m.id, status: SEA_ID, name: "海灵", category: def.category, duration: turns, ref: "buff_3822_1", known: true, tag: (a as any)?.tag ?? null, skill: "灵巡", reason: why });
}

/** Her turn end: herself (+1 turn: the engine ticks it right after this TURN_END) and 2 random other non-summon allies. */
export function patrol(battle: any, u: Entity): void {
  if (!u.alive) return;
  attachSea(battle, u, u, UMINOCHOU.markTurns + 1, "回合结束");
  let pool = allies(battle, u).filter(m => m.id !== u.id);
  for (let i = 0; i < UMINOCHOU.markAllies && pool.length; i++) {
    battle.rng.expect("uminochou:patrol");
    const m: Entity = pool.length === 1 ? pool[0] : battle.rng.pick(pool);
    pool = pool.filter(x => x.id !== m.id);
    attachSea(battle, u, m, UMINOCHOU.markTurns, "回合结束");
  }
}

const isDirectAttack = (ctx: any): boolean => {
  const t = ctx?.result?.type ?? ctx?.input?.type;
  const tag = String(ctx?.input?.skillTag ?? "");
  return t !== DamageType.INDIRECT && t !== DamageType.CONDUCTION && !tag.startsWith("soul:") && !tag.startsWith("reflect:")
    && !tag.startsWith(STATUS_TICK_TAG);
};

/** Puts the chosen Sea Spirit effect on the attacker (80% base chance, contested). */
export async function seaEffect(battle: any, owner: Entity, v: Entity, eff: SeaEffect): Promise<boolean> {
  const turns = UMINOCHOU.debuffTurns + (inOwnTurn(battle, v) ? 1 : 0);
  const o = { skill: "海灵", ref: "buff_3822_1" };
  const p = UMINOCHOU.procChance;
  if (eff === "ATK") return applyContested(battle, owner, v, atkDownDef(), p, turns, [{ prop: "atk", value: -UMINOCHOU.atkDown, mode: "ADD_RATE" }], o);
  if (eff === "SPD") return applyContested(battle, owner, v, spdDownDef(), p, turns, [{ prop: "spd", value: -UMINOCHOU.spdDown, mode: "ADD_RATE" }], o);
  if (eff === "DEF") return applyContested(battle, owner, v, defDownDef(), p, turns, [{ prop: "def", value: -UMINOCHOU.defDown, mode: "ADD_RATE" }], o);
  if (eff === "SEAL") return applyContested(battle, owner, v, sealDef(), p, turns, [], { ...o, ref: "tips_封印" });
  return applyContested(battle, owner, v, bearerTurnControl("freeze"), p, turns, [], { ...o, ref: "CONTROL:freeze" });
}

/** A hit on a Sea Spirit bearer: one use per enemy per turn, 3 uses, random effect on the attacker. */
export async function onAttacked(battle: any, ctx: any): Promise<void> {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target;
  if (!src || !dst || src.teamId === dst.teamId || !isDirectAttack(ctx)) return;
  const st = seaOn(dst);
  if (!st) return;
  const key = battle.turn + ":" + src.id;
  if (noteValue(dst, N_HIT) === key) return;
  setNote(dst, N_HIT, key);
  const used = Number(noteValue(dst, N_USES) ?? 0) + 1;
  setNote(dst, N_USES, used);
  const owner = entityById(battle, st.sourceId) ?? dst;
  battle.rng.expect("uminochou:sea");
  const eff = SEA_EFFECTS[battle.rng.int(0, SEA_EFFECTS.length - 1)];
  battle.trace.push({ t: "PASSIVE_PROC", actor: owner.id, skill: "海灵", effect: "受到敌方攻击：随机效果 " + eff + "（第" + used + "次）", target: src.id, bearer: dst.id });
  if (used >= UMINOCHOU.markUses) {
    dst.expireStatus(st);
    battle.trace.push({ t: "STATUS_REMOVE", id: dst.id, status: SEA_ID, name: "海灵", by: "USED_UP", skill: "海灵" });
  }
  if (src.alive) await seaEffect(battle, owner, src, eff);
}

// ───────────────────────── 海心落 Sea Heart Falls ─────────────────────────

/** Sea Spirit bearers counted for the cast: the snapshot of her turn start, else the live count. */
export function castCount(battle: any, u: Entity): number {
  const raw = noteValue(u, N_COUNT);
  const turn = String(battle.turn ?? 0);
  if (raw !== null && raw.startsWith(turn + "|")) return Number(raw.slice(turn.length + 1));
  return seaCount(battle, u);
}

/** The 2 lowest-HP-ratio non-summon allies (herself included). */
export const healTargetsOf = (battle: any, u: Entity): Entity[] =>
  allies(battle, u).map((m, i) => ({ m, i, r: m.hp / Math.max(1, m.maxHp) }))
    .sort((a, b) => a.r - b.r || a.i - b.i).slice(0, UMINOCHOU.healTargets).map(x => x.m);

export async function seaHeartFalls(battle: any, u: Entity): Promise<void> {
  const n = castCount(battle, u);
  const mult = 1 + UMINOCHOU.perMark * n;
  battle.trace.push({ t: "PASSIVE_PROC", actor: u.id, skill: "海心落", effect: "回合开始前附着海灵的友方 " + n + " 个：治疗量 +" + Math.round(n * UMINOCHOU.perMark * 100) + "%" });
  for (const m of healTargetsOf(battle, u)) {
    if (!m.alive) continue;
    await battle.heal(u, m, u.maxHp * UMINOCHOU.healRatio * mult, { crit: false });
    if (!m.alive) continue;
    for (const st of [...m.statuses]) if (st.def.id === DEF_UP_ID && st.sourceId === u.id) m.expireStatus(st);
    const turns = UMINOCHOU.defTurns + (inOwnTurn(battle, m) ? 1 : 0);
    const def = defUpDef();
    const a = m.addStatus(def, u.id, 1, turns, [{ prop: "def", value: UMINOCHOU.defUp, mode: "ADD_RATE" }], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: u.id, dst: m.id, status: DEF_UP_ID, name: def.name, category: def.category, duration: turns, ref: DEF_UP_ID, known: true, tag: (a as any)?.tag ?? null, skill: "海心落" });
  }
  if (u.alive) await battle.heal(u, u, u.maxHp * UMINOCHOU.selfHeal * mult, { crit: false });
}

async function afterCast(battle: any, u: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || x?.id !== "382_03" || !isUminochou(u)) return false;
  if (u.alive) await seaHeartFalls(battle, u);
  return true;
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isUminochou);
  if (!units.length) return out;
  seaDef(); atkDownDef(); spdDownDef(); defDownDef(); sealDef(); defUpDef();
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:382:sea", EV.AFTER_DAMAGE, (ctx: any) => onAttacked(battle, ctx));
  for (const u of units) {
    const tag = "betting:382:";
    // L5 Upper Hand: Sea Spirit on herself at battle start (part of the passive).
    registerOwnerHandler(battle, tag + "senki:" + u.id, u.id, EV.BATTLE_START, () => attachSea(battle, u, u, UMINOCHOU.markTurns, "先机"));
    registerOwnerHandler(battle, tag + "patrol:" + u.id, u.id, EV.TURN_END, (ctx: any) => {
      if (ctx?.actor?.id === u.id && turnAction(ctx)) patrol(battle, u);
    });
    // Sea Heart Falls' count is taken at her turn start (rule of the active skill: not sealed).
    registerOwnerHandler(battle, tag + "count:" + u.id, u.id, EV.TURN_START, (ctx: any) => {
      if (ctx?.actor?.id === u.id && turnAction(ctx)) setNote(u, N_COUNT, String(battle.turn ?? 0) + "|" + seaCount(battle, u));
    }, "SELF", { passive: false });
    out.push({ entityId: u.id, mechanic: "Spirit Patrol: Sea Spirit on self + 2 random allies at her turn end (L5 Upper Hand self), 3 uses, 80% random ATK-30% / SPD-25% / DEF-30% / Seal / Freeze on the attacker · Sea Heart Falls: 2 lowest-ratio allies 16% max HP (+10% per Sea Spirit at turn start), self 16%, +20% DEF 2 turns" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "382_02": { note: "灵巡: Sea Spirit (3822_1) is attached and run by betting-uminochou.ts (compiled status slot of the never-cast passive removed)", patch: { statusRefConditionOnly: [0] } },
    "382_03": { note: "海心落: the 2 lowest-ratio heals with the Sea Spirit bonus, the L3 self heal and the L5 DEF buff run in betting-uminochou.ts afterCast (compiled slot healed 1 ally)", patch: { heal: [] } },
  }),
  afterCast,
  install,
};
