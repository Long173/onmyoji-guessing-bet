// tests/betting-mechanics-28f.ts — pool kit 灶门炭治郎 359 Tanjiro Kamado (betting-tanjiro359.ts), MAX (betting) mode:
//   wiring + IR patches, First / Fifth / Seventh Form, Water Wheel, Third / Eighth Form, Twisting Whirlpool, Ninth Form,
//   Tenth Form + Total Concentration, Hinokami Kagura, hand-written KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-28f.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { DamageType } = await import(R + "kernel/types.ts");
const { pendingExtraTurns } = await import(R + "kernel/extra-turn.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
const M = await import(R + "compile/betting-tanjiro359.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const weak = (id: number, hp = 40000, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t28f" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const t = b.teams[0].members.find((e: any) => M.isTanjiro(e));
  return { b, t, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const IDS = [203, 205, 202, 203, 205];
const FOES = (n: number, extra: any = {}) => IDS.slice(0, n).map(id => weak(id, 40000, extra));
const RED = (extra: any = {}) => [unit(359, 40000, extra), weak(202), weak(203)];
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
  return since(b, mark);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const dmgOn = (tr: any[], src: any, dst: any) => tr.filter((x: any) => x.t === "DAMAGE" && x.src === src.id && x.dst === dst.id);
/** Skill ratio (%) of each damage row. */
const ratios = (tr: any[], src: any, dst: any) => dmgOn(tr, src, dst).map((x: any) => Math.round(x.breakdown.base / src.prop("atk") * 1000) / 10);
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const setFocus = (b: any, t: any, n: number) => M.gainFocus(b, t, n - M.focusOf(t), "test");
const forceRoll = (b: any, hit: boolean) => {
  const orig = b.rng.testHit.bind(b.rng);
  b.rng.testHit = () => hit;
  return () => { b.rng.testHit = orig; };
};

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares the three skills", ["359_01", "359_03", "359_10"].every(id => bettingKitSkillOf(id)?.module === "betting-tanjiro359.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(359) === "betting-tanjiro359.ts" && !!M.KIT.ruleSkill);
  const { b, t, installed } = await match(RED(), FOES(3));
  ok("installed once", installed.length === 1 && installed[0].entityId === t.id);
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n && near(t.prop("critRes"), 0.3));
  ok("IR patched", !sk(t, "359_03").ir.damageSegments && !sk(t, "359_10").ir.damageSegments
    && sk(t, "359_03").ir.orb.cost === 3 && sk(t, "359_10").ir.orb.cost === 3);
}

sec("[1] First / Fifth / Seventh Form by target HP");
{
  const { b, t, foes } = await match(RED(), FOES(3));
  for (const [hp, want] of [[1, 140], [0.71, 140], [0.7, 100], [0.5, 100], [0.3, 100], [0.29, 140]] as const) {
    foes[0].hp = foes[0].maxHp * hp;
    const tr = await cast(b, t, "359_01", foes[0]);
    ok("target at " + hp * 100 + "% => " + want + "%", JSON.stringify(ratios(tr, t, foes[0])) === "[" + want + "]", JSON.stringify(ratios(tr, t, foes[0])));
  }
}

sec("[2] Water Wheel");
{
  ok("chance 30 / 30 / 50 / 70 / 90 / 100%", [[1, .3], [.81, .3], [.8, .5], [.6, .7], [.4, .9], [.2, 1]].every(([h, p]) => near(M.wheelChance(h), p)));
  const { b, t, foes } = await match(RED(), FOES(3, { atk: 3000 }));
  let undo = forceRoll(b, false);
  let hp0 = t.hp;
  await b.damage(foes[0], t, 3000, DamageType.NORMAL);
  const plain = hp0 - t.hp;
  ok("missed roll: full damage, no stack, no counter", plain > 0 && M.focusOf(t) === 0 && foes[0].hp === foes[0].maxHp);
  undo();
  // cri 0 => testHit(0) must stay false: only the wheel roll is forced.
  const orig = b.rng.testHit.bind(b.rng);
  b.rng.testHit = (p: number) => p > 0 || orig(p);
  hp0 = t.hp;
  let mark = b.trace.length;
  await b.damage(foes[0], t, 3000, DamageType.NORMAL);
  ok("hit roll: damage -70%", near(hp0 - t.hp, plain * 0.3, 1e-3), JSON.stringify({ got: hp0 - t.hp, plain }));
  ok("+1 stack, counter 60% on the source", M.focusOf(t) === 1 && JSON.stringify(ratios(since(b, mark), t, foes[0])) === "[60]");
  // indirect damage (DoT) is answered too
  mark = b.trace.length;
  await b.damage(foes[1], t, 1000, DamageType.INDIRECT);
  ok("indirect damage answered", M.focusOf(t) === 2 && dmgOn(since(b, mark), t, foes[1]).length === 1);
  // damage inside a pseudo turn: reduced + stack, no counter
  const tr = await cast(b, foes[0], "203_01", t);
  ok("counter / assist damage: stack but no counter", M.focusOf(t) > 2 && dmgOn(tr, t, foes[0]).length === 0);
  // unable to act
  const f0 = M.focusOf(t);
  t.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 1, [], 1);
  hp0 = t.hp;
  await b.damage(foes[0], t, 3000, DamageType.NORMAL);
  ok("stunned: nothing", M.focusOf(t) === f0 && near(hp0 - t.hp, plain, 1e-3));
}
{
  // two Tanjiros at 100% chance: the counter is not countered (no endless chain)
  const { b, t, foes } = await match(RED(), [unit(359, 40000), weak(205), weak(202)]);
  t.hp = t.maxHp * 0.15; foes[0].hp = foes[0].maxHp * 0.15;
  const mark = b.trace.length;
  await b.damage(foes[0], t, 100, DamageType.NORMAL);
  ok("mirror: one counter only", since(b, mark).filter((x: any) => x.t === "COUNTER").length === 1);
}

sec("[3] Flowing Dance / Waterfall Basin");
for (const [n, hits] of [[5, 3], [4, 3], [3, 4], [1, 4]] as const) {
  const { b, t, foes } = await match(RED(), FOES(n));
  setOrbs(b, t, 3);
  const tr = await cast(b, t, "359_03", foes[0]);
  ok(n + " enemies: " + hits + " x 75% on each, 3 onibi", foes.every((f: any) => ratios(tr, t, f).join() === Array(hits).fill(75).join()) && b.teams[0].orbs.current === 0,
    foes.map((f: any) => ratios(tr, t, f).length).join());
}

sec("[4] Twisting Whirlpool");
{
  const { b, t, foes } = await match(RED(), FOES(3));
  const stun = () => t.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 3, [], 1);
  const turn = async (type = "NORMAL") => { const mark = b.trace.length; setOrbs(b, t, 0); await b.runTurn(t, type); return since(b, mark); };
  const acted = (tr: any[]) => tr.some((x: any) => x.t === "SKILL_CAST" && x.actor === t.id);
  stun();
  t.addStatus(bearerTurnControl("silence"), foes[0].id, 1, 3, [], 1);
  let tr = await turn();
  ok("every control removed, one new turn queued", !t.hasStatus("stun") && !t.hasStatus("silence") && pendingExtraTurns(b) === 1);
  ok("the controlled turn casts nothing", !acted(tr) && !tr.some((x: any) => x.t === "ACTION_PREVENTED"));
  ok("turn end +1 stack", M.focusOf(t) === 1);
  tr = await turn("NEW_TURN");
  ok("he acts in the new turn", acted(tr) && M.focusOf(t) === 2);
  stun();
  tr = await turn();
  ok("cooldown: the next controlled turn is lost", !acted(tr) && tr.some((x: any) => x.t === "ACTION_PREVENTED") && pendingExtraTurns(b) === 1);
  stun();
  await turn();
  ok("cooldown over: works again", !t.hasStatus("stun") && pendingExtraTurns(b) === 2);
}

sec("[5] Ninth Form");
{
  const { b, t, foes } = await match(RED(), FOES(3, { cri: 100 }));
  ok("Crit RES 30%", near(t.prop("critRes"), 0.3));
  setPos(b, t, GOAL * 0.2);
  await b.runTurn(foes[0], "NORMAL");
  ok("enemy turn: +3%", near(pos(b, t), GOAL * 0.23, 1e-6), String(pos(b, t) / GOAL));
  setPos(b, t, GOAL * 0.2);
  await b.runTurn(b.teams[0].members[1], "NORMAL");
  ok("ally turn: +3%", near(pos(b, t), GOAL * 0.23, 1e-6), String(pos(b, t) / GOAL));
  setPos(b, t, GOAL * 0.2);
  await cast(b, foes[0], "203_01", foes[1]);
  ok("pseudo turn: nothing", near(pos(b, t), GOAL * 0.2, 1e-6));
}

sec("[6] Constant Flux and Total Concentration");
{
  const { b, t, foes } = await match(RED(), FOES(1));
  setOrbs(b, t, 8);
  let tr = await cast(b, t, "359_10", foes[0]);
  ok("0 stacks: 50/60/70/80/120", ratios(tr, t, foes[0]).join() === "50,60,70,80,120", ratios(tr, t, foes[0]).join());
  ok("+2 stacks after the hits, 3 onibi", M.focusOf(t) === 2 && b.teams[0].orbs.current === 5);
  foes[0].hp = foes[0].maxHp;
  tr = await cast(b, t, "359_10", foes[0]);
  ok("2 stacks: last hit 120 x 1.6 = 192", ratios(tr, t, foes[0])[4] === 192, ratios(tr, t, foes[0]).join());
  setOrbs(b, t, 0);
  tr = await cast(b, t, "359_10", foes[0]);
  ok("onibi-short: basic, no stacks", M.focusOf(t) === 4 && dmgOn(tr, t, foes[0]).length === 1);
  setFocus(b, t, 8);
  M.gainFocus(b, t, 5, "test");
  ok("cap 9", M.focusOf(t) === 9);
}

sec("[7] Hinokami Kagura");
{
  const { b, t, foes } = await match(RED(), FOES(3));
  setFocus(b, t, 9);
  setOrbs(b, t, 0);
  ok("costs 0 at 9 stacks", bettingCostOf(b, t, sk(t, "359_10")) === 0);
  const max0 = foes[1].maxHp;
  const tr = await cast(b, t, "359_10", foes[1]);
  const rows = dmgOn(tr, t, foes[1]);
  const want = Math.min(max0 * 0.99, t.prop("atk") * 10);
  ok("50/60/70/80 + true damage min(99% max HP, 1000% ATK)", ratios(tr, t, foes[1]).slice(0, 4).join() === "50,60,70,80" && rows.length === 5
    && rows[4].type === DamageType.TRUE && near(rows[4].breakdown.base, want, 1e-3), JSON.stringify({ base: rows[4]?.breakdown?.base, want, max0 }));
  ok("max HP lowered by the same amount", near(foes[1].maxHp, max0 - rows[4].breakdown.final, 1e-3) && foes[1].hp <= foes[1].maxHp, String(foes[1].maxHp));
  ok("stacks kept, none gained", M.focusOf(t) === 9);
  ok("once per battle: 3 onibi again", !M.kaguraReady(t) && bettingCostOf(b, t, sk(t, "359_10")) === 3);
  setOrbs(b, t, 3);
  const tr2 = await cast(b, t, "359_10", foes[2]);
  ok("then Constant Flux with 9 stacks: 120 x 3.7 = 444", ratios(tr2, t, foes[2])[4] === 444, ratios(tr2, t, foes[2]).join());
}

sec("[8] AI (KB row)");
{
  const { b, t, foes } = await match(RED(), FOES(4));
  const costOf = (s: any) => bettingCostOf(b, t, s);
  const pick = () => M.KIT.ruleSkill!(b, t, costOf)!;
  setOrbs(b, t, 3);
  ok("4 enemies => Flowing Dance", pick().skill.ir.id === "359_03" && pick().rule.includes("流流舞"));
  foes[3].alive = false;
  ok("3 enemies => Waterfall Basin", pick().skill.ir.id === "359_03" && pick().rule.includes("泷壶"));
  setOrbs(b, t, 2);
  ok("2 onibi => First Form", pick().skill.ir.id === "359_01");
  foes[1].alive = false; foes[2].alive = false;
  setOrbs(b, t, 3);
  ok("1 enemy => Constant Flux", pick().skill.ir.id === "359_10");
  foes[1].alive = true; foes[2].alive = true;
  setFocus(b, t, 9);
  setOrbs(b, t, 0);
  ok("9 stacks => Kagura first, even without onibi", pick().skill.ir.id === "359_10" && pick().rule.includes("火之神神乐"));
  const seen = new Set<number>();
  for (let i = 0; i < 60; i++) seen.add(sk(t, "359_10").pickTarget(b, t, foes.filter((f: any) => f.alive)).id);
  ok("Kagura target random", seen.size === 3, [...seen].join());
}

sec("[9] Full battle");
{
  const { b, t } = await match([unit(359, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000), unit(205, 60000)],
    [203, 205, 202, 203].map(id => unit(id, 60000, { atk: 2500 })), 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === t.id);
  ok("AI rows hand-written", dec.length > 0 && dec.every((x: any) => String(x.rule ?? "").includes("灶门炭治郎")), [...new Set(dec.map((x: any) => x.rule))].join(" | "));
  const variants = new Set(tr.filter((x: any) => x.t === "SKILL_VARIANT" && x.actor === t.id).map((x: any) => x.variant));
  ok("Kagura used exactly once", tr.filter((x: any) => x.t === "SKILL_VARIANT" && x.variant === "火之神神乐").length === 1, [...variants].join());
  ok("Water Wheel countered", tr.some((x: any) => x.t === "COUNTER" && x.actor === t.id));
}

sec("[10] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, t, installed } = await match(RED(), FOES(3));
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:359:turn-end:" + t.id) && !(t.prop("critRes") > 0));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(t, "359_03").ir) === null && M.KIT.ruleSkill!(b, t, () => 0) === null
    && M.KIT.cost!(b, t, sk(t, "359_10"), 3) === 3 && !(await M.KIT.afterCast!(b, t, sk(t, "359_10").ir)));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-28f: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
