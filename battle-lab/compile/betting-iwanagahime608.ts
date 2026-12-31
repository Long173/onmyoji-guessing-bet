// compile/betting-iwanagahime608.ts — 石长姬 (SSR 608, Global "Iwanaga-hime") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 608_01..03 (+ upgrade lines), buffs 6082_1 磐长花 / 6083_1 磐根之佑, tips 6081 还原 / 11 唯一效果,
// data/kb/en-text.json, data/kb/ai.json row 608 (note 追草人: betting-ushinotoki228.ts sends 永恒回响 at a straw doll); vdlonmyoji
// hero 608 (awakened 608_02: shields also at the battle start, absent from the KB), guidemyoji.com profile (same text), 9game.cn /
// ali213.net guides (who cannot be restored). No later rework found up to 2026-12-26.
// Before this module: no blossoms on the unit (the kernel's fatal-damage rule never had a stack to use), so no extra life and no
// coefficient; no records, shields, Restore or damage buff; revivable; 永恒回响 hit its main target twice (330% + 268%).
//   叩岩 (608_01) · 3 x 41% ATK (L5, compiled).
//   磐长纪 (608_02, 0 onibi, unique effect: one per side) · cannot be revived. Battle start: 4 磐长花, each holds 25% of the initial HP
//        (the HP bar is the blossom being lived in: 4 x 25% = 100% in total)
//        and gives +20% coefficient to all skills. Fatal damage uses 1 and gives the HP of the next. At each own turn start the blossoms record
//        the highest crit DMG, coefficient, ATK and crit seen so far; while acting the unit has at least those values (L2 to L5).
//        磐根之佑 on every ally at the battle start and at its own turn starts: shield of 24% initial ATK, undispellable, the old one
//        is removed at the bearer's turn start. Cast: Restore another shikigami to its battle-start state.
//   永恒回响 (608_03, 3 onibi) · 598% ATK on the target (L4), 268% on every other enemy (L5); every ally with 磐根之佑 gives the other
//        allies +2% damage for 1 turn.
//   AI (KB row, compiled, kept) · 永恒回响 on the highest current HP, onibi-short 叩岩. 磐长纪 is never cast: the row has skill 3 only.
// Readings (unverified):
//   · User ruling 2026-12-31: the initial HP is split into the 4 blossoms, 100% in total. Max HP is therefore 25% of the initial HP (healing
//     refills the current blossom only) and the 4th fatal damage defeats.
//   · User ruling 2026-12-31: +20% = 20 percentage points per blossom on every hit (598% → 678% with 4, each 叩岩 hit 41% → 121%), as in the other kits.
//   · Records stay while at least 1 blossom is left (which blossom is used first is not stated); with none left they are gone.
//   · "同步为最大值" raises a value to the record for that action (out-of-turn ones too) and never lowers it.
//   · "友方" includes Iwanagahime and summons; the +2% goes to the others only, does not add up with itself and can be dispelled.
//   · Restore: the record is taken when the first action starts (own 先机 and other battle-start effects included). Stats, statuses
//     and marks go back, current HP does not (not in the text). Not on Iwanagahime of either side, summons or fallen units.
//   · These rules belong to an active skill: sealing passives does not stop them. A second copy on the side has none of them.
// Not modelled: Restore of shields and of counters that other kits keep outside statuses (the AI never casts it).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import type { StatusDef } from "../kernel/status.ts";
import { StatusBook } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, ensureGlobalHandler, isSummonUnit, isVictim, markDef, noteValue, PERSIST, registerOwnerHandler, setNote,
  setStackedStatus, skillById, stacksOn, targetableFoes,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";
import { settleCuts } from "./betting-syaoran588.ts";

export const IWANAGA = Object.freeze({
  blossoms: 4, hpShare: 0.25, coefficient: 0.2, shield: 0.24,
  basicHits: 3, basic: 0.41, main: 5.98, others: 2.68, damagePerShield: 0.02, buffTurns: 1,
});
export const BLOSSOM_ID = "bet:6082_1", ROOTED_ID = "bet:608_rooted", ECHO_ID = "bet:608_echo";
const BASIC = "608_01", CHRONICLE = "608_02", ECHO = "608_03";
const BLOSSOM = "磐长花", BLESSING = "磐根之佑", CHRONICLE_NAME = "磐长纪", ECHO_NAME = "永恒回响";
const SHIELD_TAG = "blessing608", SYNC = "bet:608:sync";
const N_RECORD = "608:record=", N_HP = "608:hp=";
/** Handler priorities: higher runs first. The blossoms come after allies that prevent a defeat (as in kernel/lethal-consume.ts). */
const FIRST = 1000, AFTER_GUARDS = -5;

const blossomDef = (): StatusDef => markDef({ id: BLOSSOM_ID, name: BLOSSOM, category: StatusCategory.BUFF_MARK,
  desc: "【增益、印记】每朵储存25%石长姬初始生命并使石长姬所有技能伤害系数提升20%。" }, StatusBook);
const rootedDef = (): StatusDef => markDef({ id: ROOTED_ID, name: CHRONICLE_NAME, category: StatusCategory.COMMON_MARK, blocksRevive: true,
  desc: "无法被复活。" }, StatusBook);
const echoDef = (): StatusDef => markDef({ id: ECHO_ID, name: ECHO_NAME, category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "友方每存在1个磐根之佑，造成伤害提升2%，持续1个回合。" }, StatusBook);

export const isIwanaga = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, CHRONICLE) && !!skillById(e, ECHO);
export const blossoms = (e: Entity): number => stacksOn(e, BLOSSOM_ID, e.id);
/** Unique effect: the first copy of a side. */
const leadOf = (battle: any, teamId: number): Entity | undefined => (battle.teams[teamId].members as Entity[]).find(isIwanaga);

// ───────────────────────── blossoms: records, sync, fatal damage ─────────────────────────

interface Records { readonly crid: number; readonly coefficient: number; readonly atk: number; readonly cri: number }
const NO_RECORDS: Records = Object.freeze({ crid: 0, coefficient: 0, atk: 0, cri: 0 });
const SYNCED = ["crid", "atk", "cri"] as const;

const recordsOf = (e: Entity): Records => {
  const text = blossoms(e) > 0 ? noteValue(e, N_RECORD) : null;
  return text === null ? NO_RECORDS : JSON.parse(text);
};
const currentCoefficient = (e: Entity): number => IWANAGA.coefficient * blossoms(e);
/** Coefficient bonus (1 = 100% ATK) of the running cast. */
const coefficientOf = (e: Entity): number => Math.max(currentCoefficient(e), recordsOf(e).coefficient);

function takeRecords(e: Entity): void {
  if (blossoms(e) === 0) return;
  const old = recordsOf(e);
  setNote(e, N_RECORD, JSON.stringify({
    crid: Math.max(old.crid, e.prop("crid")), coefficient: Math.max(old.coefficient, currentCoefficient(e)),
    atk: Math.max(old.atk, e.prop("atk")), cri: Math.max(old.cri, e.prop("cri")),
  }));
}

/** Raises crit DMG, ATK and crit to the records until the action ends. */
function sync(e: Entity): void {
  e.removeModifiersBySource(SYNC);
  const records = recordsOf(e);
  for (const prop of SYNCED) {
    const missing = records[prop] - e.prop(prop);
    const rate = 1 + e.effects.filter(x => x.prop === prop && x.mode === "ADD_RATE").reduce((sum, x) => sum + x.value, 0);
    if (missing > 0 && rate > 0) e.addModifier({ prop, value: missing / rate, mode: "FIXED", source: SYNC + ":" + prop });
  }
}

/** Actions of one unit running inside each other (a counter during its own turn): the sync ends with the outermost. */
const depth = new WeakMap<Entity, number>();
function onAction(e: Entity, step: 1 | -1): void {
  const level = Math.max(0, (depth.get(e) ?? 0) + step);
  depth.set(e, level);
  if (level > 0) sync(e); else e.removeModifiersBySource(SYNC);
}

function onFatal(battle: any, e: Entity, hook: any): void {
  if (hook?.target?.id !== e.id || hook.prevented) return;
  const from = blossoms(e);
  if (from === 0) return;
  setStackedStatus(e, blossomDef(), from - 1, IWANAGA.blossoms, e.id, []);
  if (from === 1) return;   // the last blossom was the HP bar itself
  const hpBefore = e.hp;
  e.hp = Math.min(e.maxHp, Math.max(1, Number(noteValue(e, N_HP)) * IWANAGA.hpShare));
  e.hpZero = false;
  hook.prevented = true;
  battle.trace.push({ t: "LETHAL_CONSUME", id: e.id, status: BLOSSOM_ID, consumed: 1, left: from - 1, hpBefore: GameMath.display(hpBefore), hpAfter: GameMath.display(e.hp), clause: "受到致命伤害时，消耗1朵磐长花，获得其中的生命" });
}

function onBattleStart(battle: any, e: Entity): void {
  if (e.hasStatus(ROOTED_ID)) return;
  setNote(e, N_HP, e.maxHp);
  e.maxHp *= IWANAGA.hpShare;
  e.hp = Math.min(e.hp, e.maxHp);
  e.addStatus(rootedDef(), e.id, 1, PERSIST, [], 1);
  setStackedStatus(e, blossomDef(), IWANAGA.blossoms, IWANAGA.blossoms, e.id, []);
  battle.trace.push({ t: "STATUS_APPLY", src: e.id, dst: e.id, status: BLOSSOM_ID, name: BLOSSOM, category: StatusCategory.BUFF_MARK, duration: PERSIST, ref: BLOSSOM_ID, known: true, tag: null, skill: CHRONICLE_NAME, stacks: IWANAGA.blossoms });
  for (const a of battle.teams[e.teamId].aliveAll() as Entity[]) bless(battle, e, a);
}

// ───────────────────────── 磐根之佑 ─────────────────────────

const blessingsOn = (e: Entity): any[] => e.shields.filter(s => !s.broken && String(s.id).startsWith("sh_" + SHIELD_TAG + "_"));
/** Shield points of 磐根之佑 left on `e`. */
export const blessingOf = (e: Entity): number => blessingsOn(e).reduce((sum, s) => sum + s.value, 0);

function bless(battle: any, e: Entity, a: Entity): void {
  const value = Number(e.base.atk) * IWANAGA.shield;
  a.addShield({ value, sourceId: e.id, dispellable: false, tag: SHIELD_TAG });
  battle.trace.push({ t: "SHIELD_APPLY", src: e.id, dst: a.id, value: GameMath.display(value), base: "initial ATK", ratio: IWANAGA.shield * 100, skill: CHRONICLE_NAME, reason: BLESSING });
}

function onTurnStart(battle: any, actor: Entity | undefined): void {
  if (!actor?.alive) return;
  for (const s of blessingsOn(actor)) {
    s.broken = true;
    battle.trace.push({ t: "SHIELD_EXPIRE", id: actor.id, shield: s.id, remaining: GameMath.display(s.value) });
  }
  const lead = leadOf(battle, actor.teamId);
  if (lead?.alive) bless(battle, lead, actor);
}

// ───────────────────────── Restore ─────────────────────────

interface Snapshot {
  readonly base: Record<string, number>; readonly maxHp: number;
  readonly statuses: ReadonlyArray<{ def: StatusDef; sourceId: number; stacks: number; cap: number | null; remaining: number; effects: any[] }>;
  readonly modifiers: Entity["effects"];
}
const snapshots = new WeakMap<object, Map<number, Snapshot>>();

const modifiersOf = (e: Entity): Entity["effects"] => {
  const tags = new Set(e.statuses.flatMap(s => s.effects.map(x => x.tag)));
  return e.effects.filter(x => !tags.has(x.source)).map(x => ({ ...x }));
};
const snapshotOf = (e: Entity): Snapshot => ({
  base: { ...e.base }, maxHp: e.maxHp, modifiers: modifiersOf(e),
  statuses: e.statuses.map(s => ({ def: s.def, sourceId: s.sourceId, stacks: s.stacks, cap: s.cap ?? null, remaining: s.remaining,
    effects: s.effects.map(({ prop, value, mode }) => ({ prop, value, mode })) })),
});

/** Records every shikigami once, before the first turn or action resolves. */
function recordStart(battle: any): void {
  if (snapshots.has(battle)) return;
  snapshots.set(battle, new Map((battle.allEntities() as Entity[]).filter(e => !isSummonUnit(e)).map(e => [e.id, snapshotOf(e)])));
}

function restore(battle: any, e: Entity, v: Entity | undefined): void {
  const start = v && snapshots.get(battle)?.get(v.id);
  if (!v || !start || !v.alive || isIwanaga(v)) return;
  for (const st of [...v.statuses]) v.expireStatus(st);
  settleCuts(battle, v);
  v.base = { ...start.base };
  v.effects = start.modifiers.map(x => ({ ...x }));
  for (const s of start.statuses) v.addStatus(s.def, s.sourceId, s.stacks, s.remaining, s.effects, s.cap);
  v.maxHp = start.maxHp;
  v.hp = Math.min(v.hp, v.maxHp);
  battle.trace.push({ t: "PASSIVE_PROC", actor: e.id, skill: CHRONICLE_NAME, target: v.id, effect: "还原：属性、状态和印记重置为战斗开始时的记录值" });
}

// ───────────────────────── skills ─────────────────────────

async function knock(battle: any, e: Entity, x: any, hurt: Entity[], primary?: Entity): Promise<void> {
  if (!primary) return;
  hurt.push(primary);
  for (let n = 1; n <= IWANAGA.basicHits && primary.alive && e.alive; n++) {
    await battle.withinResolution({ id: `HIT:${x.name}#${n}`, type: "HIT" }, () =>
      battle.damage(e, primary, e.prop("atk") * (IWANAGA.basic + coefficientOf(e)), DamageType.NORMAL, 1, null));
  }
}

/** Segment 1 = the target, segment 2 = the others (readers of the compiled segments see 2 as the all-enemy part). */
async function echo(battle: any, e: Entity, x: any, hurt: Entity[], primary?: Entity): Promise<void> {
  const foes = targetableFoes(battle, e);
  const main = primary?.alive && isVictim(e, primary) ? primary : foes[0];
  if (!main) return;
  const others = foes.filter(v => v.id !== main.id);
  hurt.push(main, ...others);
  const strike = (seg: number, victims: readonly Entity[], ratio: number): Promise<void> =>
    battle.withinResolution({ id: `HIT:${x.name}#${seg}.1`, type: "HIT" }, async () => {
      for (const v of victims) if (v.alive && e.alive) await battle.damage(e, v, e.prop("atk") * (ratio + coefficientOf(e)), DamageType.NORMAL, 1, null);
    });
  await strike(1, [main], IWANAGA.main);
  await strike(2, others, IWANAGA.others);
}

function damageHook(x: any): Hook | null {
  if (!bettingActive() || (x?.id !== BASIC && x?.id !== ECHO)) return null;
  const run = x.id === BASIC ? knock : echo;
  return { kind: "IWANAGAHIME608", run: (battle, e, hurt, primary) => run(battle, e, x, hurt, primary) };
}

function resonate(battle: any, e: Entity): void {
  const allies = battle.teams[e.teamId].aliveAll() as Entity[];
  const shields = allies.filter(a => blessingOf(a) > 0).length;
  if (shields === 0) return;
  for (const a of allies.filter(o => o.id !== e.id)) {
    const turns = IWANAGA.buffTurns + (inOwnTurn(battle, a) ? 1 : 0);
    setStackedStatus(a, echoDef(), shields, allies.length, e.id, [{ prop: "dmgDealtB", value: IWANAGA.damagePerShield, mode: "FIXED" }], turns);
    battle.trace.push({ t: "STATUS_APPLY", src: e.id, dst: a.id, status: ECHO_ID, name: ECHO_NAME, category: StatusCategory.BUFF_STATE, duration: IWANAGA.buffTurns, ref: ECHO_ID, known: true, tag: null, skill: ECHO_NAME, stacks: shields });
  }
}

function afterCast(battle: any, e: Entity, x: any, target?: Entity): boolean {
  if (!bettingActive() || (x?.id !== CHRONICLE && x?.id !== ECHO) || !isIwanaga(e)) return false;
  if (x.id === ECHO) resonate(battle, e);
  else if (leadOf(battle, e.teamId)?.id === e.id) restore(battle, e, target);
  return true;
}

// ───────────────────────── installation ─────────────────────────

const isLead = (battle: any, e: Entity): boolean => leadOf(battle, e.teamId)?.id === e.id;

function installShared(battle: any): void {
  installTurnTracker(battle);
  for (const [what, code] of [["turn", EV.TURN_START], ["action", EV.SKILL_SELECT]] as const) {
    const id = "betting:608:record-" + what;
    if (battle.bus.hasHandler(id)) continue;
    battle.bus.register({ id, ownerId: 0, code, range: "ALL", priority: FIRST, passive: false, fn: async () => recordStart(battle) });
  }
  ensureGlobalHandler(battle, "betting:608:blessing", EV.TURN_START, ctx => onTurnStart(battle, ctx?.actor));
}

function installLead(battle: any, e: Entity): void {
  const own = (what: string, code: string, fn: (ctx: any) => void): void =>
    registerOwnerHandler(battle, `betting:608:${what}:${e.id}`, e.id, code, fn, "SELF", { passive: false });
  own("start", EV.BATTLE_START, () => onBattleStart(battle, e));
  own("records", EV.TURN_START, () => takeRecords(e));
  own("sync", EV.SKILL_SELECT, () => onAction(e, 1));
  own("sync-end", EV.ACTION_END, () => onAction(e, -1));
  const id = "betting:608:fatal:" + e.id;
  if (battle.bus.hasHandler(id)) return;
  battle.bus.register({ id, ownerId: e.id, code: EV.DEATH_PREVENTION, range: "ALL", priority: AFTER_GUARDS, passive: false, fn: async (hook: any) => { onFatal(battle, e, hook); } });
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isIwanaga);
  if (!units.length) return [];
  blossomDef(); rootedDef(); echoDef();
  installShared(battle);
  return units.map(e => {
    if (!isLead(battle, e)) return { entityId: e.id, mechanic: "叩岩 / 永恒回响 without 磐长纪 (unique effect, another copy of the side runs it)" };
    installLead(battle, e);
    return { entityId: e.id, mechanic: "4 磐长花 of 25% initial HP each, 100% in total (fatal damage uses 1; +20 points of coefficient each; records of crit DMG / coefficient / ATK / crit synced while acting), no revive · 磐根之佑 24% ATK on allies at the battle start and their turn starts · 永恒回响 598% / 268%, +2% damage per shield to other allies" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [CHRONICLE]: { note: "磐长纪: blossoms, records, shields and Restore run in betting-iwanagahime608.ts (the kernel's fatal-damage rule reads the compiled status, which nothing applies)", patch: { statusRefConditionOnly: [0, 1, 2], lethalConsume: null, targeting: ["友方单位"] } },
    [ECHO]: { note: "永恒回响: one 598% hit on the target and 268% on the others, [buff_6083_1] is counted, not applied (betting-iwanagahime608.ts)", patch: { statusRefConditionOnly: [0] } },
  }),
  damageHook,
  afterCast,
  install,
};
