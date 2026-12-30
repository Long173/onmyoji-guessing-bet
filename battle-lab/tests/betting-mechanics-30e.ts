// tests/betting-mechanics-30e.ts — pool kit 骁浪荒川之主 334 Waverider Lord Arakawa (betting-waverider-arakawa334.ts), MAX mode:
//   wiring + IR patches, Sea Wrath / 3-stack state, allies' damage reduction, big-hit passive, skill 3 (Isolated, stack
//   loss), death (no revive, heal, permanent reduction, spirit), waves, hand-written KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30e.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType, EV } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-waverider-arakawa334.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
const RED = (extra: any = {}) => [unit(334, 60000, extra), unit(202, 30000), unit(203, 30000)];
const FOES = () => [weak(203, 900000), weak(205, 800000), weak(202, 700000)];
async function match(red: any[], blue: any[], seed = 1, startup = true, traceLevel = "FULL") {
  const A = await assembleGuessingMatch({ _meta: { title: "t30e" }, red, blue } as any, { seed, traceLevel } as any);
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const a = b.teams[0].members.find((e: any) => M.isArakawa334(e));
  return { b, a, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target }); await b.drainEvents(); };
const near = (x: number, y: number, eps = 1e-6) => Math.abs(x - y) < eps;
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const has = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const control = (id: string) => markDef({ id, name: id, category: StatusCategory.DEBUFF_STATE, preventsSkill: true, dispellable: true, removable: true, desc: id, durationPolicy: "TARGET_TURN" } as any, StatusBook);
const DEF_MUL = 300 / 700;

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares the 3 skills", ["334_01", "334_02", "334_03"].every(id => bettingKitSkillOf(id)?.module === "betting-waverider-arakawa334.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(334) === "betting-waverider-arakawa334.ts");
  const { b, a, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === a.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  const r = sk(a, "334_02").ir;
  ok("IR 334_02: no compiled pull / dispel", r.timeline.length === 0 && r.purge.length === 0);
  ok("IR ratios 125 / 335, cost 3", sk(a, "334_01").ir.damage[0].ratioMax === 125 && sk(a, "334_03").ir.damage[0].ratioMax === 335 && sk(a, "334_03").ir.orb.cost === 3);
}

sec("[1] River Wrath cast: Sea Wrath, 3-stack state, damage reduction");
{
  ok("pure: DR 3000 => 20%, 299 => 10%, 20000 => 40%", near(M.damageCut(3000), 0.2) && near(M.damageCut(299), 0.1) && near(M.damageCut(20000), 0.4));
  const { b, a, allies, foes } = await match(RED(), FOES());
  setPos(b, a, 1000);
  await cast(b, a, "334_02", foes[0]);
  ok("1 stack: +20% damage, +30 SPD", M.wrathOf(a) === 1 && near(a.prop("dmgDealtB"), 0.2) && near(a.speed, 130), a.prop("dmgDealtB") + " " + a.speed);
  ok("no bar change from the cast", near(pos(b, a), 1000), String(pos(b, a)));
  ok("every ally -20% damage taken, no compiled extras", allies.every(m => near(m.prop("dmgTakenD"), -0.2)), allies.map(m => m.prop("dmgTakenD")).join());
  ok("no compiled mark left", !a.statuses.some((s: any) => ["3341_1", "3342_1"].includes(s.def.id)));
  await cast(b, a, "334_02", foes[0]); await cast(b, a, "334_02", foes[0]); await cast(b, a, "334_02", foes[0]);
  ok("cap 3: +60% +40% damage, +90 SPD, -20% DEF", M.wrathOf(a) === 3 && near(a.prop("dmgDealtB"), 1) && near(a.speed, 190) && near(a.prop("def"), 320),
    [a.prop("dmgDealtB"), a.speed, a.prop("def")].join());
  ok("reduction does not add up", near(allies[1].prop("dmgTakenD"), -0.2));
  // sustained: ally turns do not count it down, his own do
  await b.runTurn(allies[1], "NORMAL");
  ok("an ally's turn does not count", !!has(allies[1], M.DR_ID));
  a.addStatus(control("t30e:stun"), foes[0].id, 1, 9, [], 1);
  a.statuses.find((s: any) => s.def.id === "t30e:stun").def.preventsAction = true;
  await b.runTurn(a, "NORMAL");
  ok("gone after his turn", !has(allies[1], M.DR_ID) && !has(a, M.DR_ID));
}
{
  const { b, a, allies } = await match(RED(), FOES());
  setOrbs(b, a, 0);
  await b.runTurn(a, "NORMAL");   // AI: River Wrath
  ok("AI casts River Wrath in his own turn; reduction lasts through his next turn", M.wrathOf(a) === 1 && has(allies[1], M.DR_ID)?.remaining === 1, String(has(allies[1], M.DR_ID)?.remaining));
}

sec("[2] Big hit on an ally");
{
  const { b, a, allies, foes } = await match(RED(), FOES());
  const hit = async (v: any, share: number) => { v.hp = v.maxHp; await b.damage(foes[0], v, v.maxHp * share, DamageType.FIXED); };
  a.addStatus(control("t30e:c1"), foes[0].id, 1, 9, [], 1); a.addStatus(control("t30e:c2"), foes[0].id, 1, 9, [], 1);
  setPos(b, a, 1000); b.turn = 1;
  await hit(allies[1], 0.3);
  ok("exactly 30%: nothing", near(pos(b, a), 1000));
  await hit(allies[1], 0.31);
  ok("31%: he gains 50% bar and loses 1 control", near(pos(b, a), 1000 + GOAL / 2) && a.statuses.filter((s: any) => s.def.id.startsWith("t30e:c")).length === 1, String(pos(b, a)));
  setPos(b, a, 1000);
  await hit(allies[2], 0.5);
  ok("once per turn", near(pos(b, a), 1000));
  b.turn = 2;
  await hit(a, 0.5);
  ok("next turn, on himself: again", near(pos(b, a), 1000 + GOAL / 2) && !a.statuses.some((s: any) => s.def.id.startsWith("t30e:c")));
  b.turn = 3; setPos(b, a, 1000);
  await b.damage(a, foes[1], foes[1].maxHp * 0.5, DamageType.FIXED);
  ok("an enemy hit: nothing", near(pos(b, a), 1000));
  a.addStatus(markDef({ id: "t30e:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "seal" } as any, StatusBook), foes[0].id, 1, 9, [], 1);
  await hit(allies[1], 0.5);
  ok("sealed by passive suppression", near(pos(b, a), 1000));
}

sec("[3] Skill 3");
{
  const { b, a, allies, foes } = await match(RED(), FOES());
  M.setWrath(b, a, 3, "test"); setOrbs(b, a, 8);
  const shared: any[] = [];
  b.bus.register({ id: "t30e:share", ownerId: 0, code: EV.BEFORE_DAMAGE, range: "ALL", priority: 0, passive: false, fn: async (c: any) => { if (c.input.source.id === a.id) shared.push(c.result.canBeShared); } });
  let hp = foes[0].hp;
  await cast(b, a, "334_03", foes[0]);
  ok("335% x (1 + 60% + 40%)", near(hp - foes[0].hp, 3000 * 3.35 * 2 * DEF_MUL, 0.01), String(hp - foes[0].hp));
  ok("Isolated: cannot be shared", shared.length === 1 && shared[0] === false, JSON.stringify(shared));
  ok("3 onibi, no kill => 3 stacks kept; reduction on allies", b.teams[0].orbs.current === 5 && M.wrathOf(a) === 3 && near(allies[1].prop("dmgTakenD"), -0.2));
  shared.length = 0;
  await cast(b, a, "334_01", foes[1]);
  ok("basic is not Isolated", shared[0] === true);
  foes[0].hp = 10;
  await cast(b, a, "334_03", foes[0]);
  ok("kill: -1 stack, 3-stack state gone", foes[0].dead && M.wrathOf(a) === 2 && !has(a, M.FULL_ID) && near(a.prop("dmgDealtB"), 0.4) && near(a.prop("def"), 400));
  setOrbs(b, a, 0); foes[1].hp = 10;
  for (const m of allies) for (const s of [...m.statuses]) if (s.def.id === M.DR_ID) m.expireStatus(s);
  await cast(b, a, "334_03", foes[1]);
  ok("onibi short: basic kills, no stack loss, no reduction", foes[1].dead && M.wrathOf(a) === 2 && !has(allies[1], M.DR_ID));
}

sec("[4] Death, spirit and waves");
{
  ok("pure wave: 22%, x1.2 capped at 5, 120% cap", near(M.waveBase(9000, 3000, 0), 1980) && near(M.waveBase(9000, 3000, 1), 2376)
    && near(M.waveBase(3000, 99999, 9), 3000 * 0.22 * 1.2 ** 5) && near(M.waveBase(90000, 3000, 0), 3600));
  const { b, a, allies, foes } = await match(RED(), FOES());
  await cast(b, a, "334_02", foes[0]); await cast(b, a, "334_02", foes[0]);
  allies[1].hp = 1000;
  await b.damage(foes[0], a, a.maxHp * 2, DamageType.FIXED);
  const s = M.spiritOf(b, a);
  ok("he is dead, spirit on the bar", a.dead && !!s && b.timeline.has(s.id) && !b.timeline.has(a.id));
  ok("allies healed 125% ATK", near(allies[1].hp, 1000 + 3750, 1), String(allies[1].hp));
  ok("reduction permanent, not doubled", near(allies[1].prop("dmgTakenD"), -0.2) && !!has(allies[1], M.AURA_ID) && !has(allies[1], M.DR_ID));
  ok("cannot be revived", (await b.revive(a, 100)) === false && a.dead);
  ok("spirit: SPD 100 + 60, 2 Sea Wrath, untargetable, no victory count, no slot",
    near(s.speed, 160) && M.wrathOf(s) === 2 && !b.enemiesOf(1).includes(s) && !s.caps.countsForVictory && !s.caps.occupiesSummonSlot);
  const hps = foes.map(f => f.hp);
  await b.runTurn(s, "NORMAL");
  ok("wave 1: 22% of 9000 on every enemy, x1.4", foes.every((f, i) => near(hps[i] - f.hp, 1980 * 1.4 * DEF_MUL, 0.01)), String(hps[0] - foes[0].hp));
  const hp2 = foes[0].hp;
  await b.runTurn(s, "NORMAL");
  ok("wave 2: x1.2", near(hp2 - foes[0].hp, 2376 * 1.4 * DEF_MUL, 0.01), String(hp2 - foes[0].hp));
  const hp3 = foes[0].hp;
  await b.damage(allies[1], allies[1], 1e9, DamageType.FIXED);
  await b.runTurn(s, "NORMAL");
  ok("wave 3: a dead ally no longer counts", near(hp3 - foes[0].hp, 6000 * 0.22 * 1.44 * 1.4 * DEF_MUL, 0.01), String(hp3 - foes[0].hp));
  await b.damage(allies[1], allies[2], 1e9, DamageType.FIXED);
  ok("only the spirit left = defeat", b.checkVictory() && b.winner === 1);
}
{
  const { b, a, foes } = await match(RED(), FOES());
  a.addStatus(markDef({ id: "t30e:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "seal" } as any, StatusBook), foes[0].id, 1, 9, [], 1);
  await b.damage(foes[0], a, a.maxHp * 2, DamageType.FIXED);
  ok("sealed at death: no spirit, can be revived", a.dead && !M.spiritOf(b, a) && !a.reviveBlocked);
}

sec("[5] Full battles, KB AI");
{
  const { b, a } = await match([unit(334, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)], [unit(203, 90000), unit(205, 90000), unit(202, 90000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== null, String(b.winner));
  const dec = tr.filter(x => x.t === "AI_DECISION" && x.actor === a.id).map(x => x.chosen);
  ok("AI: River Wrath x3 first, skill 3 only after", dec.slice(0, 3).every(x => x === "川怒") && dec[3] !== "川怒" && dec.includes("骁浪海作斩"), dec.slice(0, 8).join());
  const seen = new Set(tr.filter(x => x.t === "AI_TARGET" && x.actor === a.id).map(x => x.skill + ":" + x.rule));
  ok("basic at 3 stacks when onibi is short", !dec.includes("川息") || tr.some(x => x.t === "AI_DECISION" && x.actor === a.id && String(x.rule ?? x.reason).includes("鬼火不足")));
  ok("KB target rule on skill 3", [...seen].some(x => x.startsWith("骁浪海作斩") && x.includes("20%")), [...seen].join(" | "));
}
{
  const { b, a } = await match([unit(334, 3000), unit(202, 60000), unit(203, 60000)], [unit(203, 90000), unit(205, 90000), unit(202, 90000)], 5, false);
  a.hp = 1;
  await b.run();
  const waves = (b.trace as any[]).filter(x => x.t === "SUBCAST" && x.skill === "海浪振动");
  ok("he falls, the spirit waves until the end", a.dead && waves.length > 1 && b.winner !== null, waves.length + " waves, winner " + b.winner);
  const quiet = await match([unit(334, 3000), unit(202, 60000), unit(203, 60000)], [unit(203, 90000), unit(205, 90000), unit(202, 90000)], 5, false, "NONE");
  quiet.a.hp = 1;
  await quiet.b.run();
  ok("same result without a trace", quiet.b.winner === b.winner && quiet.b.turn === b.turn, quiet.b.turn + "/" + b.turn);
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, a, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:334:death") && !b.bus.hasHandler("betting:334:big-hit:" + a.id));
  ok("BASE: AI rule inert", M.KIT.ruleSkill!(b, a, () => 0) === null);
  ok("BASE: afterCast inert", (await M.KIT.afterCast!(b, a, sk(a, "334_02").ir)) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30e: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
