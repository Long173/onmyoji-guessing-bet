// tests/betting-mechanics-31k.ts — pool kit 九命猫 207 Kyuumei Neko (betting-kyuumeineko207.ts), MAX (betting) mode:
//   crit stacks, revive at 4, free Retaliation, revenge mark (turn-start cast, 100 DEF ignored), AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31k.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-kyuumeineko207.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) pass++; else fail++; console.log((c ? "  PASS " : "  FAIL ") + n + (x ? "  " + x : "")); };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const FOES = (extra: any = {}) => [203, 205, 202].map((id, i) => unit(id, 900000 - i * 100000, { atk: 1, spd: 50, ...extra }));
const RED = (extra: any = {}) => [unit(207, 40000, { efh: 10000, ...extra }), unit(202, 30000), unit(203, 30000)];
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const { battle: b }: any = await assembleGuessingMatch({ _meta: { title: "t31k" }, red, blue } as any, { seed, traceLevel: "FULL" });
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, installed, c: b.teams[0].members.find((e: any) => M.isKyuumei(e)), foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const orbs = (b: any, e: any) => b.teams[e.teamId].orbs.current;
const cast = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target }); await b.drainEvents(); };
const turn = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "NORMAL", { skill: sk(e, id), target }); await b.drainEvents(); };
const kill = async (b: any, src: any, dst: any) => { await b.damage(src, dst, 1e9, DamageType.TRUE); await b.drainEvents(); };
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;
const hits = (b: any, mark: number, src: any, dst: any = null) => (b.trace as any[]).slice(mark).filter(t => t.t === "DAMAGE" && t.src === src.id && (!dst || t.dst === dst.id));
const revenge = (v: any) => v.statuses.find((s: any) => s.def.id === M.REVENGE_ID);
const stackUp = async (b: any, c: any, foe: any) => { setOrbs(b, c, 4); await cast(b, c, "207_03", foe); await cast(b, c, "207_03", foe); };
const CRIT = { cri: 100 };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["207_01", "207_02", "207_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kyuumeineko207.ts"));
  const { b, c, installed, foes } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === c.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  setOrbs(b, c, 2);
  let mk = b.trace.length;
  await cast(b, c, "207_01", foes[0]);
  const claw = hits(b, mk, c, foes[0]);
  mk = b.trace.length;
  await cast(b, c, "207_03", foes[0]);
  const ret = hits(b, mk, c, foes[0]);
  const at = (r: number) => c.prop("atk") * r * 300 / (300 + foes[0].prop("def"));
  ok("Claw: 1 hit of 125%", claw.length === 1 && near(claw[0].final, at(1.25), 1), String(claw[0]?.final));
  ok("Retaliation: 3 hits of 89%, 2 onibi", ret.length === 3 && ret.every((h: any) => near(h.final, at(0.89), 1)) && orbs(b, c) === 0, ret.map((h: any) => h.final).join(","));
}

sec("[1] Crit stacks");
{
  const { b, c, foes } = await match(RED(CRIT), FOES());
  await cast(b, c, "207_01", foes[0]);
  ok("1 crit => 1 stack", M.livesOf(c) === 1);
  await stackUp(b, c, foes[0]);
  ok("7 crits => capped at 4", M.livesOf(c) === 4, String(M.livesOf(c)));
  const r = await match(RED(), FOES());
  await cast(r.b, r.c, "207_01", r.foes[0]);
  ok("no crit => no stack", M.livesOf(r.c) === 0);
  const s = await match(RED(CRIT), FOES());
  const seal = markDef({ id: "t31k:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "t31k seal" } as any, StatusBook);
  await stackUp(s.b, s.c, s.foes[0]);
  s.c.addStatus(seal, s.foes[1].id, 1, 5, [], 1);
  await kill(s.b, s.foes[0], s.c);
  ok("sealed passive: no revive, no mark", !s.c.alive && !revenge(s.foes[0]));
}

sec("[2] Revive at 4 stacks");
{
  const { b, c, foes } = await match(RED(CRIT), FOES());
  await stackUp(b, c, foes[0]);
  const o = orbs(b, c), mk = b.trace.length;
  await kill(b, foes[1], c);
  // kernel revive: back at 1 HP, then the 20% recovery
  ok("revived with 20% of max HP", c.alive && !c.dead && near(c.hp, c.maxHp * 0.2 + 1), c.hp + " / " + c.maxHp);
  const h = hits(b, mk, c);
  ok("free Retaliation on one enemy", h.length === 3 && new Set(h.map((t: any) => t.dst)).size === 1 && orbs(b, c) === o, h.map((t: any) => t.dst).join(","));
  ok("4 stacks used, 3 gained by the crits of that cast", M.livesOf(c) === 3, String(M.livesOf(c)));
  ok("damage source marked, nobody else", !!revenge(foes[1]) && !revenge(foes[0]) && !revenge(foes[2]));
  ok("back on the action bar", !!b.timeline.get(c.id));
  await kill(b, foes[1], c);
  ok("defeated with 3 stacks: stays defeated, stacks gone", !c.alive && c.dead && M.livesOf(c) === 0);
  const seen = new Set<number>();
  for (let seed = 1; seed <= 12; seed++) {
    const r = await match(RED(CRIT), FOES(), seed);
    await stackUp(r.b, r.c, r.foes[0]);
    const m2 = r.b.trace.length;
    await kill(r.b, r.foes[0], r.c);
    seen.add(hits(r.b, m2, r.c)[0]?.dst);
  }
  ok("random enemy", seen.size > 1, [...seen].join(","));
}

sec("[3] Revenge mark");
{
  const { b, c, foes, allies } = await match(RED(), FOES());
  await kill(b, foes[0], c);
  ok("defeated without stacks: marked anyway", !c.alive && !!revenge(foes[0]));
  let mk = b.trace.length;
  await turn(b, foes[0], "203_01", allies[1]);
  ok("defeated Kyuumei Neko does not cast", hits(b, mk, c).length === 0);
  await b.revive(c, 5000);
  setOrbs(b, c, 0);
  mk = b.trace.length;
  await turn(b, foes[0], "203_01", allies[1]);
  const h = hits(b, mk, c, foes[0]);
  const def = foes[0].prop("def"), want = c.prop("atk") * 0.89 * 300 / (300 + def - 100);
  ok("bearer's turn start: free Retaliation, 100 DEF ignored", h.length === 3 && h.every((t: any) => near(t.final, want, 1)), h.map((t: any) => t.final).join(",") + " want " + want);
  ok("the mark stays and acts again", !!revenge(foes[0]));
  mk = b.trace.length;
  await turn(b, foes[0], "203_01", allies[1]);
  ok("next turn: again", hits(b, mk, c, foes[0]).length === 3);
  mk = b.trace.length;
  await turn(b, foes[1], "205_01", allies[1]);
  ok("unmarked enemy: nothing", hits(b, mk, c).length === 0);
  mk = b.trace.length;
  await cast(b, foes[0], "203_01", allies[1]);
  ok("pseudo turn of the bearer: nothing", hits(b, mk, c).length === 0);
  mk = b.trace.length;
  await cast(b, c, "207_03", foes[0]);
  const fb = hits(b, mk, c, foes[0]);
  ok("onibi-short fallback Claw does not ignore DEF", fb.length === 1 && near(fb[0].final, c.prop("atk") * 1.25 * 300 / (300 + def), 1), String(fb[0]?.final));
  const stun = markDef({ id: "t31k:stun", name: "眩晕", category: StatusCategory.DEBUFF_STATE, preventsAction: true, desc: "t31k stun" } as any, StatusBook);
  c.addStatus(stun, foes[1].id, 1, 5, [], 1);
  mk = b.trace.length;
  await turn(b, foes[0], "203_01", allies[1]);
  ok("unable to act: no cast", hits(b, mk, c).length === 0);
  await kill(b, allies[1], foes[0]);
  ok("mark gone with its bearer", !revenge(foes[0]));
  const r = await match(RED({ efh: 0 }), FOES({ efr: 1e9 }));
  await kill(r.b, r.foes[0], r.c);
  ok("effect RES resists the mark", !revenge(r.foes[0]));
  const a = await match(RED(), FOES());
  await kill(a.b, a.allies[1], a.c);
  ok("ally damage source not marked", !revenge(a.allies[1]));
}

sec("[4] AI");
{
  const { b, c, foes } = await match(RED(), FOES());
  const seen = new Set<number>();
  for (let i = 0; i < 40; i++) seen.add(M.KIT.target!(c, sk(c, "207_03").ir, foes)!.target.id);
  ok("Retaliation: random enemy", seen.size === 3);
  ok("Claw: KB rule kept", M.KIT.target!(c, sk(c, "207_01").ir, foes) === null);
  foes[1].hp = foes[1].maxHp * 0.2;
  ok("Claw: unit below 30% HP first", sk(c, "207_01").pickTarget(b, c, foes)?.id === foes[1].id);
}

sec("[5] Full battle");
{
  let revives = 0, marks = 0, finished = 0;
  const chosen = new Set<string>(), rules = new Set<string>();
  for (let seed = 1; seed <= 6; seed++) {
    const { b, c } = await match([unit(207, 12000, { spd: 130, cri: 100 }), unit(202, 40000), unit(203, 40000)], [unit(203, 60000, { atk: 6000 }), unit(205, 60000, { atk: 6000 }), unit(202, 60000)], seed, false);
    await b.run();
    if (b.winner !== undefined && b.winner !== null) finished++;
    for (const t of b.trace as any[]) {
      if (t.t === "SELF_REVIVE" && t.id === c.id) revives++;
      if (t.t === "STATUS_APPLY" && t.status === M.REVENGE_ID) marks++;
      if (t.t === "AI_DECISION" && t.actor === c.id) chosen.add(t.chosen);
      if (t.t === "AI_TARGET" && t.actor === c.id && t.skill === "报复") rules.add(t.rule);
    }
  }
  ok("battles finish", finished === 6, String(finished));
  ok("revives and marks happen", revives > 0 && marks > 0, revives + " / " + marks);
  ok("AI casts Retaliation on the duel-note rule", chosen.has("报复") && [...rules].every(r => r.includes("技能目标随机")), [...chosen].join(",") + " | " + [...rules].join(","));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, c, installed, foes } = await match(RED(), FOES());
  ok("nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:207:death") && !b.bus.hasHandler("betting:207:crit:" + c.id));
  ok("target hook inert", M.KIT.target!(c, sk(c, "207_03").ir, foes) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31k: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
