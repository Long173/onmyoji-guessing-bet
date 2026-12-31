// tests/betting-mechanics-32s.ts — pool kit 饿鬼 214 Gaki (betting-gaki214.ts), MAX (betting) mode:
//   wiring + IR patches, buff steal and Bun rolls, 30% assist, swallow chance / immunity / RES, off-field state, spit out
//   (turn, 15% when attacked, holder defeated), full recovery on a kill, compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32s.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { healTarget } = await import(R + "kernel/damage.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, shiftBar } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-gaki214.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t32s" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const g = b.teams[0].members.find((e: any) => M.isGaki(e));
  return { b, g, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(214, 60000, extra), unit(203, 30000), unit(205, 30000)];
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(212, 700000, extra)];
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
const pct = (t: any, k: any) => Math.round(t.breakdown.base / k.prop("atk") * 1000) / 10;
const buns = (b: any, g: any, n: number) => M.setBuns(b, g, n, "test");
const buff = (id: string, extra: any = {}) => markDef({ id: "t32s:" + id, name: id, category: StatusCategory.BUFF_STATE, dispellable: true, removable: true, desc: "test " + id, ...extra } as any, StatusBook);
/** Swallows `v` for certain (4 Buns = 150% base chance). */
const swallow = async (b: any, g: any, v: any) => { buns(b, g, 4); setOrbs(b, g, 3); return act(b, g, "214_03", v); };
const POS = (b: any, v: any) => b.timeline.get(v.id)?.pos ?? null;

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["214_01", "214_02", "214_03"].every(id => bettingKitSkillOf(id)?.module === "betting-gaki214.ts"));
  ok("compiled KB AI kept (no hand-written rule)", bettingAiRuleOf(214) === null && !M.KIT.ruleSkill && !M.KIT.target);
  const { b, g, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === g.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("no compiled steal, Bun slots are conditions only", (sk(g, "214_01").ir.steals ?? []).length === 0
    && sk(g, "214_01").ir.statusRefConditionOnly.length === 1 && sk(g, "214_03").ir.statusRefConditionOnly.length === 2);
}

sec("[1] 臭馒头: 125%, 20% steal of 1 buff from the target only, 30% base Bun, cap 4");
{
  let steals = 0, gained = 0, others = 0;
  const N = 400;
  const { b, g, foes } = await match(RED(), FOES3());
  let first: any[] = [];
  for (let i = 0; i < N; i++) {
    buns(b, g, 0);
    foes.forEach(f => { f.hp = f.maxHp; f.statuses.slice().forEach((s: any) => f.expireStatus(s)); f.addStatus(buff("atk"), f.id, 1, 99, [{ prop: "atk", value: 100, mode: "FIXED" }], 1); });
    g.statuses.slice().forEach((s: any) => g.expireStatus(s));
    const atk = g.prop("atk");
    const tr = await act(b, g, "214_01", foes[0]);
    if (i === 0) first = hitsOn(tr, g, foes[0]);
    if (g.hasStatus("t32s:atk")) { steals++; if (!near(g.prop("atk"), atk + 100) || foes[0].hasStatus("t32s:atk")) others++; }
    if (foes.slice(1).some(f => !f.hasStatus("t32s:atk"))) others++;
    gained += M.bunsOn(g);
  }
  ok("1 hit of 125%", first.length === 1 && pct(first[0], g) === 125, String(first.map(t => pct(t, g))));
  ok("steal about 20%", steals > N * 0.14 && steals < N * 0.26, steals + "/" + N);
  ok("Bun about 30%", gained > N * 0.23 && gained < N * 0.37, gained + "/" + N);
  ok("the buff moves with its numbers, the other enemies keep theirs", others === 0);
  const hi = await match(RED({ efh: 300 }), FOES3());
  for (let i = 0; i < 6; i++) await act(hi.b, hi.g, "214_01", hi.foes[0]);
  ok("base chance: 300% effect hit => always, cap 4", M.bunsOn(hi.g) === 4, String(M.bunsOn(hi.g)));
  for (let i = 0; i < 30; i++) { hi.foes[0].hp = hi.foes[0].maxHp; await act(hi.b, hi.g, "214_01", hi.foes[0]); }
  ok("Buns do not expire with turns", M.bunsOn(hi.g) === 4);
  const u = await match(RED(), FOES3());
  u.foes[0].addStatus(buff("fixed", { dispellable: false, removable: false }), u.foes[0].id, 1, 99, [], 1);
  for (let i = 0; i < 40; i++) { u.foes[0].hp = u.foes[0].maxHp; await act(u.b, u.g, "214_01", u.foes[0]); }
  ok("an undispellable buff is never stolen", u.foes[0].hasStatus("t32s:fixed") && !u.g.hasStatus("t32s:fixed"));
}

sec("[2] 盗窃: 30% assist on allied basics");
{
  const { b, g, foes, allies } = await match(RED(), FOES3(), 5);
  const assists = async (n: number, actor: any, id: string, target: any, type: string) => {
    let c = 0;
    for (let i = 0; i < n; i++) { foes.forEach(f => { f.hp = f.maxHp; }); c += (await act(b, actor, id, target, type)).filter((t: any) => t.t === "ASSIST" && t.actor === g.id).length; }
    return c;
  };
  const c = await assists(300, allies[1], "203_01", foes[0], "NORMAL");
  ok("about 30% over 300 basics", c > 66 && c < 114, String(c));
  ok("pseudo turns of allies: never", await assists(40, allies[1], "203_01", foes[0], "PSEUDO_TURN") === 0);
  ok("own basic: never", await assists(40, g, "214_01", foes[0], "PSEUDO_TURN") === 0);
  const seal = markDef({ id: "t32s:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  g.addStatus(seal, foes[1].id, 1, 9999, [], 1);
  ok("sealed passive: never", await assists(40, allies[1], "203_01", foes[0], "NORMAL") === 0);
}

sec("[3] 饥不择食: 120%, 30% base chance + 30% per Bun, +1 Bun on a failure");
{
  const rate = async (n: number, stacks: number, red: any = {}, foe: any = {}) => {
    const { b, g, foes } = await match(RED(red), FOES3(foe), 11);
    let hit = 0, wrong = 0;
    for (let i = 0; i < n; i++) {
      foes[0].hp = foes[0].maxHp; buns(b, g, stacks); setOrbs(b, g, 3);
      await act(b, g, "214_03", foes[0]);
      if (M.isSwallowed(foes[0])) { hit++; if (M.bunsOn(g) !== stacks) wrong++; M.spitOut(b, foes[0], "test"); }
      else if (M.bunsOn(g) !== Math.min(4, stacks + 1)) wrong++;
    }
    return { hit, wrong };
  };
  const zero = await rate(300, 0);
  ok("0 Bun: about 30%", zero.hit > 66 && zero.hit < 114, String(zero.hit));
  const one = await rate(300, 1);
  ok("1 Bun: about 60%", one.hit > 150 && one.hit < 210, String(one.hit));
  ok("3 Buns: always (120%)", (await rate(40, 3)).hit === 40);
  ok("a failure adds 1 Bun, a success keeps them", zero.wrong === 0 && one.wrong === 0);
  const res = await rate(300, 1, {}, { efr: 100 });
  ok("effect RES 100%: 60% becomes about 30%", res.hit > 66 && res.hit < 114, String(res.hit));

  const { b, g, foes } = await match(RED(), FOES3());
  setOrbs(b, g, 3);
  const tr = await act(b, g, "214_03", foes[1]);
  ok("1 hit of 120%, 3 onibi", hitsOn(tr, g, foes[1]).map(t => pct(t, g)).join() === "120" && b.teams[0].orbs.current === 0);
  M.spitOut(b, foes[1], "test"); buns(b, g, 0);
  foes[0].addStatus(buff("ward", { immuneTo: ["BANISH"] }), foes[0].id, 1, 99, [], 1);
  await swallow(b, g, foes[0]);
  ok("banish immunity stops it", !M.isSwallowed(foes[0]));
  buns(b, g, 3); setOrbs(b, g, 3);
  await act(b, g, "214_03", foes[0]);
  ok("an immune target counts as a failure (+1 Bun)", M.bunsOn(g) === 4);
  buns(b, g, 0); setOrbs(b, g, 0);
  const fb = await act(b, g, "214_03", foes[1]);
  ok("onibi-short: the basic, no swallow", hitsOn(fb, g, foes[1]).map(t => pct(t, g)).join() === "125" && !M.isSwallowed(foes[1]));
}

sec("[4] Swallowed: off the field, frozen bar, immune, no action, still counts as alive");
{
  const { b, g, foes, allies } = await match(RED(), FOES3());
  const v = foes[0];
  b.timeline.get(v.id).pos = 4321;
  await swallow(b, g, v);
  ok("swallowed", M.isSwallowed(v));
  ok("not in the target list, the others are", !b.enemiesOf(0).includes(v) && b.enemiesOf(0).length === 2);
  ok("off the action bar", !b.timeline.has(v.id));
  shiftBar(b, v, 0.5, "test");
  ok("no action bar change", POS(b, v) === null);
  const hp = v.hp = v.maxHp - 5000;
  await b.damage(allies[1], v, 1000, "NORMAL", 1, null);
  ok("no damage", v.hp === hp);
  await healTarget(b, foes[1], v, 1000, { crit: false });
  ok("no healing", v.hp === hp);
  v.addStatus(buff("late"), foes[1].id, 1, 9, [{ prop: "atk", value: 500, mode: "FIXED" }], 1);
  ok("no new buff", !v.hasStatus("t32s:late") && !v.effects.some((e: any) => e.value === 500));
  ok("passives and souls off", v.statusDefs().some((d: any) => d.suppressPassive && d.suppressSoul && d.preventsAction && d.banish));
  ok("counts as alive for victory", b.teams[1].victoryCount() === 3);
  ok("no counterattack from the belly", await b.counterAttack(v, allies[1].id) === false);
  setOrbs(b, g, 3); buns(b, g, 1);
  foes.slice(1).forEach(f => { f.alive = false; f.dead = true; f.hp = 0; });
  await act(b, g, "214_03", v);
  ok("last enemy swallowed: the battle goes on, a second bite adds no Bun", !b.checkVictory() && M.bunsOn(g) === 1 && M.isSwallowed(v));
}

sec("[5] Spit out: start of Gaki's next turn, all buffs lost, bar position kept");
{
  const { b, g, foes, allies } = await match(RED(), FOES3());
  const v = foes[0];
  v.addStatus(buff("a"), v.id, 1, 99, [{ prop: "atk", value: 100, mode: "FIXED" }], 1);
  v.addStatus(buff("b"), v.id, 1, 99, [], 1);
  v.addStatus(markDef({ id: "t32s:mark", name: "m", category: StatusCategory.COMMON_MARK, desc: "mark" } as any, StatusBook), v.id, 1, 99, [], 1);
  b.timeline.get(v.id).pos = 4321;
  await swallow(b, g, v);
  await b.runTurn(allies[1], "NORMAL");
  await b.runTurn(foes[2], "NORMAL");
  await act(b, g, "214_01", foes[1]);
  ok("other turns and Gaki's pseudo turns do not free it", M.isSwallowed(v));
  ok("buffs still there inside", v.hasStatus("t32s:a"));
  setOrbs(b, g, 0);
  await b.runTurn(g, "NORMAL");
  ok("free at Gaki's next turn", !M.isSwallowed(v) && b.enemiesOf(0).includes(v) && !v.statusDefs().some((d: any) => d.banish));
  ok("buffs lost, marks kept", !v.hasStatus("t32s:a") && !v.hasStatus("t32s:b") && v.hasStatus("t32s:mark") && !v.effects.some((e: any) => e.value === 100));
  ok("same bar position", near(POS(b, v), 4321), String(POS(b, v)));
  v.addStatus(buff("after"), v.id, 1, 9, [], 1);
  const hp = v.hp = v.maxHp - 5000;
  await healTarget(b, foes[1], v, 1000, { crit: false });
  ok("buffs and healing work again", v.hasStatus("t32s:after") && v.hp > hp);
}

sec("[6] Attacked while holding: 15% early, one roll per attack; Gaki defeated => out");
{
  let early = 0, runs = 300;
  const { b, g, foes, allies } = await match(RED(), FOES3(), 7);
  for (let i = 0; i < runs; i++) {
    await swallow(b, g, foes[0]);
    g.hp = g.maxHp;
    await act(b, foes[1], "205_01", g);
    if (!M.isSwallowed(foes[0])) early++; else M.spitOut(b, foes[0], "test");
    foes[0].hp = foes[0].maxHp;
  }
  ok("about 15%", early > runs * 0.09 && early < runs * 0.21, early + "/" + runs);
  await swallow(b, g, foes[0]);
  for (let i = 0; i < 60; i++) { allies[1].hp = allies[1].maxHp; await act(b, foes[1], "205_01", allies[1]); }
  ok("attacks on an ally never free it", M.isSwallowed(foes[0]));
  const draws = b.rng.draws.length;
  await b.withinResolution({ id: "SKILL:x", type: "SKILL" }, async () => { for (let i = 0; i < 5; i++) await b.damage(foes[1], g, 10, "NORMAL", 1, null); });
  const rolls = b.rng.draws.slice(draws).filter((d: any) => String(d.tag).includes("gaki214_early")).length;
  ok("a 5-hit attack rolls once", rolls === 1, String(rolls));
  M.spitOut(b, foes[0], "test");
  await swallow(b, g, foes[0]);
  await b.damage(foes[1], g, 1e9, "TRUE", 1, null);
  await b.drainEvents();
  ok("Gaki defeated: the enemy is back", g.dead && !M.isSwallowed(foes[0]) && b.timeline.has(foes[0].id) && b.enemiesOf(0).includes(foes[0]));
}

sec("[7] Awakened: defeating the enemy restores all HP");
{
  const { b, g, foes } = await match(RED(), FOES3());
  g.hp = 1000; foes[0].hp = 10; setOrbs(b, g, 3); buns(b, g, 0);
  await act(b, g, "214_03", foes[0]);
  ok("kill: full HP, no Bun", foes[0].dead && near(g.hp, g.maxHp, 1) && M.bunsOn(g) === 0, String(g.hp));
  g.hp = 1000; setOrbs(b, g, 3);
  await act(b, g, "214_03", foes[1]);
  ok("no kill: no recovery", near(g.hp, 1000, 1));
  foes[2].hp = 10;
  await act(b, g, "214_01", foes[2]);
  ok("a basic kill recovers nothing", foes[2].dead && near(g.hp, 1000, 1));
}

sec("[8] AI (compiled KB rows) and full battle");
{
  const own = (b: any, g: any, from = 0) => (b.trace as any[]).slice(from).filter(x => x.t === "AI_DECISION" && x.actor === g.id);
  const { b, g, foes } = await match(RED(), FOES3());
  setOrbs(b, g, 3);
  let mark = b.trace.length;
  await b.runTurn(g, "NORMAL");
  ok("3 onibi => 饥不择食", own(b, g, mark)[0]?.chosen === "饥不择食");
  setOrbs(b, g, 0);
  foes.forEach(f => M.spitOut(b, f, "test"));
  foes[2].hp = foes[2].maxHp * 0.15;
  mark = b.trace.length;
  await b.runTurn(g, "NORMAL");
  ok("no onibi => 臭馒头 on the enemy below 20% HP", own(b, g, mark)[0]?.chosen === "臭馒头" && hitsOn(b.trace.slice(mark), g, foes[2]).length === 1);

  let finished = 0, swallows = 0, spits = 0, stuck = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const r = await match([unit(214, 30000, { spd: 130 }), unit(203, 30000), unit(205, 30000)], [unit(214, 30000, { spd: 120 }), unit(205, 30000), unit(203, 30000)], seed, false);
    await r.b.run();
    if (r.b.winner === 0 || r.b.winner === 1) finished++;
    const tr = r.b.trace as any[];
    swallows += tr.filter(t => t.t === "SWALLOW").length;
    spits += tr.filter(t => t.t === "SPIT_OUT").length;
    if (r.b.allEntities().some((e: any) => e.alive && !M.isSwallowed(e) && !r.b.timeline.has(e.id))) stuck++;
  }
  ok("12 mirror battles finish", finished === 12, String(finished));
  ok("swallows happen and are undone", swallows > 0 && spits > 0 && swallows - spits <= 24, swallows + "/" + spits);
  ok("nobody free is missing from the action bar", stuck === 0);
}

sec("[9] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, g, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:214:assist:" + g.id) && !b.bus.hasHandler("betting:214:turn"));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(g, "214_01").ir) === null && M.KIT.damageHook!(sk(g, "214_03").ir) === null);
  setSkillLevelMode("MAX");
}

sec("[10] Two Gakis hit by one area attack: each has its own early roll");
{
  const { b, foes, allies } = await match([unit(214, 9e6), unit(214, 9e6), unit(205, 9e6)], [weak(249, 900000), weak(205, 800000), weak(212, 700000)]);
  const [g1, g2] = allies.filter((e: any) => M.isGaki(e));
  const freed = [0, 0];
  for (let i = 0; i < 200; i++) {
    if (!M.isSwallowed(foes[1])) await swallow(b, g1, foes[1]);
    if (!M.isSwallowed(foes[2])) await swallow(b, g2, foes[2]);
    setOrbs(b, foes[0], 3);
    await act(b, foes[0], "249_03", g1);
    [foes[1], foes[2]].forEach((v, k) => { if (!M.isSwallowed(v)) freed[k]++; });
  }
  ok("both spit out early at about 15% (200 attacks)", freed.every(n => n >= 15 && n <= 48), freed.join(" / "));
}

console.log(`\nbetting-mechanics-32s: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
