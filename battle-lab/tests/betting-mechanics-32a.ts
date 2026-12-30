// tests/betting-mechanics-32a.ts — pool kit 神酿星熊童子 578 Ambrosial Hoshiguma Doji (betting-hoshiguma578.ts), MAX mode:
//   wiring + IR patches, basic Confusion, 宾主尽欢 (dispels, Boldness, Seal, driven basic attacks), the barrier (turn count,
//   Confusion rolls, cap, riders), random Confusion target, AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32a.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-hoshiguma578.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const SURE = 100000, NEVER = 10000000;   // effect hit that always lands / effect RES that always resists
const RED = (extra: any = {}) => [unit(578, 60000, { efh: SURE, ...extra }), unit(202, 60000, { atk: 2000 }), unit(203, 60000, { atk: 5000 })];
const BLUE = (extra: any = {}) => [unit(203, 900000, extra), unit(205, 800000, { atk: 4000, ...extra }), unit(202, 700000, { atk: 2000, ...extra })];
async function match(red = RED(), blue = BLUE(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t32a" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const h = b.teams[0].members.find((e: any) => M.isAmbrosial(e));
  return { b, h, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const basic = (e: any) => e.skills.find((s: any) => s.cost === 0);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target }); await b.drainEvents(); };
/** One real turn with a forced action. */
const turn = async (b: any, e: any, target: any, skill = basic(e)) => { await b.runPseudoTurn(e, "NORMAL", { skill, target }); await b.drainEvents(); };
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const confuse = async (b: any, src: any, e: any, turns = 3) => { e.addStatus(bearerTurnControl("confuse"), src.id, 1, turns, [], 1); await b.drainEvents(); };
const plain = (id: string, category: any) => markDef({ id: "t32a:" + id, name: id, category, dispellable: true, removable: true, desc: "test " + id } as any, StatusBook);
const closeBarrier = (b: any) => { b.fields = []; };

sec("[0] Wiring");
{
  ok("kit in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares the three skills + AI", ["578_01", "578_02", "578_03"].every(id => bettingKitSkillOf(id)?.module === "betting-hoshiguma578.ts") && bettingAiRuleOf(578) === "betting-hoshiguma578.ts");
  const { b, h, installed } = await match();
  ok("installed once", installed.length === 1 && installed[0].entityId === h.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: basic 120%, 578_02 purge empty, 578_03 field removed", sk(h, "578_01").ir.damage[0].ratioMax === 120 && sk(h, "578_02").ir.purge.length === 0 && !sk(h, "578_03").ir.field);
  ok("L5: barrier open at battle start, 2 of her turns, no onibi used", M.barrierOf(b, 0)?.ownerTurnsLeft === 2 && !b.trace.some((t: any) => t.t === "ORB_PAY"));
}

sec("[1] 小醉怡情: 40% Confusion");
{
  const { b, h, foes } = await match();
  closeBarrier(b);
  await cast(b, h, "578_01", foes[0]);
  const c = st(foes[0], "confuse");
  ok("lands with a huge effect hit, 1 bearer turn", c?.remaining === 1 && c.def.durationPolicy === "TARGET_TURN");
  const roll = b.trace.filter((t: any) => t.t === "STATUS_APPLY" && t.status === "confuse");
  ok("no barrier: no crit-damage rider", roll.length === 1 && !st(foes[0], M.CRIT_ID));
  let landed = 0;
  for (let s = 1; s <= 200; s++) {
    const r = await match(RED({ efh: 0 }), BLUE(), s);
    await cast(r.b, r.h, "578_01", r.foes[0]);
    if (st(r.foes[0], "confuse")) landed++;
  }
  ok("about 40% without effect hit", landed > 55 && landed < 105, landed + "/200");
}

sec("[2] 宾主尽欢");
{
  const { b, h, foes, allies } = await match();
  setOrbs(b, h, 8);
  const v = foes[0];
  allies[1].addStatus(plain("debuff", StatusCategory.DEBUFF_STATE), v.id, 1, 5, [], 1);
  allies[1].addStatus(bearerTurnControl("silence"), v.id, 1, 5, [], 1);
  for (const n of ["b1", "b2", "b3"]) v.addStatus(plain(n, StatusCategory.BUFF_STATE), v.id, 1, 5, [], 1);
  const before = b.teams[0].orbs.current, mk = b.trace.length;
  await cast(b, h, "578_02", v);
  const tr = since(b, mk);
  ok("2 onibi", before - b.teams[0].orbs.current === 2);
  ok("ally: only the control dispelled", !st(allies[1], "silence") && !!st(allies[1], "t32a:debuff"));
  ok("Boldness on every ally, 2 turns", allies.every((a: any) => st(a, M.BOLD_ID)?.remaining === 2));
  ok("Seal 2 turns, souls off", st(v, M.SEAL_ID)?.remaining === 2 && st(v, M.SEAL_ID).def.suppressSoul === true);
  ok("2 of 3 buffs dispelled", ["b1", "b2", "b3"].filter(n => st(v, "t32a:" + n)).length === 1);
  const ch = tr.filter((t: any) => t.t === "CHALLENGE");
  ok("highest-ATK ally attacks, nobody else", ch.length === 1 && ch[0].actor === allies[2].id && tr.some((t: any) => t.t === "DAMAGE" && t.src === allies[2].id && t.dst === v.id));
  ok("she deals no damage herself", !tr.some((t: any) => t.t === "DAMAGE" && t.src === h.id));

  // L4: Confused enemies; the target itself never counts; a stunned ally is passed over
  for (const f of foes) await confuse(b, h, f);
  allies[2].addStatus(bearerTurnControl("stun"), v.id, 1, 5, [], 1);
  const mk2 = b.trace.length;
  await cast(b, h, "578_02", foes[1]);
  const ch2 = since(b, mk2).filter((t: any) => t.t === "CHALLENGE");
  ok("next ally drives, then the highest-ATK other Confused enemy", ch2.length === 2 && ch2[0].actor === allies[1].id && ch2[1].actor === foes[0].id && ch2[1].target === foes[1].id, JSON.stringify(ch2));
  ok("the Confused enemy hurts its own ally", since(b, mk2).some((t: any) => t.t === "DAMAGE" && t.src === foes[0].id && t.dst === foes[1].id));

  setOrbs(b, h, 1);
  const mk3 = b.trace.length;
  await cast(b, h, "578_02", foes[2]);
  ok("onibi short: basic only", !since(b, mk3).some((t: any) => t.t === "CHALLENGE") && !st(foes[2], M.SEAL_ID) && since(b, mk3).some((t: any) => t.t === "DAMAGE" && t.src === h.id));
}

sec("[3] Barrier turns");
{
  const { b, h, foes } = await match();
  await turn(b, foes[0], h);
  ok("enemy turn does not count", M.barrierOf(b, 0)?.ownerTurnsLeft === 2);
  await turn(b, h, foes[0]);
  ok("after her 1st turn: 1 left", M.barrierOf(b, 0)?.ownerTurnsLeft === 1);
  await turn(b, h, foes[0]);
  ok("after her 2nd turn: gone", !M.barrierOf(b, 0));
  setOrbs(b, h, 3);
  await turn(b, h, h, sk(h, "578_03"));
  ok("cast in her turn: 3 onibi, 2 later turns", b.teams[0].orbs.current <= 1 && M.barrierOf(b, 0)?.ownerTurnsLeft === 2, String(M.barrierOf(b, 0)?.ownerTurnsLeft));
  h.hp = 0; h.hpZero = true;
  await b.resolveLethal(h, foes[0].id);
  ok("closed when she dies", !h.alive && !M.barrierOf(b, 0));
}

sec("[4] Confusion at turn end + riders");
{
  const { b, h, foes, allies } = await match();
  await turn(b, foes[0], h);
  ok("enemy Confused through its next turn, -40 points crit damage 2 turns", st(foes[0], "confuse")?.remaining === 1 && st(foes[0], M.CRIT_ID)?.remaining === 2
    && near(foes[0].prop("crid"), foes[1].prop("crid") - 0.4), JSON.stringify([st(foes[0], "confuse")?.remaining, st(foes[0], M.CRIT_ID)?.remaining, foes[0].prop("crid"), foes[1].prop("crid")]));
  await turn(b, foes[0], h);
  ok("debuff refreshed, not stacked", st(foes[0], M.CRIT_ID)?.remaining === 2 && near(foes[0].prop("crid"), foes[1].prop("crid") - 0.4));
  for (let i = 0; i < 3; i++) await turn(b, foes[0], h);
  const lands = () => b.trace.filter((t: any) => t.t === "STATUS_APPLY" && t.status === "confuse" && t.dst === foes[0].id).length;
  ok("at most 3 before her next turn", lands() === 3, String(lands()));
  ok("debuff runs out 2 turns after the last Confusion", near(foes[0].prop("crid"), foes[1].prop("crid")));
  await turn(b, h, foes[1]);
  ok("she stays free of Confusion", !st(h, "confuse"));
  await turn(b, foes[0], h);
  ok("limit restarts on her turn", lands() === 4, String(lands()));

  setPos(b, allies[1], 0);
  await turn(b, allies[1], foes[2]);
  ok("ally Confused too, 30% less damage taken 2 turns", !!st(allies[1], "confuse") && st(allies[1], M.CUT_ID)?.remaining === 2 && near(allies[1].prop("dmgTakenD"), -0.3));
  const p0 = pos(b, allies[1]);
  setOrbs(b, h, 2);
  await cast(b, h, "578_02", foes[2]);
  ok("dispelled => +25% bar", !st(allies[1], "confuse") && near(pos(b, allies[1]) - p0, GOAL * 0.25, 1e-6), String((pos(b, allies[1]) - p0) / GOAL));
  const p1 = pos(b, allies[1]);
  await confuse(b, foes[0], allies[1]);
  ok("Boldness: used, Confusion gone at once, no second +25%", !st(allies[1], M.BOLD_ID) && !st(allies[1], "confuse") && near(pos(b, allies[1]), p1));
  await confuse(b, foes[0], h);
  ok("she is immune in her barrier (no Boldness used)", !st(h, "confuse") && !!st(h, M.BOLD_ID));
  closeBarrier(b);
  for (const s of [...h.statuses]) h.expireStatus(s);
  await confuse(b, foes[0], h);
  ok("no barrier: she can be Confused", !!st(h, "confuse"));

  const r = await match(RED(), BLUE({ efr: NEVER }));
  await turn(r.b, r.foes[0], r.h);
  ok("effect RES resists the roll", !st(r.foes[0], "confuse"));
}

sec("[5] Confused unit's own turn: random target of the field");
{
  const { b, h, foes, allies } = await match();
  closeBarrier(b);
  const hit = new Set<number>();
  for (let i = 0; i < 60; i++) {
    await confuse(b, h, foes[0], 2);
    const mk = b.trace.length;
    await b.runPseudoTurn(foes[0], "NORMAL");
    for (const t of since(b, mk)) if (t.t === "PASSIVE_PROC" && t.skill === "混乱") hit.add(t.target);
    for (const e of [...foes, ...allies]) e.hp = e.maxHp;
  }
  ok("both sides hit, never itself", foes.slice(1).every((f: any) => hit.has(f.id)) && allies.some((a: any) => hit.has(a.id)) && !hit.has(foes[0].id), [...hit].join(","));
  for (const s of [...foes[0].statuses]) foes[0].expireStatus(s);
  await confuse(b, allies[1], foes[0], 2);
  const mk = b.trace.length;
  await b.runPseudoTurn(foes[0], "NORMAL");
  ok("Confusion from another unit: random target too", since(b, mk).some((t: any) => t.t === "PASSIVE_PROC" && t.skill === "混乱"));
}

sec("[6] AI");
{
  const { b, h } = await match();
  const costOf = (s: any) => Number(s?.ir?.orb?.cost ?? 0);
  const pick = () => M.KIT.ruleSkill!(b, h, costOf)!.skill.ir.id;
  setOrbs(b, h, 2);
  ok("barrier up, 2 onibi => 578_02", pick() === "578_02");
  setOrbs(b, h, 1);
  ok("barrier up, 1 onibi => basic", pick() === "578_01");
  closeBarrier(b);
  setOrbs(b, h, 3);
  ok("no barrier, 3 onibi => 578_03", pick() === "578_03");
  setOrbs(b, h, 2);
  ok("no barrier, 2 onibi => basic", pick() === "578_01");
}

sec("[7] Full battle");
{
  const { b, h } = await match([unit(578, 23745, { atk: 2710, spd: 192, efh: 48 }), unit(202, 60000, { atk: 5000 }), unit(203, 60000)],
    [unit(203, 60000), unit(205, 60000), unit(202, 60000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = new Set(tr.filter(x => x.t === "AI_DECISION" && x.actor === h.id).map(x => x.chosen));
  ok("AI casts 宾主尽欢 and 饮过三巡", dec.has("宾主尽欢") && dec.has("饮过三巡"), [...dec].join(","));
  const tgt = tr.filter(x => x.t === "AI_TARGET" && x.actor === h.id && x.skill === "宾主尽欢");
  ok("宾主尽欢 aims at enemies with the KB rule", tgt.length > 0 && tgt.every(x => x.pool === "ENEMY" && x.rule === "优先选择血量低于20%的单位"), JSON.stringify(tgt[0] ?? {}).slice(0, 200));
  ok("Confusion landed on both sides", [0, 1].every(t => tr.some(x => x.t === "STATUS_APPLY" && x.status === "confuse" && x.src === h.id && b.teamOf(x.dst) === t)));
}

sec("[8] BASE mode");
{
  setSkillLevelMode("BASE");
  const { b, h, installed } = await match();
  ok("nothing installed, hooks inert", installed.length === 0 && !b.bus.hasHandler("betting:578:turn-end") && M.KIT.ruleSkill!(b, h, () => 0) === null
    && await M.KIT.afterCast!(b, h, { id: "578_03" } as any, h) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32a: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
