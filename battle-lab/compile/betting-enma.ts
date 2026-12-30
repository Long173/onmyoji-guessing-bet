// compile/betting-enma.ts — 大夜摩天阎魔 (SP 385, Global "Yamalord Enma") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.json 385_01..385_03 (+ upgrade lines), buffs 3851_1 阎魔之目 (Enma's Eye) / 3856_1 恶灵刑期
// (Evil Spirit Sentence), tips_3853 轮回之簿 / tips_27 可行动状态 / tips_3 控制效果 / tips_1 解除 / tips_107 变形;
// data/kb/en-text.json (Global, same meaning); data/kb/ai.json row 385. Before this module only the compiled damage ran:
// no Eye / Sentence at all, 安魂鬼域 hit every enemy (targeting "敌方全体" + "敌方目标"), no 轮回之簿 (passive off).
//   亡者裁决 (385_01) · 125% ATK + 60% base chance 1 Eye.
//   安魂鬼域 (385_03, 3 onibi) · 256% ATK on ONE enemy; 70% base chance 变形 (morph) 1 turn; 60% base chance 2 Eye on
//        every enemy (one contest each); L5: morph did not land ⇒ 100% base chance 1 Eye on the target.
//   阎魔之目 (Eye) · debuff state, 1 turn of the BEARER (user, 2026-12-01: "1 lượt"; refreshed by each new stack). At 3
//        stacks: all stacks consumed ⇒ 1 Sentence.
//   恶灵刑期 (Sentence) · debuff mark, undispellable (mark), lasts until the end of the bearer's next turn (user,
//        2026-12-04: "hết lượt người mang debuff thì hết"): during that turn its skills are on cooldown ⇒ it can only
//        use its normal attack (betting gate). Enma −5% SPD per living enemy carrying one of her Sentences (rebuilt
//        when a Sentence lands, expires or its bearer dies).
//   轮回之簿 (385_02, passive) · after each of her turns: Book = 30% of the battle-start max HP sum of the non-summon
//        allies (set, not added). Enemy damage to a non-summon ally lowers it. Book fully consumed, or a non-summon ally
//        killed ⇒ if she is actionable: free 安魂鬼域 on the damage source AFTER the current turn has ended (queued, run
//        at the next turn start — user, 2026-12-04 — so its Sentence outlives the source's turn-end tick; skipped if
//        by then she is dead / controlled or the source is gone); if she is under control: remove every control on her
//        and +30% bar at once. At most 5 times between two of her turn starts (user, 2026-12-01: resets each Enma turn).
//        L5: after an enemy turn, if no enemy carries a Sentence, 60% base chance 1 Eye on that enemy.
//   AI (KB) · 安魂鬼域 whenever 3 onibi are free, no low-HP preference; left to the KB rules.
// Readings (unverified — listed in the coverage note):
//   · One Sentence per unit: Eyes that reach 3 on a unit that already has one are consumed with no second Sentence.
//   · "受到敌方伤害" = the final damage of an enemy hit (shield-absorbed part included); the overflow past 0 is lost.
//   · Book triggers on an ally death only when the killer is an enemy; Enma's own death never triggers it.
//   · The free cast needs the damage source alive and targetable; nothing happens (no use counted) otherwise.
//   · "非召唤物友方" for the Book total includes Enma herself.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory, TurnType } from "../kernel/types.ts";
import { StatusBook, isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { targetableFoes, foeUnits,
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, noteValue, setNote, applyContested,
  untargetableInBetting, shiftBar, controlsOn, clearControls, setStackedStatus, stacksOn, entityById, isVictim
} from "./betting-shared.ts";

export const ENMA = Object.freeze({
  s1Ratio: 125, s1EyeChance: 0.6,
  s3Ratio: 256, morphChance: 0.7, morphTurns: 1, aoeEyeChance: 0.6, aoeEyeStacks: 2, fallbackEyeChance: 1,
  eyeTurns: 1, eyeCap: 3, sentenceTurns: 1, spdPerSentence: -0.05, sentenceCap: 5,
  bookRatio: 0.3, bookUses: 5, controlledBar: 0.3, l5EyeChance: 0.6,
});
export const EYE_ID = "bet:3851_1", SENTENCE_ID = "bet:3856_1", SLOW_ID = "bet:3856_slow";
const N_BOOK = "385:book:", N_BASE = "385:bookBase:", N_USES = "385:bookUses:", N_PENDING = "385:bookPending:";

const eyeDef = () => markDef({ id: EYE_ID, name: "阎魔之目", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】累计3层时，消耗当前层数并转化为恶灵刑期。(betting: 持续携带者1回合)" }, StatusBook);
const sentenceDef = () => markDef({ id: SENTENCE_ID, name: "恶灵刑期", category: StatusCategory.DEBUFF_MARK, durationPolicy: "TARGET_TURN",
  desc: "【减益、印记】携带者的技能在回合开始时进入冷却（betting: 持续到携带者回合结束，只能普攻）。敌方每携带1个，大夜摩天阎魔降低5%速度。" }, StatusBook);
const slowDef = () => markDef({ id: SLOW_ID, name: "恶灵刑期·减速", category: StatusCategory.COMMON_MARK, durationPolicy: "GLOBAL",
  desc: "betting-enma: 敌方每携带1个恶灵刑期，自身降低5%速度" }, StatusBook);

export const isEnma = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "385_02") && !!skillById(e, "385_03");
export const eyesOn = (v: Entity, src: Entity): number => stacksOn(v, EYE_ID, src.id);
export const hasSentence = (v: Entity): boolean => v.statuses.some(s => s.def.id === SENTENCE_ID);
export const bookOf = (m: Entity): number => Number(noteValue(m, N_BOOK) ?? 0);
export const bookUsesOf = (m: Entity): number => Number(noteValue(m, N_USES) ?? 0);
const enemiesOf = (battle: any, m: Entity): Entity[] =>
  targetableFoes(battle, m);
const basicOf = (e: Entity): any => e.skills.find((s: any) => Number(s.cost) === 0) ?? null;

/** Enma −5% SPD per living enemy carrying one of her Sentences. */
export function refreshSlow(battle: any, m: Entity): number {
  const n = foeUnits(battle, m)
    .filter(e => e.alive && e.statuses.some(s => s.def.id === SENTENCE_ID && s.sourceId === m.id)).length;
  return setStackedStatus(m, slowDef(), n, ENMA.sentenceCap, m.id, [{ prop: "spd", value: ENMA.spdPerSentence, mode: "ADD_RATE" }]);
}

/** Eye stacks (one contest); 3 stacks ⇒ consumed into a Sentence. Returns true when the Eye landed. */
export async function addEyes(battle: any, m: Entity, v: Entity, n: number, p: number, skill: string): Promise<boolean> {
  if (!v?.alive) return false;
  const landed = await applyContested(battle, m, v, eyeDef(), p, ENMA.eyeTurns, [], { skill, ref: "buff_3851_1", stacks: n, cap: ENMA.eyeCap });
  if (!landed || eyesOn(v, m) < ENMA.eyeCap) return landed;
  const st = v.statuses.find(s => s.def.id === EYE_ID && s.sourceId === m.id);
  if (st) v.expireStatus(st);
  if (hasSentence(v)) {
    battle.trace.push({ t: "STACKS", id: v.id, status: EYE_ID, name: "阎魔之目", stacks: 0, reason: "3层消耗（已有恶灵刑期）" });
    return landed;
  }
  v.addStatus(sentenceDef(), m.id, 1, ENMA.sentenceTurns, [], 1);
  battle.trace.push({ t: "STATUS_APPLY", src: m.id, dst: v.id, status: SENTENCE_ID, name: "恶灵刑期", category: StatusCategory.DEBUFF_MARK, duration: ENMA.sentenceTurns, ref: "buff_3856_1", known: true, skill: "阎魔之目·3层" });
  refreshSlow(battle, m);
  return landed;
}

/** One hit of `ratio`% ATK through the normal damage path. */
const strike = (battle: any, m: Entity, v: Entity, ratio: number, name: string) =>
  battle.withinResolution({ id: "HIT:" + name + "#1", type: "HIT" }, () =>
    battle.damage(m, v, m.prop("atk") * ratio / 100, DamageType.NORMAL, 1, null));

const pickTarget = (battle: any, m: Entity, primary?: Entity): Entity | null =>
  primary?.alive && isVictim(m, primary) ? primary : enemiesOf(battle, m)[0] ?? null;

/** 安魂鬼域: single hit, morph, AoE Eyes, L5 fallback Eye. */
export async function realm(battle: any, m: Entity, v: Entity, x: any): Promise<void> {
  const ratio = Number(x?.damage?.[0]?.ratioMax ?? ENMA.s3Ratio);
  await strike(battle, m, v, ratio, x?.name ?? "安魂鬼域");
  const morphed = v.alive && await applyContested(battle, m, v, StatusBook.get("morph")!, ENMA.morphChance, ENMA.morphTurns, [], { skill: "安魂鬼域", ref: "tips_107" });
  for (const e of enemiesOf(battle, m)) await addEyes(battle, m, e, ENMA.aoeEyeStacks, ENMA.aoeEyeChance, "安魂鬼域");
  if (!morphed && v.alive) await addEyes(battle, m, v, 1, ENMA.fallbackEyeChance, "安魂鬼域·L5");
}

function damageHook(x: any): any {
  if (!bettingActive() || (x?.id !== "385_01" && x?.id !== "385_03")) return null;
  return {
    kind: x.id === "385_01" ? "ENMA_VERDICT" : "ENMA_REALM",
    run: async (battle: any, m: Entity, hurt: Entity[], primary?: Entity) => {
      const v = pickTarget(battle, m, primary);
      if (!v) return;
      hurt.push(v);
      if (x.id === "385_03") return realm(battle, m, v, x);
      await strike(battle, m, v, Number(x.damage?.[0]?.ratioMax ?? ENMA.s1Ratio), x.name ?? "亡者裁决");
      await addEyes(battle, m, v, 1, ENMA.s1EyeChance, "亡者裁决");
    },
  };
}

/** Sentence: every skill but the normal attack is on cooldown for the bearer. */
function gate(battle: any, self: Entity, sk: any): string | null {
  if (!bettingActive() || !hasSentence(self) || Number(sk?.cost) < 0 || sk === basicOf(self)) return null;
  return "EVIL_SPIRIT_SENTENCE";
}

/** 轮回之簿 trigger (book consumed / ally killed). */
export async function bookTrigger(battle: any, m: Entity, source: Entity | null, why: string): Promise<void> {
  if (!m.alive || bookUsesOf(m) >= ENMA.bookUses) return;
  if (controlsOn(m).length > 0 || isActionPrevented(m.statusDefs())) {
    setNote(m, N_USES, bookUsesOf(m) + 1);
    const n = clearControls(battle, m, m, "轮回之簿");
    shiftBar(battle, m, ENMA.controlledBar, "轮回之簿");
    battle.trace.push({ t: "PASSIVE_PROC", actor: m.id, skill: "轮回之簿", effect: "控制中：解除" + n + "个控制并增加30%行动条", reason: why });
    return;
  }
  if (!skillById(m, "385_03") || !source?.alive || source.teamId === m.teamId || untargetableInBetting(source)) return;
  setNote(m, N_USES, bookUsesOf(m) + 1);
  // The free cast comes after the current turn is over (user, 2026-12-04): queued, run at the next turn start, so a
  // Sentence it lands outlives the source's own turn-end tick.
  setNote(m, N_PENDING, [...pendingOf(m), source.id + "|" + why].join(";"));
  battle.trace.push({ t: "PASSIVE_PROC", actor: m.id, skill: "轮回之簿", effect: "触发：本回合结束后对伤害来源无消耗施放安魂鬼域", target: source.id, reason: why });
}

const pendingOf = (m: Entity): string[] => (noteValue(m, N_PENDING) ?? "").split(";").filter(Boolean);

/** Runs the queued free 安魂鬼域 casts (next turn start, after the triggering turn has fully ended). */
export async function flushBook(battle: any, m: Entity): Promise<void> {
  const queue = pendingOf(m);
  if (!queue.length) return;
  setNote(m, N_PENDING, null);
  const realmSk = skillById(m, "385_03");
  for (const item of queue) {
    const [id, why] = item.split("|");
    const source = entityById(battle, Number(id));
    if (!realmSk || !m.alive || controlsOn(m).length > 0 || isActionPrevented(m.statusDefs())) return;
    if (!source?.alive || untargetableInBetting(source)) continue;
    battle.trace.push({ t: "SUBCAST", actor: m.id, ref: "385_03", skill: realmSk.name, target: source.id, clause: "轮回之簿：" + why + " ⇒ 回合结束后对伤害来源无消耗施放安魂鬼域" });
    await battle.runPseudoTurn(m, TurnType.PSEUDO_TURN, { skill: realmSk, target: source, free: true });
  }
}

const turnAction = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  for (const m of entities.filter(isEnma)) {
    const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive: boolean) =>
      registerOwnerHandler(battle, "betting:385:" + id + ":" + m.id, m.id, code, fn, range, { passive });
    const base = (battle.teams[m.teamId].members as Entity[]).filter(a => !isSummonUnit(a)).reduce((s, a) => s + a.maxHp, 0);
    setNote(m, N_BASE, Math.round(base));
    // Queued free casts run first, at whichever unit's turn start comes next (the triggering turn is over by then).
    reg("book-flush", EV.TURN_START, async (ctx: any) => { if (turnAction(ctx)) await flushBook(battle, m); }, "ALL", true);
    // Bookkeeping (not the passive itself): the 5-use window restarts at each of her turns.
    reg("uses-reset", EV.TURN_START, (ctx: any) => { if (ctx?.actor?.id === m.id && turnAction(ctx)) setNote(m, N_USES, 0); }, "SELF", false);
    reg("record", EV.ACTION_END, (ctx: any) => {
      if (ctx?.actor?.id !== m.id || !turnAction(ctx) || !m.alive) return;
      const book = Math.round(Number(noteValue(m, N_BASE) ?? 0) * ENMA.bookRatio);
      setNote(m, N_BOOK, book);
      battle.trace.push({ t: "PASSIVE_PROC", actor: m.id, skill: "轮回之簿", effect: "记录" + book, book });
    }, "SELF", true);
    reg("consume", EV.AFTER_DAMAGE, async (ctx: any) => {
      const v: Entity | undefined = ctx?.input?.target, src: Entity | undefined = ctx?.input?.source;
      if (!v || !src || v.teamId !== m.teamId || isSummonUnit(v) || src.teamId === m.teamId) return;
      const before = bookOf(m);
      if (before <= 0) return;
      const after = Math.max(0, before - Number(ctx?.result?.final ?? 0));
      setNote(m, N_BOOK, after);
      if (after === 0) await bookTrigger(battle, m, src, "轮回之簿被全部消耗");
    }, "ALL", true);
    reg("ally-death", EV.DEATH, async (ctx: any) => {
      const v: Entity | undefined = ctx?.target;
      if (!v || v.id === m.id || v.teamId !== m.teamId || isSummonUnit(v)) return;
      const killer = entityById(battle, ctx?.killerId ?? null);
      if (!killer || killer.teamId === m.teamId) return;
      await bookTrigger(battle, m, killer, "非召唤物友方阵亡");
    }, "ALL", true);
    reg("enemy-death", EV.DEATH, (ctx: any) => { if (ctx?.target && ctx.target.teamId !== m.teamId) refreshSlow(battle, m); }, "ALL", false);
    reg("sentence-expire", EV.STATUS_EXPIRE, (ctx: any) => { if (ctx?.status === SENTENCE_ID) refreshSlow(battle, m); }, "ALL", false);
    // L5 (passive): after an enemy turn, if no enemy carries a Sentence, 60% base chance 1 Eye on it.
    reg("l5-eye", EV.ACTION_END, async (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (!a?.alive || a.teamId === m.teamId || !turnAction(ctx) || !m.alive) return;
      if ((battle.teams[a.teamId].members as Entity[]).some(e => e.alive && hasSentence(e))) return;
      await addEyes(battle, m, a, 1, ENMA.l5EyeChance, "轮回之簿·L5");
    }, "ALL", true);
    out.push({ entityId: m.id, mechanic: "亡者裁决 (125% + 60% Eye) · 安魂鬼域 (256% single, 70% morph, 60% 2 Eye AoE, L5 fallback Eye) · Eye 3 stacks ⇒ Sentence until the bearer's turn ends (normal attack only; −5% SPD each) · 轮回之簿 (30% HP book, consumed / ally killed ⇒ free 安魂鬼域 or cleanse + 30% bar, 5 per Enma turn) · L5 Eye after enemy turns" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "385_02": { note: "轮回之簿: run by betting-enma.ts (compiled bar / purge rows removed)", patch: { timeline: [], purge: [] } },
    "385_03": { note: "安魂鬼域: single target, morph and Eyes run by betting-enma.ts (compiled AoE targeting, control and status slots removed)", patch: { controlRefs: [], statusRefConditionOnly: [0], statusStacks: null } },
  }),
  damageHook,
  gate,
  install,
};
