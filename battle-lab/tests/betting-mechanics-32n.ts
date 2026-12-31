// tests/betting-mechanics-32n.ts — pool kit 猫掌柜 307 Nekomata (betting-nekomata307.ts), MAX (betting) mode:
//   wiring + IR patches, the three cats (60% onibi, 40% ATK, -20% bar), one cat per hit, Riding (two cats, +20 SPD,
//   +40% RES, 2 turns after the cast), 猫猫乱斗, hand-written AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32n.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-nekomata307.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t32n" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isNekomata(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(307, 60000, extra), unit(202, 30000), unit(203, 30000)];
const FOES3 = () => [weak(203, 9000000), weak(205, 9000000), weak(202, 9000000)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
/** ATK percent of a traced hit, without modifiers / DEF. */
const pct = (t: any, k: any) => Math.round(t.breakdown.base / k.prop("atk") * 1000) / 10;
const cats = (tr: any[], k: any): string[] => tr.filter(t => t.t === "SUBCAST" && t.actor === k.id).map(t => t.skill);
const count = <T,>(xs: T[], x: T) => xs.filter(y => y === x).length;
const [KURO, YUKI, CHACHA] = ["黑之助", "雪姬", "茶茶"];
const setBar = (b: any, e: any, share: number) => { b.timeline.shift(e.id, -1); b.timeline.shift(e.id, share); };
const barOf = (b: any, e: any) => { const p = b.timeline.get(e.id).pos; b.timeline.shift(e.id, 1); const goal = b.timeline.get(e.id).pos; b.timeline.shift(e.id, -1); b.timeline.shift(e.id, p / goal); return p / goal; };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["307_01", "307_02", "307_03"].every(id => bettingKitSkillOf(id)?.module === "betting-nekomata307.ts"));
  ok("hand-written AI declared", bettingAiRuleOf(307) === "betting-nekomata307.ts");
  const { b, k, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  const ir = sk(k, "307_01").ir;
  ok("307_01: no onibi gain, no sure push left in the IR", ir.orb.gain === 0 && ir.timeline.length === 0);
  ok("costs 0 / 2 / 3", ["307_01", "307_02", "307_03"].map(id => sk(k, id).ir.orb.cost).join() === "0,2,3");
}

sec("[1] 猫猫召来: 100% ATK, then one random cat");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const seen: string[] = [];
  let kuroDrains = 0, bad = 0, ownGain = 0;
  for (let i = 0; i < 600; i++) {
    setOrbs(b, foes[0], 5); setOrbs(b, k, 2);
    setBar(b, foes[0], 0.5);
    foes[0].hp = foes[0].maxHp;
    const tr = await act(b, k, "307_01", foes[0]);
    const cs = cats(tr, k), hits = hitsOn(tr, k, foes[0]).map(t => pct(t, k)).join();
    const drained = 5 - b.teams[1].orbs.current, bar = barOf(b, foes[0]);
    seen.push(...cs);
    if (cs.length !== 1) bad++;
    if (cs[0] === KURO) { kuroDrains += drained; if (drained > 1 || hits !== "100" || !near(bar, 0.5, 1e-3)) bad++; }
    if (cs[0] === YUKI && (hits !== "100,40" || drained || !near(bar, 0.5, 1e-3))) bad++;
    if (cs[0] === CHACHA && (hits !== "100" || drained || !near(bar, 0.3, 1e-3))) bad++;
    if (b.teams[0].orbs.current !== 2) ownGain++;
  }
  ok("each cat does only its own effect (onibi / 40% / -20% bar)", bad === 0, String(bad));
  ok("about 1/3 each", [KURO, YUKI, CHACHA].every(c => count(seen, c) > 160 && count(seen, c) < 240), [KURO, YUKI, CHACHA].map(c => count(seen, c)).join());
  const rate = kuroDrains / count(seen, KURO);
  ok("Kurosuke takes 1 onibi about 60% of the time", rate > 0.5 && rate < 0.7, rate.toFixed(2));
  ok("Nekomata's own onibi never moves", ownGain === 0);
  setOrbs(b, foes[0], 0);
  for (let i = 0; i < 20; i++) await act(b, k, "307_01", foes[0]);
  ok("no onibi to take: stays 0", b.teams[1].orbs.current === 0);
  let bystanders = 0;
  for (let i = 0; i < 20; i++) { const tr = await act(b, k, "307_01", foes[0]); bystanders += hitsOn(tr, k, foes[1]).length + tr.filter(t => t.t === "TIMELINE_SHIFT" && t.id !== foes[0].id).length; }
  ok("only the target is touched", bystanders === 0);
}

sec("[2] 猫合战: Riding, +20 SPD, +40% RES, 2 turns after the cast");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  const spd = k.prop("spd"), efr = k.prop("efr");
  setOrbs(b, k, 5);
  const tr = await act(b, k, "307_02", k, "NORMAL");
  ok("2 onibi paid, no damage, no cat", tr.some(t => t.t === "ORB_PAY" && t.amount === 2) && !tr.some(t => t.t === "DAMAGE" && t.src === k.id) && cats(tr, k).length === 0);
  ok("+20 SPD, +40% RES", near(k.prop("spd"), spd + 20) && near(k.prop("efr"), efr + 0.4), k.prop("spd") + "/" + k.prop("efr"));
  ok("no compiled mark applied", !k.hasStatus("3072_1") && M.isRiding(k));
  ok("no new turn granted by the cast", !tr.some(t => /EXTRA|NEW_TURN/.test(t.t)));
  const st = k.statuses.find((s: any) => s.def.id === M.RIDING_ID);
  ok("a mark: neither buff nor dispellable", !String(st.def.category).startsWith("BUFF") && !st.def.dispellable);
  await act(b, allies[1], "202_01", foes[0], "NORMAL");
  await act(b, k, "307_01", foes[0]);
  ok("other units' turns and pseudo turns do not count", M.isRiding(k) && st.remaining === 2, String(st.remaining));
  const one = cats(await act(b, k, "307_01", foes[0], "NORMAL"), k), two = cats(await act(b, k, "307_01", foes[0], "NORMAL"), k);
  ok("both following turns ride (2 cats each)", one.length === 2 && two.length === 2);
  ok("then it ends with its numbers", !M.isRiding(k) && near(k.prop("spd"), spd) && near(k.prop("efr"), efr));
  ok("third turn: one cat", cats(await act(b, k, "307_01", foes[0], "NORMAL"), k).length === 1);
  setOrbs(b, k, 8);
  await act(b, k, "307_02", k, "NORMAL");
  await act(b, k, "307_01", foes[0], "NORMAL");
  await act(b, k, "307_02", k, "NORMAL");
  ok("recast refreshes, numbers not doubled", near(k.prop("spd"), spd + 20) && near(k.prop("efr"), efr + 0.4)
    && k.statuses.find((s: any) => s.def.id === M.RIDING_ID).remaining === 2);
  const r = await match(RED(), FOES3());
  setOrbs(r.b, r.k, 1);
  const fb = await act(r.b, r.k, "307_02", r.foes[0], "NORMAL");
  ok("onibi-short: basic attack, no Riding", !M.isRiding(r.k) && hitsOn(fb, r.k, r.foes[0]).length >= 1);
}

sec("[3] While riding every call brings two cats, the same one may come twice");
{
  const { b, k, foes } = await match(RED(), FOES3(), 4);
  setOrbs(b, k, 2);
  await act(b, k, "307_02", k);
  const pairs: string[] = [];
  let bad = 0;
  for (let i = 0; i < 300; i++) {
    setOrbs(b, foes[0], 5);
    const cs = cats(await act(b, k, "307_01", foes[0]), k);
    if (cs.length !== 2) bad++;
    pairs.push([...cs].sort().join("+"));
  }
  ok("always two cats", bad === 0, String(bad));
  const kinds = [...new Set(pairs)];
  const twins = pairs.filter(p => p.split("+")[0] === p.split("+")[1]).length;
  ok("independent draws: 6 combinations, the same cat twice about 1/3 of the time", kinds.length === 6 && twins > 70 && twins < 130, kinds.map(p => p + ":" + count(pairs, p)).join(" "));
}

sec("[4] 猫猫乱斗: 5 x 50%, a cat call after every hit");
{
  const { b, k, foes } = await match(RED(), FOES3(), 7);
  let bad = 0, maxDrain = 0;
  const run = async (ride: boolean) => {
    for (let i = 0; i < 60; i++) {
      setOrbs(b, k, 3); setOrbs(b, foes[0], 8); setBar(b, foes[0], 1);
      const tr = await act(b, k, "307_03", foes[0]);
      const cs = cats(tr, k), hits = hitsOn(tr, k, foes[0]).map(t => pct(t, k));
      const drained = 8 - b.teams[1].orbs.current;
      maxDrain = Math.max(maxDrain, drained);
      if (cs.length !== (ride ? 10 : 5) || count(hits, 50) !== 5 || count(hits, 40) !== count(cs, YUKI) || hits.length !== 5 + count(cs, YUKI)) bad++;
      if (drained > count(cs, KURO) || !near(barOf(b, foes[0]), Math.max(0, 1 - 0.2 * count(cs, CHACHA)), 1e-3)) bad++;
      if (b.teams[0].orbs.current !== 0) bad++;
    }
  };
  await run(false);
  ok("not riding: 5 hits, 5 cats, every effect counted", bad === 0, String(bad));
  setOrbs(b, k, 2);
  await act(b, k, "307_02", k);
  bad = 0;
  await run(true);
  ok("riding: 5 hits, 10 cats", bad === 0, String(bad));
  ok("several onibi can go in one cast", maxDrain >= 3, String(maxDrain));
  let after = 0, drains = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const r = await match(RED(), [weak(203, 9000000), weak(205, 9000000)], seed);
    r.foes[0].hp = 1; setOrbs(r.b, r.k, 3); setOrbs(r.b, r.foes[0], 5);
    const tr = await act(r.b, r.k, "307_03", r.foes[0]);
    const late = cats(tr, r.k), taken = 5 - r.b.teams[1].orbs.current;
    if (late.length > 1 || late.some(c => c !== KURO) || taken > late.length) after++;
    drains += taken;
    after += hitsOn(tr, r.k, r.foes[1]).length + (r.foes[0].dead ? 0 : 1);
  }
  ok("target defeated by the first hit: no further hit, only Kurosuke still helps", after === 0, String(after));
  ok("...and it still takes onibi (about 1/3 x 60%)", drains >= 2 && drains <= 18, String(drains));
}

sec("[5] AI and full battle");
{
  const dec = (b: any, k: any, from = 0) => (b.trace as any[]).slice(from).filter(x => x.t === "AI_DECISION" && x.actor === k.id);
  const pick = async (orbs: number, o: { alive?: number; low?: number[]; ride?: boolean } = {}) => {
    const { b, k, foes } = await match(RED(), FOES3());
    foes.slice(o.alive ?? 3).forEach(f => { f.alive = false; f.dead = true; f.hp = 0; });
    (o.low ?? []).forEach((share, i) => { foes[i].hp = foes[i].maxHp * share; });
    if (o.ride) { setOrbs(b, k, 2); await act(b, k, "307_02", k); }
    setOrbs(b, k, orbs);
    const mark = b.trace.length;
    await b.runTurn(k, "NORMAL");
    return { c: dec(b, k, mark)[0]?.chosen, tr: b.trace.slice(mark) as any[], k, foes };
  };
  const expect = async (name: string, want: string, orbs: number, o: any = {}) => { const r = await pick(orbs, o); ok(name + " => " + want, r.c === want, String(r.c)); return r; };
  const r2 = await expect("all above 70%, not riding", "猫合战", 8);
  ok("猫合战 is aimed at Nekomata", M.isRiding(r2.k) && r2.tr.some(t => t.t === "AI_TARGET" && t.chosen === r2.k.id));
  await expect("all above 70%, riding", "猫猫乱斗", 8, { ride: true });
  await expect("all above 70%, riding, 2 onibi", "猫猫召来", 2, { ride: true });
  await expect("1 onibi", "猫猫召来", 1);
  const low = await expect("one enemy below 70%", "猫猫乱斗", 3, { low: [1, 0.65, 0.5] });
  ok("target: lowest HP%", hitsOn(low.tr, low.k, low.foes[2]).length >= 5 && hitsOn(low.tr, low.k, low.foes[1]).length === 0);
  await expect("one enemy below 70%, 2 onibi", "猫猫召来", 2, { low: [0.5] });
  await expect("one enemy left, above 70%", "猫猫乱斗", 8, { alive: 1 });

  const { b, k } = await match([unit(307, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)],
    [unit(203, 60000), unit(205, 60000), unit(202, 60000)], 3, false);
  await b.run();
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const used = [...new Set(dec(b, k).map(x => x.chosen))];
  ok("猫合战 and 猫猫乱斗 used", used.includes("猫合战") && used.includes("猫猫乱斗"), used.join());
  ok("no compiled mark applied", !(b.trace as any[]).some(x => x.t === "STATUS_APPLY" && x.status === "3072_1"));
}

sec("[6] BASE mode: nothing answers");
{
  const max = await match(RED(), FOES3());
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "307_01").ir) === null && M.KIT.damageHook!(sk(k, "307_03").ir) === null
    && M.KIT.ruleSkill!(b, k, () => 0) === null && await M.KIT.afterCast!(b, k, sk(k, "307_02").ir, k) === false && !M.isRiding(k));
  setSkillLevelMode("MAX");
  ok("MAX: other units ignored", M.KIT.ruleSkill!(max.b, max.allies[1], () => 0) === null && M.KIT.damageHook!(sk(max.allies[1], "202_01").ir) === null);
}

console.log(`\nbetting-mechanics-32n: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
