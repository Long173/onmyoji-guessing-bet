// tests/betting-mechanics-28j.ts — pool kit 坂田银时 397 Gintoki Sakata (betting-gintoki397.ts), MAX (betting) mode:
//   wiring + IR patches, Sugar (gain, cap, stats), basic taunt, 3-hit skill with provoke / taunt, passive trigger (heal,
//   ATK, chase, bar, seal) and its conditions, forced basics hit him, AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-28j.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const G = await import(R + "compile/betting-gintoki397.ts");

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
const SURE = { efh: 1e6 }, NEVER = { efr: 1e9 };
const FOES = (x: any = {}) => [unit(203, 900000, { atk: 1, ...x }), unit(205, 900000, { atk: 1, ...x }), unit(202, 900000, { atk: 1, ...x })];
const RED = (x: any = {}) => [unit(397, 60000, x), unit(202, 60000), unit(203, 60000)];
async function match(red: any[] = RED(), blue: any[] = FOES(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t28j" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = G.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, installed, o: b.teams[0].members[0] as any, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, fn: () => Promise<unknown>) => {
  const mark = b.trace.length;
  await fn();
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const cast = (b: any, e: any, id: string, target: any) => act(b, () => b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target }));
const put = (b: any, id: string, v: any, src: any, turns = 1) => act(b, async () => { v.addStatus(bearerTurnControl(id), src.id, 1, turns, [], 1); });
const hits = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const baseOf = (t: any): number => Number(t.breakdown.atkPortion);
const has = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const chases = (tr: any[]) => tr.filter((t: any) => t.t === "SKILL_CAST" && t.skill === G.CHASE).length;
const debuff = (e: any, o: any) => e.addStatus(markDef({ id: "t28j:" + o.id, name: "t28j", category: StatusCategory.DEBUFF_STATE, desc: "test", ...o } as any, StatusBook), 999, 1, 9, [], 1);

sec("[0] Wiring");
{
  ok("kit in POOL_KITS", POOL_KITS.includes(G.KIT));
  ok("coverage declares the 3 skills", ["397_01", "397_02", "397_03"].every(id => bettingKitSkillOf(id)?.module === "betting-gintoki397.ts"));
  const { b, o, installed } = await match();
  ok("installed once", installed.length === 1 && installed[0].entityId === o.id);
  const n = b.bus.handlers.length;
  G.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: basic 125%, skill 72%, no compiled control or heal", sk(o, "397_01").ir.damage[0].ratioMax === 125 && sk(o, "397_03").ir.damage[0].ratioMax === 72
    && sk(o, "397_03").ir.controlRefs.length === 0 && sk(o, "397_02").ir.heal.length === 0);
}

sec("[1] Sugar");
{
  const { b, o } = await match();
  ok("6 Sugar at battle start, once", G.sugarOf(o) === 6 && !has(o, "3972_1"), String(G.sugarOf(o)));
  const seen = { atk: o.prop("atk"), def: o.prop("def"), efr: o.prop("efr"), efh: o.prop("efh") };
  G.setSugar(b, o, 0, "test");
  const atk0 = o.prop("atk"), def0 = o.prop("def"), efr0 = o.prop("efr"), efh0 = o.prop("efh");
  ok("6 stacks: +30% ATK / DEF, +60% RES, +30% hit", near(seen.atk, atk0 * 1.3, 1e-3) && near(seen.def, def0 * 1.3, 1e-3) && near(seen.efr - efr0, 0.6) && near(seen.efh - efh0, 0.3), JSON.stringify(seen));
  G.setSugar(b, o, 6, "test");
  await b.runTurn(o, "NORMAL");
  ok("+6 at his turn start", b.trace.some((t: any) => t.t === "STACKS" && t.reason === "回合开始" && t.stacks === 12));
  G.setSugar(b, o, 14, "test");
  await b.runTurn(o, "NORMAL");
  ok("capped at 15", b.trace.filter((t: any) => t.t === "STACKS" && t.reason === "回合开始").at(-1).stacks === 15);
  const two = await match([unit(397, 60000), unit(397, 60000), unit(203, 60000)]);
  ok("Effective Exclusively: only one of two gains Sugar", G.sugarOf(two.allies[0]) === 6 && G.sugarOf(two.allies[1]) === 0);
  two.allies[0].alive = false;
  const other = two.allies[1];
  G.setSugar(two.b, other, 0, "test");
  await two.b.runTurn(other, "NORMAL");
  ok("the other takes over when the first is gone", two.b.trace.some((t: any) => t.t === "STACKS" && t.id === other.id && t.stacks === 6));
}

sec("[2] Basic attack");
{
  const { b, o, foes } = await match(RED(SURE));
  G.setSugar(b, o, 0, "test");
  const atk = o.prop("atk");
  const tr = await cast(b, o, "397_01", foes[0]);
  ok("125% ATK, one hit", hits(tr, o, foes[0]).length === 1 && near(baseOf(hits(tr, o, foes[0])[0]), atk * 1.25, 1));
  const t = has(foes[0], "taunt");
  ok("taunt, 1 bearer turn", t?.remaining === 1 && t?.def.durationPolicy === "TARGET_TURN" && t?.sourceId === o.id);
  ok("no Sugar: no trigger", chases(tr) === 0 && G.atkStacksOf(o) === 0);
  let n = 0;
  const p = await match(RED());
  G.setSugar(p.b, p.o, 0, "test");
  for (let i = 0; i < 600; i++) {
    await cast(p.b, p.o, "397_01", p.foes[0]);
    const s = has(p.foes[0], "taunt");
    if (s) { n++; p.foes[0].expireStatus(s); }
    p.foes[0].hp = p.foes[0].maxHp;
  }
  ok("about 20% base chance", n / 600 > 0.15 && n / 600 < 0.25, (n / 600).toFixed(3));
}

sec("[3] Silver Soul");
{
  const { b, o, foes } = await match(RED(SURE));
  G.setSugar(b, o, 0, "test");
  setOrbs(b, o, 3);
  const atk = o.prop("atk");
  const tr = await cast(b, o, "397_03", foes[1]);
  ok("3 hits of 72% on every enemy, 3 onibi", foes.every((f: any) => hits(tr, o, f).length === 3 && hits(tr, o, f).every((h: any) => near(baseOf(h), atk * 0.72, 1))) && b.teams[0].orbs.current === 0);
  ok("selected target provoked, the others taunted", !!has(foes[1], "provoke") && !has(foes[1], "taunt") && [0, 2].every(i => !!has(foes[i], "taunt") && !has(foes[i], "provoke")));
  const r = await match(RED(), FOES(NEVER));
  setOrbs(r.b, r.o, 3);
  const t2 = await cast(r.b, r.o, "397_03", r.foes[0]);
  ok("resisted: no control, no trigger", r.foes.every((f: any) => !has(f, "taunt") && !has(f, "provoke")) && chases(t2) === 0 && G.sugarOf(r.o) === 6);
  let n = 0, total = 0;
  const p = await match(RED());
  G.setSugar(p.b, p.o, 0, "test");
  for (let i = 0; i < 200; i++) {
    setOrbs(p.b, p.o, 3);
    await cast(p.b, p.o, "397_03", p.foes[0]);
    for (const f of p.foes) { total++; for (const id of ["taunt", "provoke"]) { const s = has(f, id); if (s) { n++; f.expireStatus(s); } } f.hp = f.maxHp; }
  }
  const want = 1 - 0.82 ** 3;
  ok("18% per hit (3 rolls)", Math.abs(n / total - want) < 0.06, (n / total).toFixed(3) + " want " + want.toFixed(3));
  setOrbs(p.b, p.o, 0);
  const fb = await cast(p.b, p.o, "397_03", p.foes[0]);
  ok("onibi-short: falls back to one basic hit", hits(fb, p.o, p.foes[0]).length === 1 && hits(fb, p.o, p.foes[1]).length === 0);
}

sec("[4] Passive trigger");
{
  const { b, o, foes, allies } = await match(RED(SURE));
  o.hp = 1000;
  const heal = o.prop("atk");
  const bar = b.timeline.get(o.id).pos;
  G.setSugar(b, o, 0, "test"); const atk0 = o.prop("atk");
  G.setSugar(b, o, 6, "test");
  let tr = await put(b, "taunt", foes[0], allies[1]);
  ok("an ally's taunt triggers: 1 Sugar, 1 ATK stack", G.sugarOf(o) === 5 && G.atkStacksOf(o) === 1);
  ok("heals 150% ATK (1 Sugar already absorbed)", near(o.hp - 1000, atk0 * 1.25 * 1.5, 1), String(o.hp - 1000) + " of " + heal);
  ok("+7% ATK for good", near(o.prop("atk"), atk0 * 1.32, 1e-2), (o.prop("atk") / atk0).toFixed(4));
  const h = hits(tr, o, foes[0]);
  ok("chase 198% ATK", chases(tr) === 1 && h.length === 1 && near(baseOf(h[0]), atk0 * 1.32 * 1.98, 1));
  const now = b.timeline.get(o.id).pos;
  const shift = tr.find((t: any) => t.t === "TIMELINE_SHIFT" && t.id === o.id);
  ok("+5% action bar", now > bar && shift?.percent === 0.05);
  const s = has(foes[0], G.SEAL_ID);
  ok("souls sealed, 1 bearer turn", s?.remaining === 1 && s?.def.suppressSoul === true && s?.def.durationPolicy === "TARGET_TURN");
  tr = await put(b, "taunt", foes[0], allies[1]);
  ok("refreshing the taunt: no trigger", chases(tr) === 0);
  tr = await put(b, "taunt", foes[0], allies[2]);
  ok("second taunt source on a taunted enemy: no trigger", chases(tr) === 0);
  tr = await put(b, "provoke", foes[0], allies[1]);
  ok("provoke on a taunted enemy triggers", chases(tr) === 1 && G.sugarOf(o) === 4);
  tr = await put(b, "stun", foes[1], allies[1]);
  ok("other controls do not", chases(tr) === 0);
  tr = await put(b, "taunt", allies[1], foes[0]);
  ok("a taunted ally does not", chases(tr) === 0);

  G.setSugar(b, o, 1, "test");
  setOrbs(b, o, 3);
  for (const f of foes) for (const st of [...f.statuses]) f.expireStatus(st);
  tr = await cast(b, o, "397_03", foes[0]);
  ok("3 enemies controlled with 1 Sugar: 1 chase", chases(tr) === 1 && G.sugarOf(o) === 0, String(chases(tr)));
  for (const f of foes) for (const st of [...f.statuses]) f.expireStatus(st);
  G.setSugar(b, o, 6, "test"); setOrbs(b, o, 3);
  tr = await cast(b, o, "397_03", foes[0]);
  ok("3 enemies controlled: 3 chases, one each", chases(tr) === 3 && foes.every((f: any) => hits(tr, o, f).length === 4) && G.sugarOf(o) === 3);
  for (let i = 0; i < 20; i++) {
    G.setSugar(b, o, 6, "test"); foes[0].hp = foes[0].maxHp;
    for (const st of [...foes[0].statuses]) foes[0].expireStatus(st);
    await put(b, "taunt", foes[0], allies[1]);
  }
  ok("+7% ATK capped at 15 stacks", G.atkStacksOf(o) === 15);
}
{
  const { b, o, foes, allies } = await match(RED(SURE));
  const st = debuff(o, { id: "stop", preventsAction: true });
  let tr = await put(b, "taunt", foes[0], allies[1]);
  ok("he is controlled: no trigger", chases(tr) === 0 && G.sugarOf(o) === 6);
  o.expireStatus(st);
  const t = o.addStatus(bearerTurnControl("silence"), foes[0].id, 1, 1, [], 1);
  tr = await put(b, "taunt", foes[1], allies[1]);
  ok("silenced (a control effect): no trigger", chases(tr) === 0);
  o.expireStatus(t);
  debuff(o, { id: "seal", suppressPassive: true });
  tr = await put(b, "taunt", foes[2], allies[1]);
  ok("passive suppressed: no trigger", chases(tr) === 0 && G.sugarOf(o) === 6);
}

sec("[5] Forced basic attack hits him");
{
  const { b, o, foes, allies } = await match([unit(202, 60000), unit(397, 60000, SURE), unit(203, 60000)]);
  const g = allies[1];
  allies[0].hp = allies[0].maxHp * 0.1;
  await put(b, "taunt", foes[0], g);
  let tr = await act(b, () => b.runTurn(foes[0], "NORMAL"));
  ok("taunted by him: basic on him", hits(tr, foes[0], g).length > 0 && hits(tr, foes[0], o).length === 0);
  ok("taunt gone after the victim's turn", !has(foes[0], "taunt"));
  tr = await act(b, () => b.runTurn(foes[0], "NORMAL"));
  ok("not taunted: free choice", hits(tr, foes[0], g).length === 0);
}

sec("[6] AI and full battle");
{
  const { b, o } = await match([unit(397, 60000, { spd: 130, efh: 100 }), unit(202, 60000), unit(203, 60000)], [unit(203, 90000), unit(205, 90000), unit(202, 90000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, "winner " + b.winner + ", turns " + b.turn);
  const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === o.id);
  ok("AI picks Silver Soul", dec.some((t: any) => t.chosen === "银白之魂"), JSON.stringify(dec[0] ?? {}).slice(0, 240));
  const tgt = tr.filter((t: any) => t.t === "AI_TARGET" && t.actor === o.id && t.skill === "洞爷湖斩击");
  ok("basic target rule compiled", tgt.every((t: any) => t.applied && String(t.rule).includes("20%")), tgt.length + " rows");
  ok("chases happen", chases(tr) > 0, String(chases(tr)));
}
{
  const { o, foes, b } = await match();
  foes[2].hp = foes[2].maxHp * 0.1;
  ok("basic: enemy below 20% HP first", sk(o, "397_01").pickTarget(b, o, foes).id === foes[2].id);
}

sec("[7] BASE mode: nothing");
{
  setSkillLevelMode("BASE");
  const { b, o, foes, installed } = await match();
  ok("nothing installed, no Sugar", installed.length === 0 && !b.bus.handlers.some((h: any) => String(h.id).startsWith("betting:397")) && G.sugarOf(o) === 0);
  ok("hooks inert", G.KIT.damageHook!(sk(o, "397_03").ir) === null && await G.KIT.afterCast!(b, o, sk(o, "397_01").ir, foes[0]) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-28j: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
