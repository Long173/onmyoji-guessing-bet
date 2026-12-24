// tests/betting-mechanics-28d.ts — pool kit 络新妇 270 Jorougumo (betting-jorougumo270.ts), MAX (betting) mode:
//   wiring + IR patches, Spider Mark (application, onibi-cast trigger, -20 SPD), SPD-scaled Stun, Venom, compiled KB AI,
//   full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-28d.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-jorougumo270.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;

setSkillLevelMode("MAX");
const ATK = 3000, DEF = 400, DEF_MUL = 300 / (300 + DEF);
const SURE = 100000;   // effect hit / RES that decides every contest
const unit = (shikigamiId: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: ATK, hp: 400000, def: DEF, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds: [] as number[],
});
const foe = (id: number, extra: any = {}) => unit(id, { atk: 1, ...extra });
const FOES = (extra: any = {}) => [foe(203, extra), foe(205, extra), foe(202, extra)];
async function match(own: any = {}, blue: any[] = FOES(), seed = 1) {
  const A = await assembleGuessingMatch({ _meta: { title: "t28d" }, red: [unit(270, own), unit(202), unit(203)], blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  await b.runStartup();
  const j = b.teams[0].members.find((e: any) => M.isJorougumo(e));
  return { b, j, installed, foes: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const onibiSkill = (e: any) => e.skills.find((s: any) => Number(s.cost) > 0 && s.ir?.damage?.length > 0);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, skill: any, target: any, type = "PSEUDO_TURN") => {
  await b.runPseudoTurn(e, type, { skill, target });
  await b.drainEvents();
};
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const hits = (b: any, mark: number, src: number, dst: number, type: string) =>
  (b.trace as any[]).slice(mark).filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst && t.type === type);
const putMark = (j: any, v: any, turns = 2) => v.addStatus(StatusBook.get(M.MARK_ID), j.id, 1, turns, [], 1);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["270_01", "270_02", "270_03"].every(id => bettingKitSkillOf(id)?.module === "betting-jorougumo270.ts"));
  const { b, j, installed } = await match();
  ok("installed once", installed.length === 1 && installed[0].entityId === j.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  const x = sk(j, "270_03").ir;
  ok("IR 270_03: one 83% segment, no compiled Stun", x.damage.length === 1 && x.damage[0].ratio === 83 && !x.damageSegments.length && !x.controlRefs.length);
}

sec("[1] Formulas");
{
  ok("Stun chance: gap 0 / 2 / 3 / 100 => 15 / 15 / 16 / 48%", near(M.stunChanceFor(0), 0.15) && near(M.stunChanceFor(2), 0.15) && near(M.stunChanceFor(3), 0.16) && near(M.stunChanceFor(100), 0.48));
  ok("Venom ratio: gap 0 / 20 / 50 / 90 => 136 / 163.2 / 204 / 204%", near(M.venomRatioFor(0), 1.36) && near(M.venomRatioFor(20), 1.632) && near(M.venomRatioFor(50), 2.04) && near(M.venomRatioFor(90), 2.04));
}

sec("[2] Poison Needle + Spider Mark application");
{
  const { b, j, foes } = await match({ efh: SURE });
  const hp = foes[0].hp;
  await act(b, j, sk(j, "270_01"), foes[0]);
  ok("125% ATK", near(hp - foes[0].hp, ATK * 1.25 * DEF_MUL), String(hp - foes[0].hp));
  ok("Spider Mark 2 bearer turns on the target only", st(foes[0], M.MARK_ID)?.remaining === 2 && st(foes[0], M.MARK_ID).def.durationPolicy === "TARGET_TURN" && !st(foes[1], M.MARK_ID));
  await act(b, j, sk(j, "270_01"), foes[0]);
  ok("refresh keeps one mark", foes[0].statuses.filter((s: any) => s.def.id === M.MARK_ID).length === 1);
  let landed = 0;
  const N = 400;
  const r = await match();
  for (let i = 0; i < N; i++) {
    await act(r.b, r.j, sk(r.j, "270_01"), r.foes[0]);
    const s = st(r.foes[0], M.MARK_ID);
    if (s) { landed++; r.foes[0].expireStatus(s); }
  }
  ok("60% base chance", Math.abs(landed / N - 0.6) < 0.08, String(landed / N));
  const seal = markDef({ id: "t28d:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);
  j.addStatus(seal, foes[1].id, 1, 9, [], 1);
  await act(b, j, sk(j, "270_01"), foes[1]);
  ok("passive suppression seals the mark", !st(foes[1], M.MARK_ID));
}

sec("[3] Spider Mark trigger");
{
  const { b, j, foes } = await match({ efh: SURE });
  const v = foes[2], skill = onibiSkill(v);
  ok("test foe has an onibi attack", !!skill, skill?.ir?.id);
  putMark(j, v);
  setOrbs(b, v, 8);
  let mk = b.trace.length;
  await act(b, v, sk(v, "202_01"), j);
  ok("basic attack: nothing", hits(b, mk, j.id, v.id, "INDIRECT").length === 0 && !st(v, M.SLOW_ID));
  const spd = v.prop("spd");
  mk = b.trace.length;
  await act(b, v, skill, j, "NORMAL");
  const h = hits(b, mk, j.id, v.id, "INDIRECT");
  ok("onibi skill: one indirect hit of 100% ATK", h.length === 1 && near(h[0].applied, ATK * DEF_MUL), JSON.stringify(h.map((t: any) => t.applied)));
  ok("SPD -20, still there after its own turn", near(spd - v.prop("spd"), 20) && st(v, M.SLOW_ID)?.remaining === 1, String(spd - v.prop("spd")));
  ok("mark not consumed (1 turn left)", st(v, M.MARK_ID)?.remaining === 1);
  setOrbs(b, v, 8);
  await act(b, v, skill, j);
  ok("second trigger: SPD still -20", near(spd - v.prop("spd"), 20), String(spd - v.prop("spd")));
  await act(b, v, sk(v, "202_01"), j, "NORMAL");
  ok("mark and slow gone after the next turn", !st(v, M.MARK_ID) && !st(v, M.SLOW_ID) && near(v.prop("spd"), spd));
  putMark(j, v);
  setOrbs(b, v, 0);
  mk = b.trace.length;
  await act(b, v, skill, j);
  ok("onibi-short fallback: nothing", hits(b, mk, j.id, v.id, "INDIRECT").length === 0);
}

sec("[4] Heart-Devouring Marrow Feast: Stun / mark / Venom");
{
  const { b, j, foes } = await match({ efh: SURE });
  setOrbs(b, j, 8);
  const hp = foes.map((v: any) => v.hp);
  await act(b, j, sk(j, "270_03"), foes[0], "NORMAL");
  ok("83% ATK on every enemy, no immediate Venom damage", foes.every((v: any, i: number) => near(hp[i] - v.hp, ATK * 0.83 * DEF_MUL)), foes.map((v: any, i: number) => hp[i] - v.hp).join(","));
  ok("all stunned past her turn end (1 bearer turn), all marked", foes.every((v: any) => st(v, "stun")?.remaining === 1 && !!st(v, M.MARK_ID)));
  ok("stunned => no Venom", foes.every((v: any) => !st(v, M.VENOM_ID)));
  await act(b, foes[0], null, null, "NORMAL");
  ok("the Stun costs the bearer its turn, then ends", b.trace.some((t: any) => t.t === "ACTION_PREVENTED" && t.actor === foes[0].id) && !st(foes[0], "stun"));

  // Stun impossible (p = 0.15 x ... with immune RES would block Venom too): roll until a cast leaves an unstunned enemy.
  const r = await match({ spd: 130 });
  let v: any = null;
  for (let i = 0; i < 30 && !v; i++) {
    setOrbs(r.b, r.j, 8);
    await act(r.b, r.j, sk(r.j, "270_03"), r.foes[0]);
    v = r.foes.find((f: any) => !st(f, "stun") && st(f, M.VENOM_ID)) ?? null;
  }
  ok("unstunned enemy carries Venom", !!v);
  let mk = r.b.trace.length;
  await act(r.b, v, sk(v, "203_01") ?? v.skills[0], r.j);
  ok("pseudo turn: no Venom damage", hits(r.b, mk, r.j.id, v.id, "INDIRECT").length === 0);
  mk = r.b.trace.length;
  const gap = M.spdGap(r.j, v);
  await act(r.b, v, v.skills[0], r.j, "NORMAL");
  const h = hits(r.b, mk, r.j.id, v.id, "INDIRECT");
  ok("turn end: 136% x (1 + SPD gap%)", gap === 30 && h.length === 1 && near(h[0].applied, ATK * 1.36 * 1.3 * DEF_MUL), gap + " " + JSON.stringify(h.map((t: any) => t.applied)));
  ok("Venom gone after one tick", !st(v, M.VENOM_ID));

  // The roll itself: 15% base at equal SPD, 48% at a 100-point gap.
  for (const [spd, want] of [[100, 0.15], [200, 0.48]]) {
    const q = await match({ spd });
    let n = 0;
    const N = 150;
    for (let i = 0; i < N; i++) {
      setOrbs(q.b, q.j, 8);
      await act(q.b, q.j, sk(q.j, "270_03"), q.foes[0]);
      for (const f of q.foes) { const s = st(f, "stun"); if (s) { n++; f.expireStatus(s); } f.hp = f.maxHp; }
    }
    ok("Stun rate at SPD " + spd + " = " + want, Math.abs(n / (3 * N) - want) < 0.07, String(n / (3 * N)));
  }
  const s = await match({ efh: SURE });
  setOrbs(s.b, s.j, 0);
  await act(s.b, s.j, sk(s.j, "270_03"), s.foes[0]);
  ok("onibi-short: basic attack only (mark on the target, no Stun / Venom)", s.foes.every((f: any) => !st(f, "stun") && !st(f, M.VENOM_ID)) && !!st(s.foes[0], M.MARK_ID) && !st(s.foes[1], M.MARK_ID));
}

sec("[5] AI (KB rows, compiled)");
{
  const { b, j, foes } = await match();
  const pick = () => b.skillSelector(b, j, b.enemiesOf(1 - 1))?.ir?.id;
  setOrbs(b, j, 3);
  ok("3 enemies, 3 onibi => skill 3", pick() === "270_03", String(pick()));
  setOrbs(b, j, 2);
  ok("3 enemies, 2 onibi => basic", pick() === "270_01", String(pick()));
  foes[1].alive = false; foes[2].alive = false;
  setOrbs(b, j, 5);
  ok("1 enemy, 5 onibi => basic", pick() === "270_01", String(pick()));
  setOrbs(b, j, 6);
  ok("1 enemy, 6 onibi => skill 3", pick() === "270_03", String(pick()));
  const t = await match();
  t.foes[2].hp = t.foes[2].maxHp * 0.1;
  ok("basic target: below 20% HP first", sk(t.j, "270_01").pickTarget(t.b, t.j, t.b.enemiesOf(0))?.id === t.foes[2].id);
}

sec("[6] Full battle");
{
  const A = await assembleGuessingMatch({ _meta: { title: "t28d" }, red: [unit(270, { spd: 200, efh: 84, hp: 20000 }), unit(202, { hp: 20000 }), unit(203, { hp: 20000 })],
    blue: [unit(203, { hp: 30000 }), unit(205, { hp: 30000 }), unit(202, { hp: 30000 })] } as any, { seed: 3, traceLevel: "FULL" });
  const b: any = A.battle;
  await b.run();
  const j = b.allEntities().find((e: any) => M.isJorougumo(e)), tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  for (const id of [M.MARK_ID, M.VENOM_ID, "stun"]) ok(id + " applied", tr.some((x: any) => x.t === "STATUS_APPLY" && x.src === j.id && x.status === id));
  ok("Spider Mark triggered", tr.some((x: any) => x.t === "PASSIVE_PROC" && x.actor === j.id && x.skill === "蜘蛛印记"));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, j, installed, foes } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:270:mark") && !b.bus.hasHandler("betting:270:venom"));
  ok("BASE: afterCast inert", (await M.KIT.afterCast!(b, j, sk(j, "270_03").ir, foes[0])) === false && !st(foes[0], M.VENOM_ID));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-28d: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
