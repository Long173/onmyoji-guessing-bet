// tests/betting-mechanics-31j.ts — pool kit 青蛙瓷器 250 Jikikaeru (betting-ceramic-frog250.ts), MAX (betting) mode:
//   wiring, 岭上开花 (one die = 1-6 attacks of 59%), 转运 (free casts when defeated, revive on a pair, HP, cooldown, seal,
//   revive block), AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31j.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-ceramic-frog250.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const FOE_IDS = [203, 205, 202, 203, 205];
const FOES = (n = 5) => FOE_IDS.slice(0, n).map(id => unit(id, 900000, { atk: 1, spd: 50 }));
const RED = () => [unit(250, 60000), unit(202, 30000), unit(203, 30000)];
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31j" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const m = b.teams[0].members.find((e: any) => M.isFrog(e)) ?? b.teams[0].members[0];
  return { b, m, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => { await b.runPseudoTurn(e, type, { skill: sk(e, id), target }); await b.drainEvents(); };
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const dmgOn = (tr: any[], src: number, dst: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst);
/** Forces the next dice; every other draw stays random. */
const loadDice = (b: any, dice: number[]) => {
  const queue = [...dice], int = b.rng.int.bind(b.rng);
  b.rng.int = (lo: number, hi: number) => (b.rng.pending?.startsWith("dice:") && queue.length ? (int(lo, hi), queue.shift()!) : int(lo, hi));
};
const kill = async (b: any, src: any, v: any) => { const mk = b.trace.length; await b.damage(src, v, 1e9, DamageType.TRUE, 1, null); await b.drainEvents(); return since(b, mk); };
const casts = (tr: any[], m: any) => tr.filter((t: any) => t.t === "SUBCAST" && t.actor === m.id && t.ref === "250_03");

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["250_01", "250_02", "250_03"].every(id => bettingKitSkillOf(id)?.module === "betting-ceramic-frog250.ts"));
  ok("compiled skill choice kept", bettingAiRuleOf(250) === null && !M.KIT.ruleSkill);
  const { b, m, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === m.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: 125% basic, 59% per attack, cost 1", sk(m, "250_01").ir.damage[0].ratioMax === 125 && sk(m, "250_03").ir.damage[0].ratioMax === M.FROG.hitRatio && sk(m, "250_03").ir.orb.cost === 1);
  ok("matching numbers", M.matchingNumbers([1, 2, 3, 4, 5]).length === 0 && M.matchingNumbers([2, 5, 2, 5, 1]).join() === "2,5" && M.matchingNumbers([3, 3, 3]).join() === "3");
}

sec("[1] 岭上开花");
{
  const { b, m, foes } = await match(RED(), FOES());
  const each = m.prop("atk") * 0.59 * 300 / (300 + foes[0].prop("def"));
  const seen = new Set<number>();
  let allRight = true, onlyTarget = true, paid = true;
  for (let i = 0; i < 80; i++) {
    setOrbs(b, m, 3);
    const mk = b.trace.length;
    await act(b, m, "250_03", foes[0]);
    const tr = since(b, mk), die = tr.find((t: any) => t.t === "PASSIVE_PROC" && t.die)?.die, hits = dmgOn(tr, m.id, foes[0].id);
    seen.add(die);
    allRight &&= hits.length === die && hits.every((t: any) => near(t.breakdown.final, each, 1));
    onlyTarget &&= foes.slice(1).every((f: any) => dmgOn(tr, m.id, f.id).length === 0);
    paid &&= b.teams[0].orbs.current === 2;
    foes[0].hp = foes[0].maxHp;
  }
  ok("die = number of attacks, 59% ATK each", allRight);
  ok("faces 1 to 6 all occur, nothing else", [...seen].sort().join() === "1,2,3,4,5,6", [...seen].sort().join());
  ok("only the target is hit, 1 onibi", onlyTarget && paid);
  setOrbs(b, m, 0);
  const mk = b.trace.length;
  await act(b, m, "250_03", foes[0]);
  const tr = since(b, mk);
  ok("onibi-short: one basic attack, no die", dmgOn(tr, m.id, foes[0].id).length === 1 && !tr.some((t: any) => t.die));
  loadDice(b, [6]);
  setOrbs(b, m, 3);
  foes[1].hp = 10;
  const mk2 = b.trace.length;
  await act(b, m, "250_03", foes[1]);
  ok("stops when the target falls", !foes[1].alive && dmgOn(since(b, mk2), m.id, foes[1].id).length === 1);
}

sec("[2] 转运: casts and revive");
{
  const { b, m, foes } = await match(RED(), FOES());
  setOrbs(b, m, 4);
  loadDice(b, [5, 2, 5, 2, 1]);
  const tr = await kill(b, foes[0], m);
  ok("one free cast per enemy", casts(tr, m).map((t: any) => t.target).join() === foes.map((f: any) => f.id).join() && b.teams[0].orbs.current === 4);
  ok("attacks per enemy = its die", foes.map((f: any) => dmgOn(tr, m.id, f.id).length).join() === "5,2,5,2,1", foes.map((f: any) => dmgOn(tr, m.id, f.id).length).join());
  ok("two pairs: revived with 10% x the lowest (20%)", m.alive && !m.dead && near(m.hp, m.maxHp * 0.2, 2), String(m.hp / m.maxHp));
  ok("cooldown = the highest (5)", M.luckCooldownOf(m) === 5);
  ok("back on the action bar", !!b.timeline.get(m.id));
  const tr2 = await kill(b, foes[0], m);
  ok("on cooldown: no cast, no revive", casts(tr2, m).length === 0 && m.dead);

  const n = await match(RED(), FOES());
  loadDice(n.b, [1, 2, 3, 4, 5]);
  const t3 = await kill(n.b, n.foes[0], n.m);
  ok("no pair: casts only, no cooldown", casts(t3, n.m).length === 5 && n.m.dead && M.luckCooldownOf(n.m) === 0);

  const s = await match(RED(), FOES(1));
  const t4 = await kill(s.b, s.foes[0], s.m);
  ok("one enemy: one die, no revive", casts(t4, s.m).length === 1 && s.m.dead);
}

sec("[3] 转运: cooldown, seal, revive block, last unit");
{
  const { b, m, foes } = await match(RED(), FOES());
  loadDice(b, [2, 2, 1, 3, 4]);
  await kill(b, foes[0], m);
  await act(b, m, "250_01", foes[0]);
  ok("a pseudo turn does not count", M.luckCooldownOf(m) === 2);
  await act(b, foes[0], "203_01", m, "NORMAL");
  ok("an enemy turn does not count", M.luckCooldownOf(m) === 2);
  await act(b, m, "250_01", foes[0], "NORMAL");
  const one = M.luckCooldownOf(m);
  await act(b, m, "250_01", foes[0], "NORMAL");
  ok("ready after 2 own turns", one === 1 && M.luckCooldownOf(m) === 0);
  loadDice(b, [6, 6, 6, 1, 2]);
  await kill(b, foes[0], m);
  ok("works again: 60% HP, cooldown 6", m.alive && near(m.hp, m.maxHp * 0.6, 2) && M.luckCooldownOf(m) === 6);

  const s = await match(RED(), FOES());
  s.m.addStatus(markDef({ id: "t31j:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook), s.foes[1].id, 1, 5, [], 1);
  loadDice(s.b, [2, 2, 2, 2, 2]);
  ok("sealed by passive suppression", casts(await kill(s.b, s.foes[0], s.m), s.m).length === 0 && s.m.dead);

  const r = await match(RED(), FOES());
  r.m.reviveBlocked = true;
  loadDice(r.b, [2, 2, 2, 2, 2]);
  ok("revive blocked: casts but no revive", casts(await kill(r.b, r.foes[0], r.m), r.m).length === 5 && r.m.dead);

  const l = await match([unit(250, 60000)], FOES());
  loadDice(l.b, [3, 3, 1, 2, 4]);
  await kill(l.b, l.foes[0], l.m);
  ok("last unit revived: the battle goes on", l.m.alive && !l.b.checkVictory() && l.b.winner === null, String(l.b.winner));
}

sec("[4] AI in real turns");
{
  const run = async (orbs: number, prep: (foes: any[]) => void) => {
    const r = await match([unit(250, 900000, { spd: 300 })], FOES(3), 3);
    setOrbs(r.b, r.m, orbs);
    prep(r.foes);
    const mk = r.b.trace.length;
    await r.b.runPseudoTurn(r.m, "NEW_TURN");
    const tr = since(r.b, mk).filter((t: any) => t.actor === r.m.id);
    return { chosen: tr.find((t: any) => t.t === "AI_DECISION")?.chosen, target: r.foes.findIndex((f: any) => f.id === tr.find((t: any) => t.t === "AI_TARGET")?.chosen) };
  };
  const hi = await run(1, f => { f[0].maxHp *= 2; f[0].hp = f[0].maxHp * 0.7; f[1].hp = f[1].maxHp * 0.5; f[2].hp = f[2].maxHp * 0.9; });
  ok("1 onibi => 岭上开花 on the highest HP ratio, not the highest HP", hi.chosen === "岭上开花" && hi.target === 2, JSON.stringify(hi));
  const low = await run(0, f => { f[1].hp = f[1].maxHp * 0.1; });
  ok("0 onibi => 出千 on the unit below 20% HP", low.chosen === "出千" && low.target === 1, JSON.stringify(low));
}

sec("[5] Full battles");
{
  let done = 0, procs = 0, revives = 0;
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
  for (const seed of seeds) {
    const { b, m } = await match([unit(250, 20000, { spd: 130 }), unit(202, 60000), unit(203, 60000)], FOE_IDS.map(id => unit(id, 40000)), seed, false);
    await b.run();
    const tr = b.trace as any[];
    if (b.winner === 0 || b.winner === 1) done++;
    if (casts(tr, m).length) procs++;
    if (tr.some((t: any) => t.t === "SELF_REVIVE" && t.id === m.id)) revives++;
  }
  ok("battles finish", done === seeds.length, String(done));
  ok("转运 casts, and revives in some battles", procs > 0 && revives > 0, JSON.stringify({ procs, revives }));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, m, foes, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:250:luck:" + m.id) && !b.bus.hasHandler("betting:250:cooldown:" + m.id));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(m, "250_03").ir) === null && M.KIT.target!(m, sk(m, "250_03").ir, foes) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31j: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
