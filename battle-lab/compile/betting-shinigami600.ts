// compile/betting-shinigami600.ts — 市加美 (SSR 600, Global "Shinigami") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 600_01..03 (+ upgrade lines), buffs 6003_1 花祓 / 6004_1 邪执 / 6006_1 幻花, glossary 11 唯一效果 /
// 6005 虚妄迷障, data/kb/en-text.json, data/kb/ai.json row 600; vdlonmyoji hero 600 (awakened 600_02: +100 SPD for 2 turns, absent
// from the KB). November 2026 rework (guidemyoji.com test-server notes 2026-11-03 and 2026-11-10, wiki.biligame.com page of
// 2026-12-26), newer than all of those and followed here: the cast of 爱见舍离 also puts 邪执 on the chosen enemy and gives 1 幻花,
// 先机 gives 3 花祓 (was 2), 邪执 cuts the damage dealt by 35%.
// Before this module 花祓 / 邪执 / 幻花 were empty statuses put on units by the casts; no blades, no Haze, no unlock; 寂灭现前 hit one
// enemy for 339% from the first turn; no level line of 600_02 / 600_03 worked.
//   是身如幻 (600_01) · 120% ATK (L5, compiled), +1 花祓 (L5).
//   爱见舍离 (600_02, 0 onibi, unique effect: one per side) · from the battle start 垂悯之刃: +60% effect RES, +450 DEF (L2), and 3 花祓
//        (L5 先机). 5 幻花 unlock 断罪之刃: also +50% crit, attacks ignore 350 DEF (L4). An enemy shikigami acting outside its own turn:
//        1 花祓 is used (+1 幻花) and it gets 邪执. Cast: 邪执 on the target (one enemy at a time), +3 花祓 (L3), +1 幻花, +100 SPD 2 turns.
//   邪执 · -35% damage dealt; gone after the bearer's action; if that action is a 妖术 the bearer enters 虚妄迷障 for 2 turns.
//   虚妄迷障 · -85% damage dealt, skills cost 3 more onibi.
//   寂灭现前 (600_03, 3 onibi; 2 before the unlock, L2) · +2 幻花; allies +30% effect RES for 2 turns, the 3 allies with the lowest HP are
//        healed for 130% initial ATK; with 断罪之刃 also attacks the target and the 2 enemies with the lowest HP, 339% each, in turn
//        (369% in 虚妄迷障, L3; 100 more DEF ignored there, L5); +1 花祓 (L4).
//   AI (KB row, hand-written) · 爱见舍离 while its SPD buff is missing, else 寂灭现前, onibi-short 是身如幻 (KB target: below 20% HP first).
// Readings (unverified):
//   · "额外" = 断罪之刃 is added to 垂悯之刃: RES, DEF, allied RES and healing stay after the unlock.
//   · 寂灭现前 gains its 幻花 first: a cast that reaches 5 unlocks and attacks at once, at the onibi cost of before.
//   · The target is hit once even when it is among the lowest: the 2 others are the lowest of the rest. "生命最低" = lowest HP ratio.
//   · "伤害系数提升30%" = +30 percentage points (339% → 369%), as in the other kits.
//   · The 妖术 is judged when it ends: its own damage has only the -35%. 妖术 = any skill cast (free ones too), not a basic attack;
//     a cast that fell back to the basic attack for lack of onibi does not count.
//   · 花祓 is used per out-of-turn action (counter, assist, free cast), also for an enemy already in 邪执; controlled units do not act.
//   · 邪执 and 虚妄迷障 are placed without a contest and cannot be dispelled; "自身不受此效果影响": no Shinigami can be trapped.
//   · Allied RES and SPD buffs can be dispelled; heals do not crit (compiled rule).
//   · The rules of 爱见舍离 belong to an active skill: sealing passives does not stop them.
//   · A second copy on the side has no blade: 爱见舍离 is off and 寂灭现前 gives stacks only, so it only uses 是身如幻.
// Not modelled: "optimized auto AI target logic" of 寂灭现前 (November 2026, no detail published).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import type { StatusDef } from "../kernel/status.ts";
import { isActionPrevented, StatusBook } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, ensureGlobalHandler, isSummonUnit, isVictim, markDef, noteValue, PERSIST, registerOwnerHandler, setNote,
  setStackedStatus, skillById, stacksOn, targetableFoes,
} from "./betting-shared.ts";
import { currentSkillOf, inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { countedDef, registerPierce, setCountedDef } from "./betting-pierce.ts";
import { castRecordOf } from "./cast-record.ts";

export const SHINIGAMI = Object.freeze({
  cap: 5, startPurge: 3, castPurge: 3, castPhantom: 1, basicPurge: 1, ultPhantom: 2, ultPurge: 1,
  res: 0.6, def: 450, crit: 0.5, pierce: 350, hazePierce: 100, spd: 100, spdTurns: 2,
  allyRes: 0.3, allyResTurns: 2, healTargets: 3, heal: 1.3, extraTargets: 2, ratio: 3.39, hazeRatio: 0.3,
  trapCut: 0.35, hazeCut: 0.85, hazeCost: 3, hazeTurns: 2, lockedDiscount: 1,
});
export const PURGE_ID = "bet:6003_1", TRAP_ID = "bet:6004_1", PHANTOM_ID = "bet:6006_1", HAZE_ID = "bet:6005";
export const MERCY_ID = "bet:600_mercy", JUDGE_ID = "bet:600_judge", HASTE_ID = "bet:600_spd", GRACE_ID = "bet:600_res";
const BASIC = "600_01", BLADES = "600_02", ULT = "600_03";
const PURGE = "花祓", TRAP = "邪执", PHANTOM = "幻花", HAZE = "虚妄迷障", MERCY = "垂悯之刃", JUDGE = "断罪之刃";
/** Enemy that carries the 邪执 placed by the last cast. */
const N_CAST = "600:cast=";

const MARK = StatusCategory.COMMON_MARK, BUFF = StatusCategory.BUFF_STATE;
const def = (id: string, name: string, desc: string, o: Partial<StatusDef> = {}): StatusDef =>
  markDef({ id, name, category: MARK, desc, ...o }, StatusBook);
const purgeDef = () => def(PURGE_ID, PURGE, "【通用、印记】至多5层。每消耗1层，获得1层幻花。");
const phantomDef = () => def(PHANTOM_ID, PHANTOM, "【通用、印记】至多5层。累计5层，市加美解锁断罪之刃。");
const trapDef = () => def(TRAP_ID, TRAP, "【通用、状态】行动后消失。造成伤害减少35%，若携带者施放妖术，则进入虚妄迷障，持续2回合。");
const hazeDef = () => def(HAZE_ID, HAZE, "造成的伤害减少85%，技能鬼火消耗增加3点。", { durationPolicy: "TARGET_TURN" });
const mercyDef = () => def(MERCY_ID, MERCY, "获得60%效果抵抗和450点防御。");
const judgeDef = () => def(JUDGE_ID, JUDGE, "获得50%暴击，攻击无视350点防御。");
const hasteDef = () => def(HASTE_ID, "爱见舍离·加速", "速度提升100点，持续2个回合。", { category: BUFF, durationPolicy: "TARGET_TURN", dispellable: true, removable: true });
const graceDef = () => def(GRACE_ID, "寂灭现前·效果抵抗", "提升30%效果抵抗，持续2个回合。", { category: BUFF, durationPolicy: "TARGET_TURN", dispellable: true, removable: true });

export const isShinigami = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, BLADES) && !!skillById(e, ULT);
export const purge = (e: Entity): number => stacksOn(e, PURGE_ID, e.id);
export const phantom = (e: Entity): number => stacksOn(e, PHANTOM_ID, e.id);
export const isJudging = (e: Entity): boolean => e.hasStatus(JUDGE_ID);
/** Unique effect: only the first copy of a side holds the blades. */
const isLead = (battle: any, e: Entity): boolean => (battle.teams[e.teamId].members as Entity[]).find(isShinigami)?.id === e.id;
const irOf = (sk: any): any => sk?.ir ?? sk;

function traceStatus(battle: any, src: Entity, dst: Entity, d: StatusDef, duration: number, skill: string, reason: string): void {
  battle.trace.push({ t: "STATUS_APPLY", src: src.id, dst: dst.id, status: d.id, name: d.name, category: d.category, duration, ref: d.id, known: true, tag: null, skill, reason });
}

// ───────────────────────── 花祓, 幻花, blades ─────────────────────────

function addPhantom(battle: any, e: Entity, n: number, reason: string): void {
  const from = phantom(e), to = setStackedStatus(e, phantomDef(), from + n, SHINIGAMI.cap, e.id, []);
  if (to !== from) battle.trace.push({ t: "STACKS", id: e.id, status: PHANTOM_ID, name: PHANTOM, stacks: to, reason });
  if (to < SHINIGAMI.cap || isJudging(e) || !e.hasStatus(MERCY_ID)) return;
  e.addStatus(judgeDef(), e.id, 1, PERSIST, [{ prop: "cri", value: SHINIGAMI.crit, mode: "FIXED" }], 1);
  traceStatus(battle, e, e, judgeDef(), PERSIST, "爱见舍离", "累计5层幻花：解锁断罪之刃");
}

function addPurge(battle: any, e: Entity, n: number, reason: string): void {
  const from = purge(e), to = setStackedStatus(e, purgeDef(), from + n, SHINIGAMI.cap, e.id, []);
  if (to !== from) battle.trace.push({ t: "STACKS", id: e.id, status: PURGE_ID, name: PURGE, stacks: to, reason });
}

function onBattleStart(battle: any, e: Entity): void {
  if (e.hasStatus(MERCY_ID)) return;
  e.addStatus(mercyDef(), e.id, 1, PERSIST, [
    { prop: "efr", value: SHINIGAMI.res, mode: "FIXED" }, { prop: "def", value: SHINIGAMI.def, mode: "FIXED" },
  ], 1);
  traceStatus(battle, e, e, mercyDef(), PERSIST, "爱见舍离", "战斗开始时，持垂悯之刃");
  addPurge(battle, e, SHINIGAMI.startPurge, "先机");
}

// ───────────────────────── 邪执, 虚妄迷障 ─────────────────────────

function trap(battle: any, e: Entity, v: Entity, reason: string): boolean {
  if (!v.alive || v.teamId === e.teamId || isShinigami(v)) return false;
  setStackedStatus(v, trapDef(), 1, 1, e.id, []);
  traceStatus(battle, e, v, trapDef(), PERSIST, "爱见舍离", reason);
  return true;
}

function release(battle: any, v: Entity, from: Entity | null): void {
  for (const st of v.statuses.filter(s => s.def.id === TRAP_ID && (!from || s.sourceId === from.id))) {
    v.expireStatus(st);
    battle.trace.push({ t: "STATUS_EXPIRE", id: v.id, status: TRAP_ID, name: TRAP });
  }
}

/** "敌方式神回合外行动时，消耗1层花祓，将其困入邪执" (asked when the action is chosen, before it resolves). */
function onEnemyAction(battle: any, e: Entity, actor: Entity | undefined): void {
  if (!actor?.alive || actor.teamId === e.teamId || isSummonUnit(actor) || isShinigami(actor)) return;
  if (inOwnTurn(battle, actor) || purge(e) === 0 || isActionPrevented(actor.statusDefs())) return;
  addPurge(battle, e, -1, "敌方回合外行动");
  addPhantom(battle, e, 1, "消耗花祓");
  trap(battle, e, actor, "回合外行动");
}

const isJutsuId = (id: unknown): boolean => /^\d+_\d+$/.test(String(id ?? "")) && !String(id).endsWith("_01");

/** An 邪执 bearer finished a skill: 虚妄迷障 for 2 of its turns (the running own turn is not counted). */
function onSkillEnd(battle: any, ctx: any): void {
  const v: Entity | undefined = ctx?.actor, sk = ctx?.skill;
  if (!v?.alive || !(Number(sk?.cost) >= 0) || !isJutsuId(irOf(sk)?.id) || castRecordOf(v, sk.name)?.fellBack) return;
  const mark = v.statuses.find(s => s.def.id === TRAP_ID);
  if (!mark) return;
  const turns = SHINIGAMI.hazeTurns + (inOwnTurn(battle, v) ? 1 : 0);
  setStackedStatus(v, hazeDef(), 1, 1, mark.sourceId, [], turns);
  battle.trace.push({ t: "STATUS_APPLY", src: mark.sourceId, dst: v.id, status: HAZE_ID, name: HAZE, category: MARK, duration: SHINIGAMI.hazeTurns, ref: "6005", known: true, tag: null, skill: TRAP });
}

function cutDamage(ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, res = ctx?.result;
  if (!src || !res || res.type === DamageType.FIXED || res.type === DamageType.FORM_DESTROY) return;
  if (src.hasStatus(TRAP_ID)) res.final *= 1 - SHINIGAMI.trapCut;
  if (src.hasStatus(HAZE_ID)) res.final *= 1 - SHINIGAMI.hazeCut;
}

/** L4: every attack ignores 350 DEF with 断罪之刃; L5 of 寂灭现前: 100 more against 虚妄迷障. */
function pierce(battle: any, ctx: any): void {
  const e: Entity | undefined = ctx?.input?.source, v: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!e || !v || !res || res.type !== DamageType.NORMAL || !isShinigami(e) || !isJudging(e) || !isVictim(e, v)) return;
  const skill = currentSkillOf(battle, e);
  if (!skill || !(Number(res.defenseMultiplier) > 0)) return;
  const extra = irOf(skill)?.id === ULT && v.hasStatus(HAZE_ID) ? SHINIGAMI.hazePierce : 0;
  setCountedDef(ctx, countedDef(res) - SHINIGAMI.pierce - extra);
}

// ───────────────────────── skills ─────────────────────────

const byHpRatio = (a: Entity, b: Entity): number => a.hp / a.maxHp - b.hp / b.maxHp;

async function mercy(battle: any, e: Entity, skill: string): Promise<void> {
  const allies = battle.teams[e.teamId].aliveMembers() as Entity[];
  for (const a of allies) {
    const turns = SHINIGAMI.allyResTurns + (inOwnTurn(battle, a) ? 1 : 0);
    setStackedStatus(a, graceDef(), 1, 1, e.id, [{ prop: "efr", value: SHINIGAMI.allyRes, mode: "FIXED" }], turns);
    traceStatus(battle, e, a, graceDef(), SHINIGAMI.allyResTurns, skill, "持垂悯之刃");
  }
  const lowest = [...allies].sort(byHpRatio).slice(0, SHINIGAMI.healTargets);
  for (const a of lowest) if (a.alive) await battle.heal(e, a, Number(e.base.atk) * SHINIGAMI.heal, { crit: false });
}

async function judge(battle: any, e: Entity, skill: string, hurt: Entity[], primary?: Entity): Promise<void> {
  const foes = targetableFoes(battle, e);
  const main = primary?.alive && isVictim(e, primary) ? primary : foes[0];
  if (!main) return;
  const rest = foes.filter(v => v.id !== main.id).sort(byHpRatio).slice(0, SHINIGAMI.extraTargets);
  for (const [i, v] of [main, ...rest].entries()) {
    if (!v.alive || !e.alive) continue;
    hurt.push(v);
    const ratio = SHINIGAMI.ratio + (v.hasStatus(HAZE_ID) ? SHINIGAMI.hazeRatio : 0);
    await battle.withinResolution({ id: `HIT:${skill}#1.${i + 1}`, type: "HIT" }, () => battle.damage(e, v, e.prop("atk") * ratio, DamageType.NORMAL, 1, null));
  }
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== ULT) return null;
  return {
    kind: "SHINIGAMI600_STILLNESS",
    run: async (battle, e, hurt, primary) => {
      addPhantom(battle, e, SHINIGAMI.ultPhantom, x.name);
      if (e.hasStatus(MERCY_ID)) await mercy(battle, e, x.name);
      if (isJudging(e)) await judge(battle, e, x.name, hurt, primary);
    },
  };
}

function castBlades(battle: any, e: Entity, target: Entity | undefined): void {
  const before = Number(noteValue(e, N_CAST) ?? -1);
  if (target && target.id !== before) {
    const old = (battle.allEntities() as Entity[]).find(v => v.id === before);
    if (old) release(battle, old, e);
  }
  if (target && trap(battle, e, target, "施放")) setNote(e, N_CAST, target.id);
  addPurge(battle, e, SHINIGAMI.castPurge, "施放");
  addPhantom(battle, e, SHINIGAMI.castPhantom, "施放");
  const turns = SHINIGAMI.spdTurns + (inOwnTurn(battle, e) ? 1 : 0);
  setStackedStatus(e, hasteDef(), 1, 1, e.id, [{ prop: "spd", value: SHINIGAMI.spd, mode: "FIXED" }], turns);
  traceStatus(battle, e, e, hasteDef(), SHINIGAMI.spdTurns, "爱见舍离", "施放");
}

function afterCast(battle: any, e: Entity, x: any, target?: Entity): boolean {
  if (!bettingActive() || ![BASIC, BLADES, ULT].includes(x?.id) || !isShinigami(e)) return false;
  if (x.id === BASIC) addPurge(battle, e, SHINIGAMI.basicPurge, x.name);
  else if (x.id === ULT) addPurge(battle, e, SHINIGAMI.ultPurge, x.name);
  else if (isLead(battle, e)) castBlades(battle, e, target);
  return true;
}

/** L2 discount of 寂灭现前; 虚妄迷障 on any unit: +3 onibi on each of its skills. */
function cost(_battle: any, self: Entity, sk: any, base: number): number {
  if (!bettingActive() || !(base >= 0)) return base;
  const id = irOf(sk)?.id;
  const own = id === ULT && isShinigami(self) && !isJudging(self) ? Math.max(0, base - SHINIGAMI.lockedDiscount) : base;
  return isJutsuId(id) && self.hasStatus(HAZE_ID) ? own + SHINIGAMI.hazeCost : own;
}

// ───────────────────────── AI ─────────────────────────

const gate: BettingKit["gate"] = (battle, e, sk) =>
  bettingActive() && irOf(sk)?.id === BLADES && isShinigami(e) && !isLead(battle, e) ? "UNIQUE_EFFECT" : null;

const ruleSkill: BettingKit["ruleSkill"] = (battle, e, costOf) => {
  if (!bettingActive() || !isShinigami(e)) return null;
  const canPay = (sk: any): boolean => { const c = costOf(sk); return !(c > 0) || battle.teams[e.teamId].orbs.canPay(c); };
  const basic = { skill: skillById(e, BASIC), rule: "市加美: 鬼火不足 → 是身如幻" };
  if (!isLead(battle, e)) return basic;
  const blades = skillById(e, BLADES), ult = skillById(e, ULT);
  if (!e.hasStatus(HASTE_ID) && canPay(blades)) return { skill: blades, rule: "市加美: 自身无爱见舍离的加速 → 爱见舍离 (KB AI)" };
  return canPay(ult) ? { skill: ult, rule: "市加美: 否则 → 寂灭现前 (KB AI)" } : basic;
};

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isShinigami);
  if (!units.length) return [];
  [purgeDef, phantomDef, trapDef, hazeDef, mercyDef, judgeDef, hasteDef, graceDef].forEach(f => f());
  installTurnTracker(battle);
  registerPierce(battle, "betting:600:pierce", ctx => pierce(battle, ctx));
  ensureGlobalHandler(battle, "betting:600:cut", EV.BEFORE_DAMAGE, cutDamage);
  ensureGlobalHandler(battle, "betting:600:haze", EV.SKILL_END, ctx => onSkillEnd(battle, ctx));
  ensureGlobalHandler(battle, "betting:600:release", EV.ACTION_END, ctx => { if (ctx?.actor) release(battle, ctx.actor, null); });
  return units.map(e => {
    if (!isLead(battle, e)) return { entityId: e.id, mechanic: "是身如幻 only (爱见舍离: unique effect, another copy of the side holds the blades)" };
    registerOwnerHandler(battle, "betting:600:start:" + e.id, e.id, EV.BATTLE_START, () => onBattleStart(battle, e), "SELF", { passive: false });
    registerOwnerHandler(battle, "betting:600:enemy-action:" + e.id, e.id, EV.SKILL_SELECT, ctx => onEnemyAction(battle, e, ctx?.actor), "ALL", { passive: false });
    return { entityId: e.id, mechanic: "垂悯之刃 +60% RES +450 DEF, 断罪之刃 at 5 幻花 (+50% crit, -350 DEF) · 花祓 → 邪执 on out-of-turn enemy actions (-35% damage), 妖术 → 虚妄迷障 (-85% damage, +3 onibi, 2 turns) · 寂灭现前 +30% RES, 130% heal ×3, 339% ×3 with 断罪之刃" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [BLADES]: { note: "爱见舍离: aimed at an enemy (邪执, November 2026); blades, 花祓, 邪执, 幻花 and SPD run in betting-shinigami600.ts", patch: { statusRefConditionOnly: [0, 1, 2], targeting: ["敌方目标"] } },
    [ULT]: { note: "寂灭现前: 幻花, allied RES, heals and the 断罪之刃 attacks run in betting-shinigami600.ts (compiled: 339% on one enemy, always)", patch: { statusRefConditionOnly: [0], heal: [], targeting: ["敌方目标"] } },
  }),
  cost,
  damageHook,
  afterCast,
  ruleSkill,
  gate,
  install,
};
