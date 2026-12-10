// compile/betting-fortunegiver-zashiki.ts — 福悦座敷童子 (SP 565, Global "Fortunegiver Zashiki") at max skill level.
// MAX (betting) mode only. Not the R Zashiki Warashi 205 (that one is betting-zashiki.ts).
//
// Sources: data/kb/shikigami.full.json 565_01..565_03 (+ upgrade lines), buff_5652_1 福运 Good Fortune ("上限75层。每获得
// 15层福运，若自身未处于控制效果或放逐，立即施放『童趣扭蛋』：随机获得1种未触发过的基础效果。到达上限后施放『童趣扭蛋』将清空
// 层数"), buff_5653_1 福运·守 Good Fortune: Guard ("受到超过自身最大生命30%的伤害时消耗，使该伤害降低25%"), tips_11 唯一效果,
// tips_27 可行动状态 (not controlled, banished, 时寂 or 幻化); data/kb/en-text.json (Global: Daruma Strike / Accumulated
// Fortune / Soul Fire Calamity Cleansing, Playful Gacha, Great Fortune / Blessing / Procession / Fortune Daruma); KB AI
// row 565 (unconditional → skill 3). The KB has no Playful Gacha effect: they come from the Vietnamese translation of
// the test-server skill page (onmyojicltl.wordpress.com/2024/01/31/ky-nang-phuc-duyet-toa-phu-dong-tu/, read 2026-12-10;
// "test version, for reference only"): red 30% damage reduction, white +15% damage dealt and 15% damage reduction, blue
// +60% effect RES and a once-only +30% bar when its bearer resists, black (rare 9%) every base effect + 30% damage dealt,
// lucky (super rare 1%) the black effect + 100% base chance Morph on every enemy, all "2 turns".
// Before this module the compiled S3 put a 1-turn 福运 mark (no effect) and an inert 福运·守 on every ally, spent no
// onibi and no Playful Gacha ever ran (the passive is not run on the betting path).
//   达摩出击 Daruma Strike (565_01) · 125% ATK (L5, compiled, kept); L5 +2 Good Fortune after the cast (afterCast).
//   福运积存 Accumulated Fortune (565_02, passive, Effective Exclusively, sealed by passive suppression) · every onibi
//        another ally pays (ORB_COST of her team, actor ≠ her) ⇒ +1 Good Fortune.
//   福运 Good Fortune (common mark, max 75) · every 15 stacks gained ⇒ Playful Gacha, skipped while she is controlled
//        or banished; a Playful Gacha cast at 75 stacks is Fortune Daruma (L5) and clears the stacks.
//   童趣扭蛋 Playful Gacha · 1% Fortune Daruma (L4), 9% Procession Daruma (L3), else one base Daruma not triggered yet
//        (pool refilled once all three ran); the first base one is Great Fortune Daruma when her initial effect RES >
//        50%, else Blessing Daruma (L2). Every Daruma buff lasts 2 of the bearer's turns (+1 inside its own turn):
//          招福达摩 Blessing Daruma (red)    · every ally −30% damage taken.
//          白达摩 (white; CN name not in KB) · every ally +15% damage dealt, −15% damage taken.
//          大吉达摩 Great Fortune Daruma (blue) · every ally +60% effect RES; its bearer's first resist ⇒ +30% bar.
//          御行达摩 Procession Daruma (black) · all three base buffs + every ally +30% damage dealt.
//          福运达摩 Fortune Daruma · the Procession effect + Morph (100% base chance, contested) on every enemy.
//   魂火除厄 Soul Fire Calamity Cleansing (565_03) · costs min(3, onibi) (cost hook: never falls back), +2 Good Fortune
//        per onibi paid; every ally gets Good Fortune: Guard (维持 1 turn = SOURCE_TURN 2 ticks): +30% effect RES (L2);
//        the first hit above 30% of the bearer's max HP consumes it: that hit −35% (L3), bearer +30% bar (L4). At the
//        end of her casting turn, if she can act: one extra Playful Gacha and +3 onibi (L5).
//   AI (KB, compiles) · always skill 3 (unconditional row, verified in the battle trace).
// Readings (unverified, listed in the coverage note):
//   · Daruma numbers / rates come from the test server (Jan 2024); 招福达摩 = red (the page's L2 says "otherwise red
//     first"), 大吉达摩 = blue. "60% initial resistance" read as +60% effect RES (flat).
//   · Blue's "+30% bar when triggering resistance (once)" = once per bearer and per Blue buff, on an effect resisted.
//   · The rare rolls also apply to the first Playful Gacha; Procession / Fortune Daruma do not mark base effects used.
//   · A gacha skipped under control is lost (the stacks stay); Good Fortune from her own S3 / basic is not sealed by
//     passive suppression (only the ally-onibi gain is the passive).
//   · Effective Exclusively: only the living Fortunegiver with the lowest unit id gains from ally onibi.
//   · S3 is castable with 0 onibi (cost "up to 3"), so at 0 onibi it nets +3 onibi per cast at L5 (KB text).
import type { Entity } from "../kernel/entity.ts";
import { EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus, stacksOn,
  gainOrbs, shiftBar, noteValue, setNote, isControlDef, applyContested,
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";

export const FORTUNE565 = Object.freeze({
  cap: 75, step: 15, s3MaxOrbs: 3, perOrbS3: 2, basicStacks: 2, extraOrbs: 3,
  guardTurns: 2, guardThreshold: 0.3, guardCut: 0.35, guardRes: 0.3, guardBar: 0.3,
  darumaTurns: 2, redCut: 0.3, whiteDmg: 0.15, whiteCut: 0.15, blueRes: 0.6, blueBar: 0.3, blackDmg: 0.3,
  rareP: 0.09, superP: 0.01, priorityRes: 0.5, morphTurns: 2,
});
export type Daruma = "red" | "white" | "blue" | "black" | "fortune";
export const BASE_DARUMA: readonly Daruma[] = Object.freeze(["red", "white", "blue"]);
export const DARUMA_NAME: Readonly<Record<Daruma, string>> = Object.freeze({
  red: "招福达摩", white: "白达摩", blue: "大吉达摩", black: "御行达摩", fortune: "福运达摩",
});
export const FORTUNE_ID = "bet:5652_1", GUARD_ID = "bet:5653_1";
export const DARUMA_ID: Readonly<Record<"red" | "white" | "blue" | "black", string>> = Object.freeze({
  red: "bet:565_red", white: "bet:565_white", blue: "bet:565_blue", black: "bet:565_black",
});
const N_EFR0 = "565:efr0=", N_PROG = "565:prog=", N_USED = "565:used=", N_S3 = "565:s3=";

const fortuneDef = () => markDef({ id: FORTUNE_ID, name: "福运", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】上限75层。每获得15层福运，若自身未处于控制效果或放逐，立即施放『童趣扭蛋』。到达上限后施放『童趣扭蛋』将清空层数。" }, StatusBook);
const guardDef = () => markDef({ id: GUARD_ID, name: "福运·守", category: StatusCategory.BUFF_MARK, durationPolicy: "SOURCE_TURN",
  desc: "【增益、印记】效果抵抗+30%；受到超过自身最大生命30%的伤害时消耗，使该伤害降低35%，提升自身30%行动条。" }, StatusBook);
const darumaDef = (k: "red" | "white" | "blue" | "black") => markDef({ id: DARUMA_ID[k], name: DARUMA_NAME[k], category: StatusCategory.BUFF_STATE,
  durationPolicy: "TARGET_TURN", dispellable: true, desc: "betting-fortunegiver-zashiki: 童趣扭蛋·" + DARUMA_NAME[k] + "，持续2回合" }, StatusBook);

const DARUMA_FX: Readonly<Record<"red" | "white" | "blue" | "black", Array<{ prop: string; value: number; mode: "FIXED" | "ADD_RATE" }>>> = Object.freeze({
  red: [{ prop: "dmgTakenD", value: -FORTUNE565.redCut, mode: "FIXED" }],
  white: [{ prop: "dmgDealtB", value: FORTUNE565.whiteDmg, mode: "FIXED" }, { prop: "dmgTakenD", value: -FORTUNE565.whiteCut, mode: "FIXED" }],
  blue: [{ prop: "efr", value: FORTUNE565.blueRes, mode: "FIXED" }],
  black: [{ prop: "dmgDealtB", value: FORTUNE565.blackDmg, mode: "FIXED" }],
});

export const isFortunegiver = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "565_02") && !!skillById(e, "565_03");
export const fortuneOf = (z: Entity): number => stacksOn(z, FORTUNE_ID, z.id);
export const initialEfr = (z: Entity): number => Number(noteValue(z, N_EFR0) ?? z.prop("efr"));
export const usedBase = (z: Entity): Daruma[] => (noteValue(z, N_USED) ?? "").split(",").filter(Boolean) as Daruma[];
const progressOf = (z: Entity): number => Number(noteValue(z, N_PROG) ?? 0);
const alliesOf = (battle: any, z: Entity): Entity[] => (battle.teams[z.teamId].members as Entity[]).filter(e => e.alive);
/** 控制效果或放逐 / 可行动状态: no control and nothing that stops actions. */
export const canAct = (z: Entity): boolean => z.alive && !z.statuses.some(s => isControlDef(s.def) || s.def.preventsAction);
/** Effective Exclusively: the living Fortunegiver with the lowest unit id. */
const performer = (battle: any): Entity | null =>
  ((battle.allEntities() as Entity[]).filter(e => e.alive && isFortunegiver(e)).sort((a, b) => a.id - b.id)[0]) ?? null;

function setFortune(battle: any, z: Entity, n: number, why: string): number {
  const before = fortuneOf(z);
  const next = setStackedStatus(z, fortuneDef(), n, FORTUNE565.cap, z.id, []);
  battle.trace.push({ t: "STACKS", id: z.id, status: FORTUNE_ID, name: "福运", from: before, stacks: next, skill: why, ref: "buff_5652_1" });
  return next;
}

/** +n Good Fortune; every 15 gained ⇒ Playful Gacha (skipped while she cannot act). */
export async function addFortune(battle: any, z: Entity, n: number, why: string): Promise<void> {
  if (!(n > 0) || !z.alive) return;
  setFortune(battle, z, fortuneOf(z) + n, why);
  let prog = progressOf(z) + n;
  while (prog >= FORTUNE565.step) {
    prog -= FORTUNE565.step;
    setNote(z, N_PROG, prog);
    if (!canAct(z)) {
      battle.trace.push({ t: "PASSIVE_SKIPPED", actor: z.id, skill: "童趣扭蛋", reason: "CONTROLLED_OR_BANISHED" });
      continue;
    }
    await playGacha(battle, z, "福运·15层");
    prog = progressOf(z);   // a capped gacha resets the count
  }
  setNote(z, N_PROG, prog);
}

/** Buff `k` on every living ally (refreshed); `ownId` = a unit whose own turn is ending (the tracker already closed it). */
function grantDaruma(battle: any, z: Entity, k: "red" | "white" | "blue" | "black", ownId: number | null): void {
  const def = darumaDef(k);
  for (const a of alliesOf(battle, z)) {
    for (const st of [...a.statuses]) if (st.def.id === def.id) a.expireStatus(st);
    const n = FORTUNE565.darumaTurns + (inOwnTurn(battle, a) || a.id === ownId ? 1 : 0);
    a.addStatus(def, z.id, 1, n, DARUMA_FX[k].map(e => ({ ...e })), 1);
    battle.trace.push({ t: "STATUS_APPLY", src: z.id, dst: a.id, status: def.id, name: def.name, category: def.category, duration: n, known: true, skill: "童趣扭蛋" });
  }
}

/** The Daruma of this Playful Gacha. */
export function rollDaruma(battle: any, z: Entity): Daruma {
  if (fortuneOf(z) >= FORTUNE565.cap) return "fortune";
  battle.rng.expect("gacha:565:" + z.id);
  const r = battle.rng.next();
  if (r < FORTUNE565.superP) return "fortune";
  if (r < FORTUNE565.superP + FORTUNE565.rareP) return "black";
  let used = usedBase(z);
  if (used.length >= BASE_DARUMA.length) { used = []; setNote(z, N_USED, ""); }
  const open = BASE_DARUMA.filter(k => !used.includes(k));
  const first: Daruma = initialEfr(z) > FORTUNE565.priorityRes ? "blue" : "red";
  const pick = used.length === 0 && open.includes(first) ? first
    : open.length === 1 ? open[0] : open[battle.rng.int(0, open.length - 1)];
  setNote(z, N_USED, [...used, pick].join(","));
  return pick;
}

/** One Playful Gacha (a capped one clears the stacks). */
export async function playGacha(battle: any, z: Entity, why: string, ownId: number | null = null): Promise<Daruma> {
  const capped = fortuneOf(z) >= FORTUNE565.cap;
  const k = rollDaruma(battle, z);
  battle.trace.push({ t: "SUBCAST", actor: z.id, ref: "5652_1", skill: "童趣扭蛋", variant: DARUMA_NAME[k], target: z.id, clause: why, capped });
  if (capped) { setFortune(battle, z, 0, "童趣扭蛋·上限清空"); setNote(z, N_PROG, 0); }
  if (k === "red" || k === "white" || k === "blue") { grantDaruma(battle, z, k, ownId); return k; }
  for (const b of BASE_DARUMA as Array<"red" | "white" | "blue">) grantDaruma(battle, z, b, ownId);
  grantDaruma(battle, z, "black", ownId);
  if (k === "fortune") {
    for (const v of (battle.enemiesOf(z.teamId) as Entity[]).filter(e => e.alive)) {
      await applyContested(battle, z, v, bearerTurnControl("morph"), 1, FORTUNE565.morphTurns + (inOwnTurn(battle, v) ? 1 : 0), [],
        { skill: "福运达摩", ref: "CONTROL:morph" });
    }
  }
  return k;
}

// ───────────────────────── Soul Fire Calamity Cleansing ─────────────────────────

/** S3 costs min(3, onibi): never short, so no basic-attack fallback. */
function cost(battle: any, self: Entity, sk: any, base: number): number {
  // The AI passes the skill, execute passes its IR.
  if (!bettingActive() || (sk?.ir?.id ?? sk?.id) !== "565_03" || !isFortunegiver(self)) return base;
  const have = Number(battle?.teams?.[self.teamId]?.orbs?.current ?? 0);
  return Math.max(0, base) + Math.min(FORTUNE565.s3MaxOrbs, Math.max(0, have));
}

/** Onibi paid by the cast that just ended (its ORB_PAY row, read back to its SKILL_CAST). */
function paidThisCast(battle: any, z: Entity, name: string): number {
  const tr = battle.trace as any[];
  for (let i = tr.length - 1, n = 0; i >= 0 && n < 400; i--, n++) {
    const t = tr[i];
    if (t?.actor !== z.id) continue;
    if (t.t === "ORB_PAY" && t.skill === name) return Number(t.amount ?? 0);
    if (t.t === "SKILL_CAST" && t.skill === name) return 0;
  }
  return 0;
}

function grantGuards(battle: any, z: Entity): void {
  const def = guardDef();
  for (const a of alliesOf(battle, z)) {
    for (const st of [...a.statuses]) if (st.def.id === def.id && st.sourceId === z.id) a.expireStatus(st);
    a.addStatus(def, z.id, 1, FORTUNE565.guardTurns, [{ prop: "efr", value: FORTUNE565.guardRes, mode: "FIXED" }], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: z.id, dst: a.id, status: def.id, name: def.name, category: def.category, duration: FORTUNE565.guardTurns, known: true, skill: "魂火除厄" });
  }
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || !isFortunegiver(self)) return false;
  if (x?.id === "565_01") { await addFortune(battle, self, FORTUNE565.basicStacks, "达摩出击·L5"); return false; }
  if (x?.id !== "565_03") return false;
  const paid = paidThisCast(battle, self, x.name);
  await addFortune(battle, self, FORTUNE565.perOrbS3 * paid, "魂火除厄");
  grantGuards(battle, self);
  setNote(self, N_S3, 1);
  return true;
}

/** End of her casting turn: extra Playful Gacha (+3 onibi, L5) if she can act. */
async function onTurnEnd(battle: any, z: Entity, ctx: any): Promise<void> {
  if (ctx?.actor?.id !== z.id || noteValue(z, N_S3) === null) return;
  setNote(z, N_S3, null);
  if (!canAct(z)) {
    battle.trace.push({ t: "PASSIVE_SKIPPED", actor: z.id, skill: "童趣扭蛋", reason: "NOT_ACTIONABLE", clause: "魂火除厄·回合结束" });
    return;
  }
  await playGacha(battle, z, "魂火除厄·回合结束", z.id);   // still her own turn (the tracker closed at ACTION_END)
  gainOrbs(battle, z, z.teamId, FORTUNE565.extraOrbs, "童趣扭蛋·L5");
}

/** Guard: the first hit above 30% of the bearer's max HP is cut by 35% and consumes it (+30% bar). */
function onBeforeDamage(battle: any, ctx: any): void {
  const res = ctx?.result, t: Entity | undefined = ctx?.input?.target;
  if (!res || !t || res.ignoresModifiers || !(res.final > t.maxHp * FORTUNE565.guardThreshold)) return;
  const st = t.statuses.find(s => s.def.id === GUARD_ID);
  if (!st) return;
  res.final *= 1 - FORTUNE565.guardCut;
  t.expireStatus(st);
  battle.trace.push({ t: "DAMAGE_REDUCED", id: t.id, by: "福运·守", ratio: FORTUNE565.guardCut });
  battle.trace.push({ t: "STATUS_REMOVE", id: t.id, status: GUARD_ID, name: "福运·守", by: "CONSUME", skill: "福运·守" });
  shiftBar(battle, t, FORTUNE565.guardBar, "福运·守·L4");
}

/** Blue Daruma: its bearer's first resist ⇒ +30% bar (once per buff). */
const blueSpent = new WeakSet<object>();
function onResist(battle: any, ctx: any): void {
  const t: Entity | undefined = ctx?.target;
  if (!t?.alive) return;
  const st = t.statuses.find(s => s.def.id === DARUMA_ID.blue);
  if (!st || blueSpent.has(st)) return;
  blueSpent.add(st);
  shiftBar(battle, t, FORTUNE565.blueBar, "大吉达摩");
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isFortunegiver);
  if (!units.length) return out;
  fortuneDef(); guardDef(); for (const k of ["red", "white", "blue", "black"] as const) darumaDef(k);
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:565:guard", EV.BEFORE_DAMAGE, (ctx: any) => onBeforeDamage(battle, ctx));
  ensureGlobalHandler(battle, "betting:565:blue", EV.RESIST, (ctx: any) => onResist(battle, ctx));
  for (const z of units) {
    if (noteValue(z, N_EFR0) === null) setNote(z, N_EFR0, z.prop("efr"));
    registerOwnerHandler(battle, "betting:565:ally-onibi:" + z.id, z.id, EV.ORB_COST, async (ctx: any) => {
      if (ctx?.team !== z.teamId || ctx?.actor === z.id || !(Number(ctx?.amount) > 0) || performer(battle)?.id !== z.id) return;
      await addFortune(battle, z, Number(ctx.amount), "福运积存");
    }, "ALL", { passive: true });
    registerOwnerHandler(battle, "betting:565:s3-end:" + z.id, z.id, EV.TURN_END, (ctx: any) => onTurnEnd(battle, z, ctx), "SELF", { passive: false });
    registerOwnerHandler(battle, "betting:565:s3-reset:" + z.id, z.id, EV.TURN_START, (ctx: any) => {
      if (ctx?.actor?.id === z.id && (ctx?.type === TurnType.NORMAL || ctx?.type === TurnType.NEW_TURN)) setNote(z, N_S3, null);
    }, "SELF", { passive: false });
    out.push({ entityId: z.id, mechanic: "福运积存 ally onibi ⇒ Good Fortune (Effective Exclusively) · every 15 ⇒ Playful Gacha (red −30% taken / white +15% dealt −15% taken / blue +60% RES, resist ⇒ +30% bar; 9% Procession = all + 30% dealt; 1% Fortune = Procession + Morph all enemies; 75 ⇒ Fortune, clear) · basic L5 +2 · S3 min(3) onibi ×2 stacks, Guard (+30% RES, >30% HP hit −35%, +30% bar), turn end extra gacha +3 onibi" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "565_02": { note: "福运积存: '每消耗1点鬼火' is ally spending counted by betting-fortunegiver-zashiki.ts, not a +1 onibi gain", patch: { orb: { gain: 0, cost: -1 } } },
    "565_03": { note: "魂火除厄: the compiled 1-turn 福运 on every ally and the inert 福运·守 are removed; spend (min 3 onibi), stacks, Guard and the turn-end Playful Gacha run in betting-fortunegiver-zashiki.ts", patch: { statusRefConditionOnly: [0, 1] } },
  }),
  cost,
  afterCast,
  install,
};
