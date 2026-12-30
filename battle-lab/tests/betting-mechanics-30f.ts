// tests/betting-mechanics-30f.ts — pool kit 妖狐 254 Youko (betting-youko254.ts), MAX (betting) mode:
//   wiring, Qi Gathering stacks (+6% ATK, max 10, dispellable, sealed), follow-up attack above 50% HP, Gale Blade Whirl
//   repeats (50% after every use, free), onibi-short fallback, compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30f.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const Y = await import(R + "compile/betting-youko254.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const RED = () => [unit(254, 60000), unit(202, 30000), unit(203, 30000)];
const FOES = () => [203, 205, 202].map(id => unit(id, 9000000, { atk: 1, spd: 50 }));
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30f" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = Y.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, y: b.teams[0].members.find((e: any) => Y.isYouko(e)), installed, foes: b.teams[1].members as any[] };
}
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const orbs = (b: any, e: any) => b.teams[e.teamId].orbs.current;
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const setQi = (y: any, n: number) => { for (const s of [...y.statuses]) if (s.def.id === Y.QI_ID && n === 0) y.expireStatus(s); };
/** Casts with scripted repeat rolls (a missing entry = the roll fails); returns this cast's trace rows. */
async function cast(b: any, e: any, id: string, target: any, rolls: boolean[] = []) {
  const rng = b.rng, expect = rng.expect.bind(rng), testHit = rng.testHit.bind(rng);
  let tag = "", rolled = 0;
  rng.expect = (t: string) => { tag = t; return expect(t); };
  rng.testHit = (p: number) => {
    if (tag !== "youko254_repeat") return testHit(p);
    tag = ""; ps.push(p);
    return rolls[rolled++] ?? false;
  };
  const ps: number[] = [];
  const mark = b.trace.length;
  try { await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target }); await b.drainEvents(); }
  finally { delete rng.expect; delete rng.testHit; }
  const tr = (b.trace as any[]).slice(mark);
  return { tr, rolled, ps, hits: tr.filter((t: any) => t.t === "DAMAGE" && t.src === e.id && t.dst === target.id) };
}

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(Y.KIT));
  ok("coverage declares all three skills", ["254_01", "254_02", "254_03"].every(id => bettingKitSkillOf(id)?.module === "betting-youko254.ts"));
  ok("no hand-written AI rule", bettingAiRuleOf(254) === null && !Y.KIT.ruleSkill);
  const { b, y, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === y.id);
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", Y.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR numbers match the kit", sk(y, "254_01").ir.damage[0].ratioMax === Y.YOUKO.basicRatio && sk(y, "254_03").ir.damage[0].ratioMax === Y.YOUKO.whirlRatio
    && sk(y, "254_03").ir.hits === Y.YOUKO.whirlHits && sk(y, "254_03").ir.orb.cost === 3);
}

sec("[1] Wind Blade, follow-up and Qi Gathering");
{
  const { b, y, foes } = await match(RED(), FOES());
  const atk0 = y.prop("atk");
  const c = await cast(b, y, "254_01", foes[0]);
  ok("target above 50% => exactly 2 hits (no follow-up of the follow-up)", c.hits.length === 2, String(c.hits.length));
  ok("hit 1 = 100% ATK", near(c.hits[0].breakdown.base, atk0), String(c.hits[0].breakdown.base));
  ok("hit 2 = 100% ATK with 1 stack (+6%)", near(c.hits[1].breakdown.base, atk0 * 1.06), String(c.hits[1].breakdown.base));
  ok("2 stacks, ATK +12%", Y.qiStacks(y) === 2 && near(y.prop("atk"), atk0 * 1.12));
  foes[1].hp = foes[1].maxHp * 0.5;
  const low = await cast(b, y, "254_01", foes[1]);
  ok("target at or below 50% => 1 hit", low.hits.length === 1 && Y.qiStacks(y) === 3);
  foes[1].hp = foes[1].maxHp * 0.5 + 1;
  ok("dropped to 50% by the attack => no follow-up", (await cast(b, y, "254_01", foes[1])).hits.length === 1);
  for (let i = 0; i < 6; i++) await cast(b, y, "254_01", foes[0]);
  ok("max 10 stacks, ATK +60%", Y.qiStacks(y) === 10 && near(y.prop("atk"), atk0 * 1.6), String(y.prop("atk") / atk0));
  const st = y.statuses.find((s: any) => s.def.id === Y.QI_ID);
  ok("dispellable buff status", st.def.dispellable === true && st.def.category === StatusCategory.BUFF_STATE);
  await b.runPseudoTurn(y, "NORMAL", { skill: sk(y, "254_01"), target: foes[0] });
  ok("stacks survive his own turn", Y.qiStacks(y) === 10);
  setQi(y, 0);
  ok("removed => ATK back", near(y.prop("atk"), atk0));
}

sec("[2] Gale Blade Whirl: repeats and follow-up");
{
  const { b, y, foes } = await match(RED(), FOES());
  const atk0 = y.prop("atk");
  setOrbs(b, y, 8);
  let c = await cast(b, y, "254_03", foes[0]);
  ok("no repeat: 2 hits + follow-up use of 2 hits", c.hits.length === 4, String(c.hits.length));
  ok("78% ATK, stacks counted from the next hit", c.hits.every((h: any, i: number) => near(h.breakdown.base, atk0 * 0.78 * (1 + 0.06 * i), 1e-6)));
  ok("50% roll after each chain's use", c.rolled === 2 && c.ps.every((p: number) => p === 0.5));
  ok("3 onibi for the whole action", orbs(b, y) === 5, String(orbs(b, y)));
  c = await cast(b, y, "254_03", foes[0], [true, true, false, true, false]);
  ok("first chain x3, follow-up chain x2 => 10 hits, 5 rolls", c.hits.length === 10 && c.rolled === 5, c.hits.length + "/" + c.rolled);
  ok("still 3 onibi, one SKILL_CAST", orbs(b, y) === 2 && c.tr.filter((t: any) => t.t === "SKILL_CAST" && t.actor === y.id).length === 1);
  setOrbs(b, y, 8);
  foes[1].hp = foes[1].maxHp * 0.4;
  c = await cast(b, y, "254_03", foes[1], [true, false]);
  ok("below 50%: repeat only, no follow-up", c.hits.length === 4 && c.rolled === 2);
  foes[2].hp = 1;
  c = await cast(b, y, "254_03", foes[2], [true, true]);
  ok("target dies on hit 1 => stop, no roll", c.hits.length === 1 && c.rolled === 0 && !foes[2].alive);
  setOrbs(b, y, 0);
  c = await cast(b, y, "254_03", foes[0]);
  ok("onibi short: basic attack + its follow-up, no repeat roll", c.hits.length === 2 && c.rolled === 0 && near(c.hits[1].breakdown.rate * c.hits[1].breakdown.base, y.prop("atk")));
}

sec("[3] Seal and immunity");
{
  const { b, y, foes } = await match(RED(), FOES());
  const seal = markDef({ id: "t30f:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  y.addStatus(seal, foes[1].id, 1, 50, [], 1);
  setOrbs(b, y, 8);
  const c = await cast(b, y, "254_03", foes[0], [true, false]);
  ok("sealed: repeats stay (skill text), no follow-up, no stacks", c.hits.length === 4 && c.rolled === 2 && Y.qiStacks(y) === 0);
  const r = await match(RED(), FOES());
  r.b.bus.register({ id: "t30f:cancel", ownerId: 0, code: "BEFORE_DAMAGE", range: "ALL", priority: 0, passive: false, fn: async (ctx: any) => { if (ctx?.input?.source?.id === r.y.id) ctx.cancelled = true; } });
  const hp = r.foes[0].hp;
  await cast(r.b, r.y, "254_01", r.foes[0]);
  ok("negated hit gives no stack", r.foes[0].hp === hp && Y.qiStacks(r.y) === 0);
}

sec("[4] Repeat chance with the real RNG");
{
  let uses = 0, chains = 0;
  const { b, y, foes } = await match(RED(), FOES(), 11);
  for (let i = 0; i < 400; i++) {
    foes[0].hp = foes[0].maxHp * 0.4;
    setOrbs(b, y, 3);
    const mark = b.trace.length;
    await b.runPseudoTurn(y, "PSEUDO_TURN", { skill: sk(y, "254_03"), target: foes[0] });
    uses += (b.trace as any[]).slice(mark).filter((t: any) => t.t === "DAMAGE" && t.src === y.id).length / 2;
    chains++;
  }
  ok("about 2 uses per chain (1 / (1 - 50%))", Math.abs(uses / chains - 2) < 0.25, (uses / chains).toFixed(3));
}

sec("[5] Full battle and AI");
{
  const { b, y } = await match([unit(254, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)], [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === y.id);
  ok("AI: Gale Blade Whirl exactly when 3 onibi are there", dec.length > 0 && dec.every((x: any) => (x.chosen === "狂风刃卷") === (x.orbs >= 3)));
  const tgt = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === y.id);
  ok("target rule: above 50% HP first, both skills", ["风刃", "狂风刃卷"].every(s => tgt.some((x: any) => x.skill === s && x.rule === "优先选择血量高于50%的单位" && x.applied)));
  ok("stacks and follow-ups happen", tr.some((x: any) => x.t === "STACKS" && x.id === y.id && x.stacks === 10) && tr.some((x: any) => x.t === "PASSIVE_PROC" && x.skill === "聚气"));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, y, installed, foes } = await match(RED(), FOES());
  ok("BASE: nothing installed, hook inert", installed.length === 0 && Y.KIT.damageHook!(sk(y, "254_03").ir) === null);
  setOrbs(b, y, 8);
  const c = await cast(b, y, "254_03", foes[0]);
  ok("BASE: 2 plain hits, no roll", c.hits.length === 2 && c.rolled === 0 && Y.qiStacks(y) === 0);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30f: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
