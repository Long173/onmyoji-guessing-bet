// tests/betting-mechanics-32i.ts — pool kit 椒图 234 Shouzu (betting-shouzu234.ts), MAX (betting) mode: wiring + IR patches,
//   -10 SPD slow, Nourish / Drizzle passive, Life Link (even split as conduction damage, lethal block, isolation, 5% less
//   damage, +20% off-turn, awakened heal, durations), the 70% rescue link, KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32i.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const S = await import(R + "compile/betting-shouzu234.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId, stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds: [] as number[],
});
const RED = (extra: any = {}) => [unit(234, 40000, extra), unit(202, 40000), unit(203, 40000)];
const BLUE = () => [unit(203, 400000), unit(205, 400000), unit(202, 400000)];
async function match(red: any[] = RED(), blue: any[] = BLUE(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t32i" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = S.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const allies = b.teams[0].members as any[], foes = b.teams[1].members as any[];
  return { b, installed, allies, foes, s: allies.find(S.isShouzu) };
}
const sk = (e: any, id: string) => e.skills.find((x: any) => x.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => { await b.runPseudoTurn(e, type, { skill: sk(e, id), target }); await b.drainEvents(); };
const st = (e: any, id: string) => e.statuses.find((x: any) => x.def.id === id);
const hit = async (b: any, src: any, dst: any, base: number, type = DamageType.TRUE) => { const r = await b.damage(src, dst, base, type, 1, null); await b.drainEvents(); return r; };
const link = async (m: any) => { setOrbs(m.b, m.s, 8); await cast(m.b, m.s, "234_03", m.s); };
const mark = (id: string, name: string, extra: any = {}) => markDef({ id: "t32i:" + id, name, category: StatusCategory.DEBUFF_STATE, dispellable: true, removable: true, desc: "test " + id, ...extra } as any, StatusBook);

sec("[0] Wiring");
{
  const { b, s, installed } = await match();
  ok("kit listed in POOL_KITS", POOL_KITS.includes(S.KIT));
  ok("coverage declares all three skills + AI", ["234_01", "234_02", "234_03"].every(id => bettingKitSkillOf(id)?.module === "betting-shouzu234.ts") && bettingAiRuleOf(234) === "betting-shouzu234.ts");
  const n = b.bus.handlers.length;
  ok("install idempotent", installed.length === 1 && S.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("IR: basic 125%, Trickle cost 3", sk(s, "234_01").ir.damage[0].ratioMax === 125 && sk(s, "234_03").ir.orb.cost === 3);
}

sec("[1] Water Bomb slow");
{
  const { b, s, foes } = await match(RED({ efh: 100000 }));
  const spd = foes[0].prop("spd");
  for (let i = 0; i < 60 && !st(foes[0], S.SLOW_ID); i++) await cast(b, s, "234_01", foes[0]);
  ok("-10 SPD, 2 bearer turns", near(foes[0].prop("spd"), spd - 10) && st(foes[0], S.SLOW_ID)?.remaining === 2 && st(foes[0], S.SLOW_ID).def.durationPolicy === "TARGET_TURN", String(foes[0].prop("spd")));
  for (let i = 0; i < 30; i++) await cast(b, s, "234_01", foes[0]);
  ok("reapplied: still -10", near(foes[0].prop("spd"), spd - 10));
  const z = await match();
  const f = z.foes[1];
  let landed = 0;
  for (let i = 0; i < 300; i++) {
    const old = st(f, S.SLOW_ID);
    if (old) f.expireStatus(old);
    f.hp = f.maxHp;
    await cast(z.b, z.s, "234_01", f);
    if (st(f, S.SLOW_ID)) landed++;
  }
  ok("0 effect hit: about 30% land", landed > 65 && landed < 115, landed + "/300");
}

sec("[2] Silent Moisture");
{
  const { b, s, allies, foes } = await match();
  const spd = s.prop("spd"), efr = s.prop("efr"), crid = allies[1].prop("crid");
  const costOf = () => S.KIT.cost!(b, s, sk(s, "234_03"), 3);
  ok("cost 3 without Drizzle", costOf() === 3);
  await cast(b, s, "234_01", foes[0]);
  await cast(b, s, "234_01", foes[0]);
  ok("she deals damage => +30 SPD, +30% RES (no stacking), 2 turns", near(s.prop("spd"), spd + 30) && near(s.prop("efr"), efr + 0.3) && st(s, S.DRIZZLE_ID).remaining === 2);
  ok("Trickle costs 2", costOf() === 2);
  setOrbs(b, s, 2);
  await cast(b, s, "234_03", s);
  ok("cast paid with 2 onibi", b.teams[0].orbs.current === 0 && allies.every(S.isLinked));
  for (const a of allies) a.expireStatus(st(a, S.LINK_ID));
  let n = 0;
  for (let i = 0; i < 200; i++) { for (const a of allies) { const x = st(a, S.NOURISH_ID); if (x) a.expireStatus(x); } await hit(b, foes[0], s, 1); n += allies.filter(a => st(a, S.NOURISH_ID)).length; }
  ok("50% per ally", n > 240 && n < 360, n + "/600");
  for (let i = 0; i < 20; i++) await hit(b, foes[0], s, 1);
  ok("+20% crit damage, no stacking", near(allies[1].prop("crid"), crid + 0.2), String(allies[1].prop("crid")));
  const q = await match();
  await hit(q.b, q.foes[0], q.allies[1], 1);
  ok("damage on another ally => nothing", q.allies.every((a: any) => !st(a, S.NOURISH_ID)));
  q.s.addStatus(mark("seal", "压制", { suppressPassive: true }), q.foes[0].id, 1, 9, [], 1);
  await cast(q.b, q.s, "234_01", q.foes[0]);
  for (let i = 0; i < 10; i++) await hit(q.b, q.foes[0], q.s, 1);
  ok("sealed: nothing", !st(q.s, S.DRIZZLE_ID) && q.allies.every((a: any) => !st(a, S.NOURISH_ID)));
}

sec("[3] Life Link: split");
{
  const m = await match(); const { b, s, allies, foes } = m;
  await link(m);
  ok("every ally linked, 2 bearer turns, -5% damage taken", allies.every(a => st(a, S.LINK_ID)?.remaining === 2 && near(a.prop("dmgTakenD"), -0.05)));
  const hp = allies.map(a => a.hp), mk = b.trace.length;
  await hit(b, foes[0], allies[1], 9000);
  ok("9000 x 0.95 split in 3 equal parts", allies.every((a, i) => near(hp[i] - a.hp, 2850, 0.01)), allies.map((a, i) => (hp[i] - a.hp).toFixed(2)).join(","));
  const rows = b.trace.slice(mk).filter((t: any) => t.t === "DAMAGE");
  ok("parts of the others are conduction damage, one each", rows.filter((t: any) => t.type === "CONDUCTION").length === 2 && rows.length === 3);
  const h2 = allies.map(a => a.hp);
  await hit(b, foes[0], allies[1], 1000, DamageType.INDIRECT);
  ok("indirect damage not split", h2[1] > allies[1].hp && h2[0] === allies[0].hp && h2[2] === allies[2].hp);
  allies[2].expireStatus(st(allies[2], S.LINK_ID));
  const h3 = allies.map(a => a.hp);
  await hit(b, foes[0], s, 2000);
  ok("only linked allies share", near(h3[0] - allies[0].hp, 950, 0.01) && near(h3[1] - allies[1].hp, 950, 0.01) && h3[2] === allies[2].hp);
  const iso = mark("iso", "孤立");
  allies[1].addStatus(iso, foes[0].id, 1, 9, [], 1);
  const h4 = allies.map(a => a.hp);
  await hit(b, foes[0], allies[1], 1000);
  ok("isolated target: takes it all", near(h4[1] - allies[1].hp, 950, 0.01) && h4[0] === allies[0].hp);
  await hit(b, foes[0], allies[1], 1e7);
  ok("isolated target: lethal not blocked", !allies[1].alive);
}

sec("[4] Life Link: lethal block");
{
  const m = await match(); const { b, allies, foes } = m;
  await link(m);
  const hp = allies.map(a => a.hp);
  allies[2].hp = 500; hp[2] = 500;
  await hit(b, foes[0], allies[1], 9000);
  ok("lethal part blocked: HP kept, link gone, others hurt", allies[2].alive && allies[2].hp === 500 && !S.isLinked(allies[2]) && near(hp[1] - allies[1].hp, 2850, 0.01) && S.isLinked(allies[1]));
  const h = allies[1].hp;
  await hit(b, foes[0], allies[1], 1e8);
  ok("lethal hit on the target blocked, both links used", allies[0].alive && allies[1].alive && allies[1].hp === h && !S.isLinked(allies[1]) && !S.isLinked(allies[0]));
  ok("5% reduction gone with the link", near(allies[1].prop("dmgTakenD"), 0));
  await hit(b, foes[0], allies[1], 1e8);
  ok("next lethal hit kills", !allies[1].alive);
}

sec("[5] Life Link: +20% off-turn, heal, duration");
{
  const m = await match(); const { b, s, allies, foes } = m;
  const plain = (await hit(b, allies[1], foes[0], 1000)).final;
  await link(m);
  const off = (await hit(b, allies[1], foes[0], 1000)).final;
  ok("outside its turn: x1.2", near(off / plain, 1.2), String(off / plain));
  const a = allies[1];
  a.hp = a.maxHp * 0.8;
  let own = 0;
  b.bus.register({ id: "t32i:probe", ownerId: 0, code: "AFTER_DAMAGE", range: "ALL", priority: -5, passive: false, fn: async (c: any) => { if (c.input.source.id === a.id) own = c.result.final / c.input.base / (300 / (300 + foes[0].prop("def"))); } });
  const h = a.hp;
  await cast(b, a, a.skills.find((x: any) => /_01$/.test(x.ir.id)).ir.id, foes[0], "NORMAL");
  ok("own turn: no bonus", own > 0 && near(own, 1), String(own));
  ok("heals 5% of Shouzu's max HP after acting", near(a.hp - h, s.maxHp * 0.05, 1), String(a.hp - h));
  ok("1 turn left after one own turn", st(a, S.LINK_ID)?.remaining === 1);
  const h2 = a.hp;
  await cast(b, a, a.skills.find((x: any) => /_01$/.test(x.ir.id)).ir.id, foes[0]);
  ok("counter / assist: no heal, no turn used", a.hp === h2 && st(a, S.LINK_ID)?.remaining === 1);
  await cast(b, a, a.skills.find((x: any) => /_01$/.test(x.ir.id)).ir.id, foes[0], "NORMAL");
  ok("link over after 2 own turns", !S.isLinked(a));
  const q = await match();
  setOrbs(q.b, q.s, 8);
  await cast(q.b, q.s, "234_03", q.s, "NORMAL");
  ok("cast in her own turn: 2 turns left on everyone after it", q.allies.every((x: any) => st(x, S.LINK_ID)?.remaining === 2), q.allies.map((x: any) => st(x, S.LINK_ID)?.remaining).join(","));
  const z = await match();
  setOrbs(z.b, z.s, 0);
  await cast(z.b, z.s, "234_03", z.foes[0]);
  ok("onibi-short: no link", z.allies.every((x: any) => !S.isLinked(x)));
}

sec("[6] Rescue link below 70%");
{
  const { b, s, allies, foes } = await match();
  await hit(b, foes[0], s, s.maxHp * 0.4);
  ok("Shouzu below 70%: nothing", !allies.some(S.isLinked));
  await hit(b, foes[0], allies[1], allies[1].maxHp * 0.2);
  ok("80%: nothing", !allies.some(S.isLinked));
  await hit(b, foes[0], allies[1], allies[1].maxHp * 0.2);
  ok("60%: that ally and Shouzu, 2 turns", S.isLinked(allies[1]) && S.isLinked(s) && !S.isLinked(allies[2]) && st(allies[1], S.LINK_ID).remaining === 2);
  const h = allies[1].hp;
  const basic = allies[1].skills.find((x: any) => /_01$/.test(x.ir.id)).ir.id;
  await cast(b, allies[1], basic, foes[0], "NORMAL");
  ok("the rescue link does not heal", allies[1].hp === h);
  for (const a of [s, allies[1]]) a.expireStatus(st(a, S.LINK_ID));
  await hit(b, foes[0], allies[2], allies[2].maxHp * 0.5);
  ok("once per battle", !allies.some(S.isLinked));
  const q = await match();
  q.b.lose(q.allies[1], q.allies[1].maxHp * 0.5); await q.b.drainEvents();
  ok("HP loss counts too", S.isLinked(q.allies[1]) && S.isLinked(q.s));
}

sec("[7] AI + full battle");
{
  const m = await match(); const { b, s } = m;
  const costOf = (x: any) => S.KIT.cost!(b, s, x, Number(x.ir.orb.cost ?? 0));
  const pick = () => S.KIT.ruleSkill!(b, s, costOf)!.skill.ir.id;
  setOrbs(b, s, 3); ok("no link, 3 onibi => Trickle", pick() === "234_03");
  setOrbs(b, s, 2); ok("no link, 2 onibi => basic", pick() === "234_01");
  await link(m); ok("linked => basic", pick() === "234_01");
  const f = await match([unit(234, 40000, { spd: 130 }), unit(202, 40000), unit(203, 40000)], [unit(203, 40000), unit(205, 40000), unit(202, 40000)], 3, false);
  await f.b.run();
  const tr = f.b.trace as any[];
  ok("battle finishes", f.b.winner !== undefined && f.b.winner !== null, String(f.b.winner));
  const chosen = tr.filter(x => x.t === "AI_DECISION" && x.actor === f.s.id).map(x => x.chosen);
  ok("AI uses both skills", chosen.includes("涓流") && chosen.includes("水花弹"), chosen.join(","));
  ok("damage shared in battle", tr.some(x => x.t === "DAMAGE_SHARED" && x.skill === "生命链接"));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, s, installed } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:234:split"));
  ok("BASE: hooks inert", S.KIT.cost!(b, s, sk(s, "234_03"), 3) === 3 && S.KIT.ruleSkill!(b, s, () => 0) === null && await S.KIT.afterCast!(b, s, sk(s, "234_03").ir) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32i: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
