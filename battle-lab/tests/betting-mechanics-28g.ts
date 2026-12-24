// tests/betting-mechanics-28g.ts — pool kit 朽木露琪亚 336 Rukia Kuchiki (betting-rukia336.ts), MAX (betting) mode:
//   wiring + IR patches, white blade trigger, ignored RES, Frostbite stacks / cap, slow, Freeze, KB AI, full battle; BASE.
// Run: node battle-lab/tests/betting-mechanics-28g.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-rukia336.ts");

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
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
const FOES = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const RED = (extra: any = {}) => [unit(336, 60000, extra), unit(202, 30000), unit(203, 30000)];
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t28g" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const m = b.teams[0].members.find((e: any) => M.isRukia(e));
  return { b, m, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
};
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sumOn = (tr: any[], src: number, dst: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst).reduce((s: number, t: any) => s + Number(t.final ?? 0), 0);
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
/** Drops her below the threshold and lets an ally act. */
const blade = async (b: any, m: any, ally: any, foe: any) => { m.hp = m.maxHp * 0.5; await cast(b, ally, "202_01", foe); };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["336_01", "336_02", "336_03"].every(id => bettingKitSkillOf(id)?.module === "betting-rukia336.ts"));
  ok("no hand-written AI rule", bettingAiRuleOf(336) === null && !M.KIT.ruleSkill);
  const { b, m, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === m.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: 120% / 134%, cost 3, compiled freeze removed", sk(m, "336_01").ir.damage[0].ratioMax === 120 && sk(m, "336_03").ir.damage[0].ratioMax === 134
    && sk(m, "336_03").ir.orb.cost === 3 && sk(m, "336_03").ir.controlRefs.length === 0);
}

sec("[1] White blade trigger");
{
  const { b, m, foes, allies } = await match(RED(), FOES());
  const spd = m.prop("spd");
  m.hp = m.maxHp * 0.61;
  await cast(b, allies[1], "202_01", foes[0]);
  ok("61% HP: nothing", !M.hasBlade(m));
  m.hp = m.maxHp * 0.59;
  m.addStatus(bearerTurnControl("freeze"), foes[0].id, 1, 1, [], 1);
  await cast(b, foes[0], "203_01", allies[1]);
  ok("59% HP, an enemy action ends: blade, +30 SPD, Freeze removed", M.hasBlade(m) && near(m.prop("spd"), spd + 30) && !m.hasStatus("freeze"));
  m.addStatus(bearerTurnControl("freeze"), foes[0].id, 1, 1, [], 1);
  await cast(b, allies[1], "202_01", foes[0]);
  ok("later control removed too, SPD not doubled", !m.hasStatus("freeze") && near(m.prop("spd"), spd + 30));
  m.hp = m.maxHp;
  m.addStatus(bearerTurnControl("freeze"), foes[0].id, 1, 1, [], 1);
  await cast(b, allies[1], "202_01", foes[0]);
  ok("healed above 60%: blade stays, control stays", M.hasBlade(m) && m.hasStatus("freeze"));

  const r = await match(RED(), FOES());
  const seal = markDef({ id: "t28g:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  r.m.addStatus(seal, r.foes[0].id, 1, 5, [], 1);
  await blade(r.b, r.m, r.allies[1], r.foes[0]);
  ok("passive suppression seals it", !M.hasBlade(r.m));
}

sec("[2] Attacks with the white blade");
{
  const { b, m, foes, allies } = await match(RED({ efh: 10000 }), FOES());
  await cast(b, m, "336_01", foes[0]);
  ok("no blade: no Frostbite", !st(foes[0], M.FROSTBITE_ID) && !st(foes[0], M.TREMOR_ID));
  await blade(b, m, allies[1], foes[0]);
  const spd = foes[0].prop("spd");
  await cast(b, m, "336_01", foes[0]);
  ok("Frostbite 1 stack, −30 SPD", st(foes[0], M.FROSTBITE_ID)?.stacks === 1 && near(foes[0].prop("spd"), spd - 30));
  ok("only the target", !st(foes[1], M.FROSTBITE_ID));
  await cast(b, m, "336_01", foes[0]);
  ok("second attack: 2 stacks, slow not doubled", st(foes[0], M.FROSTBITE_ID)?.stacks === 2 && near(foes[0].prop("spd"), spd - 30));
  foes[1].addStatus(bearerTurnControl("freeze"), m.id, 1, 1, [], 1);
  await cast(b, m, "336_01", foes[1]);
  ok("frozen target: Frostbite, no slow", !!st(foes[1], M.FROSTBITE_ID) && !st(foes[1], M.TREMOR_ID));

  ok("cap: 240% ATK on a huge HP pool", near(M.frostbiteDamage(m, foes[0]), m.prop("atk") * 2.4));
  ok("14% max HP under the cap", near(M.frostbiteDamage(m, { maxHp: 10000 } as any), 1400));
  const mk = b.trace.length;
  await cast(b, foes[0], "203_01", m, "NORMAL");
  const ticks = since(b, mk).filter((t: any) => t.t === "DAMAGE" && t.src === m.id && t.dst === foes[0].id);
  ok("two equal ticks before the bearer's turn", ticks.length === 2 && near(ticks[0].final, ticks[1].final, 1) && ticks[0].final > 0, ticks.map((t: any) => t.final).join(","));
  ok("Frostbite and slow end with that turn", !st(foes[0], M.FROSTBITE_ID) && !st(foes[0], M.TREMOR_ID) && near(foes[0].prop("spd"), spd));
}

sec("[3] Ignored effect RES");
{
  const { b, m, foes, allies } = await match(RED(), FOES({ efr: 100 }));
  const efr = foes[0].prop("efr");
  const seen: number[] = [];
  const orig = b.rng.expect.bind(b.rng);
  b.rng.expect = (tag: string) => { if (tag.startsWith("status_prob:" + M.FROSTBITE_ID)) seen.push(foes[0].prop("efr")); return orig(tag); };
  await blade(b, m, allies[1], foes[0]);
  await cast(b, m, "336_01", foes[0]);
  ok("contest sees RES × 0.8", seen.length === 1 && near(seen[0], efr * 0.8), JSON.stringify({ efr, seen }));
  ok("RES restored after the attack", foes.every((f: any) => near(f.prop("efr"), efr)));
}

sec("[4] Skill 3");
{
  const { b, m, foes } = await match(RED({ efh: 10000 }), FOES());
  setOrbs(b, m, 8);
  let mk = b.trace.length;
  await cast(b, m, "336_03", foes[0]);
  const all = since(b, mk);
  ok("every enemy hit and frozen (bearer turns)", foes.every((f: any) => sumOn(all, m.id, f.id) > 0 && st(f, "freeze")?.def.durationPolicy === "TARGET_TURN" && st(f, "freeze")?.remaining === 1));
  mk = b.trace.length;
  await cast(b, m, "336_01", foes[0]);
  ok("ratio 134 / 120", near(sumOn(all, m.id, foes[0].id) / sumOn(since(b, mk), m.id, foes[0].id), 134 / 120, 1e-3));
  mk = b.trace.length;
  await cast(b, foes[0], "203_01", m, "NORMAL");
  ok("frozen foe loses its turn, then thaws", since(b, mk).some((t: any) => t.t === "ACTION_PREVENTED") && !foes[0].hasStatus("freeze"));

  const r = await match(RED(), FOES());
  let landed = 0; const N = 300;
  for (let i = 0; i < N; i++) {
    setOrbs(r.b, r.m, 3);
    for (const f of r.foes) { f.hp = f.maxHp; for (const s of [...f.statuses]) if (s.def.id === "freeze") f.expireStatus(s); }
    await cast(r.b, r.m, "336_03", r.foes[0]);
    landed += r.foes.filter((f: any) => f.hasStatus("freeze")).length;
  }
  const p = landed / (N * 3);
  ok("base chance about 30%", p > 0.25 && p < 0.35, p.toFixed(3));

  setOrbs(r.b, r.m, 0);
  for (const f of r.foes) for (const s of [...f.statuses]) if (s.def.id === "freeze") f.expireStatus(s);
  mk = r.b.trace.length;
  await cast(r.b, r.m, "336_03", r.foes[0]);
  const short = since(r.b, mk);
  ok("onibi-short: basic attack only, no Freeze", short.some((t: any) => t.t === "SKILL_FALLBACK") && sumOn(short, r.m.id, r.foes[1].id) === 0 && r.foes.every((f: any) => !f.hasStatus("freeze")));
}

sec("[5] Full battle");
{
  const { b, m } = await match([unit(336, 20000, { spd: 130, efh: 100 }), unit(202, 60000), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === m.id);
  ok("AI: skill 3 chosen by the KB row", dec.some((x: any) => x.chosen === sk(m, "336_03").name), JSON.stringify(dec[0] ?? {}).slice(0, 260));
  ok("no RES change left behind", b.allEntities().every((e: any) => e.effects.every((x: any) => !String(x.source).startsWith("bet:336:res:"))));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, m, installed, foes } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:336:blade:" + m.id) && !b.bus.hasHandler("betting:336:frostbite"));
  ok("BASE: afterCast inert", (await M.KIT.afterCast!(b, m, sk(m, "336_03").ir, foes[0])) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-28g: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
