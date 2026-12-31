// tests/betting-mechanics-32p.ts — pool kit 首无 244 Kubinashi (betting-kubinashi244.ts), MAX (betting) mode:
//   wiring + IR patch, 冥火 crit steal (amount, timing, durations, one target at a time, death, immunity, suppression, what
//   does not steal), 虚无 246% with 40% DEF ignored (with 网切 too), onibi-short fallback, compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32p.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-kubinashi244.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}, soulIds: number[] = []) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds,
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, cri: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t32p" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, installed, k: b.teams[0].members.find((e: any) => M.isKubinashi(e)), foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}, souls: number[] = []) => [unit(244, 60000, extra, souls), unit(203, 30000)];
const FOES = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "NORMAL") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const cri = (e: any) => Number(e.prop("cri"));
const BASIC = "244_01", VOID = "244_03";

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["244_01", "244_02", "244_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kubinashi244.ts"));
  ok("compiled KB AI kept (no hand-written rule)", bettingAiRuleOf(244) === null && !M.KIT.ruleSkill && !M.KIT.target);
  const { b, k, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("compiled steal slot removed", (sk(k, "244_02").ir.steals ?? []).length === 0);
}

sec("[1] 冥火: 40 points of crit move after the hit");
{
  const { b, k, foes } = await match(RED({ cri: 10 }), FOES());
  const tr = await act(b, k, BASIC, foes[0]);
  const hit = hitsOn(tr, k, foes[0]);
  ok("重击: one hit of 125%", hit.length === 1 && near(hit[0].breakdown.base, k.prop("atk") * 1.25, 1e-3));
  ok("the stealing hit itself uses Kubinashi's old crit", near(hit[0].breakdown.crit.cri, 0.1));
  ok("50% crit target: 50% -> 10%", near(cri(foes[0]), 0.1), String(cri(foes[0])));
  ok("Kubinashi: 10% -> 50%", near(cri(k), 0.5), String(cri(k)));
  const next = await act(b, k, BASIC, foes[0]);
  ok("next turn's hit uses the stolen crit", near(hitsOn(next, k, foes[0])[0].breakdown.crit.cri, 0.5));
  ok("same target again: refreshed, not stacked", near(cri(foes[0]), 0.1) && near(cri(k), 0.5), cri(foes[0]) + "/" + cri(k));
  const none = await match(RED({ cri: 10 }), FOES({ cri: 0 }));
  await act(none.b, none.k, BASIC, none.foes[0]);
  ok("target without crit: Kubinashi still gains 40 points", near(cri(none.k), 0.5) && none.foes[0].hasStatus(M.ROBBED_ID));
}

sec("[2] 1 turn, counted on each bearer's own turns");
{
  const { b, k, foes, allies } = await match(RED({ cri: 10 }), FOES());
  await act(b, k, BASIC, foes[0]);
  await act(b, allies[1], "203_01", foes[1]);
  await act(b, foes[1], "205_01", allies[1]);
  ok("other units' turns do not count", near(cri(foes[0]), 0.1) && near(cri(k), 0.5));
  await act(b, foes[0], "203_01", allies[1], "PSEUDO_TURN");
  ok("a pseudo turn of the target does not count", near(cri(foes[0]), 0.1));
  const own = await act(b, foes[0], "203_01", allies[1]);
  ok("the target acts once with the reduced crit", near(hitsOn(own, foes[0], allies[1])[0].breakdown.crit.cri, 0.1));
  ok("the target's crit is back after its own turn", near(cri(foes[0]), 0.5));
  ok("Kubinashi keeps the stolen crit for the next turn", near(cri(k), 0.5));
  const p = await match(RED({ cri: 10 }), FOES());
  await act(p.b, p.k, BASIC, p.foes[0], "PSEUDO_TURN");
  ok("outside Kubinashi's turn (counter / assist) it steals too", near(cri(p.k), 0.5) && near(cri(p.foes[0]), 0.1));
}

sec("[3] One target at a time");
{
  const { b, k, foes } = await match(RED({ cri: 10 }), [weak(203, 900000), weak(205, 800000, { cri: 100 }), weak(202, 700000, { cri: 0 })]);
  await act(b, k, BASIC, foes[0]);
  const tr = await act(b, k, BASIC, foes[1]);
  ok("the first target gets its crit back at once", near(cri(foes[0]), 0.5) && tr.some(t => t.t === "STEAL_RETURN" && t.id === foes[0].id));
  ok("the new target loses 40 points of its 100%", near(cri(foes[1]), 0.6), String(cri(foes[1])));
  ok("Kubinashi holds only the new steal", near(cri(k), 0.5), String(cri(k)));
  await act(b, k, BASIC, foes[2]);
  ok("a target without crit takes the steal over as well", near(cri(foes[1]), 1) && near(cri(k), 0.5), cri(foes[1]) + "/" + cri(k));
}

sec("[4] Defeat, dispel, immunity");
{
  const { b, k, foes } = await match(RED({ cri: 10 }), FOES());
  await act(b, k, BASIC, foes[0]);
  await b.damage(foes[1], k, 1e9, "NORMAL", 1, null);
  await b.drainEvents();
  ok("Kubinashi defeated: the crit goes back", k.dead && near(cri(foes[0]), 0.5) && !k.hasStatus(M.STOLEN_ID));

  const v = await match(RED({ cri: 10 }), FOES());
  await act(v.b, v.k, BASIC, v.foes[0]);
  await v.b.damage(v.allies[1], v.foes[0], 1e9, "NORMAL", 1, null);
  await v.b.drainEvents();
  ok("target defeated: Kubinashi keeps the stolen crit until it runs out", v.foes[0].dead && near(cri(v.k), 0.5));
  const lethal = await match(RED({ cri: 10, atk: 9e6 }), FOES());
  await act(lethal.b, lethal.k, BASIC, lethal.foes[0]);
  ok("a target killed by the hit gives nothing", lethal.foes[0].dead && near(cri(lethal.k), 0.1));

  const im = await match(RED({ cri: 10 }), FOES());
  const immune = markDef({ id: "t32p:immune", name: "免疫减益", category: StatusCategory.BUFF_STATE, immuneTo: ["DEBUFF"], desc: "免疫减益" } as any, StatusBook);
  await act(im.b, im.k, BASIC, im.foes[1]);
  im.foes[0].addStatus(immune, im.foes[0].id, 1, 99, [], 1);
  const tr = await act(im.b, im.k, BASIC, im.foes[0]);
  ok("debuff immunity stops it, the running steal is left alone", near(cri(im.foes[0]), 0.5) && near(cri(im.k), 0.1) && near(cri(im.foes[1]), 0.1) && tr.some(t => t.t === "IMMUNE"), cri(im.foes[0]) + "/" + cri(im.k));

  const res = await match(RED({ cri: 10 }), FOES({ efr: 1000000 }));
  await act(res.b, res.k, BASIC, res.foes[0]);
  ok("no chance written: not contested by effect RES", near(cri(res.foes[0]), 0.1));
}

sec("[5] What does not steal");
{
  const { b, k, foes } = await match(RED({ cri: 10 }), FOES());
  await dealDamage(b, { source: k, target: foes[0], base: 1000, rate: 1, type: DamageType.TRUE, skillTag: "soul:针女" });
  ok("soul damage", near(cri(k), 0.1) && near(cri(foes[0]), 0.5));
  const seal = markDef({ id: "t32p:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  await act(b, k, BASIC, foes[0]);
  k.addStatus(seal, foes[1].id, 1, 99, [], 1);
  await act(b, k, BASIC, foes[1]);
  ok("passive sealed: no new steal", near(cri(foes[1]), 0.5));
  ok("the stolen crit ends with Kubinashi's next turn", near(cri(k), 0.1) && !k.hasStatus(M.STOLEN_ID), String(cri(k)));
}

sec("[6] 虚无: 246% ATK, 40% of the target's DEF ignored");
{
  const { b, k, foes } = await match(RED(), FOES());
  setOrbs(b, k, 3);
  const h = hitsOn(await act(b, k, VOID, foes[0]), k, foes[0]);
  ok("one hit of 246%", h.length === 1 && near(h[0].breakdown.base, k.prop("atk") * 2.46, 1e-3));
  ok("DEF 400 counts as 240", near(h[0].final, Math.round(k.prop("atk") * 2.46 * 300 / 540), 1), String(h[0].final));
  ok("3 onibi paid", b.teams[0].orbs.current === 0);
  ok("it steals too", near(cri(foes[0]), 0.1));
  setOrbs(b, k, 0);
  const fb = hitsOn(await act(b, k, VOID, foes[0]), k, foes[0]);
  ok("onibi-short: 重击, full DEF", fb.length === 1 && near(fb[0].breakdown.base, k.prop("atk") * 1.25, 1e-3)
    && near(fb[0].final, k.prop("atk") * 1.25 * 300 / 700 * (fb[0].crit ? 1.5 : 1), 1), String(fb[0]?.final));
  const bare = await match(RED(), FOES({ def: 0 }));
  setOrbs(bare.b, bare.k, 3);
  const z = hitsOn(await act(bare.b, bare.k, VOID, bare.foes[0]), bare.k, bare.foes[0]);
  ok("0 DEF: plain damage, no forced crit", near(z[0].final, bare.k.prop("atk") * 2.46, 1) && !z[0].crit);
}

sec("[7] 网切 on top: the ignored parts multiply");
{
  const NET_CUTTER = Array(4).fill(18);
  const seen = new Set<number>();
  for (let seed = 1; seed <= 12; seed++) {
    const { b, k, foes } = await match(RED({}, NET_CUTTER), FOES(), seed);
    setOrbs(b, k, 3);
    const t = hitsOn(await act(b, k, VOID, foes[0]), k, foes[0])[0];
    seen.add(Math.round(300 / (t.breakdown.raw ? t.final / t.breakdown.raw : 1) - 300));
  }
  ok("counted DEF is 240 (no proc) or 132 (400 x 0.55 x 0.6)", [...seen].every(v => Math.abs(v - 240) <= 1 || Math.abs(v - 132) <= 1) && seen.size >= 2, [...seen].join());
}

sec("[8] AI (compiled KB rows) and full battle");
{
  const dec = (tr: any[], k: any) => tr.filter(x => x.t === "AI_DECISION" && x.actor === k.id);
  const { b, k, foes } = await match(RED(), FOES());
  foes[1].hp = foes[1].maxHp * 0.35;
  setOrbs(b, k, 3);
  let mark = b.trace.length;
  await b.runTurn(k, "NORMAL");
  ok("3 onibi => 虚无", dec(b.trace.slice(mark), k)[0]?.chosen === "虚无");
  setOrbs(b, k, 0);
  mark = b.trace.length;
  await b.runTurn(k, "NORMAL");
  const tr = b.trace.slice(mark) as any[];
  ok("onibi short => 重击 on the unit below 40% HP", dec(tr, k)[0]?.chosen === "重击" && hitsOn(tr, k, foes[1]).length === 1);

  const full = await match([unit(244, 40000, { spd: 130, cri: 90 }), unit(202, 40000), unit(203, 40000)],
    [unit(203, 40000, { cri: 50 }), unit(205, 40000, { cri: 50 }), unit(202, 40000, { cri: 50 })], 3, false);
  await full.b.run();
  const ft = full.b.trace as any[];
  ok("battle finishes", full.b.winner !== undefined && full.b.winner !== null, String(full.b.winner));
  ok("both skills used", new Set(dec(ft, full.k).map(x => x.chosen)).size === 2, [...new Set(dec(ft, full.k).map(x => x.chosen))].join());
  ok("crit stolen in battle", ft.some(x => x.t === "STAT_STEAL" && x.src === full.k.id));
  ok("never two victims at once", full.b.allEntities().filter((e: any) => e.hasStatus(M.ROBBED_ID)).length <= 1);
}

sec("[9] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, foes, installed } = await match(RED({ cri: 10 }), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:244:steal:" + k.id) && !b.bus.hasHandler("betting:244:pierce"));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, VOID).ir) === null);
  await act(b, k, BASIC, foes[0]);
  ok("BASE: no steal", !foes[0].hasStatus(M.ROBBED_ID));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32p: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
