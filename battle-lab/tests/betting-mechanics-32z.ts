// tests/betting-mechanics-32z.ts — pool kit 武士之灵 222 Warrior Soul (betting-warrior-soul222.ts), MAX (betting) mode:
//   wiring + IR patches, 130% on all enemies, 亡魂附身 (contest, 3 turns, -40% effect HIT), its blast (65% x turns left,
//   healing -40% for 2 turns) when the bearer pays onibi, dispel => -1 onibi, passive suppression, two copies, compiled KB AI,
//   full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32z.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-warrior-soul222.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t32z" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isWarriorSoul(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(222, 60000, { efh: 10000, ...extra }), unit(205, 60000), unit(203, 60000)];
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(215, 800000, extra), weak(200, 700000, extra)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
/** An onibi skill of a filler unit with its cost. */
const paid = (e: any) => e.skills.find((s: any) => Number(s.cost) > 0);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, skill: any, target: any, type = "NORMAL", free = false) => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill, target, free });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const wrath = (b: any, k: any, type = "NORMAL") => { setOrbs(b, k, 3); return act(b, k, sk(k, "222_03"), b.teams[1].members[0], type); };
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hits = (tr: any[], src: any, dst: any = null) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && (!dst || t.dst === dst.id));
const pct = (t: any, k: any) => Math.round(t.breakdown.base * t.breakdown.rate / k.prop("atk") * 1000) / 10;
const seq = (tr: any[], k: any, v: any = null) => hits(tr, k, v).map(t => pct(t, k) + (t.type === "INDIRECT" ? "i" : "")).join();
const turnsLeft = (v: any, k: any) => v.statuses.find((s: any) => s.def.id === M.POSSESSION_ID && s.sourceId === k.id)?.remaining ?? 0;
const seal = () => markDef({ id: "t32z:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);
/** Dispel through the engine's events, as every dispelling skill does. */
const dispel = async (b: any, v: any, by: string, src: any) => {
  const gone = v.dispel(M.POSSESSION_ID);
  if (gone) b.queueEvent(EV.STATUS_REMOVE, { battle: b, entity: v, status: M.POSSESSION_ID, name: "亡魂附身", by, side: "ALLY", what: "DEBUFF", src: src.id, skill: "test" }, v.id, v.teamId);
  await b.drainEvents();
  return gone;
};

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["222_01", "222_02", "222_03"].every(id => bettingKitSkillOf(id)?.module === "betting-warrior-soul222.ts"));
  ok("compiled KB AI kept", bettingAiRuleOf(222) === null && !M.KIT.ruleSkill && !M.KIT.target);
  const { b, k, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
}

sec("[1] 不甘之怒: 130% on all enemies + 亡魂附身 for 3 turns");
{
  const { b, k, foes } = await match(RED(), FOES3({ efh: 50 }));
  const tr = await wrath(b, k);
  ok("130% normal once on each", foes.every(f => seq(tr, k, f) === "130"), seq(tr, k));
  ok("亡魂附身 on each, 3 turns, no compiled one", foes.every(f => turnsLeft(f, k) === 3 && !f.hasStatus("2226_1")), foes.map(f => turnsLeft(f, k)).join());
  ok("effect HIT 50% => 10%", foes.every(f => near(f.prop("efh"), 0.1)), String(foes[0].prop("efh")));
  ok("no healing reduction yet", foes.every(f => near(f.prop("healDown"), 0)));
  await act(b, foes[0], sk(foes[0], "203_01"), k);
  ok("bearer's own turns count", turnsLeft(foes[0], k) === 2 && turnsLeft(foes[1], k) === 3);
  await wrath(b, k);
  ok("recast refreshes to 3, -40% does not add up", turnsLeft(foes[0], k) === 3 && near(foes[0].prop("efh"), 0.1), String(foes[0].prop("efh")));
  for (let i = 0; i < 3; i++) await act(b, foes[0], sk(foes[0], "203_01"), k);
  ok("gone after 3 turns without onibi, no blast", turnsLeft(foes[0], k) === 0 && near(foes[0].prop("efh"), 0.5) && near(foes[0].prop("healDown"), 0) && hits(b.trace, k, foes[0]).length === 2);
  const fb = await act(b, k, sk(k, "222_03"), foes[0], "PSEUDO_TURN");
  ok("onibi-short: basic 125%, nothing applied", seq(fb, k) === "125" && turnsLeft(foes[0], k) === 0, seq(fb, k));
}
{
  let landed = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const { b, k, foes } = await match(RED({ efh: 0 }), FOES3({ efr: 100 }), seed);
    await wrath(b, k);
    landed += foes.filter(f => turnsLeft(f, k) > 0).length;
  }
  ok("100% base chance against 100% effect RES: about half of 120", landed > 40 && landed < 80, String(landed));
}

sec("[2] The bearer pays onibi: removed, 65% x turns left indirect, healing -40% for 2 turns");
{
  const { b, k, foes } = await match(RED(), FOES3());
  await wrath(b, k);
  setOrbs(b, foes[1], 8);
  const tr = await act(b, foes[1], paid(foes[1]), k);
  ok("3 turns left: one 195% indirect hit on the caster only", seq(tr, k) === "195i" && hits(tr, k, foes[1]).length === 1, seq(tr, k));
  ok("after the skill was cast", tr.findIndex(t => t.t === "SKILL_CAST") < tr.findIndex(t => t.t === "DAMAGE" && t.src === k.id));
  ok("亡魂附身 gone, healing -40%", turnsLeft(foes[1], k) === 0 && near(foes[1].prop("healDown"), 0.4));
  await act(b, foes[1], sk(foes[1], "215_01"), k);
  ok("healing -40% through the next turn", near(foes[1].prop("healDown"), 0.4));
  await act(b, foes[1], sk(foes[1], "215_01"), k);
  ok("over after 2 turns", near(foes[1].prop("healDown"), 0));
  await act(b, foes[2], sk(foes[2], "200_01"), k);
  await act(b, foes[2], sk(foes[2], "200_01"), k);
  setOrbs(b, foes[2], 8);
  const one = await act(b, foes[2], paid(foes[2]), k);
  ok("1 turn left: 65%", seq(one, k) === "65i", seq(one, k));
  await act(b, foes[0], sk(foes[0], "203_01"), k);
  setOrbs(b, foes[0], 8);
  const free = await act(b, foes[0], paid(foes[0]), k, "NORMAL", true);
  ok("a free cast consumes no onibi: nothing", hits(free, k).length === 0);
}
{
  const { b, k, foes } = await match(RED(), FOES3());
  await wrath(b, k);
  k.alive = false; k.dead = true; k.hp = 0;
  setOrbs(b, foes[1], 8);
  ok("the status goes on after Warrior Soul is defeated", seq(await act(b, foes[1], paid(foes[1]), foes[1]), k) === "195i");
}

sec("[3] Dispelled: the bearer's team loses 1 onibi (L5 of the passive)");
{
  const { b, k, foes } = await match(RED(), FOES3());
  await wrath(b, k);
  setOrbs(b, foes[0], 5);
  ok("dispel: 5 => 4", await dispel(b, foes[0], "DISPEL", foes[2]) && b.teams[1].orbs.current === 4, String(b.teams[1].orbs.current));
  ok("no blast", hits(b.trace, k, foes[0]).length === 1);
  k.addStatus(seal(), foes[0].id, 1, 99, [], 1);
  await dispel(b, foes[1], "DISPEL", foes[2]);
  ok("passive sealed: no onibi lost", b.teams[1].orbs.current === 4);
  const r = await match(RED(), FOES3({ efh: 50 }));
  r.k.addStatus(seal(), r.foes[0].id, 1, 99, [], 1);
  await wrath(r.b, r.k);
  ok("passive sealed at the cast: 亡魂附身 without -40% effect HIT", turnsLeft(r.foes[0], r.k) === 3 && near(r.foes[0].prop("efh"), 0.5));
}

sec("[4] Two copies in a team, one on the other side");
{
  const { b, foes, allies } = await match([unit(222, 60000, { efh: 10000 }), unit(222, 60000, { efh: 10000 }), unit(203, 60000)], [weak(222, 900000), weak(215, 900000), weak(200, 900000)]);
  await wrath(b, allies[0]);
  await act(b, foes[1], sk(foes[1], "215_01"), allies[0]);
  await wrath(b, allies[1]);
  ok("separate turn counts", turnsLeft(foes[1], allies[0]) === 2 && turnsLeft(foes[1], allies[1]) === 3);
  setOrbs(b, foes[1], 5);
  await dispel(b, foes[1], "DISPEL", foes[2]);
  ok("one dispel costs 1 onibi", b.teams[1].orbs.current === 4, String(b.teams[1].orbs.current));
  setOrbs(b, foes[0], 8);
  const tr = await act(b, foes[0], sk(foes[0], "222_03"), allies[0]);
  ok("the enemy copy pays onibi: each status blasts once", seq(tr, allies[0]) === "195i" && seq(tr, allies[1]) === "195i", seq(tr, allies[0]) + "/" + seq(tr, allies[1]));
}

sec("[5] AI (compiled KB rows) and full battle");
{
  const turn = async (orbs: number, low: boolean) => {
    const { b, k, foes } = await match(RED(), FOES3());
    if (low) foes[2].hp = foes[2].maxHp * 0.15;
    setOrbs(b, k, orbs);
    const mark = b.trace.length;
    await b.runTurn(k, "NORMAL");
    const tr = b.trace.slice(mark) as any[];
    return { d: tr.find(t => t.t === "AI_DECISION" && t.actor === k.id), k, foes, tr };
  };
  const a = await turn(3, false);
  ok("3 onibi => 不甘之怒 on all", a.d?.chosen === "不甘之怒" && hits(a.tr, a.k).length === 3, JSON.stringify(a.d ?? {}).slice(0, 160));
  const c = await turn(0, true);
  ok("0 onibi => 125% basic on the enemy below 20% HP", seq(c.tr, c.k, c.foes[2]) === "125", JSON.stringify(c.tr.find(t => t.t === "AI_TARGET") ?? {}).slice(0, 200));

  const { b, k } = await match([unit(222, 60000, { spd: 130 }), unit(205, 60000), unit(203, 60000)], [unit(203, 60000), unit(205, 60000), unit(200, 60000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("不甘之怒 and a blast both seen", tr.some(t => t.t === "ORB_PAY" && t.actor === k.id) && tr.some(t => t.t === "DAMAGE" && t.src === k.id && t.type === "INDIRECT"));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:222:paid"));
  ok("BASE: hook inert", M.KIT.damageHook!(sk(k, "222_03").ir) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32z: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
