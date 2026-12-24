// tests/betting-mechanics-28e.ts — pool kit 浮世青行灯 348 Wordly Aoandon (betting-wordly-aoandon348.ts), MAX (betting) mode:
//   wiring + IR patches, Fire Plunder (+1 onibi, consumed, repeat drain), onibi collection, Undying aura, onibi bar L5,
//   Lamp of Death's Decree (231 / 125, marks), free casts per 30, Final Tale at 100, AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-28e.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef } = await import(R + "compile/betting-shared.ts");
const W = await import(R + "compile/betting-wordly-aoandon348.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t28e" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = W.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const m = b.teams[0].members.find((e: any) => W.isWordly(e));
  return { b, m, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
/** Sets the pool directly: neither a gain nor a payment, so nothing is collected. */
const setOrbs = (b: any, e: any, n: number) => { b.teams[e.teamId].orbs.orb = n; };
const orbs = (b: any, e: any): number => b.teams[e.teamId].orbs.current;
const cast = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const dmgOn = (tr: any[], src: number, dst: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst);
const sumOn = (tr: any[], src: number, dst: number) => dmgOn(tr, src, dst).reduce((s: number, t: any) => s + Number(t.final ?? 0), 0);
const plunders = (list: any[]) => list.filter(W.hasPlunder).length;
// Plain foes: 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune, 206 Koi. DEF 400.
const FOES = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra), weak(203, 600000, extra)];
const RED = (extra: any = {}) => [unit(348, 60000, extra), unit(202, 30000), unit(203, 30000)];
const mark = (m: any, v: any, turns = 2) => v.addStatus(StatusBook.get(W.PLUNDER_ID), m.id, 1, turns, [], 1);
const skillOf = (e: any) => e.skills.find((s: any) => Number(s.cost) > 0);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(W.KIT));
  ok("coverage declares all three skills", ["348_01", "348_02", "348_03"].every(id => bettingKitSkillOf(id)?.module === "betting-wordly-aoandon348.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(348) === "betting-wordly-aoandon348.ts" && !!W.KIT.ruleSkill);
  const { b, m, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === m.id);
  const n = b.bus.handlers.length;
  W.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  b.teams[0].orbs.gain(1);
  ok("pools wrapped once: 1 gain = 1 collected", W.collected(m) === 1, String(W.collected(m)));
  ok("IR: 348_01 120%", sk(m, "348_01").ir.damage[0].ratioMax === 120);
  ok("IR: 348_02 gains no onibi", sk(m, "348_02").ir.orb.gain === 0);
  ok("IR: 348_03 231 / 125, no segments, cost 3", sk(m, "348_03").ir.damage.map((d: any) => d.ratio).join() === "231,125" && !sk(m, "348_03").ir.damageSegments && sk(m, "348_03").cost === 3);
  ok("no Final Tale at the start", !sk(m, W.TALE_ID));
}

sec("[1] Floating Light + Fire Plunder");
{
  const { b, m, foes } = await match(RED({ efh: 100000 }), FOES());
  setOrbs(b, m, 0); setOrbs(b, foes[0], 5);
  await cast(b, m, "348_01", foes[0]);
  const st = foes[0].statuses.find((s: any) => s.def.id === W.PLUNDER_ID);
  ok("marked, 2 bearer turns", st?.remaining === 2 && st?.def.durationPolicy === "TARGET_TURN", JSON.stringify({ rem: st?.remaining }));
  ok("first application drains nothing", orbs(b, foes[0]) === 5 && W.collected(m) === 0);
  const s = skillOf(foes[0]), base = Number(s.cost);
  ok("marked: skill +1, basic +0", bettingCostOf(b, foes[0], s) === base + 1 && bettingCostOf(b, foes[0], sk(foes[0], "203_01")) === 0, String(bettingCostOf(b, foes[0], s)));
  ok("IR object accepted by the cost hook too", bettingCostOf(b, foes[0], s.ir) === base + 1);
  await cast(b, m, "348_01", foes[0]);
  ok("re-applied: 2 onibi drained and collected", orbs(b, foes[0]) === 3 && W.collected(m) === 2, JSON.stringify([orbs(b, foes[0]), W.collected(m)]));
  await cast(b, foes[0], "203_01", m);
  ok("the bearer's basic attack keeps the mark", W.hasPlunder(foes[0]) && W.collected(m) === 2);
  setOrbs(b, foes[0], 8);
  await cast(b, foes[0], s.ir.id, m);
  ok("skill cast: pays +1, mark removed, all of it collected (L4)", !W.hasPlunder(foes[0]) && W.collected(m) === 2 + base + 1, JSON.stringify([W.collected(m), orbs(b, foes[0])]));
  const c = W.collected(m);
  await cast(b, foes[0], s.ir.id, m);
  ok("unmarked cast: nothing collected", W.collected(m) === c);
  mark(m, foes[0]); setOrbs(b, foes[0], 0);
  await cast(b, foes[0], s.ir.id, m);
  ok("onibi-short fallback keeps the mark", W.hasPlunder(foes[0]) && W.collected(m) === c);
  const r = await match(RED(), FOES({ efr: 1e9 }));
  await cast(r.b, r.m, "348_01", r.foes[0]);
  ok("resisted: no mark", !W.hasPlunder(r.foes[0]));
}

sec("[2] Collection, Undying, onibi bar");
{
  const { b, m, foes, allies } = await match(RED(), FOES());
  const base = allies.map((a: any) => [a.prop("atk"), a.prop("def")]);
  const foeAtk = foes[0].prop("atk");
  setOrbs(b, m, 6);
  b.teams[0].orbs.gain(5);
  ok("gain 5 at 6/8: 5 collected (overflow included)", W.collected(m) === 5 && orbs(b, m) === 8, String(W.collected(m)));
  ok("every ally +5% ATK and DEF, enemies nothing", allies.every((a: any, i: number) => near(a.prop("atk"), base[i][0] * 1.05) && near(a.prop("def"), base[i][1] * 1.05)) && foes[0].prop("atk") === foeAtk);
  ok("Undying shows 5 stacks", m.statuses.find((s: any) => s.def.id === W.UNDYING_ID)?.stacks === 5);
  b.teams[1].orbs.gain(2);
  ok("enemy gains are not collected", W.collected(m) === 5);
  const allySkill = skillOf(allies[1]);
  setOrbs(b, m, 8);
  const gained = Number(allySkill.ir.orb?.gain ?? 0);
  await cast(b, allies[1], allySkill.ir.id, foes[0]);
  ok("ally skill cast: +1 (L3)", W.collected(m) === 6 + gained, String(W.collected(m)));
  await cast(b, allies[1], "202_01", foes[0]);
  ok("ally basic: nothing", W.collected(m) === 6 + gained);
  setOrbs(b, m, 8);
  await cast(b, m, "348_03", foes[0]);
  ok("her own cast: nothing", W.collected(m) === 6 + gained, String(W.collected(m)));

  const pool = b.teams[0].orbs;
  pool.gauge = 3; pool.cycle = 0; pool.pendingReward = 0; setOrbs(b, m, 0); setOrbs(b, foes[0], 0);   // nothing to drain
  const before = W.collected(m);
  await b.runTurn(m, "NORMAL");
  ok("her turn end pushes 1 extra slot: 3 + 1 + 1 fills the bar", pool.gauge === 0 && pool.cycle === 1, JSON.stringify(pool.snapshot()));
  ok("bar reward 3 + 1 (L5), collected", orbs(b, m) === 4 && W.collected(m) === before + 4, JSON.stringify([orbs(b, m), W.collected(m) - before]));

  const seal = markDef({ id: "t28e:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  const n = W.collected(m);
  const sealed = m.addStatus(seal, foes[1].id, 1, 5, [], 1);
  pool.gain(3);
  ok("passive suppression stops the collection", W.collected(m) === n && pool.rewardForCycle() === 3);
  m.expireStatus(sealed);
}

sec("[3] Death and revival keep Undying");
{
  const { b, m, foes, allies } = await match(RED(), FOES());
  const base = allies[1].prop("atk");
  b.teams[0].orbs.gain(10);
  await b.damage(foes[0], m, 1e12, "TRUE");
  await b.drainEvents();
  ok("dead: aura gone, gains not collected", !m.alive && near(allies[1].prop("atk"), base));
  b.teams[0].orbs.gain(5);
  await b.revive(m, 1000);
  ok("revived: 10 stacks and the aura are back", W.undying(m) === 10 && m.statuses.find((s: any) => s.def.id === W.UNDYING_ID)?.stacks === 10 && near(allies[1].prop("atk"), base * 1.1), String(allies[1].prop("atk") / base));
}

sec("[4] Lamp of Death's Decree");
{
  const { b, m, foes } = await match(RED({ efh: 100000 }), FOES());
  setOrbs(b, m, 3); setOrbs(b, foes[0], 8);
  mark(m, foes[1]);
  let mk = b.trace.length;
  await cast(b, m, "348_03", foes[0]);
  const tr = since(b, mk);
  ok("3 onibi paid, every enemy hit once", orbs(b, m) === 0 && foes.every((f: any) => dmgOn(tr, m.id, f.id).length === 1));
  const r = sumOn(tr, m.id, foes[0].id) / sumOn(tr, m.id, foes[2].id);
  ok("ratio 231 / 125", near(r, 231 / 125, 1e-3), r.toFixed(4));
  ok("target and the two unmarked others marked (unmarked first): no drain", plunders(foes) === 4 && orbs(b, foes[0]) === 8, JSON.stringify([plunders(foes), orbs(b, foes[0])]));
  setOrbs(b, m, 3);
  await cast(b, m, "348_03", foes[0]);
  ok("everybody marked: 3 re-applications drain 6", orbs(b, foes[0]) === 2 && W.collected(m) === 6, JSON.stringify([orbs(b, foes[0]), W.collected(m)]));
  setOrbs(b, m, 0);
  mk = b.trace.length;
  await cast(b, m, "348_03", foes[2]);
  ok("onibi-short: only the basic attack", dmgOn(since(b, mk), m.id, foes[0].id).length === 0 && dmgOn(since(b, mk), m.id, foes[2].id).length === 1);
  const q = await match(RED(), FOES({ efr: 1e9 }));
  setOrbs(q.b, q.m, 3);
  await cast(q.b, q.m, "348_03", q.foes[0]);
  ok("full RES: only the selected target is marked (必定)", W.hasPlunder(q.foes[0]) && plunders(q.foes) === 1);
}

sec("[5] Every 30: a free Lamp of Death's Decree");
{
  const { b, m, foes } = await match(RED(), FOES({ efr: 1e9 }));
  setOrbs(b, m, 0); setOrbs(b, foes[0], 0);
  W.collect(b, m, 29, "test");
  let mk = b.trace.length;
  await b.drainEvents();
  ok("29: nothing", dmgOn(since(b, mk), m.id, foes[0].id).length === 0);
  mk = b.trace.length;
  W.collect(b, m, 1, "test");
  await b.drainEvents();
  let tr = since(b, mk);
  ok("30: one free cast, no onibi paid", tr.filter((t: any) => t.t === "SUBCAST" && t.actor === m.id).length === 1 && !tr.some((t: any) => t.t === "ORB_PAY") && foes.every((f: any) => dmgOn(tr, m.id, f.id).length === 1));
  mk = b.trace.length;
  W.collect(b, m, 60, "test");
  await b.drainEvents();
  ok("+60: two free casts", since(b, mk).filter((t: any) => t.t === "SUBCAST" && t.actor === m.id).length === 2);
  const stun = markDef({ id: "t28e:stun", name: "眩晕", category: StatusCategory.DEBUFF_STATE, preventsAction: true, dispellable: true, removable: true, desc: "test stun" } as any, StatusBook);
  const st = m.addStatus(stun, foes[1].id, 1, 5, [], 1);
  mk = b.trace.length;
  W.collect(b, m, 30, "test");
  await b.drainEvents();
  m.expireStatus(st);
  await b.drainEvents();
  ok("controlled: the free cast is lost", !since(b, mk).some((t: any) => t.t === "DAMAGE" && t.src === m.id));
}

sec("[6] Fleeting World's Final Tale");
{
  const { b, m, foes } = await match(RED(), FOES({ efr: 1e9 }));
  setOrbs(b, foes[0], 0);
  setOrbs(b, m, 3);
  let mk = b.trace.length;
  await cast(b, m, "348_01", foes[1]);
  const basic = sumOn(since(b, mk), m.id, foes[1].id);   // 120%, no Undying yet
  W.collect(b, m, 99, "test");
  await b.drainEvents();
  ok("99: locked", !sk(m, W.TALE_ID));
  W.collect(b, m, 21, "test");
  await b.drainEvents();
  ok("120: unlocked, cost 3, Undying capped at 100", sk(m, W.TALE_ID)?.cost === 3 && W.undying(m) === 100 && W.collected(m) === 120, JSON.stringify([W.undying(m), W.collected(m)]));
  const costOf = (s: any) => bettingCostOf(b, m, s);
  setOrbs(b, m, 3);
  ok("AI: unlocked => Final Tale", W.KIT.ruleSkill!(b, m, costOf)!.skill.name === W.TALE_NAME);
  setOrbs(b, m, 2);
  ok("AI: onibi short => basic", W.KIT.ruleSkill!(b, m, costOf)!.skill.ir.id === "348_01");
  setOrbs(b, m, 0);
  await cast(b, m, W.TALE_ID, foes[0]);
  ok("onibi-short: nothing consumed", W.collected(m) === 120 && !!sk(m, W.TALE_ID));
  setOrbs(b, m, 3);
  for (const f of foes) f.hp = f.maxHp;
  mk = b.trace.length;
  await cast(b, m, W.TALE_ID, foes[0]);
  const tr = since(b, mk);
  ok("4 hits on every enemy, 3 onibi paid", foes.every((f: any) => dmgOn(tr, m.id, f.id).length === 4) && orbs(b, m) === 0);
  const want = 4 * (1200 / 4) / 120 * 2;   // 4 hits, split over 4 enemies, ATK doubled by 100 Undying
  const r = sumOn(tr, m.id, foes[1].id) / basic;
  ok("1200% split over 4 enemies, x2 ATK", near(r, want, 1e-2), r.toFixed(4) + " want " + want);
  ok("counter consumed, skill gone, Undying kept", W.collected(m) === 0 && !sk(m, W.TALE_ID) && W.undying(m) === 100);
  setOrbs(b, m, 3);
  ok("AI: locked again => Lamp of Death's Decree", W.KIT.ruleSkill!(b, m, costOf)!.skill.ir.id === "348_03");
}

sec("[7] Full battle");
{
  const { b, m } = await match([unit(348, 60000, { spd: 130, efh: 100 }), unit(202, 60000), unit(203, 60000), unit(205, 60000)],
    [unit(203, 200000, { atk: 500 }), unit(205, 200000, { atk: 500 }), unit(202, 200000, { atk: 500 }), unit(203, 200000, { atk: 500 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === m.id);
  ok("battle finishes", b.winner !== undefined && b.winner !== null, "winner " + b.winner + ", turns " + b.turn);
  ok("AI rows hand-written, skill 3 chosen", dec.length > 0 && dec.every((x: any) => String(x.rule ?? "").includes("浮世青行灯")) && dec.some((x: any) => x.chosen === "告死暝灯"), [...new Set(dec.map((x: any) => x.chosen))].join(","));
  const tgt = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === m.id && x.skill === "告死暝灯");
  ok("skill 3 target rule compiled (> 40% HP)", tgt.some((x: any) => x.rule === "优先选择血量高于40%的单位" && x.applied), JSON.stringify(tgt[0] ?? {}).slice(0, 200));
  const tgt1 = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === m.id && x.skill === "浮光");
  ok("basic target rule compiled (< 20% HP)", tgt1.every((x: any) => x.rule === "优先选择血量低于20%的单位"), tgt1.length + " rows");
  ok("free casts happen", tr.some((x: any) => x.t === "SUBCAST" && x.actor === m.id));
  ok("Final Tale cast in a real battle", tr.some((x: any) => x.t === "ONIBI_CONSUMED" && x.actor === m.id));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, m, installed } = await match(RED(), FOES());
  b.teams[0].orbs.gain(5);
  ok("BASE: nothing installed or collected", installed.length === 0 && W.collected(m) === 0 && !b.bus.hasHandler("betting:348:cast"));
  ok("BASE: hooks inert", W.KIT.damageHook!(sk(m, "348_03").ir) === null && W.KIT.ruleSkill!(b, m, () => 0) === null && W.KIT.cost!(b, m, sk(m, "348_03"), 3) === 3);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-28e: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
