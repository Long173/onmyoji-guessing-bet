// tests/betting-mechanics-29a.ts — pool kit 判官 251 Hangan (betting-hangan251.ts), MAX (betting) mode:
//   wiring + IR patch, Ruthless (crit per lost HP, crit overflow, +40% on revived units, sealing), Death Sentence
//   (125% all, mark, healing absorption, indirect damage before the bearer's turn), KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-29a.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-hangan251.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t29a" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const h = b.teams[0].members.find((e: any) => M.isHangan(e));
  return { b, h, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const realTurn = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, "NORMAL", { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hitsOn = (tr: any[], src: number, dst: number, type = "NORMAL") => tr.filter((t: any) => t.t === "DAMAGE" && t.type === type && t.src === src && t.dst === dst);
const marked = (e: any) => M.verdictsOn(e).length > 0;
// Plain foes (no damage-distorting passives). DEF 400.
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const RED = (extra: any = {}) => [unit(251, 60000, extra), unit(202, 30000), unit(203, 30000)];
const NORMAL_125 = 3000 * 1.25 * 300 / 700;
const seal = () => markDef({ id: "t29a:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["251_01", "251_02", "251_03"].every(id => bettingKitSkillOf(id)?.module === "betting-hangan251.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(251) === "betting-hangan251.ts");
  const { b, h, installed } = await match(RED(), FOES3());
  ok("installed once for Hangan", installed.length === 1 && installed[0].entityId === h.id);
  const nHandlers = b.bus.handlers.length, nAmps = b.healAmplifiers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === nHandlers && b.healAmplifiers.length === nAmps);
  ok("IR: compiled mark slot disabled, cost 3", JSON.stringify(sk(h, "251_03").ir.statusRefConditionOnly) === "[0]" && sk(h, "251_03").ir.orb.cost === 3);
}

sec("[1] Ruthless");
{
  const r = (c: number, hp: number) => M.ruthlessBonus(c, hp);
  ok("pure: 30% crit vs 60% HP => +40% crit, no overflow", near(r(0.3, 0.6).cri, 0.4) && r(0.3, 0.6).crid === 0);
  ok("pure: 90% crit vs 60% HP => +30% crit damage", near(r(0.9, 0.6).cri, 0.4) && near(r(0.9, 0.6).crid, 0.3));
  ok("pure: full HP and 120% crit => +20% crit damage", r(1.2, 1).cri === 0 && near(r(1.2, 1).crid, 0.2));
  const { b, h, foes } = await match(RED({ cri: 90 }), FOES3());
  const hit = async (v: any, hp: number) => {
    v.hp = v.maxHp * hp;
    const mk = b.trace.length;
    await cast(b, h, "251_01", v);
    return hitsOn(since(b, mk), h.id, v.id)[0];
  };
  let d = await hit(foes[0], 0.6);
  ok("90% crit vs 60% HP: always crits at 180%", d.crit && near(d.breakdown.crit.cri, 1.3) && near(d.breakdown.final, NORMAL_125 * 1.8, 0.01), String(d.breakdown.final));
  ok("bonuses gone after the hit", near(h.prop("cri"), 0.9) && near(h.prop("crid"), 1.5) && h.prop("dmgDealtB") === 0);
  h.addStatus(seal(), foes[0].id, 1, 9, [], 1);
  d = await hit(foes[0], 0.6);
  ok("sealed: 90% crit, 150% crit damage", near(d.breakdown.crit.cri, 0.9) && near(d.breakdown.final, NORMAL_125 * (d.crit ? 1.5 : 1), 0.01));
  h.expireStatus(h.statuses.find((s: any) => s.def.id === "t29a:seal"));
  foes[1].alive = false; foes[1].dead = true; foes[1].hp = 0;
  await b.revive(foes[1], foes[1].maxHp);
  d = await hit(foes[1], 1);
  ok("revived target: +40% damage", near(d.breakdown.final, NORMAL_125 * (d.crit ? 1.5 : 1) * 1.4, 0.01), String(d.breakdown.final));
  d = await hit(foes[2], 1);
  ok("not revived: no bonus", near(d.breakdown.final, NORMAL_125 * (d.crit ? 1.5 : 1), 0.01));
}

sec("[2] Death Sentence: hits, mark, indirect damage");
{
  const { b, h, foes } = await match(RED({ efh: 10000 }), FOES3());
  setOrbs(b, h, 8);
  let mk = b.trace.length;
  await cast(b, h, "251_03", foes[0]);
  let tr = since(b, mk);
  ok("125% ATK once on every enemy", foes.every((f: any) => { const x = hitsOn(tr, h.id, f.id); return x.length === 1 && near(x[0].breakdown.final, NORMAL_125, 0.01); }));
  ok("3 onibi paid", tr.some((t: any) => t.t === "ORB_PAY" && t.amount === 3));
  ok("every enemy marked for 1 of its turns", foes.every((f: any) => M.verdictsOn(f)[0]?.remaining === 1 && M.verdictsOn(f)[0].def.durationPolicy === "TARGET_TURN"));
  ok("absorption = damage dealt", foes.every((f: any) => near(M.absorptionLeft(f, h.id), NORMAL_125, 0.01)));
  mk = b.trace.length;
  await cast(b, foes[0], "203_01", h);
  ok("pseudo turn of the bearer: no trigger, mark stays", marked(foes[0]) && hitsOn(since(b, mk), h.id, foes[0].id, "INDIRECT").length === 0);
  mk = b.trace.length;
  await realTurn(b, foes[0], "203_01", h);
  tr = since(b, mk);
  const tick = hitsOn(tr, h.id, foes[0].id, "INDIRECT");
  const def = foes[0].prop("def");
  ok("bearer's turn: one 125% indirect damage", tick.length === 1 && near(tick[0].breakdown.atkPortion, 3750) && near(tick[0].breakdown.final, 3750 * (tick[0].crit ? 1.5 : 1) * 300 / (300 + def), 0.01));
  ok("before its action", tr.indexOf(tick[0]) < tr.findIndex((t: any) => t.t === "SKILL_CAST" && t.actor === foes[0].id));
  ok("mark gone after that turn, others keep it", !marked(foes[0]) && marked(foes[1]) && marked(foes[2]));
  foes[1].expireStatus(M.verdictsOn(foes[1])[0]);
  mk = b.trace.length;
  await realTurn(b, foes[1], "205_01", h);
  ok("removed mark: no indirect damage", hitsOn(since(b, mk), h.id, foes[1].id, "INDIRECT").length === 0);

  const shielded = await match(RED({ efh: 10000 }), FOES3());
  setOrbs(shielded.b, shielded.h, 8);
  shielded.foes[0].addShield({ value: 99999, sourceId: shielded.foes[0].id, dispellable: true, tag: "t29a" });
  await cast(shielded.b, shielded.h, "251_03", shielded.foes[0]);
  ok("shielded part counts for the absorption", near(M.absorptionLeft(shielded.foes[0], shielded.h.id), NORMAL_125, 0.01));

  const short = await match(RED({ efh: 10000 }), FOES3());
  setOrbs(short.b, short.h, 0);
  await cast(short.b, short.h, "251_03", short.foes[0]);
  ok("onibi-short: basic attack, no mark", short.foes.every((f: any) => !marked(f)));

  const resist = await match(RED(), FOES3({ efr: 1000000 }));
  setOrbs(resist.b, resist.h, 8);
  await cast(resist.b, resist.h, "251_03", resist.foes[0]);
  ok("resisted: no mark", resist.foes.every((f: any) => !marked(f)));
}

sec("[3] Healing absorption");
{
  const { b, h, foes } = await match(RED({ efh: 10000 }), FOES3());
  const v = foes[0];
  v.hp = v.maxHp * 0.5;
  setOrbs(b, h, 8);
  await cast(b, h, "251_03", v);
  const pool = M.absorptionLeft(v, h.id);
  let hp = v.hp;
  await b.heal(foes[1], v, pool * 0.4);
  ok("small heal fully absorbed, mark stays", near(v.hp, hp) && marked(v) && near(M.absorptionLeft(v, h.id), pool * 0.6, 1e-3));
  await b.heal(foes[1], v, 500, { recover: true });
  ok("recovery not absorbed", near(v.hp, hp + 500) && near(M.absorptionLeft(v, h.id), pool * 0.6, 1e-3));
  hp = v.hp;
  await b.heal(foes[1], v, pool);
  await b.drainEvents();
  ok("full: the rest heals, mark removed", near(v.hp, hp + pool * 0.4, 1e-3) && !marked(v), String(v.hp - hp));
  hp = v.hp;
  await b.heal(foes[1], v, 1000);
  ok("next heal untouched, no leftover hook", near(v.hp, hp + 1000) && !Object.prototype.hasOwnProperty.call(v, "mutateHp"));
  const mk = b.trace.length;
  await realTurn(b, v, "203_01", h);
  ok("filled mark: no indirect damage", hitsOn(since(b, mk), h.id, v.id, "INDIRECT").length === 0);
}

sec("[4] AI (KB rows)");
{
  const { b, h, foes } = await match(RED({ efh: 10000 }), FOES3());
  const costOf = (s: any) => Number(s?.ir?.orb?.cost ?? 0);
  const pick = () => M.KIT.ruleSkill!(b, h, costOf)!.skill.ir.id;
  setOrbs(b, h, 8);
  ok("no enemy marked => Death Sentence", pick() === "251_03");
  await cast(b, h, "251_03", foes[0]);
  ok("enemies marked => basic", pick() === "251_01");
  for (const f of foes.slice(1)) f.expireStatus(M.verdictsOn(f)[0]);
  ok("one enemy still marked => basic", pick() === "251_01");
  foes[0].expireStatus(M.verdictsOn(foes[0])[0]);
  ok("no mark left => Death Sentence", pick() === "251_03");
  setOrbs(b, h, 2);
  ok("2 onibi => basic", pick() === "251_01");
}

sec("[5] Full battle");
{
  const { b, h } = await match([unit(251, 60000, { spd: 130, efh: 100, cri: 50 }), unit(202, 60000), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === h.id);
  ok("AI casts both skills", dec.some((x: any) => x.chosen === "死亡宣告") && dec.some((x: any) => x.chosen === "墨笔夺魂"));
  ok("Death Sentence really cast, marks trigger", tr.some((x: any) => x.t === "ORB_PAY" && x.actor === h.id) && tr.some((x: any) => x.t === "DAMAGE" && x.src === h.id && x.type === "INDIRECT"));
  const hpOf = new Map<number, number>();
  const maxOf = new Map<number, number>(b.allEntities().map((e: any) => [e.id, e.maxHp]));
  let checked = 0, wrong = 0;
  for (const t of tr) {
    if (t.t === "AI_TARGET" && t.actor === h.id && t.skill === "墨笔夺魂") {
      const low = t.candidates.filter((id: number) => (hpOf.get(id) ?? maxOf.get(id)!) < 0.4 * maxOf.get(id)!);
      if (low.length) { checked++; if (!low.includes(t.chosen)) wrong++; }
    }
    if (t.hpAfter !== undefined) hpOf.set(t.dst, t.hpAfter);
  }
  ok("basic targets an enemy below 40% HP when there is one", checked > 0 && wrong === 0, `${checked} checked, ${wrong} wrong`);
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, h, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:251:verdict") && b.healAmplifiers === undefined);
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(h, "251_03").ir) === null && M.KIT.ruleSkill!(b, h, () => 0) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-29a: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
