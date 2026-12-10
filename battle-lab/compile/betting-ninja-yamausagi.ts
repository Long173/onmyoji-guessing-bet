// compile/betting-ninja-yamausagi.ts — 梦寻山兔 (SP 377, Global "Ninja Yamausagi") at max skill level. MAX (betting) mode only.
// (Not the R 237 Yamausagi: that unit is betting-yamausagi.ts.)
//
// Sources: data/kb/shikigami.full.json 377_01..377_03 (+ upgrade lines), tips_3772 迷兔炸弹 (Bunny Bomb: "上限9颗。固定在
// 行动条50%的位置，当敌方目标经过时引爆对其造成攻击150%的伤害。引爆后数量减少1颗"), buff_3773_1 梦忍法 (Dream Ninjutsu),
// tips_11 唯一效果, tips_27 可行动状态, tips_3 控制效果, tips_17 无法动作, tips_107 变形; data/kb/en-text.json (Global:
// Ninja Rabbit Flying Kick! / Dreamheart Bunny Array! / Dream-Hunting Frenzy!, same meaning); data/kb/ai.json row 377
// ("梦忍法小于9篇时 → 2技能", "梦忍法计数为9时 → 3技能"); Rabbit Ninja Dance!! (sub-skill 3774, absent from the KB / Global
// text) from the user-provided vdlonmyoji-web.vercel.app/data/hero/377.json: 『兔忍舞！！』"增加全体友方10%行动条，并提升10%
// 攻击2回合。" and 377_02 Lv.3 "『兔忍舞！！』提升的攻击增至20%". Before this module the compiled 377_02 did nothing but a wrong
// "dispel 1 of any ally's statuses" purge and a Dream Ninjutsu slot; no bombs, no Rabbit Ninja Dance; 377_03 hit with a
// 10% Morph counted on her own turns (SOURCE_TURN: gone before the target acted) and none of its upgrade lines.
//   忍兔飞踢！ Ninja Rabbit Flying Kick! (377_01) · 2 × 65% ATK (L5, compiled, unchanged).
//   梦心迷兔阵！ Dreamheart Bunny Array! (377_02, 2 onibi, unique per side) · [Cast] places 3 Bunny Bombs on the enemy side
//        (max 9). A bomb sits at 50% of the action bar: each enemy (summons included) passing it sets one off — 150% ATK
//        damage to that enemy, L2 ignoring 150 of its DEF, L4 −30% Effect RES for 1 turn (its turns). If she is then
//        actionable (no control, banishment or other action-preventing state) she casts Rabbit Ninja Dance!! (every
//        living non-summon ally +10% action bar and +20% ATK (L3) for 2 turns, counted on the bearer's turns, +1 if it
//        lands in the bearer's own turn; refreshed, not stacked) and gains 1 Dream Ninjutsu (max 9, +20% damage of Dream-Hunting Frenzy! each, all consumed by its cast).
//        Passive counter (sealed by passive suppression): after non-summon enemies have taken 5 turns in total (L5), she
//        dispels 1 dispellable control on herself; with none and not unable to act, a free Bunny Array placing 2 bombs.
//   狩梦之乱舞！ Dream-Hunting Frenzy! (377_03, 3 onibi) · L2 +30% Effect HIT on herself first (2 turns), then 30% (L5)
//        base chance to Morph the chosen enemy for 1 turn (bearer's turns), then 160% ATK × (1 + 20% per Dream Ninjutsu)
//        to every enemy; afterwards all Dream Ninjutsu are consumed and L4 places 1 bomb.
//   AI · Dream Ninjutsu 9 ⇒ Dream-Hunting Frenzy! (basic when unaffordable); fewer ⇒ Dreamheart Bunny Array!; else basic
//        (KB row 377, hand-written: the compiled rows are checked in the test).
// Readings (unverified — listed in the coverage note):
//   · Rabbit Ninja Dance!!: "全体友方" read as living non-summon allies (her included); a new dance replaces the old one.
//   · A bomb goes off when an enemy's bar goes from below 50% to 50% or more; checked at every turn start (the actor that
//     just arrived counts as having reached 100%), so pushes past 50% inside an action detonate at the next turn start.
//     Several enemies crossing in one advance detonate in the order they reached 50%.
//   · Bombs stay while she is alive and only go off then; a bomb that lands during the crossing enemy's turn start
//     (it was the one arriving) gives its RES cut the plain 1 turn (the turn has not been played yet).
//   · The enemy turn counter starts at the battle start and counts every non-summon enemy own turn end (normal and new
//     turns, not counters); the free cast is not a cast (no cast events). L2 Effect HIT: 2 turns + the casting turn.
//   · tips_11: only the first Ninja Yamausagi of a side places / sets off bombs, gains Dream Ninjutsu and counts turns.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import { GOAL } from "../kernel/timeline.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, shiftBar, applyContested, registerOwnerHandler, ensureGlobalHandler,
  setStackedStatus, stacksOn, noteValue, setNote, controlsOn, untargetableInBetting, PERSIST,
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { installTurnTracker, inOwnTurn } from "./betting-scope.ts";

export const NINJA_USAGI = Object.freeze({
  bombCap: 9, bombsCast: 3, bombsFree: 2, bombsUlt: 1, bombRatio: 1.5, bombDefIgnore: 150, resDown: 0.3, resTurns: 1,
  danceBar: 0.1, danceAtk: 0.2, danceTurns: 2, dreamCap: 9, dreamDmg: 0.2, enemyTurns: 5,
  ultRatio: 160, morphP: 0.3, morphTurns: 1, efhUp: 0.3, efhTurns: 2,
});
export const DREAM_ID = "3773_1", DANCE_ID = "377_dance", RESDOWN_ID = "377_resdown", EFH_ID = "377_efh";
const N_BOMBS = "377:bombs=", N_ACTS = "377:acts=", N_HOLDER = "377:holder";
const HALF = GOAL / 2;

const dreamDef = () => markDef({ id: DREAM_ID, name: "梦忍法", category: StatusCategory.BUFF_MARK, dispellable: false, removable: false,
  desc: "【增益、印记】上限9篇，每篇使『狩梦之乱舞！』造成的伤害提升20%，施放『狩梦之乱舞！』后消耗所有『梦忍法』。" }, StatusBook);
const danceDef = () => markDef({ id: DANCE_ID, name: "兔忍舞", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】『兔忍舞！！』：增加全体友方10%行动条，并提升20%攻击（L3）2回合。" }, StatusBook);
const resDownDef = () => markDef({ id: RESDOWN_ID, name: "效果抵抗降低", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】迷兔炸弹L4：效果抵抗降低30%，持续1回合。" }, StatusBook);
const efhDef = () => markDef({ id: EFH_ID, name: "效果命中提升", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】狩梦之乱舞！L2：效果命中提升30%，持续2回合。" }, StatusBook);

export const isNinjaYamausagi = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "377_02") && !!skillById(e, "377_03");
/** The unit whose tips_11 skill (Dreamheart Bunny Array!) takes effect on its side. */
export const isHolder = (e: Entity): boolean => isNinjaYamausagi(e) && (e.notes ?? []).includes(N_HOLDER);
export const bombsOf = (y: Entity): number => Number(noteValue(y, N_BOMBS) ?? 0);
export const enemyActs = (y: Entity): number => Number(noteValue(y, N_ACTS) ?? 0);
export const dreamOf = (y: Entity): number => stacksOn(y, DREAM_ID, y.id);
/** 可行动状态 (tips_27): no control effect and nothing preventing action (banishment, illusions...). */
export const actionable = (e: Entity): boolean => e.alive && controlsOn(e).length === 0 && !isActionPrevented(e.statusDefs());
const allies = (battle: any, e: Entity): Entity[] =>
  (battle.teams[e.teamId].members as Entity[]).filter(m => m.alive && !isSummonUnit(m));

// ───────────────────────── Bunny Bombs ─────────────────────────

/** Places `n` bombs (cap 9) for holder `y`; returns how many were added. */
export function placeBombs(battle: any, y: Entity, n: number, skill: string): number {
  if (!isHolder(y)) {
    battle.trace.push({ t: "PASSIVE_PROC", actor: y.id, skill, effect: "唯一效果：同侧已有生效的梦寻山兔，不布置迷兔炸弹" });
    return 0;
  }
  const before = bombsOf(y), after = Math.min(NINJA_USAGI.bombCap, before + n);
  setNote(y, N_BOMBS, after);
  battle.trace.push({ t: "PASSIVE_PROC", actor: y.id, skill, effect: "布置迷兔炸弹 " + before + " → " + after + "（上限9）" });
  return after - before;
}

/** Rabbit Ninja Dance!!: every living non-summon ally +10% bar and +20% ATK (L3) for 2 of its turns (+1 in its own turn). */
export function rabbitNinjaDance(battle: any, y: Entity): void {
  const team = allies(battle, y);
  battle.trace.push({ t: "SUBCAST", actor: y.id, ref: "377_02", skill: "兔忍舞！！", target: y.id, clause: "迷兔炸弹引爆时自身处于可行动状态" });
  const def = danceDef();
  for (const m of team) {
    shiftBar(battle, m, NINJA_USAGI.danceBar, "兔忍舞！！");
    for (const st of [...m.statuses]) if (st.def.id === DANCE_ID) m.expireStatus(st);
    const turns = NINJA_USAGI.danceTurns + (inOwnTurn(battle, m) ? 1 : 0);
    m.addStatus(def, y.id, 1, turns, [{ prop: "atk", value: NINJA_USAGI.danceAtk, mode: "ADD_RATE" }], 1);
    battle.trace.push({ t: "STATUS_APPLY", src: y.id, dst: m.id, status: DANCE_ID, name: "兔忍舞", category: def.category, duration: turns, ref: DANCE_ID, known: true, skill: "兔忍舞！！", note: "ATK +20%" });
  }
}

const detonating = new WeakMap<object, number>();

/** One bomb goes off on `v` (it passed 50% of the bar). */
export async function detonate(battle: any, y: Entity, v: Entity): Promise<void> {
  setNote(y, N_BOMBS, Math.max(0, bombsOf(y) - 1));
  battle.trace.push({ t: "PASSIVE_PROC", actor: y.id, skill: "迷兔炸弹", effect: "敌方经过行动条50%：引爆（剩余 " + bombsOf(y) + " 颗）", target: v.id });
  await battle.withinResolution({ id: "HIT:迷兔炸弹", type: "HIT" }, async () => {
    detonating.set(battle, y.id);
    try {
      await battle.damage(y, v, y.prop("atk") * NINJA_USAGI.bombRatio, DamageType.NORMAL, 1, null);
    } finally {
      detonating.delete(battle);
    }
  });
  if (v.alive && y.alive) {
    await applyContested(battle, y, v, resDownDef(), null, NINJA_USAGI.resTurns,
      [{ prop: "efr", value: -NINJA_USAGI.resDown, mode: "FIXED" }], { skill: "迷兔炸弹", ref: RESDOWN_ID });
  }
  if (!actionable(y)) {
    battle.trace.push({ t: "PASSIVE_PROC", actor: y.id, skill: "迷兔炸弹", effect: "自身未处于可行动状态：不施放兔忍舞、不获得梦忍法" });
    return;
  }
  rabbitNinjaDance(battle, y);
  const n = setStackedStatus(y, dreamDef(), dreamOf(y) + 1, NINJA_USAGI.dreamCap, y.id, []);
  battle.trace.push({ t: "STACKS", id: y.id, status: DREAM_ID, name: "梦忍法", stacks: n, skill: "迷兔炸弹" });
}

/** L2: bomb damage ignores 150 of the target's DEF (same recomputation as other DEF-ignore kits). */
function onBeforeDamage(battle: any, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!src || !dst || !res || detonating.get(battle) !== src.id) return;
  const old = Number(res.defenseMultiplier), def = Math.max(0, dst.prop("def"));
  if (!(old > 0 && old < 1 && def > 0)) return;
  const next = 300 / (300 + Math.max(0, def - NINJA_USAGI.bombDefIgnore));
  res.final *= next / old;
  res.defenseMultiplier = next;
}

const SNAP = new WeakMap<object, Map<number, number>>();
const posNow = (battle: any): Map<number, number> =>
  new Map((battle.timeline.all() as Array<{ id: number; pos: number }>).map(e => [e.id, Number(e.pos)]));

/** Turn start: enemies of each holder that passed 50% since the last turn start set off bombs, then re-snapshot. */
async function onTurnStart(battle: any, ctx: any): Promise<void> {
  const prev = SNAP.get(battle) ?? posNow(battle);
  const actor: Entity | undefined = ctx?.actor;
  const reached = (id: number): number =>
    actor && id === actor.id && ctx?.type === "NORMAL" ? GOAL : Number(battle.timeline.get(id)?.pos ?? 0);
  const holders = (battle.allEntities() as Entity[]).filter(e => e.alive && isHolder(e));
  for (const y of holders) {
    if (bombsOf(y) <= 0) continue;
    const foes = (battle.teams[1 - y.teamId].aliveMembers() as Entity[]).filter(v => battle.timeline.has(v.id));
    const crossers = foes
      .filter(v => (prev.get(v.id) ?? reached(v.id)) < HALF && reached(v.id) >= HALF)
      .map(v => ({ v, at: (HALF - (prev.get(v.id) ?? 0)) / Math.max(1e-9, Number(battle.timeline.get(v.id)?.velocity?.() ?? 1)) }))
      .sort((a, b) => a.at - b.at);
    for (const { v } of crossers) {
      if (!y.alive || bombsOf(y) <= 0) break;
      if (v.alive) await detonate(battle, y, v);
    }
  }
  SNAP.set(battle, posNow(battle));
}

// ───────────────────────── enemy turn counter ─────────────────────────

/** End of a non-summon enemy's own turn: +1; at 5 (L5) dispel 1 control on herself, else a free 2-bomb Bunny Array. */
export async function countEnemyTurn(battle: any, y: Entity, ctx: any): Promise<void> {
  const a: Entity | undefined = ctx?.actor;
  if (!a || a.teamId === y.teamId || isSummonUnit(a) || !(ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN")) return;
  const n = enemyActs(y) + 1;
  if (n < NINJA_USAGI.enemyTurns) { setNote(y, N_ACTS, n); return; }
  setNote(y, N_ACTS, 0);
  const st = controlsOn(y).find((s: any) => s.def.dispellable);
  if (st && y.expireStatus(st)) {
    battle.trace.push({ t: "STATUS_REMOVE", id: y.id, status: st.def.id, name: st.def.name, by: "DISPEL", side: "ALLY", what: "CONTROL", src: y.id, skill: "梦心迷兔阵！" });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: y, status: st.def.id, name: st.def.name, by: "DISPEL", side: "ALLY", what: "CONTROL", src: y.id, skill: "梦心迷兔阵！" }, y.id, y.teamId);
    return;
  }
  if (isActionPrevented(y.statusDefs())) {
    battle.trace.push({ t: "PASSIVE_PROC", actor: y.id, skill: "梦心迷兔阵！", effect: "敌方累计行动5回合：无控制可驱散但处于无法动作，不施放" });
    return;
  }
  battle.trace.push({ t: "SUBCAST", actor: y.id, ref: "377_02", skill: "梦心迷兔阵！", target: y.id, free: true, clause: "敌方累计行动5回合后无消耗施放（布置2颗）" });
  placeBombs(battle, y, NINJA_USAGI.bombsFree, "梦心迷兔阵！");
}

// ───────────────────────── Dream-Hunting Frenzy! ─────────────────────────

function frenzy(x: any): Hook | null {
  if (x?.id !== "377_03") return null;
  const name = x.name ?? "狩梦之乱舞！";
  return {
    kind: "NINJA_YAMAUSAGI_FRENZY",
    run: async (battle, y, hurt, primary) => {
      if (!isNinjaYamausagi(y)) return;
      const ed = efhDef();
      for (const s of [...y.statuses]) if (s.def.id === EFH_ID) y.expireStatus(s);
      const efhTurns = NINJA_USAGI.efhTurns + (inOwnTurn(battle, y) ? 1 : 0);
      y.addStatus(ed, y.id, 1, efhTurns, [{ prop: "efh", value: NINJA_USAGI.efhUp, mode: "FIXED" }], 1);
      battle.trace.push({ t: "STATUS_APPLY", src: y.id, dst: y.id, status: EFH_ID, name: ed.name, category: ed.category, duration: efhTurns, ref: EFH_ID, known: true, skill: name, note: "L2 Effect HIT +30%" });
      const t = primary && primary.alive && primary.teamId !== y.teamId ? primary : null;
      if (t) {
        await applyContested(battle, y, t, bearerTurnControl("morph"), NINJA_USAGI.morphP,
          NINJA_USAGI.morphTurns + (inOwnTurn(battle, t) ? 1 : 0), [], { skill: name, ref: "CONTROL:morph" });
      }
      const ratio = Number(x.damage?.[0]?.ratioMax ?? x.damage?.[0]?.ratio ?? NINJA_USAGI.ultRatio) / 100;
      const mul = 1 + NINJA_USAGI.dreamDmg * dreamOf(y);
      await battle.withinResolution({ id: "HIT:" + name + "#1", type: "HIT" }, async () => {
        for (const v of (battle.enemiesOf(y.teamId) as Entity[]).filter(e => e.alive && !untargetableInBetting(e))) {
          if (!y.alive) break;
          if (!hurt.includes(v)) hurt.push(v);
          await battle.damage(y, v, y.prop("atk") * ratio, x.damage?.[0]?.type ?? DamageType.NORMAL, mul, x.lifesteal ?? null);
        }
      });
    },
  };
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || !isNinjaYamausagi(self)) return false;
  if (x?.id === "377_02") {
    placeBombs(battle, self, NINJA_USAGI.bombsCast, x.name);
    return true;
  }
  if (x?.id !== "377_03") return false;
  const had = dreamOf(self);
  if (had > 0) {
    setStackedStatus(self, dreamDef(), 0, NINJA_USAGI.dreamCap, self.id, []);
    battle.trace.push({ t: "STACKS_CONSUMED", id: self.id, status: DREAM_ID, name: "梦忍法", from: had, to: 0, reason: "CAST", skill: x.name });
  }
  placeBombs(battle, self, NINJA_USAGI.bombsUlt, x.name);
  return true;
}

function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isNinjaYamausagi(self)) return null;
  const basic = skillById(self, "377_01"), array = skillById(self, "377_02"), ult = skillById(self, "377_03");
  const can = (sk: any) => !!sk && (!(costOf(sk) > 0) || battle.teams[self.teamId].orbs.canPay(costOf(sk)));
  if (dreamOf(self) >= NINJA_USAGI.dreamCap) {
    if (can(ult)) return { skill: ult, rule: "梦寻山兔: 梦忍法计数为9 → 狩梦之乱舞！" };
    return basic ? { skill: basic, rule: "梦寻山兔: 梦忍法9篇但鬼火不足 → 忍兔飞踢！" } : null;
  }
  if (can(array)) return { skill: array, rule: "梦寻山兔: 梦忍法小于9篇 → 梦心迷兔阵！" };
  return basic ? { skill: basic, rule: "梦寻山兔: 鬼火不足 → 忍兔飞踢！" } : null;
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const ys = entities.filter(isNinjaYamausagi);
  if (!ys.length) return out;
  dreamDef(); danceDef(); resDownDef(); efhDef();
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:377:bombs", EV.TURN_START, (ctx: any) => onTurnStart(battle, ctx));
  ensureGlobalHandler(battle, "betting:377:def-ignore", EV.BEFORE_DAMAGE, (ctx: any) => onBeforeDamage(battle, ctx));
  if (!SNAP.has(battle)) SNAP.set(battle, posNow(battle));
  const sides = new Set<number>();
  for (const y of ys) {
    const unique = !sides.has(y.teamId);
    sides.add(y.teamId);
    if (unique && !y.notes.includes(N_HOLDER)) y.notes.push(N_HOLDER);
    if (unique) {
      registerOwnerHandler(battle, "betting:377:count:" + y.id, y.id, EV.TURN_END, (ctx: any) => countEnemyTurn(battle, y, ctx), "ALL", { passive: true });
    }
    out.push({ entityId: y.id, mechanic: unique
      ? "Bunny Bombs (3 per Bunny Array, cap 9, at 50% of the bar: 150% ATK, L2 −150 DEF, L4 −30% RES) → Rabbit Ninja Dance (+10% bar, +20% ATK allies) + Dream Ninjutsu · 5 enemy turns ⇒ self-dispel or free 2 bombs · Frenzy L2 EH, 30% Morph, +20%/Dream, L4 bomb · KB AI"
      : "duplicate on the same side (tips_11): no bombs, Dream Ninjutsu or turn counter · Frenzy damage / Morph / L2 EH" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "377_02": { note: "梦心迷兔阵！: bombs, Rabbit Ninja Dance, Dream Ninjutsu and the enemy-turn counter run by betting-ninja-yamausagi.ts (compiled 'dispel 1 ally status' purge and Dream Ninjutsu slot removed)", patch: { purge: [], statusRefConditionOnly: [0] } },
    "377_03": { note: "狩梦之乱舞！: L2 EH, 30% Morph on the bearer's turns, Dream Ninjutsu damage / consumption and the L4 bomb run by betting-ninja-yamausagi.ts (compiled SOURCE_TURN Morph removed)", patch: { controlRefs: [] } },
  }),
  damageHook: (x: any) => (bettingActive() ? frenzy(x) : null),
  afterCast,
  ruleSkill,
  install,
};
