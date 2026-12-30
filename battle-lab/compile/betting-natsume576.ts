// compile/betting-natsume576.ts — 夏目&猫老师 (collab SSR 576, Global "Natsume & Nyanko-sensei") at max skill level.
// MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 576_01..576_03 (+ upgrade lines); tips_5761 草药 Herb ("上限6株，每株提升10%效果抵抗，
// 消耗时增加5%行动条"), tips_5762 斑 Madara ("出现时攻击敌方全体3次，每次造成攻击45%伤害。攻击后变回猫老师。下次出现时，每次攻击
// 击退敌方5%行动条"); data/kb/ai.json row 576 (cast skill 3, no condition). The vdlonmyoji file has the same three texts,
// no `awake` line and no sub-skill.
// Before this module only the 50% ATK heal ran, on the first ally of the list and without herbs: no herbs, no automatic
// heal, no damage cut, no Madara, and skill 3 paid 2 onibi for nothing.
//   疗愈 Healing (576_01) · uses 1 Herb to heal an ally for 50% ATK (L5), can crit. At the end of any unit's turn, when an
//        ally is below 70% HP, she casts it at once on the ally with the lowest HP ratio.
//   猫老师的守护 (576_02, passive, sealed by passive suppression) · −40% damage taken; after taking damage (100%, L2; once
//        until her next turn start) Nyanko-sensei becomes Madara: 3 attacks of 45% ATK on every enemy, enemy souls ignored
//        (L5); from the 2nd appearance each attack also pushes the enemy 5%. Also at her turn end while she is the only
//        ally alive.
//   疗愈的药草 (576_03, 2 onibi) · battle start and her turn start: Herbs raised to 4. Cast: +2 Herbs, Healing +20% ATK (L4)
//        for 2 turns. L5: 4 or more Herbs ⇒ every ally +24% ATK.
//   草药 Herb · max 6, +10% effect RES each; each one used ⇒ +5% action bar for her.
//   AI (KB, compiled, kept) · skill 3 whenever affordable, else Healing.
// Readings (unverified, listed in the coverage note):
//   · Healing: no Herb ⇒ no heal and no automatic cast; the automatic cast needs her to be able to act (engine rule of
//     follow-up casts) and is not a passive (not sealed); one cast per turn end. The Herb is used
//     before the heal, so the 4th-to-3rd Herb heal is already without the +24% ATK. The normal Healing picks the lowest HP
//     ratio too (the KB has no target rule), herself included; summons are not healed.
//   · Madara resolves at the end of the action that hurt her, like the other counters; any damage counts; hard control at
//     that moment ⇒ no Madara and the "once" is not used up. The turn-end Madara does not use it up either; a living
//     summon also counts as an ally on the field.
//   · "下次出现时" = every appearance from the second on; the push has no resist roll.
//   · The Healing boost is refreshed, not stacked, can be dispelled, and the casting turn does not count. Herbs and the
//     ATK aura cannot be dispelled; the aura ends with her death.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus, stacksOn,
  noteValue, setNote, shiftBar, targetableFoes, passiveSuppressed, withEnemiesSuppressed, PERSIST,
} from "./betting-shared.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";

export const NATSUME = Object.freeze({
  herbCap: 6, herbBase: 4, herbCast: 2, herbRes: 0.10, herbBar: 0.05,
  heal: 0.50, healBoost: 0.20, boostTurns: 2, healBelow: 0.70,
  auraAt: 4, auraAtk: 0.24,
  cut: 0.40, madaraHits: 3, madaraRatio: 45, madaraPush: 0.05,
});
const HEAL_ID = "576_01", GUARD_ID = "576_02", HERB_SKILL_ID = "576_03";
export const HERB_ID = "bet:5761", BOOST_ID = "bet:576_boost", AURA_ID = "bet:576_aura";
const N_USED = "576:madara-used:", N_SEEN = "576:madara-count:";

const herbDef = () => markDef({ id: HERB_ID, name: "草药", category: StatusCategory.BUFF_MARK,
  desc: "上限6株，每株提升10%效果抵抗，消耗时增加5%行动条。" }, StatusBook);
const boostDef = () => markDef({ id: BOOST_ID, name: "疗愈的药草", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, desc: "『疗愈』的治疗量增加攻击的20%，持续2回合。" }, StatusBook);
const auraDef = () => markDef({ id: AURA_ID, name: "疗愈的药草·攻击", category: StatusCategory.BUFF_STATE,
  desc: "草药不少于4株时，友方全体攻击增加24%。" }, StatusBook);

export const isNatsume = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, GUARD_ID) && !!skillById(e, HERB_SKILL_ID);
export const herbsOf = (n: Entity): number => stacksOn(n, HERB_ID, n.id);
export const madaraCount = (n: Entity): number => Number(noteValue(n, N_SEEN) ?? 0);
const ratio = (e: Entity): number => e.hp / e.maxHp;
const isOffField = (e: Entity): boolean => (e.notes ?? []).some(x => x.startsWith("offField:"));
const canAct = (n: Entity): boolean => n.alive && n.hp > 0 && !isActionPrevented(n.statusDefs());

// ───────────────────────── Herbs ─────────────────────────

/** Every living ally holds the +24% ATK aura exactly while she lives with 4 or more Herbs. */
function syncAura(battle: any, n: Entity): void {
  const isOn = n.alive && herbsOf(n) >= NATSUME.auraAt;
  for (const a of battle.teams[n.teamId].members as Entity[]) {
    const held = a.statuses.find(s => s.def.id === AURA_ID && s.sourceId === n.id);
    if (held && !(isOn && a.alive)) a.expireStatus(held);
    if (!held && isOn && a.alive) a.addStatus(auraDef(), n.id, 1, PERSIST, [{ prop: "atk", value: NATSUME.auraAtk, mode: "ADD_RATE" }], 1);
  }
}

export function setHerbs(battle: any, n: Entity, count: number, why: string): void {
  if (!n.alive) return;
  const before = herbsOf(n);
  const now = setStackedStatus(n, herbDef(), count, NATSUME.herbCap, n.id, [{ prop: "efr", value: NATSUME.herbRes, mode: "FIXED" }]);
  if (now !== before) battle.trace.push({ t: "STACKS", id: n.id, status: HERB_ID, name: "草药", from: before, stacks: now, skill: why, ref: "tips_5761" });
  syncAura(battle, n);
}

const refillHerbs = (battle: any, n: Entity, why: string): void => setHerbs(battle, n, Math.max(NATSUME.herbBase, herbsOf(n)), why);

// ───────────────────────── Healing ─────────────────────────

function lowestAlly(allies: Entity[]): Entity | null {
  const pool = allies.filter(a => a.alive && a.caps.receivesHeal && !isOffField(a));
  return pool.length ? pool.reduce((low, a) => (ratio(a) < ratio(low) ? a : low)) : null;
}
const alliesOf = (battle: any, n: Entity): Entity[] => battle.teams[n.teamId].members as Entity[];

async function heal(battle: any, n: Entity, x: any, target?: Entity): Promise<void> {
  // A forced or fallback cast may carry an enemy as target.
  const ally = target?.alive && target.teamId === n.teamId ? target : lowestAlly(alliesOf(battle, n));
  if (!n.alive || !ally) return;
  if (herbsOf(n) < 1) {
    battle.trace.push({ t: "EFFECT_SKIPPED", actor: n.id, skill: x.name, reason: "NO_HERB" });
    return;
  }
  setHerbs(battle, n, herbsOf(n) - 1, x.name);
  shiftBar(battle, n, NATSUME.herbBar, "草药");
  const rate = NATSUME.heal + (n.hasStatus(BOOST_ID) ? NATSUME.healBoost : 0);
  await battle.heal(n, ally, n.prop("atk") * rate, { crit: true });
}

async function autoHeal(battle: any, n: Entity): Promise<void> {
  const low = lowestAlly(alliesOf(battle, n)), sk = skillById(n, HEAL_ID);
  if (!sk || !low || !(ratio(low) < NATSUME.healBelow) || herbsOf(n) < 1 || !canAct(n)) return;
  battle.trace.push({ t: "PASSIVE_PROC", actor: n.id, skill: sk.name, target: low.id, effect: "友方生命低于70%，立即施放疗愈" });
  await battle.runPseudoTurn(n, TurnType.PSEUDO_TURN, { skill: sk, target: low, free: true });
}

// ───────────────────────── Madara ─────────────────────────

/** Natsumes hurt in the running action whose Madara is still to come (per battle). */
const hurtNow = new WeakMap<object, Set<number>>();

function madaraHook(x: any): Hook {
  return {
    kind: "NATSUME576_MADARA",
    run: async (battle, n, hurt) => {
      const seen = madaraCount(n);
      setNote(n, N_SEEN, seen + 1);
      battle.trace.push({ t: "SKILL_VARIANT", actor: n.id, skill: x.name, variant: "斑", appearance: seen + 1 });
      for (let i = 1; i <= NATSUME.madaraHits; i++) {
        await battle.withinResolution({ id: "HIT:" + x.name + "#" + i, type: "HIT" }, async () => {
          for (const v of targetableFoes(battle, n)) {
            if (!n.alive) return;
            if (!v.alive) continue;
            if (!hurt.includes(v)) hurt.push(v);
            await withEnemiesSuppressed(battle, n, { soul: true, passive: false }, () =>
              battle.damage(n, v, n.prop("atk") * NATSUME.madaraRatio / 100, DamageType.NORMAL, 1, null));
            if (seen > 0 && v.alive) shiftBar(battle, v, -NATSUME.madaraPush, "斑");
          }
        });
      }
    },
  };
}

async function summonMadara(battle: any, n: Entity, why: string): Promise<boolean> {
  const sk = skillById(n, GUARD_ID), foe = targetableFoes(battle, n)[0];
  if (!sk || !foe || !canAct(n) || passiveSuppressed(n)) return false;
  battle.trace.push({ t: "PASSIVE_PROC", actor: n.id, skill: sk.name, target: foe.id, effect: why });
  await battle.runPseudoTurn(n, TurnType.PSEUDO_TURN, { skill: sk, target: foe, free: true });
  return true;
}

function noteHurt(battle: any, n: Entity, ctx: any): void {
  if (ctx?.input?.target?.id !== n.id || !(Number(ctx?.result?.final) > 0) || noteValue(n, N_USED) !== null) return;
  hurtNow.set(battle, new Set([...(hurtNow.get(battle) ?? []), n.id]));
}

async function answerHurt(battle: any, n: Entity): Promise<void> {
  const waiting = hurtNow.get(battle);
  if (!waiting?.has(n.id)) return;
  hurtNow.set(battle, new Set([...waiting].filter(id => id !== n.id)));
  if (noteValue(n, N_USED) !== null) return;
  setNote(n, N_USED, 1);
  if (!await summonMadara(battle, n, "受到伤害，猫老师变身为斑")) setNote(n, N_USED, null);
}

function cutDamage(n: Entity, ctx: any): void {
  const res = ctx?.result;
  if (ctx?.input?.target?.id === n.id && res && !res.ignoresModifiers) res.final *= 1 - NATSUME.cut;
}

async function onTurnEnd(battle: any, n: Entity, ctx: any): Promise<void> {
  if (!bettingActive()) return;
  await answerHurt(battle, n);
  await autoHeal(battle, n);
  const isLast = n.alive && (battle.teams[n.teamId].aliveAll() as Entity[]).every(a => a.id === n.id);
  if (ctx?.actor?.id === n.id && isLast) await summonMadara(battle, n, "友方场上仅自身存活，回合结束时猫老师变身为斑");
}

// ───────────────────────── hooks ─────────────────────────

function damageHook(x: any): Hook | null {
  return bettingActive() && x?.id === GUARD_ID ? madaraHook(x) : null;
}

async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || !isNatsume(self)) return false;
  if (x?.id === HEAL_ID) { await heal(battle, self, x, target); return true; }
  if (x?.id !== HERB_SKILL_ID) return false;
  setHerbs(battle, self, herbsOf(self) + NATSUME.herbCast, x.name);
  const turns = NATSUME.boostTurns + (inOwnTurn(battle, self) ? 1 : 0);
  setStackedStatus(self, boostDef(), 1, 1, self.id, [], turns);
  battle.trace.push({ t: "STATUS_APPLY", src: self.id, dst: self.id, status: BOOST_ID, name: "疗愈的药草", category: StatusCategory.BUFF_STATE, duration: turns, known: true, skill: x.name });
  return true;
}

const target: BettingKit["target"] = (self, x, cands) => {
  if (!bettingActive() || x?.id !== HEAL_ID || !isNatsume(self)) return null;
  const low = lowestAlly([self, ...cands.filter(c => c.id !== self.id && c.teamId === self.teamId)]);
  return low ? { target: low, rule: "夏目: 疗愈 → 生命比例最低的友方" } : null;
};

/** 猫老师的守护 is a passive: the AI never picks it. */
const gate = (_battle: any, _self: Entity, sk: any): string | null => ((sk?.ir ?? sk)?.id === GUARD_ID ? "PASSIVE_ONLY" : null);

// ───────────────────────── install ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const units = bettingActive() ? entities.filter(isNatsume) : [];
  if (!units.length) return [];
  installTurnTracker(battle);
  return units.map(n => {
    const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive: boolean) =>
      registerOwnerHandler(battle, "betting:576:" + id + ":" + n.id, n.id, code, fn, range, { passive });
    reg("herb-battle", EV.BATTLE_START, () => refillHerbs(battle, n, "战斗开始"), "SELF", false);
    reg("herb-turn", EV.TURN_START, (ctx: any) => {
      if (ctx?.actor?.id !== n.id) { syncAura(battle, n); return; }
      setNote(n, N_USED, null);
      refillHerbs(battle, n, "回合开始");
    }, "ALL", false);
    reg("cut", EV.BEFORE_DAMAGE, (ctx: any) => cutDamage(n, ctx), "ALL", true);
    reg("hurt", EV.AFTER_DAMAGE, (ctx: any) => noteHurt(battle, n, ctx), "ALL", true);
    reg("madara", EV.ACTION_END, () => answerHurt(battle, n), "ALL", false);
    reg("turn-end", EV.TURN_END, (ctx: any) => onTurnEnd(battle, n, ctx), "ALL", false);
    ensureGlobalHandler(battle, "betting:576:aura-off:" + n.id, EV.DEATH, () => syncAura(battle, n));
    return { entityId: n.id, mechanic: "疗愈 1 Herb: heal 50% ATK, automatic at any turn end on the lowest ally below 70% HP · 猫老师的守护 −40% damage taken, damaged ⇒ Madara 3 x 45% ATK on all enemies (once per own turn, ignores souls, 5% push from the 2nd time), also at her turn end when alone · 疗愈的药草 Herbs to 4 each turn, cast +2 and Healing +20% ATK 2 turns, ≥4 Herbs ⇒ allies +24% ATK" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [HEAL_ID]: { note: "疗愈: the heal needs and uses a Herb, runs in betting-natsume576.ts (compiled heal slot removed)", patch: { heal: [] } },
    [GUARD_ID]: { note: "猫老师的守护: damage cut and Madara (3 x 45% ATK on every enemy, tips_5762) run in betting-natsume576.ts", patch: { damage: [{ ratio: NATSUME.madaraRatio, type: DamageType.NORMAL, base: "atk" }], hits: NATSUME.madaraHits, targeting: ["敌方全体"] } },
  }),
  damageHook, afterCast, target, gate, install,
};
