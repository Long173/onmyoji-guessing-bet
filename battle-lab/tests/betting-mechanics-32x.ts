// tests/betting-mechanics-32x.ts — pool kit 骨女 223 Hone Onna (betting-hone-onna223.ts), MAX (betting) mode:
//   wiring, Resentment (+1 per enemy attack, +5% ATK, max 6), revive at 4+ stacks with 20% max HP, 40% DEF ignored by
//   一步一息, passive suppression, AI target rows, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32x.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, withEnemiesSuppressed } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-hone-onna223.ts");
let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1000, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t32x" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const h = b.teams[0].members.find((e: any) => M.isHoneOnna(e));
  return { b, h, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(223, 60000, extra), unit(200, 30000), unit(203, 30000)];
const FOES = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(200, 700000, extra)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const act = async (b: any, e: any, skill: any, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  setOrbs(b, e, 8);
  await b.runPseudoTurn(e, type, { skill, target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const attack = async (b: any, src: any, dst: any, n = 1) => { for (let i = 0; i < n; i++) await act(b, src, src.skills[0], dst); };
/** A lethal single hit inside a skill scope (= one enemy attack). */
const slay = async (b: any, src: any, dst: any) => {
  await b.withinResolution({ id: "SKILL:test", type: "SKILL" }, () => b.damage(src, dst, 1e9, "NORMAL", 1, null));
  await b.drainEvents();
};
const defMul = (def: number) => 300 / (300 + def);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["223_01", "223_02", "223_03"].every(id => bettingKitSkillOf(id)?.module === "betting-hone-onna223.ts"));
  ok("compiled KB skill choice kept", bettingAiRuleOf(223) === null && !M.KIT.ruleSkill);
  const { b, h, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === h.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
}

sec("[1] Resentment: +1 per enemy attack, +5% ATK each, max 6");
{
  const { b, h, foes, allies } = await match(RED(), [...FOES(), weak(223, 600000)]);
  const base = h.base.atk;
  for (const n of [1, 2, 3]) {
    await attack(b, foes[0], h);
    ok(`${n} attack(s): ${n} stack(s), +${n * 5}% ATK`, M.resentmentOf(h) === n && near(h.prop("atk"), base * (1 + 0.05 * n), 1e-3), String(h.prop("atk")));
  }
  const three = await act(b, foes[3], sk(foes[3], "223_03"), h);
  ok("a 3-hit skill is one attack", hitsOn(three, foes[3], h).length === 3 && M.resentmentOf(h) === 4, String(M.resentmentOf(h)));
  await b.withinResolution({ id: "SKILL:test", type: "SKILL" }, () => b.damage(allies[1], h, 10, "NORMAL", 1, null));
  ok("damage from an ally: none", M.resentmentOf(h) === 4);
  await b.withinResolution({ id: "SKILL:test", type: "SKILL" }, () => b.damage(foes[0], h, 10, "CONDUCTION", 1, null));
  await b.withinResolution({ id: "SKILL:test", type: "SKILL" }, () => b.damage(foes[0], h, 10, "INDIRECT", 1, null));
  await b.damage(foes[0], h, 10, "NORMAL", 1, null);
  ok("conduction, indirect and skill-less damage: none", M.resentmentOf(h) === 4);
  await attack(b, foes[0], h, 5);
  ok("cap 6: +30%", M.resentmentOf(h) === 6 && near(h.prop("atk"), base * 1.3, 1e-3));
  const st = h.statuses.find((s: any) => s.def.id === M.RESENT_ID);
  ok("cannot be dispelled", !st.def.dispellable && !h.dispel(M.RESENT_ID));
  ok("the other Hone Onna keeps her own count", M.resentmentOf(foes[3]) === 0);
}

sec("[2] Defeat: 4 or more stacks => revive with 20% max HP, all stacks used, any number of times");
{
  const { b, h, foes } = await match(RED(), FOES());
  await attack(b, foes[0], h, 5);
  for (const round of [1, 2]) {
    if (round === 2) await attack(b, foes[0], h, 4);
    await slay(b, foes[0], h);
    ok(`defeat ${round}: revived with 20% max HP and no stack`, h.alive && !h.dead && near(h.hp, h.maxHp * 0.2, 2) && M.resentmentOf(h) === 0 && near(h.prop("atk"), h.base.atk), `${h.hp} / ${h.maxHp}`);
    ok(`defeat ${round}: back on the action bar`, b.timeline.has(h.id));
  }
  await attack(b, foes[0], h, 3);
  await slay(b, foes[0], h);
  ok("3 stacks: the lethal attack itself does not count, defeated for good", h.dead && !h.alive);

  const u = await match(RED(), [...FOES(), weak(223, 600000, { atk: 30000 })]);
  await attack(u.b, u.foes[0], u.h, 3);
  u.h.hp = 100;
  await u.b.withinResolution({ id: "SKILL:test", type: "SKILL" }, async () => { await u.b.damage(u.foes[0], u.h, 1, "NORMAL", 1, null); await u.b.damage(u.foes[0], u.h, 1e9, "NORMAL", 1, null); });
  await u.b.drainEvents();
  ok("the first hit of the lethal attack does not make the 4th either", u.h.dead);

  const r = await match(RED(), FOES());
  await attack(r.b, r.foes[0], r.h, 6);
  r.h.addStatus(markDef({ id: "t32x:heal", name: "减疗", category: StatusCategory.DEBUFF_STATE, desc: "t" } as any, StatusBook), r.foes[0].id, 1, 99, [{ prop: "healDown", value: 0.5, mode: "FIXED" }], 1);
  await slay(r.b, r.foes[0], r.h);
  ok("治疗: healing reduction applies", near(r.h.hp, r.h.maxHp * 0.1, 2), `${r.h.hp / r.h.maxHp}`);

  const m = await match(RED(), [...FOES(), weak(223, 600000, { atk: 400000 })]);
  await attack(m.b, m.foes[0], m.h, 4);
  const tr = await act(m.b, m.foes[3], sk(m.foes[3], "223_03"), m.h);
  ok("multi-hit: revived at the first lethal hit, the next one of the same attack gives no stack", tr.filter((t: any) => t.t === "REVIVE" && t.id === m.h.id).length === 1 && m.h.dead && M.resentmentOf(m.h) === 0);
}

sec("[3] Passive suppression");
{
  const seal = markDef({ id: "t32x:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);
  const { b, h, foes } = await match(RED(), FOES());
  await attack(b, foes[0], h, 4);
  h.addStatus(seal, foes[0].id, 1, 99, [], 1);
  await attack(b, foes[0], h);
  ok("sealed: no new stack, the old ones stay", M.resentmentOf(h) === 4);
  await slay(b, foes[0], h);
  ok("sealed: no revive", h.dead);
  const r = await match(RED(), FOES());
  await attack(r.b, r.foes[0], r.h, 5);
  await withEnemiesSuppressed(r.b, r.foes[0], { soul: true, passive: true }, () => slay(r.b, r.foes[0], r.h));
  ok("defeated by damage that triggers no passive: no revive", r.h.dead);
}

sec("[4] 一步一息: 3 x 94%, 40% of the DEF ignored; 骨刃 125% with full DEF");
{
  const { b, h, foes } = await match(RED(), FOES());
  const three = hitsOn(await act(b, h, sk(h, "223_03"), foes[0]), h, foes[0]);
  const def = foes[0].prop("def");
  ok("3 hits of 94%", three.length === 3 && three.every(t => near(t.breakdown.base / h.prop("atk"), 0.94)));
  ok("DEF counted at 60%", three.every(t => near(t.breakdown.final / t.breakdown.raw, defMul(def * 0.6))), String(three[0].breakdown.final / three[0].breakdown.raw));
  ok("only the target is hit", foes.slice(1).every(f => f.hp === f.maxHp));
  const one = hitsOn(await act(b, h, sk(h, "223_01"), foes[0]), h, foes[0]);
  ok("basic: 125%, full DEF", one.length === 1 && near(one[0].breakdown.base / h.prop("atk"), 1.25) && near(one[0].breakdown.final / one[0].breakdown.raw, defMul(def)));
  setOrbs(b, h, 0);
  const mark = b.trace.length;
  await b.runPseudoTurn(h, "PSEUDO_TURN", { skill: sk(h, "223_03"), target: foes[0] });
  const fb = hitsOn((b.trace as any[]).slice(mark), h, foes[0]);
  ok("onibi-short: one basic with full DEF", fb.length === 1 && near(fb[0].breakdown.final / fb[0].breakdown.raw, defMul(def)));
}

sec("[5] AI and full battle");
{
  const turn = async (orbs: number, setup: (foes: any[]) => void) => {
    const { b, h, foes } = await match(RED(), FOES());
    setup(foes);
    setOrbs(b, h, orbs);
    const mark = b.trace.length;
    await b.runTurn(h, "NORMAL");
    const tr = (b.trace as any[]).slice(mark);
    return { chosen: tr.find(t => t.t === "AI_DECISION" && t.actor === h.id)?.chosen, hit: foes.findIndex(f => hitsOn(tr, h, f).length > 0) };
  };
  const hurt = (...r: number[]) => (foes: any[]) => foes.forEach((f, i) => { f.hp = f.maxHp * r[i]; });
  const a = await turn(8, hurt(0.7, 0.8, 0.9));
  ok("3 onibi: 一步一息 on the highest HP ratio", a.chosen === "一步一息" && a.hit === 2, JSON.stringify(a));
  const c = await turn(0, hurt(0.7, 0.25, 0.9));
  ok("no onibi: 骨刃, below 30% HP first", c.chosen === "骨刃" && c.hit === 1, JSON.stringify(c));

  let revives = 0;
  for (const seed of [3, 4, 5]) {
    const r = await match([unit(223, 9000, { spd: 130 }), unit(200, 60000), unit(203, 60000)], [unit(203, 60000), unit(205, 60000), unit(215, 60000)], seed, false);
    await r.b.run();
    const tr = r.b.trace as any[];
    revives += tr.filter(t => t.t === "SELF_REVIVE" && t.id === r.h.id).length;
    ok(`battle ${seed} finishes, stacks gained`, r.b.winner !== null && r.b.winner !== undefined && tr.some(t => t.t === "STACKS" && t.status === M.RESENT_ID), `${r.b.winner} ${r.b.endReason}`);
  }
  console.log("  (revives in 3 battles: " + revives + ")");
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, h, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:223:death") && !b.bus.hasHandler("betting:223:pierce"));
  ok("BASE: target hook inert", M.KIT.target!(h, sk(h, "223_03").ir, b.teams[1].members) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32x: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
