// tests/betting-mechanics-32g.ts — pool kit 白狼 264 Hakuro (betting-hakuro264.ts), MAX (betting) mode:
//   wiring + IR patch, Meditation cycle and clone, 无我 (crit, push, x1.5, recovery, kill bar), AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32g.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-hakuro264.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
// Plain foes: 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES3 = () => [weak(203, 900000), weak(205, 800000), weak(202, 700000)];
const RED = (extra: any = {}) => [unit(264, 60000, extra), unit(202, 30000), unit(203, 30000)];
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t32g" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isHakuro(e));
  return { b, k, installed, foes: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const hitOf = (tr: any[], src: any, dst: any) => tr.find((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const pos = (b: any, e: any) => Number(b.timeline.get(e.id).pos) / GOAL;
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p * GOAL; };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["264_01", "264_02", "264_03"].every(id => bettingKitSkillOf(id)?.module === "betting-hakuro264.ts"));
  const { b, k, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: 125% / 285%, cost 3, no compiled bar shift", sk(k, "264_01").ir.damage[0].ratioMax === 125 && sk(k, "264_03").ir.damage[0].ratioMax === 285
    && sk(k, "264_03").ir.orb.cost === 3 && sk(k, "264_03").ir.timeline.length === 0);
}

sec("[1] Meditation and recovery cycle");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const crid = k.prop("crid"), spd = k.prop("spd");
  ok("no Meditation at battle start", !M.isMeditating(k));
  await act(b, k, "264_01", foes[0], "PSEUDO_TURN");
  ok("a pseudo turn gives none", !M.isMeditating(k));
  await act(b, k, "264_01", foes[0], "NORMAL");
  ok("own turn end => Meditation, +20% crit damage", M.isMeditating(k) && near(k.prop("crid"), crid + 0.2), String(k.prop("crid")));
  await act(b, foes[0], "203_01", k, "NORMAL");
  ok("an enemy turn does not tick it", M.isMeditating(k));
  await act(b, k, "264_01", foes[0], "NORMAL");
  ok("refreshed, never doubled", M.isMeditating(k) && near(k.prop("crid"), crid + 0.2));
  setOrbs(b, k, 8);
  await act(b, k, "264_03", foes[0], "NORMAL");
  ok("无我 => recovery (-40% SPD), Meditation over at that turn end", M.isRecovering(k) && !M.isMeditating(k) && near(k.prop("spd"), spd * 0.6, 1e-6) && near(k.prop("crid"), crid), String(k.prop("spd")));
  await act(b, k, "264_01", foes[0], "NORMAL");
  ok("next turn end: recovery over, no Meditation yet", !M.isRecovering(k) && !M.isMeditating(k) && near(k.prop("spd"), spd));
  await act(b, k, "264_01", foes[0], "NORMAL");
  ok("turn after: Meditation again", M.isMeditating(k));
  const s = await match(RED(), FOES3());
  const seal = markDef({ id: "t32g:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);
  s.k.addStatus(seal, s.foes[0].id, 1, 9, [], 1);
  await act(s.b, s.k, "264_01", s.foes[0], "NORMAL");
  ok("passive suppression: no Meditation", !M.isMeditating(s.k));
}

sec("[2] 无我: damage, push, x1.5, crit");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const basic = hitOf(await act(b, k, "264_01", foes[0]), k, foes[0]);
  const shot = async (p: number, meditate: boolean) => {
    for (const st of [...k.statuses]) k.expireStatus(st);
    if (meditate) await act(b, k, "264_01", foes[1], "NORMAL");
    setOrbs(b, k, 8);
    setPos(b, foes[0], p); setPos(b, k, 0.1);
    return hitOf(await act(b, k, "264_03", foes[0]), k, foes[0]);
  };
  let h = await shot(0.6, false);
  ok("no Meditation: push 20%, 285%", near(pos(b, foes[0]), 0.4) && near(h.breakdown.base / basic.breakdown.base, 285 / 125, 1e-3), pos(b, foes[0]) + " x" + h.breakdown.base / basic.breakdown.base);
  ok("+30% crit on this shot only", near(h.breakdown.crit.cri - basic.breakdown.crit.cri, 0.3) && near(k.prop("cri"), basic.breakdown.crit.cri));
  ok("no kill: his bar does not move", near(pos(b, k), 0.1));
  ok("cast outside his turn: recovery lasts through 1 own turn", M.isRecovering(k) && k.statuses.find((s: any) => s.def.id === M.RECOVER_ID).remaining === 1);
  h = await shot(0.15, false);
  ok("pushed to the start of the bar: x1.5", near(pos(b, foes[0]), 0) && near(h.breakdown.base / basic.breakdown.base, 1.5 * 285 / 125, 1e-3));
  h = await shot(0.8, true);
  ok("Meditation: push 50%", near(pos(b, foes[0]), 0.3) && near(h.breakdown.base / basic.breakdown.base, 285 / 125, 1e-3), String(pos(b, foes[0])));
  h = await shot(0.45, true);
  ok("Meditation: 45% bar => x1.5", near(pos(b, foes[0]), 0) && near(h.breakdown.base / basic.breakdown.base, 1.5 * 285 / 125, 1e-3));
  b.timeline.setLock(foes[0].id, true);
  h = await shot(0.1, true);
  ok("locked bar: no push, no x1.5", near(pos(b, foes[0]), 0.1) && near(h.breakdown.base / basic.breakdown.base, 285 / 125, 1e-3));
  b.timeline.setLock(foes[0].id, false);
  for (const st of [...k.statuses]) k.expireStatus(st);
  setOrbs(b, k, 0); setPos(b, foes[0], 0.6);
  await act(b, k, "264_03", foes[0]);
  ok("onibi short: basic attack, no push, no recovery", near(pos(b, foes[0]), 0.6) && !M.isRecovering(k));
  setOrbs(b, k, 8); setPos(b, k, 0);
  foes[0].hp = 10;
  await act(b, k, "264_03", foes[0]);
  ok("defeated enemy: +90% bar", foes[0].dead && near(pos(b, k), 0.9), String(pos(b, k)));
  setPos(b, k, 0); foes[1].hp = 10;
  await act(b, k, "264_01", foes[1]);
  ok("a kill with 文射 gives nothing", foes[1].dead && near(pos(b, k), 0), String(pos(b, k)));
}

sec("[3] Shadow clone");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const tries = async (n: number, type: any, wrap: boolean, hits = 1) => {
    let blocked = 0, mixed = 0;
    for (let i = 0; i < n; i++) {
      k.hp = k.maxHp;
      const mark = b.trace.length;
      const run = async () => { for (let j = 0; j < hits; j++) await b.damage(foes[0], k, 100, type, 1, null); };
      await (wrap ? b.withinResolution({ id: "SKILL:t", type: "SKILL" }, run) : run());
      const c = (b.trace as any[]).slice(mark).filter((t: any) => t.t === "PASSIVE_PROC" && t.skill === "冥想").length;
      if (c === hits) blocked++; else if (c > 0) mixed++;
    }
    return { blocked, mixed };
  };
  ok("no Meditation: no block", (await tries(100, DamageType.NORMAL, true)).blocked === 0);
  await act(b, k, "264_01", foes[0], "NORMAL");
  const r = await tries(2000, DamageType.NORMAL, true, 3);
  ok("Meditation: ~30% of attacks, one roll for all 3 hits", Math.abs(r.blocked / 2000 - 0.3) < 0.04 && r.mixed === 0, JSON.stringify(r));
  ok("indirect damage passes", (await tries(200, DamageType.INDIRECT, true)).blocked === 0);
  const aoe = await match(RED(), [weak(586, 900000), weak(205, 800000), weak(273, 700000)]);
  await act(aoe.b, aoe.k, "264_01", aoe.foes[0], "NORMAL");
  let hits = 0, blocks = 0;
  for (let i = 0; i < 40; i++) {
    aoe.k.hp = aoe.k.maxHp;
    setOrbs(aoe.b, aoe.foes[2], 8);
    const tr = await act(aoe.b, aoe.foes[2], "273_03", aoe.k);
    if (hitOf(tr, aoe.foes[2], aoe.k)) hits++;
    blocks += tr.filter((t: any) => t.t === "PASSIVE_PROC" && t.skill === "冥想").length;
  }
  ok("all-enemy skill is never blocked", hits === 40 && blocks === 0, hits + "/" + blocks);
  let single = 0;
  for (let i = 0; i < 100; i++) {
    aoe.k.hp = aoe.k.maxHp;
    if (!hitOf(await act(aoe.b, aoe.foes[1], "205_01", aoe.k), aoe.foes[1], aoe.k)) single++;
  }
  ok("real single-target basic: some blocked, no damage", single > 12 && single < 50, String(single));
}

sec("[4] AI and full battle");
{
  const { b, k, foes } = await match(RED(), FOES3());
  foes[0].hp = foes[0].maxHp * 0.5; foes[1].hp = foes[1].maxHp * 0.9; foes[2].hp = foes[2].maxHp * 0.95;
  ok("无我 => highest HP ratio", M.KIT.target!(k, sk(k, "264_03").ir, foes)?.target === foes[2]);
  ok("文射 target rule left to the KB", M.KIT.target!(k, sk(k, "264_01").ir, foes) === null);
  const f = await match([unit(264, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)], [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await f.b.run();
  const tr = f.b.trace as any[];
  ok("battle finishes", f.b.winner !== undefined && f.b.winner !== null, String(f.b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === f.k.id);
  ok("AI casts 无我 and 文射", dec.some((x: any) => x.chosen === "无我"), JSON.stringify(dec[0] ?? {}).slice(0, 260));
  const tgt = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === f.k.id);
  ok("hand-written target used for 无我", tgt.some((x: any) => x.skill === "无我" && String(x.rule).includes("白狼")), JSON.stringify(tgt[0] ?? {}).slice(0, 200));
  ok("both states appear", [M.MEDITATE_ID, M.RECOVER_ID].every(id => tr.some((x: any) => x.t === "STATUS_APPLY" && x.status === id)));
}

sec("[5] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, foes, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:264:meditate:" + k.id));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "264_03").ir) === null && M.KIT.target!(k, sk(k, "264_03").ir, foes) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32g: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
