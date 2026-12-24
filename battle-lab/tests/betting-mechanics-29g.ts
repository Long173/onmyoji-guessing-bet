// tests/betting-mechanics-29g.ts — pool kit 荒 283 Susabi (betting-susabi283.ts), MAX (betting) mode:
//   wiring, meteors of 天罚·星 (decay, spread after a defeat, summons), Star Scar (free Star at 5, control), the illusion
//   (roll, 4 onibi, dispel, length, seal, unique), 天罚·月 (payment, meteors), cast of 星辰之境, assist, AI, full battle; BASE.
// Run: node battle-lab/tests/betting-mechanics-29g.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, setStackedStatus } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-susabi283.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const FOES = () => [unit(203, 900000, { atk: 1 }), unit(205, 900000, { atk: 1 }), unit(202, 900000, { atk: 1 })];
const RED = () => [unit(283, 60000), unit(202, 60000), unit(203, 60000)];
async function match(red: any[] = RED(), blue: any[] = FOES(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t29g" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const s = b.teams[0].members.find((e: any) => M.isSusabi283(e));
  return { b, s, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((x: any) => x.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const orbs = (b: any, e: any) => b.teams[e.teamId].orbs.current;
const cast = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
};
/** Starts one of his real turns with a basic on `t`; `hit` fixes every chance roll. */
const turn = async (b: any, s: any, t: any, hit: boolean | null) => {
  const real = b.rng.testHit;
  if (hit !== null) b.rng.testHit = () => hit;
  try { await cast(b, s, "283_01", t, "NORMAL"); } finally { b.rng.testHit = real; }
};
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;
const hits = (tr: any[], src: any, dst: any): number[] => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id).map((t: any) => Number(t.final));
const setScars = (s: any, v: any, n: number) => setStackedStatus(v, StatusBook.get(M.SCAR_ID)!, n, 5, s.id, []);
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const isOpen = (b: any, s: any) => !!M.illusionOf(b, s);
const ratios = (hs: number[], unitHit: number) => hs.map(h => Math.round(h / unitHit * 100));
/** Damage of 100% ATK on the plain foes. */
async function unitDamage(): Promise<number> {
  const { b, s, foes } = await match();
  const mk = b.trace.length;
  await cast(b, s, "283_01", foes[0]);
  return hits(since(b, mk), s, foes[0])[0] / 1.25;
}
const ONE = await unitDamage();

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage: three skills and the AI rule", ["283_01", "283_02", "283_03"].every(id => bettingKitSkillOf(id)?.module === "betting-susabi283.ts") && bettingAiRuleOf(283) === "betting-susabi283.ts");
  const { b, s, installed } = await match();
  const n = b.bus.handlers.length;
  ok("installed once, idempotent", installed.length === 1 && M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("Moon absent outside the illusion", !sk(s, M.MOON_ID));
  ok("basic is 125% of 3000 ATK against 400 DEF", near(ONE, 3000 * 300 / 700, 2), String(ONE));
}

sec("[1] Star: 150 / 140 / 130, spread, summons");
{
  const { b, s, foes } = await match();
  setOrbs(b, s, 3);
  let mk = b.trace.length;
  await cast(b, s, "283_03", foes[0]);
  const r = ratios(hits(since(b, mk), s, foes[0]), ONE);
  ok("150 / 140 / 130% on the target only, 3 onibi", r.join() === "150,140,130" && hits(since(b, mk), s, foes[1]).length === 0 && orbs(b, s) === 0, r.join());
  ok("not defeated: +1 Star Scar", M.scarsOf(s, foes[0]) === 1);
  foes[0].hp = ONE * 1.6;                       // falls to the second meteor
  setOrbs(b, s, 3); mk = b.trace.length;
  await cast(b, s, "283_03", foes[0]);
  const tr = since(b, mk);
  ok("defeated by meteor 2: meteor 3 (130%) strikes the others", !foes[0].alive && ratios(hits(tr, s, foes[1]), ONE).join() === "130" && ratios(hits(tr, s, foes[2]), ONE).join() === "130");
  ok("no scar on the others", M.scarsOf(s, foes[1]) === 0);
  foes[1].type = "SUMMON"; foes[1].hp = 1;
  setOrbs(b, s, 3); mk = b.trace.length;
  await cast(b, s, "283_03", foes[1]);
  ok("defeated summon: remaining meteors lost", hits(since(b, mk), s, foes[1]).length === 1 && hits(since(b, mk), s, foes[2]).length === 0);
}

sec("[2] Star Scar");
{
  const { b, s, foes } = await match();
  setOrbs(b, s, 0);
  await cast(b, s, "283_01", foes[0]);
  ok("basic: +1", M.scarsOf(s, foes[0]) === 1);
  setScars(s, foes[0], 4);
  let mk = b.trace.length;
  await cast(b, s, "283_01", foes[0]);
  const r = ratios(hits(since(b, mk), s, foes[0]), ONE);
  ok("5th stack: free Star, stacks consumed, then +1 from the Star", r.join() === "125,150,140,130" && M.scarsOf(s, foes[0]) === 1 && orbs(b, s) === 0, r.join());
  setScars(s, foes[1], 5);
  s.addStatus(bearerTurnControl("silence"), foes[0].id, 1, 3, [], 1);
  mk = b.trace.length;
  await cast(b, s, "283_01", foes[2]);
  ok("controlled: the 5 stacks wait", M.scarsOf(s, foes[1]) === 5 && hits(since(b, mk), s, foes[1]).length === 0);
  for (const st of [...s.statuses]) if (st.def.id === "silence") s.expireStatus(st);
  await cast(b, s, "283_01", foes[2]);
  ok("free again: released", M.scarsOf(s, foes[1]) === 1);
  setOrbs(b, s, 0); setScars(s, foes[2], 0);
  await cast(b, s, "283_03", foes[2]);
  ok("onibi-short Star = basic, +1 once", M.scarsOf(s, foes[2]) === 1);
}

sec("[3] Illusion before his turn");
{
  const { b, s, foes } = await match();
  setOrbs(b, s, 0);
  await turn(b, s, foes[0], false);
  ok("roll failed: no illusion", !isOpen(b, s));
  await turn(b, s, foes[0], true);
  ok("roll won: illusion open after his turn, Moon granted", isOpen(b, s) && !!sk(s, M.MOON_ID));
  await turn(b, s, foes[0], false);
  ok("next own turn, roll failed: closed, Moon gone", !isOpen(b, s) && !sk(s, M.MOON_ID));
  setOrbs(b, s, 4);
  s.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 3, [], 1);
  s.addStatus(bearerTurnControl("silence"), foes[0].id, 1, 3, [], 1);
  await turn(b, s, foes[0], false);
  const left = s.statuses.filter((x: any) => x.def.id === "stun" || x.def.id === "silence").length;
  ok("4 onibi: certain; one control dispelled", isOpen(b, s) && left === 1, String(left));
  let n = 0;
  for (let i = 0; i < 300; i++) { setOrbs(b, s, 0); M.illusionOf(b, s) && (M.illusionOf(b, s).ownerTurnsLeft = 1); setScars(s, foes[0], 0); await turn(b, s, foes[0], null); if (isOpen(b, s)) n++; }
  ok("about 60%", n > 150 && n < 210, n + "/300");
  const seal = markDef({ id: "t29g:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);
  s.addStatus(seal, foes[1].id, 1, 50, [], 1);
  setOrbs(b, s, 8);
  await turn(b, s, foes[0], true); await turn(b, s, foes[0], true);
  ok("passive suppression: none", !isOpen(b, s));
  const d = await match();
  setOrbs(d.b, d.s, 4);
  await turn(d.b, d.s, d.foes[0], false);
  d.s.hp = 1;
  await d.b.damage(d.foes[0], d.s, 1e6, "TRUE");
  ok("defeated: illusion closed", !d.s.alive && !isOpen(d.b, d.s));
  const two = await match([unit(283, 60000), unit(283, 60000)]);
  const [a, c] = two.allies;
  setOrbs(two.b, a, 8);
  await turn(two.b, c, two.foes[0], true);
  const second = isOpen(two.b, c);
  await turn(two.b, a, two.foes[0], true);
  ok("unique: only the first Susabi of a side", !second && isOpen(two.b, a));
  const both = await match([unit(283, 60000)], [unit(283, 60000)]);
  setOrbs(both.b, both.s, 8); setOrbs(both.b, both.foes[0], 8);
  await turn(both.b, both.s, both.foes[0], true); await turn(both.b, both.foes[0], both.s, true);
  ok("each side keeps its own", isOpen(both.b, both.s) && isOpen(both.b, both.foes[0]));
}

sec("[4] Moon");
{
  const { b, s, foes } = await match();
  setOrbs(b, s, 8);
  await turn(b, s, foes[2], true);
  setOrbs(b, s, 8);
  let mk = b.trace.length;
  await cast(b, s, M.MOON_ID, foes[0]);
  const r = ratios(hits(since(b, mk), s, foes[0]), ONE);
  ok("8 onibi: 150 down to 10%", r.join() === "150,130,110,90,70,50,30,10" && orbs(b, s) === 0, r.join());
  ok("Moon adds no scar", M.scarsOf(s, foes[0]) === 0);
  setOrbs(b, s, 5); setScars(s, foes[0], 2); mk = b.trace.length;
  await cast(b, s, M.MOON_ID, foes[0]);
  ok("2 scars: 5 meteors for 3 onibi, scars kept", hits(since(b, mk), s, foes[0]).length === 5 && orbs(b, s) === 2 && M.scarsOf(s, foes[0]) === 2);
  ok("payment at least 1", M.moonPayment(3, 4) === 1 && M.moonPayment(8, 0) === 8);
  foes[0].hp = 1; setOrbs(b, s, 3); mk = b.trace.length;
  await cast(b, s, M.MOON_ID, foes[0]);
  ok("defeat: 130 / 110% on the others", ratios(hits(since(b, mk), s, foes[1]), ONE).join() === "130,110");
  setOrbs(b, s, 0); mk = b.trace.length;
  await cast(b, s, M.MOON_ID, foes[1]);
  ok("0 onibi: basic attack", ratios(hits(since(b, mk), s, foes[1]), ONE).join() === "125");
}

sec("[5] Cast of 283_02");
{
  const { b, s, foes, allies } = await match();
  setOrbs(b, s, 4);
  for (const a of allies) b.timeline.get(a.id).pos = GOAL * 0.2;
  await cast(b, s, "283_02", foes[0]);
  ok("opens the illusion, +3 scars, 2 onibi, no bar", isOpen(b, s) && M.scarsOf(s, foes[0]) === 3 && orbs(b, s) === 2 && allies.every((a: any) => near(pos(b, a), GOAL * 0.2)));
  await cast(b, s, "283_02", foes[1]);
  ok("already open: +25% bar to every ally, 2 turns", allies.every((a: any) => near(pos(b, a), GOAL * 0.45)) && M.illusionOf(b, s).ownerTurnsLeft === 2);
  await turn(b, s, foes[2], false);
  const kept = isOpen(b, s);
  await turn(b, s, foes[2], false);
  ok("extended illusion lasts one more own turn", kept && !isOpen(b, s));
}

sec("[6] Assist");
{
  const { b, s, foes, allies } = await match();
  const run = async (actor: any, id: string, t: any, hit = true, type = "NORMAL") => {
    const mk = b.trace.length, real = b.rng.testHit;
    b.rng.testHit = () => hit;
    try { await cast(b, actor, id, t, type); } finally { b.rng.testHit = real; }
    return since(b, mk).filter((x: any) => x.t === "ASSIST" && x.actor === s.id).length;
  };
  setOrbs(b, s, 0);
  ok("no illusion: no assist", await run(allies[1], "202_01", foes[0]) === 0);
  await turn(b, s, foes[2], true);
  const before = M.scarsOf(s, foes[0]);
  ok("ally basic: assist with his basic (+1 scar)", await run(allies[1], "202_01", foes[0]) === 1 && M.scarsOf(s, foes[0]) === before + 1);
  ok("roll failed: none", await run(allies[1], "202_01", foes[0], false) === 0);
  ok("pseudo turn basic: none", await run(allies[1], "202_01", foes[0], true, "PSEUDO_TURN") === 0);
  ok("enemy basic: none", await run(foes[0], "203_01", allies[1]) === 0);
  ok("onibi-short skill = basic: assist", await run(allies[1], "202_03", foes[0]) === 1);
  s.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 3, [], 1);
  ok("stunned: none", await run(allies[1], "202_01", foes[0]) === 0);
}

sec("[7] AI");
{
  const { b, s, foes } = await match();
  const pick = () => M.KIT.ruleSkill!(b, s, (x: any) => Number(x?.cost ?? 0))!.skill.ir.id;
  setOrbs(b, s, 3); ok("outside, 3 onibi: Star", pick() === "283_03");
  setOrbs(b, s, 2); ok("outside, 2 onibi: basic (never 283_02)", pick() === "283_01");
  await turn(b, s, foes[2], true);
  setOrbs(b, s, 1); ok("illusion, 1 onibi: Moon", pick() === M.MOON_ID);
  setOrbs(b, s, 0); ok("illusion, 0 onibi: basic", pick() === "283_01");
  foes[1].hp = foes[1].maxHp * 0.5;
  ok("Star and Moon on the lowest HP ratio", sk(s, "283_03").pickTarget(b, s, foes).id === foes[1].id && sk(s, M.MOON_ID).pickTarget(b, s, foes).id === foes[1].id);
  ok("basic: KB rule below 30%", (foes[2].hp = foes[2].maxHp * 0.2, sk(s, "283_01").pickTarget(b, s, foes).id === foes[2].id));
}

sec("[8] Full battle");
{
  const { b, s } = await match([unit(283, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)], [unit(203, 60000), unit(205, 60000), unit(202, 60000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === s.id);
  ok("every decision hand-written, Moon used", dec.length > 0 && dec.every((x: any) => String(x.rule).startsWith("荒:")) && dec.some((x: any) => x.chosen === "天罚·月"), [...new Set(dec.map((x: any) => x.chosen))].join());
}

sec("[9] BASE mode");
{
  setSkillLevelMode("BASE");
  const { b, s, installed } = await match();
  ok("nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:283:turn:" + s.id));
  ok("hooks inert", M.KIT.damageHook!(sk(s, "283_03").ir) === null && M.KIT.ruleSkill!(b, s, () => 0) === null && M.KIT.target!(s, sk(s, "283_03").ir, []) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-29g: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
