// tests/betting-mechanics-32r.ts — pool kit 三尾狐 202 Mio (betting-mio202.ts), MAX (betting) mode:
//   wiring + IR patches, 30% SPD proc of the basic, 40% lifesteal and +15% at full HP (sealed by passive suppression),
//   Lv.5 Poison and Fox Strike Mark per hit of skill 3, tick at the bearer's turn end, KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32r.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-mio202.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t32r" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const m = b.teams[0].members.find((e: any) => M.isMio(e));
  return { b, m, installed, foes: b.teams[1].members as any[] };
}
const RED = (extra: any = {}) => [unit(202, 60000, extra), unit(203, 30000), unit(205, 30000)];
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(212, 700000, extra)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const wrath = async (b: any, m: any, v: any) => { setOrbs(b, m, 3); return act(b, m, "202_03", v); };
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const pct = (t: any, k: any) => Math.round(t.breakdown.base / k.prop("atk") * 1000) / 10;
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const stacks = (e: any, id: string): number => st(e, id)?.stacks ?? 0;
const testDef = (id: string, extra: any = {}) => markDef({ id: "t32r:" + id, name: id, category: StatusCategory.COMMON_MARK, desc: "test " + id, ...extra } as any, StatusBook);
const DEF_K = 300;

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["202_01", "202_02", "202_03"].every(id => bettingKitSkillOf(id)?.module === "betting-mio202.ts"));
  ok("compiled KB AI kept (no hand-written rule)", bettingAiRuleOf(202) === null && !M.KIT.ruleSkill && !M.KIT.target);
  const { b, m, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === m.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("the compiled 50% / 20% lifesteal is gone", sk(m, "202_02").ir.lifesteal === null);
  const T = await match([unit(559, 60000), unit(203, 30000)], FOES3());
  ok("Trueself Mio 559 is not this unit", T.installed.length === 0);
}

sec("[1] 尾袭 Tail Strike: 120%, 30% for +20 SPD during 2 turns");
{
  const { b, m, foes } = await match(RED(), FOES3());
  let procs = 0, bad = 0;
  const N = 400;
  for (let i = 0; i < N; i++) {
    const old = st(m, M.SWIFT_ID);
    if (old) m.expireStatus(old);
    const before = m.prop("spd");
    const tr = await act(b, m, "202_01", foes[0]);
    const h = hitsOn(tr, m, foes[0]);
    if (h.length !== 1 || !near(pct(h[0], m), 120, 0.11)) bad++;
    const s = st(m, M.SWIFT_ID);
    if (s) { procs++; if (!near(m.prop("spd") - before, 20) || s.remaining !== 2) bad++; } else if (!near(m.prop("spd"), before)) bad++;
  }
  ok("one 120% hit, +20 SPD for 2 turns on a proc", bad === 0, String(bad));
  ok("about 30% of the basics proc", procs > N * 0.23 && procs < N * 0.37, procs + "/" + N);

  // In Mio's own turn: 2 further turns, and a new proc refreshes instead of adding.
  const base = m.prop("spd") - (st(m, M.SWIFT_ID) ? 20 : 0);
  for (let i = 0; i < 60; i++) {
    setOrbs(b, m, 0);
    const mark = b.trace.length;
    await b.runTurn(m, "NORMAL");
    if (!(b.trace as any[]).slice(mark).some(t => t.t === "STATUS_APPLY" && t.status === M.SWIFT_ID)) continue;
    ok("own-turn proc: 2 turns left after this one, +20 once", st(m, M.SWIFT_ID)?.remaining === 2 && near(m.prop("spd"), base + 20), String(st(m, M.SWIFT_ID)?.remaining));
    break;
  }
  const cast = await wrath(b, m, foes[0]);
  ok("skill 3 never rolls the SPD proc", !cast.some((t: any) => t.t === "STATUS_APPLY" && t.status === M.SWIFT_ID));
}

sec("[2] 诱惑 Allure: 40% lifesteal on direct hits, +15% at full HP, sealed by passive suppression");
{
  const { b, m, foes } = await match(RED(), FOES3());
  m.hp = 1000;
  const low = hitsOn(await act(b, m, "202_01", foes[0]), m, foes[0])[0];
  const dealt = low.breakdown.base * DEF_K / (DEF_K + foes[0].prop("def"));
  ok("40% of the damage comes back, every time", near(m.hp - 1000, dealt * 0.4, 1), (m.hp - 1000) + " / " + dealt);
  let miss = 0;
  for (let i = 0; i < 30; i++) { m.hp = 1000; await act(b, m, "202_01", foes[0]); if (!(m.hp > 1000)) miss++; }
  ok("never misses", miss === 0);
  m.hp = 1000;
  const tr3 = await wrath(b, m, foes[1]);
  ok("skill 3: one lifesteal per hit", tr3.filter((t: any) => t.t === "LIFESTEAL" && t.src === m.id).length === 3);

  const lossOf = async (hp: number, prep?: () => void) => { m.hp = hp; prep?.(); const h0 = foes[2].hp; await act(b, m, "202_01", foes[2]); return h0 - foes[2].hp; };
  const full = await lossOf(m.maxHp), hurt = await lossOf(m.maxHp - 1);
  ok("+15% damage only at full HP", near(full / hurt, 1.15, 1e-3), String(full / hurt));
  m.addModifier({ prop: "dmgDealtB", value: 0.5, mode: "FIXED", source: "t32r" });
  const f2 = await lossOf(m.maxHp), h2 = await lossOf(m.maxHp - 1);
  ok("additive with other damage bonuses", near(f2 / h2, 1.65 / 1.5, 1e-3), String(f2 / h2));

  m.addStatus(testDef("seal", { suppressPassive: true }), m.id, 1, 99, [], 1);
  m.hp = 1000;
  await act(b, m, "202_01", foes[0]);
  ok("sealed: no lifesteal", near(m.hp, 1000));
  const f3 = await lossOf(m.maxHp), h3 = await lossOf(m.maxHp - 1);
  ok("sealed: no +15%", near(f3 / h3, 1, 1e-6));
}

sec("[3] 红颜怒发 Beauty's Wrath: 3 x 106%, Lv.5 Poison and Fox Strike Mark per hit, 3 turns");
{
  const { b, m, foes } = await match(RED(), FOES3());
  m.hp = 30000;
  const spd = foes[0].prop("spd");
  const tr = await wrath(b, m, foes[0]);
  const h = hitsOn(tr, m, foes[0]);
  ok("3 hits of 106%", h.length === 3 && h.every(x => near(pct(x, m), 106, 0.11)), h.map(x => pct(x, m)).join());
  ok("3 Poisons and 3 marks for 3 turns", stacks(foes[0], M.POISON_ID) === 3 && stacks(foes[0], M.MARK_ID) === 3
    && st(foes[0], M.POISON_ID).remaining === 3 && st(foes[0], M.MARK_ID).remaining === 3);
  ok("-10% SPD once", near(foes[0].prop("spd"), spd * 0.9, 1e-6), spd + " -> " + foes[0].prop("spd"));
  ok("other enemies untouched", foes.slice(1).every(f => !st(f, M.POISON_ID) && !st(f, M.MARK_ID)));
  ok("both are dispellable debuff states", [M.POISON_ID, M.MARK_ID].every(id => st(foes[0], id).def.category === StatusCategory.DEBUFF_STATE && st(foes[0], id).def.dispellable));
  await act(b, m, "202_01", foes[1]);
  ok("the basic attaches nothing", !st(foes[1], M.POISON_ID) && !st(foes[1], M.MARK_ID));
  await wrath(b, m, foes[0]);
  ok("a second cast adds 3 more of each", stacks(foes[0], M.POISON_ID) === 6 && stacks(foes[0], M.MARK_ID) === 6);

  const imm = await match(RED(), FOES3());
  imm.foes[0].addStatus(testDef("ward", { immuneTo: ["DEBUFF"] }), imm.foes[0].id, 1, 99, [], 1);
  await wrath(imm.b, imm.m, imm.foes[0]);
  ok("debuff immunity blocks both", !st(imm.foes[0], M.POISON_ID) && !st(imm.foes[0], M.MARK_ID));

  let landed = 0; const N = 100;
  const r = await match(RED(), FOES3({ efr: 100 }));
  for (let i = 0; i < N; i++) {
    for (const id of [M.POISON_ID, M.MARK_ID]) { const s = st(r.foes[0], id); if (s) r.foes[0].expireStatus(s); }
    await wrath(r.b, r.m, r.foes[0]);
    landed += stacks(r.foes[0], M.MARK_ID);
  }
  ok("100% effect RES: about half of the marks land", landed > 3 * N * 0.4 && landed < 3 * N * 0.6, landed + "/" + 3 * N);
}

sec("[4] Fox Strike Mark: 20% ATK per stack at the end of the bearer's turn, Poison = -50 DEF per stack");
{
  const { b, m, foes } = await match(RED(), FOES3());
  m.hp = 30000;
  await wrath(b, m, foes[0]);
  const mhp = m.hp;
  let mark = b.trace.length, h0 = foes[0].hp;
  await b.runTurn(foes[0], "NORMAL"); await b.drainEvents();
  const ticks = hitsOn((b.trace as any[]).slice(mark), m, foes[0]);
  const unitTick = m.prop("atk") * 0.2;
  ok("one 20% tick per stack", ticks.length === 3 && ticks.every(t => near(pct(t, m), 20, 0.11)), ticks.map(t => pct(t, m)).join());
  const want = 3 * unitTick * DEF_K / (DEF_K + foes[0].prop("def") - 150);
  ok("DEF counts 150 less (3 Lv.5 Poisons)", near(h0 - foes[0].hp, want, 1), (h0 - foes[0].hp) + " / " + want);
  ok("the ticks carry no lifesteal", m.hp <= mhp && m.hp > mhp - 5, String(m.hp - mhp));   // the enemy's own weak hit
  await wrath(b, m, foes[1]); m.hp = m.maxHp; h0 = foes[1].hp;
  await b.runTurn(foes[1], "NORMAL"); await b.drainEvents();
  ok("the ticks get no +15% at full HP", near(h0 - foes[1].hp, 3 * unitTick * DEF_K / (DEF_K + foes[1].prop("def") - 150), 1), String(h0 - foes[1].hp));
  ok("2 turns left", st(foes[0], M.MARK_ID)?.remaining === 2 && st(foes[0], M.POISON_ID)?.remaining === 2);
  mark = b.trace.length;
  await b.runTurn(foes[1], "NORMAL"); await act(b, foes[0], foes[0].skills[0].ir.id, b.teams[0].members[1]);
  ok("no tick on another unit's turn or a pseudo turn", hitsOn((b.trace as any[]).slice(mark), m, foes[0]).length === 0);
  await b.runTurn(foes[0], "NORMAL");
  mark = b.trace.length;
  await b.runTurn(foes[0], "NORMAL");
  ok("third tick, then both are gone", hitsOn((b.trace as any[]).slice(mark), m, foes[0]).length === 3 && !st(foes[0], M.MARK_ID) && !st(foes[0], M.POISON_ID));
  ok("SPD is back", near(foes[0].prop("spd"), foes[1].prop("spd"), 20) && !foes[0].effects.some((e: any) => e.prop === "spd" && e.value === -0.1));

  // Six Poisons on 200 DEF: nothing left to count, the indirect tick is a sure crit (user ruling 2026-12-24).
  const z = await match(RED(), FOES3({ def: 200 }));
  z.m.hp = 30000;
  await wrath(z.b, z.m, z.foes[0]); await wrath(z.b, z.m, z.foes[0]);
  h0 = z.foes[0].hp;
  await z.b.runTurn(z.foes[0], "NORMAL");
  const crit = 6 * z.m.prop("atk") * 0.2 * z.m.prop("crid");
  ok("DEF counted as 0: the ticks crit", near(h0 - z.foes[0].hp, crit, 1), (h0 - z.foes[0].hp) + " / " + crit);

  const d = await match(RED(), FOES3());
  await wrath(d.b, d.m, d.foes[0]);
  await d.b.damage(d.foes[1], d.m, 1e9, "TRUE", 1, null); await d.b.drainEvents();
  h0 = d.foes[0].hp;
  await d.b.runTurn(d.foes[0], "NORMAL");
  ok("the marks keep ticking after Mio falls", d.m.dead && d.foes[0].hp < h0);
}

sec("[5] AI (compiled KB rows) and full battle");
{
  const own = (b: any, m: any, from = 0) => (b.trace as any[]).slice(from).filter(x => x.t === "AI_DECISION" && x.actor === m.id);
  const { b, m, foes } = await match(RED(), FOES3());
  setOrbs(b, m, 3);
  let mark = b.trace.length;
  await b.runTurn(m, "NORMAL");
  ok("3 onibi => 红颜怒发", own(b, m, mark)[0]?.chosen === "红颜怒发");
  setOrbs(b, m, 0);
  foes[2].hp = foes[2].maxHp * 0.25;
  mark = b.trace.length;
  await b.runTurn(m, "NORMAL");
  ok("no onibi => 尾袭 on the enemy below 30% HP", own(b, m, mark)[0]?.chosen === "尾袭" && hitsOn((b.trace as any[]).slice(mark), m, foes[2]).length === 1);
  const seen = new Set<number>();
  for (let i = 0; i < 30; i++) {
    setOrbs(b, m, 3); mark = b.trace.length;
    await b.runTurn(m, "NORMAL");
    foes.forEach(f => { if (hitsOn((b.trace as any[]).slice(mark), m, f).length >= 3) seen.add(f.id); });
  }
  ok("红颜怒发 picks a random enemy", seen.size === 3, String(seen.size));

  let finished = 0, ticks = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const r = await match([unit(202, 30000, { spd: 130 }), unit(203, 30000), unit(205, 30000)], [unit(202, 30000, { spd: 120 }), unit(205, 30000), unit(203, 30000)], seed, false);
    await r.b.run();
    if (r.b.winner === 0 || r.b.winner === 1) finished++;
    ticks += (r.b.trace as any[]).filter(t => t.t === "DAMAGE" && t.type === "INDIRECT").length;
  }
  ok("12 mirror battles finish", finished === 12, String(finished));
  ok("the marks tick in them", ticks > 0, String(ticks));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, m, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:202:lifesteal:" + m.id) && !b.bus.hasHandler("betting:202:mark"));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(m, "202_03").ir) === null && await M.KIT.afterCast!(b, m, sk(m, "202_01").ir) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32r: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
