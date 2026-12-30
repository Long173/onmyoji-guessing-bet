// compile/betting-taishakuten.ts — 帝释天 (SSR 363, Global "Taishakuten") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 363_01..363_03 (+ upgrade lines), buff_3632_1 金莲 (Golden Lotus), tips_11 唯一效果,
// tips_17 无法动作, tips_2 基础概率, tips_1 解除, KB AI row 363 + duel note ("二三技能循环，金莲给生命值最高者");
// data/kb/en-text.json (Global, same meaning). The KB never describes the 『王之盛宴』 (Feast of the King) illusion: its
// effects come from the Vietnamese translation onmyojicltl.wordpress.com/2024/03/07/ky-nang-de-thich-thien/ (2026-12-10).
// Before this module the compiled IR applied 金莲 as a plain 1-turn status (no control, no block, no lethal guard), the
// illusion / L2..L5 lines did not exist, the ult heal touched himself only and the KB AI condition never resolved.
//   金莲 Golden Lotus (buff_3632_1) · debuff mark on at most 1 enemy per Taishakuten (a Taishakuten cannot carry one),
//        2 (L5) of the bearer's turns. Its turns are controlled by Taishakuten: forced basic attack aimed at the
//        highest-current-HP unit of Taishakuten's side. L2: in its own turns its ATK is -80%. L4: a basic attack in its
//        own turn gives Taishakuten's side 1 onibi (once per turn). While it exists Taishakuten is immune to control
//        effects; every skill that had a control blocked costs the lotus 1 turn. Taishakuten takes lethal damage ⇒ the
//        lotus is removed, the hit is blocked and he is set to 5% max HP. Taishakuten dies ⇒ his lotus is removed.
//   天诛 Heaven's Punishment (363_01) · 125% (L5, compiled); KB target <20% HP first (compiled).
//   无垢莲华 Immaculate Lotus (363_02, 2 onibi) · [Cast] 100% base chance (effect hit / RES contest) Golden Lotus on the
//        target; KB target: highest current HP enemy. [Passive, unique per side, sealed by passive suppression] at his
//        turn start, if he is not unable to act (no control), opens 『王之盛宴』 for good (closes when he dies):
//        every unit of his side -3% SPD per living enemy shikigami; at the start of every enemy turn the unit of his
//        side closest to the end of the action bar gains 30% bar. L3: illusion not open at his turn end ⇒ +50% bar.
//   刹那莲华绽放 Lotus Blooms in an Instant (363_03, 3 onibi) · 159% (L4) ATK to every enemy, then heals 100% ATK to
//        himself and the other lowest-HP-ratio ally. Awakened (vdlonmyoji 3633 awake): cast in his own turn, the enemy carrying
//        his Golden Lotus takes 2 more hits. L5: when his Golden Lotus disappears (expired, block-spent,
//        lethal, dispelled, bearer dead) he clears his control effects and, at the next turn start, casts it free with
//        -40% damage and healing, enemy souls and passives suppressed.
//   AI (KB, hand-written) · no enemy carries his Golden Lotus ⇒ Immaculate Lotus (affordable); otherwise Lotus Blooms
//        (affordable); else basic.
// Readings (unverified, listed in the coverage note):
//   · "回合受帝释天操控" = forced basic attack whose target Taishakuten picks (highest current HP on his side, the unit
//     that best absorbs it); the controlled unit does not attack its own allies or spend its side's onibi.
//   · The lotus is a dispellable debuff counted as a control (special control); re-applying elsewhere moves it
//     without the L5 trigger. Control block: one turn per skill, any control kind, skill or passive source.
//   · Illusion numbers (-3% SPD per enemy for his own side, +30% bar to his side's front-runner at every enemy turn
//     start) from the Vietnamese page; enemy count = living non-summon enemies, recomputed after every action.
//   · L5 free cast waits for the next turn start (like Yamalord Enma's queued casts); sealed by passive suppression.
//   · The lotus counts the bearer's real turns only: its pseudo-turn actions (counters, assists, free casts) and the
//     free L5 cast tick nothing (engine rule since the pseudo-turn tick fix; the kit's offsets were removed).
//   · The 2 awakened extra hits use the ratio of the main hit (no ratio is written) and come after the AoE, before the heal.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import { healTarget } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, shiftBar, gainOrbs, setStackedStatus,
  untargetableInBetting, applyContested, clearControls, controlsOn, noteValue, setNote, withEnemiesSuppressed, PERSIST,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const TAI = Object.freeze({
  ultRatio: 1.59, ultHeal: 1.0, lotusTurns: 2, lotusChance: 1, atkCut: -0.8, lethalHp: 0.05, lotusHits: 2, freeMul: 0.6,
  l3Bar: 0.5, feastSpd: -0.03, feastBar: 0.3, guardStacks: 99,
});
export const LOTUS_ID = "363_lotus";
export const GUARD_ID = "363_lotus_guard";
export const ATK_CUT_ID = "363_lotus_atk";
export const FEAST_ID = "363_feast";
export const FEAST_SPD_ID = "363_feast_spd";
const N_LOTUS = "363:lotus=", N_FEAST = "363:feast=", N_PENDING = "363:free=", N_ORB = "363:orbTurn=";

const lotusDef = () => markDef({ id: LOTUS_ID, name: "金莲", category: StatusCategory.DEBUFF_MARK, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, forcesBasicAttack: true,
  desc: "【减益、印记】回合受帝释天操控（强制普攻帝释天指定的目标）；回合中降低80%初始攻击；回合中普攻则帝释天方获得1点鬼火。" }, StatusBook);
const guardDef = () => markDef({ id: GUARD_ID, name: "金莲·庇护", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  immuneTo: ["CONTROL"], consumeOnImmune: true, desc: "金莲存在时，帝释天免疫控制效果；每个被抵挡的技能使金莲存在时间减少1回合。" }, StatusBook);
const atkCutDef = () => markDef({ id: ATK_CUT_ID, name: "金莲·降攻", category: StatusCategory.DEBUFF_STATE, durationPolicy: "GLOBAL",
  desc: "被施加金莲的敌方回合中降低80%初始攻击。" }, StatusBook);
const feastDef = () => markDef({ id: FEAST_ID, name: "王之盛宴", category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  desc: "幻境『王之盛宴』已开启（帝释天阵亡时关闭）。" }, StatusBook);
const feastSpdDef = () => markDef({ id: FEAST_SPD_ID, name: "王之盛宴·速度", category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  desc: "幻境中每有1名敌方单位，己方全体速度降低3%。" }, StatusBook);

export const isTaishakuten = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "363_02") && !!skillById(e, "363_03");
const foesOf = (battle: any, e: Entity): Entity[] => (battle.enemiesOf(e.teamId) as Entity[]).filter(v => v.alive && !untargetableInBetting(v));
const alliesOf = (battle: any, e: Entity): Entity[] => (battle.teams[e.teamId].members as Entity[]).filter(m => m.alive && !isSummonUnit(m));
const ratioOf = (v: Entity): number => (v.maxHp > 0 ? v.hp / v.maxHp : 1);
const turnAction = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";
const canAct = (e: Entity): boolean => e.alive && !isActionPrevented(e.statusDefs()) && controlsOn(e).length === 0;
const byId = (battle: any, id: number): Entity | null => (battle.allEntities() as Entity[]).find(e => e.id === id) ?? null;
export const lotusOf = (e: Entity): any => e.statuses.find(s => s.def.id === LOTUS_ID) ?? null;

// ───────────────────────── Golden Lotus bookkeeping ─────────────────────────

/** The enemy currently carrying `t`'s Golden Lotus (null if none). */
export function lotusBearer(battle: any, t: Entity): Entity | null {
  const id = Number(noteValue(t, N_LOTUS) ?? NaN);
  const v = Number.isFinite(id) ? byId(battle, id) : null;
  return v && v.alive && v.statuses.some(s => s.def.id === LOTUS_ID && s.sourceId === t.id) ? v : null;
}

function setGuard(t: Entity, on: boolean): void {
  const st = t.statuses.find(s => s.def.id === GUARD_ID);
  if (on && !st) t.addStatus(guardDef(), t.id, TAI.guardStacks, PERSIST, [], TAI.guardStacks);
  if (!on && st) t.expireStatus(st);
}

/** Lotus gone / control blocks spent: keeps the record, the guard and the L5 trigger in step. */
export function sweepLotus(battle: any, t: Entity): void {
  const guard = t.statuses.find(s => s.def.id === GUARD_ID);
  const v = lotusBearer(battle, t);
  if (guard && v && guard.stacks < TAI.guardStacks) {
    guard.stacks = TAI.guardStacks;
    const st = v.statuses.find(s => s.def.id === LOTUS_ID && s.sourceId === t.id)!;
    st.remaining -= 1;
    battle.trace.push({ t: "PASSIVE_PROC", actor: t.id, skill: "金莲", target: v.id, effect: "抵挡控制效果：金莲存在时间减少1回合", remaining: st.remaining });
    if (st.remaining <= 0) v.expireStatus(st);
  }
  const rec = noteValue(t, N_LOTUS);
  if (rec === null) { setGuard(t, false); return; }
  if (lotusBearer(battle, t)) { setGuard(t, t.alive); return; }
  setNote(t, N_LOTUS, null);
  setGuard(t, false);
  battle.trace.push({ t: "STATUS_GONE", id: Number(rec), status: LOTUS_ID, name: "金莲", src: t.id });
  if (!t.alive) return;
  const n = clearControls(battle, t, t, "刹那莲华绽放");
  setNote(t, N_PENDING, 1);
  battle.trace.push({ t: "PASSIVE_PROC", actor: t.id, skill: "刹那莲华绽放", effect: "L5：金莲消失 ⇒ 解除自身控制（" + n + "），下一回合开始前免消耗施放（伤害与恢复-40%）" });
}

/** 无垢莲华 cast: Golden Lotus on the target (one enemy at a time; a Taishakuten cannot carry one). */
export async function applyLotus(battle: any, t: Entity, v: Entity | null, skill: string): Promise<boolean> {
  if (!v?.alive || v.teamId === t.teamId) return false;
  if (isTaishakuten(v)) {
    battle.trace.push({ t: "IMMUNE", src: t.id, dst: v.id, status: LOTUS_ID, name: "金莲", by: "帝释天", kind: "SELF_RULE", consumed: false, skill });
    return false;
  }
  const old = lotusBearer(battle, t);
  const landed = await applyContested(battle, t, v, lotusDef(), TAI.lotusChance, TAI.lotusTurns, [], { skill, ref: "buff_3632_1" });
  if (!landed) return false;
  setNote(t, N_LOTUS, v.id);
  if (old && old.id !== v.id) for (const st of old.statuses.filter(s => s.def.id === LOTUS_ID && s.sourceId === t.id)) old.expireStatus(st);
  setGuard(t, true);
  return true;
}

// ───────────────────────── 刹那莲华绽放 ─────────────────────────

const REDUCED = new WeakSet<Entity>();

async function bloom(battle: any, self: Entity, hurt: Entity[], x: any): Promise<void> {
  const name = x?.name ?? "刹那莲华绽放";
  const mul = REDUCED.has(self) ? TAI.freeMul : 1;
  const ratio = Number(x?.damage?.[0]?.ratioMax ?? TAI.ultRatio * 100) / 100 * mul;
  for (const v of foesOf(battle, self)) {
    if (!self.alive) return;
    if (!hurt.includes(v)) hurt.push(v);
    await battle.withinResolution({ id: "HIT:" + name, type: "HIT" }, async () => {
      await battle.damage(self, v, self.prop("atk") * ratio, DamageType.NORMAL, 1, null);
    });
  }
  // Awakened: cast in his own turn ⇒ 2 more hits on the enemy carrying his Golden Lotus.
  const bearer = inOwnTurn(battle, self) ? lotusBearer(battle, self) : null;
  for (let h = 1; bearer && h <= TAI.lotusHits && bearer.alive && self.alive; h++) {
    await battle.withinResolution({ id: "HIT:" + name + "·金莲#" + h, type: "HIT" }, async () => {
      await battle.damage(self, bearer, self.prop("atk") * ratio, DamageType.NORMAL, 1, null);
    });
  }
  if (!self.alive) return;
  const amount = self.prop("atk") * TAI.ultHeal * mul;
  await healTarget(battle, self, self, amount);
  const others = alliesOf(battle, self).filter(m => m.id !== self.id);
  const low = others.length ? others.reduce((a, b) => (ratioOf(b) < ratioOf(a) ? b : a)) : null;
  if (low) await healTarget(battle, self, low, amount);
}

/** L5 free cast queued by a vanished Golden Lotus. */
export async function flushFreeBloom(battle: any, t: Entity): Promise<void> {
  if (noteValue(t, N_PENDING) === null) return;
  setNote(t, N_PENDING, null);
  const ult = skillById(t, "363_03");
  if (!ult || !t.alive) return;
  clearControls(battle, t, t, "刹那莲华绽放");
  const foes = foesOf(battle, t);
  if (!foes.length || !canAct(t)) return;
  battle.trace.push({ t: "SUBCAST", actor: t.id, ref: "363_03", skill: ult.name, target: foes[0].id, clause: "金莲消失 ⇒ 免消耗施放1次不触发敌方御魂及被动的刹那莲华绽放（伤害和恢复降低40%）" });
  REDUCED.add(t);
  try {
    await withEnemiesSuppressed(battle, t, { soul: true, passive: true }, () => battle.runPseudoTurn(t, TurnType.PSEUDO_TURN, { skill: ult, target: foes[0], free: true }));
  } finally { REDUCED.delete(t); }
}

// ───────────────────────── 王之盛宴 ─────────────────────────

export const feastOpen = (t: Entity): boolean => noteValue(t, N_FEAST) !== null;

function feastSpeed(battle: any, t: Entity): void {
  const n = feastOpen(t) && t.alive ? (battle.enemiesOf(t.teamId) as Entity[]).filter(v => v.alive && !isSummonUnit(v)).length : 0;
  for (const m of battle.teams[t.teamId].members as Entity[]) {
    if (!m.alive && n > 0) continue;
    setStackedStatus(m, feastSpdDef(), n, 20, t.id, [{ prop: "spd", value: TAI.feastSpd, mode: "ADD_RATE" }]);
  }
}

function openFeast(battle: any, t: Entity): void {
  if (feastOpen(t) || !canAct(t)) return;
  setNote(t, N_FEAST, 1);
  t.addStatus(feastDef(), t.id, 1, PERSIST, [], 1);
  battle.trace.push({ t: "FIELD_OPEN", actor: t.id, field: "王之盛宴", skill: "无垢莲华" });
  feastSpeed(battle, t);
}

function closeFeast(battle: any, t: Entity): void {
  if (!feastOpen(t)) return;
  setNote(t, N_FEAST, null);
  for (const st of t.statuses.filter(s => s.def.id === FEAST_ID)) t.expireStatus(st);
  feastSpeed(battle, t);
  battle.trace.push({ t: "FIELD_CLOSE", actor: t.id, field: "王之盛宴", reason: "帝释天阵亡" });
}

/** Enemy turn start inside the illusion: the unit of his side closest to the end of the bar gains 30%. */
function feastPull(battle: any, t: Entity): void {
  const pool = (battle.teams[t.teamId].members as Entity[]).filter(m => m.alive && battle.timeline.get(m.id));
  if (!pool.length) return;
  const pos = (m: Entity) => Number(battle.timeline.get(m.id)?.pos ?? 0);
  const front = pool.reduce((a, b) => (pos(b) > pos(a) ? b : a));
  battle.trace.push({ t: "PASSIVE_PROC", actor: t.id, skill: "王之盛宴", target: front.id, effect: "敌方回合开始：最接近行动条终点的友方提升30%行动条" });
  shiftBar(battle, front, TAI.feastBar, "王之盛宴");
}

// ───────────────────────── kit hooks ─────────────────────────

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "363_03") return null;
  return { kind: "TAISHAKUTEN_BLOOM", run: async (battle, self, hurt) => (isTaishakuten(self) ? bloom(battle, self, hurt, x) : undefined) };
}

/** KB AI: Immaculate Lotus while no enemy carries his Golden Lotus, otherwise Lotus Blooms. */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isTaishakuten(self)) return null;
  const basic = skillById(self, "363_01"), lotus = skillById(self, "363_02"), ult = skillById(self, "363_03");
  const can = (sk: any) => !!sk && (!(costOf(sk) > 0) || battle.teams[self.teamId].orbs.canPay(costOf(sk)));
  const has = !!lotusBearer(battle, self);
  const eligible = foesOf(battle, self).some(v => !isTaishakuten(v));
  if (!has && eligible && can(lotus)) return { skill: lotus, rule: "帝释天: 敌方目标不存在金莲 → 无垢莲华 (KB AI)" };
  if ((has || !eligible) && can(ult)) return { skill: ult, rule: "帝释天: 敌方存在金莲 → 刹那莲华绽放 (KB AI)" };
  return basic ? { skill: basic, rule: "帝释天: 鬼火不足 → 天诛" } : null;
}

/** KB target: Golden Lotus → highest current HP enemy; a lotus bearer's forced attack → Taishakuten's pick. */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive()) return null;
  const pool = cands.filter(m => m.alive && !untargetableInBetting(m) && !isSummonUnit(m));
  if (!pool.length) return null;
  const top = (p: Entity[]) => p.reduce((a, b) => (b.hp > a.hp ? b : a));
  if (x?.id === "363_02" && isTaishakuten(self)) {
    const ok = pool.filter(v => v.teamId !== self.teamId && !isTaishakuten(v));
    return ok.length ? { target: top(ok), rule: "帝释天: 金莲给生命值最高者 (KB)" } : null;
  }
  if (!lotusOf(self) || (Number(x?.cost) || 0) !== 0) return null;
  const foes = pool.filter(v => v.teamId !== self.teamId);
  return foes.length ? { target: top(foes), rule: "金莲: 回合受帝释天操控（普攻生命最高的帝释天方单位）" } : null;
}

function installUnit(battle: any, t: Entity, unique: boolean): void {
  const reg = (code: string, ev: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive: boolean) =>
    registerOwnerHandler(battle, "betting:363:" + code + ":" + t.id, t.id, ev, fn, range, { passive });
  reg("cast", EV.SKILL_END, async (ctx: any) => {
    if (ctx?.actor?.id !== t.id || ctx?.skill?.ir?.id !== "363_02") return;
    await applyLotus(battle, t, ctx?.target ?? null, ctx.skill.name ?? "无垢莲华");
  }, "ALL", false);
  // Golden Lotus rules (mark rules, not sealed by passive suppression).
  reg("sweep-skill", EV.SKILL_END, () => sweepLotus(battle, t), "ALL", false);
  reg("sweep-action", EV.ACTION_END, () => sweepLotus(battle, t), "ALL", false);
  reg("lotus-turn-start", EV.TURN_START, (ctx: any) => {
    sweepLotus(battle, t);
    const a: Entity | undefined = ctx?.actor;
    const v = lotusBearer(battle, t);
    if (!a || !v || a.id !== v.id || !turnAction(ctx) || v.hasStatus(ATK_CUT_ID)) return;
    v.addStatus(atkCutDef(), t.id, 1, PERSIST, [{ prop: "atk", value: TAI.atkCut, mode: "ADD_RATE" }], 1);
    battle.trace.push({ t: "PASSIVE_PROC", actor: t.id, skill: "金莲", target: v.id, effect: "L2：金莲目标回合中降低80%初始攻击" });
  }, "ALL", false);
  reg("lotus-turn-end", EV.TURN_END, (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (!a) return;
    for (const st of a.statuses.filter(s => s.def.id === ATK_CUT_ID && s.sourceId === t.id)) a.expireStatus(st);
  }, "ALL", false);
  reg("lotus-orb", EV.SKILL_END, (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    const v = lotusBearer(battle, t);
    if (!a || !v || a.id !== v.id || !inOwnTurn(battle, a) || !String(ctx?.skill?.ir?.id ?? "").endsWith("_01")) return;
    const turn = String(battle.turn ?? 0) + ":" + a.id;
    if (noteValue(t, N_ORB) === turn) return;
    setNote(t, N_ORB, turn);
    gainOrbs(battle, t, t.teamId, 1, "金莲 L4");
  }, "ALL", false);
  reg("lethal", EV.DEATH_PREVENTION, (hook: any) => {
    if (hook?.target?.id !== t.id || hook.prevented) return;
    const v = lotusBearer(battle, t);
    if (!v) return;
    hook.prevented = true;
    (t as any).hpZero = false; t.alive = true; t.dead = false;
    t.hp = Math.max(1, t.maxHp * TAI.lethalHp);
    battle.trace.push({ t: "UNDYING", id: t.id, by: LOTUS_ID, keep: "5%", hp: GameMath.display(t.hp), skill: "金莲" });
    for (const st of v.statuses.filter(s => s.def.id === LOTUS_ID && s.sourceId === t.id)) v.expireStatus(st);
    sweepLotus(battle, t);
  }, "SELF", false);
  reg("death", EV.DEATH, (ctx: any) => {
    if (ctx?.target?.id !== t.id) return;
    const v = lotusBearer(battle, t);
    if (v) for (const st of v.statuses.filter(s => s.def.id === LOTUS_ID && s.sourceId === t.id)) v.expireStatus(st);
    setNote(t, N_LOTUS, null); setNote(t, N_PENDING, null);
    setGuard(t, false);
    closeFeast(battle, t);
  }, "ALL", false);
  // L5 free cast (queued, runs at the next turn start).
  reg("free-bloom", EV.TURN_START, async (ctx: any) => { if (turnAction(ctx)) await flushFreeBloom(battle, t); }, "ALL", true);
  if (!unique) return;
  // 『王之盛宴』 + L3 (passive part of 无垢莲华, unique per side).
  reg("feast-open", EV.TURN_START, (ctx: any) => { if (ctx?.actor?.id === t.id && turnAction(ctx)) openFeast(battle, t); }, "SELF", true);
  reg("feast-pull", EV.TURN_START, (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (!a || a.teamId === t.teamId || !turnAction(ctx) || !feastOpen(t) || !t.alive) return;
    feastPull(battle, t);
  }, "ALL", true);
  reg("feast-spd", EV.ACTION_END, () => { if (feastOpen(t)) feastSpeed(battle, t); }, "ALL", false);
  reg("l3", EV.TURN_END, (ctx: any) => {
    if (ctx?.actor?.id !== t.id || !turnAction(ctx) || feastOpen(t) || !t.alive) return;
    battle.trace.push({ t: "PASSIVE_PROC", actor: t.id, skill: "无垢莲华", effect: "L3：王之盛宴未开启 ⇒ 回合结束时提升自身50%行动条" });
    shiftBar(battle, t, TAI.l3Bar, "无垢莲华");
  }, "SELF", true);
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isTaishakuten);
  if (!units.length) return out;
  lotusDef(); guardDef(); atkCutDef(); feastDef(); feastSpdDef();
  installTurnTracker(battle);
  const sides = new Set<number>();
  for (const t of units) {
    const unique = !sides.has(t.teamId);
    sides.add(t.teamId);
    installUnit(battle, t, unique);
    out.push({ entityId: t.id, mechanic: "金莲 (2 bearer turns, forced basic on his pick, L2 -80% ATK, L4 +1 onibi, control block -1 turn/skill, lethal ⇒ 5% HP)"
      + (unique ? " · 王之盛宴 (-3% SPD per enemy, +30% bar to his front-runner each enemy turn) · L3 +50% bar" : " (illusion: not unique)")
      + " · 刹那莲华绽放 159% AoE + 100% ATK heal self / lowest ally, own turn +2 hits on the lotus bearer, L5 free -40% cast when the lotus vanishes · KB AI hand-written" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "363_02": { note: "无垢莲华: Golden Lotus (2 bearer turns, control, block, lethal guard), illusion, L2..L5 run in betting-taishakuten.ts (compiled 1-turn status removed)", patch: { statusRefConditionOnly: [0] } },
    "363_03": { note: "刹那莲华绽放: AoE + heal on himself and the other lowest-HP-ratio ally, L5 free cast run in betting-taishakuten.ts (compiled heal removed)", patch: { heal: [] } },
  }),
  damageHook,
  ruleSkill,
  target,
  install,
};
