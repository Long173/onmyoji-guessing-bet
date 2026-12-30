// tests/betting-mechanics-30t.ts — pool kit 奴良陆生 294 Nura Rikuo (betting-nura-rikuo294.ts), MAX (betting) mode:
//   wiring + IR patches, Fear (+75% per stack, max 4, own timer per stack), 镜花水月 (35% Fear + counter when hit / resisting,
//   once per attack), Challenge of the basic attack, 百鬼夜行 (Fear before the hit), AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30t.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, applyContested } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-nura-rikuo294.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const RED = (extra: any = {}) => [unit(294, 900000, extra), unit(202, 300000), unit(203, 300000), unit(205, 300000)];
const FOES = (extra: any = {}) => [unit(203, 900000, { atk: 100, ...extra }), unit(205, 800000, { atk: 100 }), unit(202, 700000, { atk: 100 })];
/** `odds` forces the kit's own rolls by tag (default: every kit roll fails); other rolls stay seeded. */
async function match(red: any[], blue: any[], seed = 1, force = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30t" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const odds: Record<string, boolean> = {}, rolls: Array<{ tag: string; p: number }> = [];
  if (force) {
    let tag = "";
    const expect = b.rng.expect.bind(b.rng), testHit = b.rng.testHit.bind(b.rng);
    b.rng.expect = (t: string) => { tag = t; return expect(t); };
    b.rng.testHit = (p: number) => {
      const v = testHit(p), t = tag;
      tag = "";
      if (!t.startsWith("rikuo294")) return v;
      rolls.push({ tag: t, p });
      return odds[t] ?? false;
    };
  }
  const installed = M.KIT.install!(b, b.allEntities());
  if (force) await b.runStartup();
  const r = b.teams[0].members.find((e: any) => M.isRikuo(e));
  return { b, r, installed, odds, rolls, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return since(b, mark);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const sumOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id).reduce((s: number, t: any) => s + Number(t.final ?? 0), 0);
const count = (tr: any[], t: string, actor: any) => tr.filter((x: any) => x.t === t && x.actor === actor.id).length;
const fearStatus = (r: any) => r.statuses.find((s: any) => s.def.id === M.FEAR_ID);
const stun = (e: any, src: any) => e.addStatus(bearerTurnControl("stun"), src.id, 1, 1, [], 1);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["294_01", "294_02", "294_03"].every(id => bettingKitSkillOf(id)?.module === "betting-nura-rikuo294.ts"));
  const { b, r, installed } = await match(RED(), FOES());
  ok("installed once for Rikuo", installed.length === 1 && installed[0].entityId === r.id);
  const n = (b.bus as any).handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", (b.bus as any).handlers.length === n);
  ok("IR: 294_01 92%, 294_03 150% / 3 onibi", sk(r, "294_01").ir.damage[0].ratioMax === 92 && sk(r, "294_03").ir.damage[0].ratioMax === 150 && sk(r, "294_03").ir.orb.cost === 3);
  ok("IR: compiled counter and Fear slots off", sk(r, "294_02").ir.counter === null && sk(r, "294_03").ir.statusRefConditionOnly?.includes(0));
}

sec("[1] 百鬼夜行: Fear first, 150%; Fear +75% per stack, cap 4");
{
  const { b, r, foes } = await match(RED(), FOES());
  const basic = sumOn(await act(b, r, "294_01", foes[0]), r, foes[0]);
  const per100 = basic / 0.92;
  setOrbs(b, r, 8);
  const ult = sumOn(await act(b, r, "294_03", foes[0]), r, foes[0]);
  ok("ult = 150% x 1.75 (its own Fear counts)", near(ult / per100, 1.5 * 1.75, 2e-3), (ult / per100).toFixed(4));
  ok("1 stack, onibi paid", M.fearOf(r) === 1 && b.teams[0].orbs.current === 5);
  for (let n = 2; n <= 5; n++) M.gainFear(b, r, "test");
  ok("cap 4", M.fearOf(r) === 4);
  const four = sumOn(await act(b, r, "294_01", foes[0]), r, foes[0]);
  ok("4 stacks: +300%", near(four / basic, 4, 4e-3), (four / basic).toFixed(4));
  const r2 = await match(RED(), FOES());
  setOrbs(r2.b, r2.r, 0);
  const tr = await act(r2.b, r2.r, "294_03", r2.foes[0]);
  ok("onibi-short: basic attack, no Fear", M.fearOf(r2.r) === 0 && near(sumOn(tr, r2.r, r2.foes[0]), basic, 1));
}

sec("[2] Fear: every stack has its own 4 turns");
{
  const { b, r, foes } = await match(RED(), FOES());
  const turn = () => act(b, r, "294_01", foes[0], "NORMAL");
  M.gainFear(b, r, "test");
  await turn(); await turn();
  M.gainFear(b, r, "test");
  await act(b, foes[0], "203_01", foes[1], "NORMAL").catch(() => null);
  await act(b, r, "294_01", foes[0]);
  ok("2 stacks after 2 own turns; others' and pseudo turns do not count", M.fearOf(r) === 2 && fearStatus(r).remaining === 4, JSON.stringify({ n: M.fearOf(r), rem: fearStatus(r)?.remaining }));
  await turn();
  ok("3rd turn: still 2", M.fearOf(r) === 2);
  await turn();
  ok("4th turn: the first stack is gone", M.fearOf(r) === 1 && near(r.prop("dmgDealtB"), 0.75), String(r.prop("dmgDealtB")));
  await turn();
  ok("5th turn: 1 left", M.fearOf(r) === 1);
  await turn();
  ok("6th turn: none left, bonus gone", M.fearOf(r) === 0 && near(r.prop("dmgDealtB"), 0));
  setOrbs(b, r, 3);
  await act(b, r, "294_03", foes[0], "NORMAL");
  ok("gained in his own turn: 4 more turns after it", fearStatus(r)?.remaining === 4, String(fearStatus(r)?.remaining));
  M.gainFear(b, r, "test");
  r.expireStatus(fearStatus(r));
  M.gainFear(b, r, "test");
  ok("after a dispel the count restarts at 1", M.fearOf(r) === 1 && fearStatus(r).remaining === 4);
}

sec("[3] 镜花水月: hit or resist => 35% Fear + counter, once per attack");
{
  const { b, r, foes, odds, rolls } = await match(RED(), FOES());
  let tr = await act(b, foes[0], "203_01", r, "NORMAL");
  ok("failed roll: nothing; chance is 35%", M.fearOf(r) === 0 && count(tr, "COUNTER", r) === 0 && rolls.some(x => x.tag === "rikuo294_mirror" && near(x.p, 0.35)));
  odds.rikuo294_mirror = true;
  tr = await act(b, foes[0], "203_01", r, "NORMAL");
  ok("success: +1 Fear and 1 counter on the attacker", M.fearOf(r) === 1 && tr.filter((t: any) => t.t === "COUNTER" && t.actor === r.id && t.target === foes[0].id).length === 1);
  const three = async (mark = b.trace.length) => {
    await b.bus.within("TURN", {}, foes[0].id, 1, (id: number) => b.teamOf(id), async () => {
      for (let i = 0; i < 3; i++) await b.damage(foes[0], r, 100, "NORMAL", 1, null);
    });
    return since(b, mark);
  };
  let before = M.fearOf(r);
  tr = await three();
  ok("3-hit attack: 1 trigger", M.fearOf(r) === before + 1 && count(tr, "COUNTER", r) === 1, JSON.stringify({ fear: M.fearOf(r), c: count(tr, "COUNTER", r) }));
  before = M.fearOf(r);
  tr = await three();
  ok("the next attack can trigger again", M.fearOf(r) === before + 1 && count(tr, "COUNTER", r) === 1);
  before = M.fearOf(r);
  const mark = b.trace.length;
  await dealDamage(b, { source: foes[0], target: r, base: 100, rate: 1, type: "INDIRECT" });
  await b.damage(foes[0], foes[1], 100, "NORMAL", 1, null);
  ok("indirect damage / other targets: nothing", M.fearOf(r) === before && count(since(b, mark), "COUNTER", r) === 0);
}
{
  const { b, r, foes, odds } = await match(RED(), FOES());
  odds.rikuo294_mirror = true;
  stun(r, foes[0]);
  const tr = await act(b, foes[0], "203_01", r);
  ok("stunned: Fear, no counter", M.fearOf(r) === 1 && count(tr, "COUNTER", r) === 0);
  const s = await match(RED(), FOES());
  s.odds.rikuo294_mirror = true;
  const seal = markDef({ id: "t30t:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  s.r.addStatus(seal, s.foes[1].id, 1, 5, [], 1);
  await act(s.b, s.foes[0], "203_01", s.r);
  ok("passive suppression seals it", M.fearOf(s.r) === 0);
}
{
  const { b, r, foes, odds } = await match(RED({ efr: 1000000 }), FOES());
  odds.rikuo294_mirror = true;
  const mark = b.trace.length;
  const landed = await applyContested(b, foes[0], r, bearerTurnControl("stun"), 1, 1, [], { skill: "test" });
  const tr = since(b, mark);
  ok("resisted control: +1 Fear and a counter", !landed && tr.some((t: any) => t.t === "STATUS_RESIST") && M.fearOf(r) === 1 && count(tr, "COUNTER", r) === 1);
}

sec("[4] 弥弥切丸: 25% to Challenge 1 or 2 allies");
{
  const { b, r, foes, allies, odds, rolls } = await match(RED(), FOES());
  let tr = await act(b, r, "294_01", foes[0]);
  ok("failed roll: nobody; chance is 25%", !tr.some((t: any) => t.t === "CHALLENGE") && rolls.some(x => x.tag === "rikuo294_challenge" && near(x.p, 0.25)));
  odds.rikuo294_challenge = true;
  odds.rikuo294_challenge_count = true;
  const called = (rows: any[]) => rows.filter((t: any) => t.t === "CHALLENGE" && t.src === r.id);
  tr = await act(b, r, "294_01", foes[0]);
  ok("one ally hits the same enemy with its basic", called(tr).length === 1 && sumOn(tr, allies.find((a: any) => a.id === called(tr)[0].actor), foes[0]) > 0);
  odds.rikuo294_challenge_count = false;
  tr = await act(b, r, "294_01", foes[0]);
  ok("two different allies, not himself", called(tr).length === 2 && new Set([r.id, ...called(tr).map((t: any) => t.actor)]).size === 3);
  stun(allies[1], foes[0]); stun(allies[2], foes[0]);
  tr = await act(b, r, "294_01", foes[0]);
  ok("allies unable to act are not called", called(tr).length === 1 && called(tr)[0].actor === allies[3].id);
  setOrbs(b, r, 3);
  tr = await act(b, r, "294_03", foes[0]);
  ok("百鬼夜行 does not Challenge", called(tr).length === 0);
}

sec("[5] AI targets (duel notes)");
{
  const { r, foes } = await match(RED(), FOES());
  const pick = (id: string) => M.KIT.target!(r, sk(r, id).ir, foes);
  const seen = new Set<number>();
  for (let i = 0; i < 60; i++) seen.add(pick("294_03")!.target.id);
  ok("百鬼夜行: random over all enemies", seen.size === foes.length, [...seen].join(","));
  ok("弥弥切丸: nobody below 20% => compiled choice", pick("294_01") === null);
  foes[2].hp = foes[2].maxHp * 0.3;
  ok("弥弥切丸: 30% HP is not low enough", pick("294_01") === null);
  foes[1].hp = foes[1].maxHp * 0.19; foes[2].hp = foes[2].maxHp * 0.1;
  ok("弥弥切丸: lowest HP ratio below 20%", pick("294_01")?.target.id === foes[2].id);
}

sec("[6] Full battle");
{
  const { b, r } = await match([unit(294, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)], [unit(203, 60000), unit(205, 60000), unit(202, 60000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === r.id);
  ok("AI: 百鬼夜行 whenever affordable, else 弥弥切丸", dec.length > 0 && dec.every((x: any) => (x.chosen === "百鬼夜行") === (x.orbs >= 3)), dec.map((x: any) => x.orbs + x.chosen).join(" "));
  ok("counters happen", count(tr, "COUNTER", r) > 0, String(count(tr, "COUNTER", r)));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, r, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:294:hit:" + r.id));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(r, "294_03").ir) === null && M.KIT.target!(r, sk(r, "294_03").ir, b.teams[1].members) === null
    && await M.KIT.afterCast!(b, r, sk(r, "294_01").ir, b.teams[1].members[0]) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30t: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
