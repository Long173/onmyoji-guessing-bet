// tests/betting-mechanics-30u.ts — pool kit 申屠子夜 567 Shentu Ziye (betting-shentu-ziye567.ts), MAX (betting) mode:
//   wiring + IR patch, damage outside the stance, stance entry / refresh / duration / gates, freeze roll, doubled attacks,
//   +20% damage, extra hit (sources, cap), unique effect, seal, onibi-short, compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30u.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, kbBaseAtk } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const Z = await import(R + "compile/betting-shentu-ziye567.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const RED = () => [unit(567, 60000), unit(202, 30000), unit(203, 30000)];
const FOES = () => [203, 205, 202].map(id => unit(id, 9000000, { atk: 1, spd: 50 }));
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30u" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = Z.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const zs = b.teams[0].members.filter((e: any) => Z.isZiye(e));
  return { b, z: zs[0], zs, installed, ally: b.teams[0].members.find((e: any) => !Z.isZiye(e)), foes: b.teams[1].members as any[] };
}
const near = (a: number, b: number, eps = 1) => Math.abs(a - b) <= eps;
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const orbs = (b: any, e: any) => b.teams[e.teamId].orbs.current;
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const stance = (z: any) => z.statuses.find((s: any) => s.def.id === Z.STANCE_ID);
const EXPECTED = (ratio: number) => 3000 * ratio / 100 * 300 / 700;
const clear = (v: any) => { for (const s of [...v.statuses]) v.expireStatus(s); };
const hitsOf = (tr: any[], z: any, v?: any) => tr.filter(t => t.t === "DAMAGE" && t.src === z.id && (!v || t.dst === v.id));

/** A freeze-type status from `src`, with its events delivered; returns the new trace rows. */
async function freeze(b: any, src: any, v: any, id = "freeze") {
  const mark = b.trace.length;
  v.addStatus(bearerTurnControl(id), src.id, 1, 1, [], 1);
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
}
/** Runs an action with scripted Freeze rolls (missing entry = fails). */
async function cast(b: any, z: any, id: string, target: any, o: { rolls?: boolean[]; type?: string } = {}) {
  const rng = b.rng, expect = rng.expect.bind(rng), testHit = rng.testHit.bind(rng);
  const seen: number[] = [];
  let tag = "";
  rng.expect = (t: string) => { tag = t; return expect(t); };
  rng.testHit = (p: number) => {
    if (!tag.startsWith("status_prob:freeze:渊冰三尺")) return testHit(p);
    tag = "";
    seen.push(p);
    return o.rolls?.[seen.length - 1] ?? false;
  };
  const mark = b.trace.length;
  try { await b.runPseudoTurn(z, o.type ?? "PSEUDO_TURN", { skill: sk(z, id), target }); await b.drainEvents(); }
  finally { delete rng.expect; delete rng.testHit; }
  const tr = (b.trace as any[]).slice(mark);
  return { tr, seen, hits: hitsOf(tr, z) };
}

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS once", POOL_KITS.filter((k: any) => k === Z.KIT).length === 1);
  ok("coverage declares all three skills", ["567_01", "567_02", "567_03"].every(id => bettingKitSkillOf(id)?.module === "betting-shentu-ziye567.ts"));
  ok("no hand-written AI rule", bettingAiRuleOf(567) === null && !Z.KIT.ruleSkill);
  const { b, z, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === z.id);
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", Z.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR numbers match the kit", sk(z, "567_01").ir.damage[0].ratioMax === Z.ZIYE567.basicRatio && sk(z, "567_03").ir.damage[0].ratioMax === Z.ZIYE567.ultRatio
    && sk(z, "567_03").ir.hits === Z.ZIYE567.ultHits && sk(z, "567_03").ir.orb.cost === 3);
  ok("no stance at battle start", !stance(z));
}

sec("[1] Outside the stance: plain damage");
{
  const { b, z, foes } = await match(RED(), FOES());
  const a = await cast(b, z, "567_01", foes[1]);
  ok("basic: 1 x 125% on the target, no Freeze roll", a.hits.length === 1 && a.hits[0].dst === foes[1].id && near(Number(a.hits[0].final), EXPECTED(125)) && a.seen.length === 0, JSON.stringify(a.hits.map((h: any) => h.final)));
  setOrbs(b, z, 8);
  const c = await cast(b, z, "567_03", foes[0]);
  ok("skill 3: 3 x 55% on each enemy", foes.every(f => hitsOf(c.tr, z, f).length === 3) && c.hits.every((h: any) => near(Number(h.final), EXPECTED(55))), String(c.hits.length));
  ok("3 onibi paid", orbs(b, z) === 5, String(orbs(b, z)));
  foes[0].addStatus(bearerTurnControl("freeze"), foes[1].id, 1, 1, [], 1);
  const d = await cast(b, z, "567_01", foes[0]);
  ok("frozen target without the stance: single, no bonus", d.hits.length === 1 && near(Number(d.hits[0].final), EXPECTED(125)));
}

sec("[2] Entry, refresh, duration, gates");
{
  const { b, z, ally, foes } = await match(RED(), FOES());
  const tr = await freeze(b, ally, foes[0]);
  ok("ally freeze: stance for 2 turns", stance(z)?.remaining === 2);
  ok("the entering freeze gives no extra hit", hitsOf(tr, z).length === 0);
  await cast(b, z, "567_01", foes[1], { type: "NORMAL" });
  ok("1 left after his turn", stance(z)?.remaining === 1, String(stance(z)?.remaining));
  await freeze(b, ally, foes[1]);
  ok("a new trigger resets to 2", stance(z)?.remaining === 2);
  await cast(b, z, "567_01", foes[2]);
  ok("pseudo turn does not tick", stance(z)?.remaining === 2);
  await cast(b, z, "567_01", foes[2], { type: "NORMAL", rolls: [true] });
  ok("own Freeze in his own turn: 2 turns left after it", stance(z)?.remaining === 2, String(stance(z)?.remaining));
  clear(foes[0]); clear(foes[1]); clear(foes[2]);
  await cast(b, z, "567_01", foes[2], { type: "NORMAL" });
  await cast(b, z, "567_01", foes[2], { type: "NORMAL" });
  ok("gone after two more own turns", !stance(z));

  for (const [id, name] of [["deepFreeze", "Deep Freeze"], ["frost", "Frostbite"], ["iceSleep", "Ice Slumber"]]) {
    clear(z); await freeze(b, ally, foes[0], id);
    ok(name + " triggers too", !!stance(z));
  }
  clear(z); clear(foes[0]); await freeze(b, ally, foes[0], "stun");
  ok("stun does not", !stance(z));
  clear(foes[0]); await freeze(b, foes[1], ally);
  ok("a frozen ally does not", !stance(z));
  clear(ally); z.addStatus(bearerTurnControl("silence"), foes[0].id, 1, 1, [], 1); await freeze(b, ally, foes[0]);
  ok("controlled: no entry", !stance(z));
  clear(z); clear(foes[0]); await freeze(b, foes[1], foes[0]);
  ok("any source counts", !!stance(z));
}

sec("[3] Stance attacks: 20% Freeze, doubled, +20%");
{
  const { b, z, ally, foes } = await match(RED(), FOES());
  await freeze(b, ally, foes[0]); clear(foes[0]);
  const a = await cast(b, z, "567_01", foes[1], { rolls: [false] });
  ok("one roll at 20%, no bonus on a free target", a.seen.length === 1 && near(a.seen[0], 0.2, 1e-9) && a.hits.length === 1 && near(Number(a.hits[0].final), EXPECTED(125)));
  const f = await cast(b, z, "567_01", foes[1], { rolls: [true] });
  ok("landed: Freeze for 1 bearer turn, hit not doubled itself", f.hits.length === 1 && foes[1].statuses.some((s: any) => s.def.id === "freeze" && s.sourceId === z.id && s.remaining === 1 && s.def.durationPolicy === "TARGET_TURN"));
  ok("his own Freeze gives no extra hit", !f.tr.some((t: any) => t.t === "PASSIVE_PROC" && t.actor === z.id));
  const d = await cast(b, z, "567_01", foes[1]);
  ok("frozen target: 2 x 150% (125% x 1.2), 2 rolls", d.hits.length === 2 && d.hits.every((h: any) => near(Number(h.final), EXPECTED(150))) && d.seen.length === 2, JSON.stringify(d.hits.map((h: any) => h.final)));
  setOrbs(b, z, 8);
  const u = await cast(b, z, "567_03", foes[0]);
  ok("skill 3: 6 hits on the frozen enemy, 3 on the others", foes.map(v => hitsOf(u.tr, z, v).length).join(",") === "3,6,3", foes.map(v => hitsOf(u.tr, z, v).length).join(","));
  for (const v of foes) clear(v);
  const m = await cast(b, z, "567_03", foes[0], { rolls: [true] });
  ok("frozen by the first attack: the next two doubled (1 + 4)", hitsOf(m.tr, z, foes[0]).length === 5, String(hitsOf(m.tr, z, foes[0]).length));
  setOrbs(b, z, 0);
  const s = await cast(b, z, "567_03", foes[2]);
  ok("onibi-short: basic attack", s.hits.length === 1 && near(Number(s.hits[0].final), EXPECTED(125)));
}

sec("[4] Extra hit: 75% ATK when another ally freezes");
{
  const { b, z, ally, foes } = await match(RED(), FOES());
  await freeze(b, ally, foes[0]);
  const a = await freeze(b, ally, foes[1]);
  ok("1 x 90% (75% x 1.2) on the frozen enemy", hitsOf(a, z).length === 1 && hitsOf(a, z)[0].dst === foes[1].id && near(Number(hitsOf(a, z)[0].final), EXPECTED(90)), JSON.stringify(hitsOf(a, z).map((h: any) => h.final)));
  ok("no Freeze roll", !a.some((t: any) => /^STATUS_(MISS|RESIST)/.test(t.t)) && !a.some((t: any) => t.t === "STATUS_APPLY" && t.status === "freeze"));
  const e = await freeze(b, foes[0], foes[2]);
  ok("an enemy's freeze gives none", hitsOf(e, z).length === 0);
  z.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 1, [], 1);
  clear(foes[1]);
  ok("stunned: still hits (stance is up)", hitsOf(await freeze(b, ally, foes[1]), z).length === 1);
  z.dispel("stun", true);
  z.addStatus(markDef({ id: "t30u:atk", name: "test", category: StatusCategory.BUFF_MARK, desc: "test" } as any, StatusBook), z.id, 1, 9, [{ prop: "atk", value: 1e7, mode: "FIXED" }], 1);
  clear(foes[2]);
  const c = hitsOf(await freeze(b, ally, foes[2]), z);
  ok("capped at 900% of the applier's initial ATK", c.length === 1 && near(Number(c[0].final), kbBaseAtk(ally) * 9), JSON.stringify([c[0]?.final, kbBaseAtk(ally) * 9]));
}

sec("[5] Unique effect and passive suppression");
{
  const two = await match([unit(567, 60000), unit(567, 60000), unit(203, 30000)], FOES());
  await freeze(two.b, two.ally, two.foes[0]);
  ok("two Ziyes: only the first enters", !!stance(two.zs[0]) && !stance(two.zs[1]));
  const { b, z, ally, foes } = await match(RED(), FOES());
  const seal = markDef({ id: "t30u:seal", name: "压制", category: StatusCategory.DEBUFF_MARK, suppressPassive: true, desc: "test seal" } as any, StatusBook);
  z.addStatus(seal, foes[1].id, 1, 9, [], 1);
  await freeze(b, ally, foes[0]);
  ok("sealed: no entry", !stance(z));
  z.expireStatus(z.statuses.find((s: any) => s.def.id === "t30u:seal"));
  clear(foes[0]); await freeze(b, ally, foes[0]);
  z.addStatus(seal, foes[1].id, 1, 9, [], 1);
  const c = await cast(b, z, "567_01", foes[0]);
  ok("sealed in the stance: single hit, no bonus, no roll", !!stance(z) && c.hits.length === 1 && near(Number(c.hits[0].final), EXPECTED(125)) && c.seen.length === 0);
  ok("sealed: no extra hit", hitsOf(await freeze(b, ally, foes[1]), z).length === 0);
}

sec("[6] Full battle with Yuki Onna 201, compiled KB AI");
{
  const { b, z } = await match([unit(567, 60000, { spd: 120, efh: 100 }), unit(201, 60000, { spd: 130, efh: 200 }), unit(203, 60000)], [unit(203, 90000), unit(205, 90000), unit(202, 90000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === z.id);
  ok("画水镂冰 chosen by the KB row", dec.some((x: any) => x.chosen === "画水镂冰"), JSON.stringify(dec[0] ?? {}).slice(0, 220));
  ok("stance entered and own Freezes land", tr.some((x: any) => x.t === "STATUS_APPLY" && x.status === Z.STANCE_ID) && tr.some((x: any) => x.t === "STATUS_APPLY" && x.src === z.id && x.status === "freeze"));
  ok("extra hits happen", tr.some((x: any) => x.t === "PASSIVE_PROC" && x.actor === z.id && x.skill === "渊冰三尺"));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { z, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed, hook inert", installed.length === 0 && Z.KIT.damageHook!(sk(z, "567_03").ir) === null && Z.KIT.damageHook!(sk(z, "567_01").ir) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30u: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
