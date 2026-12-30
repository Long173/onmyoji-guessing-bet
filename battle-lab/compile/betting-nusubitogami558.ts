// compile/betting-nusubitogami558.ts — 盗人神 (SR 558, Global "Nusubitogami") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 558_01..558_03 (+ upgrade lines), buffs.json 5583_1 (盗取 Steal), tips.json 5581 (遁离 Slip
// Away), en-text.json (Global, same meaning), KB AI row 558, vdlonmyoji hero 558 (awakening = the passive 断予尾, same text as the
// KB, no line missing; no `extra` sub-skill). No duel note.
// Before this module the passive never ran (no Steal, no Slip Away), 盗亦有道 stole ONE stat from EVERY enemy on his own turn
// count, and never got its 4 extra attacks nor the 2 onibi.
//   攻无备 (558_01)           · 125% ATK (L5), compiled, kept.
//   断予尾 (558_02, passive, sealed by passive suppression)
//        · his action bar is pushed back ⇒ Steal on the shikigami that did it, 100% (L3) Slip Away.
//        · he receives a control effect (L4) ⇒ Steal on its source, Slip Away.
//        · the damage of one skill cast above 30% of his max HP (L5) ⇒ Steal on the enemy that dealt it, Slip Away.
//        Steal (2 bearer turns, general mark): the target's 4-piece soul is off and he has its effect; at most 2 different
//        stolen souls; a soul he already wears works once.
//        Slip Away: his debuffs are removed and he leaves the field: cannot be picked, immune to damage, buffs, debuffs, controls,
//        banishment and bar changes. He comes back at the start of his next turn, recovering 25% max HP (L2). 2-turn
//        cooldown. Not possible while he is the only ally left; the last other ally falling brings him back at once.
//   盗亦有道 (558_03, 3 onibi) · 4 attacks of 52% ATK (L4); each one the target survives steals a random stat for 2 turns: 15% ATK, 20% DEF,
//        15 crit points or 10 SPD, each at most 3 times per target. Cast in the turn he came back in (L5): 8 attacks, 2 onibi back.
//   AI (KB, compiled and kept) · 盗亦有道 whenever affordable.
// Readings (unverified — listed in the coverage note):
//   · The pusher is the unit whose action (turn, counter, assist) is running. A push made by an enemy passive while his own
//     side acts has no known author: he slips away without stealing.
//   · Steal is a mark: no effect-RES contest, not dispellable. A third different soul is not stolen and that target keeps it. A
//     defeated target ends its Steal. Stacks written by a stolen soul (无刀取, 伤魂鸟) go away with it.
//     Battle-start souls (火灵, 蚌精) only get switched off: their moment is over.
//   · Slip Away resolves at once, so the rest of a multi-hit attack misses him. A Morph seals passives: no reaction to it.
//     The 30% adds up all the damage one enemy deals
//     him within one skill cast (user ruling 2026-12-24), shield-absorbed part included; damage outside a skill counts alone. Healing does not reach him off the field.
//   · The cooldown counts his own turn ends from the escape on, the coming-back turn included; the turn he escapes in is not counted.
//   · "战场上仅剩下盗人神": allied summons do not count as company. An early return outside his turn gives no extra attacks.
//   · Stat steal: not contested (no chance written), stopped by debuff immunity. ATK / DEF = share of the target's current value (engine
//     rule for 偷取), moved to him; crit = flat points. A new layer refreshes the older ones; durations are bearer turns.
// Not modelled: souls the engine does not simulate (反枕, 兵主部, 青女房 …) are switched off on the target but give him nothing.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, findImmuneStatus } from "../kernel/status.ts";
import type { ActiveStatus, StatusDef } from "../kernel/status.ts";
import { customSoulFor } from "../soul/custom-effects.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, ensureGlobalHandler, entityById, foeUnits, gainOrbs, isControlDef, isSummonUnit, markDef, noteValue,
  passiveSuppressed, PERSIST, registerOwnerHandler, setNote, skillById, stacksOn,
} from "./betting-shared.ts";
import { onBarAdjust } from "./betting-bar.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";
import { fourPieceOf } from "./betting-returner-ebisu.ts";

export const NUSUBI = Object.freeze({
  stealTurns: 2, maxSouls: 2, damageGate: 0.3, returnHeal: 0.25, cooldown: 2,
  hits: 4, ratio: 52, extraHits: 4, refund: 2, statTurns: 2, statCap: 3,
  catChance: 0.5, catOrbs: 2, bladeStep: 0.15, bladeCap: 3,
});
const TAIL = "558_02", HONOR = "558_03";
const TAIL_NAME = "断予尾", AWAY_NAME = "遁离", STEAL_NAME = "盗取";
export const STEAL_ID = "bet:5583_1", AWAY_ID = "bet:tips_5581";
/** healTarget and the on-field checks of other kits read this prefix. */
const OFF_FIELD = "offField:form:";
const N_CD = "nusubi558:cooldown=", N_BACK = "nusubi558:returned=";
const RETURN_PRIORITY = 100;   // back on the field before any other turn-start effect

type Stat = "atk" | "def" | "cri" | "spd";
const STATS: ReadonlyArray<{ prop: Stat; name: string; share?: number; flat?: number }> = Object.freeze([
  { prop: "atk", name: "攻击", share: 0.15 }, { prop: "def", name: "防御", share: 0.2 },
  { prop: "cri", name: "暴击", flat: 0.15 }, { prop: "spd", name: "速度", flat: 10 },
]);

const stealDef = (): StatusDef => markDef({ id: STEAL_ID, name: STEAL_NAME, category: StatusCategory.COMMON_MARK, durationPolicy: "TARGET_TURN",
  suppressSoul: true, desc: "【通用、印记】盗取目标初始御魂4件套效果，持续2回合，目标御魂效果失效。" }, StatusBook);
const awayDef = (): StatusDef => markDef({ id: AWAY_ID, name: AWAY_NAME, category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  preventsAction: true, locksTimeline: true, immuneTo: ["DAMAGE", "DEBUFF", "CONTROL", "BANISH"],
  desc: "离开战场：免疫伤害、增益效果、减益效果、控制效果、放逐和行动条改变效果，下一次行动时回到战场。" }, StatusBook);
/** Kernel prefixes steal_up_ / steal_down_: kernel/steal.ts gives the stats back when he falls. */
export const lostId = (prop: string): string => "steal_down_" + prop + ":558";
export const gainId = (prop: string, victimId: number): string => "steal_up_" + prop + ":558:" + victimId;
const lostDef = (prop: string, name: string): StatusDef => markDef({ id: lostId(prop), name: "被偷取·" + name, category: StatusCategory.DEBUFF_STATE,
  durationPolicy: "TARGET_TURN", dispellable: true, removable: true, desc: "盗亦有道：被偷取" + name + "，持续2回合（上限3次）" }, StatusBook);
const gainDef = (prop: string, name: string, victimId: number): StatusDef => markDef({ id: gainId(prop, victimId), name: "偷取·" + name,
  category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN", dispellable: true, removable: true,
  desc: "盗亦有道：偷取" + name + "，持续2回合（每个目标上限3次）" }, StatusBook);

export const isNusubi = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, TAIL) && !!skillById(e, HONOR);
export const isAway = (e: Entity): boolean => e.hasStatus(AWAY_ID);
export const cooldownOf = (e: Entity): number => Number(noteValue(e, N_CD) ?? 0);
const isUp = (e: Entity): boolean => e.alive && e.hp > 0;
/** `n` turns of the bearer; a turn already running is not counted. */
const bearerTurns = (battle: any, e: Entity, n: number): number => n + (inOwnTurn(battle, e) ? 1 : 0);
const isRealTurn = (type: unknown): boolean => type === TurnType.NORMAL || type === TurnType.NEW_TURN;

// ───────────────────────── who is acting ─────────────────────────

const actors = new WeakMap<object, Entity[]>();
/** The timeline does not tell who pushes: keep the units whose action is running (counters and assists nest). */
function trackActors(battle: any): void {
  if (actors.has(battle)) return;
  const stack: Entity[] = [];
  actors.set(battle, stack);
  const run = battle.runTurnInner;
  battle.runTurnInner = async function (this: any, actor: Entity, ...rest: unknown[]): Promise<void> {
    stack.push(actor);
    try { await run.call(this, actor, ...rest); } finally { stack.pop(); }
  };
}
const actingUnit = (battle: any): Entity | null => actors.get(battle)?.at(-1) ?? null;

// ───────────────────────── 盗取 ─────────────────────────

const victimsOf = (battle: any, n: Entity): Entity[] =>
  foeUnits(battle, n).filter(v => v.statuses.some(s => s.def.id === STEAL_ID && s.sourceId === n.id));
/** Different souls he holds through 盗取 (his own soul is not one of them). */
export function stolenSouls(battle: any, n: Entity): string[] {
  const own = fourPieceOf(n)?.name;
  return [...new Set(victimsOf(battle, n).map(v => fourPieceOf(v)?.name).filter((s): s is string => !!s && s !== own))];
}

const lent = new WeakMap<object, Map<string, string>>();   // battle → "thief:soul" → prefix of the modifiers that soul writes
const lentTo = (battle: any): Map<string, string> => {
  const known = lent.get(battle);
  if (known) return known;
  const fresh = new Map<string, string>();
  lent.set(battle, fresh);
  return fresh;
};

/** 招财猫 / 无刀取 only exist in the generic soul path, which cannot be lent: same effect, bound to the Steal. */
function installPlainSoul(battle: any, n: Entity, soul: { id: number; name: string }): boolean {
  const on = (code: string, fn: () => void): void => battle.bus.register({
    id: n.id + ":SOUL" + soul.id + ":" + code + ":lent", ownerId: n.id, code, range: "SELF", priority: 20, passive: false, source: "SOUL", fn });
  if (soul.name === "招财猫") {
    on(EV.TURN_START, () => {
      battle.rng.expect("soul:招财猫:turnStart");
      if (battle.rng.testHit(NUSUBI.catChance)) gainOrbs(battle, n, n.teamId, NUSUBI.catOrbs, "招财猫（4件套）");
    });
    return true;
  }
  if (soul.name !== "无刀取") return false;
  const prefix = "soul" + soul.id + ":stack";
  on(EV.TURN_END, () => {
    const stacks = n.modifierCount(prefix);
    if (stacks < NUSUBI.bladeCap) n.addModifier({ prop: "dmgDealtB", value: NUSUBI.bladeStep, mode: "FIXED", source: prefix + (stacks + 1) });
  });
  return true;
}

/** Gives him the soul's handlers once; each one works only while he holds that soul. */
function lendSoul(battle: any, n: Entity, soul: { id: number; name: string }): boolean {
  const key = n.id + ":" + soul.name, done = lentTo(battle);
  if (done.has(key)) return true;
  const held = (): boolean => stolenSouls(battle, n).includes(soul.name);
  const installer = customSoulFor(soul.name);
  const bus = battle.bus;
  const hadOwn = Object.prototype.hasOwnProperty.call(bus, "register");
  const register = bus.register;
  const ampCount = (battle.healAmplifiers ?? []).length;
  let installed = true;
  bus.register = function (this: any, h: any) {
    return register.call(this, { ...h, id: h.id + ":nusubi558", fn: (ctx: any) => (held() ? h.fn(ctx) : undefined) });
  };
  try {
    if (installer) installer({ battle, owner: n, soulId: soul.id, name: soul.name, fired: () => {} });
    else installed = installPlainSoul(battle, n, soul);
  } finally { if (hadOwn) bus.register = register; else delete bus.register; }
  if (!installed) return false;
  // 树妖 amplifies heals through this list, not through the bus.
  const amps: any[] = battle.healAmplifiers ?? [];
  battle.healAmplifiers = amps.length ? amps.map((f, i) => (i < ampCount ? f : (s: any, t: any, base: number) => (held() ? f(s, t, base) : base))) : battle.healAmplifiers;
  done.set(key, "soul" + soul.id + ":stack");
  return true;
}

function steal(battle: any, n: Entity, v: Entity | null | undefined): void {
  if (!v || !isUp(v) || v.teamId === n.teamId || isSummonUnit(v)) return;
  const soul = fourPieceOf(v), held = stolenSouls(battle, n), own = fourPieceOf(n)?.name;
  const isNew = !!soul && soul.name !== own && !held.includes(soul.name);
  if (isNew && held.length >= NUSUBI.maxSouls) {
    battle.trace.push({ t: "SOUL_STEAL", src: n.id, dst: v.id, soul: soul.name, moved: false, reason: "MAX_2_SOULS" });
    return;
  }
  const def = stealDef(), turns = bearerTurns(battle, v, NUSUBI.stealTurns);
  v.addStatus(def, n.id, 1, turns, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: n.id, dst: v.id, status: STEAL_ID, name: def.name, category: def.category, duration: turns, ref: "buff_5583_1", known: true, skill: TAIL_NAME });
  if (!soul || soul.name === own) return;
  const moved = lendSoul(battle, n, soul);
  battle.trace.push({ t: "SOUL_STEAL", src: n.id, dst: v.id, soul: soul.name, moved, ...(moved ? {} : { reason: "NO_EFFECT_TO_GIVE" }) });
}

/** A soul that is no longer held takes its stacks along. */
function dropLostSouls(battle: any, n: Entity): void {
  const held = new Set(stolenSouls(battle, n));
  for (const [key, prefix] of lentTo(battle)) {
    const [owner, name] = key.split(":");
    if (Number(owner) === n.id && !held.has(name)) n.removeModifiersBySource(prefix);
  }
}

// ───────────────────────── 遁离 ─────────────────────────

const hasCompany = (battle: any, n: Entity): boolean =>
  (battle.teams[n.teamId].members as Entity[]).some(m => m.id !== n.id && m.alive && !isSummonUnit(m));

function dropDebuffs(battle: any, n: Entity): void {
  for (const st of n.statuses.filter(s => String(s.def.category).startsWith("DEBUFF") && s.def.removable !== false)) {
    if (!n.expireStatus(st)) continue;
    const row = { status: st.def.id, name: st.def.name, by: "REMOVE", side: "ALLY", what: "DEBUFF", src: n.id, skill: AWAY_NAME };
    battle.trace.push({ t: "STATUS_REMOVE", id: n.id, ...row });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: n, ...row }, n.id, n.teamId);
  }
}

function slipAway(battle: any, n: Entity, why: string): void {
  if (!isUp(n) || isAway(n) || cooldownOf(n) > 0 || !hasCompany(battle, n)) return;
  dropDebuffs(battle, n);
  n.addStatus(awayDef(), n.id, 1, PERSIST, [], 1);
  setNote(n, OFF_FIELD, "5581");
  n.setTargetable(false, "SLIP_AWAY");
  setNote(n, N_CD, bearerTurns(battle, n, NUSUBI.cooldown));
  battle.trace.push({ t: "PASSIVE_PROC", actor: n.id, skill: TAIL_NAME, effect: "遁离战场", reason: why });
}

function clearAway(n: Entity): boolean {
  const st = n.statuses.find(s => s.def.id === AWAY_ID);
  if (!st) return false;
  n.expireStatus(st);
  setNote(n, OFF_FIELD, null);
  n.setTargetable(true, "SLIP_AWAY_END");
  return true;
}

async function comeBack(battle: any, n: Entity, why: string): Promise<void> {
  if (!clearAway(n)) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: n.id, skill: TAIL_NAME, effect: "回到战场", reason: why });
  await battle.heal(n, n, n.maxHp * NUSUBI.returnHeal, { recover: true });
}

/** The three triggers of 断予尾. */
function react(battle: any, n: Entity, source: Entity | null, why: string): void {
  if (!bettingActive() || !isUp(n) || isAway(n) || passiveSuppressed(n)) return;
  steal(battle, n, source);
  slipAway(battle, n, why);
}

const wrappedBars = new WeakMap<object, Set<number>>();
function watchPushes(battle: any, n: Entity): void {
  onBarAdjust(battle, "558:push", (_e: Entity, p: number) => p);   // makes sure the shared hook exists
  const hook = battle.timeline.shiftHook;
  const seen = wrappedBars.get(hook) ?? new Set<number>();
  if (seen.has(n.id)) return;
  wrappedBars.set(hook, new Set([...seen, n.id]));
  const after = hook.after;
  hook.after = (id: number, percent: number): void => {
    after?.(id, percent);
    if (id === n.id && percent < 0) react(battle, n, actingUnit(battle), "BAR_PUSHED");
  };
}

const guarded = new WeakSet<Entity>();
/** Every status goes through Entity.addStatus: buffs / debuffs stop there while he is away, controls trigger the passive. */
function watchStatuses(battle: any, n: Entity): void {
  if (guarded.has(n)) return;
  guarded.add(n);
  const add = n.addStatus.bind(n);
  n.addStatus = (def, sourceId, stacks = 1, duration = 1, effects = [], cap = null): ActiveStatus => {
    if (isAway(n) && /^(BUFF|DEBUFF)/.test(String(def.category))) {
      battle.trace.push({ t: "IMMUNE", src: sourceId, dst: n.id, status: def.id, name: def.name, by: AWAY_ID, kind: "OFF_FIELD" });
      return { def, sourceId, stacks, cap, remaining: duration, effects: [], tag: "blocked:" + def.id };
    }
    const applied = add(def, sourceId, stacks, duration, effects, cap);
    if (sourceId !== n.id && isControlDef(def)) react(battle, n, entityById(battle, sourceId), "CONTROLLED");
    return applied;
  };
}

/** Damage taken so far within a running skill cast, per "Nusubitogami:attacker". */
const castDamage = new WeakMap<object, Map<string, number>>();

/** L5: reacts when the total of the running cast passes the gate, once per cast and attacker. */
function onDamaged(battle: any, n: Entity, ctx: any): void {
  if (ctx?.input?.target?.id !== n.id) return;
  const amount = Number(ctx.result?.final ?? 0), gate = n.maxHp * NUSUBI.damageGate;
  if (!(amount > 0)) return;
  const attack: object | undefined = [...(battle.resolutionStack ?? [])].reverse().find((s: any) => s?.type === "SKILL");
  let before = 0;
  if (attack) {
    const totals = castDamage.get(attack) ?? new Map<string, number>();
    const key = n.id + ":" + (ctx.input.source?.id ?? "none");
    before = totals.get(key) ?? 0;
    totals.set(key, before + amount);
    castDamage.set(attack, totals);
  }
  if (before > gate || !(before + amount > gate)) return;
  react(battle, n, ctx.input.source ?? null, "HEAVY_DAMAGE");
}

function tickCooldown(n: Entity, ctx: any): void {
  if (ctx?.actor?.id !== n.id || !isRealTurn(ctx.type)) return;
  setNote(n, N_BACK, null);
  const left = cooldownOf(n);
  if (left > 0) setNote(n, N_CD, left > 1 ? left - 1 : null);
}

// ───────────────────────── 盗亦有道 ─────────────────────────

function stealStat(battle: any, n: Entity, v: Entity, skill: string): void {
  // Either side may lose its half to a dispel: the cap holds on both.
  const layers = (prop: string): number => Math.max(stacksOn(v, lostId(prop), n.id), stacksOn(n, gainId(prop, v.id), n.id));
  const open = STATS.filter(s => layers(s.prop) < NUSUBI.statCap);
  if (!open.length) return;
  battle.rng.expect("nusubi558:stat:" + v.id);
  const pick = battle.rng.pick([...open]) ?? open[0];
  const lost = lostDef(pick.prop, pick.name);
  const imm = findImmuneStatus(v, lost, battle.policies?.immune?.debuffCoversControl ?? true);
  if (imm) {
    battle.trace.push({ t: "IMMUNE", src: n.id, dst: v.id, status: lost.id, name: lost.name, by: imm.def.id, kind: imm.kind, consumed: imm.consumed, skill });
    return;
  }
  const amount = pick.flat ?? v.prop(pick.prop) * (pick.share ?? 0);
  if (!(amount > 0)) return;
  v.addStatus(lost, n.id, 1, bearerTurns(battle, v, NUSUBI.statTurns), [{ prop: pick.prop, value: -amount, mode: "FIXED" }], NUSUBI.statCap);
  n.addStatus(gainDef(pick.prop, pick.name, v.id), n.id, 1, bearerTurns(battle, n, NUSUBI.statTurns), [{ prop: pick.prop, value: amount, mode: "FIXED" }], NUSUBI.statCap);
  battle.trace.push({ t: "STAT_STEAL", src: n.id, dst: v.id, prop: pick.prop, toTarget: amount, toActor: amount, skill });
}

async function honorAmongThieves(battle: any, n: Entity, x: any, hurt: Entity[], v?: Entity): Promise<void> {
  if (!v?.alive) return;
  if (!hurt.includes(v)) hurt.push(v);
  const isBack = noteValue(n, N_BACK) !== null;
  if (isBack) gainOrbs(battle, n, n.teamId, NUSUBI.refund, x.name);
  const hits = NUSUBI.hits + (isBack ? NUSUBI.extraHits : 0);
  for (let i = 1; i <= hits && isUp(n) && isUp(v); i++) {
    await battle.withinResolution({ id: "HIT:" + x.name + "#" + i, type: "HIT" }, () =>
      battle.damage(n, v, n.prop("atk") * NUSUBI.ratio / 100, DamageType.NORMAL, 1, null));
    if (isUp(n) && isUp(v)) stealStat(battle, n, v, x.name);
  }
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== HONOR) return null;
  return { kind: "NUSUBI558_HONOR", run: (battle, n, hurt, primary) => honorAmongThieves(battle, n, x, hurt, primary) };
}

// ───────────────────────── installation ─────────────────────────

function installOn(battle: any, n: Entity): void {
  watchPushes(battle, n);
  watchStatuses(battle, n);
  const id = (what: string): string => "betting:558:" + what + ":" + n.id;
  registerOwnerHandler(battle, id("damaged"), n.id, EV.AFTER_DAMAGE, ctx => onDamaged(battle, n, ctx), "ALL");
  registerOwnerHandler(battle, id("cooldown"), n.id, EV.TURN_END, ctx => tickCooldown(n, ctx), "SELF", { passive: false });
  if (!battle.bus.hasHandler(id("return"))) {
    battle.bus.register({ id: id("return"), ownerId: n.id, code: EV.TURN_START, range: "SELF", priority: RETURN_PRIORITY, passive: false,
      fn: async (ctx: any) => {
        if (ctx?.actor?.id !== n.id || !isAway(n)) return;
        setNote(n, N_BACK, 1);
        await comeBack(battle, n, "OWN_TURN");
      } });
  }
  ensureGlobalHandler(battle, id("death"), EV.DEATH, async ctx => {
    if (ctx?.target?.id === n.id) clearAway(n);
    else if (isAway(n) && !hasCompany(battle, n)) await comeBack(battle, n, "LAST_ALLY");
    dropLostSouls(battle, n);
  });
  for (const code of [EV.STATUS_EXPIRE, EV.STATUS_REMOVE]) {
    ensureGlobalHandler(battle, id("souls:" + code), code, ctx => { if (ctx?.status === STEAL_ID) dropLostSouls(battle, n); });
  }
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isNusubi);
  if (!units.length) return [];
  installTurnTracker(battle);
  trackActors(battle);
  for (const n of units) installOn(battle, n);
  return units.map(n => ({
    entityId: n.id,
    mechanic: "断予尾: pushed / controlled / hit above 30% max HP ⇒ Steal (the source's 4-piece soul, 2 turns, max 2) and Slip Away until his next turn (+25% max HP, cooldown 2) · 盗亦有道: 4 x 52% + a random stat stolen per hit; 8 hits and 2 onibi back when he just returned",
  }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [TAIL]: { note: "断予尾: 盗取 and 遁离 run in betting-nusubitogami558.ts", patch: { statusRefConditionOnly: [0] } },
    [HONOR]: { note: "盗亦有道: 4 / 8 attacks, the stat steal of the target and the onibi refund run in betting-nusubitogami558.ts (compiled: one steal on every enemy)", patch: { steals: [] } },
  }),
  damageHook,
  install,
};
