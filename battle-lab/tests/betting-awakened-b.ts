// tests/betting-awakened-b.ts — awakened lines missing from the local KB, added to existing kits, MAX (betting) mode:
//   Kaguya 280 (Upper Hand: free illusion), Enmusubi 347 (Anger stacks: 5 failures => guaranteed bond),
//   Mishige 370 (Upper Hand: 7 food stacks), Hakuzosu 316 (takes the damage of the lowest-HP% ally); BASE: nothing.
// Run: node battle-lab/tests/betting-awakened-b.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { PERSIST } = await import(R + "compile/betting-shared.ts");
const { foodStacks, bettingPreferredSkill, bettingGate, FOOD_UPPER_HAND } = await import(R + "compile/betting-mechanics.ts");
const KA = await import(R + "compile/betting-kaguya.ts");
const EN = await import(R + "compile/betting-enmusubi347.ts");
const HA = await import(R + "compile/betting-hakuzosu316.ts");
const KI = await import(R + "compile/betting-kinnara.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "awakened-b" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  if (startup) await b.runStartup();
  const team = b.teams[0].members as any[];
  return { b, me: team[0], team, foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const dispatch = async (b: any, code: string, a: any, type = "NORMAL") => {
  await b.bus.dispatch(code, { battle: b, actor: a, type }, a.id, a.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const FOES = () => [unit(243, 40000), unit(201, 40000), unit(210, 40000)];

sec("[1] Kaguya 280: Upper Hand casts the Dragon's Jewel illusion");
{
  const { b, me: k, team } = await match([unit(280, 40000), unit(237, 40000), unit(262, 40000)], FOES());
  const tr = b.trace as any[];
  ok("illusion up at battle start, 2 of her turns", !!KA.kaguyaIllusion(b, 0) && KA.kaguyaTurnsLeft(b, 0) === 2, String(KA.kaguyaTurnsLeft(b, 0)));
  ok("opened exactly once, by the Upper Hand", tr.filter(t => t.t === "FIELD_ENTER").length === 1 && tr.some(t => t.t === "SUBCAST" && t.actor === k.id && t.ref === "280_03"));
  ok("free: no onibi paid", !tr.some(t => /ORB_PAY|ORB_COST/.test(t.t) && (t.actor === k.id || t.team === 0)));
  ok("allies +25% DEF, +20% effect RES", near(team[1].prop("def"), 500) && near(team[1].prop("efr") - (team[1].base.efr ?? 0), 0.2), team[1].prop("def") + " / " + team[1].prop("efr"));
  ok("AI: 2 turns left => normal attack", KA.kaguyaRuleSkill(b, k, () => 1)?.skill?.ir?.id === "280_01");
  b.turn = 1;
  await dispatch(b, EV.TURN_END, team[1]);
  ok("an ally turn does not count", KA.kaguyaTurnsLeft(b, 0) === 2);
  await dispatch(b, EV.TURN_END, k);
  ok("her first turn counts (no casting turn)", KA.kaguyaTurnsLeft(b, 0) === 1);
  b.teams[0].orbs.orb = 4;
  ok("AI: 1 turn left => Dragon's Jewel again", KA.kaguyaRuleSkill(b, k, () => 1)?.skill?.ir?.id === "280_03");
  b.turn = 2;
  await dispatch(b, EV.TURN_END, k);
  ok("closed after her second turn, auras gone", !KA.kaguyaIllusion(b, 0) && near(team[1].prop("def"), 400));
}
{
  const { b } = await match([unit(237, 40000), unit(262, 40000)], FOES());
  ok("no Kaguya: no illusion", !KA.kaguyaIllusion(b, 0) && !(b.fields ?? []).length);
}

sec("[2] Enmusubi 347: Anger stacks");
{
  const { b, me: e, team } = await match([unit(347, 40000), unit(237, 40000), unit(262, 40000)], FOES());
  const orbs = b.teams[0].orbs;
  // Forces the next bond roll; counts the rolls drawn.
  let next = 0, rolls = 0;
  const int0 = b.rng.int.bind(b.rng);
  b.rng.int = (lo: number, hi: number) => { if (lo === 0 && hi === 3) { rolls++; int0(lo, hi); return next; } return int0(lo, hi); };
  const allyTurn = async (i: number, roll: number) => { next = roll; await dispatch(b, EV.TURN_START, team[1 + (i % 2)]); };
  await allyTurn(0, 0);
  ok("first bond of the battle: neither success nor failure", EN.angerOf(e) === 0 && EN.bondsOf(e) === 0);
  await allyTurn(1, 1);
  ok("failed bond: no Bond Renewed", !e.hasStatus(EN.RENEW_ID));
  ok("failed bond: 1 Anger", EN.angerOf(e) === 1);
  await allyTurn(0, 1);
  ok("natural success: +1 Bond, Anger kept", EN.bondsOf(e) === 1 && EN.angerOf(e) === 1);
  await dispatch(b, EV.TURN_START, b.teams[1].members[0]);
  ok("an enemy turn bestows nothing", EN.angerOf(e) === 1 && rolls === 3, String(rolls));
  for (let i = 0; i < 4; i++) await allyTurn(i, i % 2 === 0 ? 2 : 3);
  ok("5 failures: 5 Anger, still 1 Bond", EN.angerOf(e) === 5 && EN.bondsOf(e) === 1, EN.angerOf(e) + " / " + EN.bondsOf(e));
  orbs.orb = 2;
  const before = rolls, mark = b.trace.length;
  await allyTurn(0, 0);
  ok("next bond guaranteed (no roll): +1 Bond, +1 onibi", rolls === before && EN.bondsOf(e) === 2 && orbs.orb === 3, rolls - before + " / " + EN.bondsOf(e) + " / " + orbs.orb);
  ok("the 5 Anger are used up", EN.angerOf(e) === 0 && since(b, mark).some(t => t.t === "STACKS_CONSUMED" && t.status === EN.ANGER_ID && t.from === 5 && t.to === 0));
  await allyTurn(1, 0);
  ok("the bond after it is rolled again (fails here)", rolls === before + 1 && EN.bondsOf(e) === 2 && EN.angerOf(e) === 1);
}

sec("[3] Mishige 370: Upper Hand, 7 food stacks");
{
  const { b, me: m, team } = await match([unit(370, 40000), unit(237, 40000)], FOES());
  ok("7 food stacks at battle start, +70% ATK", FOOD_UPPER_HAND === 7 && foodStacks(m) === 7 && near(m.prop("atk"), 3000 * 1.7), foodStacks(m) + " / " + m.prop("atk"));
  ok("no 10-stack form at 7", !(b.trace as any[]).some(t => t.t === "SUBCAST" && t.actor === m.id));
  b.teams[0].orbs.orb = 4;
  ok("Big Appetite unlocked at once, not preferred by the AI (KB AI, duel note)", bettingGate(b, m, m.skills.find((x: any) => x.ir?.id === "370_03")) === null && !bettingPreferredSkill(b, m));
  await b.runStartup();
  ok("once per battle", foodStacks(m) === 7);
  await dispatch(b, EV.TURN_END, team[1]);
  ok("ally turn end still +1", foodStacks(m) === 8);
  ok("the ally gets none", foodStacks(team[1]) === 0);
}

sec("[4] Hakuzosu 316: takes the damage of the lowest-HP% ally");
const HAKU3 = () => [unit(316, 40000), unit(237, 40000), unit(262, 40000)];
async function hit(b: any, src: any, dst: any, base: number, type = DamageType.FIXED) {
  const mark = b.trace.length;
  await dealDamage(b, { source: src, target: dst, base, rate: 1, type });
  await b.drainEvents();
  return since(b, mark);
}
async function covered(hpRatio = 0.5) {
  const x = await match(HAKU3(), FOES());
  x.team[1].hp = x.team[1].maxHp * hpRatio;
  await dispatch(x.b, EV.TURN_START, x.foes[0]);
  return x;
}
{
  const { b, me: h, team, foes } = await covered();
  const [, a, c] = team;
  ok("enemy turn start: lowest-HP% ally selected", HA.coveredBy(h) === a.id);
  let ha = a.hp, hh = h.hp, hc = c.hp;
  await hit(b, foes[0], a, 1000);
  ok("he takes 100% of the damage, the ally none", near(a.hp, ha) && near(hh - h.hp, 1000), (ha - a.hp) + " / " + (hh - h.hp));
  hh = h.hp;
  await hit(b, foes[1], c, 1000);
  ok("another ally is not covered", near(hc - c.hp, 1000) && near(h.hp, hh));
  ha = a.hp; hh = h.hp;
  await hit(b, foes[0], a, 1000, DamageType.INDIRECT);
  ok("indirect damage too: amount computed on the ally", near(a.hp, ha) && near(hh - h.hp, 1000 * 300 / 700, 1), String(hh - h.hp));
  // barrier: the ally's cut applies once, he does not cut it again
  HA.openBarrier(b, h);
  hh = h.hp;
  await hit(b, foes[0], a, 1400, DamageType.NORMAL);
  ok("with the barrier: 1400 x 300/700 x 50% = 300 on him", near(a.hp, ha) && near(hh - h.hp, 300, 1), String(hh - h.hp));
  // re-selection every turn
  c.hp = c.maxHp * 0.2;
  ok("no re-selection inside the turn", HA.coveredBy(h) === a.id);
  await dispatch(b, EV.TURN_START, team[2]);
  ok("allied turn start: re-selected", HA.coveredBy(h) === c.id);
  h.hp = h.maxHp * 0.1;
  await dispatch(b, EV.TURN_START, foes[1]);
  hc = c.hp;
  await hit(b, foes[0], c, 1000);
  ok("himself lowest: still covers the lowest other ally", HA.coveredBy(h) === c.id && near(hc - c.hp, 0));
}
{
  const { b, me: h, team: [, a], foes } = await covered();
  h.addStatus(StatusBook.get("stun")!, foes[0].id, 1, 3, [], null);
  let ha = a.hp;
  await hit(b, foes[0], a, 1000);
  ok("unable to act: not covered", near(ha - a.hp, 1000));
  for (const st of [...h.statuses]) if (st.def.id === "stun") h.expireStatus(st);
  await hit(b, foes[0], a, 1000);
  ok("able to act again: covered", near(ha - a.hp, 1000));
  a.addStatus(StatusBook.get(KI.ISOLATE_ID) ?? { ...StatusBook.get("stun")!, id: "t_isolate", name: "孤立", preventsAction: false }, foes[0].id, 1, PERSIST, [], 1);
  ha = a.hp;
  await hit(b, foes[0], a, 1000);
  ok("Isolated ally (tips_19): not covered", near(ha - a.hp, 1000));
}
{
  const { b, me: h, team: [, a], foes } = await covered();
  await hit(b, foes[0], h, 1e9);
  ok("he is dead", !h.alive);
  const ha = a.hp;
  await hit(b, foes[0], a, 1000);
  ok("dead: not covered", near(ha - a.hp, 1000));
}

sec("[5] Full battles");
{
  let done = 0, taken = 0;
  for (let seed = 1; seed <= 3; seed++) {
    const { b, me } = await match([unit(316, 40000), unit(280, 40000), unit(347, 40000), unit(370, 40000), unit(237, 40000)],
      [unit(243, 40000, { atk: 9000 }), unit(201, 40000, { atk: 9000 }), unit(210, 40000), unit(269, 40000), unit(285, 40000)], seed, false);
    await b.run();
    if (b.winner !== undefined && b.winner !== null) done++;
    taken += (b.trace as any[]).filter(t => t.t === "DAMAGE_SHARED" && t.to === me.id && t.ratio === 1).length;
  }
  ok("battles finish", done === 3, String(done));
  ok("the substitution happens", taken > 0, String(taken));
}

sec("[6] BASE mode: nothing");
{
  setSkillLevelMode("BASE");
  const { b, me, team } = await match([unit(316, 40000), unit(280, 40000), unit(347, 40000), unit(370, 40000)], FOES());
  const [, k, e, m] = team;
  const has = (id: string) => b.bus.hasHandler(id);
  ok("no handlers", !has("betting:316:cover:" + me.id) && !has("betting:280:upper-hand:" + k.id) && !has("betting:347:moon:" + e.id) && !has("betting:370:upper-hand:" + m.id));
  ok("no illusion, no food stacks", !KA.kaguyaIllusion(b, 0) && foodStacks(m) === 0);
  setSkillLevelMode("MAX");
}

console.log("\nbetting-awakened-b: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
