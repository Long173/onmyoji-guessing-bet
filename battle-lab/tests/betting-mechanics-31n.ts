// tests/betting-mechanics-31n.ts — pool kit 桔梗 319 Kikyo (betting-kikyo319.ts), MAX (betting) mode:
//   wiring + IR patches, basic dispel, barrier (100% ATK after her turn, excess absorbed, +30% ATK when broken), 破魔之箭
//   (302%, x2 on 破魔, buffs blocked), 四魂封印 on a dispel, compiled KB AI, full battles; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31n.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, setStackedStatus } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-kikyo319.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t31n" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const m = b.teams[0].members.find((e: any) => M.isKikyo(e));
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
const shieldOf = (e: any) => (e.shields ?? []).filter((s: any) => !s.broken).reduce((t: number, s: any) => t + Number(s.value), 0);
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const RED = (extra: any = {}) => [unit(319, 60000, { efh: 10000, ...extra }), unit(202, 30000), unit(203, 30000)];
const turn = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "NORMAL", { skill: sk(e, id), target }); await b.drainEvents(); };
const has = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const buff = markDef({ id: "t31n:buff", name: "b", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN", dispellable: true, removable: true, desc: "【增益、状态】test" } as any, StatusBook);
const neutral = markDef({ id: "t31n:neutral", name: "n", category: StatusCategory.BUFF_MARK, desc: "【通用、印记】test" } as any, StatusBook);
const tracker = markDef({ id: "t31n:tracker", name: "t", category: StatusCategory.BUFF_MARK, desc: "internal" } as any, StatusBook);
const debuff = markDef({ id: "t31n:debuff", name: "d", category: StatusCategory.DEBUFF_STATE, desc: "【减益、状态】test" } as any, StatusBook);
const hit = async (b: any, src: any, dst: any, base: number) => { await b.damage(src, dst, base, DamageType.TRUE); await b.drainEvents(); };
const dispelMark = async (b: any, v: any, by = "DISPEL") => {
  const st = has(v, M.EXORCISM_ID);
  if (by === "DISPEL") v.dispel(st.def.id); else v.remove(st.def.id);
  b.queueEvent(EV.STATUS_REMOVE, { battle: b, entity: v, status: st.def.id, name: st.def.name, by, side: "ALLY", what: "DEBUFF", src: v.id, skill: "t" }, v.id, v.teamId);
  await b.drainEvents();
};

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["319_01", "319_02", "319_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kikyo319.ts"));
  ok("AI stays compiled", bettingAiRuleOf(319) === null && !M.KIT.ruleSkill);
  const { b, m, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === m.id);
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR: 100% basic, 302% arrow for 3 onibi", sk(m, "319_01").ir.damage[0].ratioMax === 100 && sk(m, "319_03").ir.damage[0].ratioMax === 302 && sk(m, "319_03").ir.orb.cost === 3);
  ok("IR: no compiled barrier", sk(m, "319_02").ir.shield.length === 0);
  ok("no barrier before her first turn end", !M.barrierOf(m));
}

sec("[1] Basic attack: dispels 1 buff");
{
  const { b, m, foes } = await match(RED(), FOES3());
  foes[0].statuses.slice().forEach((s: any) => foes[0].expireStatus(s));
  for (const id of ["t31n:b1", "t31n:b2"]) foes[0].addStatus({ ...buff, id }, foes[0].id, 1, 5, [], 1);
  await cast(b, m, "319_01", foes[0]);
  ok("exactly one of two buffs gone", ["t31n:b1", "t31n:b2"].filter(id => has(foes[0], id)).length === 1);
}

sec("[2] Barrier");
{
  const { b, m, foes } = await match(RED(), FOES3());
  setOrbs(b, m, 0);
  await cast(b, m, "319_01", foes[0]);
  ok("a pseudo turn raises nothing", !M.barrierOf(m));
  await turn(b, m, "319_01", foes[0]);
  const atk = m.prop("atk");
  ok("after her turn: 100% ATK", near(M.barrierOf(m)?.value, atk, 1e-3), String(M.barrierOf(m)?.value));
  await hit(b, foes[1], m, atk * 0.4);
  const hp0 = m.hp;
  ok("partial hit: barrier -40%, no ATK buff", near(M.barrierOf(m).value, atk * 0.6, 1e-3) && !has(m, M.BROKEN_ID));
  await turn(b, m, "319_01", foes[0]);
  ok("next turn: replaced, not accumulated", near(shieldOf(m), atk, 1e-3), String(shieldOf(m)));
  await hit(b, foes[1], m, atk * 5);
  ok("breaking hit: excess absorbed, no HP loss", m.hp === hp0 && !M.barrierOf(m) && shieldOf(m) === 0);
  ok("broken: +30% ATK", !!has(m, M.BROKEN_ID) && near(m.prop("atk"), atk * 1.3, 1e-3), String(m.prop("atk") / atk));
  await hit(b, foes[1], m, 100);
  ok("no barrier left: next hit costs HP", near(hp0 - m.hp, 100, 1e-6));
  await turn(b, m, "319_01", foes[0]);
  ok("ATK buff gone after her next turn", !has(m, M.BROKEN_ID) && near(m.prop("atk"), atk, 1e-3));
  // a shield in front of the barrier goes first
  const r = await match(RED(), FOES3());
  r.m.addShield({ value: 500, sourceId: r.m.id, dispellable: true, tag: "t31n" });
  await turn(r.b, r.m, "319_01", r.foes[0]);
  const h = r.m.hp;
  await hit(r.b, r.foes[1], r.m, 20000);
  ok("with an older shield: both broken, no HP loss", r.m.hp === h && shieldOf(r.m) === 0 && !!has(r.m, M.BROKEN_ID));
}

sec("[3] Barrier: control, passive suppression");
{
  const { b, m, foes } = await match(RED(), FOES3());
  m.addStatus(StatusBook.get("stun"), foes[0].id, 1, 1, [], 1);
  await b.bus.dispatch(EV.TURN_END, { actor: m, type: "NORMAL" }, m.id, m.teamId, (id: number) => b.teamOf(id));
  ok("stunned: no barrier", !M.barrierOf(m));
  m.expireStatus(has(m, "stun"));
  const seal = markDef({ id: "t31n:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);
  m.addStatus(seal, foes[0].id, 1, 9, [], 1);
  await turn(b, m, "319_01", foes[0]);
  ok("suppressed: no barrier", !M.barrierOf(m));
  m.expireStatus(has(m, "t31n:seal"));
  await turn(b, m, "319_01", foes[0]);
  ok("released: barrier", !!M.barrierOf(m));
}

sec("[4] Exorcism Arrow");
{
  const { b, m, foes } = await match(RED(), FOES3());
  const v = foes[0];
  setOrbs(b, m, 0);
  let mk = b.trace.length;
  await cast(b, m, "319_01", v);
  const basic = sumOn(since(b, mk), m.id, v.id);
  setOrbs(b, m, 8);
  mk = b.trace.length;
  await cast(b, m, "319_03", v);
  const first = sumOn(since(b, mk), m.id, v.id);
  const st = has(v, M.EXORCISM_ID);
  ok("first cast 302%, no bonus yet", near(first / basic, 3.02, 1e-3), String(first / basic));
  ok("Exorcism: 2 bearer turns, applied once", st?.remaining === 2 && st.def.durationPolicy === "TARGET_TURN" && !has(v, "3193_1")
    && since(b, mk).filter((t: any) => t.t === "STATUS_APPLY" && t.status === M.EXORCISM_ID).length === 1);
  mk = b.trace.length;
  await cast(b, m, "319_03", v);
  ok("second cast doubled (604%)", near(sumOn(since(b, mk), m.id, v.id) / first, 2, 1e-3), String(sumOn(since(b, mk), m.id, v.id) / first));
  setOrbs(b, m, 0);
  mk = b.trace.length;
  await cast(b, m, "319_01", v);
  ok("basic attack not doubled", near(sumOn(since(b, mk), m.id, v.id) / basic, 1, 1e-3));
  mk = b.trace.length;
  await cast(b, m, "319_03", v);
  ok("onibi-short fallback: plain basic damage", near(sumOn(since(b, mk), m.id, v.id) / basic, 1, 1e-3), String(sumOn(since(b, mk), m.id, v.id) / basic));
  await cast(b, m, "319_03", foes[1]);
  ok("onibi-short fallback: no Exorcism", !has(foes[1], M.EXORCISM_ID));
  await turn(b, v, "203_01", m);
  ok("1 bearer turn later: still there", has(v, M.EXORCISM_ID)?.remaining === 1);
  await turn(b, v, "203_01", m);
  ok("2 bearer turns later: expired, no seal", !has(v, M.EXORCISM_ID) && !has(v, M.SEAL_ID));
  const r = await match(RED({ efh: 0 }), FOES3({ efr: 1000000 }));
  setOrbs(r.b, r.m, 8);
  await cast(r.b, r.m, "319_03", r.foes[0]);
  ok("resisted by effect RES", !has(r.foes[0], M.EXORCISM_ID));
}

sec("[5] Exorcism blocks buffs");
{
  const { b, m, foes } = await match(RED(), FOES3());
  const v = foes[0];
  v.addStatus(buff, v.id, 1, 3, [{ prop: "atk", value: 100, mode: "FIXED" }], 5);
  setOrbs(b, m, 8);
  await cast(b, m, "319_03", v);
  const atk = v.prop("atk");
  const back = v.addStatus(buff, v.id, 1, 9, [{ prop: "atk", value: 100, mode: "FIXED" }], 5);
  ok("held buff kept, neither stacked nor refreshed", back === has(v, "t31n:buff") && back.stacks === 1 && back.remaining === 3 && v.prop("atk") === atk);
  const other = { ...buff, id: "t31n:other" };
  const ghost = v.addStatus(other, v.id, 1, 2, [{ prop: "atk", value: 100, mode: "FIXED" }], 1);
  ok("new buff blocked, a detached status is returned", !!ghost && !has(v, "t31n:other") && v.prop("atk") === atk);
  setStackedStatus(v, { ...buff, id: "t31n:stacked" }, 2, 5, v.id, [{ prop: "atk", value: 50, mode: "FIXED" }]);
  ok("setStackedStatus blocked too", !has(v, "t31n:stacked") && v.prop("atk") === atk);
  for (const d of [neutral, tracker, debuff]) v.addStatus(d, m.id, 1, 2, [], 1);
  ok("neutral marks, trackers and debuffs pass", [neutral, tracker, debuff].every(d => !!has(v, d.id)));
  foes[1].addStatus(other, v.id, 1, 2, [], 1);
  ok("other units unaffected", !!has(foes[1], "t31n:other"));
  v.expireStatus(has(v, M.EXORCISM_ID));
  v.addStatus(other, v.id, 1, 2, [], 1);
  ok("Exorcism gone: buffs land again", !!has(v, "t31n:other"));
}

sec("[6] Exorcism dispelled => souls and passives sealed");
{
  const { b, m, foes } = await match(RED(), FOES3());
  setOrbs(b, m, 8);
  await cast(b, m, "319_03", foes[0]);
  await cast(b, m, "319_03", foes[1]);
  await dispelMark(b, foes[0]);
  const st = has(foes[0], M.SEAL_ID);
  const sup = b.bus.suppressProvider(foes[0].id);
  ok("sealed for 2 bearer turns", st?.remaining === 2 && st.def.durationPolicy === "TARGET_TURN");
  ok("souls and passives suppressed", sup.passive && sup.soul);
  await dispelMark(b, foes[1], "REMOVE");
  ok("a removal is not a dispel", !has(foes[1], M.SEAL_ID) && !has(foes[1], M.EXORCISM_ID));
}

sec("[7] Full battles, compiled AI");
{
  const { b, m } = await match([unit(319, 60000, { spd: 130, efh: 100 }), unit(202, 60000), unit(203, 60000)], [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === m.id);
  ok("AI: arrow chosen", dec.some((x: any) => x.chosen === "破魔之箭"), [...new Set(dec.map((x: any) => x.chosen + "/" + (x.rule ?? x.reason)))].join(","));
  const tgt = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === m.id);
  console.log("  AI_TARGET rules: " + JSON.stringify([...new Set(tgt.map((x: any) => x.skill + "/" + x.rule))]));
  ok("barrier raised, Exorcism landed", tr.some((x: any) => x.t === "SHIELD_APPLY" && x.src === m.id && x.skill === "灵魂结界") && tr.some((x: any) => x.t === "STATUS_APPLY" && x.status === M.EXORCISM_ID));
  // KB target rule on both skills
  const r = await match(RED(), FOES3());
  r.foes[2].hp = r.foes[2].maxHp * 0.05;
  for (const id of ["319_01", "319_03"]) {
    const t = sk(r.m, id).pickTarget(r.b, r.m, r.foes);
    ok(id + ": a unit below 10% HP first", t?.id === r.foes[2].id, String(t?.id));
  }
  // buffs blocked on kits that rely on their own marks: no crash, no endless battle
  const pool = [316, 312, 351, 308, 573, 314, 550, 206, 280, 575, 344, 369, 265, 271, 386, 325, 577, 340, 292, 296];
  let done = 0, blocked = 0;
  const bad: string[] = [];
  for (let i = 0; i < pool.length; i += 4) {
    const ids = pool.slice(i, i + 4);
    try {
      const g = await match([unit(319, 90000, { spd: 160, efh: 300 }), unit(319, 90000, { spd: 150, efh: 300 }), unit(202, 60000)], ids.map(id => unit(id, 60000)), 5 + i, false);
      await g.b.run();
      done++;
      blocked += (g.b.trace as any[]).filter((x: any) => x.t === "STATUS_BLOCKED").length;
    } catch (e: any) { bad.push(ids.join("+") + ": " + (e?.stack ?? e)); }
  }
  ok("five battles against kits with own marks run through", done === 5 && !bad.length, bad.join(" | "));
  ok("buffs were blocked in them", blocked > 0, String(blocked));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, m, foes, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:319:barrier:" + m.id) && !b.bus.hasHandler("betting:319:dispelled"));
  ok("BASE: afterCast inert", await M.KIT.afterCast!(b, m, sk(m, "319_03").ir, foes[0]) === false && !has(foes[0], M.EXORCISM_ID));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31n: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
