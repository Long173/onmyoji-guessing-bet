// tests/betting-mechanics-32v.ts — pool kit 大岳丸 333 Otakemaru (betting-otakemaru333.ts), MAX (betting) mode:
//   wiring, 覆土之力 -40%, sword prison (banish, borrowed stats, wave falloff, closing rock, early closes, not opened = double),
//   麓鸣·斩 (silent, assist 3 x 100% then 50%, added to the rock), compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32v.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { healTarget } = await import(R + "kernel/damage.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, shiftBar } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-otakemaru333.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t32v" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const o = b.teams[0].members.find((e: any) => M.isOtakemaru(e));
  return { b, o, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(333, 60000, extra), unit(200, 30000), unit(203, 30000)];
const FOES = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(200, 700000, extra), weak(215, 600000, extra)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const rowsFrom = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
/** A real turn with a fixed action (runTurnInner through the pseudo entry: NORMAL flags start / end the turn). */
const act = async (b: any, e: any, id: string, target: any, type = "NORMAL") => {
  const mark = b.trace.length;
  setOrbs(b, e, 8);
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return rowsFrom(b, mark);
};
const kill = async (b: any, src: any, v: any) => { await b.damage(src, v, 1e9, "NORMAL", 1, null); await b.drainEvents(); };
const baseOf = (t: any) => Number(t.breakdown.base);
const finalOf = (t: any) => Number(t.breakdown.final);
const seal = markDef({ id: "t32v:guard", name: "免疫控制", category: StatusCategory.COMMON_MARK, immuneTo: ["CONTROL"], desc: "test" } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["333_01", "333_02", "333_03"].every(id => bettingKitSkillOf(id)?.module === "betting-otakemaru333.ts"));
  ok("compiled KB AI kept", bettingAiRuleOf(333) === null && !M.KIT.ruleSkill);
  const { b, o, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === o.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("Earthen Power: 40% less damage taken", near(o.prop("dmgTakenD"), -0.4) && o.statuses.filter((s: any) => s.def.name === "覆土之力").length === 1, String(o.prop("dmgTakenD")));
}

sec("[1] Opening: banish (contested by effect RES), borrowed stats, wave 312% -10% per target");
{
  const { b, o, foes } = await match(RED(), FOES());
  const [v, a, c, d] = foes;
  const pos = b.timeline.get(v.id).pos;
  const tr = await act(b, o, "333_03", v);
  ok("banished", M.isImprisoned(v) && M.prisonerOf(b, o) === v);
  ok("cannot be picked, off the bar", !b.enemiesOf(0).includes(v) && !b.timeline.has(v.id));
  ok("still counts as alive", b.teams[1].victoryCount() === 4);
  const share = (own: number, theirs: number) => Math.min(0.3 * theirs, 0.5 * own);
  ok("30% of the target's initial ATK / DEF", near(o.prop("atk") - o.base.atk, share(o.base.atk, v.base.atk), 1e-3) && near(o.prop("def") - o.base.def, share(o.base.def, v.base.def), 1e-3), `${o.prop("atk")} ${o.prop("def")}`);
  ok("the target loses nothing", near(v.prop("atk"), v.base.atk) && near(v.prop("def"), v.base.def));
  const pct = (t: any) => Math.round(baseOf(t) / o.prop("atk") * 1000) / 10;
  const seq = [a, c, d].map(f => hitsOn(tr, o, f).map(pct).join("+"));
  ok("312 / 280.8 / 249.6 on the others", seq.join() === "312,280.8,249.6", seq.join());
  ok("no hit on the banished target", hitsOn(tr, o, v).length === 0);

  const hp = v.hp;
  await b.damage(o, v, 5000, "NORMAL", 1, null);
  ok("immune to damage", v.hp === hp);
  v.hp -= 1000;
  ok("no healing", await healTarget(b, a, v, 500) === 0);
  v.hp = hp;
  const n = v.statuses.length;
  v.addStatus(markDef({ id: "t32v:buff", name: "b", category: StatusCategory.BUFF_STATE, desc: "b" } as any, StatusBook), a.id, 1, 2, []);
  v.addStatus(markDef({ id: "t32v:debuff", name: "d", category: StatusCategory.DEBUFF_STATE, desc: "d" } as any, StatusBook), o.id, 1, 2, []);
  ok("no buff, no debuff", v.statuses.length === n);
  const bus = b.bus.suppressProvider(v.id);
  ok("souls and passives off", bus.soul && bus.passive);
  shiftBar(b, v, 0.5, "test");
  ok("bar cannot be moved", !b.timeline.has(v.id));

  // Closing: end of Otakemaru's next turn.
  ok("open after the casting turn", M.isImprisoned(v));
  const wave = [a, c, d].flatMap(f => hitsOn(tr, o, f)).reduce((s, t) => s + finalOf(t), 0);
  await act(b, a, a.skills[0].ir.id, o);
  ok("an enemy turn does not close it", M.isImprisoned(v));
  const atkUp = o.prop("atk");
  const last = await act(b, o, "333_01", a);
  const slash = hitsOn(last, o, a), rock = hitsOn(last, o, v);
  ok("basic is 125% while open", slash.length === 1 && near(baseOf(slash[0]) / atkUp, 1.25), String(baseOf(slash[0]) / atkUp));
  ok("one rock, on the target only", rock.length === 1 && [c, d].every(f => hitsOn(last, o, f).length === 0));
  const want = 3.58 * atkUp + 0.12 * wave + finalOf(slash[0]);
  ok("rock = 358% + 12% of the wave + 100% of the slash", near(baseOf(rock[0]), want, 0.5), `${baseOf(rock[0])} vs ${want}`);
  ok("rock is normal damage reduced by DEF", rock[0].type === "NORMAL" && near(Number(rock[0].breakdown.defense.multiplier), 300 / (300 + v.prop("def"))));
  ok("target back at its bar position, targetable", b.timeline.get(v.id)?.pos === pos && b.enemiesOf(0).includes(v) && !M.isImprisoned(v));
  ok("borrowed stats lost", near(o.prop("atk"), o.base.atk) && near(o.prop("def"), o.base.def));
  ok("+70% bar", last.some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === o.id && near(t.percent, 0.7)));
  ok("the target can be healed again", (v.hp -= 1000, await healTarget(b, a, v, 500)) > 0);
}

sec("[2] Stat cap 50% of Otakemaru's initial stats");
{
  const { b, o, foes } = await match(RED(), [weak(203, 900000, { atk: 9000, def: 2000 }), weak(205, 800000), weak(200, 700000)]);
  await act(b, o, "333_03", foes[0]);
  ok("ATK +50% own, DEF +50% own", near(o.prop("atk"), o.base.atk * 1.5, 1e-3) && near(o.prop("def"), o.base.def * 1.5, 1e-3), `${o.prop("atk") / o.base.atk} ${o.prop("def") / o.base.def}`);
}

sec("[3] Rock and slash are silent for the target; the rock cannot be shared");
{
  const { b, o, foes } = await match(RED(), FOES());
  const [v, a] = foes;
  const log: string[] = [];
  let shared: any = null;
  for (const u of [v, a]) for (const source of ["PASSIVE", "SOUL"]) {
    b.bus.register({ id: `t32v:${source}:${u.id}`, ownerId: u.id, code: EV.AFTER_DAMAGE, range: "ALL", priority: 0, passive: source === "PASSIVE", source, fn: async (ctx: any) => { if (ctx.input.target.id === u.id) log.push(source + u.id); } });
  }
  b.bus.register({ id: "t32v:share", ownerId: 0, code: EV.AFTER_DAMAGE, range: "ALL", priority: 0, passive: false, fn: async (ctx: any) => { if (ctx.input.target.id === v.id) shared = ctx.result.canBeShared; } });
  await act(b, o, "333_01", a);
  const control = log.length;
  await act(b, o, "333_03", v);
  log.length = 0;
  await act(b, o, "333_01", a);
  ok("a plain basic triggers them, slash and rock do not", control === 2 && log.length === 0, `${control} ${log.join()}`);
  ok("rock: not shareable", shared === false, String(shared));
}

sec("[4] Extra rock damage capped at 600% ATK (wave share and slashes each)");
{
  const { b, o, foes } = await match(RED({ cri: 100, crid: 5000 }), FOES({ def: 1 }));
  await act(b, o, "333_03", foes[0]);
  const atk = o.prop("atk");
  const tr = await act(b, o, "333_01", foes[1]);
  const rock = hitsOn(tr, o, foes[0])[0];
  ok("358% + 600% + 600%", near(baseOf(rock) / atk, 15.58, 1e-3), String(baseOf(rock) / atk));
}

sec("[5] Prison not opened: 1 enemy left or control immunity");
{
  const { b, o, foes } = await match(RED(), FOES());
  for (const f of foes.slice(1)) await kill(b, o, f);
  const tr = await act(b, o, "333_03", foes[0]);
  const h = hitsOn(tr, o, foes[0]);
  ok("single enemy: 624%, not banished, no stats", h.length === 1 && near(baseOf(h[0]) / o.base.atk, 6.24) && !M.isImprisoned(foes[0]) && near(o.prop("atk"), o.base.atk), String(baseOf(h[0]) / o.base.atk));
  const r = await match(RED(), FOES());
  const [v, a] = [r.foes[1], r.foes[0]];
  v.addStatus(seal, v.id, 1, 99999, [], 1);
  const t2 = await act(r.b, r.o, "333_03", v);
  ok("immune target: 624% first, the others 280.8%", near(baseOf(hitsOn(t2, r.o, v)[0]) / r.o.base.atk, 6.24) && near(baseOf(hitsOn(t2, r.o, a)[0]) / r.o.base.atk, 2.808) && !M.isImprisoned(v));
  const z = await match(RED(), FOES({ efr: 1e9 }));
  const t3 = await act(z.b, z.o, "333_03", z.foes[1]);
  ok("resisted: no prison, 624% on that enemy first", !M.isImprisoned(z.foes[1]) && t3.some((t: any) => t.t === "STATUS_RESIST" && t.dst === z.foes[1].id) && near(baseOf(hitsOn(t3, z.o, z.foes[1])[0]) / z.o.base.atk, 6.24));
  ok("no prison: the skill can be cast again", M.KIT.gate!(r.b, r.o, sk(r.o, "333_03")) === null);
}

sec("[6] Early closes");
{
  const { b, o, foes, allies } = await match(RED(), FOES());
  const [v, ...rest] = foes;
  await act(b, o, "333_03", v);
  for (const f of rest.slice(0, 2)) await kill(b, allies[1], f);
  ok("2 of 3 others down: still open", M.isImprisoned(v));
  let mark = b.trace.length;
  await kill(b, allies[1], rest[2]);
  ok("last other down: closed at once, rock and bar", !M.isImprisoned(v) && hitsOn(rowsFrom(b, mark), o, v).length === 1 && rowsFrom(b, mark).some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === o.id));
  const r = await match(RED(), FOES());
  await act(r.b, r.o, "333_03", r.foes[0]);
  mark = r.b.trace.length;
  await kill(r.b, r.foes[1], r.o);
  ok("Otakemaru down: closed at once with the rock", r.o.dead && !M.isImprisoned(r.foes[0]) && r.b.enemiesOf(0).includes(r.foes[0]) && r.b.timeline.has(r.foes[0].id) && hitsOn(rowsFrom(r.b, mark), r.o, r.foes[0]).length === 1);
  const s = await match(RED({ atk: 9000 }), [weak(203, 900000), weak(205, 100), weak(200, 100)]);
  const tr = await act(s.b, s.o, "333_03", s.foes[0]);
  const wave = s.foes.slice(1).flatMap(f => hitsOn(tr, s.o, f)).reduce((x, t) => x + finalOf(t), 0), rock = hitsOn(tr, s.o, s.foes[0])[0];
  ok("wave kills all others: rock at once, with the full wave share", !!rock && near(baseOf(rock), 0.12 * wave + 3.58 * (9000 + 300), 1) && !M.isImprisoned(s.foes[0]), String(rock && baseOf(rock)));
}

sec("[7] Assists: 3 certain, then 50%; only while the prison is open");
{
  const { b, o, foes, allies } = await match(RED(), FOES(), 5);
  const ally = allies[1], basic = ally.skills[0].ir.id;
  const assists = async (n: number, type = "NORMAL") => {
    let c = 0;
    for (let i = 0; i < n; i++) { foes.forEach(f => { f.hp = f.maxHp; }); c += (await act(b, ally, basic, foes[1], type)).filter((t: any) => t.t === "ASSIST" && t.actor === o.id).length; }
    return c;
  };
  ok("closed: none", await assists(20) === 0);
  await act(b, o, "333_03", foes[0]);
  ok("a pseudo turn of the ally: none", await assists(10, "PSEUDO_TURN") === 0);
  ok("first 3 certain", await assists(3) === 3);
  const c = await assists(200);
  ok("then about 50%", c > 75 && c < 125, String(c));
  await act(b, o, "333_01", foes[1]);
  ok("closed again: none", await assists(20) === 0);
  await act(b, o, "333_03", foes[0]);
  ok("a new prison: 3 certain again", await assists(3) === 3);
}

sec("[8] Two Otakemaru, one per side: separate prisons");
{
  const { b, o, foes, allies } = await match(RED(), [unit(333, 900000), weak(205, 800000), weak(200, 700000)]);
  const p = foes[0];
  await act(b, o, "333_03", foes[1]);
  await act(b, p, "333_03", allies[1]);
  ok("both open", M.prisonerOf(b, o) === foes[1] && M.prisonerOf(b, p) === allies[1]);
  await act(b, o, "333_01", foes[2]);
  ok("only the first closes", !M.isImprisoned(foes[1]) && M.isImprisoned(allies[1]));
}

sec("[8b] Sealed or forced while the prison is open");
{
  const { b, o, foes, allies } = await match(RED(), FOES());
  await act(b, o, "333_03", foes[0]);
  const tr = await act(b, o, "333_03", foes[1], "PSEUDO_TURN");
  ok("a forced second cast does nothing", !M.isImprisoned(foes[1]) && foes.every(f => hitsOn(tr, o, f).length === 0) && M.prisonerOf(b, o) === foes[0]);
  ok("gate: not selectable while open", M.KIT.gate!(b, o, sk(o, "333_03")) !== null);
  const mute = markDef({ id: "t32v:mute", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, preventsAction: true, desc: "test" } as any, StatusBook);
  o.addStatus(mute, foes[1].id, 1, 99, [], 1);
  ok("controlled: no assist", !(await act(b, allies[1], allies[1].skills[0].ir.id, foes[1])).some((t: any) => t.t === "ASSIST"));
  await b.runTurn(o, "NORMAL");
  ok("sealed and controlled: still closes at the end of the turn", !M.isImprisoned(foes[0]));
  ok("覆土之力 stays under the seal", near(o.prop("dmgTakenD"), -0.4));
}

sec("[9] AI and full battle");
{
  const dec = (tr: any[], e: any) => tr.find(x => x.t === "AI_DECISION" && x.actor === e.id);
  const { b, o, foes } = await match(RED(), FOES());
  foes[0].hp = foes[0].maxHp * 0.5;
  setOrbs(b, o, 8);
  let mark = b.trace.length;
  await b.runTurn(o, "NORMAL");
  ok("prison first, on the highest current HP", dec(rowsFrom(b, mark), o)?.chosen === "无尽剑狱" && M.prisonerOf(b, o) === foes[1], String(M.prisonerOf(b, o)?.id));
  setOrbs(b, o, 8);
  foes[3].hp = foes[3].maxHp * 0.15;
  mark = b.trace.length;
  await b.runTurn(o, "NORMAL");
  const tr = rowsFrom(b, mark);
  ok("prison open: basic, below 20% HP first", dec(tr, o)?.chosen === "麓鸣·轰" && hitsOn(tr, o, foes[3]).length === 1, JSON.stringify(dec(tr, o) ?? {}).slice(0, 200));
  setOrbs(b, o, 8);
  mark = b.trace.length;
  await b.runTurn(o, "NORMAL");
  ok("closed: prison again", dec(rowsFrom(b, mark), o)?.chosen === "无尽剑狱");

  for (const seed of [3, 4, 5]) {
    const r = await match([unit(333, 60000, { spd: 130 }), unit(200, 60000), unit(203, 60000)], [unit(203, 50000), unit(205, 50000), unit(215, 50000)], seed, false);
    await r.b.run();
    const t = r.b.trace as any[];
    ok(`battle ${seed} finishes with prisons`, r.b.winner !== null && r.b.winner !== undefined && t.some(x => x.t === "SKILL_CAST" && x.skill === "无尽剑狱"), `${r.b.winner} ${r.b.endReason}`);
    ok(`battle ${seed}: nobody left inside`, (r.b.allEntities() as any[]).every(e => !M.isImprisoned(e)) || !!M.prisonerOf(r.b, r.o));
  }
}

sec("[10] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { o, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !o.statuses.some((s: any) => s.def.name === "覆土之力" && s.effects.length));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(o, "333_01").ir) === null && M.KIT.damageHook!(sk(o, "333_03").ir) === null && M.KIT.gate!(null, o, sk(o, "333_03")) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32v: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
