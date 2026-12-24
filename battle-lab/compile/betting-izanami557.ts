// compile/betting-izanami557.ts — 伊邪那美 (SSR 557, Global "Izanami") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 557_01..557_03 (+ upgrade lines), buffs 5571_1 凋零 (Wither) / 5572_1 毁灭 (Ruin),
// tips_2 基础概率 / tips_7 先机 / tips_11 唯一效果 / tips_116 沉沦 (Sinking) / tips_5573 恍惚 (Trance); data/kb/ai.json row 557
// (Ruin on our side → skill 3, no Ruin → skill 2, skill 2 on the highest-ATK ally); data/kb/duiyi.json ("skill 3 picks the
// highest-HP enemy"); vdlonmyoji hero data 557 (same text, awakened skill 2).
// Before this module the compiled IR: Annihilation 125% without its Wither; Ruin lasted 1 turn with no DEF effect at all
// (the AI recast skill 2 forever; its skill-3 row was misread and never matched) and no L2-L5 line; Dance of the Doomed World had both damage
// parts but an effect-less 1-turn Wither, no Sinking, no Trance, and hit the first enemy in line.
//   Annihilation (557_01) · 125% ATK (L5, compiled, kept) + 25% base chance of Wither for 1 turn.
//   Kiss of the Divine (557_02, 2 onibi) · Ruin on another ally (one per side, no turn limit): the bearer's damage ignores
//        100 DEF; each of its turn starts raises the level (max 5): own DEF -100 and (L4) +40 DEF ignored per level. On an
//        ally already in Ruin: it loses 50% of its max HP (never below 1) and the guard count restarts. While Izanami is on
//        the field a lethal hit leaves the bearer at 1 HP (once per bearer turn, 3 per application: kernel/ally-guard.ts,
//        compiled, kept). Izanami's own attacks use the bearer's current DEF ignore. L2/L3: a non-summon ally first left
//        at 1 HP gets SPD +50% and Crit DMG +50% for 2 turns (once per ally, 3 per battle). L5: free cast at battle start.
//   Dance of the Doomed World (557_03, 3 onibi) · 120% to every enemy, 25% base chance each of Wither for 2 turns (L3);
//        then 120% on the chosen enemy, which falls into Trance: it takes one extra turn right after the running one in which
//        it cannot act (turn start / end and its status durations count, bar untouched); its Sinking lasts 1 turn more.
//   Wither (5571_1) · DEF -100; at the end of the bearer's turn 120% of the applier's ATK as indirect damage. L2: when it
//        lands it applies Sinking for 1 turn (cannot act; L5: attacks by Izanami or a Ruin bearer in their own turn +10%).
//   AI · Ruin on our side → Dance of the Doomed World, no Ruin → Kiss of the Divine, not payable → basic attack (hand-written:
//        "我方存在毁灭buff" compiled into "Izanami herself has Ruin", never true). Skill 2 → highest-ATK ally (compiled, kept);
//        skill 3 → highest current HP enemy (target hook).
// Readings (unverified — listed in the coverage note):
//   · L2 "凋零命中时施加沉沦" has no "施放时" (L3 / L4 have it), so the basic attack's Wither also brings Sinking.
//   · Wither's 25% is contested by effect hit and effect RES although the mark is "通用"; it is not a debuff for immunity or
//     cleanse. Sinking has no written chance: the usual RES contest applies.
//   · Recasting on the bearer keeps the Ruin level. Izanami's borrowed DEF ignore includes the L4 part and covers her attacks
//     only (not the Wither damage). The bearer's covers normal and indirect damage, not conducted / true damage.
//   · "首次剩余1点生命" = any hit or HP loss that leaves the ally at 1 HP (Ruin or another undying effect, herself included);
//     a revive at 1 HP does not count. The three uses are counted per Izanami.
//   · With no other living ally skill 2 cannot be cast: she uses the basic attack (no KB row allows skill 3 without Ruin).
// Not modelled: L4 of skill 3 (monsters only); tips_11 for two Izanami on one side (only the one-Ruin-per-side limit).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import { grantExtraTurn } from "../kernel/extra-turn.ts";
import { resetAllyGuardCounts } from "../kernel/ally-guard.ts";
import { rollStatusContest, reportResist } from "../kernel/resist.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import { bettingActive, isSummonUnit, skillById, entityById, markDef, noteValue, setNote, registerOwnerHandler,
  ensureGlobalHandler, targetableFoes, applyContested, atkForTargeting, PERSIST, STATUS_TICK_TAG } from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const IZANAMI = Object.freeze({
  danceRatio: 120,
  witherChance: 0.25, basicWitherTurns: 1, danceWitherTurns: 2, witherDef: 100, witherTick: 1.2,
  sinkTurns: 1, tranceSinkTurns: 1, sinkBonus: 0.1,
  ruinIgnore: 100, ruinDefPerLevel: 100, ruinMaxLevel: 5, ruinIgnorePerLevel: 40, ruinIgnoreExtraCap: 200,
  recastLoss: 0.5,
  brinkSpd: 0.5, brinkCrid: 0.5, brinkTurns: 2, brinkMax: 3,
});
export const WITHER_ID = "5571_1", RUIN_ID = "5572_1", SINK_ID = "sink";
export const BRINK_ID = "betting:557:brink", TRANCE_ID = "betting:557:trance";
const TICK_TAG = STATUS_TICK_TAG + "凋零";
const DEF_CONSTANT = 300;   // kernel/damage.ts defenseMultiplier = 300 / (300 + def)
const N_BRINK_USED = "557:brinkUsed:", N_BRINK_COUNT = "557:brinkCount:", N_TRANCE = "557:trance:";
const LAST_PRIORITY = -100;  // DEATH_PREVENTION, higher runs first: after every effect that may keep the target alive

export const witherDef = () => markDef({ id: WITHER_ID, name: "凋零", category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  desc: "【通用、印记】防御降低100点，回合结束时受到施加者攻击120%间接伤害。(betting: 按携带者回合计)" }, StatusBook);
export const ruinDef = () => markDef({ id: RUIN_ID, name: "毁灭", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "【增益、印记】造成伤害时无视100点防御；自身每回合开始时毁灭等级上升，每上升1级防御降低100点并额外无视40点防御，至多上升5级。我方场上至多存在1个此效果。" }, StatusBook);
const brinkDef = () => markDef({ id: BRINK_ID, name: "神赐之吻·濒死", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  desc: "首次剩余1点生命：速度提升50%，暴击伤害提升50%，持续2回合。" }, StatusBook);
const tranceDef = () => markDef({ id: TRANCE_ID, name: "恍惚", category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  preventsAction: true, desc: "立即获得1个无法动作的回合，不改变其原行动条位置。" }, StatusBook);

export const isIzanami = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "557_02") && !!skillById(e, "557_03");
const realTurn = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";
const ruinOf = (e: Entity): any => e.statuses.find(s => s.def.id === RUIN_ID) ?? null;
const otherAllies = (battle: any, z: Entity): Entity[] =>
  (battle.teams[z.teamId].aliveMembers() as Entity[]).filter(m => m.id !== z.id && !isSummonUnit(m));
const highest = (list: Entity[], value: (e: Entity) => number): Entity | null =>
  list.reduce<Entity | null>((best, e) => (best === null || value(e) > value(best) ? e : best), null);

// ───────────────────────── Ruin ─────────────────────────

/** Ruin level (0..5), read back from the DEF effect so that it is saved with the status itself. */
export function ruinLevel(e: Entity): number {
  const eff = ruinOf(e)?.effects.find((x: any) => x.prop === "def");
  return eff ? Math.round(-eff.value / IZANAMI.ruinDefPerLevel) : 0;
}

/** DEF ignored through Ruin: 100, +40 per level (at most +200). 0 without Ruin. */
export function ruinIgnoreOf(e: Entity): number {
  if (!ruinOf(e)) return 0;
  return IZANAMI.ruinIgnore + Math.min(IZANAMI.ruinIgnoreExtraCap, IZANAMI.ruinIgnorePerLevel * ruinLevel(e));
}

/** Turn start of the bearer: +1 level. Written on the status directly: addStatus would restart the guard count. */
function raiseRuin(battle: any, e: Entity): void {
  const st = ruinOf(e), level = ruinLevel(e);
  if (!st || level >= IZANAMI.ruinMaxLevel) return;
  const tag = st.tag + ":0", next = level + 1;
  const effect = { prop: "def", value: -IZANAMI.ruinDefPerLevel * next, mode: "FIXED" as const };
  st.effects = [{ ...effect, tag }];
  e.effects = [...e.effects.filter(x => x.source !== tag), { ...effect, source: tag }];
  battle.trace.push({ t: "STACKS_GAINED", id: e.id, name: "毁灭", stacks: next, skill: "神赐之吻", reason: "OWN_TURN_START" });
}

function kiss(battle: any, z: Entity, dst: Entity, skill: string): void {
  if (ruinOf(dst)) {
    if (resetAllyGuardCounts(dst, RUIN_ID) > 0) battle.trace.push({ t: "ALLY_GUARD_RESET", target: dst.id, status: RUIN_ID, reason: "STATUS_REAPPLY" });
    const loss = Math.min(dst.maxHp * IZANAMI.recastLoss, dst.hp - 1);
    if (loss > 0) battle.lose(dst, loss);
    return;
  }
  for (const m of battle.teams[z.teamId].members as Entity[]) {
    const old = ruinOf(m);
    if (old && m.expireStatus(old)) battle.trace.push({ t: "STATUS_EXPIRE", id: m.id, status: RUIN_ID, reason: "ONE_PER_SIDE" });
  }
  const def = ruinDef();
  const a = dst.addStatus(def, z.id, 1, PERSIST, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: z.id, dst: dst.id, status: RUIN_ID, name: def.name, category: def.category, duration: PERSIST, ref: RUIN_ID, known: true, tag: a.tag, skill });
}

/** L5 Upper Hand: a free Kiss of the Divine on the highest-ATK ally shikigami. */
function openingKiss(battle: any, z: Entity): void {
  const dst = highest(otherAllies(battle, z), atkForTargeting);
  if (!dst) return;
  battle.trace.push({ t: "SUBCAST", actor: z.id, ref: "557_02", skill: "神赐之吻", target: dst.id, clause: "先机：对攻击最高的友方式神无消耗施放『神赐之吻』" });
  kiss(battle, z, dst, "神赐之吻·先机");
}

// ───────────────────────── Wither / Sinking / Trance ─────────────────────────

/** Sinking for 1 of the bearer's turns (+1 when it lands inside the bearer's own turn). */
const sink = (battle: any, z: Entity, v: Entity, skill: string): Promise<boolean> =>
  applyContested(battle, z, v, bearerTurnControl(SINK_ID), null, IZANAMI.sinkTurns + (inOwnTurn(battle, v) ? 1 : 0), [], { skill, ref: "tips_116" });

/** 25% base chance of Wither, then (L2) Sinking when it lands. */
async function wither(battle: any, z: Entity, v: Entity, turns: number, skill: string): Promise<void> {
  if (!v.alive || !z.alive) return;
  const def = witherDef(), p = IZANAMI.witherChance, key = WITHER_ID + ":" + skill + ":" + v.id;
  // The mark is "general", so the shared path would not contest it: roll it like a debuff.
  const contest = rollStatusContest(battle, z, v, { ...def, category: StatusCategory.DEBUFF_MARK }, p, "status_prob:" + key, "resist:" + key);
  if (contest.outcome === "MISS") {
    battle.trace.push({ t: "STATUS_MISS", src: z.id, dst: v.id, status: def.id, name: def.name, probability: p, skill, ref: WITHER_ID });
    return;
  }
  if (contest.outcome === "RESIST") {
    await reportResist(battle, z, v, def, contest, { probability: p, duration: turns, ref: WITHER_ID, skill });
    return;
  }
  // A refresh keeps the single DEF -100 (addStatus appends the effects it receives).
  const has = v.statuses.some(s => s.def.id === WITHER_ID && s.sourceId === z.id);
  const a = v.addStatus(def, z.id, 1, turns, has ? [] : [{ prop: "def", value: -IZANAMI.witherDef, mode: "FIXED" }], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: z.id, dst: v.id, status: def.id, name: def.name, category: def.category, duration: turns, ref: WITHER_ID, known: true, tag: a.tag, skill });
  await sink(battle, z, v, skill);
}

/** End of the bearer's turn: 120% of each applier's ATK as indirect damage. */
async function tickWither(battle: any, v: Entity): Promise<void> {
  for (const st of v.statuses.filter(s => s.def.id === WITHER_ID)) {
    const src = entityById(battle, st.sourceId);
    if (!src || !v.alive) continue;
    await dealDamage(battle, { source: src, target: v, base: src.prop("atk") * IZANAMI.witherTick, rate: 1, type: DamageType.INDIRECT, skillTag: TICK_TAG });
  }
}

/** Trance: Sinking +1 turn, then an extra turn (played right after the running one) in which the target cannot act. */
function trance(battle: any, z: Entity, v: Entity, skill: string): void {
  const st = v.statuses.find(s => s.def.id === SINK_ID);
  if (st) st.remaining += IZANAMI.tranceSinkTurns;
  setNote(v, N_TRANCE, z.id);
  battle.trace.push({ t: "PASSIVE_PROC", actor: z.id, skill, target: v.id, effect: "恍惚：立即获得1个无法动作的回合" + (st ? "，沉沦+1回合" : "") });
  grantExtraTurn(battle, v, "恍惚");
}

/** Start of the extra turn granted by Trance: the bearer cannot act in it (gone at that turn's end). */
function enterTrance(battle: any, v: Entity): void {
  const src = noteValue(v, N_TRANCE);
  if (src === null) return;
  setNote(v, N_TRANCE, null);
  const def = tranceDef();
  const a = v.addStatus(def, Number(src), 1, 1, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: Number(src), dst: v.id, status: TRANCE_ID, name: def.name, category: def.category, duration: 1, ref: "tips_5573", known: true, tag: a.tag, skill: "灭世之舞" });
}

// ───────────────────────── casts ─────────────────────────

const strike = (battle: any, z: Entity, v: Entity, ratio: number) =>
  battle.damage(z, v, z.prop("atk") * ratio, DamageType.NORMAL, 1, null);

function dance(x: any): Hook {
  const name = x.name ?? "灭世之舞";
  return {
    kind: "IZANAMI557_DANCE",
    run: async (battle, z, hurt, primary) => {
      const ratio = IZANAMI.danceRatio / 100;
      const foes = targetableFoes(battle, z);
      const main = primary?.alive && primary.teamId !== z.teamId ? primary : foes[0];
      if (!main) return;
      const order = [main, ...foes.filter(v => v.id !== main.id)];
      hurt.push(...order.filter(v => !hurt.includes(v)));
      // HIT ids "<name>#<segment>.<hit>": other kits read the segment to tell the all-enemy part from the single hit.
      await battle.withinResolution({ id: "HIT:" + name + "#1.1", type: "HIT" }, async () => {
        for (const v of order) if (v.alive && z.alive) await strike(battle, z, v, ratio);
      });
      for (const v of order) await wither(battle, z, v, IZANAMI.danceWitherTurns, name);
      if (!main.alive || !z.alive) return;
      await battle.withinResolution({ id: "HIT:" + name + "#2.1", type: "HIT" }, () => strike(battle, z, main, ratio));
      if (main.alive) trance(battle, z, main, name);
    },
  };
}

function damageHook(x: any): Hook | null {
  return bettingActive() && x?.id === "557_03" ? dance(x) : null;
}

async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || !isIzanami(self)) return false;
  if (x?.id === "557_01") {
    if (target?.alive && target.teamId !== self.teamId) await wither(battle, self, target, IZANAMI.basicWitherTurns, x.name ?? "湮灭");
    return true;
  }
  if (x?.id !== "557_02") return false;
  const allies = otherAllies(battle, self);
  const dst = allies.find(m => m.id === target?.id) ?? highest(allies, atkForTargeting);
  if (dst) kiss(battle, self, dst, x.name ?? "神赐之吻");
  return true;
}

// ───────────────────────── damage rules ─────────────────────────

/** DEF ignored by this damage: the bearer's own Ruin, or (Izanami's attacks) the Ruin of a living ally. */
function ignoredDef(battle: any, src: Entity, type: string): number {
  if (type !== DamageType.NORMAL && type !== DamageType.INDIRECT) return 0;
  const own = ruinIgnoreOf(src);
  if (type !== DamageType.NORMAL || !isIzanami(src)) return own;
  return (battle.teams[src.teamId].members as Entity[]).reduce((max, m) => (m.alive ? Math.max(max, ruinIgnoreOf(m)) : max), own);
}

function onBeforeDamage(battle: any, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!bettingActive() || !src || !dst || !res || src.teamId === dst.teamId) return;
  const ignore = ignoredDef(battle, src, res.type), old = Number(res.defenseMultiplier);
  if (ignore > 0 && old > 0 && old < 1) {
    // Start from the DEF still counted, so that it adds up with another "ignores DEF" effect.
    const counted = DEF_CONSTANT / old - DEF_CONSTANT;
    const next = DEF_CONSTANT / (DEF_CONSTANT + Math.max(0, counted - ignore));
    res.final *= next / old;
    res.defenseMultiplier = next;
  }
  if (res.type === DamageType.NORMAL && dst.hasStatus(SINK_ID) && inOwnTurn(battle, src) && (isIzanami(src) || ruinOf(src))) {
    res.final *= 1 + IZANAMI.sinkBonus;
  }
}

/** L2 / L3: an ally first left at 1 HP: SPD +50%, Crit DMG +50% for 2 of its turns. */
function brink(battle: any, z: Entity, m: Entity | undefined, hp: number | undefined): void {
  if (!bettingActive() || !m?.alive || !z.alive || m.teamId !== z.teamId || isSummonUnit(m)) return;
  if (!(Number(hp) > 0 && Number(hp) <= 1)) return;
  const key = N_BRINK_USED + z.id + ":", used = Number(noteValue(z, N_BRINK_COUNT) ?? 0);
  if (noteValue(m, key) !== null || used >= IZANAMI.brinkMax) return;
  setNote(m, key, 1);
  setNote(z, N_BRINK_COUNT, used + 1);
  const def = brinkDef(), turns = IZANAMI.brinkTurns + (inOwnTurn(battle, m) ? 1 : 0);
  const a = m.addStatus(def, z.id, 1, turns, [
    { prop: "spd", value: IZANAMI.brinkSpd, mode: "ADD_RATE" }, { prop: "crid", value: IZANAMI.brinkCrid, mode: "FIXED" }], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: z.id, dst: m.id, status: BRINK_ID, name: def.name, category: def.category, duration: turns, ref: "557_02", known: true, tag: a.tag, skill: "神赐之吻" });
}

// ───────────────────────── AI ─────────────────────────

/** KB rows: Ruin on our side → skill 3; no Ruin → skill 2 (needs another living ally); else the basic attack. */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isIzanami(self)) return null;
  const orbs = battle.teams[self.teamId].orbs;
  const can = (sk: any): boolean => !!sk && (!(costOf(sk) > 0) || orbs.canPay(costOf(sk)));
  const basic = skillById(self, "557_01"), kissSk = skillById(self, "557_02"), danceSk = skillById(self, "557_03");
  const allies = otherAllies(battle, self);
  const hasRuin = allies.some(m => ruinOf(m));
  if (hasRuin && can(danceSk)) return { skill: danceSk, rule: "伊邪那美: 我方存在毁灭 → 灭世之舞 (KB AI)" };
  if (!hasRuin && allies.length && can(kissSk)) return { skill: kissSk, rule: "伊邪那美: 我方无毁灭 → 神赐之吻 (KB AI)" };
  return basic ? { skill: basic, rule: "伊邪那美: 鬼火不足或无可用目标 → 湮灭" } : null;
}

function target(_self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "557_03") return null;
  const t = highest(cands.filter(v => v.alive), v => v.hp);
  return t ? { target: t, rule: "伊邪那美: 三技能选择生命值最高敌方 (duiyi)" } : null;
}

// ───────────────────────── install ─────────────────────────

function installFor(battle: any, z: Entity): void {
  const own = { passive: false };   // every rule comes from active skills: passive seals do not stop them
  registerOwnerHandler(battle, "betting:557:senki:" + z.id, z.id, EV.BATTLE_START, () => openingKiss(battle, z), "SELF", own);
  registerOwnerHandler(battle, "betting:557:brink-loss:" + z.id, z.id, EV.HP_LOSS, (ctx: any) => brink(battle, z, ctx?.target, ctx?.hpAfter), "ALL", own);
  registerOwnerHandler(battle, "betting:557:brink-hit:" + z.id, z.id, EV.AFTER_DAMAGE,
    (ctx: any) => brink(battle, z, ctx?.input?.target, ctx?.input?.target?.hp), "ALL", own);
  const id = "betting:557:brink-lethal:" + z.id;
  if (battle.bus.hasHandler(id)) return;
  battle.bus.register({ id, ownerId: z.id, code: EV.DEATH_PREVENTION, range: "ALL", priority: LAST_PRIORITY, passive: false,
    fn: async (ctx: any) => { if (ctx?.prevented) brink(battle, z, ctx?.target, ctx?.target?.hp); } });
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isIzanami);
  if (!units.length) return [];
  witherDef(); ruinDef(); brinkDef(); tranceDef();
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:557:turn-start", EV.TURN_START, (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (!a?.alive || !realTurn(ctx)) return;
    if (ctx.type === "NEW_TURN") enterTrance(battle, a);
    raiseRuin(battle, a);
  });
  ensureGlobalHandler(battle, "betting:557:turn-end", EV.TURN_END, async (ctx: any) => {
    if (ctx?.actor?.alive && realTurn(ctx)) await tickWither(battle, ctx.actor);
  });
  ensureGlobalHandler(battle, "betting:557:damage", EV.BEFORE_DAMAGE, (ctx: any) => onBeforeDamage(battle, ctx));
  for (const z of units) installFor(battle, z);
  return units.map(z => ({ entityId: z.id, mechanic: "湮灭 25% Wither · 神赐之吻 Ruin (ignore 100 DEF +40/level, DEF -100/level, max 5; 1-HP guard; recast -50% max HP; first 1 HP ⇒ SPD / Crit DMG +50% 2 turns; free at battle start) · 灭世之舞 120% all + Wither 2 turns + Sinking, 120% + Trance on the highest-HP enemy" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "557_02": { note: "神赐之吻: Ruin (no turn limit, levels, DEF rules, recast HP loss) is applied by betting-izanami557.ts; every compiled Ruin slot is condition-only (the compiled 1-HP guard stays)", patch: { hits: 1, statusRefConditionOnly: [0, 1, 2, 3] } },
    "557_03": { note: "灭世之舞: damage, Wither (2 bearer turns, DEF -100, turn-end damage), Sinking and Trance run in betting-izanami557.ts (compiled effect-less 1-turn Wither removed)", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  target,
  install,
};
