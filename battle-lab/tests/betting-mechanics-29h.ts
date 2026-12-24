// tests/betting-mechanics-29h.ts — pool kit 化鲸 324 Bakekujira (betting-bakekujira324.ts), MAX (betting) mode:
//   wiring + IR patches, 先机 armors, Tooth Armor whale (15% max HP / ATK cap / 3 triggers / counters / control), +20% bar,
//   Body Armor (crit -50%, 3 crits, pre-turn heal), casts, Water Assault heal + Challenge, KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-29h.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { DamageType } = await import(R + "kernel/types.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { gainOrbs, drainOrbs, stacksOn } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const K = await import(R + "compile/betting-bakekujira324.ts");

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
// Allies: 203 (ATK 5000, the highest), 202 (ATK 3000). Plain foes: 203, 205, 202.
const RED = () => [unit(324, 20000, { atk: 4000 }), unit(203, 30000, { atk: 5000 }), unit(202, 30000)];
const FOES = (hp = 900000, extra: any = {}) => [weak(203, hp, extra), weak(205, hp, extra), weak(202, hp, extra)];
async function match(red: any[] = RED(), blue: any[] = FOES(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t29h" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = K.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const allies = b.teams[0].members as any[];
  return { b, k: allies.find((e: any) => K.isBakekujira(e)), installed, foes: b.teams[1].members as any[], allies };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => { await b.runPseudoTurn(e, type, { skill: sk(e, id), target }); await b.drainEvents(); };
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;
const tooth = (e: any) => stacksOn(e, K.TOOTH_ID), body = (e: any) => stacksOn(e, K.BODY_ID);
const whales = (tr: any[], src: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.type === DamageType.TRUE && t.src === src);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const clear = (e: any) => { for (const s of [...e.statuses]) if ([K.TOOTH_ID, K.BODY_ID].includes(s.def.id)) e.expireStatus(s); };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(K.KIT));
  ok("coverage declares all three skills", ["324_01", "324_02", "324_03"].every(id => bettingKitSkillOf(id)?.module === "betting-bakekujira324.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(324) === "betting-bakekujira324.ts");
  const { b, k, installed } = await match();
  const n = b.bus.handlers.length;
  ok("installed once, idempotent", installed.length === 1 && K.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("IR: 324_02 no damage, cost 2", sk(k, "324_02").ir.damage.length === 0 && sk(k, "324_02").ir.orb.cost === 2);
  ok("IR: 324_03 no compiled heal, cost 2", sk(k, "324_03").ir.heal.length === 0 && sk(k, "324_03").ir.orb.cost === 2);
}

sec("[1] 先机");
{
  const { k, allies } = await match();
  ok("she and the highest-ATK ally (203) get both armors, 3 triggers", [k, allies[1]].every((e: any) => tooth(e) === 3 && body(e) === 3));
  ok("the other ally gets nothing", tooth(allies[2]) === 0 && body(allies[2]) === 0);
}

sec("[2] Tooth Armor: whale, triggers, bar");
{
  const { b, foes, allies } = await match();
  const a = allies[1];
  const atk = a.prop("atk");
  ok("pure: 15% of max HP below the cap, 100% ATK above it", near(K.whaleDamage(a, { maxHp: 10000 } as any), 1500) && near(K.whaleDamage(a, { maxHp: 1e9 } as any), atk));
  for (let i = 1; i <= 3; i++) {
    setPos(b, a, 0);
    const mk = b.trace.length;
    await act(b, a, "203_01", foes[0], "NORMAL");
    const w = whales(b.trace.slice(mk), a.id);
    ok(`turn ${i}: every enemy hit once for the capped ATK, ${3 - i} triggers left`, w.length === 3 && w.every((t: any) => near(t.applied, atk, 1)) && tooth(a) === 3 - i, JSON.stringify(w.map((t: any) => t.applied)));
    ok(`turn ${i}: +20% bar once (both armors)`, near(pos(b, a), GOAL * 0.2), String(pos(b, a) / GOAL));
  }
  const mk = b.trace.length;
  await act(b, a, "203_01", foes[0], "NORMAL");
  ok("turn 4: no whale", whales(b.trace.slice(mk), a.id).length === 0);
  clear(a);
  setPos(b, a, 0);
  await act(b, a, "203_01", foes[0], "NORMAL");
  ok("no armor: no bar", near(pos(b, a), 0));
}
{
  const { b, foes, allies } = await match(RED(), FOES(5000));
  const mk = b.trace.length;
  await act(b, allies[1], "203_01", foes[0], "NORMAL");
  const w = whales(b.trace.slice(mk), allies[1].id).filter((t: any) => t.dst === foes[1].id);
  ok("small enemy: 15% of its max HP", w.length === 1 && near(w[0].applied, foes[1].maxHp * 0.15, 1), JSON.stringify([w[0]?.applied, foes[1].maxHp * 0.15]));
}
{
  const { b, foes, allies } = await match();
  const a = allies[1];
  let mk = b.trace.length;
  await act(b, a, "203_01", foes[0]);
  ok("assist (pseudo turn): no whale, no trigger", whales(b.trace.slice(mk), a.id).length === 0 && tooth(a) === 3);
  mk = b.trace.length;
  await b.counterAttack(a, foes[0].id);
  ok("counterattack: whale fires", whales(b.trace.slice(mk), a.id).length === 3 && tooth(a) === 2);
  a.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 2, [], 1);
  mk = b.trace.length;
  await act(b, a, "203_01", foes[0], "NORMAL");
  const tr = b.trace.slice(mk);
  ok("controlled bearer: whale still fires at its turn end", tr.some((t: any) => t.t === "ACTION_PREVENTED") && whales(tr, a.id).length === 3 && tooth(a) === 1);
}

sec("[3] Body Armor");
{
  const { b, k, foes, allies } = await match(RED(), FOES(900000, { atk: 3000 }));
  const a = allies[1], hitter = foes[0];
  const hit = async () => { const h = a.hp; await b.damage(hitter, a, 1000, DamageType.NORMAL, 1, null); return h - a.hp; };
  const plain = await hit();
  ok("non-crit: untouched, no trigger", plain > 0 && body(a) === 3);
  hitter.base.cri = 1000;
  const isCrit = hitter.prop("cri") >= 1, mult = hitter.prop("crid");
  const crits = [await hit(), await hit(), await hit()];
  ok("3 crits at -50%", isCrit && crits.every(c => near(c, plain * mult * 0.5, 0.01)), JSON.stringify({ crits, plain, mult }));
  ok("gone after 3 crits, 4th crit is full", body(a) === 0 && near(await hit(), plain * mult, 0.01));
  k.hp = 1000;
  await act(b, k, "324_01", foes[1]);
  k.hp = 1000;
  await b.runPseudoTurn(k, "NORMAL", { skill: sk(k, "324_02"), target: a });
  const heal = b.trace.filter((t: any) => t.t === "HEAL" && t.dst === k.id).at(-1);
  ok("before her turn: healed 10% of her max HP", near(k.hp, 1000 + k.maxHp * 0.1, 1) && !!heal, JSON.stringify([k.hp, k.maxHp]));
}

sec("[4] Casts");
{
  const { b, k, foes, allies } = await match();
  for (const e of allies) clear(e);
  setOrbs(b, k, 8);
  await act(b, k, "324_02", allies[1]);
  ok("齿甲: she + target, 3 triggers, 2 onibi", tooth(k) === 3 && tooth(allies[1]) === 3 && tooth(allies[2]) === 0 && b.teams[0].orbs.current === 6);
  await act(b, k, "324_02", allies[2]);
  ok("given to another ally: the old bearer loses it", tooth(k) === 3 && tooth(allies[1]) === 0 && tooth(allies[2]) === 3);
  for (const e of allies) e.hp = 5000;
  await act(b, k, "324_03", allies[1]);
  ok("体甲: she + target; every ally healed 10% of her max HP", body(k) === 3 && body(allies[1]) === 3 && body(allies[2]) === 0
    && allies.every((e: any) => near(e.hp, 5000 + k.maxHp * 0.1, 1)), JSON.stringify(allies.map((e: any) => e.hp)));
  for (const e of allies) clear(e);
  setOrbs(b, k, 1);
  await act(b, k, "324_02", allies[1]);
  ok("onibi short: basic instead, no armor", allies.every((e: any) => tooth(e) === 0) && b.teams[0].orbs.current === 1);
  setOrbs(b, k, 8);
  const mk = b.trace.length;
  await act(b, k, "324_02", allies[1], "NORMAL");
  ok("cast in her own turn: her whale fires at that turn's end", whales(b.trace.slice(mk), k.id).length === 3 && tooth(k) === 2 && tooth(allies[1]) === 3);
  void foes;
}

sec("[5] Water Assault");
{
  const { b, k, foes, allies } = await match();
  for (const e of allies) e.hp = 5000;
  const h0 = foes[0].hp, mk = b.trace.length;
  await act(b, k, "324_01", foes[0]);
  const tr = b.trace.slice(mk);
  const own = tr.find((t: any) => t.t === "DAMAGE" && t.src === k.id);
  const want = k.prop("atk") * 1.05 * 300 / (300 + foes[0].prop("def"));
  ok("105% ATK", near(own.applied, want, 0.01), JSON.stringify([own.applied, want]));
  ok("Body Armor bearers healed for the damage, the other ally not", near(k.hp, 5000 + want, 0.01) && near(allies[1].hp, 5000 + want, 0.01) && allies[2].hp === 5000);
  const ch = tr.filter((t: any) => t.t === "CHALLENGE");
  ok("Challenges the other Tooth Armor bearer on the same target", ch.length === 1 && ch[0].actor === allies[1].id && tr.some((t: any) => t.t === "DAMAGE" && t.src === allies[1].id && t.dst === foes[0].id) && foes[0].hp < h0 - want);
  clear(allies[1]);
  const mk2 = b.trace.length;
  await act(b, k, "324_01", foes[0]);
  const tr2 = b.trace.slice(mk2);
  ok("only she has it: Challenges herself once", tr2.filter((t: any) => t.t === "CHALLENGE" && t.actor === k.id).length === 1 && tr2.filter((t: any) => t.t === "DAMAGE" && t.src === k.id).length === 2);
  clear(k);
  const mk3 = b.trace.length;
  await act(b, k, "324_01", foes[0]);
  ok("nobody has it: no Challenge", !b.trace.slice(mk3).some((t: any) => t.t === "CHALLENGE"));
}

sec("[6] AI (KB rows)");
{
  const { b, k, foes, allies } = await match();
  const costOf = (s: any) => Number(s?.ir?.orb?.cost ?? 0);
  const pick = () => K.KIT.ruleSkill!(b, k, costOf)!.skill;
  setOrbs(b, k, 4);
  ok("Tooth Armor up => basic", pick().ir.id === "324_01");
  allies[2].hp = allies[2].maxHp * 0.39;
  ok("an ally below 40% => 体甲, on the lowest HP ratio", pick().ir.id === "324_03" && sk(k, "324_03").pickTarget(b, k, foes).id === allies[2].id);
  for (const e of allies) clear(e);
  ok("below 40% goes before the missing Tooth Armor", pick().ir.id === "324_03");
  allies[2].hp = allies[2].maxHp;
  ok("no Tooth Armor => 齿甲, on the highest ATK", pick().ir.id === "324_02" && sk(k, "324_02").pickTarget(b, k, foes).id === allies[1].id);
  allies[2].base.atk = 9000;
  ok("齿甲 target follows ATK, not the team order", sk(k, "324_02").pickTarget(b, k, foes).id === allies[2].id);
  setOrbs(b, k, 1);
  ok("1 onibi => basic", pick().ir.id === "324_01");
}

sec("[7] Full battle");
{
  const { b, k } = await match([unit(324, 20000, { atk: 4000, spd: 130 }), unit(203, 20000), unit(202, 20000)], [unit(203, 60000, { atk: 4000 }), unit(205, 60000), unit(202, 60000, { atk: 4000 })], 3, false);
  await b.run();
  const dec = b.trace.filter((x: any) => x.t === "AI_DECISION" && x.actor === k.id);
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("AI rows hand-written; all three skills chosen", ["水袭", "齿甲", "体甲"].every(n => dec.some((x: any) => x.chosen === n)) && dec.some((x: any) => String(x.rule ?? x.reason ?? "").includes("化鲸")), [...new Set(dec.map((x: any) => x.chosen))].join(","));
  ok("KB target rules applied", b.trace.some((x: any) => x.t === "AI_TARGET" && x.actor === k.id && x.pool === "ALLY" && x.applied));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:324:turn-end") && tooth(k) === 0);
  ok("BASE: hooks inert", K.KIT.damageHook!(sk(k, "324_01").ir) === null && K.KIT.ruleSkill!(b, k, () => 0) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-29h: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
