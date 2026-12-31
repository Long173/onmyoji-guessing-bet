// tests/betting-mechanics-33j.ts — pool kit 平将门 592 Taira no Masakado (betting-masakado592.ts), MAX (betting) mode:
//   wiring + IR patches, stance at battle start, attack / defense stance rules, Futsunomitama and the time rift, 骄阳长明 (3 waves,
//   fixed damage from the total, kills), L5 stacks, passive suppression, unique effect, AI, straw doll chase, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-33j.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-masakado592.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 4000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds: [] as number[],
});
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t33j" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, installed, m: b.teams[0].members.find((e: any) => M.isMasakado(e)), foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const ATTACK = {}, GUARD = { def: 1000 };
const RED = (extra: any = {}) => [unit(592, 60000, extra), unit(200, 30000), unit(203, 30000)];
const FOES = (extra: any = {}) => [unit(203, 900000, { atk: 1, spd: 50, ...extra }), unit(205, 800000, { atk: 1, spd: 50, ...extra }), unit(200, 700000, { atk: 1, spd: 50, ...extra })];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const basicOf = (e: any) => e.skills.find((s: any) => /_01$/.test(s.ir?.id ?? ""));
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, skill: any, target: any, type = "NORMAL") => {
  const mark = b.trace.length;
  if (type === "NORMAL") b.turn++;
  await b.runPseudoTurn(e, type, { skill, target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const hits = (tr: any[], src: any, dst?: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && (!dst || t.dst === dst.id));
const pct = (t: any, m: any) => Math.round(t.breakdown.base / m.prop("atk") * 1000) / 10;
const wave = (tr: any[], m: any, v: any) => hits(tr, m, v).filter(t => t.type === "NORMAL").map(t => pct(t, m)).join();
const rifts = (tr: any[]) => tr.filter((t: any) => t.t === "TURN_TYPE" && t.type === "ACTION_ONLY").length;
const barOf = (b: any, e: any) => b.timeline.get(e.id).pos / GOAL;

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["592_01", "592_02", "592_03"].every(id => bettingKitSkillOf(id)?.module === "betting-masakado592.ts"));
  const { b, m, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === m.id);
  const n = b.bus.handlers.length, r = b.runPseudoTurn;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n && b.runPseudoTurn === r);
  ok("592_03: 3 onibi, no +3 onibi per cast", bettingCostOf(b, m, sk(m, "592_03")) === 3 && sk(m, "592_03").ir.orb.gain === 0);
}

sec("[1] Stance: initial ATK above 700% DEF, switch by 时隙轮转 (+50% bar)");
{
  const a = await match(RED(ATTACK), FOES()), g = await match(RED(GUARD), FOES()), e = await match(RED({ atk: 2800 }), FOES());
  ok("4000 / 400 => attack", M.stanceOf(a.m) === "ATTACK");
  ok("4000 / 1000 => defense", M.stanceOf(g.m) === "GUARD");
  ok("exactly 700% => defense", M.stanceOf(e.m) === "GUARD");
  setOrbs(a.b, a.m, 1);
  a.b.timeline.get(a.m.id).pos = 0;
  await act(a.b, a.m, sk(a.m, "592_02"), a.m);
  ok("cast: other stance, 1 onibi, +50% bar", M.stanceOf(a.m) === "GUARD" && a.b.teams[0].orbs.current === 0 && near(barOf(a.b, a.m), 0.5), String(barOf(a.b, a.m)));
}

sec("[2] 骄阳长明 in attack stance: 3 waves, +5% per enhancement (max 15%), fixed 18% of the total");
{
  const { b, m, foes } = await match(RED(ATTACK), FOES());
  foes[1].addShield({ value: 1e6, sourceId: foes[1].id });
  setOrbs(b, m, 8);
  const tr = await act(b, m, sk(m, "592_03"), foes[0], "NORMAL");
  ok("enhanced by the cast itself: 3 x 85% on everybody", foes.every(f => wave(tr, m, f) === "85,85,85"), foes.map(f => wave(tr, m, f)).join(" / "));
  const total = hits(tr, m).filter(t => t.type === "NORMAL").reduce((s, t) => s + t.applied + t.absorbed, 0);
  const fixed = hits(tr, m).filter(t => t.type === "FIXED");
  ok("one fixed hit on the target only: 18% of applied + absorbed", fixed.length === 1 && fixed[0].dst === foes[0].id && near(fixed[0].applied, total * 0.18, 1), `${fixed[0]?.applied} of ${total}`);
  ok("shielded damage counted", hits(tr, m, foes[1]).every(t => t.applied === 0 && t.absorbed > 0));
  ok("no kill: 3 onibi paid, nothing back", b.teams[0].orbs.current === 5);
  const out = await act(b, m, sk(m, "592_03"), foes[0], "ACTION_ONLY");
  ok("outside the own turn: no enhancement", M.enhancements(m) === 1 && wave(out, m, foes[0]) === "85,85,85");
}

sec("[3] Every 3 enhancements: a time rift (骄阳长明 for 1 onibi, controls / debuffs -1 turn after it)");
{
  const { b, m, foes } = await match(RED(ATTACK), FOES());
  const slow = markDef({ id: "t33j:slow", name: "slow", category: StatusCategory.DEBUFF_STATE, dispellable: true, removable: true, desc: "t" } as any, StatusBook);
  const glow = markDef({ id: "t33j:glow", name: "glow", category: StatusCategory.BUFF_STATE, dispellable: true, removable: true, desc: "t" } as any, StatusBook);
  setOrbs(b, m, 8);
  await act(b, m, sk(m, "592_03"), foes[0]);
  await act(b, m, sk(m, "592_03"), foes[0]);
  ok("2 enhancements: no rift yet", M.enhancements(m) === 2);
  m.addStatus(slow, foes[0].id, 1, 5); m.addStatus(slow, foes[1].id, 1, 2); m.addStatus(glow, m.id, 1, 5);
  setOrbs(b, m, 4);
  const turn = b.turn + 1;
  const tr = await act(b, m, sk(m, "592_03"), foes[0]);
  ok("3rd: exactly one rift, no turn counted", rifts(tr) === 1 && b.turn === turn);
  ok("in it 骄阳长明 for 1 onibi, 95% (cap), no enhancement", b.teams[0].orbs.current === 0 && wave(tr, m, foes[0]) === "95,95,95,95,95,95" && M.enhancements(m) === 3, b.teams[0].orbs.current + " " + wave(tr, m, foes[0]));
  const left = (d: any, src: any) => m.statuses.find((s: any) => s.def.id === d.id && s.sourceId === src.id)?.remaining ?? 0;
  // One real turn (GLOBAL statuses tick once) + 1 for the rift.
  ok("debuffs 5 => 3 and 2 => gone, buff 5 => 4", left(slow, foes[0]) === 3 && left(slow, foes[1]) === 0 && left(glow, m) === 4, `${left(slow, foes[0])} ${left(slow, foes[1])} ${left(glow, m)}`);
}
{
  const { b, m, foes } = await match(RED(ATTACK), FOES());
  for (let i = 0; i < 2; i++) M.enhance(b, m, "test");
  setOrbs(b, m, 3);
  const stun = StatusBook.get("stun") ?? [...StatusBook.values()].find((d: any) => d.preventsAction && !d.immuneTo);
  m.addStatus(stun, foes[0].id, 1, 1);
  M.enhance(b, m, "test");
  await act(b, foes[0], basicOf(foes[0]), foes[0], "ACTION_ONLY");
  ok("controlled: the rift is lost but shortens the control", !m.hasStatus(stun.id) && b.teams[0].orbs.current === 3);
}

sec("[4] Defense stance: recovery once per attack, 70% to the others, 1 enhancement per turn");
{
  const { b, m, foes, allies } = await match(RED({ def: 600 }), FOES());
  const want = Math.min(5 * 600, 0.7 * 4000);
  ok("amount capped at 70% of the initial ATK", near(M.guardHeal(m), want) && want === 2800);
  const small = await match(RED({ def: 500 }), FOES());
  ok("else 500% of the initial DEF", near(M.guardHeal(small.m), 2500));
  const low = async () => { allies.forEach(a => { a.hp = 10000; }); m.hp = 10000; };
  await low();
  let tr = await act(b, foes[0], basicOf(foes[0]), m);
  const rec = (t: any[], e: any) => t.filter(x => x.t === "RECOVER" && x.dst === e.id).map(x => Math.round(x.amount));
  ok("a basic: 2800 to Masakado, 1960 to each other ally, 1 enhancement", rec(tr, m).join() === "2800" && allies.slice(1).every(a => rec(tr, a).join() === "1960") && M.enhancements(m) === 1, JSON.stringify(allies.map(a => rec(tr, a))));
  await low();
  tr = await act(b, foes[2], basicOf(foes[2]), m, "PSEUDO_TURN");
  ok("same turn: recovers again, no second enhancement", rec(tr, m).length === 1 && M.enhancements(m) === 1, JSON.stringify(rec(tr, m)));
  await low();
  let mark = b.trace.length;
  await b.withinResolution({ id: "SKILL:x", type: "SKILL" }, async () => { for (let i = 0; i < 3; i++) await b.damage(foes[1], m, 10, "NORMAL"); });
  ok("3 hits of one attack: one recovery", rec(b.trace.slice(mark), m).length === 1);
  await low(); mark = b.trace.length;
  await dealDamage(b, { source: foes[1], target: m, base: 10, rate: 1, type: "CONDUCTION" });
  ok("conducted damage: Masakado only", rec(b.trace.slice(mark), m).length === 1 && rec(b.trace.slice(mark), allies[1]).length === 0);
  await low(); mark = b.trace.length;
  await dealDamage(b, { source: foes[1], target: m, base: 10, rate: 1, type: "TRUE", skillTag: "soul:x" });
  await dealDamage(b, { source: foes[1], target: m, base: 10, rate: 1, type: "INDIRECT" });
  await b.damage(foes[1], allies[1], 10, "NORMAL");
  ok("soul / indirect damage and attacks on others: nothing", rec(b.trace.slice(mark), m).length === 0);
  await act(b, foes[0], basicOf(foes[0]), m);
  setOrbs(b, m, 8);
  tr = await act(b, foes[0], basicOf(foes[0]), m);
  ok("3rd turn attacked: rift at the end of the enemy action", M.enhancements(m) === 3 && rifts(tr) === 1 && hits(tr, m, foes[0]).length === 4, `${M.enhancements(m)} ${rifts(tr)}`);
  ok("defense stance: no +5% per enhancement, no enhancement by the cast", wave(tr, m, foes[0]) === "80,80,80");
  await act(b, m, sk(m, "592_03"), foes[0]);
  ok("own turn cast in defense stance: no enhancement", M.enhancements(m) === 3);
}

sec("[5] Kills: +3 onibi and 1 enhancement per defeated enemy; L5: per defeated enemy -7% damage taken, +5% fixed (max 5)");
{
  const { b, m, foes } = await match(RED(GUARD), FOES());
  foes[1].hp = foes[2].hp = 100;
  setOrbs(b, m, 3);
  const tr = await act(b, m, sk(m, "592_03"), foes[0]);
  ok("2 kills in one cast: 6 onibi, 2 enhancements", foes[1].dead && foes[2].dead && b.teams[0].orbs.current === 6 && M.enhancements(m) === 2, b.teams[0].orbs.current + " " + M.enhancements(m));
  ok("2 stacks: -14% damage taken", M.fallen(m) === 2 && near(m.prop("dmgTakenD"), -0.14));
  const total = hits(tr, m).filter(t => t.type === "NORMAL").reduce((s, t) => s + t.applied + t.absorbed, 0);
  ok("the fixed hit already counts them: 28%", near(hits(tr, m).find(t => t.type === "FIXED")!.applied, total * 0.28, 1));
  const c = await match(RED(GUARD), FOES());
  await c.b.damage(c.allies[1], c.foes[2], 1e9, "NORMAL");
  ok("a kill by an ally counts for L5 only", M.fallen(c.m) === 1 && M.enhancements(c.m) === 0);
  await c.b.damage(c.foes[0], c.allies[1], 1e9, "NORMAL");
  ok("a fallen ally does not", M.fallen(c.m) === 1);
  for (let i = 0; i < 6; i++) { await c.b.revive(c.foes[2], 10); await c.b.damage(c.allies[2], c.foes[2], 1e9, "NORMAL"); }
  ok("cap 5", M.fallen(c.m) === 5 && near(c.m.prop("dmgTakenD"), -0.35));
}

sec("[6] Passive suppression, unique effect");
{
  const seal = markDef({ id: "t33j:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  const g = await match(RED(GUARD), FOES());
  g.m.addStatus(seal, g.foes[1].id, 1, 99, [], 1); g.m.hp = 1000;
  await act(g.b, g.foes[0], basicOf(g.foes[0]), g.m);
  ok("sealed: no recovery, no enhancement", g.m.hp <= 1000 && M.enhancements(g.m) === 0);
  const two = await match([unit(592, 60000), unit(592, 60000), unit(200, 30000)], [unit(592, 60000), ...FOES().slice(0, 2)]);
  const [a, z] = two.b.teams[0].members, e = two.b.teams[1].members[0];
  ok("first copy per side has a stance, the second none", M.stanceOf(a) === "ATTACK" && M.stanceOf(z) === null && M.stanceOf(e) === "ATTACK");
  setOrbs(two.b, z, 8);
  const tr = await act(two.b, z, sk(z, "592_03"), two.foes[1]);
  ok("second copy: plain 80%, no enhancement; 时隙轮转 gated", wave(tr, z, two.foes[1]) === "80,80,80" && M.enhancements(z) === 0 && M.KIT.gate!(two.b, z, sk(z, "592_02")) !== null && M.KIT.gate!(two.b, a, sk(a, "592_02")) === null);
  await act(two.b, a, sk(a, "592_03"), two.foes[1]);
  ok("counters are per unit", M.enhancements(a) === 1 && M.enhancements(e) === 0);
}

sec("[7] AI, straw doll chase");
{
  const { b, m, foes } = await match(RED(), FOES());
  const run = async (orbs: number) => { setOrbs(b, m, orbs); const k = b.trace.length; b.turn++; await b.runTurn(m, "NORMAL"); return (b.trace as any[]).slice(k); };
  const chosen = (tr: any[]) => tr.find(t => t.t === "AI_DECISION" && t.actor === m.id)?.chosen;
  let tr = await run(3);
  ok("3 onibi => 骄阳长明 on the highest HP", chosen(tr) === "骄阳长明" && tr.find(t => t.t === "AI_TARGET")?.chosen === foes[0].id);
  tr = await run(2);
  ok("short, not disarmed => basic", chosen(tr) === "凌空一击");
  const disarm = StatusBook.get("disarm")!;
  m.addStatus(disarm, foes[0].id, 1, 99);
  tr = await run(2);
  ok("short and disarmed => 时隙轮转", chosen(tr) === "时隙轮转" && M.stanceOf(m) === "GUARD");
  tr = await run(4);
  ok("disarmed with onibi => 骄阳长明", chosen(tr) === "骄阳长明");

  const d = await match([unit(592, 60000), unit(228, 60000), unit(203, 30000)], FOES());
  setOrbs(d.b, d.m, 8);
  await act(d.b, d.allies[1], sk(d.allies[1], "228_03"), d.foes[2]);
  const doll = d.b.teams[1].summons.find((s: any) => s.alive);
  const k = d.b.trace.length;
  d.b.turn++; await d.b.runTurn(d.m, "NORMAL");
  ok("a straw doll is chased", !!doll && (d.b.trace as any[]).slice(k).find(t => t.t === "AI_TARGET" && t.skill === "骄阳长明")?.chosen === doll.id);
}

sec("[8] Full battles");
for (const [seed, extra] of [[3, ATTACK], [4, GUARD], [5, GUARD]] as Array<[number, any]>) {
  const { b, m } = await match([unit(592, 14000, { spd: 130, cri: 50, ...extra }), unit(200, 14000), unit(203, 14000)], [unit(203, 14000), unit(205, 14000), unit(200, 14000)], seed, false);
  await b.run();
  const used = new Set((b.trace as any[]).filter(x => x.t === "AI_DECISION" && x.actor === m.id).map(x => x.chosen));
  ok(`seed ${seed}: battle ends, 骄阳长明 used, treasure enhanced`, b.winner !== null && used.has("骄阳长明") && M.enhancements(m) > 0, `winner ${b.winner}, ${M.enhancements(m)} enhancements, ${rifts(b.trace)} rifts`);
}

sec("[9] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, m, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && M.stanceOf(m) === null && !b.bus.handlers.some((h: any) => String(h.id).startsWith("betting:592:")));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(m, "592_03").ir) === null && M.KIT.ruleSkill!(b, m, () => 0) === null && M.KIT.cost!(b, m, sk(m, "592_03"), 3) === 3 && !(await M.KIT.afterCast!(b, m, sk(m, "592_02").ir, m)));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-33j: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
