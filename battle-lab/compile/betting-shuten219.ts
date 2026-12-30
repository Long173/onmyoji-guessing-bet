// compile/betting-shuten219.ts — 酒吞童子 (SSR 219, Global "Shuten Doji") at max skill level. MAX (betting) mode only.
// (Not 鬼王酒吞童子 341 Demoniac Shuten Doji: that one is betting-shuten.ts.)
//
// Sources: data/kb/shikigami.full.json 219_01..219_03 (+ upgrade lines), buffs 2192_1 狂气 (Madness) / 2193_1 鬼王降临
// (Demon King's Advent), tips_3 控制效果 / tips_7 先机; data/kb/en-text.json (Global, same meaning); data/kb/ai.json
// row 219. Before this module the compiled IR ran one 125% hit, put a 1-turn unknown 2192_1 on him after every attack,
// healed 30% / +50% bar on 狂啸 but removed every status from the whole team ("解除" misparse) and gave an unknown
// 2193_1 (no control immunity, no lifesteal); the passive did nothing and the auto-cast below 30% HP did not exist.
//   鬼葫芦 Demon Gourd (219_01) · 125% ATK (L5, compiled ratio) × (1 + Madness stacks) hits on the target, unless it is
//        a counterattack (then 1 hit). A target that dies mid-attack: the remaining hits go to random living enemies.
//        Inside Demon King's Advent every hit carries 30% (L5) lifesteal.
//   狂气 Madness (219_02, passive, sealed by passive suppression) · end of each of his actions: 50% +1 stack; attacked
//        by an enemy: 25% +1 stack (one roll per enemy attack, not per hit); max 4, undispellable. L4: each stack
//        −15% damage taken (L2 5% / L3 10% superseded) ⇒ up to −60%. L5 Upper Hand: +2 stacks.
//   狂啸 Mad Roar (219_03, 3 onibi) · his turn start: controlled ⇒ every control removed (Frostbite cannot be) and +1
//        Madness. Cast: heal 30% max HP and +50% bar (compiled, kept), then Demon King's Advent for 3 of his turns
//        (casting turn included): immune to controls and banishment, attacks carry lifesteal 30% (L5). End of any turn:
//        below 30% HP and not in Advent ⇒ every control removed and the same effects at once (no onibi, out of turn).
//   AI (KB) · HP above 25% ⇒ Demon Gourd, below ⇒ Mad Roar; Demon Gourd prefers targets above 40% HP (compiled, kept).
// Readings (unverified — listed in the coverage note):
//   · The auto-cast below 30% HP costs no onibi and is not an action (no "end of action" Madness roll, no skill-cast
//     soul triggers); it is not stopped by passive suppression (a line of the active skill), nor is the turn-start
//     control removal.
//   · "End of action" counts every action of his (counterattacks included, also a turn he could not act).
//   · Counterattack = a counter started through the engine's counterAttack (souls, Mannendake, ...); a counter forced
//     by Hoshiguma's Target of All mark is not recognised and keeps the extra hits.
//   · Remaining hits after the target dies are re-targeted at random (not stopped).
//   · Madness damage reduction stays on the stacks while his passive is sealed (only the gains stop).
//   · Demon King's Advent is an ordinary (dispellable) buff mark: the KB does not say it cannot be dispelled.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { healTarget } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, noteValue, setNote, setStackedStatus,
  stacksOn, controlsOn, shiftBar, untargetableInBetting, STATUS_TICK_TAG, isVictim
} from "./betting-shared.ts";
import { currentHit } from "./betting-scope.ts";
import { randomHitTarget } from "./betting-random-hit.ts";

export const SHUTEN219 = Object.freeze({
  basicRatio: 125, madCap: 4, madCut: 0.15, actionEndP: 0.5, attackedP: 0.25, upperHand: 2, turnStartGain: 1,
  roarHeal: 0.3, roarBar: 0.5, adventTurns: 3, lifesteal: 0.3, autoHp: 0.3,
});
export const MADNESS_ID = "bet:2192_1", ADVENT_ID = "bet:2193_1";
const N_ATTACKED = "219:attacked:";
const UNREMOVABLE = new Set(["frost"]);   // tips_3: 霜冻无法被解除

const madnessDef = () => markDef({ id: MADNESS_ID, name: "狂气", category: StatusCategory.BUFF_STATE,
  desc: "【增益、状态】不可驱散，增加『鬼葫芦』攻击次数。上限4层，每层使自身受到的伤害减少15%。" }, StatusBook);
const adventDef = () => markDef({ id: ADVENT_ID, name: "鬼王降临", category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, immuneTo: ["CONTROL", "BANISH"],
  desc: "【增益、印记】免疫所有控制效果和放逐，攻击将附带30%吸血。" } as any, StatusBook);

export const isShuten219 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "219_02") && !!skillById(e, "219_03");
export const madness = (k: Entity): number => stacksOn(k, MADNESS_ID, k.id);
export const inAdvent = (k: Entity): boolean => k.statuses.some(s => s.def.id === ADVENT_ID);

/** Shuten Doji units currently counterattacking through battle.counterAttack (per battle). */
const COUNTERING = new WeakMap<object, Set<number>>();
export const isCountering = (battle: any, k: Entity): boolean => !!COUNTERING.get(battle)?.has(k.id);

// ───────────────────────── Madness ─────────────────────────

/** +n Madness (max 4, −15% damage taken per stack). */
export function madnessGain(battle: any, k: Entity, n: number, why: string): number {
  if (!k.alive) return madness(k);
  const next = setStackedStatus(k, madnessDef(), madness(k) + n, SHUTEN219.madCap, k.id, [
    { prop: "dmgTakenD", value: -SHUTEN219.madCut, mode: "FIXED" },
  ]);
  battle.trace.push({ t: "STACKS", id: k.id, status: MADNESS_ID, name: "狂气", stacks: next, gained: n, skill: why });
  return next;
}

/** A chance roll for one Madness stack (no roll at the cap). */
function rollMadness(battle: any, k: Entity, p: number, tag: string, why: string): void {
  if (!k.alive || madness(k) >= SHUTEN219.madCap) return;
  battle.rng.expect("219_madness:" + tag);
  if (battle.rng.testHit(p)) madnessGain(battle, k, 1, why);
}

/** 受到攻击时: one 25% roll per enemy attack (multi-hit attacks roll once). */
function onAttacked(battle: any, k: Entity, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target;
  if (!src || dst?.id !== k.id || !k.alive || src.teamId === k.teamId) return;
  const t = ctx?.result?.type ?? ctx?.input?.type;
  const tag = String(ctx.input.skillTag ?? "");
  if (t === DamageType.CONDUCTION || t === DamageType.INDIRECT || tag.startsWith("soul:") || tag.startsWith("reflect:") || tag.startsWith(STATUS_TICK_TAG)) return;
  const key = battle.turn + ":" + src.id + ":" + (currentHit(battle).skill ?? "-");
  if (noteValue(k, N_ATTACKED) === key) return;
  setNote(k, N_ATTACKED, key);
  rollMadness(battle, k, SHUTEN219.attackedP, "attacked", "狂气·受到攻击");
}

// ───────────────────────── Mad Roar ─────────────────────────

/** 解除: every control on him except Frostbite. Returns how many were removed. */
function removeControls(battle: any, k: Entity, skill: string): number {
  let n = 0;
  for (const st of controlsOn(k)) {
    if (UNREMOVABLE.has(st.def.id) || !k.expireStatus(st)) continue;
    n++;
    battle.trace.push({ t: "STATUS_REMOVE", id: k.id, status: st.def.id, name: st.def.name, by: "REMOVE", side: "ALLY", what: "CONTROL", src: k.id, skill });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: k, status: st.def.id, name: st.def.name, by: "REMOVE", side: "ALLY", what: "CONTROL", src: k.id, skill }, k.id, k.teamId);
  }
  return n;
}

/** Demon King's Advent for 3 of his turns (a recast refreshes it). */
export function enterAdvent(battle: any, k: Entity, skill: string): void {
  for (const st of [...k.statuses]) if (st.def.id === ADVENT_ID) k.expireStatus(st);
  const def = adventDef();
  const st = k.addStatus(def, k.id, 1, SHUTEN219.adventTurns, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: k.id, dst: k.id, status: ADVENT_ID, name: def.name, category: def.category, duration: SHUTEN219.adventTurns, ref: "2193_1", known: true, tag: (st as any)?.tag ?? null, skill });
}

/** End of any turn: below 30% HP and not in Advent ⇒ controls removed, heal 30%, +50% bar, Advent (free, out of turn). */
export async function autoRoar(battle: any, k: Entity, why: string): Promise<boolean> {
  if (!k.alive || !(k.hp / k.maxHp < SHUTEN219.autoHp) || inAdvent(k)) return false;
  const removed = removeControls(battle, k, "狂啸");
  battle.trace.push({ t: "SKILL_CAST", actor: k.id, skill: "狂啸", cost: 0, target: k.id, hits: 0, outOfTurn: true, reason: why, removedControls: removed });
  await healTarget(battle, k, k, k.maxHp * SHUTEN219.roarHeal);
  shiftBar(battle, k, SHUTEN219.roarBar, "狂啸");
  enterAdvent(battle, k, "狂啸·自动");
  await battle.drainEvents();
  return true;
}

// ───────────────────────── kit hooks ─────────────────────────

/** Demon Gourd: (1 + Madness) hits unless countering; Advent ⇒ 30% lifesteal per hit. */
function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "219_01") return null;
  const name = x.name ?? "鬼葫芦";
  return {
    kind: "SHUTEN219_GOURD",
    run: async (battle, k, hurt, primary) => {
      const ratio = Number(x.damage?.[0]?.ratioMax ?? x.damage?.[0]?.ratio ?? SHUTEN219.basicRatio) / 100;
      const mine = isShuten219(k);
      const counter = mine && isCountering(battle, k);
      const hits = 1 + (mine && !counter ? madness(k) : 0);
      const ls = mine && inAdvent(k) ? { ratio: SHUTEN219.lifesteal } : null;
      if (hits > 1 || counter) battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: name, effect: hits + " hits", madness: madness(k), counter });
      let v: Entity | null = primary?.alive && isVictim(k, primary) ? primary : null;
      for (let h = 0; h < hits && k.alive; h++) {
        if (!v?.alive) {
          const pool = (battle.enemiesOf(k.teamId) as Entity[]).filter(e => e.alive && !untargetableInBetting(e));
          if (!pool.length) break;
          if (h === 0) v = pool[0];
          else { battle.rng.expect("hit_target:" + name + "#" + (h + 1)); v = randomHitTarget(battle, k, battle.rng.pick(pool) as Entity); }
        }
        const t = v!;
        if (!hurt.includes(t)) hurt.push(t);
        await battle.withinResolution({ id: "HIT:" + name + "#" + (h + 1), type: "HIT" },
          () => battle.damage(k, t, k.prop("atk") * ratio, DamageType.NORMAL, 1, ls));
      }
    },
  };
}

/** Mad Roar cast: the compiled heal / bar ran; enter Demon King's Advent. */
function afterCast(battle: any, self: Entity, x: any): boolean {
  if (!bettingActive() || !isShuten219(self) || x?.id !== "219_03") return false;
  enterAdvent(battle, self, x.name ?? "狂啸");
  return true;
}

/** Counterattacks through the engine path are remembered while they run (Demon Gourd then hits once). */
function trackCounters(battle: any): void {
  if (COUNTERING.has(battle) || typeof battle.counterAttack !== "function") return;
  const set = new Set<number>();
  COUNTERING.set(battle, set);
  const orig = battle.counterAttack.bind(battle);
  battle.counterAttack = async (defender: Entity, attackerId: number): Promise<boolean> => {
    if (!bettingActive() || !defender || !isShuten219(defender) || set.has(defender.id)) return orig(defender, attackerId);
    set.add(defender.id);
    try { return await orig(defender, attackerId); } finally { set.delete(defender.id); }
  };
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const ks = entities.filter(isShuten219);
  if (!ks.length) return out;
  trackCounters(battle);
  for (const k of ks) {
    const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive: boolean) =>
      registerOwnerHandler(battle, "betting:219:" + id + ":" + k.id, k.id, code, fn, range, { passive });
    // 狂气 L5 先机: +2 Madness.
    reg("senki", EV.BATTLE_START, () => { madnessGain(battle, k, SHUTEN219.upperHand, "狂气·先机"); }, "SELF", true);
    // 狂气: end of each of his actions, 50% +1.
    reg("action-end", EV.ACTION_END, (ctx: any) => {
      if (ctx?.actor?.id === k.id) rollMadness(battle, k, SHUTEN219.actionEndP, "action", "狂气·行动结束");
    }, "SELF", true);
    // 狂气: attacked by an enemy, 25% +1 (once per attack).
    reg("attacked", EV.AFTER_DAMAGE, (ctx: any) => onAttacked(battle, k, ctx), "ALL", true);
    // 狂啸: his turn start, controlled ⇒ controls removed + 1 Madness.
    reg("turn-start", EV.TURN_START, (ctx: any) => {
      if (ctx?.actor?.id !== k.id || !k.alive || !controlsOn(k).length) return;
      if (removeControls(battle, k, "狂啸·回合开始") > 0) madnessGain(battle, k, SHUTEN219.turnStartGain, "狂啸·解除控制");
    }, "SELF", false);
    // 狂啸: end of any turn, below 30% HP and not in Advent ⇒ automatic Mad Roar.
    reg("auto-roar", EV.TURN_END, async (ctx: any) => {
      await autoRoar(battle, k, "回合结束 (" + (ctx?.actor?.id ?? "?") + ")：生命低于30%");
    }, "ALL", false);
    out.push({ entityId: k.id, mechanic: "鬼葫芦 125% × (1 + 狂气) hits (1 on a counter), Advent lifesteal 30% · 狂气 (max 4, −15% damage taken per stack; action end 50%, attacked 25%, 先机 +2) · 狂啸 turn start: controls removed + 1 狂气; cast ⇒ 鬼王降临 3 turns (control / banish immunity); below 30% HP at any turn end ⇒ free auto-cast" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "219_01": { note: "鬼葫芦: the extra hits per Madness stack and the Advent lifesteal run in betting-shuten219.ts (compiled 1-turn 2192_1 on every attack removed)", patch: { statusRefConditionOnly: [0] } },
    "219_02": { note: "狂气: stack gains, cap and per-stack damage reduction run in betting-shuten219.ts (compiled status slots removed)", patch: { statusRefConditionOnly: [0, 1, 2] } },
    "219_03": { note: "狂啸: heal 30% / +50% bar compiled (kept); Demon King's Advent, the turn-start control removal and the auto-cast run in betting-shuten219.ts (compiled status slots and the 'remove every ally status' misparse removed)", patch: { statusRefConditionOnly: [0, 1], purge: [] } },
  }),
  damageHook,
  afterCast,
  install,
};
