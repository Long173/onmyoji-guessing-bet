// tests/betting-mechanics-33n.ts — pool kit 石长姬 608 Iwanagahime (betting-iwanagahime608.ts), MAX (betting) mode:
//   wiring + IR patches, 4 blossoms (coefficient, fatal damage, no revive), records and sync, shields, 永恒回响 (one hit each,
//   +2% per shield), Restore, seal, unique effect, one per side, AI (straw doll rule kept), full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-33n.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { aiRuleTarget } = await import(R + "compile/betting-mechanics.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const USHI = await import(R + "compile/betting-ushinotoki228.ts");
const M = await import(R + "compile/betting-iwanagahime608.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t33n" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isIwanaga(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(608, 40000, extra), unit(200, 30000, { atk: 2000 }), unit(203, 30000)];
const FOES = (extra: any = {}) => [unit(203, 700000, extra), unit(205, 900000, extra), unit(200, 800000, extra)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const pct = (t: any, atk = 3000) => Math.round(t.breakdown.base / atk * 1000) / 10;
const kill = (b: any, src: any, dst: any) => b.damage(src, dst, 1e9, "NORMAL", 1, null);
const SHIELD = 720;   // 24% of 3000

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["608_01", "608_02", "608_03"].every(id => bettingKitSkillOf(id)?.module === "betting-iwanagahime608.ts"));
  ok("compiled KB AI kept (no hand-written rule)", bettingAiRuleOf(608) === null && !M.KIT.ruleSkill);
  const { b, k, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("no second fatal-damage rule from the compiled text", !b.bus.handlers.some((h: any) => String(h.id).startsWith("lethalConsume:")));
}

sec("[1] Battle start: 4 blossoms hold the whole HP (one is lived in), a shield of 24% ATK on every ally");
{
  const { k, foes, allies } = await match(RED(), FOES());
  ok("4 blossoms", M.blossoms(k) === 4);
  ok("the HP bar is one blossom: 25% of the initial HP", k.hp === k.maxHp && k.maxHp === 96800 / 4, k.hp + "/" + k.maxHp);
  ok("shield 720 on every ally, Iwanagahime included", allies.every(a => near(M.blessingOf(a), SHIELD)), allies.map(a => M.blessingOf(a)).join());
  ok("undispellable, none on enemies", allies.every(a => a.shields.every((s: any) => s.dispellable === false)) && foes.every(f => M.blessingOf(f) === 0));
}

sec("[2] Skill coefficient: +20 points per blossom");
{
  const { b, k, foes } = await match(RED(), FOES());
  const tr = await act(b, k, "608_01", foes[0]);
  ok("basic: 3 hits of 41 + 80%", hitsOn(tr, k, foes[0]).map(t => pct(t)).join() === "121,121,121", hitsOn(tr, k, foes[0]).map(t => pct(t)).join());
  setOrbs(b, k, 3);
  const u = await act(b, k, "608_03", foes[1]);
  ok("永恒回响: one hit of 678% on the target, one of 348% on each other", foes.map(f => hitsOn(u, k, f).map(t => pct(t)).join()).join("|") === "348|678|348",
    foes.map(f => hitsOn(u, k, f).map(t => pct(t)).join()).join("|"));
  ok("3 onibi paid", b.teams[0].orbs.current === 0);
}

sec("[3] Fatal damage: 1 blossom, 25% of the initial HP; the 4th defeats for good (100% in total)");
{
  const { b, k, foes } = await match(RED(), FOES());
  const max = k.maxHp;
  for (let i = 3; i >= 1; i--) {
    await kill(b, foes[0], k);
    ok(`${i} left, 25% HP`, k.alive && M.blossoms(k) === i && near(k.hp, max, 1), M.blossoms(k) + " " + k.hp);
  }
  const tr = await act(b, k, "608_01", foes[0]);
  ok("1 blossom, nothing recorded: 61%", pct(hitsOn(tr, k, foes[0])[0]) === 61);
  await kill(b, foes[0], k);
  ok("defeated, no blossom left", k.dead && !k.alive && M.blossoms(k) === 0);
  ok("cannot be revived", await b.revive(k, 1000) === false && k.dead);
}

sec("[4] Records at own turn starts, sync while acting");
{
  const { b, k, foes } = await match(RED({ cri: 20 }), FOES());
  const buff = markDef({ id: "t33n:buff", name: "buff", category: StatusCategory.BUFF_STATE, dispellable: true, desc: "test buff" } as any, StatusBook);
  k.addStatus(buff, k.id, 1, 99, [{ prop: "atk", value: 0.5, mode: "ADD_RATE" }, { prop: "cri", value: 0.8, mode: "FIXED" }, { prop: "crid", value: 1, mode: "FIXED" }], 1);
  await act(b, k, "608_01", foes[0], "NORMAL");
  k.dispel("t33n:buff");
  await kill(b, foes[0], k);
  ok("panel is back outside its actions", near(k.prop("atk"), 3000) && near(k.prop("cri"), 0.2) && near(k.prop("crid"), 1.5));
  const tr = await act(b, k, "608_01", foes[0]);
  const h = hitsOn(tr, k, foes[0]);
  ok("ATK 4500 and coefficient +80 kept with 3 blossoms", M.blossoms(k) === 3 && h.every(t => pct(t, 4500) === 121), h.map(t => pct(t, 4500)).join());
  ok("crit 100% and crit DMG 250%", h.every(t => t.crit === true && near(t.breakdown.crit.cridMultiplier, 2.5) && near(t.breakdown.crit.cri, 1)), JSON.stringify(h[0].breakdown.crit));
  ok("panel restored after the action", near(k.prop("atk"), 3000) && near(k.prop("cri"), 0.2) && near(k.prop("crid"), 1.5));
  k.addStatus(buff, k.id, 1, 99, [{ prop: "atk", value: 1, mode: "ADD_RATE" }], 1);
  const up = hitsOn(await act(b, k, "608_01", foes[0]), k, foes[0]);
  ok("a higher current value is not lowered", pct(up[0], 6000) === 121, String(pct(up[0], 6000)));
  k.dispel("t33n:buff");
  k.effects.push({ prop: "atk", value: -0.5, mode: "ADD_RATE", source: "t33n:down" });
  ok("ATK halved: the action still uses 4500", pct(hitsOn(await act(b, k, "608_01", foes[0]), k, foes[0])[0], 4500) === 121);
  for (let i = 0; i < 2; i++) await kill(b, foes[0], k);
  ok("1 blossom left: the records still count", M.blossoms(k) === 1 && pct(hitsOn(await act(b, k, "608_01", foes[0]), k, foes[0])[0], 4500) === 121);
}

sec("[5] Shields: replaced at the bearer's own turn start");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  const a = allies[1];
  await b.damage(foes[0], a, 200, "FIXED", 1, null);
  ok("absorbs damage", near(M.blessingOf(a), SHIELD - 200, 1) && a.hp === a.maxHp, String(M.blessingOf(a)));
  await act(b, a, "200_01", foes[0]);
  ok("a pseudo turn changes nothing", near(M.blessingOf(a), SHIELD - 200, 1));
  await b.runTurn(a, "NORMAL");
  ok("own turn: a new full one, not two", near(M.blessingOf(a), SHIELD));
  await act(b, foes[0], "203_01", foes[1], "NORMAL");
  ok("enemies get none", M.blessingOf(foes[0]) === 0);
  while (k.alive) await kill(b, foes[0], k);
  await b.runTurn(a, "NORMAL");
  ok("Iwanagahime defeated: removed, no new one", M.blessingOf(a) === 0);
}

sec("[6] 永恒回响: other allies +2% damage per shielded ally, 1 turn");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  setOrbs(b, k, 8);
  await act(b, k, "608_03", foes[1], "NORMAL");
  ok("3 shields: +6% on the others, none on Iwanagahime", allies.slice(1).every(a => near(a.prop("dmgDealtB"), 0.06)) && near(k.prop("dmgDealtB"), 0), String(allies[1].prop("dmgDealtB")));
  await act(b, allies[1], "200_01", foes[0], "NORMAL");
  ok("gone after the bearer's turn", near(allies[1].prop("dmgDealtB"), 0) && near(allies[2].prop("dmgDealtB"), 0.06));
  await b.damage(foes[0], allies[2], 1e5 * 0.05, "FIXED", 1, null);
  setOrbs(b, k, 8);
  await act(b, k, "608_03", foes[1]);
  ok("a broken shield does not count, recast does not add up", M.blessingOf(allies[2]) === 0 && near(allies[2].prop("dmgDealtB"), 0.04), String(allies[2].prop("dmgDealtB")));
}

sec("[7] Restore: stats, statuses and marks back to the battle start");
{
  const { b, k, foes, allies } = await match([unit(608, 40000), unit(200, 30000), unit(600, 30000)], FOES());
  const v = allies[2], def0 = v.prop("def"), n0 = v.statuses.map((s: any) => s.def.id + "x" + s.stacks).sort().join();
  await act(b, foes[0], "203_01", allies[1], "NORMAL");   // the first turn: records are taken before it
  const stun = StatusBook.get("stun")!;
  v.addStatus(stun, foes[0].id, 1, 9, [{ prop: "def", value: -100, mode: "FIXED" }], 1);
  v.addModifier({ prop: "atk", value: 500, mode: "FIXED", source: "t33n:stack" });
  v.statuses.find((s: any) => s.def.id === "bet:6003_1").stacks = 1;
  v.hp = 10000;
  await act(b, k, "608_02", v);
  ok("control, stat changes gone; own marks back", v.statuses.map((s: any) => s.def.id + "x" + s.stacks).sort().join() === n0 && near(v.prop("def"), def0) && near(v.prop("atk"), 3000),
    v.statuses.map((s: any) => s.def.id + "x" + s.stacks).join() + " / " + n0);
  ok("current HP is kept", v.hp === 10000);
  foes[1].addStatus(stun, k.id, 1, 9, [], 1);
  await act(b, k, "608_02", foes[1]);
  ok("an enemy can be restored", !foes[1].hasStatus("stun"));
  await kill(b, foes[0], k);
  await act(b, k, "608_02", k);
  ok("not on itself", M.blossoms(k) === 3);
}

sec("[8] Seal, unique effect, one per side");
{
  const seal = markDef({ id: "t33n:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  const { b, k, foes } = await match(RED(), FOES());
  k.addStatus(seal, foes[1].id, 1, 99, [], 1);
  await kill(b, foes[0], k);
  ok("a passive seal does not stop an active skill's rule", k.alive && M.blossoms(k) === 3);

  const two = await match([unit(608, 40000), unit(608, 40000), unit(203, 30000)], FOES());
  const [a1, a2] = two.allies;
  ok("second copy: no blossoms, one shield each", M.blossoms(a1) === 4 && M.blossoms(a2) === 0 && two.allies.every(a => near(M.blessingOf(a), SHIELD)));
  await kill(two.b, two.foes[0], a2);
  ok("second copy falls at once and can be revived", a2.dead && await two.b.revive(a2, 1000) === true);

  const mir = await match(RED(), [unit(608, 40000, { atk: 1000 }), unit(203, 30000), unit(205, 30000)]);
  const e = mir.foes[0];
  await kill(mir.b, mir.k, e);
  ok("mirror: separate blossoms and shields", M.blossoms(e) === 3 && M.blossoms(mir.k) === 4 && near(M.blessingOf(mir.foes[1]), 240) && near(M.blessingOf(mir.allies[1]), SHIELD));
  await act(mir.b, mir.k, "608_02", e);
  ok("the other Iwanagahime cannot be restored", M.blossoms(e) === 3);
}

sec("[9] AI and full battle");
{
  const own1 = (b: any, k: any, from = 0) => (b.trace as any[]).slice(from).filter(x => x.t === "AI_DECISION" && x.actor === k.id);
  const { b, k, foes } = await match(RED(), FOES());
  const turn = async (orbs: number) => { setOrbs(b, k, orbs); const m = b.trace.length; await b.runTurn(k, "NORMAL"); return { d: own1(b, k, m)[0], tr: b.trace.slice(m) as any[] }; };
  const a = await turn(3);
  ok("3 onibi => 永恒回响 on the highest current HP", a.d?.chosen === "永恒回响" && a.tr.find(t => t.t === "AI_TARGET")?.chosen === foes[1].id, JSON.stringify(a.tr.find(t => t.t === "AI_TARGET") ?? {}).slice(0, 200));
  foes[1].hp = 1000;
  ok("current HP counts, not max HP", (await turn(3)).tr.find(t => t.t === "AI_TARGET")?.chosen === foes[2].id);
  ok("onibi-short => 叩岩", (await turn(0)).d?.chosen === "叩岩");

  const doll = await match([unit(608, 40000), unit(228, 30000), unit(203, 30000)], FOES());
  const d = USHI.summonDoll(doll.b, doll.allies[1], doll.foes[0]);
  ok("straw doll rule kept", aiRuleTarget(doll.k, sk(doll.k, "608_03").ir, doll.b.enemiesOf(0))?.target === d);

  const full = await match([unit(608, 40000, { spd: 130 }), unit(200, 30000), unit(203, 30000)], [unit(215, 30000), unit(203, 30000), unit(205, 30000)], 3, false);
  await full.b.run();
  const tr = full.b.trace as any[];
  ok("battle finishes", full.b.winner !== undefined && full.b.winner !== null, String(full.b.winner));
  const names = [...new Set(own1(full.b, full.k).map(x => x.chosen))];
  ok("Restore is never chosen", names.includes("永恒回响") && !names.includes("磐长纪"), names.join());
  ok("no compiled status applied", !tr.some(x => x.t === "STATUS_APPLY" && ["6082_1", "6083_1"].includes(x.status)));
}

sec("[10] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.handlers.some((h: any) => String(h.id).startsWith("betting:608:")));
  ok("BASE: the kernel's fatal-damage rule stays", b.bus.handlers.some((h: any) => String(h.id).startsWith("lethalConsume:")));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "608_03").ir) === null && await M.KIT.afterCast!(b, k, sk(k, "608_02").ir, undefined) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-33n: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
