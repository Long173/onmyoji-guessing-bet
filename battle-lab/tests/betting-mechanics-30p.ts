// tests/betting-mechanics-30p.ts — pool kit 阎魔 255 Enma (betting-enma255.ts), MAX (betting) mode:
//   wiring + IR patches, Soul Crush (255%, Silence 2, Morph 1 bearer turn), Galloping Soul (±50%), White Imp (stats,
//   sacrifice, no enemy souls / passives, revive block), AI target, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30p.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, registerOwnerHandler } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const { BODY_ID } = await import(R + "compile/betting-waverider-arakawa334.ts");
const E = await import(R + "compile/betting-enma255.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
// Plain foes: 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES = (extra: any = {}) => [203, 205, 202].map((id, i) => unit(id, 900000 - i * 100000, { atk: 1000, spd: 50, ...extra }));
const RED = (extra: any = {}) => [unit(255, 40000, { efh: 10000, ...extra }), unit(202, 30000)];
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30p" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, installed, m: b.teams[0].members[0], ally: b.teams[0].members[1], foes: b.teams[1].members as any[] };
}
const near = (a: number, b: number, eps = 1) => Math.abs(a - b) <= eps;
const DEF = 300 / 700;
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any, orbs = 8) => {
  setOrbs(b, e, orbs);
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const dmg = (tr: any[], src: number, dst: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst).map((t: any) => Number(t.final));
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const kill = async (b: any, src: any, dst: any) => {
  await b.withinResolution({ id: "T", type: "SKILL" }, () => b.damage(src, dst, 1e9, "FIXED", 1, null));
  await b.drainEvents();
};
const impsOf = (b: any) => (b.teams[0].summons as any[]).filter((s: any) => s.alive && E.isWhiteImp(s));
const act = async (b: any, e: any) => { await b.runPseudoTurn(e, "NORMAL", {}); await b.drainEvents(); };
const seal = () => markDef({ id: "t30p:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["255_01", "255_02", "255_03"].every(id => bettingKitSkillOf(id)?.module === "betting-enma255.ts"));
  ok("no hand-written skill choice (KB AI kept)", bettingAiRuleOf(255) === null && !E.KIT.ruleSkill);
  const { b, m, installed } = await match(RED(), FOES());
  const n = (b.bus as any).handlers.length;
  ok("installed once, idempotent", installed.length === 1 && E.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n
    && m.statuses.filter((s: any) => s.def.id === E.SOUL_ID).length === 1);
  ok("IR: 125% / 255%, cost 3, compiled controls removed", sk(m, "255_01").ir.damage[0].ratioMax === 125 && sk(m, "255_03").ir.damage[0].ratioMax === 255
    && sk(m, "255_03").ir.orb.cost === 3 && sk(m, "255_03").ir.controlRefs.length === 0 && sk(m, "255_02").ir.damage.length === 0);
}

sec("[1] Soul Crush: damage, Silence, Morph");
{
  const { b, m, foes } = await match(RED(), FOES());
  let sil = 0, morph = 0;
  const N = 200;
  for (let i = 0; i < N; i++) {
    for (const s of [...foes[0].statuses]) foes[0].expireStatus(s);
    foes[0].hp = foes[0].maxHp;
    const mk = b.trace.length;
    await cast(b, m, "255_03", foes[0]);
    if (i === 0) ok("255% ATK, +50% (no imp)", near(dmg(since(b, mk), m.id, foes[0].id)[0], 3000 * 2.55 * DEF * 1.5), String(dmg(since(b, mk), m.id, foes[0].id)));
    const s = st(foes[0], "silence"), t = st(foes[0], "morph");
    if (s && s.def.durationPolicy === "TARGET_TURN" && s.remaining === 2) sil++;
    if (t) { if (t.def.durationPolicy === "TARGET_TURN" && t.remaining === 1) morph++; else morph = NaN; }
  }
  ok("Silence always, 2 bearer turns", sil === N, String(sil));
  ok("Morph about 100% with huge effect hit", morph === N, String(morph));
  await act(b, foes[0]);
  ok("after 1 bearer turn: Morph gone, Silence 1 left", !st(foes[0], "morph") && st(foes[0], "silence")?.remaining === 1);
  await act(b, foes[0]);
  ok("after 2 bearer turns: Silence gone", !st(foes[0], "silence"));

  const z = await match(RED({ efh: 0 }), FOES());
  let c = 0;
  for (let i = 0; i < 600; i++) {
    for (const s of [...z.foes[0].statuses]) z.foes[0].expireStatus(s);
    z.foes[0].hp = z.foes[0].maxHp;
    await cast(z.b, z.m, "255_03", z.foes[0]);
    if (st(z.foes[0], "morph")) c++;
  }
  ok("Morph base chance 70%", Math.abs(c / 600 - 0.7) < 0.06, (c / 600).toFixed(3));

  const r = await match(RED(), FOES({ efr: 1e9 }));
  await cast(r.b, r.m, "255_03", r.foes[0]);
  ok("huge effect RES: nothing lands", !st(r.foes[0], "silence") && !st(r.foes[0], "morph"));
  const q = await match(RED(), FOES());
  await cast(q.b, q.m, "255_03", q.foes[0], 0);
  ok("onibi-short: basic attack only", !st(q.foes[0], "silence") && !st(q.foes[0], "morph"));
  q.m.addStatus(seal(), q.foes[1].id, 1, 5, [], 1);
  const mk = q.b.trace.length;
  await cast(q.b, q.m, "255_03", q.foes[0]);
  ok("passive sealed: Silence only, no damage bonus", !!st(q.foes[0], "silence") && !st(q.foes[0], "morph")
    && near(dmg(since(q.b, mk), q.m.id, q.foes[0].id)[0], 3000 * 2.55 * DEF));
}

sec("[2] Galloping Soul");
{
  const { b, m, ally, foes } = await match(RED(), FOES());
  const hit = async (src: any, dst: any) => {
    const mk = b.trace.length;
    await b.withinResolution({ id: "T", type: "SKILL" }, () => b.damage(src, dst, 1000, "NORMAL", 1, null));
    return dmg(since(b, mk), src.id, dst.id)[0];
  };
  ok("no imp: deals x1.5, takes x1", !E.enemyHasImp(b, m) && near(await hit(m, foes[0]), 1500 * DEF) && near(await hit(foes[0], m), 1000 * DEF));
  ok("an ally gets nothing", near(await hit(ally, foes[0]), 1000 * DEF));
  foes[1].addStatus(bearerTurnControl("morph"), ally.id, 1, 1, [], 1);
  ok("a Morph from someone else is no imp", !E.enemyHasImp(b, m));
  foes[1].addStatus(bearerTurnControl("morph"), m.id, 1, 1, [], 1);
  ok("Black Imp: deals x1, takes x0.5", E.enemyHasImp(b, m) && near(await hit(m, foes[0]), 1000 * DEF) && near(await hit(foes[0], m), 500 * DEF));
  for (const s of [...foes[1].statuses]) foes[1].expireStatus(s);
  await kill(b, ally, foes[2]);
  ok("White Imp: deals x1, takes x0.5", impsOf(b).length === 1 && near(await hit(m, foes[0]), 1000 * DEF) && near(await hit(foes[0], m), 500 * DEF));
  m.addStatus(seal(), foes[0].id, 1, 5, [], 1);
  ok("sealed: takes x1", near(await hit(foes[0], m), 1000 * DEF));
}

sec("[3] White Imp");
{
  const { b, m, ally, foes } = await match(RED(), FOES());
  await kill(b, ally, foes[0]);
  const imp = impsOf(b)[0];
  ok("one imp: 10% HP, 50% ATK, no slot, not counted for victory", impsOf(b).length === 1 && near(imp.maxHp, m.base.hp * 0.1) && near(imp.prop("atk"), 1500)
    && !imp.caps.occupiesSummonSlot && !imp.caps.countsForVictory, JSON.stringify({ hp: imp?.maxHp, atk: imp?.prop("atk") }));
  ok("occupied enemy cannot be revived", foes[0].reviveBlocked && (await b.revive(foes[0], 1000)) === false && !foes[0].alive);
  await kill(b, ally, foes[1]);
  ok("a second death: a second imp", impsOf(b).length === 2);
  let passive = 0, soul = 0;
  registerOwnerHandler(b, "t30p:p", foes[2].id, EV.AFTER_DAMAGE, () => { passive++; }, "ALL");
  b.bus.register({ id: "t30p:s", ownerId: foes[2].id, code: EV.AFTER_DAMAGE, range: "ALL", priority: 0, passive: false, source: "SOUL", fn: async () => { soul++; } });
  imp.addStatus(bearerTurnControl("stun"), foes[2].id, 1, 1, [], 1);
  await act(b, imp);
  ok("stunned imp waits", imp.alive && passive === 0 && !st(imp, "stun"));
  const mk = b.trace.length;
  await act(b, imp);
  ok("next action: 100% of its ATK on every living enemy", near(dmg(since(b, mk), imp.id, foes[2].id)[0], 1500 * DEF) && dmg(since(b, mk), imp.id, foes[2].id).length === 1,
    String(dmg(since(b, mk), imp.id, foes[2].id)));
  ok("no enemy passive / soul reacted", passive === 0 && soul === 0, passive + "/" + soul);
  await b.withinResolution({ id: "T", type: "SKILL" }, () => b.damage(ally, foes[2], 10, "NORMAL", 1, null));
  ok("suppression ends with the imp's action", passive === 1 && soul === 1, passive + "/" + soul);
  ok("imp sacrificed, its enemy can be revived; the other stays blocked", !imp.alive && !foes[0].reviveBlocked && foes[1].reviveBlocked && await b.revive(foes[0], 1000));
  await kill(b, foes[2], impsOf(b)[0]);
  ok("imp killed: revive unblocked, no new imp", impsOf(b).length === 0 && !foes[1].reviveBlocked);
  await kill(b, foes[2], ally);
  ok("an ally's death leaves no imp", impsOf(b).length === 0);
  m.addStatus(seal(), foes[2].id, 1, 5, [], 1);
  await kill(b, m, foes[0]);
  ok("passive sealed: no imp", impsOf(b).length === 0 && !foes[0].reviveBlocked);

  const r = await match(RED(), FOES());
  registerOwnerHandler(r.b, "t30p:rev", r.foes[0].id, EV.DEATH, async (ctx: any) => { if (ctx.target?.id === r.foes[0].id) await r.b.revive(r.foes[0], 500); }, "ALL");
  await kill(r.b, r.ally, r.foes[0]);
  ok("enemy that revives itself on death: no imp", r.foes[0].alive && impsOf(r.b).length === 0);
  r.foes[1].addStatus(markDef({ id: BODY_ID, name: "t", category: StatusCategory.COMMON_MARK, desc: "t" }, StatusBook), r.foes[1].id, 1, 99999, [], 1);
  await kill(r.b, r.ally, r.foes[1]);
  ok("position that cannot be occupied (334): no imp", !r.foes[1].alive && impsOf(r.b).length === 0);
  await kill(r.b, r.ally, r.foes[2]);
  await kill(r.b, r.foes[0], r.m);
  const left = impsOf(r.b)[0];
  const k = r.b.trace.length;
  await act(r.b, left);
  ok("the imp outlives Enma and still acts", dmg(since(r.b, k), left.id, r.foes[0].id).length === 1 && !left.alive);
}

sec("[4] AI target");
{
  const { m, foes } = await match(RED(), FOES());
  const x = sk(m, "255_03").ir;
  ok("nobody below 40%: compiled choice", E.KIT.target!(m, x, foes) === null);
  foes[0].hp = foes[0].maxHp * 0.39; foes[2].hp = foes[2].maxHp * 0.1;
  ok("below 40%: lowest HP ratio", E.KIT.target!(m, x, foes)?.target === foes[2]);
  ok("basic attack: compiled rule", E.KIT.target!(m, sk(m, "255_01").ir, foes) === null);
}

sec("[5] Full battle");
{
  const { b, m } = await match([unit(255, 40000, { spd: 130, efh: 100 }), unit(202, 40000)], [unit(203, 25000), unit(205, 25000), unit(202, 25000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === m.id);
  ok("AI: Soul Crush at 3+ onibi, else the basic attack", dec.length > 1 && dec.every((d: any) => d.chosen === (d.orbs >= 3 ? "怨魂重压" : "鬼面")), dec.map((d: any) => d.orbs + d.chosen).join(","));
  ok("an imp was summoned and sacrificed itself", tr.some((t: any) => t.t === "SUMMON_CREATE" && t.tipsId === "255_imp") && tr.some((t: any) => t.t === "SUMMON_REMOVE" && t.reason === "IMP_SACRIFICE"));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, m, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !m.hasStatus(E.SOUL_ID) && !b.bus.hasHandler("betting:255:imp-turn"));
  ok("BASE: hooks inert", E.KIT.damageHook!(sk(m, "255_03").ir) === null && E.KIT.target!(m, sk(m, "255_03").ir, []) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30p: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
