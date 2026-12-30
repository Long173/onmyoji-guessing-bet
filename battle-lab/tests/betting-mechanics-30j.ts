// tests/betting-mechanics-30j.ts — pool kit 本真三尾狐 559 Trueself Mio (betting-trueself-mio559.ts), MAX (betting) mode:
//   wiring + IR patches, basic (lifesteal, Fox Mark), Fox Mark trigger / cap / kill at turn start, Spirit Fox Guard, Heart Flames,
//   汲魄 (thresholds, decay, bar, order, control, seal), 狐惑魅影 (extra hits, others, mark trigger), KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30j.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, applyContested } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-trueself-mio559.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x: unknown = "") => { if (c) { pass++; console.log("  PASS " + n); } else { fail++; console.log("  FAIL " + n + "  " + JSON.stringify(x)); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const ATK = 3000;
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: ATK, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
const FOES = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const RED = (extra: any = {}) => [unit(559, 60000, { efh: 10000, ...extra }), unit(202, 60000), unit(203, 60000)];
async function match(red: any[] = RED(), blue: any[] = FOES(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30j" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, installed, m: b.teams[0].members.find((e: any) => M.isMio(e)), allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target }); await b.drainEvents(); };
/** A real turn of `e` whose action is `act` (no skill events, so only the tested rules answer). */
const turn = async (b: any, e: any, act: () => void | Promise<void> = () => {}) => {
  await b.runPseudoTurn(e, "NORMAL", { skill: { name: "t30j", cost: 0, ir: { id: "t30j", damage: [] }, execute: async () => { await act(); } }, target: e });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(b));
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const hits = (tr: any[], src: any, dst?: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && (!dst || t.dst === dst.id));
const ratioOf = (t: any) => Number(t.breakdown.base) / ATK;
const mark = (e: any) => e.statuses.find((s: any) => s.def.id === M.FOX_MARK_ID);
const ward = (e: any) => e.statuses.find((s: any) => s.def.id === M.WARD_ID);
const putMark = (m: any, v: any) => v.addStatus(StatusBook.get(M.FOX_MARK_ID), m.id, 1, 99999, [], 1);
const bar = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos) / GOAL;
const souls = (tr: any[]) => tr.filter((t: any) => t.t === "SKILL_CAST" && t.skill === "汲魄");

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["559_01", "559_02", "559_03"].every(id => bettingKitSkillOf(id)?.module === "betting-trueself-mio559.ts"));
  ok("no hand-written AI", bettingAiRuleOf(559) === null && !M.KIT.ruleSkill);
  const { b, m, installed } = await match();
  ok("installed once", installed.length === 1 && installed[0].entityId === m.id, installed);
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR ratios 125 / 145, cost 3", sk(m, "559_01").ir.damage[0].ratioMax === 125 && sk(m, "559_03").ir.damage[0].ratioMax === 145 && sk(m, "559_03").ir.orb.cost === 3);
}

sec("[1] Spirit Fox Guard and Heart Flames");
{
  const { b, m, foes } = await match();
  ok("battle start: 140% ATK shield, 3 Flames", near(M.guardOf(m)?.value, ATK * 1.4) && M.flamesOf(m) === 3, { v: M.guardOf(m)?.value, f: M.flamesOf(m) });
  ok("only one shield", m.shields.filter((s: any) => !s.broken).length === 1, m.shields);
  ok("undispellable", M.guardOf(m).dispellable === false);
  ok("DEF +45%", near(m.prop("def"), m.base.def * 1.45), m.prop("def"));
  foes[0].addModifier({ prop: "efh", value: 100000, mode: "FIXED", source: "t" });
  const stun = () => applyContested(b, foes[0], m, bearerTurnControl("stun"), null, 2, [], { skill: "t" });
  ok("control immune with the shield", !(await stun()) && !!ward(m));
  M.guardOf(m).value -= 1000;
  m.hp = 1000;
  await turn(b, m);
  ok("turn end: recovers 80% of the remaining shield", near(m.hp, 1000 + 0.8 * (ATK * 1.4 - 1000)), m.hp);
  ok("new full shield", near(M.guardOf(m)?.value, ATK * 1.4) && !!ward(m));
  await turn(b, foes[1]);
  ok("other turns leave it", near(M.guardOf(m)?.value, ATK * 1.4));
  m.hp = m.maxHp;
  await b.damage(foes[0], m, 30000, "NORMAL", 1);
  ok("broken shield ends the immunity at once", !M.guardOf(m) && !ward(m));
  ok("control lands without the shield", await stun());
  const hp = m.hp;
  m.statuses.filter((s: any) => s.def.id === "stun").forEach((s: any) => m.expireStatus(s));
  m.addStatus(markDef({ id: "t30j:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "t" } as any, StatusBook), foes[0].id, 1, 9, [], 1);
  await turn(b, m);
  ok("sealed: no refill, no heal from a broken shield", !M.guardOf(m) && m.hp === hp);
}

sec("[2] Basic attack: 125%, 20% lifesteal, Fox Mark");
{
  const { b, m, foes } = await match();
  m.hp = 10000;
  const mk = b.trace.length, hp0 = foes[0].hp;
  await cast(b, m, "559_01", foes[0]);
  const h = hits(since(b, mk), m, foes[0]);
  ok("one hit of 125%", h.length === 1 && near(ratioOf(h[0]), 1.25), h.map(ratioOf));
  ok("20% lifesteal", near(m.hp - 10000, 0.2 * (hp0 - foes[0].hp)), m.hp);
  ok("Fox Mark on the target only", !!mark(foes[0]) && !mark(foes[1]));
  await cast(b, m, "559_01", foes[0]);
  ok("at most 1 mark", foes[0].statuses.filter((s: any) => s.def.id === M.FOX_MARK_ID).length === 1 && mark(foes[0]).stacks === 1);
  const r = await match(RED({ efh: 0 }), FOES({ efr: 1000000 }));
  await cast(r.b, r.m, "559_01", r.foes[0]);
  ok("effect RES can resist the mark", !mark(r.foes[0]));
}

sec("[3] Fox Mark at the bearer's turn start");
{
  const { b, m, foes } = await match();
  putMark(m, foes[0]); putMark(m, foes[1]);
  await turn(b, foes[0]);
  ok("full HP: no damage, mark stays", !!mark(foes[0]) && foes[0].hp === foes[0].maxHp);
  foes[0].hp = foes[0].maxHp - 20000;
  let mk = b.trace.length;
  await turn(b, foes[0]);
  let h = hits(since(b, mk), m, foes[0]);
  ok("50% of the lost HP, indirect, then removed", h.length === 1 && h[0].type === "INDIRECT" && near(h[0].breakdown.base, 10000) && !mark(foes[0]), h.map((x: any) => x.breakdown.base));
  ok("another unit's mark waits for its own turn", !!mark(foes[1]));
  foes[1].hp = foes[1].maxHp * 0.5;
  mk = b.trace.length;
  await turn(b, foes[1]);
  h = hits(since(b, mk), m, foes[1]);
  ok("capped at 1000% initial ATK", h.length >= 1 && near(h[0].breakdown.base, ATK * 10), h.map((x: any) => x.breakdown.base));
  // killed by the mark: does not act
  putMark(m, foes[2]);
  foes[2].hp = 100;
  let acted = false;
  await turn(b, foes[2], () => { acted = true; });
  ok("defeated at its turn start: no action", !foes[2].alive && !acted, { alive: foes[2].alive, acted });
}

sec("[4] 汲魄");
{
  const { b, m, foes, allies } = await match();
  const lose = (v: any, part: number) => () => { v.hp = v.hp * (1 - part); };
  b.timeline.get(m.id).pos = GOAL * 0.2;
  let mk = b.trace.length;
  await turn(b, allies[1], lose(foes[0], 0.25));
  ok("exactly 25% lost: nothing", souls(since(b, mk)).length === 0);
  m.hp = 10000;
  await turn(b, allies[1], lose(foes[0], 0.3));
  let h = hits(since(b, mk), m);
  ok("30% lost: one 168% hit for 1 Flame", h.length === 1 && h[0].dst === foes[0].id && near(ratioOf(h[0]), 1.68) && M.flamesOf(m) === 2, h.map(ratioOf));
  ok("+10% own bar", near(bar(b, m), 0.3), bar(b, m));
  ok("20% lifesteal and Fox Mark", near(m.hp - 10000, 0.2 * h[0].applied) && !!mark(foes[0]), m.hp);
  mk = b.trace.length;
  await turn(b, allies[1], lose(foes[0], 0.3));
  await turn(b, allies[1], lose(foes[0], 0.3));
  h = hits(since(b, mk), m);
  ok("in a row on the same target: 70%, 40%", h.length === 2 && near(ratioOf(h[0]), 1.68 * 0.7) && near(ratioOf(h[1]), 1.68 * 0.4), h.map(ratioOf));
  mk = b.trace.length;
  await turn(b, allies[1], lose(foes[1], 0.4));
  ok("no Flame left: nothing", M.flamesOf(m) === 0 && souls(since(b, mk)).length === 0);
  await turn(b, m);
  ok("refilled at her turn end", M.flamesOf(m) === 3);
  mk = b.trace.length;
  await turn(b, allies[1], () => { lose(foes[1], 0.4)(); lose(foes[2], 0.4)(); });
  h = hits(since(b, mk), m);
  ok("two targets: one full hit each", h.length === 2 && h[0].dst === foes[1].id && h[1].dst === foes[2].id && h.every((x: any) => near(ratioOf(x), 1.68)), h.map(ratioOf));
  // less than 10% of max HP
  foes[2].hp = foes[2].maxHp * 0.2;
  mk = b.trace.length;
  await turn(b, allies[1], lose(foes[2], 0.4));
  ok("less than 10% of max HP lost: nothing", souls(since(b, mk)).length === 0);
  // a pseudo turn is not an action
  mk = b.trace.length;
  await b.runPseudoTurn(allies[1], "PSEUDO_TURN", { skill: { name: "t", cost: 0, ir: { id: "t", damage: [] }, execute: async () => { foes[1].hp *= 0.5; } }, target: foes[1] });
  ok("counter / assist alone: nothing", souls(since(b, mk)).length === 0);
  // controlled or sealed
  foes[0].hp = foes[0].maxHp; foes[1].hp = foes[1].maxHp;
  m.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 5, [], 1);
  mk = b.trace.length;
  await turn(b, allies[1], lose(foes[0], 0.4));
  ok("controlled: nothing", souls(since(b, mk)).length === 0 && M.flamesOf(m) === 1);
  m.statuses.filter((s: any) => s.def.id === "stun").forEach((s: any) => m.expireStatus(s));
  m.addStatus(markDef({ id: "t30j:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "t" } as any, StatusBook), foes[0].id, 1, 9, [], 1);
  await turn(b, allies[1], lose(foes[1], 0.4));
  ok("passive sealed: nothing", souls(since(b, mk)).length === 0);
}

sec("[5] 狐惑魅影");
{
  const { b, m, foes } = await match();
  const shot = async (part: number) => {
    setOrbs(b, m, 3);
    foes.forEach((f: any) => { f.hp = f.maxHp; });
    foes[0].hp = foes[0].maxHp * part;
    const mk = b.trace.length;
    await cast(b, m, "559_03", foes[0]);
    return hits(since(b, mk), m);
  };
  for (const [part, n] of [[1, 1], [0.76, 1], [0.75, 2], [0.5, 3], [0.2, 4]]) {
    const h = (await shot(part)).filter((x: any) => x.type !== "INDIRECT");
    const main = h.filter((x: any) => x.dst === foes[0].id);
    ok("target at " + part * 100 + "% HP: " + n + " hit(s), 1 on each other enemy, 145%", main.length === n && h.length === n + 2 && h.every((x: any) => near(ratioOf(x), 1.45)), h.map((x: any) => [x.dst, ratioOf(x)]));
  }
  ok("3 onibi paid", b.teams[0].orbs.current === 0);
  ok("no Fox Mark left on anybody", foes.every((f: any) => !mark(f)));
  const own = await shot(0.9);
  const boom = own.at(-1);
  ok("its own Fox Mark lands on the target and triggers at once", own.filter((x: any) => x.type === "INDIRECT").length === 1 && boom.type === "INDIRECT" && boom.dst === foes[0].id
    && near(boom.breakdown.base, Math.min(ATK * 10, (foes[0].maxHp - boom.hpBefore) / 2)), boom.breakdown.base);
  const s = await match(RED(), FOES({ efr: 1000000 }));
  s.m.hp = 10000;
  s.foes[0].hp = s.foes[0].maxHp * 0.75;
  setOrbs(s.b, s.m, 3);
  const ms = s.b.trace.length, hs = s.foes[0].hp;
  await cast(s.b, s.m, "559_03", s.foes[0]);
  const hr = hits(since(s.b, ms), s.m);
  ok("20% lifesteal from the hits on the target only", near(s.m.hp - 10000, 0.2 * (hs - s.foes[0].hp)), [s.m.hp - 10000, hs - s.foes[0].hp]);
  ok("mark resisted: nothing triggers", hr.length === 4 && hr.every((x: any) => x.type !== "INDIRECT") && s.foes.every((f: any) => !mark(f)), hr.map((x: any) => x.type));
  putMark(m, foes[0]); putMark(m, foes[1]);
  const h = await shot(0.9);
  const last = h.at(-1);
  ok("the target's mark triggers after the hits, the others stay", last.type === "INDIRECT" && last.dst === foes[0].id && !mark(foes[0]) && !!mark(foes[1])
    && near(last.breakdown.base, Math.min(ATK * 10, (foes[0].maxHp - last.hpBefore) / 2)), last.breakdown.base);
  setOrbs(b, m, 0);
  const mk = b.trace.length;
  await cast(b, m, "559_03", foes[2]);
  const f = hits(since(b, mk), m);
  ok("onibi short: basic attack with its mark", f.length === 1 && near(ratioOf(f[0]), 1.25) && !!mark(foes[2]), f.map(ratioOf));
}

sec("[6] Full battle and AI");
{
  const { b, m } = await match([unit(559, 60000, { spd: 130, efh: 100 }), unit(202, 60000, { atk: 5000 }), unit(203, 60000)],
    [unit(203, 60000), unit(205, 55000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, b.winner);
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === m.id);
  ok("AI: 狐惑魅影 chosen", dec.some((x: any) => x.chosen === "狐惑魅影"), dec.slice(0, 2));
  const tg = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === m.id && x.skill === "狐惑魅影");
  ok("target rule: lowest HP", tg.length > 0 && tg.every((x: any) => x.applied && x.rule === "优先选择绝对血量更低的敌方"), tg[0]);
  ok("汲魄 and Fox Mark seen", souls(tr).length > 0 && tr.some((x: any) => x.t === "STATUS_APPLY" && x.status === M.FOX_MARK_ID));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, m, installed } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:559:fox-mark") && !b.bus.hasHandler("betting:559:snapshot"));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(m, "559_03").ir) === null && !M.guardOf(m) && M.flamesOf(m) === 0 && !sk(m, "559_01").ir.lifesteal);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30j: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
