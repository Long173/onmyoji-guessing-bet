// tests/betting-mechanics-33c.ts — pool kit Sakura Kinomoto 587 (betting-sakura-kinomoto587.ts), MAX (betting) mode
// Run: node battle-lab/tests/betting-mechanics-33c.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, setStackedStatus } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-sakura-kinomoto587.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t33c" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, k: b.teams[0].members[0] as any, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
/** ATK percent of a traced hit, before DEF and modifiers. */
const pct = (t: any, e: any) => Math.round(t.breakdown.base / e.prop("atk") * 1000) / 10;
const seal = markDef({ id: "t33c:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);

const RED = (extra: any = {}) => [unit(587, 40000, { efh: 10000000, ...extra }), unit(200, 30000), unit(203, 30000)];
const FOES = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(200, 700000, extra)];
const shield = (e: any) => e.shields.filter((s: any) => !s.broken).reduce((a: number, s: any) => a + s.value, 0);
const PCT4 = 96800 * 0.04;
const low = (v: any, r = 0.6) => { v.hp = v.base.hp * r; };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["587_01", "587_02", "587_03"].every(id => bettingKitSkillOf(id)?.module === "betting-sakura-kinomoto587.ts"));
  ok("compiled KB AI kept", bettingAiRuleOf(587) === null && !M.KIT.ruleSkill);
  const { b, k, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("skill 3 costs 3", sk(k, "587_03").ir.orb.cost === 3);
}

sec("[1] Mana and its shield");
{
  const { b, k, foes } = await match(RED(), FOES());
  ok("battle start: 5 Mana, shield 5 x 4% max HP", M.manaOf(k) === 5 && near(shield(k), PCT4 * 5, 0.01), M.manaOf(k) + "/" + shield(k));
  await act(b, k, "587_01", foes[0], "NORMAL");
  ok("turn start at the cap: no Mana gained, no new shield", M.manaOf(k) === 5 && near(shield(k), PCT4 * 5, 0.01));
  await act(b, k, "587_01", foes[0], "PSEUDO_TURN");
  ok("a pseudo turn does not count the shield down", shield(k) > 0);
  await act(b, k, "587_01", foes[0], "NORMAL");
  ok("battle-start shield gone after 2 own turns", shield(k) === 0, String(shield(k)));
  setStackedStatus(k, StatusBook.get(M.MANA_ID)!, 2, 5, k.id, []);
  await act(b, k, "587_01", foes[0], "NORMAL");
  ok("turn start: 2 -> 5 Mana, shield 3 x 4%", M.manaOf(k) === 5 && near(shield(k), PCT4 * 3, 0.01), String(shield(k)));
  await act(b, k, "587_01", foes[0], "NORMAL");
  ok("shield gained in her own turn lasts through the next turn", shield(k) > 0);
  await act(b, k, "587_01", foes[0], "NORMAL");
  ok("... and one more, then it is gone", shield(k) === 0, String(shield(k)));
}

sec("[2] Phantom on allied attacks below 65% of initial HP");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  await act(b, allies[1], "200_01", foes[0]);
  ok("above 65%: no Mana spent", M.manaOf(k) === 5);
  low(foes[0], 0.6501);
  await act(b, allies[1], "200_01", foes[0]);
  ok("the hit that crosses 65% does not count", M.manaOf(k) === 5 && foes[0].hp / foes[0].base.hp < 0.65, String(foes[0].hp / foes[0].base.hp));
  low(foes[0]);
  const tr = await act(b, allies[1], "200_01", foes[0]);
  ok("below 65%: exactly 1 Mana per attack, +1 shield layer", M.manaOf(k) === 4 && near(shield(k), PCT4 * 6, 0.01), M.manaOf(k) + "/" + shield(k));
  ok("one roll of 25%", tr.filter(t => (t.t === "STATUS_APPLY" || t.t === "STATUS_MISS" || t.t === "RESIST" || t.t === "STATUS_RESIST") && (t.status === "morph")).length === 1, JSON.stringify(tr.filter(t => t.status === "morph")).slice(0, 200));
  // Rate and permanent DEF ignore.
  let morphs = 0; const n = 400;
  for (let i = 0; i < n; i++) {
    low(foes[1]);
    foes[1].statuses.filter((s: any) => s.def.id === "morph").forEach((s: any) => foes[1].expireStatus(s));
    setStackedStatus(k, StatusBook.get(M.MANA_ID)!, 5, 5, k.id, []);
    await act(b, allies[1], "200_01", foes[1]);
    if (M.isPhantom(b, foes[1])) morphs++;
  }
  // 25% base x (1 + huge effect hit) is capped at 100%: the plain rate is checked in the next block.
  ok("huge effect hit: always lands", morphs === n, String(morphs));
  ok("DEF ignore capped at 15 x 20 on every ally", allies.every(a => M.pierceOf(a) === 300), allies.map(a => M.pierceOf(a)).join());

  const r = await match(RED({ efh: 0 }), FOES());
  let land = 0;
  for (let i = 0; i < 800; i++) {
    low(r.foes[0]);
    r.foes[0].statuses.filter((s: any) => s.def.id === "morph").forEach((s: any) => r.foes[0].expireStatus(s));
    setStackedStatus(r.k, StatusBook.get(M.MANA_ID)!, 5, 5, r.k.id, []);
    await act(r.b, r.allies[1], "200_01", r.foes[0]);
    if (M.isPhantom(r.b, r.foes[0])) land++;
  }
  ok("about 25% without effect hit", land > 160 && land < 240, land + "/800");
}

sec("[3] Phantom: cannot act, passives off, one bearer turn; DEF ignore in the damage");
{
  const { b, k, foes, allies } = await match(RED(), FOES());
  low(foes[0]);
  await act(b, allies[1], "200_01", foes[0]);
  ok("Phantom on the target, Mana 4", M.isPhantom(b, foes[0]) && M.manaOf(k) === 4);
  ok("every ally ignores 20 DEF", allies.every(a => M.pierceOf(a) === 20));
  await act(b, allies[1], "200_01", foes[0]);
  ok("a Phantom target costs no Mana", M.manaOf(k) === 4);
  const tr = hitsOn(await act(b, allies[1], "200_01", foes[1]), allies[1], foes[1])[0];
  ok("damage counts DEF 380", near(tr.final / tr.breakdown.base, 300 / 680, 2e-3), String(tr.final / tr.breakdown.base));
  ok("not dispellable", !foes[0].statuses.find((s: any) => s.def.id === "morph").def.dispellable);
  const mark = b.trace.length;
  await b.runTurn(foes[0], "NORMAL");
  ok("its next turn is lost, then Phantom ends", b.trace.slice(mark).some((t: any) => t.t === "ACTION_PREVENTED") && !M.isPhantom(b, foes[0]));
  ok("DEF ignore stays", M.pierceOf(allies[1]) === 20);
  setStackedStatus(k, StatusBook.get(M.MANA_ID)!, 0, 5, k.id, []);
  low(foes[2]);
  await act(b, allies[1], "200_01", foes[2]);
  ok("no Mana: no Phantom", !M.isPhantom(b, foes[2]));
}

sec("[4] Flame: 2 x 145% on all, +50 points on Phantoms, free Phantom card at 75%");
{
  const { b, k, foes } = await match(RED(), FOES());
  setOrbs(b, k, 8);
  let tr = await act(b, k, "587_03", foes[0]);
  ok("145,145 on every enemy", foes.every(f => hitsOn(tr, k, f).map(t => pct(t, k)).join() === "145,145"), hitsOn(tr, k, foes[1]).map(t => pct(t, k)).join());
  ok("free card on the selected target only, no Mana spent", M.isPhantom(b, foes[0]) && !M.isPhantom(b, foes[1]) && M.manaOf(k) === 5);
  tr = await act(b, k, "587_03", foes[1]);
  ok("195 on the Phantom, 145 on the others", hitsOn(tr, k, foes[0]).map(t => pct(t, k)).join() === "195,195" && hitsOn(tr, k, foes[2]).map(t => pct(t, k)).join() === "145,145");
  ok("6 onibi paid", b.teams[0].orbs.current === 2);
  low(foes[2]);
  tr = await act(b, k, "587_01", foes[2]);
  ok("Sakura's own attack triggers the card too", M.isPhantom(b, foes[2]) && M.manaOf(k) === 4);

  const r = await match(RED({ efh: 0 }), FOES());
  let land = 0;
  for (let i = 0; i < 300; i++) {
    for (const f of r.foes) { f.hp = f.maxHp; f.statuses.filter((s: any) => s.def.id === "morph").forEach((s: any) => f.expireStatus(s)); }
    setOrbs(r.b, r.k, 3);
    await act(r.b, r.k, "587_03", r.foes[0]);
    if (M.isPhantom(r.b, r.foes[0])) land++;
  }
  ok("about 75%", land > 200 && land < 250, land + "/300");
  setOrbs(r.b, r.k, 0);
  r.foes[0].statuses.filter((s: any) => s.def.id === "morph").forEach((s: any) => r.foes[0].expireStatus(s));
  tr = await act(r.b, r.k, "587_03", r.foes[0]);
  ok("onibi-short: one basic, no card", hitsOn(tr, r.k, r.foes[0]).map(t => pct(t, r.k)).join() === "125" && !tr.some(t => t.status === "morph"));
}

sec("[5] Unique per side, mirror, passive seal");
{
  const two = await match([unit(587, 40000, { efh: 1e7 }), unit(587, 40000, { efh: 1e7 }), unit(200, 30000)], [unit(587, 400000, { atk: 1 }), weak(205, 800000)]);
  const [a, c, ally] = two.allies, e = two.foes[0];
  ok("only the first of a side has Mana; the other side has its own", M.manaOf(a) === 5 && M.manaOf(c) === 0 && M.manaOf(e) === 5);
  low(two.foes[1]);
  await act(two.b, ally, "200_01", two.foes[1]);
  ok("1 Mana from one side only", M.manaOf(a) === 4 && M.manaOf(e) === 5 && M.pierceOf(ally) === 20 && M.pierceOf(e) === 0);

  const { b, k, foes, allies } = await match(RED(), FOES());
  k.addStatus(seal, foes[1].id, 1, 99, [], 1);
  setStackedStatus(k, StatusBook.get(M.MANA_ID)!, 2, 5, k.id, []);
  await act(b, k, "587_01", foes[1], "NORMAL");
  low(foes[0]);
  await act(b, allies[1], "200_01", foes[0]);
  ok("sealed: no Mana gained, no card", M.manaOf(k) === 2 && !M.isPhantom(b, foes[0]));
  setOrbs(b, k, 3);
  await act(b, k, "587_03", foes[0]);
  ok("sealed: Flame still uses its own card", M.isPhantom(b, foes[0]));
}

sec("[6] AI and full battle");
{
  const pick = async (orbs: number) => {
    const { b, k } = await match(RED(), FOES());
    setOrbs(b, k, orbs);
    const mark = b.trace.length;
    await b.runTurn(k, "NORMAL");
    return b.trace.slice(mark).find((t: any) => t.t === "AI_DECISION" && t.actor === k.id)?.chosen;
  };
  const a = await pick(3), z = await pick(2);
  ok("3 onibi => Flame", a === "火焰", a);
  ok("2 onibi => Gale", z === "疾风", z);
  const { b, k } = await match([unit(587, 20000, { spd: 130, efh: 100 }), unit(200, 20000), unit(203, 20000)], [unit(203, 20000), unit(205, 20000), unit(200, 20000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("both skills used", new Set(tr.filter(x => x.t === "AI_DECISION" && x.actor === k.id).map(x => x.chosen)).size === 2);
  ok("Phantoms and DEF ignore happened", tr.some(x => x.t === "STATUS_APPLY" && x.status === "morph") && M.pierceOf(k) > 0, String(M.pierceOf(k)));
  ok("no compiled Mana applied", !tr.some(x => x.t === "STATUS_APPLY" && x.status === "5872_1"));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:587:turn:" + k.id) && M.manaOf(k) === 0);
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "587_03").ir) === null && await M.KIT.afterCast!(b, k, sk(k, "587_03").ir) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-33c: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
