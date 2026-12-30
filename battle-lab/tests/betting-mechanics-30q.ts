// tests/betting-mechanics-30q.ts — pool kit 茨木童子 265 Ibaraki Doji (betting-ibaraki265.ts), MAX (betting) mode:
//   wiring, Fury (per attack, per 30% max HP lost, ratio, lethal immunity, seal), excess damage, Execution (shields,
//   immunity, lethal prevention, sharing, revive max HP), compiled AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30q.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-ibaraki265.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 300, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30q" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, installed, ib: b.teams[0].members[0] as any, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(265, 60000, extra), unit(202, 30000), unit(203, 30000)];
const FOES = () => [weak(203, 900000), weak(205, 800000), weak(202, 700000)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => {
  if (id === "265_03") setOrbs(b, e, 8);
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;
const hitBy = async (b: any, src: any, dst: any, amount: number) => { await b.damage(src, dst, amount, DamageType.FIXED); await b.drainEvents(); };
const execRows = (b: any) => (b.trace as any[]).filter(t => t.t === "MAX_HP_CHANGE" && t.skill === "处决");
const status = (e: any, o: any) => e.addStatus(markDef({ category: StatusCategory.BUFF_STATE, desc: o.id, name: o.id, ...o }, StatusBook), e.id, 1, 99, [], 1);
const HALF = 0.5;   // 300 DEF
const ATK = 3000;

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["265_01", "265_02", "265_03"].every(id => bettingKitSkillOf(id)?.module === "betting-ibaraki265.ts"));
  ok("compiled AI kept", bettingAiRuleOf(265) === null && !M.KIT.ruleSkill && !M.KIT.target);
  const { b, ib, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === ib.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: ratios 125 / 620, cost 3, passive damage slot gone", sk(ib, "265_01").ir.damage[0].ratioMax === M.IBARAKI265.basic
    && sk(ib, "265_03").ir.damage[0].ratioMax === M.IBARAKI265.hand && sk(ib, "265_03").ir.orb.cost === 3 && sk(ib, "265_02").ir.damage.length === 0);
  ok("Inferno Ibaraki 322 is not this unit", !M.isIbaraki265((await match([unit(322, 60000)], FOES())).ib));
}

sec("[1] Fury: +1 per attack without a defeat, +100 points each");
{
  const { b, ib, foes } = await match(RED(), FOES());
  const loss = async (id: string) => { const h = foes[0].hp; await cast(b, ib, id, foes[0]); return h - foes[0].hp; };
  for (const [i, r] of [1.25, 2.25, 3.25, 4.25, 4.25].entries()) {
    const d = await loss("265_01");
    ok("basic with " + Math.min(i, 3) + " Fury = " + r * 100 + "%", near(d, ATK * r * HALF, 1), String(d));
  }
  ok("capped at 3", M.furyOf(ib) === 3);
  const d = await loss("265_03");
  ok("Hell's Hand with 3 Fury = 920%", near(d, ATK * 9.2 * HALF, 1), String(d));
  ok("others untouched, no Execution", foes[1].hp === foes[1].maxHp && execRows(b).length === 0);
  setOrbs(b, ib, 0);
  const h = foes[0].hp;
  await b.runPseudoTurn(ib, "PSEUDO_TURN", { skill: sk(ib, "265_03"), target: foes[0] });
  ok("0 onibi: falls back to one basic", near(h - foes[0].hp, ATK * 4.25 * HALF, 1), String(h - foes[0].hp));
  const s = await match(RED(), FOES());
  status(s.ib, { id: "t30q:seal", suppressPassive: true });
  await cast(s.b, s.ib, "265_01", s.foes[0]);
  await hitBy(s.b, s.foes[0], s.ib, s.ib.maxHp * 0.7);
  ok("passive suppression: no Fury", M.furyOf(s.ib) === 0);
}

sec("[2] Fury: each 30% max HP lost, lethal immunity at 3");
{
  const { b, ib, foes } = await match(RED(), FOES());
  await hitBy(b, foes[0], ib, ib.maxHp * 0.2);
  ok("20% lost: none", M.furyOf(ib) === 0);
  await hitBy(b, foes[0], ib, ib.maxHp * 0.1);
  ok("30% lost in two hits: 1", M.furyOf(ib) === 1);
  ib.hp = ib.maxHp;
  await hitBy(b, foes[0], ib, ib.maxHp * 0.65);
  ok("65% in one hit: +2", M.furyOf(ib) === 3);
  const hp = ib.hp;
  await hitBy(b, foes[0], ib, ib.maxHp * 9);
  ok("first lethal hit at 3 Fury negated, Fury kept", ib.alive && near(ib.hp, hp) && M.furyOf(ib) === 3, ib.hp + " / " + hp);
  await cast(b, ib, "265_01", foes[0]);
  await hitBy(b, foes[0], ib, ib.maxHp * 9);
  ok("second lethal hit kills", !ib.alive);
  const t = await match(RED(), FOES());
  await cast(t.b, t.ib, "265_01", t.foes[0]); await cast(t.b, t.ib, "265_01", t.foes[0]);
  await hitBy(t.b, t.foes[0], t.ib, t.ib.maxHp * 9);
  ok("2 Fury: no immunity", !t.ib.alive);
  const l = await match(RED(), FOES());
  l.b.lose(l.ib, l.ib.maxHp * 0.3); await l.b.drainEvents();
  ok("HP loss counts", M.furyOf(l.ib) === 1);
  const d = await match(RED(), FOES());
  for (let i = 0; i < 3; i++) await cast(d.b, d.ib, "265_01", d.foes[0]);
  d.ib.expireStatus(d.ib.statuses.find((s: any) => s.def.id === M.FURY_ID));
  await hitBy(d.b, d.foes[0], d.ib, d.ib.maxHp * 9);
  ok("Fury dispelled: immunity gone with it", !d.ib.alive);
}

sec("[3] Excess damage of a defeat");
{
  const { b, ib, foes } = await match(RED(), FOES());
  foes[0].hp = 1000;
  const h1 = foes[1].hp, h2 = foes[2].hp;
  await cast(b, ib, "265_01", foes[0]);
  const want = ATK * 1.25 * HALF - 1000;
  ok("basic kill: every other enemy takes the excess exactly", !foes[0].alive && near(h1 - foes[1].hp, want) && near(h2 - foes[2].hp, want), [h1 - foes[1].hp, want].join(" / "));
  ok("no Fury on a defeat, no Execution for the basic", M.furyOf(ib) === 0 && execRows(b).length === 0);
  const c = await match(RED(), FOES());
  c.foes[0].hp = 100; c.foes[1].hp = 100;
  const h = c.foes[2].hp;
  await cast(c.b, c.ib, "265_01", c.foes[0]);
  ok("excess kill does not chain", !c.foes[1].alive && near(h - c.foes[2].hp, ATK * 1.25 * HALF - 100), String(h - c.foes[2].hp));
  const s = await match(RED(), FOES());
  status(s.ib, { id: "t30q:seal", suppressPassive: true });
  s.foes[0].hp = 100;
  await cast(s.b, s.ib, "265_01", s.foes[0]);
  ok("passive suppression: no excess", !s.foes[0].alive && s.foes[1].hp === s.foes[1].maxHp);
}

sec("[4] Hell's Hand: Execution");
const EXEC = ATK * 3.25 * HALF - 1;
{
  const { b, ib, foes } = await match(RED(), FOES());
  foes[0].hp = 5000;
  const h = foes[1].hp, max = foes[0].maxHp;
  await cast(b, ib, "265_03", foes[0]);
  const deaths = (b.trace as any[]).filter(t => t.t === "DEATH" && t.id === foes[0].id);
  ok("lethal => executed, one defeat", !foes[0].alive && execRows(b).length === 1 && deaths.length === 1);
  ok("excess = 325% hit against 1 HP", near(h - foes[1].hp, EXEC, 1), [h - foes[1].hp, EXEC].join(" / "));
  ok("max HP restored for a revive", foes[0].maxHp === max);

  const p = await match(RED(), FOES());
  p.b.bus.register({ id: "t30q:save", ownerId: 0, code: EV.DEATH_PREVENTION, range: "ALL", priority: 0, passive: false,
    fn: async (k: any) => { if (k.target === p.foes[0]) { k.prevented = true; k.target.hp = 500; k.target.hpZero = false; } } });
  let shared = 0;
  p.b.bus.register({ id: "t30q:share", ownerId: 0, code: EV.BEFORE_DAMAGE, range: "ALL", priority: 0, passive: false,
    fn: async (k: any) => { if (k.input.skillTag !== M.EXECUTION_TAG) return; if (k.result.canBeShared !== false) shared++; k.cancelled = true; k.result.final = 0;
      p.foes[0].addShield({ value: 1e6, sourceId: p.foes[0].id, dispellable: true, tag: "t30q" });
      status(p.foes[0], { id: "t30q:undying", preventsLethal: "ONE" }); status(p.foes[0], { id: "t30q:immune", immuneTo: ["DAMAGE"] }); } });
  p.foes[0].hp = 5000;
  const h2 = p.foes[1].hp;
  await cast(p.b, p.ib, "265_03", p.foes[0]);
  ok("shield, immunity, undying, dodge and defeat prevention do not save it", !p.foes[0].alive && shared === 0);
  ok("excess unchanged", near(h2 - p.foes[1].hp, EXEC, 1), String(h2 - p.foes[1].hp));

  const u = await match(RED(), FOES());
  status(u.foes[0], { id: "t30q:undying", preventsLethal: "ONE" });
  u.foes[0].hp = 5000;
  await cast(u.b, u.ib, "265_03", u.foes[0]);
  ok("a lethal-preventing status stops the first hit: no Execution, +1 Fury", u.foes[0].alive && execRows(u.b).length === 0 && M.furyOf(u.ib) === 1);

  const sh = await match(RED(), FOES());
  sh.foes[0].hp = 5000;
  sh.foes[0].addShield({ value: 1e6, sourceId: sh.foes[0].id, dispellable: true, tag: "t30q" });
  await cast(sh.b, sh.ib, "265_03", sh.foes[0]);
  ok("the first hit is absorbed by shields as usual", sh.foes[0].alive && sh.foes[0].hp === 5000 && execRows(sh.b).length === 0);
}
{
  const { b, ib, foes } = await match(RED(), FOES());
  const s = b.addSummon(foes[0], { tipsId: "9999", name: "dummy", hp: { prop: "hp", ratio: 0.001 }, inheritInitialStats: false, noAction: true,
    suppressSoul: false, suppressPassive: false, immuneTo: [], inherit: [], spdBonus: 0, evidence: "test" }, { hasSkills: false });
  const h = foes[1].hp;
  await cast(b, ib, "265_03", s);
  ok("summon: plain defeat, no Execution, no excess, +1 Fury", !!s && !s.alive && execRows(b).length === 0 && foes[1].hp === h && M.furyOf(ib) === 1);
}

sec("[5] AI and full battle");
{
  const { b, ib } = await match([unit(265, 60000, { spd: 150, atk: 5000 }), unit(202, 60000), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner === 0 || b.winner === 1, String(b.winner));
  const dec = tr.filter(x => x.t === "AI_DECISION" && x.actor === ib.id);
  ok("Hell's Hand chosen exactly when affordable", dec.length > 0 && dec.every(x => (x.chosen === "地狱之手") === (x.orbs >= 3)));
  const tgt = tr.filter(x => x.t === "AI_TARGET" && x.actor === ib.id);
  ok("target rules compiled and applied", tgt.length > 0 && tgt.every(x => x.applied && String(x.rule).startsWith("优先选择生命比例低的敌方")));
  ok("Execution and excess damage happened", execRows(b).length > 0 && tr.some(x => x.t === "PASSIVE_PROC" && x.actor === ib.id && x.skill === "迁怒"));
}
{
  const { b, ib, foes } = await match(RED(), FOES());
  foes[1].hp *= 0.5;
  setOrbs(b, ib, 8);
  await b.runTurn(ib, "NORMAL");
  ok("Hell's Hand hits the lowest HP ratio", foes[0].hp === foes[0].maxHp && foes[2].hp === foes[2].maxHp && foes[1].hp < foes[1].maxHp * 0.5);
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, ib, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed, hook inert", installed.length === 0 && !b.bus.hasHandler("betting:265:after-hit") && M.KIT.damageHook!(sk(ib, "265_03").ir) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30q: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
