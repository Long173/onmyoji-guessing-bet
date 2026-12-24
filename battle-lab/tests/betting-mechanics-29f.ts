// tests/betting-mechanics-29f.ts — pool kit 我妻善逸 386 Zenitsu Agatsuma (betting-zenitsu386.ts), MAX (betting) mode:
//   wiring + IR patches, Thunder Breathing entry / lock / Sleep immunity, Thunderbolt immunity windows, basic refill (alone cap),
//   passive bar gain, Sixfold hits / bonuses / targets, AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-29f.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, applyContested } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const Z = await import(R + "compile/betting-zenitsu386.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t29f" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = Z.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const z = b.teams[0].members.find((e: any) => Z.isZenitsu(e));
  return { b, z, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
/** A real turn with a forced skill, counted like Battle.run does. */
const turn = async (b: any, e: any, id: string, target: any) => {
  b.turn++;
  await b.runPseudoTurn(e, "NORMAL", { skill: sk(e, id), target });
  await b.drainEvents();
};
const cast = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const hitsOf = (tr: any[], src: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src);
const ratioOf = (h: any) => Number(h.breakdown.base) / 3000;
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES = (n = 3) => [203, 205, 202].slice(0, n).map((id, i) => weak(id, 900000 - i * 100000));
const RED = () => [unit(386, 60000), unit(202, 60000), unit(203, 60000)];
/** Match with Zenitsu already in Thunder Breathing at `stacks` stacks (one own turn played). */
async function ready(stacks = 6, red = RED(), blue = FOES()) {
  const m = await match(red, blue);
  await turn(m.b, m.z, "386_01", m.foes[0]);
  Z.setBolts(m.b, m.z, stacks, "test");
  return m;
}

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(Z.KIT));
  ok("coverage declares all three skills", ["386_01", "386_02", "386_03"].every(id => bettingKitSkillOf(id)?.module === "betting-zenitsu386.ts"));
  const { b, z, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === z.id);
  const n = (b.bus as any).handlers.length;
  Z.KIT.install!(b, b.allEntities());
  ok("install idempotent", (b.bus as any).handlers.length === n);
  ok("IR: basic 125%, ultimate cost 3 without fixed segments, passive without compiled pull",
    sk(z, "386_01").ir.damage[0].ratioMax === 125 && sk(z, "386_03").ir.orb.cost === 3 && !sk(z, "386_03").ir.damageSegments && sk(z, "386_02").ir.timeline.length === 0);
}

sec("[1] Thunder Breathing");
{
  const { b, z, foes } = await match(RED(), FOES());
  ok("before his first turn: no state, both skills gated", !Z.inBreathing(z) && !!Z.KIT.gate!(b, z, sk(z, "386_01")) && !!Z.KIT.gate!(b, z, sk(z, "386_03")));
  let mk = b.trace.length;
  await cast(b, z, "386_01", foes[0]);
  ok("before his first turn: an assist basic deals nothing", hitsOf(since(b, mk), z.id).length === 0);
  const hp = z.hp;
  await turn(b, foes[0], "203_01", z);
  ok("before his first turn: damage lands", z.hp < hp);
  mk = b.trace.length;
  await turn(b, z, "386_01", foes[0]);
  const h = hitsOf(since(b, mk), z.id);
  ok("first turn start: Breathing, 6 stacks, gate open", Z.inBreathing(z) && Z.boltsOf(z) === 6 && Z.KIT.gate!(b, z, sk(z, "386_03")) === null);
  ok("basic: one 125% hit", h.length === 1 && near(ratioOf(h[0]), 1.25), String(h.map(ratioOf)));
  // Sleep: blocked without a stack while the guard is up (EV.IMMUNE producers), removed at 1 stack.
  Z.setBolts(b, z, 1, "test");
  z.addStatus(bearerTurnControl("sleep"), foes[0].id, 1, 2, [], 1);
  await b.drainEvents();
  ok("Sleep never holds, even at 1 stack", !z.hasStatus("sleep") && Z.boltsOf(z) === 1);
  // sealed passive at the first turn start
  const m2 = await match(RED(), FOES());
  const seal = markDef({ id: "t29f:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);
  m2.z.addStatus(seal, m2.foes[0].id, 1, 50, [], 1);
  await turn(m2.b, m2.z, "386_01", m2.foes[0]);
  ok("passive suppression: does not enter Breathing", !Z.inBreathing(m2.z));
}

sec("[2] Thunderbolt");
{
  const { b, z, foes, allies } = await ready();
  const hp = z.hp;
  await turn(b, foes[0], "203_01", z);
  ok("damage nullified, 6 => 5", z.hp === hp && Z.boltsOf(z) === 5, String(Z.boltsOf(z)));
  await cast(b, foes[1], "205_01", z);
  await cast(b, foes[2], "202_01", z);
  ok("rest of the same turn: free immunity", z.hp === hp && Z.boltsOf(z) === 5);
  b.turn++;
  await applyContested(b, foes[0], z, bearerTurnControl("stun"), null, 1, [], { skill: "t29f" });
  await cast(b, foes[1], "205_01", z);
  ok("control blocked, 5 => 4, damage of that turn free", !z.hasStatus("stun") && z.hp === hp && Z.boltsOf(z) === 4, String(Z.boltsOf(z)));
  for (let i = 0; i < 3; i++) await turn(b, foes[0], "203_01", z);
  ok("5 uses in all: 1 stack left, still no damage", Z.boltsOf(z) === 1 && z.hp === hp);
  await cast(b, foes[1], "205_01", z);
  ok("turn of the 5th use: still immune", z.hp === hp);
  await turn(b, foes[0], "203_01", z);
  ok("next turn: last stack kept, damage lands", Z.boltsOf(z) === 1 && z.hp < hp);
  const landed = await applyContested(b, allies[1], z, bearerTurnControl("stun"), null, 1, [], { skill: "t29f" });
  ok("at 1 stack controls land", landed && z.hasStatus("stun"));
  const m2 = await ready();
  const plain = markDef({ id: "t29f:debuff", name: "test", category: StatusCategory.DEBUFF_STATE, desc: "test debuff" } as any, StatusBook);
  m2.b.turn++;
  await applyContested(m2.b, m2.foes[0], m2.z, plain, null, 9, [], { skill: "t29f", stacks: 1 });
  ok("a plain debuff is not nullified and costs nothing", m2.z.hasStatus("t29f:debuff") && Z.boltsOf(m2.z) === 6);
}

sec("[3] Basic refill");
{
  const { b, z, foes, allies } = await ready(2);
  await turn(b, z, "386_01", foes[0]);
  ok("2 stacks: no refill", Z.boltsOf(z) === 2);
  Z.setBolts(b, z, 1, "test");
  await cast(b, z, "386_01", foes[0]);
  ok("assist basic at 1 stack: no refill", Z.boltsOf(z) === 1);
  setOrbs(b, z, 0);
  await turn(b, z, "386_03", foes[0]);
  ok("onibi-short Sixfold falls back to the basic: refill to 6", Z.boltsOf(z) === 6);
  let n = 0;
  for (let i = 0; i < 7; i++) { Z.setBolts(b, z, 1, "test"); await turn(b, z, "386_01", foes[0]); if (Z.boltsOf(z) === 6) n++; }
  ok("with allies: no limit", n === 7);
  allies[1].alive = false; allies[2].alive = false;
  n = 0;
  for (let i = 0; i < 7; i++) { Z.setBolts(b, z, 1, "test"); await turn(b, z, "386_01", foes[0]); if (Z.boltsOf(z) === 6) n++; }
  ok("alone: 5 refills at most", n === 5, String(n));
}

sec("[4] Ally damaged: +15% bar once per turn");
{
  const { b, z, foes, allies } = await match(RED(), FOES());
  setPos(b, z, GOAL * 0.2);
  await turn(b, foes[0], "203_01", allies[1]);
  await cast(b, foes[1], "205_01", allies[2]);
  ok("two hits in one turn => +15% once", near(pos(b, z), GOAL * 0.35), String(pos(b, z) / GOAL));
  await turn(b, foes[0], "203_01", allies[1]);
  ok("next turn => +15% again", near(pos(b, z), GOAL * 0.5), String(pos(b, z) / GOAL));
  await turn(b, allies[1], "202_01", foes[0]);
  ok("enemy damaged => nothing", near(pos(b, z), GOAL * 0.5));
  await turn(b, foes[0], "203_01", z);
  ok("he counts as an ally", near(pos(b, z), GOAL * 0.65), String(pos(b, z) / GOAL));
}

sec("[5] Sixfold");
{
  ok("pure bonus: 6/5 => 1; 6/4 => 1.3; 6/2 => 1.2; 4/1 => 1.55; 1/3 => 2.55",
    near(Z.sixfoldBonus(6, 5), 1) && near(Z.sixfoldBonus(6, 4), 1.3) && near(Z.sixfoldBonus(6, 2), 1.2) && near(Z.sixfoldBonus(4, 1), 1.55) && near(Z.sixfoldBonus(1, 3), 2.55));
  const { b, z, foes } = await ready();
  const seen = new Set<number>();
  let shape = true;
  for (let i = 0; i < 6; i++) {
    setOrbs(b, z, 3);
    const mk = b.trace.length;
    await turn(b, z, "386_03", foes[1]);
    const h = hitsOf(since(b, mk), z.id);
    shape &&= h.length === 6 && h.slice(0, 5).every((x: any) => near(ratioOf(x), 0.64 * 1.3)) && near(ratioOf(h[5]), 2.56 * 1.3) && h[5].dst === foes[1].id;
    h.slice(0, 5).forEach((x: any) => seen.add(x.dst));
  }
  ok("6 stacks, 3 enemies: 5 x 64% + 256% on the target, all x1.3", shape);
  ok("the 64% hits spread over all enemies", seen.size === 3);
  ok("stacks are not consumed, 3 onibi paid", Z.boltsOf(z) === 6 && b.teams[0].orbs.current === 0);
  Z.setBolts(b, z, 3, "test");
  setOrbs(b, z, 3);
  let mk = b.trace.length;
  await turn(b, z, "386_03", foes[0]);
  let h = hitsOf(since(b, mk), z.id);
  ok("3 stacks: 3 hits x (1 + 0.75 + 0.3)", h.length === 3 && near(ratioOf(h[0]), 0.64 * 2.05) && near(ratioOf(h[2]), 2.56 * 2.05) && h[2].dst === foes[0].id, String(h.map(ratioOf)));
  // the chosen target falls to a random hit: the last hit is lost
  const m2 = await ready(6, RED(), FOES(1));
  m2.foes[0].hp = 10;
  setOrbs(m2.b, m2.z, 3);
  mk = m2.b.trace.length;
  await turn(m2.b, m2.z, "386_03", m2.foes[0]);
  h = hitsOf(since(m2.b, mk), m2.z.id);
  ok("target defeated by the first hit: cast stops", h.length === 1 && near(ratioOf(h[0]), 0.64 * 1.05), String(h.length));
}

sec("[6] AI + full battle");
{
  const m0 = await ready();
  const picks = new Set<number>();
  for (let i = 0; i < 40; i++) picks.add(Z.KIT.target!(m0.z, sk(m0.z, "386_03").ir, m0.foes)!.target.id);
  ok("Sixfold target random over the enemies", picks.size === 3);
  ok("basic target left to the KB rule", Z.KIT.target!(m0.z, sk(m0.z, "386_01").ir, m0.foes) === null);
  const { b, z } = await match([unit(386, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)],
    [unit(203, 60000), unit(205, 60000), unit(202, 60000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === z.id);
  ok("AI: Sixfold by the compiled unconditional KB rule", dec.some((x: any) => x.chosen === sk(z, "386_03").name && x.reason === "UNCONDITIONAL_RULE"), JSON.stringify(dec[0] ?? {}).slice(0, 220));
  ok("AI: basic only when Sixfold is unaffordable", dec.filter((x: any) => x.chosen === sk(z, "386_01").name).every((x: any) => x.orbs < 3));
  const tg = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === z.id);
  ok("AI: target rules used", tg.some((x: any) => String(x.rule).includes("duiyi")), JSON.stringify([...new Set(tg.map((x: any) => x.skill + ":" + x.rule))]));
  ok("Thunderbolt used and bar gained", tr.some((x: any) => x.t === "IMMUNE" && x.dst === z.id && x.by === Z.GUARD_ID)
    && tr.some((x: any) => x.t === "TIMELINE_SHIFT" && x.id === z.id && x.percent === 0.15));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, z, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:386:breathing:" + z.id) && !b.bus.hasHandler("betting:386:immune"));
  ok("BASE: hooks inert", Z.KIT.damageHook!(sk(z, "386_03").ir) === null && Z.KIT.gate!(b, z, sk(z, "386_03")) === null
    && Z.KIT.target!(z, sk(z, "386_03").ir, b.teams[1].members) === null && Z.KIT.afterCast!(b, z, sk(z, "386_01").ir) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-29f: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
