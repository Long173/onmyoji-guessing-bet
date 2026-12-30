// tests/betting-mechanics-32b.ts — pool kit 铁鼠 232 Tesso (betting-tesso232.ts), MAX (betting) mode:
//   wiring + IR patches, basic crit debuff, attacker ATK debuff (once per attack, sealed by passive suppression), 2-hit
//   AoE with +40% damage taken after each hit, durations, refresh without doubling, KB AI rows, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32b.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-tesso232.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t32b" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const m = b.teams[0].members.find((e: any) => M.isTesso(e));
  return { b, m, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hitsOn = (tr: any[], src: number, dst: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst).map((t: any) => Number(t.applied));
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const RED = (extra: any = {}) => [unit(232, 400000, extra), unit(202, 300000), unit(203, 300000)];
const SURE = { efh: 10000 };   // base chances become certain

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["232_01", "232_02", "232_03"].every(id => bettingKitSkillOf(id)?.module === "betting-tesso232.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(232) === "betting-tesso232.ts" && !!M.KIT.ruleSkill);
  const { b, m, installed } = await match(RED(), FOES3());
  ok("installed once for Tesso", installed.length === 1 && installed[0].entityId === m.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("IR: 125% basic; 2 hits of 52%, cost 2; compiled statuses off", sk(m, "232_01").ir.damage[0].ratioMax === 125 && sk(m, "232_03").ir.damage[0].ratioMax === 52
    && sk(m, "232_03").ir.hits === 2 && sk(m, "232_03").ir.orb.cost === 2
    && ["232_01", "232_02", "232_03"].every(id => sk(m, id).ir.statusRefConditionOnly?.[0] === 0));
}

sec("[1] Basic: 125% ATK, 50% base chance of -20 crit points for 2 bearer turns");
{
  const { b, m, foes } = await match(RED(SURE), FOES3({ cri: 50 }));
  const cri0 = foes[0].prop("cri");
  let mk = b.trace.length;
  await cast(b, m, "232_01", foes[0]);
  const basic = hitsOn(since(b, mk), m.id, foes[0].id);
  ok("one hit, target only", basic.length === 1 && hitsOn(since(b, mk), m.id, foes[1].id).length === 0);
  ok("crit -20 points", near(foes[0].prop("cri"), cri0 - 0.2), cri0 + " -> " + foes[0].prop("cri"));
  ok("2 turns, counted on the bearer", st(foes[0], M.CRIT_DOWN_ID)?.remaining === 2 && st(foes[0], M.CRIT_DOWN_ID)?.def.durationPolicy === "TARGET_TURN");
  await cast(b, m, "232_01", foes[0]);
  ok("re-applied: still -20 points, 1 stack", near(foes[0].prop("cri"), cri0 - 0.2) && st(foes[0], M.CRIT_DOWN_ID).stacks === 1);
  await cast(b, foes[0], "203_01", foes[0], "NORMAL");
  ok("1 left after one bearer turn", st(foes[0], M.CRIT_DOWN_ID)?.remaining === 1, String(st(foes[0], M.CRIT_DOWN_ID)?.remaining));
  await cast(b, foes[0], "203_01", foes[0], "NORMAL");
  ok("gone after two, crit restored", !st(foes[0], M.CRIT_DOWN_ID) && near(foes[0].prop("cri"), cri0));
  // written chance without effect hit
  const c = await match(RED(), FOES3());
  let landed = 0;
  for (let i = 0; i < 400; i++) {
    await cast(c.b, c.m, "232_01", c.foes[0]);
    const s = st(c.foes[0], M.CRIT_DOWN_ID);
    if (s) { landed++; c.foes[0].expireStatus(s); }
    c.foes[0].hp = c.foes[0].maxHp;
  }
  ok("base chance about 50%", landed > 160 && landed < 240, landed + "/400");
}

sec("[2] Passive: attacked => attacker ATK -20%");
{
  const { b, m, foes, allies } = await match(RED(SURE), FOES3());
  const atk0 = foes[0].prop("atk");
  await cast(b, foes[0], "203_01", allies[1]);
  ok("ally attacked => nothing", !st(foes[0], M.BRIBE_ID));
  await cast(b, foes[0], "203_01", m);
  ok("Tesso attacked => attacker -20% ATK, 2 turns", near(foes[0].prop("atk"), atk0 * 0.8, 1e-6) && st(foes[0], M.BRIBE_ID)?.remaining === 2, String(foes[0].prop("atk")));
  await cast(b, foes[0], "203_01", m);
  ok("again: refreshed, not doubled", near(foes[0].prop("atk"), atk0 * 0.8, 1e-6));
  await cast(b, foes[1], "205_01", m, "NORMAL");
  ok("landing in the attacker's own turn: 2 more turns left", st(foes[1], M.BRIBE_ID)?.remaining === 2, String(st(foes[1], M.BRIBE_ID)?.remaining));
  // no skill cast / indirect damage is no attack
  await b.damage(foes[2], m, 100, DamageType.NORMAL, 1, null);
  await b.withinResolution({ id: "SKILL:x", type: "SKILL" }, () => b.damage(foes[2], m, 100, DamageType.INDIRECT, 1, null));
  ok("damage outside a cast / indirect damage => nothing", !st(foes[2], M.BRIBE_ID));
  const seal = markDef({ id: "t32b:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  const s = m.addStatus(seal, foes[1].id, 1, 9, [], 1);
  await cast(b, foes[2], "202_01", m);
  ok("passive suppression seals it", !st(foes[2], M.BRIBE_ID));
  m.expireStatus(s);
  // one roll per attack: 2 hits in one cast, 40% base chance, no effect hit
  const c = await match(RED(), FOES3());
  let landed = 0;
  for (let i = 0; i < 500; i++) {
    await c.b.withinResolution({ id: "SKILL:x", type: "SKILL" }, async () => {
      for (let h = 0; h < 2; h++) await c.b.damage(c.foes[0], c.m, 1, DamageType.NORMAL, 1, null);
    });
    const x = st(c.foes[0], M.BRIBE_ID);
    if (x) { landed++; c.foes[0].expireStatus(x); }
  }
  ok("2-hit attack: one 40% roll (two rolls would give 64%)", landed > 160 && landed < 240, landed + "/500");
}

sec("[3] Coins: 2 x 52% on all, +40% damage taken after each hit");
{
  const { b, m, foes } = await match(RED(SURE), FOES3());
  await cast(b, m, "232_01", foes[0]);
  const basic = hitsOn(b.trace, m.id, foes[0].id)[0];
  setOrbs(b, m, 4);
  let mk = b.trace.length;
  await cast(b, m, "232_03", foes[0]);
  const h = foes.map((f: any) => hitsOn(since(b, mk), m.id, f.id));
  ok("2 hits on every enemy, 2 onibi paid", h.every(x => x.length === 2) && b.teams[0].orbs.current === 2, JSON.stringify(h));
  ok("first hit 52 / 125 of the basic", near(h[0][0] / basic, 52 / 125, 1e-3), (h[0][0] / basic).toFixed(4));
  ok("second hit x1.4", h.every(x => near(x[1] / x[0], 1.4, 1e-3)), h.map(x => (x[1] / x[0]).toFixed(3)).join(","));
  ok("one per enemy, 2 bearer turns", foes.every((f: any) => st(f, M.EXPOSED_ID)?.stacks === 1 && st(f, M.EXPOSED_ID).remaining === 2) && M.exposedCount(b, m) === 3);
  mk = b.trace.length;
  await cast(b, m, "232_03", foes[0]);
  const again = hitsOn(since(b, mk), m.id, foes[0].id);
  ok("recast: still +40%, never doubled", near(again[1] / h[0][0], 1.4, 1e-3) && near(foes[0].prop("dmgTakenD"), 0.4), String(foes[0].prop("dmgTakenD")));
  const r = await match(RED(), FOES3({ efr: 1000000 }));
  setOrbs(r.b, r.m, 2);
  await cast(r.b, r.m, "232_03", r.foes[0]);
  ok("resisted => nothing on them", M.exposedCount(r.b, r.m) === 0);
  setOrbs(b, m, 0);
  mk = b.trace.length;
  await cast(b, m, "232_03", foes[1]);
  ok("onibi short: one basic attack instead", hitsOn(since(b, mk), m.id, foes[1].id).length === 1 && hitsOn(since(b, mk), m.id, foes[0].id).length === 0 && !!st(foes[1], M.CRIT_DOWN_ID));
}

sec("[4] AI (KB rows)");
{
  const { b, m, foes } = await match(RED(SURE), FOES3());
  const costOf = (s: any) => Number(s?.ir?.orb?.cost ?? 0);
  const pick = () => M.KIT.ruleSkill!(b, m, costOf)!.skill.ir.id;
  const pickWith = (n: number) => { setOrbs(b, m, n); return pick(); };
  ok("1 onibi => basic", pickWith(1) === "232_01");
  ok("2..5 onibi, no debuff on them => Coins", pickWith(2) === "232_03" && pickWith(5) === "232_03");
  await cast(b, m, "232_03", foes[0]);
  ok("5 onibi, debuff present => basic", pickWith(5) === "232_01");
  ok("6 onibi, 3 debuffs => Coins", pickWith(6) === "232_03");
  st(foes[0], M.EXPOSED_ID).stacks = 4;
  ok("6 onibi, 6 debuffs => basic", M.exposedCount(b, m) === 6 && pickWith(6) === "232_01");
  for (const f of foes) f.expireStatus(st(f, M.EXPOSED_ID));
  foes[1].alive = false; foes[2].alive = false;
  ok("1 enemy left: 5 onibi => basic, 6 => Coins", pickWith(5) === "232_01" && pickWith(6) === "232_03");
}

sec("[5] Full battle");
{
  const { b, m } = await match([unit(232, 60000, { spd: 130, efh: 100 }), unit(202, 60000, { atk: 5000 }), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === m.id);
  const chosen = new Set(dec.map((x: any) => x.chosen));
  ok("AI: both skills chosen, hand-written rows", chosen.has("钱即正义") && chosen.has("钱响叮当") && dec.some((x: any) => JSON.stringify(x).includes("铁鼠: ")), [...chosen].join(","));
  const tgt = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === m.id && x.skill === "钱响叮当");
  ok("basic target rule (<20% HP) compiled", tgt.some((x: any) => x.rule === "优先选择血量低于20%的单位"), JSON.stringify(tgt[0] ?? {}).slice(0, 200));
  ok("all three debuffs seen", [M.CRIT_DOWN_ID, M.BRIBE_ID, M.EXPOSED_ID].every(id => tr.some((x: any) => x.t === "STATUS_APPLY" && x.src === m.id && x.status === id)));
  ok("compiled debuffs gone", !tr.some((x: any) => x.t === "STATUS_APPLY" && ["2321_1", "2322_1", "2323_1"].includes(x.status)));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, m, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:232:attacked:" + m.id));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(m, "232_03").ir) === null && M.KIT.ruleSkill!(b, m, () => 0) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32b: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
