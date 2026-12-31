// tests/betting-mechanics-33h.ts — pool kit Syaoran Li 588 (betting-syaoran588.ts), MAX (betting) mode, also in one team with Sakura Kinomoto 587
// Run: node battle-lab/tests/betting-mechanics-33h.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, setStackedStatus } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-syaoran588.ts");
const S = await import(R + "compile/betting-sakura-kinomoto587.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t33h" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, k: b.teams[0].members[0] as any, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
/** ATK percent of a traced hit, before DEF and modifiers. */
const pct = (t: any, e: any) => Math.round(t.breakdown.base / e.prop("atk") * 1000) / 10;
const seal = markDef({ id: "t33h:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);

const RED = (extra: any = {}) => [unit(588, 40000, extra), unit(200, 30000), unit(203, 30000)];
const FOES = (extra: any = {}) => [weak(203, 90000, extra), weak(205, 80000, extra), weak(200, 70000, extra)];
const give = (k: any, n: number) => M.setTalismans(k, n);
const pos = (b: any, e: any) => b.timeline.get(e.id).pos;
const cutOf = (v: any) => v.base.hp - v.maxHp;

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["588_01", "588_02", "588_03"].every(id => bettingKitSkillOf(id)?.module === "betting-syaoran588.ts"));
  ok("compiled KB AI kept", bettingAiRuleOf(588) === null && !M.KIT.ruleSkill);
  const { b, k, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
}

sec("[1] Talismans: start, own turn end, allied spells, +15% bar, cap 3, -15% damage each");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  ok("battle start: 1 talisman, no action bar", M.talismansOf(k) === 1 && pos(b, k) === 0);
  await act(b, k, "588_01", foes[0], "NORMAL");
  const unitBar = pos(b, k);
  ok("own turn end: +1 and action bar", M.talismansOf(k) === 2 && unitBar > 0, String(unitBar));
  await act(b, k, "588_01", foes[0]);
  ok("pseudo turn: nothing", M.talismansOf(k) === 2);
  await act(b, allies[1], "200_01", foes[0], "NORMAL");
  ok("an allied basic gives none", M.talismansOf(k) === 2);
  setOrbs(b, k, 8);
  const spell = allies[1].skills.find((s: any) => /_0[23]$/.test(s.ir.id) && s.cost > 0);
  await act(b, allies[1], spell.ir.id, foes[0]);
  ok("an allied spell outside its own turn gives none", M.talismansOf(k) === 2);
  await act(b, allies[1], spell.ir.id, foes[0], "NORMAL");
  ok("an allied spell in its turn: +1, another +15% bar", M.talismansOf(k) === 3 && near(pos(b, k), unitBar * 2, 1e-6), pos(b, k) + "");
  const { GOAL } = await import(R + "kernel/timeline.ts");
  if (typeof GOAL === "number") ok("the step is 15% of the bar", near(unitBar / GOAL, 0.15));
  await act(b, k, "588_01", foes[0], "NORMAL");
  ok("cap 3: no bar without a talisman", M.talismansOf(k) === 3 && near(pos(b, k), unitBar * 2, 1e-6));
  ok("-45% damage taken", near(k.prop("dmgTakenD"), -0.45));
  give(k, 0);
  setOrbs(b, k, 0);
  await act(b, allies[1], spell.ir.id, foes[0], "NORMAL");
  ok("an allied spell that falls back to the basic gives none", M.talismansOf(k) === 0);
  await act(b, foes[0], "203_01", k, "NORMAL");
  ok("enemy turns give none", M.talismansOf(k) === 0);
}

sec("[2] Thunder: cost, recovery, max HP cut, coefficient");
{
  for (const [n, cost, ratio] of [[0, 3, 315], [1, 2, 355], [2, 1, 395], [3, 0, 435]]) {
    const { b, k, foes } = await match(RED(), FOES());
    give(k, n);
    setOrbs(b, k, 5);
    k.hp = 10000;
    k.addModifier({ prop: "healDown", value: 1, mode: "FIXED", source: "test" });
    const tr = await act(b, k, "588_03", foes[0]);
    const want = n * Math.min(0.11 * foes[0].base.hp, 2.35 * 3000);
    ok(n + " talismans: cost " + cost, b.teams[0].orbs.current === 5 - cost, String(b.teams[0].orbs.current));
    ok(n + " talismans: one hit of " + ratio + "%", hitsOn(tr, k, foes[0]).map(t => pct(t, k)).join() === String(ratio), hitsOn(tr, k, foes[0]).map(t => pct(t, k)).join());
    ok(n + " talismans: max HP cut " + want, near(cutOf(foes[0]), want, 0.01), String(cutOf(foes[0])));
    ok(n + " talismans: recovery 65% ATK each, all consumed", near(k.hp, 10000 + n * 1950, 0.01) && M.talismansOf(k) === 0, String(k.hp));
  }
  const s = await match(RED(), [weak(203, 10000), weak(205, 10000)]);
  give(s.k, 3);
  await act(s.b, s.k, "588_03", s.foes[1]);
  ok("small target: 33% of initial max HP (below the ATK cap)", near(cutOf(s.foes[1]) / s.foes[1].base.hp, 0.33, 1e-6));
  setOrbs(s.b, s.k, 0);
  give(s.k, 1);
  const tr = await act(s.b, s.k, "588_03", s.foes[0]);
  ok("onibi-short: basic, talismans kept", hitsOn(tr, s.k, s.foes[0]).map(t => pct(t, s.k)).join() === "125" && M.talismansOf(s.k) === 1);
}

sec("[3] The cut: 5 bearer turns, no stacking, non-crit damage of the bearer -1% per 1%");
{
  const { b, k, foes } = await match(RED(), FOES());
  const v = foes[0], one = 7050;
  give(k, 1); setOrbs(b, k, 8);
  await act(b, k, "588_03", v);
  give(k, 3);
  await act(b, k, "588_03", v);
  ok("a bigger cut replaces the smaller one", near(cutOf(v), 3 * one, 0.01), String(cutOf(v)));
  give(k, 1);
  await act(b, k, "588_03", v);
  ok("a smaller cut does not shrink it", near(cutOf(v), 3 * one, 0.01));
  const pctCut = Math.floor(3 * one / v.base.hp * 100) / 100;
  give(k, 0);
  const plain = hitsOn(await act(b, foes[1], "205_01", k), foes[1], k)[0];
  const cut = hitsOn(await act(b, v, "203_01", k), v, k)[0];
  const rel = (t: any) => t.breakdown.final / t.breakdown.base;
  ok("non-crit -" + pctCut * 100 + "%", near(rel(cut) / rel(plain), 1 - pctCut, 1e-6), String(rel(cut) / rel(plain)));
  v.addModifier({ prop: "cri", value: 1, mode: "FIXED", source: "test" });
  const crit = hitsOn(await act(b, v, "203_01", k), v, k)[0];
  ok("crits are not reduced", crit.crit && near(rel(crit) / rel(plain), 1.5, 1e-6), String(rel(crit) / rel(plain)));
  for (let i = 1; i <= 4; i++) await b.runTurn(v, "NORMAL");
  ok("still there after 4 bearer turns", near(cutOf(v), 3 * one, 0.01) && M.cutPercentOf(v) > 0);
  const hp = v.hp;
  await b.runTurn(v, "NORMAL");
  ok("max HP back after the 5th, HP not refilled", near(cutOf(v), 0, 0.01) && M.cutPercentOf(v) === 0 && v.hp <= hp, cutOf(v) + "");
}

sec("[4] Unique per side, mirror, passive seal");
{
  const two = await match([unit(588, 40000), unit(588, 40000), unit(200, 30000)], [unit(588, 40000), weak(205, 80000)]);
  const [a, c] = two.allies, e = two.foes[0];
  ok("one passive per side", M.talismansOf(a) === 1 && M.talismansOf(c) === 0 && M.talismansOf(e) === 1);
  setOrbs(two.b, c, 8);
  await act(two.b, c, "588_03", two.foes[1], "NORMAL");
  ok("the second one's spell feeds the first", M.talismansOf(a) === 2 && M.talismansOf(c) === 0 && M.talismansOf(e) === 1);

  const { b, k, foes } = await match(RED(), FOES());
  k.addStatus(seal, foes[1].id, 1, 99, [], 1);
  await act(b, k, "588_01", foes[0], "NORMAL");
  ok("sealed: no talisman", M.talismansOf(k) === 1);
  k.hp = 1000; setOrbs(b, k, 8);
  await act(b, k, "588_03", foes[0]);
  ok("sealed: talismans still consumed for the cut, no recovery", near(k.hp, 1000) && M.talismansOf(k) === 0 && cutOf(foes[0]) > 0);
}

sec("[5] With Sakura Kinomoto in one team");
{
  const { b, k, foes, allies } = await match([unit(588, 40000), unit(587, 40000, { efh: 1e7 }), unit(203, 30000)], [weak(203, 10000), weak(205, 800000)]);
  const sakura = allies[1];
  setOrbs(b, k, 8);
  await act(b, sakura, "587_03", foes[1], "NORMAL");
  ok("Sakura's Flame gives a talisman", M.talismansOf(k) === 2);
  ok("Syaoran ignores 20 DEF after a Phantom", S.pierceOf(k) === 20);
  foes[0].hp = foes[0].maxHp; foes[0].def = 0;
  const mana = S.manaOf(sakura);
  give(k, 3);
  foes[0].hp = foes[0].base.hp;
  foes[0].addShield({ value: 1e9, sourceId: foes[0].id });
  await act(b, k, "588_03", foes[0]);
  ok("a 33% max HP cut alone keeps it at 67% of initial HP: no card", near(foes[0].hp / foes[0].base.hp, 0.67, 1e-6) && S.manaOf(sakura) === mana, String(foes[0].hp / foes[0].base.hp));
  foes[0].hp = foes[0].base.hp * 0.64;
  await act(b, k, "588_01", foes[0]);
  ok("Syaoran's attack below 65% of INITIAL HP uses Mana", S.manaOf(sakura) === mana - 1 && S.isPhantom(b, foes[0]));
}

sec("[6] AI and full battle");
{
  const pick = async (orbs: number, n: number) => {
    const { b, k, foes } = await match(RED(), FOES());
    give(k, n); setOrbs(b, k, orbs);
    foes[0].hp = 50000;
    const mark = b.trace.length;
    await b.runTurn(k, "NORMAL");
    const tr = b.trace.slice(mark) as any[];
    return { chosen: tr.find(t => t.t === "AI_DECISION" && t.actor === k.id)?.chosen, hit: tr.find(t => t.t === "DAMAGE" && t.src === k.id)?.dst, foes, tr };
  };
  const a = await pick(0, 3), z = await pick(1, 1);
  ok("3 talismans, 0 onibi => Thunder", a.chosen === "雷帝招来", a.chosen);
  ok("target: highest HP", a.hit === a.foes[1].id, JSON.stringify(a.tr.find((t: any) => t.t === "AI_TARGET") ?? {}).slice(0, 300));
  ok("1 onibi short => Fire", z.chosen === "火神招来", z.chosen);
  const { b, k } = await match([unit(588, 20000, { spd: 130 }), unit(587, 20000, { efh: 100 }), unit(203, 20000)], [unit(203, 20000), unit(205, 20000), unit(200, 20000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("Thunder used with a max HP cut", tr.some(x => x.t === "SKILL_CAST" && x.actor === k.id && x.skill === "雷帝招来") && tr.some(x => x.t === "MAX_HP_CHANGE" && x.src === k.id));
  ok("no compiled talisman applied", !tr.some(x => x.t === "STATUS_APPLY" && x.status === "5882_1"));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:588:turn-end:" + k.id) && M.talismansOf(k) === 0);
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "588_03").ir) === null && M.KIT.cost!(b, k, sk(k, "588_03"), 3) === 3);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-33h: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
