// tests/betting-mechanics-31o.ts — pool kit 凤凰火 252 Hououka (betting-hououbi252.ts), MAX (betting) mode:
//   wiring, 凤火 (single-target crit steal, layers, duration, contest), 烈焰 (Stun on debuffed enemies, seal), 凤凰业火 (AoE,
//   new turn on a crit), AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31o.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { pendingExtraTurns, clearExtraTurns } = await import(R + "kernel/extra-turn.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, stacksOn } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-hououbi252.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const FOE_IDS = [203, 205, 202];
const FOES = (extra: any = {}) => FOE_IDS.map(id => unit(id, 900000, { atk: 1, spd: 50, cri: 50, ...extra }));
const RED = (extra: any = {}) => [unit(252, 60000, extra), unit(202, 30000), unit(203, 30000)];
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31o" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, m: b.teams[0].members[0], installed, foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => { await b.runPseudoTurn(e, type, { skill: sk(e, id), target }); await b.drainEvents(); };
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const dmgOn = (tr: any[], src: number, dst: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst);
const stunned = (e: any) => e.statuses.some((s: any) => s.def.id === "stun");
const testDebuff = () => markDef({ id: "t31o:debuff", name: "测试减益", category: StatusCategory.DEBUFF_STATE, dispellable: true, desc: "test" } as any, StatusBook);
const debuff = (src: any, v: any) => v.addStatus(testDebuff(), src.id, 1, 99, [], 1);
/** Share of n fresh trials where fn is true. */
const rate = async (n: number, fn: (i: number) => Promise<boolean>) => { let k = 0; for (let i = 0; i < n; i++) if (await fn(i)) k++; return k / n; };
const clean = (...es: any[]) => { for (const e of es) for (const s of [...e.statuses]) if (/^steal_|^stun$/.test(s.def.id)) e.expireStatus(s); };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["252_01", "252_02", "252_03"].every(id => bettingKitSkillOf(id)?.module === "betting-hououbi252.ts"));
  ok("compiled skill choice kept", bettingAiRuleOf(252) === null && !M.KIT.ruleSkill);
  const { b, m, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === m.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: 120% / 119%, 3 onibi, no compiled steal / stun", sk(m, "252_01").ir.damage[0].ratioMax === M.HOUOUBI.basicRatio && sk(m, "252_03").ir.damage[0].ratioMax === M.HOUOUBI.fireRatio
    && sk(m, "252_03").ir.orb.cost === 3 && sk(m, "252_01").ir.steals.length === 0 && sk(m, "252_02").ir.controlRefs.length === 0);
}

sec("[1] 凤火: damage and crit steal");
{
  const { b, m, foes } = await match(RED({ efh: 100, cri: 20 }), FOES());
  const mk = b.trace.length;
  await act(b, m, "252_01", foes[0]);
  const tr = since(b, mk), hit = dmgOn(tr, m.id, foes[0].id);
  const crit = hit[0]?.crit ? m.prop("crid") : 1;
  ok("one hit of 120% ATK", hit.length === 1 && near(hit[0].breakdown.final, m.prop("atk") * 1.2 * crit * 300 / (300 + foes[0].prop("def")), 1));
  ok("100% effect hit: 10 points moved, not 10% of the rate", near(foes[0].prop("cri"), 0.4) && near(m.prop("cri"), 0.3), foes[0].prop("cri") + " / " + m.prop("cri"));
  ok("other enemies untouched", foes.slice(1).every((f: any) => near(f.prop("cri"), 0.5) && dmgOn(tr, m.id, f.id).length === 0));
  for (let i = 0; i < 4; i++) await act(b, m, "252_01", foes[0]);
  ok("3 layers at most, both sides", near(foes[0].prop("cri"), 0.2) && near(m.prop("cri"), 0.5) && stacksOn(foes[0], M.ROBBED_ID) === 3);
  await act(b, foes[1], "205_01", m, "NORMAL");
  ok("another unit's turn does not count", stacksOn(foes[0], M.ROBBED_ID) === 3 && stacksOn(m, M.STOLEN_ID) === 3);
  clean(foes[0]);
  await act(b, m, "252_01", foes[0]);
  await act(b, foes[0], "203_01", m, "NORMAL");
  const one = stacksOn(foes[0], M.ROBBED_ID);
  // a stunned turn is still a turn of the bearer
  await act(b, foes[0], "203_01", m, "NORMAL");
  ok("lasts 2 turns of the enemy", one === 1 && stacksOn(foes[0], M.ROBBED_ID) === 0 && near(foes[0].prop("cri"), 0.5));

  const own = await match(RED({ efh: 100, cri: 20 }), FOES());
  await act(own.b, own.m, "252_01", own.foes[0], "NORMAL");
  const seen = [stacksOn(own.m, M.STOLEN_ID)];
  for (let i = 0; i < 2; i++) { own.foes[1].hp = own.foes[1].maxHp; setOrbs(own.b, own.m, 3); await act(own.b, own.m, "252_03", own.foes[1], "NORMAL"); seen.push(stacksOn(own.m, M.STOLEN_ID)); }
  ok("her layer covers her next 2 turns", seen.join() === "1,1,0", seen.join());

  const d = await match(RED({ efh: 100 }), FOES());
  await act(d.b, d.m, "252_01", d.foes[0]);
  await d.b.damage(d.foes[1], d.m, 1e9, DamageType.TRUE, 1, null); await d.b.drainEvents();
  ok("her death gives the crit back", !d.m.alive && near(d.foes[0].prop("cri"), 0.5));

  const p = await match(RED(), FOES());
  const base = await rate(600, async () => { clean(p.m, p.foes[0]); p.foes[0].hp = p.foes[0].maxHp; await act(p.b, p.m, "252_01", p.foes[0]); return stacksOn(p.foes[0], M.ROBBED_ID) > 0; });
  ok("0 effect hit / RES: 50%", Math.abs(base - 0.5) < 0.07, String(base));
  const r = await match(RED(), FOES({ efr: 100 }));
  const res = await rate(600, async () => { clean(r.m, r.foes[0]); r.foes[0].hp = r.foes[0].maxHp; await act(r.b, r.m, "252_01", r.foes[0]); return stacksOn(r.foes[0], M.ROBBED_ID) > 0; });
  ok("100% effect RES: 25%", Math.abs(res - 0.25) < 0.06, String(res));
}

sec("[2] 烈焰");
{
  const { b, m, foes } = await match(RED({ efh: 100 }), FOES());
  await act(b, m, "252_01", foes[0]);
  ok("no debuff before the hit: no Stun (the new steal does not count)", stacksOn(foes[0], M.ROBBED_ID) === 1 && !stunned(foes[0]));
  await act(b, m, "252_01", foes[0]);
  ok("second attack: the running steal is a debuff => Stun", stunned(foes[0]));
  debuff(m, foes[1]);
  setOrbs(b, m, 3);
  await act(b, m, "252_03", foes[2]);
  ok("凤凰业火: only enemies with a debuff / control are stunned", stunned(foes[1]) && !stunned(foes[2]));
  await act(b, foes[2], "202_01", m, "NORMAL");
  const before = stunned(foes[1]);
  const mk = b.trace.length;
  await b.runPseudoTurn(foes[1], "NORMAL"); await b.drainEvents();
  ok("the Stun costs the enemy its next turn, then ends", before && !stunned(foes[1]) && !since(b, mk).some((t: any) => t.t === "SKILL_CAST" && t.actor === foes[1].id));

  const c = await match(RED({ efh: 100 }), FOES());
  c.foes[0].addStatus(StatusBook.get("sleep") ?? StatusBook.get("silence"), c.m.id, 1, 9, [], 1);
  const ctl = c.foes[0].statuses.length;
  setOrbs(c.b, c.m, 3);
  await act(c.b, c.m, "252_03", c.foes[0]);
  ok("a control effect alone is enough", ctl > 0 && stunned(c.foes[0]));

  const s = await match(RED({ efh: 100 }), FOES());
  debuff(s.m, s.foes[0]);
  s.m.addStatus(markDef({ id: "t31o:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook), s.foes[1].id, 1, 9, [], 1);
  setOrbs(s.b, s.m, 3);
  await act(s.b, s.m, "252_03", s.foes[0]);
  ok("sealed by passive suppression", !stunned(s.foes[0]));

  const p = await match(RED(), FOES());
  debuff(p.m, p.foes[0]);
  const base = await rate(600, async () => { clean(p.m, p.foes[0]); p.foes[0].hp = p.foes[0].maxHp; await act(p.b, p.m, "252_01", p.foes[0]); return stunned(p.foes[0]); });
  ok("0 effect hit / RES: 50%", Math.abs(base - 0.5) < 0.07, String(base));
}

sec("[3] 凤凰业火: damage and new turn");
{
  const { b, m, foes } = await match(RED(), FOES());
  const trial = async (r: any) => { setOrbs(r.b, r.m, 3); r.foes.forEach((f: any) => { f.hp = f.maxHp; }); await act(r.b, r.m, "252_03", r.foes[0]); const n = pendingExtraTurns(r.b); clearExtraTurns(r.b); return n; };
  const mk = b.trace.length;
  await trial({ b, m, foes });
  ok("119% ATK on every enemy, 3 onibi", foes.every((f: any) => { const h = dmgOn(since(b, mk), m.id, f.id); return h.length === 1 && near(h[0].breakdown.final, m.prop("atk") * 1.19 * 300 / (300 + f.prop("def")), 1); }) && b.teams[0].orbs.current === 0);
  let none = 0;
  for (let i = 0; i < 60; i++) none += await trial({ b, m, foes });
  ok("no crit: never a new turn", none === 0);
  const c = await match(RED({ cri: 100 }), FOES());
  let max = 0;
  const p = await rate(600, async () => { const n = await trial(c); max = Math.max(max, n); return n > 0; });
  ok("3 crits: 25% per cast, one new turn at most", Math.abs(p - 0.25) < 0.06 && max === 1, p + " max " + max);
  setOrbs(c.b, c.m, 0);
  const basic = await rate(60, async () => { c.foes[0].hp = c.foes[0].maxHp; setOrbs(c.b, c.m, 0); await act(c.b, c.m, "252_03", c.foes[0]); const n = pendingExtraTurns(c.b); clearExtraTurns(c.b); return n > 0; });
  ok("onibi-short: the basic attack gives no new turn", basic === 0);
}

sec("[4] AI in real turns");
{
  const run = async (orbs: number, prep: (foes: any[]) => void) => {
    const r = await match([unit(252, 900000, { spd: 300 })], FOES(), 3);
    setOrbs(r.b, r.m, orbs);
    prep(r.foes);
    const mk = r.b.trace.length;
    await r.b.runPseudoTurn(r.m, "NEW_TURN");
    const tr = since(r.b, mk).filter((t: any) => t.actor === r.m.id);
    return { chosen: tr.find((t: any) => t.t === "AI_DECISION")?.chosen, target: r.foes.findIndex((f: any) => f.id === tr.find((t: any) => t.t === "AI_TARGET")?.chosen) };
  };
  const hi = await run(3, () => {});
  ok("3 onibi => 凤凰业火", hi.chosen === "凤凰业火", JSON.stringify(hi));
  const low = await run(2, f => { f[1].hp = f[1].maxHp * 0.1; });
  ok("2 onibi => 凤火 on the unit below 20% HP", low.chosen === "凤火" && low.target === 1, JSON.stringify(low));
}

sec("[5] Full battles");
{
  let done = 0, turns = 0, stuns = 0, steals = 0;
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
  for (const seed of seeds) {
    const { b, m } = await match([unit(252, 40000, { spd: 130, cri: 80 }), unit(202, 60000), unit(203, 60000)], FOE_IDS.map(id => unit(id, 60000, { cri: 20 })), seed, false);
    await b.run();
    const tr = b.trace as any[];
    if (b.winner === 0 || b.winner === 1) done++;
    turns += tr.filter((t: any) => t.t === "EXTRA_TURN" && t.actor === m.id).length;
    stuns += tr.filter((t: any) => t.t === "STATUS_APPLY" && t.src === m.id && t.status === "stun").length;
    steals += tr.filter((t: any) => t.t === "STATUS_APPLY" && t.src === m.id && t.status === M.ROBBED_ID).length;
  }
  ok("battles finish", done === seeds.length, String(done));
  ok("new turns are played, stuns and steals land", turns > 0 && stuns > 0 && steals > 0, JSON.stringify({ turns, stuns, steals }));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { m, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: hooks inert, compiled steal kept", M.KIT.damageHook!(sk(m, "252_01").ir) === null && M.KIT.damageHook!(sk(m, "252_03").ir) === null && sk(m, "252_01").ir.steals.length === 1);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31o: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
