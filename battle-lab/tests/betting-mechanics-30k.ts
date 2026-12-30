// tests/betting-mechanics-30k.ts — pool kit 烟烟罗 281 Enenra (betting-enenra281.ts), MAX (betting) mode:
//   wiring + IR, 蹂躏 125%, 烟之鬼 (5 × 23% + 53% all, +30% per crit), 扑朔迷离 (40% / -30% damage cut, per-hit 10% base
//   Morph, bearer turns, passive suppression), AI (KB rows + random target), full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30k.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-enenra281.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
// Plain foes: 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const FOES = (extra: any = {}) => [203, 205, 202].map(id => unit(id, 900000, { atk: 1, spd: 50, ...extra }));
const RED = (extra: any = {}) => [unit(281, 60000, extra), unit(202, 30000), unit(203, 30000)];
const IMMOVABLE = { efr: 1000000 };   // Morph is always resisted
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30k" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, installed, e: b.teams[0].members.find((x: any) => M.isEnenra281(x)), foes: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const hits = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const basesOf = (tr: any[], src: any, dst: any): number[] => hits(tr, src, dst).map((t: any) => Number(t.breakdown.base));
const morphOf = (e: any) => e.statuses.find((s: any) => s.def.id === "morph");
/** Runs `fn` with every testHit answered by `answer(p)`. */
async function withRolls<T>(b: any, answer: (p: number) => boolean, fn: () => Promise<T>): Promise<T> {
  b.rng.testHit = (p: number) => answer(p);
  try { return await fn(); } finally { delete b.rng.testHit; }
}

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["281_01", "281_02", "281_03"].every(id => bettingKitSkillOf(id)?.module === "betting-enenra281.ts"));
  const { b, e, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === e.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: 125% / 23% + 53%, cost 3, no compiled Morph slot", sk(e, "281_01").ir.damage[0].ratioMax === 125
    && sk(e, "281_03").ir.damage[0].ratioMax === 23 && sk(e, "281_03").ir.damage[1].ratioMax === 53
    && sk(e, "281_03").ir.orb.cost === 3 && sk(e, "281_02").ir.controlRefs.length === 0);
}

sec("[1] Attack ratios and crit bonus");
{
  const { b, e, foes } = await match(RED(), FOES(IMMOVABLE));
  const atk = e.prop("atk");
  const basic = await cast(b, e, "281_01", foes[1]);
  ok("basic: 1 hit of 125% on the target only", basesOf(basic, e, foes[1]).length === 1 && near(basesOf(basic, e, foes[1])[0], atk * 1.25)
    && hits(basic, e, foes[0]).length === 0);
  setOrbs(b, e, 3);
  const plain = await cast(b, e, "281_03", foes[1]);
  const on1 = basesOf(plain, e, foes[1]);
  ok("no crit: 5 x 23% then 53% on the target", on1.length === 6 && on1.slice(0, 5).every(x => near(x, atk * 0.23)) && near(on1[5], atk * 0.53), on1.join(","));
  ok("no crit: 53% once on the others", [foes[0], foes[2]].every(f => basesOf(plain, e, f).length === 1 && near(basesOf(plain, e, f)[0], atk * 0.53)));
  ok("3 onibi paid", b.teams[e.teamId].orbs.current === 0);

  const crit = await match(RED({ cri: 100 }), FOES(IMMOVABLE));
  setOrbs(crit.b, crit.e, 3);
  const all = await cast(crit.b, crit.e, "281_03", crit.foes[0]);
  ok("5 crits: last hit x 2.5 on everyone", crit.foes.every(f => near(basesOf(all, crit.e, f).at(-1)!, crit.e.prop("atk") * 0.53 * 2.5)));

  const half = await match(RED({ cri: 50 }), FOES(IMMOVABLE), 5);
  const seen = new Set<number>();
  let consistent = true;
  for (let i = 0; i < 12; i++) {
    setOrbs(half.b, half.e, 3);
    const tr = await cast(half.b, half.e, "281_03", half.foes[0]);
    const n = hits(tr, half.e, half.foes[0]).slice(0, 5).filter((t: any) => t.crit).length;
    seen.add(n);
    consistent &&= half.foes.every(f => near(basesOf(tr, half.e, f).at(-1)!, half.e.prop("atk") * 0.53 * (1 + 0.3 * n)));
  }
  ok("50% crit: +30% per actual crit in 12 casts", consistent && seen.size > 1, [...seen].join(","));
}

sec("[2] Target dies early; onibi-short");
{
  const { b, e, foes } = await match(RED(), FOES(IMMOVABLE));
  foes[0].hp = 1;
  setOrbs(b, e, 3);
  const tr = await cast(b, e, "281_03", foes[0]);
  ok("target dead after hit 1: other single hits lost, 53% still hits the rest", hits(tr, e, foes[0]).length === 1
    && [foes[1], foes[2]].every(f => basesOf(tr, e, f).length === 1));
  setOrbs(b, e, 2);
  const short = await cast(b, e, "281_03", foes[1]);
  ok("onibi-short: basic attack instead", basesOf(short, e, foes[1]).length === 1 && near(basesOf(short, e, foes[1])[0], e.prop("atk") * 1.25)
    && b.teams[e.teamId].orbs.current === 2);
}

sec("[3] Damage cut: 40% chance, -30%");
{
  const { b, e, foes } = await match(RED(), FOES({ atk: 100 }), 7);
  const hit = async (type: any = DamageType.NORMAL) => Number((await b.damage(foes[0], e, 100, type)).final);
  const full = await withRolls(b, () => false, () => hit());
  const cut = await withRolls(b, p => near(p, 0.4), () => hit());
  ok("proc: damage x 0.7", full > 0 && near(cut, full * 0.7), full + " -> " + cut);
  const indFull = await withRolls(b, () => false, () => hit(DamageType.INDIRECT));
  const indCut = await withRolls(b, p => near(p, 0.4), () => hit(DamageType.INDIRECT));
  ok("indirect damage too", near(indCut, indFull * 0.7), indFull + " -> " + indCut);
  let procs = 0;
  const N = 1000;
  for (let i = 0; i < N; i++) { e.hp = e.maxHp; if ((await hit()) < full * 0.9) procs++; }
  ok("rate about 40%", procs / N > 0.35 && procs / N < 0.45, String(procs / N));
  const ally = b.teams[0].members.find((x: any) => x.id !== e.id);
  ok("allies are not protected", near(await withRolls(b, p => near(p, 0.4), async () => Number((await b.damage(foes[0], ally, 100, DamageType.NORMAL)).final)),
    await withRolls(b, () => false, async () => Number((await b.damage(foes[0], ally, 100, DamageType.NORMAL)).final))));
  const seal = markDef({ id: "t30k:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);
  e.addStatus(seal, foes[0].id, 1, 9, [], 1);
  ok("sealed: no cut", near(await withRolls(b, p => near(p, 0.4), () => hit()), full));
  const tr = await withRolls(b, p => near(p, 0.1), () => cast(b, e, "281_01", foes[0]));
  ok("sealed: no Morph roll", !morphOf(foes[0]) && !tr.some((t: any) => /^STATUS_(APPLY|MISS|RESIST)/.test(t.t) && t.status === "morph"));
}

sec("[4] Morph: 10% base chance per hit, 1 bearer turn");
{
  const { b, e, foes } = await match(RED(), FOES(), 3);
  const N = 1500;
  let landed = 0;
  for (let i = 0; i < N; i++) {
    foes[0].hp = foes[0].maxHp;
    await cast(b, e, "281_01", foes[0]);
    const st = morphOf(foes[0]);
    if (st) { landed++; foes[0].expireStatus(st); }
  }
  ok("basic: about 10%", landed / N > 0.075 && landed / N < 0.125, String(landed / N));
  setOrbs(b, e, 3);
  const tr = await cast(b, e, "281_03", foes[0]);
  const rolls = (f: any) => tr.filter((t: any) => t.dst === f.id && t.status === "morph").length;
  ok("烟之鬼: 6 rolls on the target, 1 on the others", rolls(foes[0]) === 6 && rolls(foes[1]) === 1 && rolls(foes[2]) === 1, foes.map(rolls).join(","));

  const r = await match(RED({ efh: 100000 }), FOES(), 3);
  for (let i = 0; i < 40 && !morphOf(r.foes[0]); i++) await cast(r.b, r.e, "281_01", r.foes[0]);
  const st = morphOf(r.foes[0]);
  ok("Morph: undispellable, no action, passives off, 1 bearer turn", !!st && !st.def.dispellable && st.def.preventsAction && st.def.suppressPassive
    && st.def.durationPolicy === "TARGET_TURN" && st.remaining === 1, JSON.stringify({ r: st?.remaining, p: st?.def.durationPolicy }));
  const safe = await match(RED(), FOES(IMMOVABLE), 3);
  for (let i = 0; i < 100; i++) await cast(safe.b, safe.e, "281_01", safe.foes[0]);
  ok("effect RES blocks it", !morphOf(safe.foes[0]));
  await r.b.damage(r.e, r.foes[1], 100, DamageType.INDIRECT);
  ok("damage outside her skills never rolls", !(r.b.trace as any[]).some((t: any) => t.dst === r.foes[1].id && t.status === "morph"));
}

sec("[5] AI target");
{
  const { e, foes } = await match(RED(), FOES(), 2);
  const picks = new Set<number>();
  for (let i = 0; i < 60; i++) picks.add(M.KIT.target!(e, sk(e, "281_03").ir, foes)!.target.id);
  ok("烟之鬼: every enemy can be picked", picks.size === 3);
  ok("蹂躏 keeps the KB rule; other units untouched", M.KIT.target!(e, sk(e, "281_01").ir, foes) === null && M.KIT.target!(foes[0], sk(e, "281_03").ir, [e]) === null);
}

sec("[6] Full battle");
{
  const { b, e } = await match([unit(281, 60000, { spd: 130, cri: 50, efh: 100 }), unit(202, 60000), unit(203, 60000)],
    [unit(203, 60000), unit(205, 60000), unit(202, 60000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === e.id);
  ok("烟之鬼 exactly when 3 onibi are there", dec.length > 0 && dec.every((x: any) => (x.chosen === "烟之鬼") === (x.orbs >= 3)), dec.map((x: any) => x.orbs + x.chosen).join(","));
  const tgt = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === e.id);
  ok("烟之鬼 target rule from the kit", tgt.some((x: any) => x.skill === "烟之鬼" && String(x.rule).includes("随机")), JSON.stringify(tgt[0] ?? {}).slice(0, 200));
  ok("蹂躏 KB target rule", tgt.filter((x: any) => x.skill === "蹂躏").every((x: any) => x.rule === "优先选择血量低于20%的单位"));
  ok("damage cut seen", tr.some((x: any) => x.t === "PASSIVE_PROC" && x.actor === e.id && x.effect === "该次伤害降低30%"));
  const longer = await match(RED({ efh: 100000, spd: 60 }), FOES({ spd: 200 }), 4);
  for (let i = 0; i < 60 && !morphOf(longer.foes[0]); i++) await cast(longer.b, longer.e, "281_01", longer.foes[0]);
  const mark = longer.b.trace.length, foe = longer.foes[0];
  const casts = () => (longer.b.trace as any[]).slice(mark).filter((t: any) => t.t === "SKILL_CAST" && t.actor === foe.id).length;
  const wasMorphed = !!morphOf(foe);
  await longer.b.runTurn(foe, "NORMAL");
  ok("morphed foe loses its next turn, then recovers", wasMorphed && !morphOf(foe) && casts() === 0);
  await longer.b.runTurn(foe, "NORMAL");
  ok("the turn after, it acts again", casts() === 1, String(casts()));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, e, foes, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:281:cut:" + e.id) && !b.bus.hasHandler("betting:281:morph:" + e.id));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(e, "281_03").ir) === null && M.KIT.target!(e, sk(e, "281_03").ir, foes) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30k: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
