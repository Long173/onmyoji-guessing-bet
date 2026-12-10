// tests/betting-mechanics-27c.ts — pool kit 孟婆 215 Mouba (betting-mouba.ts), MAX (betting) mode:
//   wiring + IR patches, Medicinal Soup shield bonus, Soup Basin Ram passive (+5% bar on enemy basics, sealed by
//   passive suppression) and cast (158%, bearer-turn Silence, 40% push), Fall from the Sky (158% all, Silence, 20% push
//   only on the unsilenced), hand-written KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-27c.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-mouba.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t27c" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const m = b.teams[0].members.find((e: any) => M.isMouba(e));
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
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const silenced = (e: any) => e.statuses.find((s: any) => s.def.id === "silence");
const shieldOf = (e: any) => (e.shields ?? []).filter((s: any) => !s.broken).reduce((t: number, s: any) => t + Number(s.value), 0);
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune. DEF 400.
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const RED = (extra: any = {}) => [unit(215, 60000, extra), unit(202, 30000), unit(203, 30000)];

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["215_01", "215_02", "215_03"].every(id => bettingKitSkillOf(id)?.module === "betting-mouba.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(215) === "betting-mouba.ts" && !!M.KIT.ruleSkill);
  const { b, m, installed } = await match(RED(), FOES3());
  ok("installed once for Mouba", installed.length === 1 && installed[0].entityId === m.id);
  const nHandlers = (b.bus as any).handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === nHandlers);
  ok("IR: 215_01 120% (compiled, kept)", sk(m, "215_01").ir.damage[0].ratioMax === 120);
  ok("IR: 215_02 158%, cost 1, no compiled timeline / control", sk(m, "215_02").ir.damage[0].ratioMax === 158 && sk(m, "215_02").ir.orb.cost === 1
    && sk(m, "215_02").ir.timeline.length === 0 && sk(m, "215_02").ir.controlRefs.length === 0);
  ok("IR: 215_03 158% all, cost 3, no compiled timeline / control", sk(m, "215_03").ir.damage[0].ratioMax === 158 && sk(m, "215_03").ir.orb.cost === 3
    && sk(m, "215_03").ir.timeline.length === 0 && sk(m, "215_03").ir.controlRefs.length === 0);
}

sec("[1] Medicinal Soup: damage against shields doubled");
{
  ok("pure: 1000 vs 600 shield => 1300; vs 5000 => 2000; vs 0 => 1000",
    near(M.soupShieldBonus(1000, 600), 1300) && near(M.soupShieldBonus(1000, 5000), 2000) && near(M.soupShieldBonus(1000, 0), 1000));
  const { b, m, foes } = await match(RED(), FOES3());
  setOrbs(b, m, 0);
  let mk = b.trace.length;
  let hp0 = foes[0].hp;
  await cast(b, m, "215_01", foes[0]);
  const plain = hp0 - foes[0].hp;
  ok("plain hit dealt damage", plain > 0 && near(sumOn(since(b, mk), m.id, foes[0].id), plain, 1), String(plain));
  // small shield: half of it is enough to break it
  const small = Math.floor(plain / 4);
  foes[0].addShield({ value: small, sourceId: foes[1].id, dispellable: true, tag: "t27c" });
  hp0 = foes[0].hp;
  await cast(b, m, "215_01", foes[0]);
  ok("small shield broken, HP loss = plain - shield / 2", shieldOf(foes[0]) < 1e-6 && near(hp0 - foes[0].hp, plain - small / 2, 1e-3),
    JSON.stringify({ loss: hp0 - foes[0].hp, want: plain - small / 2 }));
  // big shield: absorbs twice the hit
  const big = plain * 5;
  foes[1].addShield({ value: big, sourceId: foes[2].id, dispellable: true, tag: "t27c" });
  hp0 = foes[1].hp;
  await cast(b, m, "215_01", foes[1]);
  const plain1 = plain;   // same DEF / no crit => same raw damage
  ok("big shield loses 2 x the hit, no HP loss", near(hp0, foes[1].hp, 1e-6) && near(big - shieldOf(foes[1]), 2 * plain1, 1e-3),
    JSON.stringify({ lost: big - shieldOf(foes[1]), want: 2 * plain1 }));
  // Soup Basin Ram has no shield bonus
  setOrbs(b, m, 1);
  foes[2].addShield({ value: big, sourceId: foes[1].id, dispellable: true, tag: "t27c" });
  mk = b.trace.length;
  await cast(b, m, "215_02", foes[2]);
  const ramHit = sumOn(since(b, mk), m.id, foes[2].id);
  ok("Soup Basin Ram: shield loses only the hit", ramHit > 0 && near(big - shieldOf(foes[2]), ramHit, 1), JSON.stringify({ lost: big - shieldOf(foes[2]), ramHit }));
}

sec("[2] Soup Basin Ram passive: enemy basic attacks => +5% bar");
{
  const { b, m, foes, allies } = await match(RED(), FOES3());
  setPos(b, m, GOAL * 0.3);
  await cast(b, foes[0], "203_01", m);
  ok("enemy basic => Mouba +5% bar", near(pos(b, m) - GOAL * 0.3, GOAL * 0.05, 1e-6), String(pos(b, m) / GOAL));
  setPos(b, m, GOAL * 0.3);
  await cast(b, allies[1], "202_01", foes[0]);
  ok("ally basic => nothing", near(pos(b, m), GOAL * 0.3), String(pos(b, m) / GOAL));
  setPos(b, m, GOAL * 0.3);
  setOrbs(b, m, 0);
  await cast(b, m, "215_01", foes[0]);
  ok("her own basic => nothing", near(pos(b, m), GOAL * 0.3), String(pos(b, m) / GOAL));
  // passive suppression seals it
  const seal = markDef({ id: "t27c:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  m.addStatus(seal, foes[1].id, 1, 5, [], 1);
  setPos(b, m, GOAL * 0.3);
  await cast(b, foes[0], "203_01", m);
  ok("passive suppression seals it", near(pos(b, m), GOAL * 0.3), String(pos(b, m) / GOAL));
}

sec("[3] Soup Basin Ram cast: 158%, Silence (bearer turns), 40% push");
{
  const { b, m, foes } = await match(RED({ efh: 10000 }), FOES3());
  setOrbs(b, m, 8);
  setPos(b, m, GOAL * 0.2);
  setPos(b, foes[0], GOAL * 0.6);
  let mk = b.trace.length;
  await cast(b, m, "215_02", foes[0]);
  const ram = sumOn(since(b, mk), m.id, foes[0].id);
  const st = silenced(foes[0]);
  ok("Silence landed (TARGET_TURN, 1 turn), still there after her turn", !!st && st.def.durationPolicy === "TARGET_TURN" && st.remaining === 1,
    JSON.stringify({ rem: st?.remaining, pol: st?.def?.durationPolicy }));
  ok("target pushed back 40%", near(pos(b, foes[0]), GOAL * 0.2, 1e-6), String(pos(b, foes[0]) / GOAL));
  ok("no self pull on the cast", near(pos(b, m), GOAL * 0.2), String(pos(b, m) / GOAL));
  setOrbs(b, m, 0);
  mk = b.trace.length;
  await cast(b, m, "215_01", foes[1]);
  const soup = sumOn(since(b, mk), m.id, foes[1].id);
  const r = ram / soup;
  ok("ratio 158 / 120", near(r, 158 / 120, 1e-3), r.toFixed(4));
  // silenced foe cannot use skills on its own turn; Silence gone after it
  ok("Silence blocks skills (preventsSkill)", !!silenced(foes[0])?.def?.preventsSkill);
  await b.runPseudoTurn(foes[0], "NORMAL", { skill: sk(foes[0], "203_01"), target: m });
  await b.drainEvents();
  ok("Silence expires at the end of the bearer's turn", !silenced(foes[0]));
  // resisted => no Silence, push still applies
  const r2 = await match(RED(), FOES3({ efr: 100000 }));
  setOrbs(r2.b, r2.m, 8);
  setPos(r2.b, r2.foes[0], GOAL * 0.6);
  await cast(r2.b, r2.m, "215_02", r2.foes[0]);
  ok("resisted: no Silence, push 40% anyway", !silenced(r2.foes[0]) && near(pos(r2.b, r2.foes[0]), GOAL * 0.2, 1e-6), String(pos(r2.b, r2.foes[0]) / GOAL));
}

sec("[4] Fall from the Sky: 158% all, Silence 60%, 20% push only on the unsilenced");
{
  const { b, m, foes } = await match(RED({ efh: 10000 }), [weak(203, 900000), weak(205, 800000, { efr: 1000000 }), weak(202, 700000)]);
  setOrbs(b, m, 8);
  for (const f of foes) setPos(b, f, GOAL * 0.5);
  const mk = b.trace.length;
  await cast(b, m, "215_03", foes[0]);
  const tr = since(b, mk);
  ok("every enemy hit once", foes.every((f: any) => dmgOn(tr, m.id, f.id).length === 1));
  ok("silenced foes (0, 2) not pushed", !!silenced(foes[0]) && !!silenced(foes[2]) && near(pos(b, foes[0]), GOAL * 0.5) && near(pos(b, foes[2]), GOAL * 0.5));
  ok("resisting foe (1) not silenced, pushed 20%", !silenced(foes[1]) && near(pos(b, foes[1]), GOAL * 0.3, 1e-6), String(pos(b, foes[1]) / GOAL));
  setOrbs(b, m, 0);
  const mk2 = b.trace.length;
  await cast(b, m, "215_01", foes[2]);
  const r = sumOn(tr, m.id, foes[2].id) / sumOn(since(b, mk2), m.id, foes[2].id);
  ok("ratio 158 / 120", near(r, 158 / 120, 1e-3), r.toFixed(4));
  // an older Silence also spares the push
  const r2 = await match(RED(), FOES3({ efr: 1000000 }));
  setOrbs(r2.b, r2.m, 8);
  for (const f of r2.foes) setPos(r2.b, f, GOAL * 0.5);
  const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
  r2.foes[0].addStatus(bearerTurnControl("silence"), r2.m.id, 1, 2, [], 1);
  await cast(r2.b, r2.m, "215_03", r2.foes[1]);
  ok("all resisted: already-silenced foe spared, others pushed 20%", near(pos(r2.b, r2.foes[0]), GOAL * 0.5)
    && near(pos(r2.b, r2.foes[1]), GOAL * 0.3, 1e-6) && near(pos(r2.b, r2.foes[2]), GOAL * 0.3, 1e-6));
  // onibi-short: fallback basic, no Silence / push
  const r3 = await match(RED({ efh: 10000 }), FOES3());
  setOrbs(r3.b, r3.m, 0);
  for (const f of r3.foes) setPos(r3.b, f, GOAL * 0.5);
  await cast(r3.b, r3.m, "215_03", r3.foes[0]);
  ok("onibi-short: no Silence, no push", r3.foes.every((f: any) => !silenced(f) && near(pos(r3.b, f), GOAL * 0.5)));
}

sec("[5] AI (KB rows)");
{
  const { b, m, foes } = await match(RED(), FOES3());
  const costOf = (s: any) => Number(s?.ir?.orb?.cost ?? s?.cost ?? 0);
  const pick = () => M.KIT.ruleSkill!(b, m, costOf)!;
  setOrbs(b, m, 3);
  ok("3 enemies, 3 onibi => Fall from the Sky", pick().skill.ir.id === "215_03");
  setOrbs(b, m, 2);
  const seen = new Set<string>();
  for (let i = 0; i < 40; i++) seen.add(pick().skill.ir.id);
  ok("3 enemies, 2 onibi => 50% Soup Basin Ram / 50% Medicinal Soup", seen.has("215_02") && seen.has("215_01") && !seen.has("215_03"), [...seen].join(","));
  setOrbs(b, m, 0);
  const seen0 = new Set<string>();
  for (let i = 0; i < 20; i++) seen0.add(pick().skill.ir.id);
  ok("0 onibi => Medicinal Soup only", seen0.size === 1 && seen0.has("215_01"), [...seen0].join(","));
  foes[1].alive = false; foes[2].alive = false;
  setOrbs(b, m, 5);
  const seen5 = new Set<string>();
  for (let i = 0; i < 40; i++) seen5.add(pick().skill.ir.id);
  ok("1 enemy, 5 onibi => no Fall from the Sky (50/50)", !seen5.has("215_03") && seen5.has("215_02"), [...seen5].join(","));
  setOrbs(b, m, 6);
  ok("1 enemy, 6 onibi => Fall from the Sky", pick().skill.ir.id === "215_03");
}

sec("[6] Full battle");
{
  const { b, m } = await match([unit(215, 60000, { spd: 130, efh: 100 }), unit(202, 60000, { atk: 5000 }), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === m.id);
  ok("AI: Fall from the Sky chosen", dec.some((x: any) => x.chosen === "天降之物"), [...new Set(dec.map((x: any) => x.chosen))].join(","));
  ok("AI rows hand-written", dec.some((x: any) => String(x.rule ?? x.reason ?? "").includes("孟婆")), JSON.stringify(dec[0] ?? {}).slice(0, 200));
  const tgt = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === m.id && x.skill === "药汤");
  ok("basic target rule (<20% HP) compiled", tgt.length === 0 || tgt.some((x: any) => x.rule === "优先选择血量低于20%的单位"), JSON.stringify(tgt[0] ?? {}).slice(0, 160));
  ok("Silence applied by Mouba", tr.some((x: any) => x.t === "STATUS_APPLY" && x.src === m.id && x.status === "silence"));
  ok("passive bar gains", tr.some((x: any) => x.t === "TIMELINE_SHIFT" && x.id === m.id && x.skill === "汤盆冲撞" && x.percent === 0.05));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, m, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handler", !b.bus.hasHandler("betting:215:enemy-basic:" + m.id) && !b.bus.hasHandler("betting:215:soup-shield:" + m.id));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(m, "215_03").ir) === null && M.KIT.ruleSkill!(b, m, () => 0) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-27c: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
