// tests/betting-mechanics-30c.ts — pool kit 闻人翊悬 553 Wenren Yixuan (betting-wenren-yixuan553.ts), MAX (betting) mode:
//   wiring + IR patches, both versions of both casts, Firecloth stacks (dealt / taken, ATK / DEF, bar), Deity Form entry,
//   the lethal save, passive suppression, compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30c.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const W = await import(R + "compile/betting-wenren-yixuan553.ts");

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
const FOES = () => [weak(203, 900000), weak(205, 800000), weak(202, 700000)];
const RED = (extra: any = {}) => [unit(553, 40000, extra), unit(202, 30000), unit(203, 30000)];
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30c" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = W.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, installed, w: b.teams[0].members.find((e: any) => W.isWenren(e)), foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
/** Casts in a pseudo turn and returns the trace rows of the cast. */
const cast = async (b: any, e: any, id: string, target: any): Promise<any[]> => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hits = (tr: any[], src: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id);
/** ATK % of each hit, from the damage breakdown. */
const ratios = (tr: any[], src: any, atk: number) => hits(tr, src).map((t: any) => Math.round(t.breakdown.base / atk * 100));
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const hit = async (b: any, src: any, dst: any, amount: number) => { await b.damage(src, dst, amount, "NORMAL", 1, null); await b.drainEvents(); };
const seal = () => markDef({ id: "t30c:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(W.KIT));
  ok("coverage declares all three skills", ["553_01", "553_02", "553_03"].every(id => bettingKitSkillOf(id)?.module === "betting-wenren-yixuan553.ts"));
  const { b, w, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === w.id);
  const n = b.bus.handlers.length;
  W.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: ultimate costs 3, passive has no compiled pull", sk(w, "553_03").ir.orb.cost === 3 && sk(w, "553_02").ir.timeline.length === 0);
}

sec("[1] Normal casts");
{
  const { b, w, foes } = await match(RED(), FOES());
  setOrbs(b, w, 0);
  const atk = w.prop("atk"), def = w.prop("def");
  let tr = await cast(b, w, "553_01", foes[1]);
  ok("basic: 2 hits on the target", hits(tr, w).length === 2 && hits(tr, w).every((t: any) => t.dst === foes[1].id));
  ok("basic: 50%, the second hit at +4% ATK", near(hits(tr, w)[0].breakdown.base, atk * 0.5) && near(hits(tr, w)[1].breakdown.base, atk * 0.52, 1e-3));
  ok("2 Firecloth: +8% ATK and DEF", W.clothOf(w) === 2 && near(w.prop("atk"), atk * 1.08) && near(w.prop("def"), def * 1.08));
  ok("no Deity Form", !W.inDeityForm(w) && !w.statuses.some((s: any) => s.def.id === "5536_1"));
  setOrbs(b, w, 3);
  setPos(b, w, GOAL * 0.1);
  tr = await cast(b, w, "553_03", foes[0]);
  ok("ultimate: 3 hits (all) + 1 random, 150% each", hits(tr, w).length === 4
    && hits(tr, w).every((t: any, i: number) => near(t.breakdown.base, atk * (1 + 0.04 * (2 + i)) * 1.5, 1e-2)));
  ok("ultimate: the first 3 hits cover every enemy", new Set(hits(tr, w).slice(0, 3).map((t: any) => t.dst)).size === 3);
  ok("6 Firecloth: 5 passed once => +20% bar", W.clothOf(w) === 6 && near(pos(b, w), GOAL * 0.3), String(pos(b, w) / GOAL));
  const picked = new Set<number>();
  for (let seed = 1; seed <= 12; seed++) {
    const r = await match(RED(), FOES(), seed);
    setOrbs(r.b, r.w, 3);
    const h = hits(await cast(r.b, r.w, "553_03", r.foes[0]), r.w);
    picked.add(r.foes.findIndex((f: any) => f.id === h[3].dst));
  }
  ok("the extra hit is random", picked.size === 3, [...picked].join(","));
}

sec("[2] Damage taken (L4), shields, allies");
{
  const { b, w, foes, allies } = await match(RED(), FOES());
  await hit(b, foes[0], w, 100);
  ok("damage taken => +1", W.clothOf(w) === 1);
  w.addShield({ value: 1e6, sourceId: w.id, dispellable: true, tag: "t30c" });
  await hit(b, foes[0], w, 100);
  ok("absorbed damage counts", W.clothOf(w) === 2);
  await hit(b, foes[0], allies[1], 100);
  await hit(b, allies[1], foes[0], 100);
  ok("other units' damage does not", W.clothOf(w) === 2);
  w.addStatus(seal(), foes[1].id, 1, 5, [], 1);
  await hit(b, foes[0], w, 100);
  ok("sealed by passive suppression", W.clothOf(w) === 2);
}

sec("[3] 25 Firecloth => Deity Form");
{
  const { b, w, foes } = await match(RED(), FOES());
  const atk = w.prop("atk");
  await W.gainCloth(b, w, 24);
  ok("24: no form", !W.inDeityForm(w) && W.clothOf(w) === 24);
  w.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 3, [], 1);
  w.hp = w.maxHp * 0.1;
  setPos(b, w, 0);
  await hit(b, w, foes[0], 100);
  ok("25: Deity Form, stun removed", W.inDeityForm(w) && !w.statuses.some((s: any) => s.def.id === "stun"));
  ok("recovers 80% of max HP", near(w.hp / w.maxHp, 0.9, 1e-6), String(w.hp / w.maxHp));
  ok("bar full", near(pos(b, w), GOAL));
  ok("+100% ATK", near(w.prop("atk"), atk * 2));
  setPos(b, w, 0);
  w.hp = w.maxHp * 0.1;
  await hit(b, foes[0], w, 1);
  ok("still 25 afterwards, no second entry", W.clothOf(w) === 25 && pos(b, w) === 0 && w.hp < w.maxHp * 0.1);
  setOrbs(b, w, 0);
  let tr = await cast(b, w, "553_01", foes[2]);
  ok("basic becomes 1 x 150%", JSON.stringify(ratios(tr, w, atk * 2)) === "[150]" && hits(tr, w)[0].dst === foes[2].id);
  setOrbs(b, w, 3);
  tr = await cast(b, w, "553_03", foes[0]);
  ok("ultimate: 2 x 90% all + 3 x 120% random", JSON.stringify(ratios(tr, w, atk * 2)) === "[90,90,90,90,90,90,120,120,120]", ratios(tr, w, atk * 2).join(","));
  for (let i = 0; i < 3; i++) await b.runPseudoTurn(w, "NORMAL", { skill: sk(w, "553_01"), target: foes[0] });
  ok("Deity Form does not expire", W.inDeityForm(w) && W.clothOf(w) === 25);
}

sec("[4] Lethal save (L5)");
{
  const { b, w, foes } = await match(RED(), FOES());
  await W.gainCloth(b, w, 3);
  w.hp = w.maxHp * 0.1;
  setPos(b, w, 0);
  await hit(b, foes[0], w, 1e9);
  ok("lethal hit ignored: HP 10% + 80% recovered", w.alive && !w.dead && near(w.hp / w.maxHp, 0.9, 1e-6), String(w.hp / w.maxHp));
  ok("25 Firecloth, Deity Form, bar full", W.clothOf(w) === 25 && W.inDeityForm(w) && near(pos(b, w), GOAL));
  await hit(b, foes[0], w, 1e9);
  ok("a second lethal hit kills", !w.alive);

  const r = await match(RED(), FOES());
  await W.gainCloth(r.b, r.w, 25);
  await hit(r.b, r.foes[0], r.w, 1e9);
  ok("already at 25: no save", !r.w.alive);

  const s = await match(RED(), FOES());
  await hit(s.b, s.foes[0], s.w, 1);   // guard raised
  s.w.addStatus(seal(), s.foes[1].id, 1, 5, [], 1);
  await hit(s.b, s.foes[0], s.w, 1e9);
  ok("passive suppressed: no save", !s.w.alive);
}

sec("[5] Full battle and AI (compiled KB row)");
{
  const { b, w } = await match([unit(553, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)], [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === w.id);
  ok("ultimate whenever 3 onibi, else basic", dec.length > 0 && dec.every((x: any) => x.chosen === (x.orbs >= 3 ? "焰力千钧" : "火拳")), dec.map((x: any) => x.orbs + ":" + x.chosen).slice(0, 6).join(" "));
  ok("reaches Deity Form", tr.some((x: any) => x.t === "STATE_SWITCH" && x.id === w.id));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, w, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:553:cloth:" + w.id) && !b.bus.hasHandler("betting:553:guard:" + w.id));
  ok("BASE: hook inert", W.KIT.damageHook!(sk(w, "553_03").ir) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30c: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
