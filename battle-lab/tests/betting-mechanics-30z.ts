// tests/betting-mechanics-30z.ts — pool kit 妖琴师 256 Maestro (betting-youkinshi256.ts), MAX (betting) mode:
//   wiring + IR patches, basic, 余音 (new turn, +20 SPD per bearer turn, random target), 疯魔琴心 (per-enemy push and
//   Confusion), KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30z.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-youkinshi256.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t30z" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const m = b.teams[0].members.find((e: any) => M.isYoukinshi256(e));
  return { b, m, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
/** Cast in his own real turn (turn end included). */
const turnOf = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "NORMAL", { skill: sk(e, id), target }); await b.drainEvents(); };
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES3 = () => [weak(203, 900000), weak(205, 900000), weak(202, 900000)];
const RED = (extra: any = {}) => [unit(256, 60000, { spd: 200, ...extra }), unit(202, 60000), unit(203, 60000), unit(205, 60000)];
const echoOf = (e: any) => e.statuses.find((s: any) => s.def.id === M.ECHO_ID);
const confusedOf = (e: any) => e.statuses.find((s: any) => s.def.id === "confuse");

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS once", POOL_KITS.filter((k: any) => k === M.KIT).length === 1);
  ok("coverage declares all three skills", ["256_01", "256_02", "256_03"].every(id => bettingKitSkillOf(id)?.module === "betting-youkinshi256.ts"));
  const { b, m, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === m.id);
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR: 256_01 125%", sk(m, "256_01").ir.damage[0].ratioMax === 125);
  const s3 = sk(m, "256_03").ir;
  ok("IR: 256_03 101%, cost 3, no compiled push / Confusion", s3.damage[0].ratioMax === 101 && s3.orb.cost === 3 && !s3.timeline.length && !s3.controlRefs.length);
  ok("a team without him installs nothing", (await match([unit(202, 60000), unit(203, 60000)], FOES3())).installed.length === 0);
}

sec("[1] 余音");
{
  const { b, m, allies, foes } = await match(RED(), FOES3());
  setOrbs(b, m, 4);
  const spd = allies.map((a: any) => a.prop("spd")), foeSpd = foes[0].prop("spd");
  const mk = b.trace.length;
  await turnOf(b, m, "256_02", allies[2]);
  ok("+20 SPD on every ally, himself included", allies.every((a: any, i: number) => near(a.prop("spd") - spd[i], 20)), allies.map((a: any) => a.prop("spd")).join(","));
  ok("enemies unchanged", near(foes[0].prop("spd"), foeSpd));
  ok("2 onibi paid", b.teams[0].orbs.current === 2, String(b.teams[0].orbs.current));
  const grants = since(b, mk).filter((t: any) => t.t === "EXTRA_TURN_GRANTED");
  ok("one new turn, for the target", grants.length === 1 && grants[0].actor === allies[2].id);
  ok("1 bearer turn left on everyone after his turn", allies.every((a: any) => echoOf(a)?.remaining === 1), allies.map((a: any) => echoOf(a)?.remaining).join(","));
  setOrbs(b, m, 2);
  await b.runPseudoTurn(m, "PSEUDO_TURN", { skill: sk(m, "256_02"), target: allies[1] });
  ok("recast refreshes, no stacking", allies.every((a: any, i: number) => near(a.prop("spd") - spd[i], 20)));
  await turnOf(b, allies[3], "205_01", foes[0]);
  ok("gone after the bearer's own turn", !echoOf(allies[3]) && near(allies[3].prop("spd"), spd[3]) && !!echoOf(allies[1]));
  setOrbs(b, m, 1);
  const mk2 = b.trace.length;
  await b.runPseudoTurn(m, "PSEUDO_TURN", { skill: sk(m, "256_02"), target: allies[1] });
  const tr = since(b, mk2);
  ok("onibi short: basic attack, no new turn", tr.some((t: any) => t.t === "SKILL_FALLBACK") && !tr.some((t: any) => t.t === "EXTRA_TURN_GRANTED" || t.status === M.ECHO_ID));
}
{
  // Real loop: the granted turn is played right after his turn, before the bar advances.
  const { b, m, allies } = await match(RED(), FOES3(), 5);
  setPos(b, m, GOAL);
  setOrbs(b, m, 2);
  const mk = b.trace.length;
  await b.runPartial(1);
  const tr = since(b, mk);
  const grant = tr.find((t: any) => t.t === "EXTRA_TURN_GRANTED"), played = tr.find((t: any) => t.t === "EXTRA_TURN");
  const actor = allies.find((a: any) => a.id === played?.actor);
  ok("AI turn: 余音 at 2 onibi, the ally plays its new turn", !!grant && played?.actor === grant.actor && tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === grant.actor), JSON.stringify(grant));
  ok("its new turn used up its +20 SPD", !!actor && !echoOf(actor) && allies.filter((a: any) => a !== actor).every((a: any) => !!echoOf(a)));
}

sec("[2] 疯魔琴心");
{
  let pushed = 0, confused = 0, mixed = 0, rolls = 0, damageOk = true, pushOk = true, turnsOk = true;
  const { b, m, foes } = await match(RED(), FOES3(), 7);
  for (let i = 0; i < 400; i++) {
    for (const f of foes) { f.hp = f.maxHp; const c = confusedOf(f); if (c) f.expireStatus(c); setPos(b, f, GOAL * 0.6); }
    setOrbs(b, m, 3);
    const mk = b.trace.length;
    await b.runPseudoTurn(m, "PSEUDO_TURN", { skill: sk(m, "256_03"), target: foes[0] });
    const tr = since(b, mk);
    const p = foes.filter((f: any) => pos(b, f) < GOAL * 0.6);
    pushed += p.length; rolls += foes.length;
    if (p.length > 0 && p.length < foes.length) mixed++;
    pushOk &&= p.every((f: any) => near(pos(b, f), 0));
    const c = foes.filter(confusedOf);
    confused += c.length;
    turnsOk &&= c.every((f: any) => confusedOf(f).remaining === 1 && confusedOf(f).def.durationPolicy === "TARGET_TURN");
    if (i === 0) damageOk = foes.every((f: any) => {
      const d = tr.filter((t: any) => t.t === "DAMAGE" && t.src === m.id && t.dst === f.id);
      return d.length === 1 && near(d[0].breakdown.atkPortion, m.prop("atk") * 1.01, 1);
    });
  }
  ok("101% ATK once on every enemy", damageOk);
  ok("push about 20% per enemy", Math.abs(pushed / rolls - 0.2) < 0.04, (pushed / rolls).toFixed(3));
  ok("push rolled per enemy, to the bar start", mixed > 50 && pushOk, "mixed " + mixed);
  ok("Confusion about 20%, 1 turn of the victim", Math.abs(confused / rolls - 0.2) < 0.04 && turnsOk, (confused / rolls).toFixed(3));
}
{
  const { b, m, foes } = await match(RED({ efh: 100000 }), FOES3());
  setOrbs(b, m, 3);
  await turnOf(b, m, "256_03", foes[0]);
  ok("effect hit raises Confusion", foes.every(confusedOf));
  await turnOf(b, foes[0], "203_01", m);
  ok("still there through the victim's turn, gone after it", !confusedOf(foes[0]) && !!confusedOf(foes[1]));
  let p = 0;
  for (let i = 0; i < 200; i++) {
    for (const f of foes) { f.hp = f.maxHp; setPos(b, f, GOAL * 0.6); }
    setOrbs(b, m, 3);
    await b.runPseudoTurn(m, "PSEUDO_TURN", { skill: sk(m, "256_03"), target: foes[0] });
    p += foes.filter((f: any) => pos(b, f) < GOAL * 0.6).length;
  }
  ok("effect hit does not raise the push", Math.abs(p / 600 - 0.2) < 0.06, (p / 600).toFixed(3));
}

sec("[3] AI");
{
  const { b, m, allies, foes } = await match(RED(), FOES3(), 3);
  const choice = async (orbs: number) => {
    setOrbs(b, m, orbs);
    for (const f of foes) if (f.alive) f.hp = f.maxHp;
    const mk = b.trace.length;
    await b.runPseudoTurn(m, "NORMAL", {});
    await b.drainEvents();
    return since(b, mk).find((t: any) => t.t === "SKILL_CAST" && t.actor === m.id)?.skill;
  };
  ok("3 enemies, 3 onibi => 疯魔琴心", await choice(3) === "疯魔琴心");
  ok("3 enemies, 2 onibi => 余音", await choice(2) === "余音");
  ok("1 onibi => 惊弦", await choice(1) === "惊弦");
  const picks = new Set<number>();
  for (let i = 0; i < 40; i++) picks.add(sk(m, "256_02").pickTarget(b, m, foes).id);
  ok("余音 target: every other ally can be drawn, never himself", picks.size === 3 && !picks.has(m.id), [...picks].join(","));
  foes[1].hp = 0; foes[1].alive = false; foes[2].hp = 0; foes[2].alive = false;
  ok("1 enemy, 4 onibi => 余音", await choice(4) === "余音");
  ok("1 enemy, 6 onibi => 疯魔琴心", await choice(6) === "疯魔琴心");
  for (const a of allies) if (a !== m) { a.hp = 0; a.alive = false; }
  ok("no other ally => 余音 gated, 惊弦", await choice(2) === "惊弦");
}

sec("[4] Full battle");
{
  const { b } = await match(RED(), [unit(203, 40000), unit(205, 40000), unit(202, 40000), unit(256, 40000)], 11, false);
  const r = await b.run();
  ok("battle ends", r.reason !== "UNKNOWN" && r.turns > 0, JSON.stringify(r));
  const played = b.trace.filter((t: any) => t.t === "EXTRA_TURN" && t.reason === "余音").length;
  ok("余音 turns are played", played > 0, String(played));
}

sec("[5] BASE mode");
{
  setSkillLevelMode("BASE");
  const { b, m, installed, allies } = await match(RED(), FOES3());
  ok("nothing installed", installed.length === 0);
  setOrbs(b, m, 4);
  const mk = b.trace.length;
  await b.runPseudoTurn(m, "PSEUDO_TURN", { skill: sk(m, "256_02"), target: allies[1] });
  ok("no kit effect", !since(b, mk).some((t: any) => t.t === "EXTRA_TURN_GRANTED" || t.status === M.ECHO_ID));
  ok("hooks refuse", M.KIT.target!(m, { id: "256_02" }, allies) === null && M.KIT.gate!(b, m, { id: "256_02" }) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30z: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
