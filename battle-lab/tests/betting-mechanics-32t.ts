// tests/betting-mechanics-32t.ts — pool kit 傀儡师 242 Puppeteer (betting-puppeteer242.ts), MAX (betting) mode:
//   wiring + IR patch, 傀儡·追击 (10% max HP, cap 120% ATK, 20% per damage instance, no self trigger, DEF / crit / souls, what does
//   not trigger it, suppression), 傀儡·爆发 5 x 67%, onibi-short fallback, AI (compiled cast, hand-written target), full battle;
//   BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32t.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-puppeteer242.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}, soulIds: number[] = []) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds,
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t32t" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, installed, k: b.teams[0].members.find((e: any) => M.isPuppeteer(e)), foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}, souls: number[] = []) => [unit(242, 60000, extra, souls), unit(203, 30000)];
/** 203 has a huge max HP (the cap applies), 205 a small one (10% of its max HP is below the cap). */
const FOES = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 10000, extra), weak(202, 700000, extra)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "NORMAL") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const isPursuit = (t: any) => t.breakdown.skill === M.PURSUIT_TAG;
const skillHits = (tr: any[], src: any, dst: any) => hitsOn(tr, src, dst).filter(t => !t.breakdown.skill);
const pursuits = (tr: any[], src: any, dst: any) => hitsOn(tr, src, dst).filter(isPursuit);
/** Repeats a hit until a pursuit comes out. */
const untilPursuit = async (b: any, k: any, id: string, v: any) => {
  for (let i = 0; i < 80; i++) {
    v.hp = v.maxHp;
    setOrbs(b, k, 8);
    const tr = await act(b, k, id, v);
    const p = pursuits(tr, k, v);
    if (p.length) return { tr, p: p[0] };
  }
  return { tr: [] as any[], p: null as any };
};
const BASIC = "242_01", BURST = "242_03";

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["242_01", "242_02", "242_03"].every(id => bettingKitSkillOf(id)?.module === "betting-puppeteer242.ts"));
  ok("compiled KB cast rule kept", bettingAiRuleOf(242) === null && !M.KIT.ruleSkill);
  const { b, k, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("compiled 10% ATK slot of the passive removed", sk(k, "242_02").ir.damage.length === 0);
}

sec("[1] 傀儡·追击: 10% of the target's max HP, at most 120% ATK, normal damage");
{
  const { b, k, foes } = await match(RED(), FOES());
  const big = await untilPursuit(b, k, BASIC, foes[0]);
  ok("huge max HP: capped at 120% ATK", near(big.p?.breakdown.base, k.prop("atk") * 1.2, 1e-3), String(big.p?.breakdown.base));
  ok("DEF applies", near(big.p.final, k.prop("atk") * 1.2 * 300 / 700, 1), String(big.p.final));
  const small = await untilPursuit(b, k, BASIC, foes[1]);
  ok("small max HP: 10% of it", foes[1].maxHp * 0.1 < k.prop("atk") * 1.2 && near(small.p?.breakdown.base, foes[1].maxHp * 0.1, 1e-3), foes[1].maxHp + " -> " + small.p?.breakdown.base);
  const c = await match(RED({ cri: 100 }), FOES());
  const crit = await untilPursuit(c.b, c.k, BASIC, c.foes[0]);
  ok("it can crit", crit.p.crit && near(crit.p.final, c.k.prop("atk") * 1.2 * 1.5 * 300 / 700, 1));
}

sec("[2] 20% per damage instance, never from itself");
{
  const { b, k, foes } = await match(RED(), FOES(), 7);
  let hits = 0, procs = 0, most = 0;
  for (let i = 0; i < 200; i++) {
    foes[0].hp = foes[0].maxHp;
    setOrbs(b, k, 3);
    const tr = await act(b, k, BURST, foes[0]);
    const own = skillHits(tr, k, foes[0]).length, p = pursuits(tr, k, foes[0]).length;
    hits += own; procs += p; most = Math.max(most, p);
  }
  ok("1000 hits from 200 casts", hits === 1000, String(hits));
  ok("about 20% per hit", procs > 160 && procs < 240, String(procs));
  ok("one cast can proc several times", most >= 2, String(most));
  // Always-hit chance: every skill hit gives exactly one pursuit; a self-trigger would never end.
  const testHit = b.rng.testHit.bind(b.rng);
  b.rng.testHit = (p: number) => (p === M.PUPPETEER.chance ? true : testHit(p));
  setOrbs(b, k, 3);
  foes[0].hp = foes[0].maxHp;
  const forced = await act(b, k, BURST, foes[0]);
  ok("5 hits, 5 pursuits at 100%", skillHits(forced, k, foes[0]).length === 5 && pursuits(forced, k, foes[0]).length === 5);
  const order = hitsOn(forced, k, foes[0]).map(isPursuit);
  ok("each right after its hit", order.every((x, i) => x === (i % 2 === 1)), order.join());
  const ps = await act(b, k, BASIC, foes[0], "PSEUDO_TURN");
  ok("counters / assists trigger it", pursuits(ps, k, foes[0]).length === 1);
  let mark = b.trace.length;
  await dealDamage(b, { source: k, target: foes[0], base: 1000, rate: 1, type: DamageType.TRUE, skillTag: "soul:针女" });
  ok("soul damage does not", pursuits(b.trace.slice(mark), k, foes[0]).length === 0);
  foes[1].hp = 1;
  const dead = await act(b, k, BASIC, foes[1]);
  ok("no pursuit on a target the hit defeated", foes[1].dead && pursuits(dead, k, foes[1]).length === 0);
  const seal = markDef({ id: "t32t:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  k.addStatus(seal, foes[0].id, 1, 99, [], 1);
  mark = b.trace.length;
  await act(b, k, BASIC, foes[0]);
  ok("passive sealed: none", pursuits(b.trace.slice(mark), k, foes[0]).length === 0);
}

sec("[3] The pursuit is normal damage: it triggers souls");
{
  const SEDUCTRESS = Array(4).fill(27);
  const { b, k, foes } = await match(RED({ cri: 100 }, SEDUCTRESS), FOES());
  const testHit = b.rng.testHit.bind(b.rng);
  b.rng.testHit = (p: number) => (p === M.PUPPETEER.chance || p === 0.4 ? true : testHit(p));
  const tr = await act(b, k, BASIC, foes[0]);
  const tags = hitsOn(tr, k, foes[0]).map(t => String(t.breakdown.skill ?? "hit"));
  ok("hit + pursuit, each with its 针女", tags.filter(t => t === "soul:针女").length === 2 && tags.filter(t => t === M.PURSUIT_TAG).length === 1 && tags.length === 4, tags.join());
}

sec("[4] 傀儡·出击 125%, 傀儡·爆发 5 x 67%, onibi");
{
  const { b, k, foes } = await match(RED(), FOES());
  const one = skillHits(await act(b, k, BASIC, foes[0]), k, foes[0]);
  ok("basic: one hit of 125%", one.length === 1 && near(one[0].breakdown.base, k.prop("atk") * 1.25, 1e-3));
  setOrbs(b, k, 3);
  const five = skillHits(await act(b, k, BURST, foes[0]), k, foes[0]);
  ok("5 hits of 67% on one target", five.length === 5 && five.every(t => near(t.breakdown.base, k.prop("atk") * 0.67, 1e-3)));
  ok("3 onibi paid", b.teams[0].orbs.current === 0);
  const fb = await act(b, k, BURST, foes[0]);
  ok("onibi-short: the basic", skillHits(fb, k, foes[0]).length === 1 && near(skillHits(fb, k, foes[0])[0].breakdown.base, k.prop("atk") * 1.25, 1e-3));
}

sec("[5] AI and full battle");
{
  const dec = (tr: any[], k: any) => tr.filter(x => x.t === "AI_DECISION" && x.actor === k.id);
  const { b, k, foes } = await match(RED(), FOES());
  foes[0].hp = foes[0].maxHp * 0.8;   // still the highest HP value, not the highest ratio
  foes[2].hp = foes[2].maxHp * 0.15;
  setOrbs(b, k, 3);
  let mark = b.trace.length;
  await b.runTurn(k, "NORMAL");
  let tr = b.trace.slice(mark) as any[];
  ok("3 onibi => 傀儡·爆发 on the highest HP ratio", dec(tr, k)[0]?.chosen === "傀儡·爆发" && skillHits(tr, k, foes[1]).length > 0 && skillHits(tr, k, foes[0]).length === 0,
    JSON.stringify(tr.find(t => t.t === "AI_TARGET") ?? {}).slice(0, 200));
  setOrbs(b, k, 0);
  mark = b.trace.length;
  await b.runTurn(k, "NORMAL");
  tr = b.trace.slice(mark) as any[];
  ok("onibi short => 傀儡·出击 on the unit below 20% HP", dec(tr, k)[0]?.chosen === "傀儡·出击" && skillHits(tr, k, foes[2]).length === 1);

  const full = await match([unit(242, 40000, { spd: 130, cri: 80 }), unit(202, 40000), unit(203, 40000)],
    [unit(203, 40000), unit(205, 40000), unit(202, 40000)], 3, false);
  await full.b.run();
  const ft = full.b.trace as any[];
  ok("battle finishes", full.b.winner !== undefined && full.b.winner !== null, String(full.b.winner));
  ok("both skills used", new Set(dec(ft, full.k).map(x => x.chosen)).size === 2, [...new Set(dec(ft, full.k).map(x => x.chosen))].join());
  ok("pursuits in battle", ft.some(x => x.t === "DAMAGE" && x.src === full.k.id && isPursuit(x)));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, foes, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:242:pursuit:" + k.id));
  ok("BASE: target hook inert", M.KIT.target!(k, sk(k, BURST).ir, foes) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32t: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
