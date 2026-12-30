// compile/betting-ceramic-frog250.ts — 青蛙瓷器 (R 250, Global "Jikikaeru") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 250_01..250_03 (+ upgrade lines), tips_20 恢复, data/kb/en-text.json (Global, same
// meaning); data/kb/ai.json row 250 + data/kb/duiyi.json AI note; vdlonmyoji hero/250.json (awakening = the passive 转运,
// same text as the KB; no extra sub-skills). Dice → attacks: kamigame.jp 磁器蛙 page, 2026-12-24 (absent from the KB):
// "サイコロの出目で攻撃回数が決まる … 最大6連続攻撃, 294%" = one die, 1 to 6 attacks of 49%.
// Before this module 岭上开花 always hit once, 转运 did nothing, and the target was the highest absolute HP.
//   出千 (250_01) · 125% ATK (L5) on the target (compiled, kept; KB target: a unit below 20% HP first).
//   转运 (250_02, passive, sealed by passive suppression) · when defeated, casts 岭上开花 once for free on every enemy
//        (one die each). If at least two dice show the same number he revives at once and recovers 10% of max HP x the
//        lowest matching number; the cooldown is the highest matching number.
//   岭上开花 (250_03, 1 onibi) · rolls a die on the target: that many attacks of 59% ATK (L5).
//   AI (KB + duel note) · 岭上开花 whenever affordable (compiled), on the enemy with the highest HP ratio.
// Readings (unverified — listed in the coverage note):
//   · The die is fair. A die counts with its full number even when its target falls before the last attack.
//   · "每个敌方" includes targetable summons. With a single enemy there is one die: no revive.
//   · The cooldown is in his own turns, counted at his real turn ends (the turn he fell in excluded); on cooldown the whole
//     passive (casts included) is off. Without a pair no cooldown starts.
//   · The casts of the defeated frog do not trigger his own souls (engine rule: a defeated owner's effects are off).
//   · A revive block stops the revive only, not the casts.
//   · No enemy above 40% HP: still the highest HP ratio. Equal ratios: the highest HP.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV } from "../kernel/types.ts";
import { applySelfRevive } from "../kernel/self-revive.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import { bettingActive, isSummonUnit, skillById, registerOwnerHandler, targetableFoes, noteValue, setNote } from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const FROG = Object.freeze({ faces: 6, hitRatio: 59, healPerPoint: 10 });
const CD_NOTE = "frog250:cooldown=", SKIP_NOTE = "frog250:cooldown-skip=";
const LUCK = "转运", BLOOM = "岭上开花";

export const isFrog = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "250_02") && !!skillById(e, "250_03");
/** Own turns left before 转运 works again. */
export const luckCooldownOf = (e: Entity): number => Number(noteValue(e, CD_NOTE) ?? 0);

/** Numbers shown by at least two dice. */
export const matchingNumbers = (dice: readonly number[]): number[] =>
  [...new Set(dice)].filter(n => dice.filter(d => d === n).length >= 2);

/** Last die of each frog (read right after a cast by 转运). */
const lastDie = new WeakMap<Entity, number>();

// ───────────────────────── 岭上开花 ─────────────────────────

function damageHook(x: any): Hook | null {
  if (!bettingActive() || x?.id !== "250_03") return null;
  const name = x.name ?? BLOOM;
  return {
    kind: "FROG250_DICE",
    run: async (battle, k, hurt, primary) => {
      const v = primary;
      if (!v?.alive || v.teamId === k.teamId) return;
      if (!hurt.includes(v)) hurt.push(v);
      battle.rng.expect("dice:" + name);
      const die = battle.rng.int(1, FROG.faces);
      lastDie.set(k, die);
      battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: name, effect: "骰子点数 " + die + "：攻击" + die + "次", target: v.id, die });
      const ratio = Number(x.damage?.[0]?.ratioMax ?? x.damage?.[0]?.ratio ?? FROG.hitRatio) / 100;
      const castDefeated = !k.alive;   // free cast of 转运
      for (let h = 1; h <= die && v.alive && (k.alive || castDefeated); h++) {
        await battle.withinResolution({ id: "HIT:" + name + "#" + h, type: "HIT" },
          () => battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL, 1, null));
      }
    },
  };
}

// ───────────────────────── 转运 ─────────────────────────

/** One free 岭上开花 on every enemy; returns the dice. */
async function rollOnEveryEnemy(battle: any, k: Entity): Promise<number[]> {
  const sk = skillById(k, "250_03");
  const dice: number[] = [];
  for (const v of targetableFoes(battle, k)) {
    if (!v.alive) continue;
    lastDie.delete(k);
    battle.trace.push({ t: "SUBCAST", actor: k.id, ref: "250_03", skill: sk.name, target: v.id, free: true, clause: "阵亡时，对每个敌方免消耗施放1次『岭上开花』" });
    await battle.withinResolution({ id: "SKILL:" + sk.name, type: "SKILL" }, () => sk.execute(battle, k, v, undefined, { free: true }));
    const die = lastDie.get(k);
    if (die !== undefined) dice.push(die);
  }
  return dice;
}

async function onDefeated(battle: any, k: Entity): Promise<void> {
  if (!k.dead || luckCooldownOf(k) > 0) return;
  // One resolution for the casts and the revive: the victory check comes after both.
  await battle.withinResolution({ id: "PASSIVE:" + LUCK, type: "SKILL" }, async () => {
    const dice = await rollOnEveryEnemy(battle, k);
    const pairs = matchingNumbers(dice);
    battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: LUCK, effect: "骰子 " + dice.join("/") + (pairs.length ? "：同点，复活" : "：没有同点"), target: k.id, dice });
    if (!pairs.length) return;
    setNote(k, CD_NOTE, Math.max(...pairs));
    setNote(k, SKIP_NOTE, inOwnTurn(battle, k) ? 1 : null);
    await applySelfRevive(battle, k, {
      hpPercent: FROG.healPerPoint * Math.min(...pairs), consumeStacks: false, requireStacks: null, channel: "RECOVER",
      clause: "若有至少两个骰子同点，则立即复活，并使自身恢复等同生命上限10%x最小同点数",
    });
  });
}

/** End of his own real turn: the cooldown counts down (not in the turn it started in). */
function tickCooldown(k: Entity, ctx: any): void {
  if (ctx?.actor?.id !== k.id || !(ctx.type === "NORMAL" || ctx.type === "NEW_TURN")) return;
  if (noteValue(k, SKIP_NOTE) !== null) { setNote(k, SKIP_NOTE, null); return; }
  const left = luckCooldownOf(k);
  if (left > 0) setNote(k, CD_NOTE, left > 1 ? left - 1 : null);
}

// ───────────────────────── AI target, installation ─────────────────────────

/** Duel note: 岭上开花 → the enemy with the highest HP ratio. */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "250_03" || !isFrog(self)) return null;
  const foes = cands.filter(v => v.alive && v.teamId !== self.teamId);
  if (!foes.length) return null;
  const ratio = (v: Entity) => v.hp / v.maxHp;
  const best = foes.reduce((a, b) => (ratio(b) > ratio(a) || (ratio(b) === ratio(a) && b.hp > a.hp) ? b : a));
  return { target: best, rule: "青蛙瓷器: 存在敌方生命大于40%，选择生命比例最高者 (duel note)" };
}

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isFrog);
  if (!units.length) return [];
  installTurnTracker(battle);
  return units.map(k => {
    registerOwnerHandler(battle, "betting:250:luck:" + k.id, k.id, EV.DEATH, () => onDefeated(battle, k));
    registerOwnerHandler(battle, "betting:250:cooldown:" + k.id, k.id, EV.TURN_END, ctx => tickCooldown(k, ctx), "SELF", { passive: false });
    return { entityId: k.id, mechanic: "岭上开花 (1 die: 1-6 attacks of 59%) · 转运 (defeated ⇒ free 岭上开花 on every enemy; two equal dice ⇒ revive with 10% max HP x lowest pair, cooldown = highest pair) · target: highest HP ratio" };
  });
}

export const KIT: BettingKit = { damageHook, target, install };
