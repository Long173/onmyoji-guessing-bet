// tests/betting-mechanics-30h.ts — pool kit 两面佛 258 Ryomen (betting-ryomen258.ts), MAX (betting) mode:
//   wiring + IR patches, one face per attack, Thunder / Wind ratios, wind states (turn-end indirect, no RES contest,
//   one Wind Assault per wind wave), Glaring Eyes (-16% DEF / ATK, 2 bearer turns, 8% push, 8% bar), KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30h.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const Y = await import(R + "compile/betting-ryomen258.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const ATK = 3000, DEF = 500;
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: ATK, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1000, spd: 50, ...extra });
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const RED = (extra: any = {}) => [unit(258, 60000, { def: DEF, ...extra }), unit(202, 30000), unit(203, 30000)];

/** Faces are forced per attack wave: the listed faces in order, then the last one again. */
function forceFaces(b: any, faces: string[]): void {
  const rng = b.rng, expect = rng.expect.bind(rng), testHit = rng.testHit.bind(rng);
  const queue = [...faces];
  let tag = "";
  rng.expect = (t: string) => { tag = t; return expect(t); };
  rng.testHit = (p: number) => {
    const drawn = testHit(p);
    if (tag !== "ryomen258:face") return drawn;
    tag = "";
    return (queue.length > 1 ? queue.shift() : queue[0]) === "THUNDER";
  };
}
async function match(red: any[], blue: any[], faces: string[] | null, seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30h" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = Y.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  if (faces) forceFaces(b, faces);
  return { b, r: b.teams[0].members.find((e: any) => Y.isRyomen(e)), installed, foes: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const near = (a: number, b: number, eps = 1) => Math.abs(a - b) < eps;
const hits = (tr: any[], src: any, dst: any, type?: string) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id && (!type || t.type === type)).map((t: any) => Number(t.final));
const afterDef = (v: number, def = 400) => v * 300 / (300 + def);
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos) / GOAL;
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p * GOAL; };
const st = (e: any, id: string) => e.statuses.filter((s: any) => s.def.id === id);
const seal = () => markDef({ id: "t30h:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS once", POOL_KITS.filter((k: any) => k === Y.KIT).length === 1);
  ok("coverage declares all three skills", ["258_01", "258_02", "258_03"].every(id => bettingKitSkillOf(id)?.module === "betting-ryomen258.ts"));
  const { b, r, installed } = await match(RED(), FOES3(), null);
  ok("installed once for Ryomen", installed.length === 1 && installed[0].entityId === r.id);
  const n = (b.bus as any).handlers.length;
  Y.KIT.install!(b, b.allEntities());
  ok("install idempotent", (b.bus as any).handlers.length === n);
  const ratios = (id: string) => sk(r, id).ir.damage.map((d: any) => d.ratioMax ?? d.ratio).join("/");
  ok("IR numbers 125/32/157 and 55/15/69, cost 3", ratios("258_01") === "125/32/157" && ratios("258_03") === "55/15/69" && sk(r, "258_03").ir.orb.cost === 3, ratios("258_01") + " " + ratios("258_03"));
}

sec("[1] Basic, Thunder: 125%, -16% DEF, push 8%");
{
  const { b, r, foes } = await match(RED({ efh: 100 }), FOES3(), ["THUNDER"]);
  setPos(b, foes[0], 0.5);
  let tr = await act(b, r, "258_01", foes[0]);
  let h = hits(tr, r, foes[0]);
  ok("one hit of 125%", h.length === 1 && near(h[0], afterDef(ATK * 1.25)), h.join(","));
  ok("DEF -16%, lands after the hit", near(foes[0].prop("def"), 400 * 0.84, 1e-6), String(foes[0].prop("def")));
  ok("lower-ATK enemy pushed 8%", near(pos(b, foes[0]), 0.42, 1e-6), String(pos(b, foes[0])));
  ok("no wind state, other foes untouched", !st(foes[0], Y.FURY_ID).length && !hits(tr, r, foes[1]).length);
  tr = await act(b, r, "258_01", foes[0]);
  h = hits(tr, r, foes[0]);
  ok("refresh keeps a single -16%", near(foes[0].prop("def"), 336, 1e-6) && st(foes[0], Y.THUNDER_EYE_ID).length === 1 && near(h[0], afterDef(ATK * 1.25, 336)), h.join(","));
  ok("2 of the bearer's turns", st(foes[0], Y.THUNDER_EYE_ID)[0].remaining === 2);
  await act(b, foes[0], "203_01", r, "NORMAL");
  ok("still up after 1 bearer turn", st(foes[0], Y.THUNDER_EYE_ID).length === 1);
  await act(b, foes[0], "203_01", r, "NORMAL");
  ok("gone after 2 bearer turns, DEF restored", !st(foes[0], Y.THUNDER_EYE_ID).length && near(foes[0].prop("def"), 400, 1e-6));
  const s = await match(RED(), FOES3({ atk: 5000 }), ["THUNDER"]);
  setPos(s.b, s.foes[0], 0.5);
  await act(s.b, s.r, "258_01", s.foes[0]);
  ok("higher-ATK enemy not pushed", near(pos(s.b, s.foes[0]), 0.5, 1e-6));
}

sec("[2] Basic, Wind: 32% + Wind Fury 157% at the target's turn end, bar gain");
{
  const { b, r, foes } = await match(RED(), FOES3({ efr: 1000000 }), ["WIND"]);
  setPos(b, foes[0], 0.5);
  let tr = await act(b, r, "258_01", foes[0]);
  const h = hits(tr, r, foes[0]);
  ok("one hit of 32%, no immediate indirect damage", h.length === 1 && near(h[0], afterDef(ATK * 0.32)), h.join(","));
  ok("effect RES does not stop Wind Fury", st(foes[0], Y.FURY_ID).length === 1);
  ok("effect RES stops Glaring Eyes", !st(foes[0], Y.WIND_EYE_ID).length);
  ok("Wind does not push", near(pos(b, foes[0]), 0.5, 1e-6));
  tr = await act(b, foes[0], "203_01", r);
  ok("no tick after a pseudo turn", !hits(tr, r, foes[0], "INDIRECT").length);
  setPos(b, r, 0.2);
  tr = await act(b, foes[0], "203_01", r, "NORMAL");
  const t = hits(tr, r, foes[0], "INDIRECT");
  ok("tick 157% indirect at the end of its turn", t.length === 1 && near(t[0], afterDef(ATK * 1.57)), t.join(","));
  ok("lower-DEF enemy: Ryomen +8% bar", near(pos(b, r), 0.28, 1e-6), String(pos(b, r)));
  ok("Wind Fury gone after the tick", !st(foes[0], Y.FURY_ID).length);
  const s = await match(RED({ efh: 100 }), FOES3({ def: 900 }), ["WIND"]);
  await act(s.b, s.r, "258_01", s.foes[0]);
  ok("Glaring Eyes: ATK -16%", near(s.foes[0].prop("atk"), 840, 1e-6), String(s.foes[0].prop("atk")));
  setPos(s.b, s.r, 0.2);
  tr = await act(s.b, s.foes[0], "203_01", s.r, "NORMAL");
  ok("higher-DEF enemy: tick but no bar gain", hits(tr, s.r, s.foes[0], "INDIRECT").length === 1 && near(pos(s.b, s.r), 0.2, 1e-6), String(pos(s.b, s.r)));
}

sec("[3] Ultimate: 3 waves, one face per wave");
{
  const { b, r, foes } = await match(RED({ efh: 100 }), FOES3(), ["THUNDER", "WIND", "WIND"]);
  setOrbs(b, r, 5);
  for (const f of foes) setPos(b, f, 0.5);
  let tr = await act(b, r, "258_03", foes[0]);
  const want = [afterDef(ATK * 0.55), afterDef(ATK * 0.15, 336), afterDef(ATK * 0.15, 336)];
  ok("each foe: 55%, then 15%, 15% on lowered DEF", foes.every((f: any) => { const h = hits(tr, r, f); return h.length === 3 && h.every((x, i) => near(x, want[i])); }), JSON.stringify(foes.map((f: any) => hits(tr, r, f))));
  ok("3 onibi paid", b.teams[0].orbs.current === 2, String(b.teams[0].orbs.current));
  ok("one Thunder wave: pushed 8%", foes.every((f: any) => near(pos(b, f), 0.42, 1e-6)));
  ok("two winds: two layers of Wind Assault", foes.every((f: any) => st(f, Y.ASSAULT_ID).length === 1 && st(f, Y.ASSAULT_ID)[0].stacks === 2));
  await act(b, r, "258_01", foes[0]);
  tr = await act(b, foes[0], "203_01", r, "NORMAL");
  const t = hits(tr, r, foes[0], "INDIRECT").sort((x, y) => x - y);
  ok("Wind Assault 2 x 69% and Wind Fury 157% all tick", t.length === 3 && near(t[0], afterDef(ATK * 0.69, 336)) && near(t[1], afterDef(ATK * 0.69, 336)) && near(t[2], afterDef(ATK * 1.57, 336)), t.join(","));
  const w = await match(RED(), FOES3({ efr: 1000000 }), ["WIND"]);
  setOrbs(w.b, w.r, 3);
  await act(w.b, w.r, "258_03", w.foes[0]);
  setPos(w.b, w.r, 0.2);
  tr = await act(w.b, w.foes[0], "203_01", w.r, "NORMAL");
  const three = hits(tr, w.r, w.foes[0], "INDIRECT");
  ok("three winds: 3 x 69% at the turn end", three.length === 3 && three.every(x => near(x, afterDef(ATK * 0.69))), three.join(","));
  ok("+8% bar per Wind Assault tick", near(pos(w.b, w.r), 0.44, 1e-6), String(pos(w.b, w.r)));
  ok("Wind Assault gone after the ticks", !st(w.foes[0], Y.ASSAULT_ID).length && st(w.foes[1], Y.ASSAULT_ID)[0].stacks === 3);
  tr = await act(w.b, w.foes[0], "203_01", w.r, "NORMAL");
  ok("no tick on the turn after", !hits(tr, w.r, w.foes[0], "INDIRECT").length);
  const s = await match(RED(), FOES3(), ["THUNDER"]);
  setOrbs(s.b, s.r, 3);
  setPos(s.b, s.foes[1], 0.5);
  await act(s.b, s.r, "258_03", s.foes[0]);
  ok("three Thunder waves: pushed 24%", near(pos(s.b, s.foes[1]), 0.26, 1e-6), String(pos(s.b, s.foes[1])));
  const f = await match(RED(), FOES3(), ["THUNDER"]);
  setOrbs(f.b, f.r, 0);
  tr = await act(f.b, f.r, "258_03", f.foes[0]);
  const h = hits(tr, f.r, f.foes[0]);
  ok("onibi-short: one basic attack only", h.length === 1 && near(h[0], afterDef(ATK * 1.25)) && !hits(tr, f.r, f.foes[1]).length, h.join(","));
}

sec("[4] Passive suppression and death");
{
  const { b, r, foes } = await match(RED({ efh: 100 }), FOES3(), ["THUNDER", "WIND"]);
  r.addStatus(seal(), foes[1].id, 1, 99, [], 1);
  setPos(b, foes[0], 0.5);
  await act(b, r, "258_01", foes[0]);
  ok("sealed: no DEF cut, no push", near(foes[0].prop("def"), 400, 1e-6) && near(pos(b, foes[0]), 0.5, 1e-6));
  await act(b, r, "258_01", foes[0]);
  setPos(b, r, 0.2);
  let tr = await act(b, foes[0], "203_01", r, "NORMAL");
  ok("sealed: Wind Fury still ticks, no bar gain", hits(tr, r, foes[0], "INDIRECT").length === 1 && near(pos(b, r), 0.2, 1e-6));
  const s = await match(RED(), FOES3(), ["WIND"]);
  await act(s.b, s.r, "258_01", s.foes[0]);
  s.r.hp = 0; s.r.hpZero = true;
  await s.b.resolveLethal(s.r, s.foes[1].id);
  tr = await act(s.b, s.foes[0], "203_01", s.b.teams[0].members[1], "NORMAL");
  ok("Wind Fury ticks after his death", s.r.dead === true && hits(tr, s.r, s.foes[0], "INDIRECT").length === 1);
}

sec("[5] Full battle, compiled KB AI");
{
  const { b, r } = await match([unit(258, 60000, { spd: 130, def: DEF, cri: 50 }), unit(202, 60000), unit(203, 60000)],
    [unit(203, 60000), unit(205, 60000), unit(202, 60000)], null, 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === r.id);
  ok("ultimate chosen by the KB rule", dec.some((x: any) => x.chosen === "神罪连击"), JSON.stringify(dec[0] ?? {}).slice(0, 260));
  const tgt = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === r.id && x.skill === "风雷两生");
  ok("basic target rule (<20% HP) compiled", tgt.some((x: any) => String(x.rule).includes("20%")), JSON.stringify(tgt[0] ?? {}).slice(0, 200));
  const faces = tr.filter((x: any) => x.t === "PASSIVE_PROC" && x.actor === r.id && x.face).map((x: any) => x.face);
  ok("both faces rolled", faces.includes("THUNDER") && faces.includes("WIND"), faces.join(","));
  ok("no compiled copies of the states", !tr.some((x: any) => x.t === "STATUS_APPLY" && /^258[2345]_1$/.test(String(x.status))));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, r, installed } = await match(RED(), FOES3(), null);
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:258:winds"));
  ok("BASE: hook inert, IR unpatched", Y.KIT.damageHook!(sk(r, "258_03").ir) === null && sk(r, "258_01").ir.damage[0].ratio === 100);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30h: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
