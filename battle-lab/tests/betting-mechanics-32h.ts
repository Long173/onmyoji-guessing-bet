// tests/betting-mechanics-32h.ts — pool kit 蝎女 350 Sasori (betting-sasori350.ts), MAX (betting) mode:
//   wiring + IR patches, Scorpion Venom (one bearer, 5 stacks, DEF / healing cut, heal takes a stack off), detonation on
//   cast and at the bearer's turn end, recovery + overflow, ATK bonus, L5 splash, target rule, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32h.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { DamageType, StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-sasori350.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t32h" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const s = b.teams[0].members.find((e: any) => M.isSasori(e));
  return { b, s, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((x: any) => x.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const venomCast = async (b: any, s: any, v: any) => { setOrbs(b, s, 8); await cast(b, s, "350_03", v); };
const ownTurn = async (b: any, e: any, target: any) => {
  await b.runPseudoTurn(e, "NORMAL", { skill: e.skills.find((x: any) => x.cost === 0), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;
const hitsOn = (tr: any[], src: number, dst: number, type: string) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst && t.type === type);
const stacks = (v: any) => M.venomOn(v)?.stacks ?? 0;
const mul = (def: number) => 300 / (300 + def);
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune. DEF 400.
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const RED = (extra: any = {}) => [unit(350, 60000, extra), unit(202, 30000), unit(203, 30000)];

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["350_01", "350_02", "350_03"].every(id => bettingKitSkillOf(id)?.module === "betting-sasori350.ts"));
  const { b, s, installed } = await match(RED(), FOES3());
  ok("installed once for Sasori", installed.length === 1 && installed[0].entityId === s.id);
  const n = (b.bus as any).handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", (b.bus as any).handlers.length === n);
  ok("IR: 350_01 2 x 60%", sk(s, "350_01").ir.hits === 2 && sk(s, "350_01").ir.damage[0].ratioMax === 60);
  ok("IR: 350_03 only the 50% sting, cost 2", sk(s, "350_03").ir.damage.length === 1 && sk(s, "350_03").ir.damage[0].ratio === 50 && sk(s, "350_03").ir.orb.cost === 2);
}

sec("[1] Venom: application, stacks, ATK bonus, one bearer");
{
  const { b, s, foes } = await match(RED(), FOES3());
  const atk0 = s.prop("atk"), def0 = foes[0].prop("def");
  let mk = b.trace.length;
  await venomCast(b, s, foes[0]);
  let tr = since(b, mk);
  ok("first cast: 50% ATK sting, no detonation", near(hitsOn(tr, s.id, foes[0].id, "NORMAL")[0]?.breakdown.raw, atk0 * 0.5) && hitsOn(tr, s.id, foes[0].id, "INDIRECT").length === 0);
  ok("1 stack: -80 DEF, healing -40%", stacks(foes[0]) === 1 && near(foes[0].prop("def"), def0 - 80) && near(foes[0].prop("healDown"), 0.4));
  ok("ATK +20%", near(s.prop("atk") / atk0, 1.2, 1e-9), String(s.prop("atk") / atk0));
  mk = b.trace.length;
  await venomCast(b, s, foes[0]);
  tr = since(b, mk);
  const d = hitsOn(tr, s.id, foes[0].id, "INDIRECT");
  ok("second cast: one 90% detonation with 1 stack", d.length === 1 && near(d[0].breakdown.final, atk0 * 1.2 * 0.9 * mul(def0 - 80), 0.5), String(d[0]?.breakdown.final));
  ok("detonation deepens to 2: -160 DEF, healing -50%, ATK +40%", stacks(foes[0]) === 2 && near(foes[0].prop("def"), def0 - 160)
    && near(foes[0].prop("healDown"), 0.5) && near(s.prop("atk") / atk0, 1.4, 1e-9));
  for (let i = 0; i < 5; i++) await venomCast(b, s, foes[0]);
  ok("max 5 stacks: DEF 0, healing -80%, ATK +100%", stacks(foes[0]) === 5 && foes[0].prop("def") === 0 && near(foes[0].prop("healDown"), 0.8) && near(s.prop("atk") / atk0, 2, 1e-9));
  mk = b.trace.length;
  await venomCast(b, s, foes[0]);
  ok("DEF 0: the detonation always crits", hitsOn(since(b, mk), s.id, foes[0].id, "INDIRECT")[0]?.crit === true);
  await venomCast(b, s, foes[1]);
  ok("new bearer frees the old one", stacks(foes[0]) === 0 && stacks(foes[1]) === 1 && near(foes[0].prop("def"), def0) && near(foes[0].prop("healDown"), 0) && near(s.prop("atk") / atk0, 1.2, 1e-9));
  // onibi-short cast: basic attack only
  setOrbs(b, s, 0);
  await cast(b, s, "350_03", foes[1]);
  ok("onibi-short: no detonation", stacks(foes[1]) === 1);
  // passive suppression seals the ATK bonus
  const seal = markDef({ id: "t32h:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  s.addStatus(seal, foes[1].id, 1, 5, [], 1);
  await cast(b, foes[2], "202_01", s);
  ok("passive sealed: no ATK bonus", near(s.prop("atk"), atk0));
  // resisted
  const r = await match(RED(), FOES3({ efr: 1000000 }));
  await venomCast(r.b, r.s, r.foes[0]);
  ok("effect RES: no Venom, sting only", stacks(r.foes[0]) === 0);
}

sec("[2] Turn-end detonation");
{
  const { b, s, foes } = await match(RED(), FOES3());
  await venomCast(b, s, foes[0]);
  let mk = b.trace.length;
  await ownTurn(b, foes[0], s);
  ok("bearer's turn end: detonated once, 2 stacks", hitsOn(since(b, mk), s.id, foes[0].id, "INDIRECT").length === 1 && stacks(foes[0]) === 2);
  mk = b.trace.length;
  await ownTurn(b, foes[1], s);
  await cast(b, foes[0], "203_01", s);
  ok("another unit's turn / the bearer's pseudo turn: nothing", hitsOn(since(b, mk), s.id, foes[0].id, "INDIRECT").length === 0 && stacks(foes[0]) === 2);
  for (let i = 0; i < 4; i++) await ownTurn(b, foes[1], s);
  ok("Venom has no duration", stacks(foes[0]) === 2);
}

sec("[3] Recovery and overflow");
{
  const { b, s, foes, allies } = await match(RED(), FOES3());
  await venomCast(b, s, foes[0]);
  s.hp = s.maxHp * 0.2;
  let hp0 = s.hp, mk = b.trace.length;
  await venomCast(b, s, foes[0]);
  let dealt = hitsOn(since(b, mk), s.id, foes[0].id, "INDIRECT")[0].applied;
  ok("30% of the detonation recovered", near(s.hp - hp0, dealt * 0.3), String(s.hp - hp0));
  s.hp = s.maxHp - 100;
  for (const a of allies.slice(1)) a.hp = a.maxHp * 0.5;
  const before = allies.slice(1).map((a: any) => a.hp);
  mk = b.trace.length;
  await venomCast(b, s, foes[0]);
  dealt = hitsOn(since(b, mk), s.id, foes[0].id, "INDIRECT")[0].applied;
  const each = (dealt * 0.3 - 100) / 2;
  ok("overflow split evenly between the other allies", near(s.hp, s.maxHp) && allies.slice(1).every((a: any, i: number) => near(a.hp - before[i], each)), String(each));
}

sec("[4] One heal of 100% of her ATK takes 1 stack off");
{
  const { b, s, foes } = await match(RED(), FOES3());
  for (let i = 0; i < 3; i++) await venomCast(b, s, foes[0]);
  const v = foes[0], net = 1 - v.prop("healDown");
  ok("3 stacks", stacks(v) === 3 && near(net, 0.4));
  v.hp = v.maxHp * 0.3;
  await b.heal(foes[1], v, s.prop("atk") * 0.98 / net); await b.drainEvents();
  ok("98% heal: nothing", stacks(v) === 3);
  await b.heal(foes[1], v, s.prop("atk") * 5, { recover: true }); await b.drainEvents();
  ok("recovery is no heal", stacks(v) === 3);
  await b.heal(foes[1], v, s.prop("atk") * 1.01 / net); await b.drainEvents();
  ok("101% heal: -1 stack, numbers follow", stacks(v) === 2 && near(v.prop("healDown"), 0.5));
  v.hp = v.maxHp;
  await b.heal(foes[1], v, s.prop("atk") * 10); await b.drainEvents();
  ok("overheal counts, one stack per heal", stacks(v) === 1);
  await b.heal(foes[1], v, s.prop("atk") * 10); await b.drainEvents();
  ok("last stack: Venom gone", !M.venomOn(v) && near(v.prop("healDown"), 0));
}

sec("[5] L5 splash at 5 stacks");
{
  const { b, s, foes } = await match(RED(), FOES3());
  for (let i = 0; i < 4; i++) await venomCast(b, s, foes[0]);
  let mk = b.trace.length;
  await ownTurn(b, foes[0], s);
  ok("detonation at 4 stacks: no splash", stacks(foes[0]) === 5 && hitsOn(since(b, mk), s.id, foes[1].id, "INDIRECT").length === 0);
  mk = b.trace.length;
  await ownTurn(b, foes[0], s);
  const main = hitsOn(since(b, mk), s.id, foes[0].id, "INDIRECT")[0].breakdown.final;
  const sp = [foes[1], foes[2]].map((v: any) => hitsOn(since(b, mk), s.id, v.id, "INDIRECT"));
  ok("detonation at 5 stacks: one 60% hit on each other enemy", sp.every((h: any) => h.length === 1 && near(h[0].breakdown.base, main * 0.6, 0.5)), JSON.stringify({ main, base: sp[0][0]?.breakdown.base }));
  // cap 800% ATK, any indirect damage counts
  mk = b.trace.length;
  await b.damage(foes[1], foes[0], s.prop("atk") * 40, DamageType.INDIRECT);
  ok("splash waits for the turn end", hitsOn(since(b, mk), s.id, foes[1].id, "INDIRECT").length === 0);
  await ownTurn(b, foes[2], s);
  ok("capped at 800% of her ATK", near(hitsOn(since(b, mk), s.id, foes[1].id, "INDIRECT")[0]?.breakdown.base, s.prop("atk") * 8, 0.5));
}

sec("[6] Deaths");
{
  const { b, s, foes } = await match(RED(), FOES3());
  const atk0 = s.prop("atk");
  await venomCast(b, s, foes[0]);
  await b.damage(s, foes[0], 1e9, DamageType.TRUE);
  ok("fallen bearer loses the Venom and the ATK bonus", !foes[0].alive && !M.venomOn(foes[0]) && near(s.prop("atk"), atk0));
  await venomCast(b, s, foes[1]);
  await b.damage(foes[2], s, 1e9, DamageType.TRUE);
  const mk = b.trace.length;
  await ownTurn(b, foes[1], b.teams[0].members[1]);
  const tr = since(b, mk);
  ok("Venom outlives her, no recovery", !s.alive && hitsOn(tr, s.id, foes[1].id, "INDIRECT").length === 1 && !tr.some((t: any) => t.t === "RECOVER"));
}

sec("[7] AI target");
{
  const { b, s, foes } = await match(RED(), FOES3());
  const x = sk(s, "350_03").ir;
  ok("no bearer: highest HP", M.KIT.target!(s, x, foes)?.target === foes[0]);
  await venomCast(b, s, foes[2]);
  ok("bearer first", M.KIT.target!(s, x, foes)?.target === foes[2]);
  ok("basic attack left to the KB rule", M.KIT.target!(s, sk(s, "350_01").ir, foes) === null);
}

sec("[8] Full battle");
{
  const { b, s } = await match([unit(350, 60000, { spd: 130, efh: 100 }), unit(202, 60000), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === s.id);
  ok("AI: skill 3 when affordable, else basic", dec.length > 0 && dec.every((t: any) => t.chosen === (t.orbs >= 2 ? "百蝎之毒" : "蝎刺")), [...new Set(dec.map((t: any) => t.chosen))].join(","));
  const tg = tr.filter((t: any) => t.t === "AI_TARGET" && t.actor === s.id);
  ok("hand-written target rule used", tg.some((t: any) => String(t.rule).startsWith("蝎女")), JSON.stringify(tg[0] ?? {}).slice(0, 160));
  ok("basic target rule (<20% HP) compiled", tg.some((t: any) => t.skill === "蝎刺" && t.rule === "优先选择血量低于20%的单位"));
  ok("detonations and recoveries happen", tr.some((t: any) => t.t === "DAMAGE" && t.type === "INDIRECT" && t.src === s.id) && tr.some((t: any) => t.t === "RECOVER" && t.src === s.id));
}

sec("[9] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, s, foes, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:350:turn-end"));
  ok("BASE: hooks inert", M.KIT.target!(s, sk(s, "350_03").ir, foes) === null && await M.KIT.afterCast!(b, s, sk(s, "350_03").ir, foes[0]) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32h: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
