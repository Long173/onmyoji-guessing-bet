// compile/betting-fallen-god-orochi.ts — 神堕八岐大蛇 (SP 383, Global "Fallen God Orochi") at max skill level.
// MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 383_01..383_03 (+ upgrade lines), tips_11 唯一效果, tips_3831 蛇神 (Serpent God),
// buff 3833_1 堕化 (Corruption); data/kb/en-text.json (Global: Soul Reproach / Power of the Fallen God / Ritual of
// Judgment, "Feather Slash", "Serpent God", "Corruption"); KB AI row 383 (2技能 first when not in Serpent God stance and
// the Serpent God was not defeated; 3技能 when onibi suffice; 3技能 target "random ally above some HP, lowest absolute
// HP below it"; note "若蛇神还未到回合就被击败，则不会施放2技能"); duel aiText "三二循环，堕化随机目标". The replacement skill
// 「蛇神之噬」 is absent from the KB: its text comes from the Vietnamese translation
// onmyojicltl.wordpress.com/2024/03/11/ky-nang-than-doa-bat-ky-dai-xa/ (2026-12-10): breaks the 6th seal, opens an
// illusion, takes the Onmyoji's place; skill 3 then becomes 「终焉裁决」 (3 onibi, 313% ATK to all enemies + 4 x 128% to
// random enemies); Fallen Swords are summoned.
// Before this module: Orochi never transformed (the KB cond was unresolved, he cast Ritual of Judgment from his own body
// as a plain 188% AoE every turn); the compiled Serpent God form had 200% ATK HP, 0 ATK/DEF and only Ritual of Judgment.
//   灵魂惩戒 Soul Reproach (383_01) · 125% ATK (L5, compiled, kept). The Serpent God also uses it (reading).
//   神堕之力 Power of the Fallen God (383_02, 0 onibi, +1 per consecutive cast) · Orochi leaves the field (engine form,
//        kernel/summon.ts enterForm, kept; his action bar is frozen) and the Serpent God takes the summon slot: HP 380%
//        of his ATK (L2, IR patch), Orochi's ATK/DEF/crit/effect stats, immune to debuffs and banishment (engine),
//        AoE damage taken -30% (L3). Each cast seals 6% of the initial ATK of every other ally shikigami into 1 Feather
//        Slash (at most 6 seals); all sealed ATK is returned when Orochi dies. Serpent God defeated ⇒ Orochi returns
//        (engine) with +100 SPD for 1 turn (L4). L5 先机: cast once (free) at battle start.
//   审判仪式 Ritual of Judgment (383_03, 3 onibi, Serpent God only) · n = full 20% steps of the Serpent God's HP (0..5):
//        L5: Orochi draws the sealed ATK (total ≤ 100% of his initial ATK); 188% + 25 x n % ATK to all enemies (L4);
//        breaks 1 Feather Slash; Corruption on 1 ally shikigami other than Orochi; the Serpent God leaves and Orochi
//        returns, then heals 12% x n of his max HP (L2) and gains 8% x n action bar (L3). 5 broken ⇒ the next Power of
//        the Fallen God is 「蛇神之噬」.
//   堕化 Corruption (3833_1, common mark, permanent) · +40% SPD; at the bearer's turn start it loses 24% of its current
//        HP (HP loss) and wakes from Sleep. Bearer dies ⇒ Orochi (the Serpent God while it is out) +40% action bar,
//        1 Fallen Sword, and 1 Feather Slash breaks if fewer than 5 are broken.
//   蛇神之噬 / 终焉裁决 (simplified, onmyojicltl) · Power of the Fallen God cast after 5 breaks: no transformation, the
//        6th Feather Slash breaks, L5 ATK draw; from then on Orochi himself casts 终焉裁决 (3 onibi): 313% ATK to all
//        enemies, then 4 x 128% ATK to random enemies; Power of the Fallen God is no longer castable.
//   AI (hand-written: the KB conditions never resolve): Orochi casts Power of the Fallen God whenever it is castable
//        and affordable (Soul Reproach otherwise, and once after a Serpent God that fell before its first turn); the
//        Serpent God casts Ritual of Judgment when affordable, else Soul Reproach; 终焉裁决 when affordable.
// Readings (unverified — listed in the coverage note):
//   · "连续施放": the extra cost counts Power casts since Orochi's last Soul Reproach / 终焉裁决; the free 先机 cast is not
//     counted. Casting Power uses Orochi's turn; the Serpent God enters the action bar at 0 with Orochi's speed.
//   · The Serpent God copies Orochi's current ATK/DEF/crit/effect stats (no souls of its own) and has Soul Reproach.
//   · "伤害系数增加25%" = +25 percentage points per step (188% → 313% at full HP, the 终焉裁决 ratio); the L2 heal and L3
//     bar go to Orochi; steps use the Serpent God's HP at cast.
//   · Sealing: a flat -6% initial ATK per seal (ATK at install), allies alive at the cast only; L5 draw = all sealed
//     ATK so far, capped at 100% of Orochi's initial ATK, refreshed on each Ritual / 蛇神之噬.
//   · KB target threshold "一定血量" read as 30% HP; allies without Corruption first.
//   · Corruption death bar while Orochi is off the field goes to the Serpent God.
// Not modelled: tips_11 (a second Orochi on one side), 蛇神之噬's illusion, the Onmyoji-slot takeover, the Fallen Sword
// summons and their effects (fan translation only, unclear wording).
// Engine: enemies target summons (kernel/battle.ts enemiesOf lists targetable summons after the shikigami), so the
// Serpent God is attacked and can fall (L3 AoE cut, defeat ⇒ Orochi returns with L4 +100 SPD); Orochi himself is
// untargetable while off the field. kernel/summon.ts returnForm drops the "offField:form:" note on return, so the
// returned Orochi can be healed again.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { healTarget } from "../kernel/damage.ts";
import { enterForm, returnForm, removeSummon, formOwnerOf } from "../kernel/summon.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, untargetableInBetting, noteValue, setNote, shiftBar,
  ensureGlobalHandler, registerOwnerHandler, entityById,
} from "./betting-shared.ts";
import { isAoeHit, installTurnTracker } from "./betting-scope.ts";
import { randomHitTarget } from "./betting-random-hit.ts";

export const OROCHI = Object.freeze({
  serpentHp: 3.8,            // 383_02 L2
  serpentAoeCut: 0.3,        // 383_02 L3
  defeatSpd: 100,            // 383_02 L4 (1 turn)
  sealRate: 0.06, seals: 6,  // 383_02
  ritualRatio: 188,          // 383_03
  stepHp: 0.2, stepHeal: 0.12, stepBar: 8, stepRatio: 25,   // 383_03 L2 / L3 / L4
  drawCap: 1.0,              // 383_03 L5
  breakLimit: 5,             // 383_03: 累计破除5把 ⇒ 蛇神之噬
  corrSpd: 0.4, corrLoss: 0.24, corrBar: 40,                 // buff 3833_1
  lowHp: 0.3,                // KB AI "一定血量" (reading)
  finalRatio: 313, finalHits: 4, finalHitRatio: 128,         // 终焉裁决 (onmyojicltl)
});
export const CORRUPTION_ID = "bet:3833_1";
export const DEFEAT_SPD_ID = "bet:383_defeat_spd";
const SEAL_SRC = "orochi383:seal:", DRAW_SRC = "orochi383:draw:";
const N_BROKEN = "orochi383:broken=", N_SEALS = "orochi383:seals=", N_SEALED = "orochi383:sealed=";
const N_STREAK = "orochi383:streak=", N_PHASE = "orochi383:phase=", N_SKIP = "orochi383:skipPower=";
const N_FALLEN = "orochi383:fallen=", N_ACTED = "orochi383:acted=";
const RITUAL = "审判仪式", FINAL = "终焉裁决", BITE = "蛇神之噬";
const initAtk = new WeakMap<object, Map<number, number>>();
const orochisOf = new WeakMap<object, Entity[]>();
const ritualSteps = new WeakMap<Entity, number>();

const corruptionDef = () => markDef({ id: CORRUPTION_ID, name: "堕化", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】提升40%速度，回合开始时腐蚀自身当前24%生命（失去生命，可解除睡眠）。携带者阵亡时，神堕八岐大蛇提升40%行动条，携带者献祭成1把堕落之剑，累计破除不满5把时立刻破除1把天羽羽斩封印。" }, StatusBook);
const defeatSpdDef = () => markDef({ id: DEFEAT_SPD_ID, name: "蛇神被击败·速度", category: StatusCategory.BUFF_STATE,
  dispellable: true, removable: true, durationPolicy: "TARGET_TURN",
  desc: "神堕之力 L4：蛇神被击败时，神堕八岐大蛇提升100点速度，持续1个回合。" }, StatusBook);

export const isOrochi = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "383_02") && !!skillById(e, "383_03");
export const isSerpent = (e: Entity): boolean => isSummonUnit(e) && (e.notes ?? []).includes("form:tips=3831") && !!skillById(e, "383_03");
const num = (e: Entity, key: string): number => Number(noteValue(e, key) ?? 0);
export const brokenOf = (o: Entity): number => num(o, N_BROKEN);
export const sealsOf = (o: Entity): number => num(o, N_SEALS);
export const sealedAtkOf = (o: Entity): number => num(o, N_SEALED);
export const streakOf = (o: Entity): number => num(o, N_STREAK);
export const fallenOf = (o: Entity): number => num(o, N_FALLEN);
export const phaseOf = (o: Entity): "" | "BITE_READY" | "FINAL" => (noteValue(o, N_PHASE) ?? "") as any;
export const skipsPower = (o: Entity): boolean => noteValue(o, N_SKIP) !== null;
export const corruptedBy = (e: Entity, o: Entity): boolean => e.statuses.some(s => s.def.id === CORRUPTION_ID && s.sourceId === o.id);
export const isCorrupted = (e: Entity): boolean => e.statuses.some(s => s.def.id === CORRUPTION_ID);
export const ownerOf = (battle: any, s: Entity): Entity | null => entityById(battle, formOwnerOf(s));
export const serpentOf = (battle: any, o: Entity): Entity | null =>
  ((battle.teams[o.teamId]?.summons ?? []) as Entity[]).find(s => s.alive && formOwnerOf(s) === o.id && isSerpent(s)) ?? null;
const offField = (o: Entity): boolean => o.statuses.some(s => s.def.id === "form_off_field");
const foesOf = (battle: any, u: Entity): Entity[] =>
  (battle.enemiesOf(u.teamId) as Entity[]).filter(e => e.alive && !untargetableInBetting(e));
const ratioOf = (e: Entity): number => e.hp / Math.max(1, e.maxHp);
const initAtkOf = (battle: any, e: Entity): number => initAtk.get(battle)?.get(e.id) ?? e.prop("atk");
/** Full 20% steps of the Serpent God's HP (0..5). */
export const stepsOf = (s: Entity): number => Math.max(0, Math.min(5, Math.floor(ratioOf(s) / OROCHI.stepHp + 1e-9)));

// ───────────────────────── Feather Slashes / sealing ─────────────────────────

function breakSword(battle: any, o: Entity, why: string): void {
  if (brokenOf(o) >= OROCHI.breakLimit) return;
  const n = brokenOf(o) + 1;
  setNote(o, N_BROKEN, n);
  battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: "神堕之力", effect: "破除1把天羽羽斩（累计" + n + "）：" + why });
  if (n >= OROCHI.breakLimit && !phaseOf(o)) {
    setNote(o, N_PHASE, "BITE_READY");
    battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: RITUAL, effect: "累计破除5把天羽羽斩：「神堕之力」替换为「蛇神之噬」" });
  }
}

/** 6% of the initial ATK of every other ally shikigami into 1 Feather Slash (at most 6 seals). */
export function sealAllies(battle: any, o: Entity, why: string): number {
  if (sealsOf(o) >= OROCHI.seals) return 0;
  const k = sealsOf(o) + 1;
  let total = 0;
  for (const m of battle.teams[o.teamId].members as Entity[]) {
    if (!m.alive || m.id === o.id || isSummonUnit(m)) continue;
    const amt = initAtkOf(battle, m) * OROCHI.sealRate;
    m.addModifier({ prop: "atk", value: -amt, mode: "FIXED", source: SEAL_SRC + o.id + ":" + k + ":" + m.id });
    total += amt;
  }
  setNote(o, N_SEALS, k);
  setNote(o, N_SEALED, Math.round((sealedAtkOf(o) + total) * 100) / 100);
  battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: "神堕之力", effect: "封存友方式神初始攻击6%于第" + k + "把天羽羽斩（共" + Math.round(total) + "）：" + why });
  return total;
}

/** Orochi died: every sealed ATK goes back. */
function releaseSeals(battle: any, o: Entity): void {
  let n = 0;
  for (const m of battle.allEntities() as Entity[]) n += m.removeModifiersBySource(SEAL_SRC + o.id + ":");
  if (n) battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: "神堕之力", effect: "阵亡时将封存的攻击全部归还（" + n + "）" });
}

/** L5: Orochi's ATK bonus = all sealed ATK so far, at most 100% of his initial ATK. */
export function drawAtk(battle: any, o: Entity, skill: string): number {
  const v = Math.min(initAtkOf(battle, o) * OROCHI.drawCap, sealedAtkOf(o));
  o.removeModifiersBySource(DRAW_SRC + o.id);
  if (v > 0) {
    o.addModifier({ prop: "atk", value: v, mode: "FIXED", source: DRAW_SRC + o.id });
    battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill, effect: "抽取封存的友方式神攻击：攻击+" + Math.round(v) + "（不超过初始攻击100%）" });
  }
  return v;
}

// ───────────────────────── Serpent God ─────────────────────────

/** The Serpent God fights with Orochi's stats and his Soul Reproach. */
export function setupSerpent(o: Entity, s: Entity): void {
  for (const p of ["atk", "def", "cri", "crid", "efh", "efr"]) s.base[p] = o.prop(p);
  const basic = skillById(o, "383_01");
  if (basic && !skillById(s, "383_01")) s.skills.unshift(basic);
}

async function transform(battle: any, o: Entity, why: string): Promise<Entity | null> {
  const s = serpentOf(battle, o);
  if (!s) return null;
  setupSerpent(o, s);
  sealAllies(battle, o, why);
  return s;
}

/** L5 先机: one free Power of the Fallen God at battle start. */
async function upperHand(battle: any, o: Entity): Promise<void> {
  if (!o.alive || serpentOf(battle, o) || phaseOf(o)) return;
  const form = skillById(o, "383_02")?.ir?.forms?.[0];
  if (!form) return;
  battle.trace.push({ t: "SUBCAST", actor: o.id, ref: "383_02", skill: "神堕之力", target: o.id, clause: "先机：施放「神堕之力」" });
  const r = enterForm(battle, o, form, { hasSkills: false });
  if (!r.ok) { battle.trace.push({ t: "FORM_SKIPPED", owner: o.id, tipsId: "3831", name: "蛇神", reason: r.reason, skill: "神堕之力（先机）" }); return; }
  await transform(battle, o, "先机");
}

// ───────────────────────── damage ─────────────────────────

async function aoe(battle: any, u: Entity, ratio: number, tag: string, hurt: Entity[]): Promise<void> {
  await battle.withinResolution({ id: "HIT:" + tag, type: "HIT" }, async () => {
    for (const v of foesOf(battle, u)) {
      if (!u.alive) break;
      if (!hurt.includes(v)) hurt.push(v);
      await battle.damage(u, v, u.prop("atk") * (ratio / 100), DamageType.NORMAL, 1, null);
    }
  });
}

function damageHook(x: any): any {
  if (!bettingActive() || x?.id !== "383_03") return null;
  return {
    kind: "FALLEN_OROCHI_RITUAL",
    run: async (battle: any, u: Entity, hurt: Entity[]) => {
      if (isOrochi(u) && phaseOf(u) === "FINAL") {
        await aoe(battle, u, OROCHI.finalRatio, FINAL + "#1", hurt);
        for (let i = 1; i <= OROCHI.finalHits && u.alive; i++) {
          const pool = foesOf(battle, u);
          if (!pool.length) break;
          battle.rng.expect("orochi383_final");
          const v: Entity = randomHitTarget(battle, u, pool.length === 1 ? pool[0] : battle.rng.pick(pool));
          if (!hurt.includes(v)) hurt.push(v);
          await battle.withinResolution({ id: "HIT:" + FINAL + "#r" + i, type: "HIT" },
            () => battle.damage(u, v, u.prop("atk") * (OROCHI.finalHitRatio / 100), DamageType.NORMAL, 1, null));
        }
        return;
      }
      const o = isSerpent(u) ? ownerOf(battle, u) : null;
      const n = isSerpent(u) ? stepsOf(u) : 0;
      ritualSteps.set(u, n);
      if (o) {
        if (n > 0) battle.trace.push({ t: "PASSIVE_PROC", actor: u.id, skill: RITUAL, effect: "蛇神每剩余20%生命（" + n + "）：恢复12%生命/提升8%行动条/伤害系数+25%", target: o.id });
        drawAtk(battle, o, RITUAL);
        u.base.atk = o.prop("atk");
      }
      await aoe(battle, u, OROCHI.ritualRatio + OROCHI.stepRatio * n, RITUAL + "#1", hurt);
    },
  };
}

// ───────────────────────── Corruption ─────────────────────────

function corruptionTarget(battle: any, o: Entity): Entity | null {
  const cands = (battle.teams[o.teamId].members as Entity[]).filter(m => m.alive && m.id !== o.id && !isSummonUnit(m));
  if (!cands.length) return null;
  const fresh = cands.filter(m => !isCorrupted(m));
  const pool = fresh.length ? fresh : cands;
  const low = pool.filter(m => ratioOf(m) < OROCHI.lowHp).sort((a, b) => a.hp - b.hp);
  if (low[0]) return low[0];
  if (pool.length === 1) return pool[0];
  battle.rng.expect("orochi383_corruption");
  return battle.rng.pick(pool);
}

export function corrupt(battle: any, o: Entity, m: Entity): void {
  if (corruptedBy(m, o)) return;
  m.addStatus(corruptionDef(), o.id, 1, 99999, [{ prop: "spd", value: OROCHI.corrSpd, mode: "ADD_RATE" }]);
  battle.trace.push({ t: "STATUS_APPLY", src: o.id, dst: m.id, status: CORRUPTION_ID, name: "堕化", category: StatusCategory.COMMON_MARK, known: true, skill: RITUAL });
}

// ───────────────────────── after cast ─────────────────────────

async function finishRitual(battle: any, s: Entity): Promise<void> {
  const o = ownerOf(battle, s);
  if (!o) return;
  const n = ritualSteps.get(s) ?? stepsOf(s);
  breakSword(battle, o, RITUAL);
  const m = corruptionTarget(battle, o);
  if (m) corrupt(battle, o, m);
  if (s.alive && !s.notes.includes("summon:removed:FORM_RETURN:RITUAL")) {
    await returnForm(battle, s, "RITUAL");
    await removeSummon(battle, s, "FORM_RETURN:RITUAL");
  }
  if (!o.alive || n <= 0) return;
  // L2 heal after the return: an off-field body cannot be healed (kernel/damage.ts healTarget).
  await healTarget(battle, o, o, o.maxHp * OROCHI.stepHeal * n);
  shiftBar(battle, o, OROCHI.stepBar * n, RITUAL);
}

async function bite(battle: any, o: Entity): Promise<void> {
  setNote(o, N_PHASE, "FINAL");
  setNote(o, N_BROKEN, OROCHI.breakLimit + 1);
  battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: BITE, effect: "破除第6把天羽羽斩，「审判仪式」替换为「终焉裁决」" });
  drawAtk(battle, o, BITE);
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive()) return false;
  if (x?.id === "383_03" && isSerpent(self)) { await finishRitual(battle, self); return false; }
  if (!isOrochi(self)) return false;
  if (x?.id === "383_02") {
    setNote(self, N_SKIP, null);
    setNote(self, N_STREAK, streakOf(self) + 1);
    if (phaseOf(self) === "BITE_READY") await bite(battle, self);
    else await transform(battle, self, "神堕之力");
  } else if (x?.id === "383_01" || x?.id === "383_03") {
    setNote(self, N_STREAK, null);
    setNote(self, N_SKIP, null);
  }
  return false;
}

/** 蛇神之噬: the Power cast after 5 breaks does not transform (the compiled form slot is hidden for that cast). */
function wrapPower(o: Entity): void {
  const sk = skillById(o, "383_02");
  if (!sk || sk.__orochi383 || typeof sk.execute !== "function") return;
  Object.defineProperty(sk, "__orochi383", { value: true, enumerable: false });
  const orig = sk.execute;
  sk.execute = async (b: any, self: Entity, tgt: Entity, ctx?: any, opts?: any) => {
    if (!bettingActive() || !isOrochi(self) || phaseOf(self) !== "BITE_READY") return orig(b, self, tgt, ctx, opts);
    const ir = sk.ir, saved = ir.forms;
    ir.forms = [];
    try { return await orig(b, self, tgt, ctx, opts); } finally { ir.forms = saved; }
  };
}

// ───────────────────────── AI / gate / cost ─────────────────────────

function gate(battle: any, self: Entity, sk: any): string | null {
  if (!bettingActive()) return null;
  const id = sk?.ir?.id;
  if (id === "383_03" && isOrochi(self) && phaseOf(self) !== "FINAL") return "SERPENT_GOD_STANCE_ONLY";
  if (id !== "383_02" || !isOrochi(self)) return null;
  if (phaseOf(self) === "FINAL") return "REPLACED_BY_BITE_USED";
  if (offField(self) || serpentOf(battle, self)) return "SERPENT_GOD_ON_FIELD";
  if (phaseOf(self) !== "BITE_READY") {
    const team = battle.teams[self.teamId];
    const busy = (team.summons ?? []).filter((s: any) => s.alive && s.caps?.occupiesSummonSlot).length >= (team.summonSlots ?? 1);
    if (busy) return "SUMMON_SLOT_BUSY";
  }
  return null;
}

function cost(_battle: any, self: Entity, sk: any, base: number): number {
  // The cast path passes the IR, the AI path the skill object.
  if (!bettingActive() || (sk?.ir?.id ?? sk?.id) !== "383_02" || !isOrochi(self)) return base;
  return base + streakOf(self);
}

function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive()) return null;
  const orbs = battle.teams[self.teamId].orbs;
  const can = (sk: any) => !!sk && orbs.canPay(costOf(sk)) && !gate(battle, self, sk);
  const basic = skillById(self, "383_01");
  if (isSerpent(self)) {
    const r = skillById(self, "383_03");
    if (can(r)) return { skill: r, rule: "蛇神: 鬼火充足时 → 审判仪式 (KB)" };
    return basic ? { skill: basic, rule: "蛇神: 鬼火不足 → 灵魂惩戒" } : null;
  }
  if (!isOrochi(self)) return null;
  if (phaseOf(self) === "FINAL") {
    const f = skillById(self, "383_03");
    if (can(f)) return { skill: f, rule: "神堕八岐大蛇: 鬼火充足时 → 终焉裁决" };
    return { skill: basic, rule: "神堕八岐大蛇: 鬼火不足 → 灵魂惩戒" };
  }
  if (skipsPower(self)) return { skill: basic, rule: "神堕八岐大蛇: 蛇神未到回合就被击败 → 不施放神堕之力 (KB note)" };
  const p = skillById(self, "383_02");
  if (can(p)) return { skill: p, rule: "神堕八岐大蛇: 未处于蛇神状态时优先 → " + (phaseOf(self) === "BITE_READY" ? BITE : "神堕之力") + " (KB)" };
  return { skill: basic, rule: "神堕八岐大蛇: 神堕之力不可用或鬼火不足 → 灵魂惩戒" };
}

// ───────────────────────── install ─────────────────────────

function installGlobal(battle: any): void {
  installTurnTracker(battle);
  // L3: the Serpent God takes 30% less AoE damage.
  ensureGlobalHandler(battle, "betting:383:aoe-cut", EV.BEFORE_DAMAGE, (ctx: any) => {
    const t: Entity | undefined = ctx?.input?.target, src: Entity | undefined = ctx?.input?.source;
    if (!bettingActive() || !t || !src || !ctx.result || ctx.result.ignoresModifiers || !isSerpent(t)) return;
    if (!isAoeHit(battle, src)) return;
    ctx.result.final *= 1 - OROCHI.serpentAoeCut;
    battle.trace.push({ t: "PASSIVE_PROC", actor: t.id, skill: "神堕之力", effect: "蛇神受到的群体伤害下降30%", src: src.id });
  });
  ensureGlobalHandler(battle, "betting:383:turn-start", EV.TURN_START, (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (!bettingActive() || !a?.alive) return;
    if (isSerpent(a)) setNote(a, N_ACTED, 1);
    if (!isCorrupted(a) || !(ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN")) return;
    const loss = a.hp * OROCHI.corrLoss;
    if (loss > 0) battle.lose(a, loss);
    battle.trace.push({ t: "PASSIVE_PROC", actor: a.id, skill: "堕化", effect: "回合开始时腐蚀自身当前24%生命", amount: Math.round(loss) });
    if (a.statuses.some(s => s.def.id === "sleep") && a.remove("sleep", true))
      battle.trace.push({ t: "STATUS_REMOVE", id: a.id, status: "sleep", name: "沉睡", by: "堕化", src: a.id, skill: "堕化" });
  });
  ensureGlobalHandler(battle, "betting:383:death", EV.DEATH, (ctx: any) => {
    const t: Entity | undefined = ctx?.target;
    if (!bettingActive() || !t) return;
    for (const o of orochisOf.get(battle) ?? []) {
      if (t.id === o.id) { releaseSeals(battle, o); continue; }
      if (isSerpent(t) && formOwnerOf(t) === o.id && o.alive) {
        o.addStatus(defeatSpdDef(), o.id, 1, 1, [{ prop: "spd", value: OROCHI.defeatSpd, mode: "FIXED" }]);
        battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: "神堕之力", effect: "蛇神被击败：提升100点速度，持续1个回合" });
        if (noteValue(t, N_ACTED) === null) setNote(o, N_SKIP, 1);
        continue;
      }
      if (!corruptedBy(t, o) || !o.alive) continue;
      setNote(o, N_FALLEN, fallenOf(o) + 1);
      const s = serpentOf(battle, o);
      const who = s ?? o;
      battle.trace.push({ t: "PASSIVE_PROC", actor: o.id, skill: "堕化", effect: "携带者阵亡：献祭成堕落之剑（" + fallenOf(o) + "），提升40%行动条", target: t.id });
      shiftBar(battle, who, OROCHI.corrBar, "堕化");
      breakSword(battle, o, "堕化携带者阵亡");
    }
  });
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const os = entities.filter(isOrochi);
  if (!os.length) return out;
  if (!initAtk.has(battle)) initAtk.set(battle, new Map((battle.allEntities() as Entity[]).map(e => [e.id, e.prop("atk")])));
  const list = orochisOf.get(battle) ?? [];
  for (const o of os) if (!list.includes(o)) list.push(o);
  orochisOf.set(battle, list);
  installGlobal(battle);
  for (const o of os) {
    wrapPower(o);
    registerOwnerHandler(battle, "betting:383:upper-hand:" + o.id, o.id, EV.BATTLE_START, async (ctx: any) => {
      if (ctx?.self?.id === o.id) await upperHand(battle, o);
    }, "SELF", { passive: false });
    out.push({ entityId: o.id, mechanic: "灵魂惩戒 125% · 神堕之力 蛇神 (380% ATK HP, Orochi's stats, AoE -30%, L4 +100 SPD on defeat, L5 先机), seals 6% ally initial ATK per cast (returned on death), +1 onibi per consecutive cast · 审判仪式 188%+25%/20% serpent HP AoE, L2 heal 12%/step, L3 bar 8%/step, L5 ATK draw ≤100%, breaks 1 Feather Slash, 堕化 on 1 ally, Orochi returns · 堕化 +40% SPD, -24% current HP per turn, death ⇒ +40% bar & 1 break · 5 breaks ⇒ 蛇神之噬 / 终焉裁决 313% + 4x128%" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "383_02": { note: "神堕之力: Serpent God HP 380% ATK at L2 (compiled 200%); seals, cost growth, L3 AoE cut, L4 speed, L5 先机 and the Serpent God's stats / Soul Reproach run in betting-fallen-god-orochi.ts",
      patch: { forms: [{ tipsId: "3831", name: "蛇神", trigger: "ON_CAST", placement: "SELF", returnOn: "SUMMON_DEATH", returnOnSource: "TIPS",
        spec: { tipsId: "3831", name: "蛇神", hp: { prop: "atk", ratio: OROCHI.serpentHp }, inheritInitialStats: false, noAction: false,
          suppressSoul: false, suppressPassive: false, inherit: [], auras: [], immuneTo: ["DEBUFF", "BANISH"], spdBonus: null,
          onDefeatRevive: null, victoryRule: null, oncePerTarget: false, maxEntries: null,
          evidence: "无法改变生命上限，生命为神堕八岐大蛇攻击200%（L2: 380%），免疫减益和放逐。当蛇神通过审判仪式破除天羽羽斩镇压或受到致命伤害时，本体重新回到场上。" } }] } },
    "383_03": { note: "审判仪式: 堕化 goes on 1 ally other than Orochi (betting-fallen-god-orochi.ts), not on self; the per-HP steps, sword break and Orochi's return run there too",
      patch: { statusRefConditionOnly: [0], targeting: ["敌方全体"] } },
  }),
  cost,
  damageHook,
  afterCast,
  ruleSkill,
  gate,
  install,
};
