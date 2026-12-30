// tests/betting-mechanics-32e.ts — pool kit 青坊主 273 Aobouzu (betting-aobouzu273.ts), MAX (betting) mode:
//   wiring + IR patches, Buddha Light (1..6 layers, +1 per control received by an ally, -1 at his turn end, +30% / +15%
//   effect RES), Zen Heart (222%, -10% per layer, doubled on summons), compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32e.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-aobouzu273.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t32e" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const m = b.teams[0].members.find((e: any) => M.isAobouzu(e));
  return { b, m, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const dmgOn = (tr: any[], src: number, dst: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst);
const sumOn = (tr: any[], src: number, dst: number) => dmgOn(tr, src, dst).reduce((s: number, t: any) => s + Number(t.final ?? 0), 0);
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune. DEF 400.
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const RED = (extra: any = {}) => [unit(273, 60000, extra), unit(202, 30000), unit(203, 30000)];

const efr = (e: any) => Number(e.prop("efr"));
const L = (a: any) => M.layersOf(a);
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const control = async (b: any, src: any, dst: any, turns = 5) => { dst.addStatus(bearerTurnControl("silence"), src.id, 1, turns, [], 1); await b.drainEvents(); };
const ownTurn = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "NORMAL", { skill: sk(e, id), target }); await b.drainEvents(); };
const addDummy = (b: any, owner: any) => b.addSummon(owner, { tipsId: "9999", name: "dummy", hp: { prop: "hp", ratio: 5 }, inheritInitialStats: false, noAction: true,
  suppressSoul: false, suppressPassive: false, immuneTo: [], inherit: [{ prop: "def", ratio: 1 }], spdBonus: 0, evidence: "test" }, { hasSkills: false });

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["273_01", "273_02", "273_03"].every(id => bettingKitSkillOf(id)?.module === "betting-aobouzu273.ts"));
  ok("no hand-written AI rule (compiled one kept)", bettingAiRuleOf(273) === null && !M.KIT.ruleSkill && !M.KIT.target);
  const { b, m, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === m.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: 273_01 125%", sk(m, "273_01").ir.damage[0].ratioMax === 125);
  ok("IR: 273_03 222%, 3 onibi (199.8% patch replaced)", sk(m, "273_03").ir.damage[0].ratioMax === 222 && sk(m, "273_03").ir.orb.cost === 3);
}

sec("[1] Buddha Light: start, gain, loss, limits");
{
  const { b, m, foes, allies } = await match(RED(), FOES3());
  const other = allies.find((e: any) => e.id !== m.id), other2 = allies.filter((e: any) => e.id !== m.id)[1];
  ok("1 layer at battle start: +30% own, +15% allies, enemies nothing", L(m) === 1 && near(efr(m), 0.3) && near(efr(other), 0.15) && near(efr(other2), 0.15) && near(efr(foes[0]), 0),
    [efr(m), efr(other), efr(foes[0])].join(","));
  await control(b, foes[0], other);
  ok("controlled ally => 2 layers: 60% / 30%", L(m) === 2 && near(efr(m), 0.6) && near(efr(other), 0.3), L(m) + " " + efr(other));
  await control(b, foes[0], m);
  ok("he is controlled himself => 3 layers", L(m) === 3 && near(efr(m), 0.9));
  await control(b, m, foes[1]);
  ok("controlled enemy => nothing", L(m) === 3);
  const debuff = markDef({ id: "t32e:debuff", name: "t32e", category: StatusCategory.DEBUFF_STATE, desc: "plain debuff" } as any, StatusBook);
  other.addStatus(debuff, foes[0].id, 1, 5, [], 1); await b.drainEvents();
  ok("plain debuff on an ally => nothing", L(m) === 3);
  for (let i = 0; i < 6; i++) await control(b, foes[i % 3], allies[i % 3]);
  ok("cap 6: 180% / 90%", L(m) === 6 && near(efr(m), 1.8) && near(efr(other), 0.9), L(m) + " " + efr(m));
  for (const e of allies) for (const s of [...e.statuses]) if (s.def.id === "silence") e.expireStatus(s);
  await ownTurn(b, other, sk(other, "202_01") ? "202_01" : "203_01", foes[0]);
  ok("another ally's turn end => no loss", L(m) === 6);
  await cast(b, m, "273_01", foes[0]);
  ok("counter / assist => no loss", L(m) === 6);
  await ownTurn(b, m, "273_01", foes[0]);
  ok("his turn end => 5", L(m) === 5 && near(efr(m), 1.5) && near(efr(other), 0.75), String(L(m)));
  for (let i = 0; i < 6; i++) await ownTurn(b, m, "273_01", foes[0]);
  ok("never below 1", L(m) === 1 && near(efr(m), 0.3) && near(efr(other), 0.15), String(L(m)));
  // passive suppression: no gain, no loss
  await control(b, foes[0], other);
  const seal = markDef({ id: "t32e:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  m.addStatus(seal, foes[1].id, 1, 99, [], 1); await b.drainEvents();
  const at = L(m);
  await control(b, foes[1], other2);
  await ownTurn(b, m, "273_01", foes[0]);
  ok("passive suppression: neither gain nor loss", at === 2 && L(m) === 2, at + " " + L(m));
}

sec("[2] Summons, death, revival, one per side");
{
  const { b, m, foes, allies } = await match(RED(), FOES3());
  const other = allies.find((e: any) => e.id !== m.id);
  const s = addDummy(b, other);
  await cast(b, other, sk(other, "202_01") ? "202_01" : "203_01", foes[0]);
  ok("allied summon gets +15%", !!s && near(efr(s), efr(other)) && near(efr(other), 0.15), String(s && efr(s)));
  await control(b, foes[0], other);
  m.hp = 1;
  for (let i = 0; i < 5 && m.alive; i++) await cast(b, foes[0], "203_01", m);
  ok("his death => allies lose the bonus", !m.alive && near(efr(other), 0), efr(other) + " alive=" + m.alive);
  await b.revive(m, 5000); await b.drainEvents();
  ok("revived => back to at least 1 layer, allies too", m.alive && L(m) >= 1 && near(efr(m), 0.3 * L(m)) && near(efr(other), 0.15 * L(m)), String(L(m)));
  const two = await match([unit(273, 60000), unit(273, 60000), unit(202, 30000)], FOES3());
  const mates = two.allies.filter((e: any) => M.isAobouzu(e));
  ok("two on one side: only one passive works", two.installed.length === 1 && mates.map(L).sort().join() === "0,1" && near(efr(two.allies[2]), 0.15), mates.map(L).join());
}

sec("[3] Zen Heart: 222%, -10% per layer, x2 on summons");
{
  ok("pure factor", near(M.zenFactor(1, false), 0.9) && near(M.zenFactor(6, false), 0.4) && near(M.zenFactor(1, true), 1.8));
  const { b, m, foes, allies } = await match(RED(), FOES3());
  const s = addDummy(b, foes[0]);
  setOrbs(b, m, 0);
  let mk = b.trace.length;
  await cast(b, m, "273_01", foes[1]);
  const basic = sumOn(since(b, mk), m.id, foes[1].id);
  setOrbs(b, m, 8);
  mk = b.trace.length;
  await cast(b, m, "273_03", foes[0]);
  const tr = since(b, mk);
  ok("every enemy and the summon hit once", [...foes, s].every((f: any) => dmgOn(tr, m.id, f.id).length === 1), [...foes, s].map((f: any) => dmgOn(tr, m.id, f.id).length).join());
  ok("1 layer: ratio 222 x 0.9 / 125", near(sumOn(tr, m.id, foes[1].id) / basic, 222 * 0.9 / 125, 1e-3), (sumOn(tr, m.id, foes[1].id) / basic).toFixed(4));
  ok("summon takes double (same DEF)", near(sumOn(tr, m.id, s.id) / sumOn(tr, m.id, foes[1].id), 2, 1e-3), (sumOn(tr, m.id, s.id) / sumOn(tr, m.id, foes[1].id)).toFixed(4));
  ok("3 onibi paid", b.teams[0].orbs.current === 5, String(b.teams[0].orbs.current));
  ok("the cast itself adds no layer", L(m) === 1);
  for (let i = 0; i < 3; i++) await control(b, foes[0], allies[1]);
  setOrbs(b, m, 8);
  mk = b.trace.length;
  await cast(b, m, "273_03", foes[0]);
  ok("4 layers: ratio 222 x 0.6 / 125", L(m) === 4 && near(sumOn(since(b, mk), m.id, foes[1].id) / basic, 222 * 0.6 / 125, 1e-3), L(m) + " " + (sumOn(since(b, mk), m.id, foes[1].id) / basic).toFixed(4));
  setOrbs(b, m, 0);
  mk = b.trace.length;
  await cast(b, m, "273_03", foes[1]);
  ok("onibi-short => Maha on the target only", near(sumOn(since(b, mk), m.id, foes[1].id), basic, 2) && dmgOn(since(b, mk), m.id, foes[2].id).length === 0);
}

sec("[4] AI and full battle");
{
  const { b, m } = await match([unit(273, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)],
    [unit(270, 60000, { efh: 100 }), unit(205, 60000), unit(202, 60000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === m.id);
  ok("Zen Heart whenever affordable, else Maha", dec.length > 2 && dec.every((x: any) => x.chosen === (x.orbs >= 3 ? "禅心" : "摩诃")), dec.map((x: any) => x.orbs + x.chosen).join(" "));
  const tgt = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === m.id && x.skill === "摩诃");
  ok("Maha target rule (<20% HP) compiled", tgt.length > 0 && tgt.every((x: any) => x.rule === "优先选择血量低于20%的单位"));
  const gains = tr.filter((x: any) => x.t === "STATUS_APPLY" && x.status === M.LIGHT_ID);
  ok("layers gained from real controls, always within 1..6", gains.some((x: any) => x.reason === "ALLY_CONTROLLED") && gains.every((x: any) => x.stacks >= 1 && x.stacks <= 6), gains.map((x: any) => x.stacks).join());
  ok("no layer from the compiled slots", gains.every((x: any) => !!x.reason));
}

sec("[5] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, m, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed, no handler", installed.length === 0 && !b.bus.handlers.some((h: any) => String(h.id).startsWith("betting:273:")));
  ok("BASE: hook inert, no layer", M.KIT.damageHook!(sk(m, "273_03").ir) === null && L(m) === 0);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32e: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
