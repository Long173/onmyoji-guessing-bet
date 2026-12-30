// tests/betting-mechanics-31h.ts — pool kit 丑时之女 228 Ushi no Toki (betting-ushinotoki228.ts), MAX (betting) mode:
//   wiring + IR patch, Curse Awl 125%, Cursed Fire (action end 40%, +15% damage taken, 2 turns, refresh, seal), Straw Doll
//   (panel, 1:1 conduction without overkill, slot, duration, link death), target rules, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31h.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType, EV } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { bettingGate } = await import(R + "compile/betting-mechanics.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-ushinotoki228.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds: [] as number[],
});
const RED = (extra: any = {}) => [unit(228, 60000, extra), unit(202, 30000), unit(203, 30000)];
const FOES = () => [unit(203, 700000, { atk: 1, spd: 50 }), unit(205, 900000, { atk: 1, spd: 50 }), unit(202, 800000, { atk: 1, spd: 50 })];
async function match(red: any[] = RED(), blue: any[] = FOES(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31h" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, installed, u: b.teams[0].members.find((e: any) => M.isUshi(e)), foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target }); await b.drainEvents(); };
const near = (a: number, b: number, eps = 1) => Math.abs(a - b) <= eps;
const dollOf = (b: any) => b.teams[1].summons.find((s: any) => s.alive && M.isDoll(s));
const act = (b: any, e: any, code: string, type = "NORMAL") => b.bus.dispatch(code, { battle: b, actor: e, type }, e.id, e.teamId, (id: number) => b.teamOf(id));
const fires = (b: any) => b.allEntities().flatMap((e: any) => e.statuses.filter((s: any) => s.def.id === M.FIRE_ID).map((s: any) => ({ e, s })));

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares the skills", ["228_01", "228_02", "228_03"].every(id => bettingKitSkillOf(id)?.module === "betting-ushinotoki228.ts"));
  ok("skill choice is the compiled KB row", bettingAiRuleOf(228) === null && !M.KIT.ruleSkill);
  const { b, u, installed } = await match();
  const n = b.bus.handlers.length;
  ok("installed once, idempotent", installed.length === 1 && M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("IR: 125% / 2 onibi / compiled Cursed Fire off", sk(u, "228_01").ir.damage[0].ratioMax === 125 && sk(u, "228_03").ir.orb.cost === 2 && sk(u, "228_02").ir.statusRefConditionOnly?.[0] === 0);
}

sec("[1] Curse Awl");
{
  const { b, u, foes } = await match();
  const hp = foes[0].hp;
  await cast(b, u, "228_01", foes[0]);
  ok("125% ATK", near(hp - foes[0].hp, u.prop("atk") * 1.25 * 300 / (300 + foes[0].prop("def"))), String(hp - foes[0].hp));
}

sec("[2] Cursed Fire");
{
  let landed = 0; const N = 300, hit = new Set<number>();
  const { b, u, foes } = await match(RED({ efh: 0 }));
  for (let i = 0; i < N; i++) {
    for (const { e, s } of fires(b)) e.expireStatus(s);
    await act(b, u, EV.ACTION_END);
    const f = fires(b);
    landed += f.length;
    f.forEach((x: any) => hit.add(x.e.id));
  }
  ok("about 40% per action, one enemy at a time", landed / N > 0.31 && landed / N < 0.49, String(landed / N));
  ok("random enemies", hit.size === 3 && foes.every(f => hit.has(f.id)));
  for (const { e, s } of fires(b)) e.expireStatus(s);
  for (let i = 0; i < 60; i++) await act(b, u, EV.ACTION_END);
  const f = fires(b);
  ok("+15% damage taken, 2 turns, no stacking after 60 actions", f.length === 3 && f.every((x: any) => near(x.e.prop("dmgTakenD"), 0.15, 1e-9) && x.s.remaining === 2 && x.s.def.durationPolicy === "TARGET_TURN"),
    JSON.stringify(f.map((x: any) => [x.e.prop("dmgTakenD"), x.s.remaining])));
  for (const { e, s } of fires(b)) e.expireStatus(s);
  for (let i = 0; i < 40; i++) await act(b, u, EV.ACTION_END, "PSEUDO_TURN");
  ok("not after a counter / assist", fires(b).length === 0);
  u.addStatus(markDef({ id: "t31h:seal", name: "seal", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "t31h" }, StatusBook), foes[0].id, 1, 99, [], 1);
  for (let i = 0; i < 40; i++) await act(b, u, EV.ACTION_END);
  ok("sealed by passive suppression", fires(b).length === 0);
}

sec("[3] Straw Doll");
{
  const { b, u, foes, allies } = await match();
  setOrbs(b, u, 4);
  await cast(b, u, "228_03", foes[1]);
  const d = dollOf(b);
  ok("doll on the enemy side, linked, 2 onibi paid", !!d && d.teamId === 1 && M.linkedOf(b, d) === foes[1] && b.teams[0].orbs.current === 2);
  ok("30% max HP, 50% DEF", near(d.maxHp, foes[1].maxHp * 0.3) && near(d.prop("def"), foes[1].base.def * 0.5), d.maxHp + " / " + d.prop("def"));
  ok("targetable by her side, not counted for victory", b.enemiesOf(0).includes(d) && b.teams[1].victoryCount() === 3);
  let hd = d.hp, hv = foes[1].hp, h0 = foes[0].hp;
  // bonuses on her and vulnerability on the target must not be applied a second time
  u.addModifier({ prop: "dmgDealtB", value: 0.5, mode: "FIXED", source: "t31h" });
  foes[1].addModifier({ prop: "dmgTakenD", value: 0.3, mode: "FIXED", source: "t31h" });
  await b.damage(allies[1], d, 5000, DamageType.NORMAL, 1, null);
  ok("same amount conducted to the linked target only", hd - d.hp > 0 && near(hd - d.hp, hv - foes[1].hp) && foes[0].hp === h0, (hd - d.hp) + " / " + (hv - foes[1].hp));
  const row = b.trace.filter((t: any) => t.t === "DAMAGE" && t.dst === foes[1].id).pop();
  ok("conduction damage, no crit, counted as hers", row.type === "CONDUCTION" && !row.crit && row.src === u.id);
  ok("slot taken: skill refused", /召唤位/.test(String(bettingGate(b, u, sk(u, "228_03")))));
  hd = d.hp; hv = foes[1].hp;
  await b.damage(allies[1], d, 1500000, DamageType.NORMAL, 1, null);
  const lost = hv - foes[1].hp;
  ok("overkill is not conducted: the HP the doll had left, doll dead", !d.alive && near(lost, hd, 2), hd + " -> " + lost);
  ok("slot free again", bettingGate(b, u, sk(u, "228_03")) === null);
}
{
  const { b, u, foes, allies } = await match();
  const d = M.summonDoll(b, u, foes[0]);
  await act(b, d, EV.TURN_END); await act(b, d, EV.TURN_END); await act(b, d, EV.TURN_END, "PSEUDO_TURN");
  ok("still there after 2 turns", d.alive && M.dollTurnsLeft(d) === 1);
  await act(b, d, EV.TURN_END);
  ok("gone after its 3rd turn", !d.alive && !dollOf(b) && b.timeline.get(d.id) == null);
  const d2 = M.summonDoll(b, u, foes[0]);
  foes[0].hp = 100;
  await b.damage(allies[1], d2, 5000, DamageType.NORMAL, 1, null);
  ok("conduction kills the linked target, its doll goes", foes[0].dead && !d2.alive && !dollOf(b));
}

sec("[4] Targets");
{
  const { b, u, foes, allies } = await match();
  const pick = (self: any, id: string) => M.KIT.target!(self, { id }, b.enemiesOf(self.teamId))?.target;
  ok("228_03: highest current HP", pick(u, "228_03") === foes[1]);
  foes[1].hp = 1000;
  ok("228_03: current HP, not max HP", pick(u, "228_03") === foes[2]);
  ok("no doll: chasers keep their own rule", pick(allies[1], "592_03") === undefined);
  const d = M.summonDoll(b, u, foes[0]);
  ok("KB '追草人' units aim skill 3 at the doll", ["389_03", "584_03", "592_03", "608_03"].every(id => pick(allies[1], id) === d));
  ok("others and the enemy side do not", pick(allies[1], "202_03") === undefined && pick(foes[2], "592_03") === undefined);
  foes.forEach(f => { f.hp = 10; });
  ok("228_03 never links a doll", pick(u, "228_03") !== d);
}

sec("[5] Full battle");
{
  const { b, u } = await match([unit(228, 60000, { spd: 130, efh: 100 }), unit(202, 60000, { atk: 5000 }), unit(203, 60000)],
    [unit(203, 60000), unit(205, 90000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter(t => t.t === "AI_DECISION" && t.actor === u.id);
  ok("AI casts the doll skill", dec.some(t => t.chosen === "草人替身"), [...new Set(dec.map(t => t.chosen))].join(","));
  const tgt = tr.filter(t => t.t === "AI_TARGET" && t.actor === u.id && t.skill === "草人替身");
  ok("target rule used", tgt.length > 0 && tgt.every(t => String(t.rule).includes("生命值最高")), JSON.stringify(tgt[0] ?? {}).slice(0, 200));
  const made = tr.filter(t => t.t === "SUMMON_CREATE" && t.name === "诅咒草人");
  ok("dolls created, never refused", made.length > 0 && !tr.some(t => t.t === "SUMMON_SLOT_FULL"), String(made.length));
  ok("conduction happened", tr.some(t => t.t === "DAMAGE" && t.type === "CONDUCTION" && t.src === u.id));
  ok("dolls expire on their own turns", tr.some(t => t.t === "SUMMON_REMOVE" && /DOLL_/.test(t.reason)) , [...new Set(tr.filter(t => t.t === "SUMMON_REMOVE").map(t => t.reason))].join(","));
  ok("only the kit's Cursed Fire is applied", tr.some(t => t.t === "STATUS_APPLY" && t.status === M.FIRE_ID) && !tr.some(t => t.t === "STATUS_APPLY" && t.status === "2282_1"));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, u, foes, installed } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:228:conduct"));
  ok("BASE: hooks inert", M.KIT.gate!(b, u, sk(u, "228_03")) === null && M.KIT.target!(u, { id: "228_03" }, foes) === null && await M.KIT.afterCast!(b, u, { id: "228_03" }, foes[0]) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31h: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
