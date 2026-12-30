// tests/betting-mechanics-30o.ts — pool kit 以津真天 286 Itsumade (betting-itsumade286.ts), MAX (betting) mode:
//   wiring + IR patches, feather gain / transfer / 10-30-60% numbers, hit counts of 风之舞 (counter, cap 4), 50% assist,
//   千羽风之舞, death effect, passive suppression, compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30o.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { healTarget } = await import(R + "kernel/damage.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, setStackedStatus } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-itsumade286.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t30o" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isItsumade(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(286, 60000, { efh: 10000, ...extra }), unit(202, 30000), unit(203, 30000)];
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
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
/** ATK percent of a traced hit, without Vulnerability / DEF. */
const pct = (t: any, k: any) => Math.round(t.breakdown.base / k.prop("atk") * 1000) / 10;
const mods = (t: any) => Number(t.breakdown.modifiers.product);
const own = (k: any, n: number) => setStackedStatus(k, StatusBook.get(M.OWN_ID)!, n, 3, k.id, []);
/** Feathers through the real path: `v` damages her n times. */
const feather = async (b: any, k: any, v: any, n: number) => {
  for (let i = 0; i < n; i++) { own(k, 1); await b.damage(v, k, 10, "NORMAL", 1, null); }
  await b.drainEvents();
};

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["286_01", "286_02", "286_03"].every(id => bettingKitSkillOf(id)?.module === "betting-itsumade286.ts"));
  ok("compiled KB AI kept (no hand-written rule)", bettingAiRuleOf(286) === null && !M.KIT.ruleSkill);
  const { b, k, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("286_03 costs 3, no compiled feather slot", sk(k, "286_03").ir.orb.cost === 3 && sk(k, "286_03").ir.statusRefConditionOnly.length === 3);
}

sec("[1] Turn start: +1 to 3 feathers, cap 3");
{
  const seen = new Set<number>();
  for (let seed = 1; seed <= 25; seed++) {
    const { b, k, foes } = await match(RED(), FOES3(), seed);
    await act(b, k, "286_01", foes[0], "NORMAL");
    seen.add(M.ownFeathers(k));
    if (seed === 1) {
      for (let i = 0; i < 4; i++) await act(b, k, "286_01", foes[0], "NORMAL");
      ok("cap 3 after 5 turns", M.ownFeathers(k) === 3, String(M.ownFeathers(k)));
      own(k, 0);
      await act(b, k, "286_01", foes[0]);
      ok("a pseudo turn gives none", M.ownFeathers(k) === 0);
    }
  }
  ok("1, 2 and 3 all occur", [1, 2, 3].every(n => seen.has(n)) && seen.size === 3, [...seen].join(","));
}

sec("[2] Damage taken moves 1 feather: healing -10/30/60%, Vulnerability +10/30/60%");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  for (const [i, want] of [0.1, 0.3, 0.6].entries()) {
    await feather(b, k, foes[0], 1);
    ok(`${i + 1} stack(s): ${want * 100}%`, M.feathersOn(foes[0], k) === i + 1 && M.ownFeathers(k) === 0
      && near(foes[0].prop("dmgTakenD"), want) && near(foes[0].prop("healDown"), want), foes[0].prop("dmgTakenD") + "/" + foes[0].prop("healDown"));
  }
  await feather(b, k, foes[0], 1);
  ok("cap 3: nothing moves, own feather kept", M.feathersOn(foes[0], k) === 3 && M.ownFeathers(k) === 1);
  own(k, 0);
  await b.damage(foes[1], k, 10, "NORMAL", 1, null);
  ok("no own feather: nothing moves", M.feathersOn(foes[1], k) === 0);
  own(k, 2);
  await b.damage(allies[1], k, 10, "NORMAL", 1, null);
  ok("damage from an ally moves nothing", M.ownFeathers(k) === 2 && M.feathersOn(allies[1], k) === 0);
  foes[0].hp = 1000;
  const healed = await healTarget(b, foes[1], foes[0], 1000, { crit: false });
  ok("healing on a 3-stack bearer is 40%", near(healed, 400, 1), String(healed));
  const st = foes[0].statuses.find((s: any) => s.def.id === M.FEATHER_ID);
  ok("dispel clears the numbers", st.def.dispellable && foes[0].dispel(M.FEATHER_ID) && near(foes[0].prop("dmgTakenD"), 0) && near(foes[0].prop("healDown"), 0));
  const r = await match(RED({ efh: 0 }), FOES3({ efr: 1000000 }));
  await feather(r.b, r.k, r.foes[0], 1);
  ok("resisted: no feather on the attacker, own feather spent", M.feathersOn(r.foes[0], r.k) === 0 && M.ownFeathers(r.k) === 0);
}

sec("[3] 风之舞: 85% per hit, 1 + own + target feathers, max 4");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const count = async (mine: number, target: any) => { own(k, mine); return hitsOn(await act(b, k, "286_01", target), k, target); };
  const one = await count(0, foes[0]);
  ok("no feather: 1 hit of 85%", one.length === 1 && pct(one[0], k) === 85, one.map(t => pct(t, k)).join());
  ok("2 own: 3 hits, feathers kept", (await count(2, foes[0])).length === 3 && M.ownFeathers(k) === 2);
  ok("3 own: 4 hits", (await count(3, foes[0])).length === 4);
  await feather(b, k, foes[1], 2);
  const two = await count(0, foes[1]);
  ok("2 on the target: 3 hits, x1.3 Vulnerability", two.length === 3 && two.every(t => near(mods(t), 1.3)), two.map(mods).join());
  ok("3 own + 2 on the target: 4 hits", (await count(3, foes[1])).length === 4);
  own(k, 3);
  let mark = b.trace.length;
  await b.counterAttack(k, foes[2].id);
  ok("counter: own feathers do not count", hitsOn(b.trace.slice(mark), k, foes[2]).length === 1);
  mark = b.trace.length;
  await b.counterAttack(k, foes[1].id);
  ok("counter: the target's 2 feathers count (3 hits)", hitsOn(b.trace.slice(mark), k, foes[1]).length === 3);
  ok("after the counter own feathers count again", (await count(3, foes[2])).length === 4);
}

sec("[4] Assist: 50% on allied basics against a bearer");
{
  const { b, k, foes, allies } = await match(RED(), FOES3(), 5);
  await feather(b, k, foes[0], 1);
  const assists = async (n: number, actor: any, id: string, target: any, type: string) => {
    let c = 0;
    for (let i = 0; i < n; i++) { foes.forEach(f => { f.hp = f.maxHp; }); c += (await act(b, actor, id, target, type)).filter((t: any) => t.t === "ASSIST" && t.actor === k.id).length; }
    return c;
  };
  const c = await assists(200, allies[1], "202_01", foes[0], "NORMAL");
  ok("about 50% over 200 basics", c > 75 && c < 125, String(c));
  ok("no feather on the target: never", await assists(30, allies[1], "202_01", foes[1], "NORMAL") === 0);
  ok("pseudo turns of allies: never", await assists(30, allies[1], "202_01", foes[0], "PSEUDO_TURN") === 0);
  ok("her own basic: never", await assists(30, k, "286_01", foes[0], "PSEUDO_TURN") === 0);
}

sec("[5] 千羽风之舞: 72% + 36% per own feather on all, 40% per enemy stack, stacks consumed");
{
  const { b, k, foes } = await match(RED(), FOES3());
  await feather(b, k, foes[0], 3);
  await feather(b, k, foes[1], 1);
  own(k, 2);
  setOrbs(b, k, 3);
  const tr = await act(b, k, "286_03", foes[0]);
  const seq = (v: any) => hitsOn(tr, k, v).map(t => pct(t, k)).join();
  ok("3 stacks: 72,36,36,40,40,40", seq(foes[0]) === "72,36,36,40,40,40", seq(foes[0]));
  ok("1 stack: 72,36,36,40", seq(foes[1]) === "72,36,36,40", seq(foes[1]));
  ok("no stack: 72,36,36", seq(foes[2]) === "72,36,36", seq(foes[2]));
  ok("Vulnerability x1.6 on every hit of the 3-stack bearer", hitsOn(tr, k, foes[0]).every(t => near(mods(t), 1.6)));
  ok("enemy and own stacks consumed, none applied by the cast", foes.every(f => M.feathersOn(f, k) === 0 && !f.hasStatus("2862_1")) && M.ownFeathers(k) === 0);
  ok("3 onibi paid", b.teams[0].orbs.current === 0);
  setOrbs(b, k, 0);
  own(k, 2);
  const fb = await act(b, k, "286_03", foes[0]);
  ok("onibi-short: basic with its feather hits", hitsOn(fb, k, foes[0]).map(t => pct(t, k)).join() === "85,85,85" && hitsOn(fb, k, foes[1]).length === 0);
  ok("onibi-short: own feathers kept", M.ownFeathers(k) === 2);
}

sec("[6] Death: 40% per stack on every bearer, stacks consumed");
{
  const { b, k, foes } = await match(RED(), FOES3());
  await feather(b, k, foes[0], 2);
  await feather(b, k, foes[1], 1);
  own(k, 1);
  const mark = b.trace.length;
  await b.damage(foes[1], k, 1e9, "NORMAL", 1, null);
  await b.drainEvents();
  const tr = b.trace.slice(mark);
  const seq = (v: any) => hitsOn(tr, k, v).map(t => pct(t, k)).join();
  ok("she is dead", k.dead);
  ok("2 stacks: 40,40", seq(foes[0]) === "40,40", seq(foes[0]));
  ok("killer: the lethal hit moved 1 more feather: 40,40", seq(foes[1]) === "40,40", seq(foes[1]));
  ok("no stack: nothing", hitsOn(tr, k, foes[2]).length === 0);
  ok("stacks consumed", foes.every(f => M.feathersOn(f, k) === 0));
}

sec("[7] Passive suppression");
{
  const seal = markDef({ id: "t30o:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  const { b, k, foes, allies } = await match(RED(), FOES3());
  await feather(b, k, foes[0], 1);
  k.addStatus(seal, foes[1].id, 1, 99, [], 1);
  await act(b, k, "286_01", foes[1], "NORMAL");
  ok("no feather at turn start", M.ownFeathers(k) === 0);
  own(k, 1);
  await b.damage(foes[1], k, 10, "NORMAL", 1, null);
  ok("no feather moved", M.feathersOn(foes[1], k) === 0 && M.ownFeathers(k) === 1);
  let n = 0;
  for (let i = 0; i < 20; i++) n += (await act(b, allies[1], "202_01", foes[0], "NORMAL")).filter((t: any) => t.t === "ASSIST").length;
  ok("no assist", n === 0);
  const mark = b.trace.length;
  await b.damage(foes[1], k, 1e9, "NORMAL", 1, null);
  ok("no death effect", k.dead && hitsOn(b.trace.slice(mark), k, foes[0]).length === 0);
}

sec("[8] AI (compiled KB rows) and full battle");
{
  const own1 = (b: any, k: any, from = 0) => (b.trace as any[]).slice(from).filter(x => x.t === "AI_DECISION" && x.actor === k.id);
  const pick = async (orbs: number, alive: number, low = false) => {
    const { b, k, foes } = await match(RED(), FOES3());
    foes.slice(alive).forEach(f => { f.alive = false; f.dead = true; f.hp = 0; });
    if (low) foes[1].hp = foes[1].maxHp * 0.25;
    setOrbs(b, k, orbs);
    const mark = b.trace.length;
    await b.runTurn(k, "NORMAL");
    return { d: own1(b, k, mark)[0], tr: b.trace.slice(mark) as any[], k, foes };
  };
  const a = await pick(3, 3);
  ok("3 enemies, 3 onibi => 千羽风之舞", a.d?.chosen === "千羽风之舞", JSON.stringify(a.d ?? {}).slice(0, 200));
  const two = await pick(3, 2);
  ok("2 enemies => 千羽风之舞", two.d?.chosen === "千羽风之舞");
  const c = await pick(8, 1);
  ok("1 enemy => 风之舞", c.d?.chosen === "风之舞", JSON.stringify(c.d ?? {}).slice(0, 200));
  const e = await pick(0, 3, true);
  ok("basic target: below 30% HP first", hitsOn(e.tr, e.k, e.foes[1]).length > 0 && hitsOn(e.tr, e.k, e.foes[0]).length === 0, JSON.stringify(e.tr.find(t => t.t === "AI_TARGET") ?? {}).slice(0, 160));

  const { b, k } = await match([unit(286, 60000, { spd: 130, efh: 100 }), unit(202, 60000), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("both skills used", new Set(own1(b, k).map(x => x.chosen)).size === 2, [...new Set(own1(b, k).map(x => x.chosen))].join());
  ok("feathers reached enemies", tr.some(x => x.t === "STACKS" && x.status === M.FEATHER_ID && x.stacks > 0));
  ok("no compiled feather applied", !tr.some(x => x.t === "STATUS_APPLY" && x.status === "2862_1"));
}

sec("[9] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:286:turn:" + k.id) && !b.bus.hasHandler("betting:286:death"));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "286_01").ir) === null && M.KIT.damageHook!(sk(k, "286_03").ir) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30o: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
