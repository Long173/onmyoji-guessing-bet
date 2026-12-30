// tests/betting-mechanics-30l.ts — pool kit 雪童子 292 Yuki (betting-yuki292.ts), MAX (betting) mode:
//   wiring + IR patches, Freeze => Deep Freeze + Ice Mark, x3 damage, frost shield, Frostweave Ward (grant, block, trade for
//   庇护, banish), Moonlit Slash (3 x 160%, effect hit, refund, fallback), AI, full battles; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30l.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook, BANISH_STATUS } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, applyContested, kbBaseAtk } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const Y = await import(R + "compile/betting-yuki292.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t30l" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = Y.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, y: b.teams[0].members.find((e: any) => Y.isYuki292(e)), installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const orbs = (b: any, e: any): number => b.teams[e.teamId].orbs.current;
const cast = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return since(b, mark);
};
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;
const hits = (tr: any[], src: any, dst: any): number[] => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id).map((t: any) => Number(t.final));
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const put = (b: any, src: any, dst: any, id: string, turns = 5) => dst.addStatus(bearerTurnControl(id), src.id, 1, turns, [], 1);
const ward = (e: any) => st(e, Y.WARD_ID);
// 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune: no damage-distorting passives. DEF 400 => x 300 / 700.
const FOES = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const RED = (extra: any = {}) => [unit(292, 40000, extra), unit(202, 30000), unit(203, 30000)];
const SURE = { efh: 100000 }, NEVER = { efr: 1000000 };
const BASIC = 3000 * 300 / 700, SLASH = BASIC * 1.6;

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS once", POOL_KITS.filter((k: any) => k === Y.KIT).length === 1);
  ok("coverage declares the three skills", ["292_01", "292_02", "292_03"].every(id => bettingKitSkillOf(id)?.module === "betting-yuki292.ts"));
  const { b, y, installed } = await match(RED(), FOES());
  ok("installed for Yuki only", installed.length === 1 && installed[0].entityId === y.id);
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", Y.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  const s2 = sk(y, "292_02").ir, s3 = sk(y, "292_03").ir;
  ok("IR: passive slots removed", s2.shield.length === 0 && s2.controlRefs.length === 0);
  ok("IR: skill 3 cost 3, no unconditional refund, 160%", s3.orb.cost === 3 && s3.orb.gain === 0 && s3.damage[0].ratioMax === 160);
}

sec("[1] Freeze => Deep Freeze + Ice Mark, x3 damage");
{
  const { b, y, foes: [f] } = await match(RED(SURE), FOES());
  const spd = f.prop("spd");
  let tr = await cast(b, y, "292_01", f);
  ok("basic 100% ATK, not multiplied by its own Freeze", near(hits(tr, y, f)[0], BASIC, 1), String(hits(tr, y, f)));
  ok("Freeze 1 bearer turn", st(f, "freeze")?.remaining === 1 && st(f, "freeze").def.durationPolicy === "TARGET_TURN" && !st(f, Y.ICE_MARK_ID));
  tr = await cast(b, y, "292_01", f);
  ok("frozen target: damage x3", near(hits(tr, y, f)[0], BASIC * 3, 1), String(hits(tr, y, f)));
  ok("Freeze became Deep Freeze (1 turn)", !st(f, "freeze") && st(f, "deepFreeze")?.remaining === 1);
  ok("Ice Mark 2 turns; speed (S - 20) x 0.6", st(f, Y.ICE_MARK_ID)?.remaining === 2 && near(f.prop("spd"), (spd - 20) * 0.6), `${spd} -> ${f.prop("spd")}`);
  tr = await cast(b, y, "292_01", f);
  ok("Deep Frozen: still x3, no second Freeze", near(hits(tr, y, f)[0], BASIC * 3, 1) && !st(f, "freeze"));
  await b.runPseudoTurn(f, "NORMAL");
  ok("bearer's turn: Deep Freeze gone, Ice Mark 1 turn left", !st(f, "deepFreeze") && st(f, Y.ICE_MARK_ID)?.remaining === 1 && near(f.prop("spd"), spd * 0.6));
  put(b, y, f, "freeze", 1);
  await cast(b, y, "292_01", f);
  ok("second conversion refreshes Ice Mark without doubling", st(f, Y.ICE_MARK_ID)?.remaining === 2 && near(f.prop("spd"), (spd - 20) * 0.6), String(f.prop("spd")));
}
{
  const { b, y, allies, foes } = await match(RED(NEVER), FOES(NEVER));
  let tr = await cast(b, y, "292_01", foes[0]);
  ok("resisted: no Freeze, no shield", !st(foes[0], "freeze") && Y.frostShields(y).length === 0);
  put(b, allies[1], foes[0], "freeze");
  tr = await cast(b, y, "292_01", foes[0]);
  ok("an ally's Freeze converts without a contest; Ice Mark can be resisted", !!st(foes[0], "deepFreeze") && !st(foes[0], "freeze") && !st(foes[0], Y.ICE_MARK_ID));
  put(b, allies[1], foes[1], "iceSleep");
  tr = await cast(b, y, "292_01", foes[1]);
  ok("冰眠 target: x3", near(hits(tr, y, foes[1])[0], BASIC * 3, 1));
  put(b, allies[1], foes[2], "stun");
  tr = await cast(b, y, "292_01", foes[2]);
  ok("stunned target: no bonus", near(hits(tr, y, foes[2])[0], BASIC, 1));
}
{
  let froze = 0;
  const { b, y, foes: [f] } = await match(RED(), FOES());
  for (let i = 0; i < 800; i++) {
    f.hp = f.maxHp;
    await cast(b, y, "292_01", f);
    if (st(f, "freeze")) { froze++; f.expireStatus(st(f, "freeze")); }
  }
  ok("25% base chance", Math.abs(froze / 800 - 0.25) < 0.05, String(froze / 800));
}
{
  const { b, y, foes: [f, g, h] } = await match(RED(SURE), FOES());
  await b.damage(y, f, 1000, DamageType.CONDUCTION, 1, null);
  ok("conduction damage rolls the Freeze", !!st(f, "freeze"));
  await b.damage(y, f, 1000, DamageType.CONDUCTION, 1, null);
  ok("conduction is not an attack: no Deep Freeze", !!st(f, "freeze") && !st(f, "deepFreeze"));
  await b.damage(y, g, 1000, DamageType.INDIRECT, 1, null);
  ok("indirect damage never freezes", !Y.hasFreezeType(g));
  const seal = markDef({ id: "t30l:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test" }, StatusBook);
  y.expireStatus(ward(y));
  y.addStatus(seal, f.id, 1, 9, [], 1);
  await b.drainEvents();
  const tr = await cast(b, y, "292_01", f);
  await cast(b, y, "292_01", h);
  ok("sealed: no x3, no conversion, no Freeze", near(hits(tr, y, f)[0], BASIC, 1) && !st(f, "deepFreeze") && !Y.hasFreezeType(h));
}

sec("[2] Frost shield");
{
  const { b, y, foes: [f, g] } = await match(RED(SURE), FOES());
  await cast(b, y, "292_01", f);
  const sh = Y.frostShields(y);
  ok("150% initial ATK, undispellable, 2 turns", sh.length === 1 && near(sh[0].value, kbBaseAtk(y) * 1.5) && sh[0].dispellable === false && sh[0].ttl === 2, JSON.stringify(sh[0]));
  sh[0].value = 1;
  await cast(b, y, "292_01", g);
  ok("replaced, not stacked", Y.frostShields(y).length === 1 && near(Y.frostShields(y)[0].value, kbBaseAtk(y) * 1.5));
  await cast(b, y, "292_01", f, "NORMAL");
  ok("landed in his own turn: 2 turns left after it", Y.frostShields(y)[0]?.ttl === 2, String(Y.frostShields(y)[0]?.ttl));
}

sec("[3] Frostweave Ward");
{
  const { b, y, foes: [f, g] } = await match(RED(), FOES(NEVER));
  const has = () => Number(ward(y)?.stacks ?? 0) === 1;
  const seal = (o: any) => markDef({ id: "t30l:" + o.name, category: StatusCategory.DEBUFF_STATE, desc: "test", ...o }, StatusBook);
  const lands = async (def: any) => { await applyContested(b, f, y, def, 1, 3, [], { skill: "t" }); await b.drainEvents(); return !!st(y, def.id); };
  const renew = async () => { for (const s of [...y.statuses]) y.expireStatus(s); await b.runPseudoTurn(y, "NORMAL", { skill: sk(y, "292_01"), target: g }); };
  ok("held at battle start", has());
  ok("Stun is not covered", await lands(bearerTurnControl("stun")) && has());
  ok("disarm is not covered", await lands(bearerTurnControl("disarm")) && has());
  for (const def of [bearerTurnControl("freeze"), bearerTurnControl("deepFreeze"), seal({ name: "压制", suppressPassive: true }), seal({ name: "封印", suppressSoul: true })]) {
    await renew();
    ok(def.name + ": renewed at his turn end, blocked, ward used", has() === true && !(await lands(def)) && !ward(y));
    ok(def.name + ": the next one lands", await lands(def));
  }
  await renew();
  ok("banish blocked by the kernel", has() && !(await lands(BANISH_STATUS)));
  await cast(b, f, "203_01", y);
  ok("spent ward removed at the action end; next banish lands", !ward(y) && await lands(BANISH_STATUS));
  await renew();
  await renew();
  ok("never more than one ward", y.statuses.filter((s: any) => s.def.id === Y.WARD_ID).length === 1 && has());
  const shelter = markDef({ id: "t30l:shelter", name: "庇护", category: StatusCategory.BUFF_MARK, immuneTo: ["CONTROL", "BANISH"], consumeOnImmune: true, desc: "test" }, StatusBook);
  g.addStatus(shelter, g.id, 1, 9, [], 1);
  await cast(b, y, "292_01", f);
  ok("attacking a target without 庇护 keeps the ward", has() && !!st(g, "t30l:shelter"));
  await cast(b, y, "292_01", g);
  ok("attacking a target with 庇护: both go", !ward(y) && !st(g, "t30l:shelter"));
  g.addStatus(shelter, g.id, 1, 9, [], 1);
  await cast(b, y, "292_01", g);
  ok("no ward: 庇护 stays", !!st(g, "t30l:shelter"));
}
{
  // Mirror: the enemy Yuki's ward stops the Freeze, so nothing is gained from it.
  const { b, y, foes: [f] } = await match(RED(SURE), [unit(292, 900000), weak(205, 800000), weak(202, 700000)]);
  await cast(b, y, "292_01", f);
  ok("mirror: Freeze blocked by the enemy ward, no shield", !st(f, "freeze") && !ward(f) && Y.frostShields(y).length === 0);
}

sec("[4] Moonlit Slash");
{
  const { b, y, foes: [f] } = await match(RED(SURE), FOES());
  setOrbs(b, y, 4);
  const tr = await cast(b, y, "292_03", f);
  const h = hits(tr, y, f);
  ok("160%, then x3, x3", h.length === 3 && near(h[0], SLASH, 1) && near(h[1], SLASH * 3, 1) && near(h[2], SLASH * 3, 1), String(h));
  ok("Deep Freeze landed; 3 paid, 1 refunded once", !!st(f, "deepFreeze") && orbs(b, y) === 2, String(orbs(b, y)));
  ok("cast outside his turn: effect hit bonus gone with the action", !st(y, Y.EFH_ID) && near(y.prop("efh"), 1000));
}
{
  const { b, y, foes: [f] } = await match(RED(), FOES(NEVER));
  const seen: number[] = [];
  b.bus.register({ id: "t30l:efh", ownerId: 0, code: "BEFORE_DAMAGE", range: "ALL", priority: 0, passive: false, fn: async (c: any) => { if (c.input.source.id === y.id) seen.push(y.prop("efh")); } });
  b.bus.register({ id: "t30l:efh-end", ownerId: 0, code: "TURN_END", range: "ALL", priority: 0, passive: false, fn: async (c: any) => { if (c.actor.id === y.id) seen.push(y.prop("efh")); } });
  setOrbs(b, y, 3);
  await cast(b, y, "292_03", f, "NORMAL");
  ok("effect hit +200% on every hit and until the turn end", seen.length === 4 && seen.every(v => near(v, 2)) && near(y.prop("efh"), 0), seen.join(","));
  ok("no Freeze: no refund", (b.trace as any[]).every((t: any) => !(t.t === "ORB_GAIN" && t.skill === "胧月雪华斩")));
  setOrbs(b, y, 2);
  const tr = await cast(b, y, "292_03", f);
  ok("onibi short: one basic hit, nothing paid, no bonus", hits(tr, y, f).length === 1 && near(hits(tr, y, f)[0], BASIC, 1) && orbs(b, y) === 2 && !st(y, Y.EFH_ID));
}

sec("[5] AI and full battles");
{
  const { b, y, foes } = await match(RED(), FOES());
  foes[0].hp = 1000; foes[2].hp = foes[1].hp + 1;
  const t = Y.KIT.target!(y, sk(y, "292_03").ir, foes);
  ok("skill 3 target: highest current HP", t?.target.id === foes[2].id);
  ok("basic target left to the KB rule", Y.KIT.target!(y, sk(y, "292_01").ir, foes) === null);
  ok("other units ignored", Y.KIT.target!(foes[0], sk(y, "292_03").ir, [y]) === null && Y.KIT.damageHook!({ id: "591_03" }) === null);
  for (const seed of [3, 11, 29]) {
    const m = await match([unit(292, 40000, { spd: 130, efh: 50 }), unit(202, 60000), unit(203, 60000)], [unit(292, 50000), unit(205, 50000), unit(202, 50000)], seed, false);
    await m.b.run();
    const tr = m.b.trace as any[];
    const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === m.y.id);
    ok("battle " + seed + " finishes; skill 3 chosen", m.b.winner !== null && m.b.winner !== undefined && dec.some((x: any) => x.chosen === "胧月雪华斩"), `winner ${m.b.winner}, ${dec.map((x: any) => x.chosen).join("/")}`);
    const paid = tr.filter((x: any) => x.t === "ORB_PAY" && x.actor === m.y.id);
    ok("battle " + seed + ": pays 3, target by the duel rule", paid.every((x: any) => x.amount === 3) && tr.some((x: any) => JSON.stringify(x).includes("技能选择生命值最高的敌方")), String(paid.length));
  }
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, y, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:292:freeze:" + y.id) && !ward(y));
  ok("BASE: hooks inert", Y.KIT.damageHook!(sk(y, "292_03").ir) === null && Y.KIT.target!(y, sk(y, "292_03").ir, b.teams[1].members) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30l: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
