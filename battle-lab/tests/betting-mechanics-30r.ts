// tests/betting-mechanics-30r.ts — pool kit 夜叉 276 Yasha (betting-yasha276.ts), MAX (betting) mode:
//   wiring + IR patch, basic 125%, Underworld Sea on the chosen target + free random repeats, speed passive (chance,
//   duration, refresh, dispel, seal), onibi-short fallback, compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30r.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const Y = await import(R + "compile/betting-yasha276.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const RED = () => [unit(276, 60000), unit(202, 30000), unit(203, 30000)];
const FOES = () => [203, 205, 202].map(id => unit(id, 9000000, { atk: 1, spd: 50 }));
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30r" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = Y.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, y: b.teams[0].members.find((e: any) => Y.isYasha(e)), installed, foes: b.teams[1].members as any[] };
}
const near = (a: number, b: number, eps = 1) => Math.abs(a - b) <= eps;
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const orbs = (b: any, e: any) => b.teams[e.teamId].orbs.current;
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const spd = (y: any) => y.statuses.find((s: any) => s.def.id === Y.SPD_ID);
const EXPECTED = (ratio: number) => 3000 * ratio / 100 * 300 / 700;

/** Runs an action with scripted rolls (missing entry = fails) and scripted repeat targets. */
async function cast(b: any, y: any, id: string, target: any, o: { repeat?: boolean[]; speed?: boolean[]; picks?: any[]; type?: string } = {}) {
  const rng = b.rng, expect = rng.expect.bind(rng), testHit = rng.testHit.bind(rng), pick = rng.pick.bind(rng);
  const seen = { repeat: [] as number[], speed: [] as number[], pools: [] as number[][] };
  let tag = "";
  rng.expect = (t: string) => { tag = t; return expect(t); };
  rng.testHit = (p: number) => {
    const key = tag === "yasha276_repeat" ? "repeat" : tag === "yasha276_speed" ? "speed" : null;
    if (!key) return testHit(p);
    tag = "";
    seen[key].push(p);
    return o[key]?.[seen[key].length - 1] ?? false;
  };
  rng.pick = (xs: any[]) => {
    if (tag !== "yasha276_target") return pick(xs);
    tag = "";
    seen.pools.push(xs.map(e => e.id));
    return o.picks?.[seen.pools.length - 1] ?? xs[0];
  };
  const mark = b.trace.length;
  try { await b.runPseudoTurn(y, o.type ?? "PSEUDO_TURN", { skill: sk(y, id), target }); await b.drainEvents(); }
  finally { delete rng.expect; delete rng.testHit; delete rng.pick; }
  const tr = (b.trace as any[]).slice(mark);
  return { tr, seen, hits: tr.filter((t: any) => t.t === "DAMAGE" && t.src === y.id) };
}

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS once", POOL_KITS.filter((k: any) => k === Y.KIT).length === 1);
  ok("coverage declares all three skills", ["276_01", "276_02", "276_03"].every(id => bettingKitSkillOf(id)?.module === "betting-yasha276.ts"));
  ok("no hand-written AI rule", bettingAiRuleOf(276) === null && !Y.KIT.ruleSkill);
  const { b, y, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === y.id);
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", Y.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR numbers match the kit", sk(y, "276_01").ir.damage[0].ratioMax === Y.YASHA.basicRatio && sk(y, "276_03").ir.damage[0].ratioMax === Y.YASHA.seaRatio && sk(y, "276_03").ir.orb.cost === 3);
}

sec("[1] Massacre: 125% ATK, one hit");
{
  const { b, y, foes } = await match(RED(), FOES());
  const c = await cast(b, y, "276_01", foes[1]);
  ok("one hit on the target for 125%", c.hits.length === 1 && c.hits[0].dst === foes[1].id && near(Number(c.hits[0].final), EXPECTED(125)), JSON.stringify(c.hits.map((h: any) => h.final)));
  ok("no repeat roll", c.seen.repeat.length === 0);
}

sec("[2] Underworld Sea: chosen target, free random repeats");
{
  const { b, y, foes } = await match(RED(), FOES());
  setOrbs(b, y, 8);
  const c = await cast(b, y, "276_03", foes[2]);
  ok("failed roll: one 238% hit on the CHOSEN target", c.hits.length === 1 && c.hits[0].dst === foes[2].id && near(Number(c.hits[0].final), EXPECTED(238)), JSON.stringify(c.hits.map((h: any) => [h.dst, h.final])));
  ok("one repeat roll at 50%", c.seen.repeat.length === 1 && c.seen.repeat[0] === 0.5);
  ok("3 onibi paid", orbs(b, y) === 5, String(orbs(b, y)));
  const d = await cast(b, y, "276_03", foes[2], { repeat: [true, true, true, false], picks: [foes[0], foes[2], foes[1]] });
  ok("three successes: 4 hits on target + picked enemies", JSON.stringify(d.hits.map((h: any) => h.dst)) === JSON.stringify([foes[2], foes[0], foes[2], foes[1]].map(f => f.id)));
  ok("every repeat 238%", d.hits.every((h: any) => near(Number(h.final), EXPECTED(238))));
  ok("rolled again after every repeat", d.seen.repeat.length === 4);
  ok("drawn among all living enemies", d.seen.pools.every(p => p.length === 3 && foes.every(f => p.includes(f.id))));
  ok("repeats are free", orbs(b, y) === 2, String(orbs(b, y)));
  foes[0].hp = 1; setOrbs(b, y, 3);
  const k = await cast(b, y, "276_03", foes[0], { repeat: [true], picks: [foes[1]] });
  ok("target killed: the repeat still goes to a living enemy", !foes[0].alive && k.hits.length === 2 && k.hits[1].dst === foes[1].id && !k.seen.pools[0].includes(foes[0].id));
  setOrbs(b, y, 0);
  const f = await cast(b, y, "276_03", foes[1], { repeat: [true] });
  ok("onibi-short: basic attack, no repeat", f.hits.length === 1 && near(Number(f.hits[0].final), EXPECTED(125)) && f.seen.repeat.length === 0);
}

sec("[3] Ghost: 50% per damage => +20 SPD, 2 turns");
{
  const { b, y, foes } = await match(RED(), FOES());
  const spd0 = y.prop("spd");
  const a = await cast(b, y, "276_01", foes[0]);
  ok("failed roll at 50%: nothing", a.seen.speed.length === 1 && a.seen.speed[0] === 0.5 && !spd(y) && y.prop("spd") === spd0);
  await cast(b, y, "276_01", foes[0], { speed: [true] });
  ok("pseudo turn: +20 SPD, 2 turns", near(y.prop("spd"), spd0 + 20, 1e-6) && spd(y)?.remaining === 2, String(spd(y)?.remaining));
  setOrbs(b, y, 8);
  const c = await cast(b, y, "276_03", foes[0], { repeat: [true, true], speed: [true, false, true] });
  ok("one roll per hit", c.seen.speed.length === 3);
  ok("no stacking", near(y.prop("spd"), spd0 + 20, 1e-6) && y.statuses.filter((s: any) => s.def.id === Y.SPD_ID).length === 1);
  await cast(b, y, "276_01", foes[0], { type: "NORMAL", speed: [true] });
  ok("own turn: 2 turns left after the turn it landed in", spd(y)?.remaining === 2, String(spd(y)?.remaining));
  await cast(b, y, "276_01", foes[0], { type: "NORMAL" });
  ok("1 left after his next turn", spd(y)?.remaining === 1, String(spd(y)?.remaining));
  await cast(b, y, "276_01", foes[0], { type: "NORMAL" });
  ok("gone after the second one, SPD restored", !spd(y) && near(y.prop("spd"), spd0, 1e-6));
  const seal = markDef({ id: "t30r:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  y.addStatus(seal, foes[1].id, 1, 9, [], 1);
  setOrbs(b, y, 3);
  const s = await cast(b, y, "276_03", foes[0], { repeat: [true], speed: [true, true] });
  ok("passive suppression: no speed roll, the repeat still works", s.seen.speed.length === 0 && !spd(y) && s.hits.length === 2);
}

sec("[4] Full battle, compiled KB AI");
{
  const { b, y } = await match([unit(276, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)], [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === y.id);
  const names = [...new Set(dec.map((x: any) => x.chosen))];
  ok("Underworld Sea chosen by the KB row", names.includes("黄泉之海"), names.join(",") + " " + JSON.stringify(dec[0] ?? {}).slice(0, 220));
  const tgt = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === y.id && x.skill === "屠戮");
  ok("basic target rule (<20% HP) compiled", tgt.length > 0 && tgt.every((x: any) => String(x.rule).includes("20%")), JSON.stringify(tgt[0] ?? {}).slice(0, 200));
  ok("repeats and speed procs happen", tr.some((x: any) => x.t === "PASSIVE_PROC" && x.actor === y.id && x.skill === "黄泉之海") && tr.some((x: any) => x.t === "STATUS_APPLY" && x.status === Y.SPD_ID));
}

sec("[5] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { y, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed, hook inert", installed.length === 0 && Y.KIT.damageHook!(sk(y, "276_03").ir) === null && Y.KIT.damageHook!(sk(y, "276_01").ir) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30r: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
