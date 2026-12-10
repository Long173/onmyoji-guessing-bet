// tests/betting-mechanics-25a.ts — pool kit 食发鬼 221 Kamikui (betting-kamikui.ts), MAX (betting) mode:
//   发鞭 120% (compiled), 迷烟 100% base Sleep for the bearer's next turn (contest, compiled control removed,
//   fallback-safe), tips_102 wake-on-damage rule (and deferral to 食梦貘's rule), 真实之颜 104% AoE + awakened −30% bar
//   on every enemy (bar locks respected), compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-25a.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, DamageType } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const YUMEKUI = await import(R + "compile/betting-yumekui.ts");
const E = await import(R + "compile/betting-kamikui.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, tol = 0.01) => Math.abs(a / b - 1) < tol;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [],
});
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t25a" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => E.isKamikui(e));
  return { b, k, installed, foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const sleepOf = (e: any) => e.statuses.find((s: any) => s.def.id === "sleep");
const dispatch = async (b: any, code: string, ctx: any, owner: any) => {
  await b.bus.dispatch(code, ctx, owner.id, owner.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const ref = async (b: any, src: any, dst: any) => {
  const hp = dst.hp;
  const r = await dealDamage(b, { source: src, target: dst, base: src.prop("atk"), rate: 1, type: DamageType.NORMAL });
  await b.drainEvents();
  dst.hp = hp;
  return r.final;
};
const dmgRows = (tr: any[], src: number, dst?: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && (dst === undefined || t.dst === dst));
/** One cast as the engine runs it: execute (incl. after-cast), then SKILL_END. */
async function cast(b: any, k: any, id: string, target: any) {
  const s = sk(k, id);
  b.teams[k.teamId].orbs.orb = 8;
  const mk = b.trace.length;
  await b.withinResolution({ id: "SKILL:" + s.name, type: "SKILL" }, () => s.execute(b, k, target));
  const afterExec = since(b, mk);
  await dispatch(b, EV.SKILL_END, { battle: b, actor: k, skill: s, target, type: "NORMAL" }, k);
  return { afterExec, tr: since(b, mk) };
}

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["221_01", "221_02", "221_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kamikui.ts"));
  ok("hand-written AI rule registered (compiled row drops a condition)", bettingAiRuleOf(221) === "betting-kamikui.ts");
  ok("patch: 221_02 compiled control removed", Array.isArray((M7_PATCHES as any)["221_02"]?.patch?.controlRefs) && (M7_PATCHES as any)["221_02"].patch.controlRefs.length === 0);
  const { k, installed } = await match([unit(221, 30000)], [unit(328, 30000)]);
  ok("installed once for Kamikui", installed.length === 1 && installed[0].entityId === k.id);
}

sec("[1] 发鞭: 120% ATK (compiled)");
{
  const { b, k, foes } = await match([unit(221, 30000)], [unit(328, 60000)]);
  const r = await ref(b, k, foes[0]);
  const { tr } = await cast(b, k, "221_01", foes[0]);
  const d = dmgRows(tr, k.id, foes[0].id);
  ok("one hit of 120%", d.length === 1 && near(Number(d[0].final), 1.2 * r), `${d[0]?.final} ref ${r}`);
  ok("no Sleep, no bar push", !sleepOf(foes[0]) && !tr.some((t: any) => t.t === "TIMELINE_SHIFT"));
}

sec("[2] 迷烟: 100% base Sleep for the bearer's next turn");
{
  const { b, k, foes } = await match([unit(221, 30000)], [unit(328, 30000), unit(328, 30000)]);
  const { afterExec, tr } = await cast(b, k, "221_02", foes[1]);
  ok("compiled control gone: no Sleep during execute", !afterExec.some((t: any) => t.t === "STATUS_APPLY" && t.status === "sleep"));
  const st = sleepOf(foes[1]);
  ok("Sleep on the target (not the other enemy)", !!st && !sleepOf(foes[0]));
  ok("1 turn, counted on the bearer's turns", st?.remaining === 1 && st?.def.durationPolicy === "TARGET_TURN", `${st?.remaining} ${st?.def.durationPolicy}`);
  ok("traced as 迷烟 (tips_102)", tr.some((t: any) => t.t === "STATUS_APPLY" && t.status === "sleep" && t.dst === foes[1].id && t.ref === "tips_102"));
  ok("no damage", dmgRows(tr, k.id).length === 0);
  ok("3 onibi paid", b.teams[0].orbs.orb === 5, String(b.teams[0].orbs.orb));
  // Kamikui's own turn ends: the Sleep stays (TARGET_TURN); the bearer's turn end removes it.
  await dispatch(b, EV.TURN_END, { actor: k, type: "NORMAL" }, k);
  b.tickStatuses?.(k);
  ok("still asleep after Kamikui's turn", !!sleepOf(foes[1]));
  const ctl = foes[1].statusDefs().some((d: any) => d.preventsAction);
  ok("sleeper cannot act", ctl);
}

sec("[3] 迷烟: effect RES contest; no Sleep without a cast (fallback / other skills)");
{
  let landed = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const { b, k, foes } = await match([unit(221, 30000)], [unit(328, 30000, { efr: 100 })], seed);
    await cast(b, k, "221_02", foes[0]);
    if (sleepOf(foes[0])) landed++;
  }
  ok("100% RES: lands sometimes, not always (100% base vs 100% RES)", landed > 0 && landed < 12, String(landed));
  const { b, k, foes } = await match([unit(221, 30000)], [unit(328, 30000)]);
  await dispatch(b, EV.SKILL_END, { battle: b, actor: k, skill: sk(k, "221_02"), target: foes[0], type: "NORMAL" }, k);
  ok("SKILL_END without the after-cast (cast fell back) ⇒ no Sleep", !sleepOf(foes[0]));
  E.KIT.afterCast!(b, k, sk(k, "221_02").ir);
  await dispatch(b, EV.ACTION_END, { actor: k, type: "NORMAL" }, k);
  await dispatch(b, EV.SKILL_END, { battle: b, actor: k, skill: sk(k, "221_01"), target: foes[0], type: "NORMAL" }, k);
  ok("an out-of-turn cast's mark does not leak into a later 发鞭", !sleepOf(foes[0]));
}

sec("[4] tips_102: a sleeper that takes damage wakes up");
{
  const { b, k, foes } = await match([unit(221, 30000), unit(328, 30000)], [unit(328, 60000), unit(328, 60000)]);
  await cast(b, k, "221_02", foes[0]);
  ok("asleep", !!sleepOf(foes[0]));
  const mk = b.trace.length;
  await dealDamage(b, { source: b.teams[0].members[1], target: foes[0], base: 1000, rate: 1, type: DamageType.NORMAL });
  await b.drainEvents();
  ok("woken by an ally's hit", !sleepOf(foes[0]) && since(b, mk).some((t: any) => t.t === "STATUS_REMOVE" && t.by === "WAKE" && t.id === foes[0].id));
  await cast(b, k, "221_02", foes[1]);
  const { tr } = await cast(b, k, "221_03", foes[0]);
  ok("woken by her own 真实之颜", !sleepOf(foes[1]) && tr.some((t: any) => t.t === "STATUS_REMOVE" && t.by === "WAKE" && t.id === foes[1].id));
}

sec("[5] With 食梦貘 on the field, his wake rule runs (his own damage does not wake)");
{
  const { b, k, foes } = await match([unit(221, 30000), unit(257, 30000)], [unit(328, 60000)]);
  YUMEKUI.KIT.install!(b, b.allEntities());
  const y = b.teams[0].members.find((e: any) => YUMEKUI.isYumekui(e));
  await cast(b, k, "221_02", foes[0]);
  ok("asleep", !!sleepOf(foes[0]));
  await dealDamage(b, { source: y, target: foes[0], base: 1000, rate: 1, type: DamageType.NORMAL });
  await b.drainEvents();
  ok("Yumekui's hit: still asleep (his passive)", !!sleepOf(foes[0]));
  const mk = b.trace.length;
  await dealDamage(b, { source: k, target: foes[0], base: 1000, rate: 1, type: DamageType.NORMAL });
  await b.drainEvents();
  ok("Kamikui's hit wakes it, once (one rule ran)", !sleepOf(foes[0]) && since(b, mk).filter((t: any) => t.t === "STATUS_REMOVE" && t.by === "WAKE").length === 1);
}

sec("[6] 真实之颜: 104% to all enemies + awakened −30% action bar on each");
{
  const { b, k, foes } = await match([unit(221, 30000)], [unit(328, 60000), unit(328, 60000), unit(328, 60000)]);
  const r = await ref(b, k, foes[0]);
  foes.forEach((f: any, i: number) => { b.timeline.get(f.id).pos = [5000, 2000, 1000][i]; });
  b.timeline.lockPredicate = ((prev: any) => (id: number) => id === foes[2].id || (prev?.(id) ?? false))(b.timeline.lockPredicate);
  const { tr } = await cast(b, k, "221_03", foes[0]);
  const d = dmgRows(tr, k.id);
  ok("104% on each of the 3 enemies", d.length === 3 && d.every((t: any) => near(Number(t.final), 1.04 * r)), JSON.stringify(d.map((t: any) => Math.round(t.final))) + " ref " + Math.round(r));
  ok("bar 50% → 20%", near(b.timeline.get(foes[0].id).pos, 5000 - 0.3 * GOAL), String(b.timeline.get(foes[0].id).pos));
  ok("bar 20% → 0 (floored)", b.timeline.get(foes[1].id).pos === 0, String(b.timeline.get(foes[1].id).pos));
  ok("locked bar not moved (TIMELINE_LOCKED)", b.timeline.get(foes[2].id).pos === 1000 && tr.some((t: any) => t.t === "TIMELINE_LOCKED" && t.id === foes[2].id));
  ok("push traced as 真实之颜·觉醒", tr.filter((t: any) => t.t === "TIMELINE_SHIFT" && t.direction === "push" && t.skill === "真实之颜·觉醒").length === 2);
  ok("own bar untouched", !tr.some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === k.id));
}

sec("[7] KB AI (hand-written): ≥2 enemies and onibi > 5 ⇒ 真实之颜; 3 < onibi < 5 ⇒ 50% 迷烟; else 发鞭");
{
  const { b, k } = await match([unit(221, 30000)], [unit(328, 30000), unit(328, 30000)]);
  b.teams[0].orbs.orb = 8;
  const pick = b.skillSelector(b, k, b.enemiesOf(k.teamId));
  ok("8 onibi, 2 enemies ⇒ 真实之颜", pick?.ir?.id === "221_03", String(pick?.ir?.id));
  ok("decided by the betting rule", (b.trace as any[]).some((t: any) => t.t === "AI_DECISION" && t.reason === "BETTING_RULE" && t.actor === k.id));
  b.teams[0].orbs.orb = 5;
  const p5 = b.skillSelector(b, k, b.enemiesOf(k.teamId));
  ok("5 onibi (not > 5, not < 5) ⇒ 发鞭", p5?.ir?.id === "221_01", String(p5?.ir?.id));
  let smoke = 0, basic = 0;
  for (let seed = 1; seed <= 16; seed++) {
    const m = await match([unit(221, 30000)], [unit(328, 30000), unit(328, 30000)], seed);
    m.b.teams[0].orbs.orb = 4;
    const p = m.b.skillSelector(m.b, m.k, m.b.enemiesOf(m.k.teamId));
    if (p?.ir?.id === "221_02") smoke++;
    if (p?.ir?.id === "221_01") basic++;
  }
  ok("4 onibi ⇒ 迷烟 or 发鞭 (50%)", smoke > 0 && basic > 0 && smoke + basic === 16, `smoke ${smoke} basic ${basic}`);
  const one = await match([unit(221, 30000)], [unit(328, 30000)]);
  one.b.teams[0].orbs.orb = 8;
  const p1 = one.b.skillSelector(one.b, one.k, one.b.enemiesOf(one.k.teamId));
  ok("1 enemy left, 8 onibi ⇒ 发鞭 (the compiled row cast 真实之颜 here)", p1?.ir?.id === "221_01", String(p1?.ir?.id));
  let smoke1 = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const m = await match([unit(221, 30000)], [unit(328, 30000)], seed);
    m.b.teams[0].orbs.orb = 4;
    if (m.b.skillSelector(m.b, m.k, m.b.enemiesOf(m.k.teamId))?.ir?.id === "221_02") smoke1++;
  }
  ok("1 enemy left, 4 onibi ⇒ 迷烟 sometimes (row 2 has no enemy-count condition)", smoke1 > 0 && smoke1 < 12, String(smoke1));
}

sec("[8] Full battle");
{
  let faces = 0, pushes = 0, sleeps = 0, finished = 0, badSleep = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const { b, k } = await match([unit(221, 30000, { spd: 130 }), unit(220, 30000), unit(306, 30000)], [unit(220, 30000), unit(306, 30000), unit(328, 30000)], seed, false);
    await b.run();
    const tr = b.trace as any[];
    if (b.winner !== undefined && b.winner !== null) finished++;
    faces += tr.filter((t: any) => t.t === "SKILL_CAST" && t.actor === k.id && t.skill === "真实之颜").length;
    pushes += tr.filter((t: any) => t.t === "TIMELINE_SHIFT" && t.skill === "真实之颜·觉醒").length;
    sleeps += tr.filter((t: any) => t.t === "STATUS_APPLY" && t.src === k.id && t.status === "sleep").length;
    badSleep += tr.filter((t: any) => t.t === "STATUS_APPLY" && t.src === k.id && t.status === "sleep" && t.ref !== "tips_102").length;
  }
  ok("battles finish", finished === 4, String(finished));
  ok("Kamikui casts 真实之颜", faces > 0, String(faces));
  ok("its bar pushes happen", pushes > 0, String(pushes));
  ok("every Sleep she applies comes from the kit", badSleep === 0, `${sleeps} sleeps, ${badSleep} compiled`);
}

sec("[9] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, installed } = await match([unit(221, 30000)], [unit(220, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no after-cast", (await E.KIT.afterCast!(b, b.teams[0].members[0], { id: "221_03" })) === false);
  ok("BASE: no wake rule", !b.bus.hasHandler("betting:221:wake"));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-25a: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
