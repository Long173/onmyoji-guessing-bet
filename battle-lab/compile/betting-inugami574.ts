// compile/betting-inugami574.ts — 心友犬神 (SP 574, Global "Bosomboddy Inugami") at max skill level. MAX (betting) mode only.
// NOT Inugami 220 (betting-inugami.ts).
//
// Sources: data/kb/shikigami.full.json 574_01..574_03 (+ upgrade lines), buffs.json 5742_1 雀之印 (Sparrow Seal) / 5744_1
// 会心守势 (Resolute Stance), tips_6 护盾 / tips_7 先机 / tips_11 唯一效果; data/kb/en-text.json (same meaning); vdlonmyoji
// hero/574.json for the sub-skills 5744 雀灵·天心斩 and 5745 一誓归心, absent from the KB (it lists no awakened line);
// data/kb/ai.json row 574. duiyi.json has no AI note.
// Before this module: 574_01 (125%) was right; 574_03 gave only himself an endless shield and an inert stance, without
// counter or 先机; the Sparrow Seal and both sub-skills did not exist.
//   天心斩 Heaven's Heart Slash (574_01) · 125% ATK (L5).
//   残心·雀守 Zanshin: Sparrow's Guard (574_02, passive sealed by passive suppression; one per side) · each of his basics
//        moves the Sparrow Seal, layers included, to its target and adds 1 layer (max 5). The bearer falls ⇒ the seal goes
//        to the other enemy with the lowest HP ratio. At 5 layers they are all consumed and he casts the enhanced basic
//        雀灵·天心斩 on the bearer: 5 x 80% ATK (L5).
//   浪客归刀 Ronin's Blade Return (574_03, 3 onibi, one per side) · a shield of 120% of his ATK on himself and on the other
//        allied shikigami with the lowest HP ratio, and 会心守势 on himself, 2 turns. L5: cast for free at battle start.
//        会心守势 · an ally with a shield is attacked ⇒ 一誓归心, once per turn, 4 times at most until his next turn starts.
//        一誓归心 Oath of One Heart · 80% ATK on every enemy, enemy souls not triggered. The seal bearer was hit ⇒ he uses his
//        basic on it (L4). No seal on the enemy side ⇒ one is put on the enemy with the lowest HP ratio.
//   AI   · KB row 574 (574_03 whenever affordable; basic on a unit below 20% HP first): compiled correctly, kept.
// Readings (unverified — listed in the coverage note):
//   · The first basic puts the seal at 1 layer; the enhanced basic is a basic too, so it leaves the seal at 1 layer. The
//     layer is added before the damage. A seal put by 一誓归心 has 1 layer and gives no L4 basic in that same cast.
//   · "维持2回合" covers the shields and the stance (bearer's turns). A recast replaces the shields it gave to its targets.
//   · "生命比例最低的友方式神" is another shikigami than himself; ties are drawn at random.
//   · 一誓归心 answers when the enemy's skill is over, counterattacks included. The shield counts if it was up when the hit
//     arrived. He must be able to use skills; soul, reflected, conducted and indirect damage is not an attack.
//   · L3 of 574_03 ("若阴阳师在回合内未造成伤害…") needs an Onmyoji's turn: it never fires in a duel.
// Not modelled (duels have no Onmyoji): L2..L5 of 574_02, L2 / L3 of 574_03, the 50% of the Onmyoji's initial DEF.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, canCastSkill, isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, ensureShieldTicker, foeUnits, grantTimedShield, isSummonUnit, markDef, noteValue, passiveSuppressed, PERSIST,
  registerOwnerHandler, setNote, setStackedStatus, skillById, STATUS_TICK_TAG, targetableFoes, withEnemiesSuppressed, isVictim
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";

export const INUGAMI574 = Object.freeze({
  basic: 125, enhanced: 80, enhancedHits: 5, sealCap: 5,
  shieldAtk: 1.2, turns: 2,
  oath: 80, oathsPerRound: 4,
});
export const SEAL_ID = "bet:5742_1", STANCE_ID = "bet:5744_1", SHIELD_TAG = "bet574";
export const ENHANCED = "雀灵·天心斩", OATH = "一誓归心";
const BASIC_ID = "574_01", PASSIVE_ID = "574_02", BLADE_ID = "574_03";
const PASSIVE = "残心·雀守", BLADE = "浪客归刀";
const N_OATHS = "574:oaths=", N_OATH_TURN = "574:oathTurn=";

const sealDef = () => markDef({ id: SEAL_ID, name: "雀之印", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】被心友犬神普攻时增加1层，上限5层。叠至满层时，心友犬神立即消耗全部层数施放强化普攻『雀灵·天心斩』。" }, StatusBook);
const stanceDef = () => markDef({ id: STANCE_ID, name: "会心守势", category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  desc: "【增益、印记】拥有护盾的友方目标受到攻击时，施放『一誓归心』（单个回合内限1次，自身回合开始前限4次）。" }, StatusBook);

export const isInugami574 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE_ID) && !!skillById(e, BLADE_ID);

/** tips_11: the first living one of a side. */
const isUnique = (battle: any, d: Entity): boolean =>
  (battle.teams[d.teamId].members as Entity[]).find(m => m.alive && isInugami574(m))?.id === d.id;
const isGuardActive = (battle: any, d: Entity): boolean => d.alive && !passiveSuppressed(d) && isUnique(battle, d);

const hpRatio = (e: Entity): number => e.hp / Math.max(1, e.maxHp);
/** Bearer-turn duration: one more tick when it lands inside the bearer's own real turn. */
const turnsFor = (battle: any, e: Entity, n: number): number => n + (inOwnTurn(battle, e) ? 1 : 0);

function lowestHp(battle: any, units: Entity[], tag: string): Entity | null {
  if (!units.length) return null;
  const min = Math.min(...units.map(hpRatio));
  const tied = units.filter(e => hpRatio(e) === min);
  if (tied.length === 1) return tied[0];
  battle.rng.expect("inugami574:" + tag);
  return battle.rng.pick(tied);
}

const strike = (battle: any, d: Entity, v: Entity, name: string, n: number, ratio: number): Promise<unknown> =>
  battle.withinResolution({ id: "HIT:" + name + "#" + n, type: "HIT" },
    () => battle.damage(d, v, d.prop("atk") * ratio / 100, DamageType.NORMAL, 1, null));

// ───────────────────────── Sparrow Seal ─────────────────────────

const sealStatus = (d: Entity, v: Entity): any => v.statuses.find(s => s.def.id === SEAL_ID && s.sourceId === d.id) ?? null;
export const sealBearer = (battle: any, d: Entity): Entity | null => foeUnits(battle, d).find(v => sealStatus(d, v)) ?? null;
export const sealLayers = (d: Entity, v: Entity): number => sealStatus(d, v)?.stacks ?? 0;

/** Puts the seal on `v` with `layers`, taking it off `from`. */
function putSeal(battle: any, d: Entity, v: Entity, layers: number, from: Entity | null, skill: string): void {
  const old = from && from.id !== v.id ? sealStatus(d, from) : null;
  if (from && old) {
    from.expireStatus(old);
    battle.trace.push({ t: "STATUS_REMOVE", id: from.id, status: SEAL_ID, name: "雀之印", by: "MOVED", src: d.id, skill });
  }
  const stacks = setStackedStatus(v, sealDef(), layers, INUGAMI574.sealCap, d.id, []);
  battle.trace.push({ t: "STATUS_APPLY", src: d.id, dst: v.id, status: SEAL_ID, name: "雀之印", category: StatusCategory.COMMON_MARK, stacks, duration: PERSIST, ref: "buff_5742_1", known: true, skill });
}

function sealByBasic(battle: any, d: Entity, v: Entity, skill: string): void {
  if (!isInugami574(d) || !isGuardActive(battle, d)) return;
  const from = sealBearer(battle, d);
  putSeal(battle, d, v, (from ? sealLayers(d, from) : 0) + 1, from, skill);
}

function onDeath(battle: any, d: Entity, v: Entity | undefined): void {
  const st = v && v.teamId !== d.teamId ? sealStatus(d, v) : null;
  if (!v || !st || !bettingActive() || !isGuardActive(battle, d)) return;
  const next = lowestHp(battle, targetableFoes(battle, d).filter(f => f.id !== v.id), "sealOnDeath");
  if (next) putSeal(battle, d, next, st.stacks, v, PASSIVE);
  else v.expireStatus(st);
}

/** 5 layers ⇒ all consumed, enhanced basic on the bearer. */
async function settleSeal(battle: any, d: Entity): Promise<void> {
  if (!isGuardActive(battle, d) || isActionPrevented(d.statusDefs())) return;
  const v = sealBearer(battle, d);
  if (!v || sealLayers(d, v) < INUGAMI574.sealCap) return;
  v.expireStatus(sealStatus(d, v));
  battle.trace.push({ t: "SUBCAST", actor: d.id, ref: "574_01s", skill: ENHANCED, target: v.id, clause: "雀之印叠至满层：消耗全部层数施放强化普攻" });
  await battle.runPseudoTurn(d, TurnType.PSEUDO_TURN, { skill: enhancedSkill, target: v });
}

const subIr = (id: string, name: string, ratio: number, hits: number, targeting: string): any => Object.freeze({
  id, charId: 574, name, cost: 0, hits, damage: [{ ratio, type: DamageType.NORMAL, base: "atk" }], targeting: [targeting],
});

const enhancedSkill = Object.freeze({
  name: ENHANCED, cost: 0, selectable: false, index: -1,
  ir: subIr("574_01s", ENHANCED, INUGAMI574.enhanced, INUGAMI574.enhancedHits, "敌方目标"),
  execute: async (battle: any, d: Entity, v: Entity) => {
    battle.trace.push({ t: "SKILL_CAST", actor: d.id, skill: ENHANCED, cost: 0, target: v.id, hits: INUGAMI574.enhancedHits });
    sealByBasic(battle, d, v, ENHANCED);
    for (let n = 1; n <= INUGAMI574.enhancedHits && v.alive && d.alive; n++) await strike(battle, d, v, ENHANCED, n, INUGAMI574.enhanced);
  },
});

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== BASIC_ID) return null;
  return {
    kind: "INUGAMI574_SLASH",
    run: async (battle, d, hurt, primary) => {
      const v = primary?.alive && isVictim(d, primary) ? primary : targetableFoes(battle, d)[0];
      if (!v) return;
      hurt.push(v);
      sealByBasic(battle, d, v, x.name);
      await strike(battle, d, v, x.name, 1, INUGAMI574.basic);
    },
  };
}

// ───────────────────────── 浪客归刀 ─────────────────────────

export const bladeShields = (e: Entity): any[] => (e.shields as any[]).filter(s => !s.broken && String(s.id).startsWith("sh_" + SHIELD_TAG + "_"));

function drawBlade(battle: any, d: Entity): void {
  if (!d.alive || !isUnique(battle, d)) return;
  const others = (battle.teams[d.teamId].members as Entity[]).filter(m => m.alive && m.id !== d.id && !isSummonUnit(m));
  const ally = lowestHp(battle, others, "shieldAlly");
  for (const m of ally ? [d, ally] : [d]) {
    for (const old of bladeShields(m)) old.broken = true;
    grantTimedShield(battle, d, m, d.prop("atk") * INUGAMI574.shieldAtk, turnsFor(battle, m, INUGAMI574.turns),
      { tag: SHIELD_TAG, skill: BLADE, reason: BLADE, base: "atk", ratio: INUGAMI574.shieldAtk * 100 });
  }
  const turns = turnsFor(battle, d, INUGAMI574.turns);
  setStackedStatus(d, stanceDef(), 1, 1, d.id, [], turns);
  battle.trace.push({ t: "STATUS_APPLY", src: d.id, dst: d.id, status: STANCE_ID, name: "会心守势", category: StatusCategory.BUFF_MARK, duration: turns, ref: "buff_5744_1", known: true, skill: BLADE });
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || !isInugami574(self)) return false;
  if (x?.id === BASIC_ID) await settleSeal(battle, self);
  if (x?.id === BLADE_ID) drawBlade(battle, self);
  return false;
}

async function upperHand(battle: any, d: Entity): Promise<void> {
  const blade = skillById(d, BLADE_ID);
  if (!bettingActive() || !blade || !isUnique(battle, d)) return;
  battle.trace.push({ t: "SUBCAST", actor: d.id, ref: BLADE_ID, skill: BLADE, target: d.id, clause: "先机：施放『浪客归刀』" });
  await battle.runPseudoTurn(d, TurnType.PSEUDO_TURN, { skill: blade, target: d, free: true });
}

// ───────────────────────── 会心守势 / 一誓归心 ─────────────────────────

/** The slash. `struck` receives the seal bearer it hit. */
const oathSkill = (struck: Entity[]): any => ({
  name: OATH, cost: 0, selectable: false, index: -1,
  ir: subIr("574_03s", OATH, INUGAMI574.oath, 1, "敌方全体"),
  execute: async (battle: any, d: Entity) => {
    const foes = targetableFoes(battle, d);
    battle.trace.push({ t: "SKILL_CAST", actor: d.id, skill: OATH, cost: 0, target: foes[0]?.id ?? null, hits: 1 });
    for (const v of foes) {
      if (!v.alive || !d.alive) continue;
      if (sealStatus(d, v)) struck.push(v);
      await strike(battle, d, v, OATH, 1, INUGAMI574.oath);
    }
    if (!d.alive || sealBearer(battle, d)) return;
    const v = lowestHp(battle, targetableFoes(battle, d), "oathSeal");
    if (v) putSeal(battle, d, v, 1, null, OATH);
  },
});

export async function castOath(battle: any, d: Entity): Promise<void> {
  const first = targetableFoes(battle, d)[0];
  if (!first) return;
  const struck: Entity[] = [];
  battle.trace.push({ t: "SUBCAST", actor: d.id, ref: "574_03s", skill: OATH, target: first.id, clause: "会心守势：拥有护盾的友方目标受到攻击时" });
  await withEnemiesSuppressed(battle, d, { soul: true, passive: false }, () =>
    battle.runPseudoTurn(d, TurnType.PSEUDO_TURN, { skill: oathSkill(struck), target: first }));
  // The seal moves only when its bearer falls, so a living struck[0] is the unit that carried it.
  const v = struck[0], basic = skillById(d, BASIC_ID);
  if (!v?.alive || !d.alive || !basic) return;
  await battle.runPseudoTurn(d, TurnType.PSEUDO_TURN, { skill: basic, target: v });
}

const isAttack = (input: any): boolean => {
  const tag = String(input?.skillTag ?? "");
  return (input?.type === DamageType.NORMAL || input?.type === DamageType.TRUE)
    && ![STATUS_TICK_TAG, "soul:", "reflect:"].some(p => tag.startsWith(p));
};
const hasShield = (e: Entity): boolean => (e.shields as any[]).some(s => !s.broken && s.value > 0);

/** Damage results that met a shielded ally, per Inugami; then the ones owing an answer. */
const shieldedHits = new WeakMap<Entity, WeakSet<object>>();
const owed = new WeakSet<Entity>();

function onIncoming(d: Entity, ctx: any): void {
  const { source, target } = ctx?.input ?? {};
  if (!bettingActive() || !source || target?.teamId !== d.teamId || source.teamId === d.teamId) return;
  if (!d.hasStatus(STANCE_ID) || !isAttack(ctx.input) || !hasShield(target)) return;
  const hits = shieldedHits.get(d) ?? new WeakSet<object>();
  shieldedHits.set(d, hits.add(ctx.result));
}

async function answer(battle: any, d: Entity, ctx: any): Promise<void> {
  if (!bettingActive() || !ctx?.actor || ctx.actor.teamId === d.teamId || !owed.delete(d)) return;
  const used = Number(noteValue(d, N_OATHS) ?? 0), turn = String(battle.turn);
  if (!d.alive || !d.hasStatus(STANCE_ID) || used >= INUGAMI574.oathsPerRound || noteValue(d, N_OATH_TURN) === turn) return;
  const defs = d.statusDefs();
  if (isActionPrevented(defs) || !canCastSkill(defs) || defs.some(s => s.forcesBasicAttack)) return;
  setNote(d, N_OATHS, used + 1);
  setNote(d, N_OATH_TURN, turn);
  await castOath(battle, d);
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isInugami574);
  if (!units.length) return [];
  installTurnTracker(battle);
  ensureShieldTicker(battle);
  return units.map(d => {
    const own = (key: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive: boolean) =>
      registerOwnerHandler(battle, "betting:574:" + key + ":" + d.id, d.id, code, fn, range, { passive });
    own("start", EV.BATTLE_START, () => upperHand(battle, d), "SELF", false);
    own("round", EV.TURN_START, ctx => { if (ctx?.actor?.id === d.id) setNote(d, N_OATHS, null); }, "SELF", false);
    own("seal-death", EV.DEATH, ctx => onDeath(battle, d, ctx?.target), "ALL", true);
    own("incoming", EV.BEFORE_DAMAGE, ctx => onIncoming(d, ctx), "ALL", false);
    own("attacked", EV.AFTER_DAMAGE, ctx => { if (ctx?.result && shieldedHits.get(d)?.has(ctx.result)) owed.add(d); }, "ALL", false);
    own("answer-skill", EV.SKILL_END, ctx => answer(battle, d, ctx), "ALL", false);
    own("answer-action", EV.ACTION_END, ctx => answer(battle, d, ctx), "ALL", false);
    return { entityId: d.id, mechanic: "雀之印 +1 layer per basic, moves with his target / on defeat, 5 ⇒ 雀灵·天心斩 5 x 80% · 浪客归刀 120% ATK shield on self + lowest-HP ally, 会心守势 2 turns (先机) · shielded ally attacked ⇒ 一誓归心 80% all, then a basic on the seal bearer (1 per turn, 4 per round)" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "574_02": { note: "残心·雀守: the Sparrow Seal runs in betting-inugami574.ts (compiled status slots of the never-cast passive disabled)", patch: { statusRefConditionOnly: [0, 1, 2] } },
    "574_03": { note: "浪客归刀: the two timed shields and 会心守势 run in betting-inugami574.ts (compiled endless self shield and inert stance removed)", patch: { shield: [], statusRefConditionOnly: [0] } },
  }),
  damageHook,
  afterCast,
  install,
};
