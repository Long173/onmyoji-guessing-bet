// compile/betting-shura-kidoumaru396.ts — 修罗鬼童丸 (SP 396, Global "Shura Kidoumaru") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 396_01..396_03 (+ upgrade lines), data/kb/buffs.json 3961_1 魂网 (Soul Web) and
// 3962_1 失魂 (Soul Loss), tips_11 唯一效果 (unique per side), tips_17 无法动作, tips_3 控制效果, data/kb/en-text.json,
// data/kb/ai.json row 396, data/kb/duiyi.json AI note, vdlonmyoji hero 396 (same text as the KB).
// Before this module the compiled IR: basic 2 x 62% (correct); skill 2 always gave +40% bar (condition ignored) and inert
// Soul Web / Soul Loss slots; skill 3 always hit one enemy, without the bar lock, the L4 stack or the L5 strike.
//   蚀骸 Corpse Corrosion (396_01) · 2 x 62% ATK (L5, compiled, kept).
//   骨锁拥魂 Bone-Lock Soul Embrace (396_02, 2 onibi, unique per side) · while he has no Soul Web, enemy skills pick another
//        target when there is one. Cast: +40% bar if he has no Soul Web; Soul Loss on the target; +3 Soul Web (L5).
//        Soul Web (mark, max 3): immune to control, damage taken -30% per stack (L4); -1 at the end of his turn and per
//        control effect blocked.
//        Soul Loss (debuff mark, 1 enemy at a time, lasts while he has Soul Web): at the bearer's turn start 80% base
//        chance (L3) that its action is a basic attack on a random ally of its own.
//   迷迹鬼城 Maze Ghost City (396_03, 3 onibi) · with Soul Web: +1 stack (L4) and every enemy is hit; without: the target
//        only. 3 x 95% ATK (L3), 50% lifesteal; the target's bar cannot be changed for 2 of its turns.
//        L5 追猎绝击 Hunting Annihilation Strike: every 2 Soul Web stacks lost, if he is not unable to act: 2 x 49% ATK on
//        every enemy, without the targets' souls.
// AI (hand-written, KB row + duel note): no Soul Web → skill 2, Soul Web → skill 3, onibi short → basic; targets random.
// Readings (unverified):
//   · -30% per stack multiplies between stacks (3 stacks: x 0.343, about -66%; provisional user choice 2026-12-24, not checked in
//     game; the other reading is additive, -90%) and with other damage modifiers.
//   · The bar lock is on the cast target alone, also when the damage hits everyone ("该目标"; only the damage is widened).
//     It has no written chance ⇒ contested by effect RES like every enemy debuff here; so is putting Soul Loss on.
//   · Soul Loss is not in the tips_3 control list ⇒ control immunity does not stop the forced attack. "友方目标" includes
//     the bearer's summons; a bearer without any ally acts normally, one that is unable to act does nothing.
//   · Lost stacks are counted over the whole battle (turn end + blocked controls); a pair completed while he is unable to
//     act is spent without a strike. Stacks lost inside an enemy skill are settled when that skill ends.
//   · Soul Web and Soul Loss end when he dies, without a strike.
//   · "优先选择…以外的目标" also covers basic attacks; a summon is a valid other target. Counters are not affected.
// Not modelled: "对怪物无效" (monster-only); skill-internal random hits (随机敌方目标 loops) still can roll him.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { rollStatusContest } from "../kernel/resist.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus, applyContested,
  shiftBar, noteValue, setNote, targetableFoes, withEnemiesSuppressed, entityById, untargetableInBetting, PERSIST, isVictim
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const SHURA = Object.freeze({
  webCap: 3, webPerCast: 3, webPerUlt: 1, webCut: 0.3, castBar: 0.4,
  forceChance: 0.8,
  ultHits: 3, ultRatio: 95, lifesteal: 0.5, lockTurns: 2,
  strikeEvery: 2, strikeHits: 2, strikeRatio: 0.49,
});
export const WEB_ID = "bet:3961_1", LOSS_ID = "bet:3962_1", LOCK_ID = "bet:396_lock";
const N_KNOWN = "bet:396:web:", N_LOST = "bet:396:lost:", N_FORCED = "bet:396:forced:";
const TRAP = "骨锁拥魂", ULT = "迷迹鬼城", STRIKE = "追猎绝击";

const webDef = () => markDef({ id: WEB_ID, name: "魂网", category: StatusCategory.COMMON_MARK,
  immuneTo: ["CONTROL"], consumeOnImmune: true,
  desc: "【通用、印记】上限3层，保持失魂效果并免疫控制，每层30%减伤；修罗鬼童丸回合结束或受到控制效果时减少1层。" }, StatusBook);
const lossDef = () => markDef({ id: LOSS_ID, name: "失魂", category: StatusCategory.DEBUFF_MARK,
  desc: "【减益、印记】回合开始时，有80%基础概率优先强制普攻随机友方目标（最多1名敌方目标可附加此效果）。" }, StatusBook);
const lockDef = () => markDef({ id: LOCK_ID, name: "迷迹鬼城·锁条", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  locksTimeline: true, dispellable: true, removable: true, desc: "无法受到改变行动条的效果，持续2回合。" }, StatusBook);

export const isShura396 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "396_02") && !!skillById(e, "396_03");
const webOf = (k: Entity): any => k.statuses.find(s => s.def.id === WEB_ID && s.sourceId === k.id) ?? null;
export const webStacks = (k: Entity): number => Number(webOf(k)?.stacks ?? 0);
export const lossOf = (e: Entity): any => e.statuses.find(s => s.def.id === LOSS_ID) ?? null;
/** tips_11: only the first Shura Kidoumaru of a side has a working 骨锁拥魂. */
const isLead = (battle: any, k: Entity): boolean => (battle.teams[k.teamId].members as Entity[]).find(isShura396)?.id === k.id;
const realTurn = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";

// ───────────────────────── Soul Web ─────────────────────────

const knownStacks = (k: Entity): number => Number(noteValue(k, N_KNOWN) ?? 0);

function gainWeb(battle: any, k: Entity, n: number, skill: string): void {
  const after = setStackedStatus(k, webDef(), webStacks(k) + n, SHURA.webCap, k.id, [], PERSIST);
  setNote(k, N_KNOWN, after);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: k.id, status: WEB_ID, name: "魂网", category: StatusCategory.COMMON_MARK, ref: "3961_1", known: true, stacks: after, skill });
}

/** Soul Loss ends with the Soul Web that maintains it (or moves to a new bearer: `keep`). */
function endSoulLoss(battle: any, k: Entity, by: string, keep: Entity | null = null): void {
  for (const e of battle.allEntities() as Entity[]) {
    if (e.id === keep?.id) continue;
    const st = e.statuses.find(s => s.def.id === LOSS_ID && s.sourceId === k.id);
    if (!st || !e.expireStatus(st)) continue;
    battle.trace.push({ t: "STATUS_REMOVE", id: e.id, status: LOSS_ID, name: "失魂", by, src: k.id, skill: TRAP });
  }
}

/** 追猎绝击: 2 x 49% ATK on every enemy, the targets' souls suppressed (his own still work). */
async function strike(battle: any, k: Entity): Promise<void> {
  battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: STRIKE, effect: "魂网减少2层" });
  await withEnemiesSuppressed(battle, k, { soul: true, passive: false }, async () => {
    for (let h = 1; h <= SHURA.strikeHits; h++) {
      await battle.withinResolution({ id: "HIT:" + STRIKE + "#" + h, type: "HIT" }, async () => {
        for (const v of targetableFoes(battle, k)) {
          if (v.alive) await battle.damage(k, v, k.prop("atk") * SHURA.strikeRatio, DamageType.NORMAL, 1, null);
        }
      });
    }
  });
}

/**
 * Books the stacks lost since the last call. A blocked control lowers `stacks` inside the kernel (consumeOnImmune), which
 * raises no event, so the last known count is compared.
 */
async function settleWeb(battle: any, k: Entity): Promise<void> {
  if (!k.alive) return;
  const now = webStacks(k), lost = knownStacks(k) - now;
  if (lost <= 0) return;
  setNote(k, N_KNOWN, now > 0 ? now : null);
  battle.trace.push({ t: "STACKS", id: k.id, status: WEB_ID, name: "魂网", stacks: now, gained: -lost, skill: TRAP });
  if (now <= 0) {
    const st = webOf(k);
    if (st) k.expireStatus(st);
    endSoulLoss(battle, k, "WEB_GONE");
  }
  const total = Number(noteValue(k, N_LOST) ?? 0) + lost;
  setNote(k, N_LOST, total % SHURA.strikeEvery || null);
  for (let i = Math.floor(total / SHURA.strikeEvery); i > 0; i--) {
    if (k.alive && !isActionPrevented(k.statusDefs())) await strike(battle, k);
  }
}

async function onOwnTurnEnd(battle: any, k: Entity, ctx: any): Promise<void> {
  if (!realTurn(ctx)) return;
  const st = webOf(k);
  if (st && st.stacks > 0) st.stacks -= 1;
  await settleWeb(battle, k);
}

function onDeath(battle: any, k: Entity): void {
  const st = webOf(k);
  if (st) k.expireStatus(st);
  setNote(k, N_KNOWN, null);
  setNote(k, N_LOST, null);
  endSoulLoss(battle, k, "SOURCE_DEAD");
}

function cutDamage(k: Entity, ctx: any): void {
  const res = ctx?.result;
  if (ctx?.input?.target?.id !== k.id || !res || res.ignoresModifiers) return;
  const n = webStacks(k);
  if (n > 0) res.final *= (1 - SHURA.webCut) ** n;
}

// ───────────────────────── 骨锁拥魂 ─────────────────────────

async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || x?.id !== "396_02" || !isShura396(self)) return false;
  if (!isLead(battle, self)) return true;
  if (webStacks(self) <= 0) shiftBar(battle, self, SHURA.castBar, TRAP);
  if (target?.alive && target.teamId !== self.teamId
    && await applyContested(battle, self, target, lossDef(), null, PERSIST, [], { skill: TRAP, ref: "3962_1" })) {
    endSoulLoss(battle, self, "MOVE", target);
  }
  gainWeb(battle, self, SHURA.webPerCast, TRAP);
  return true;
}

/** Bearer turn start: does Soul Loss take this action? Used by the SKILL_SELECT handler of the same turn. */
function rollSoulLoss(battle: any, ctx: any): void {
  const a: Entity | undefined = ctx?.actor;
  if (!a || !realTurn(ctx)) return;
  if (noteValue(a, N_FORCED) !== null) setNote(a, N_FORCED, null);
  const st = lossOf(a), k = st ? entityById(battle, st.sourceId) : null;
  if (!k?.alive) return;
  const c = rollStatusContest(battle, k, a, st.def, SHURA.forceChance, "shura396_soul_loss:" + a.id, "shura396_soul_loss_resist:" + a.id);
  if (c.outcome === "LAND") setNote(a, N_FORCED, k.id);
  else battle.trace.push({ t: "STATUS_MISS", src: k.id, dst: a.id, status: LOSS_ID, name: "失魂·强制普攻", probability: SHURA.forceChance, skill: TRAP, outcome: c.outcome });
}

const TURN_NODES = new Set(["TURN", "PSEUDO_TURN", "ACTION_ONLY"]);
/** The innermost running turn is a real one (a counter nested in the bearer's turn keeps its own action). */
function inRealTurn(battle: any): boolean {
  const cur = battle.bus.currentEvent;
  const turns = cur === null ? [] : (battle.bus.ancestry(cur) as any[]).filter(n => TURN_NODES.has(n.code));
  return turns.at(-1)?.code === "TURN";
}

/** Living units of the bearer's own side other than itself, summons included. */
const alliesOf = (battle: any, a: Entity): Entity[] =>
  (battle.enemiesOf(1 - a.teamId) as Entity[]).filter(e => e.alive && e.id !== a.id && !untargetableInBetting(e));

function forceBasic(battle: any, ctx: any): void {
  const a: Entity | undefined = ctx?.actor;
  if (!a || noteValue(a, N_FORCED) === null || !inRealTurn(battle)) return;
  setNote(a, N_FORCED, null);
  if (ctx.skill || isActionPrevented(a.statusDefs())) return;
  const basic = a.skills.find((s: any) => s.cost === 0), pool = alliesOf(battle, a);
  if (!basic || !pool.length) return;
  battle.rng.expect("shura396_forced_target:" + a.id);
  ctx.skill = basic;
  ctx.target = battle.rng.pick(pool) ?? pool[0];
  battle.trace.push({ t: "SKILL_FORCED", actor: a.id, by: LOSS_ID, reason: "失魂", skill: basic.name, target: ctx.target.id });
}

// ───────────────────────── "敌方技能将优先选择…以外的目标" ─────────────────────────

/** He is skipped by enemy target picks: working 骨锁拥魂 and no Soul Web. */
export const isHidden = (battle: any, e: Entity): boolean => isShura396(e) && webStacks(e) <= 0 && isLead(battle, e);

const wrapped = new WeakSet<object>();
/** Enemy skills choose from the other candidates first. Wrapped lazily, so summons and replaced skills are covered. */
function avoidHidden(actor: Entity | undefined): void {
  for (const sk of (actor?.skills ?? []) as any[]) {
    if (!sk?.pickTarget || wrapped.has(sk)) continue;
    const pick = sk.pickTarget;
    sk.pickTarget = (battle: any, self: Entity, enemies: Entity[]) => {
      const others = bettingActive() ? enemies.filter(v => v.teamId === self.teamId || !isHidden(battle, v)) : enemies;
      return pick(battle, self, others.length ? others : enemies);
    };
    wrapped.add(sk);
  }
}

// ───────────────────────── 迷迹鬼城 ─────────────────────────

const ultRatio = (x: any): number => Number(x?.damage?.[0]?.ratioMax ?? SHURA.ultRatio) / 100;

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "396_03") return null;
  return {
    kind: "SHURA396_MAZE",
    run: async (battle, k, hurt, primary) => {
      const foes = targetableFoes(battle, k);
      const main = primary?.alive && isVictim(k, primary) ? primary : foes[0];
      if (!main) return;
      const webbed = webStacks(k) > 0;
      if (webbed) gainWeb(battle, k, SHURA.webPerUlt, ULT);
      const victims = webbed ? [main, ...foes.filter(v => v.id !== main.id)] : [main];
      hurt.push(...victims.filter(v => !hurt.includes(v)));
      for (let h = 1; h <= SHURA.ultHits; h++) {
        await battle.withinResolution({ id: "HIT:" + ULT + "#" + h, type: "HIT" }, async () => {
          for (const v of victims) {
            if (v.alive) await battle.damage(k, v, k.prop("atk") * ultRatio(x), DamageType.NORMAL, 1, { ratio: SHURA.lifesteal });
          }
        });
      }
      if (main.alive) {
        const turns = SHURA.lockTurns + (inOwnTurn(battle, main) ? 1 : 0);
        await applyContested(battle, k, main, lockDef(), null, turns, [], { skill: ULT, ref: LOCK_ID });
      }
    },
  };
}

// ───────────────────────── AI ─────────────────────────

/** KB AI row 396 / duel note. */
function ruleSkill(battle: any, k: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isShura396(k)) return null;
  const webbed = webStacks(k) > 0;
  const sk = skillById(k, webbed ? "396_03" : "396_02");
  const why = webbed ? "有魂网" : "无魂网";
  const c = costOf(sk);
  if (!(c > 0) || battle.teams[k.teamId].orbs.canPay(c)) return { skill: sk, rule: "修罗鬼童丸: " + why + " → " + sk.name + " (KB AI)" };
  const basic = skillById(k, "396_01");
  return basic ? { skill: basic, rule: "修罗鬼童丸: " + why + "，鬼火不足 → 蚀骸" } : null;
}

/** Battle of each installed entity (the target hook has no battle argument). */
const BATTLE_OF = new WeakMap<Entity, any>();

function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || !/^396_0[123]$/.test(String(x?.id)) || !isShura396(self)) return null;
  const battle = BATTLE_OF.get(self);
  const pool = cands.filter(v => v.alive && v.teamId !== self.teamId && !untargetableInBetting(v));
  if (!battle || !pool.length) return null;
  battle.rng.expect("shura396_target:" + x.id);
  return { target: battle.rng.pick(pool) ?? pool[0], rule: "修罗鬼童丸: 随机敌方（含召唤物）(KB AI)" };
}

// ───────────────────────── install ─────────────────────────

function installGlobals(battle: any): void {
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:396:roll", EV.TURN_START, (ctx: any) => rollSoulLoss(battle, ctx));
  ensureGlobalHandler(battle, "betting:396:select", EV.SKILL_SELECT, (ctx: any) => {
    avoidHidden(ctx?.actor);
    forceBasic(battle, ctx);
  });
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isShura396);
  if (!units.length) return out;
  installGlobals(battle);
  for (const k of units) {
    BATTLE_OF.set(k, battle);
    // Rules of active skills, not passives: passive suppression does not stop them.
    const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL" = "ALL") =>
      registerOwnerHandler(battle, "betting:396:" + id + ":" + k.id, k.id, code, fn, range, { passive: false });
    reg("cut", EV.BEFORE_DAMAGE, (ctx: any) => cutDamage(k, ctx));
    reg("settle-skill", EV.SKILL_END, () => settleWeb(battle, k));
    reg("settle-action", EV.ACTION_END, () => settleWeb(battle, k));
    reg("turn-end", EV.TURN_END, (ctx: any) => onOwnTurnEnd(battle, k, ctx), "SELF");
    ensureGlobalHandler(battle, "betting:396:death:" + k.id, EV.DEATH, (ctx: any) => { if (ctx?.target?.id === k.id) onDeath(battle, k); });
    out.push({ entityId: k.id, mechanic: "骨锁拥魂 skipped by enemy target picks without Soul Web; cast +40% bar (no Soul Web), Soul Loss (80% base forced basic on an ally), +3 Soul Web (control immunity, −30% damage taken per stack, −1 per own turn end / blocked control) · 迷迹鬼城 3 × 95% (all enemies with Soul Web, +1 stack), 50% lifesteal, 2-turn bar lock on the target; 2 stacks lost ⇒ 2 × 49% on every enemy, no enemy souls · KB AI (hand-written)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "396_02": { note: "骨锁拥魂: conditional +40% bar, Soul Web and Soul Loss run in betting-shura-kidoumaru396.ts (unconditional bar gain and inert 3961_1 / 3962_1 slots removed)", patch: { timeline: [], statusRefConditionOnly: [0, 1, 2, 3], targeting: ["敌方目标"] } },
    "396_03": { note: "迷迹鬼城: all-enemy damage with Soul Web, +1 stack, bar lock and 追猎绝击 run in betting-shura-kidoumaru396.ts (single-target loop replaced by the damage hook, inert 3961_1 slot removed)", patch: { statusRefConditionOnly: [0], targeting: ["敌方目标"] } },
  }),
  damageHook,
  afterCast,
  ruleSkill,
  target,
  install,
};
