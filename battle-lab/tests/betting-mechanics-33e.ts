// tests/betting-mechanics-33e.ts — pool kit 寻香行 391 Jinkougyou (betting-jinkougyou391.ts), MAX (betting) mode:
//   wiring + IR patches, opening cast, realm length and extension, Heart Incense (5 => 43% on all), Soul-Binding Incense
//   (40% contested, DEF loss, 3 => Daze + 231%), DEF gap bonus, 12% per missing enemy, one per side, AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-33e.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-jinkougyou391.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const weak = (id: number, extra: any = {}) => unit(id, 900000, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t33e" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const units = b.allEntities().filter((e: any) => M.isJinkougyou(e));
  return { b, k: units[0], units, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(391, 60000, { efh: 100000, ...extra }), weak(200), weak(203)];
const FOES3 = (extra: any = {}) => [weak(203, extra), weak(205, extra), weak(215, extra)];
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
/** ATK percent of a traced hit, before DEF and bonuses. */
const pct = (t: any, k: any) => Math.round(t.breakdown.base / k.prop("atk") * 1000) / 10;
/** What the kit's handler multiplied the hit by. */
const bonus = (t: any) => t.breakdown.final / (t.breakdown.raw * t.breakdown.defense.multiplier * t.breakdown.modifiers.product);
const passTurn = (b: any, e: any, target: any) => act(b, e, sk(e, e.skills[0].ir.id).ir.id, target, "NORMAL");
const closeRealm = (k: any) => { for (const s of [...k.statuses]) if (s.def.id === M.REALM_ID) k.expireStatus(s); };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["391_01", "391_02", "391_03"].every(id => bettingKitSkillOf(id)?.module === "betting-jinkougyou391.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(391) === "betting-jinkougyou391.ts" && !!M.KIT.ruleSkill);
  const { b, k, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("costs 0 / 2 / 3", [sk(k, "391_01"), sk(k, "391_02"), sk(k, "391_03")].map((s: any) => s.ir.orb.cost).join() === "0,2,3");
  ok("no compiled mark slot left", sk(k, "391_02").ir.statusRefConditionOnly.length === 2 && sk(k, "391_03").ir.statusRefConditionOnly.length === 1);
}

sec("[1] Realm: opening cast, 3 own turns, +1 per Bodhi Vow, closed by death");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  ok("open at battle start for 3 turns", M.realmLeft(k) === 3, String(M.realmLeft(k)));
  await passTurn(b, allies[1], foes[0]);
  ok("turns of others do not count", M.realmLeft(k) === 3);
  await act(b, k, "391_01", foes[0]);
  ok("a pseudo turn does not count", M.realmLeft(k) === 3);
  for (let i = 0; i < 3; i++) await act(b, k, "391_01", foes[0], "NORMAL");
  ok("closed after 3 own turns", !M.realmOn(b, k));
  setOrbs(b, k, 2);
  const cast = await act(b, k, "391_02", k, "NORMAL");
  ok("cast in the own turn: 3 more turns follow, 2 onibi", M.realmLeft(k) === 3 && cast.some((t: any) => t.t === "ORB_PAY" && t.amount === 2), String(M.realmLeft(k)));
  setOrbs(b, k, 8);
  await act(b, k, "391_03", foes[0], "NORMAL");
  ok("Bodhi Vow in the realm: +1 turn", M.realmLeft(k) === 3, String(M.realmLeft(k)));
  closeRealm(k);
  await act(b, k, "391_03", foes[0]);
  ok("Bodhi Vow outside the realm opens nothing", !M.realmOn(b, k));
  setOrbs(b, k, 1);
  await act(b, k, "391_02", k);
  ok("onibi-short: no realm", !M.realmOn(b, k));
  setOrbs(b, k, 2);
  await act(b, k, "391_02", k);
  await b.damage(foes[0], k, 1e9, "NORMAL", 1, null);
  await b.drainEvents();
  ok("death closes the realm", k.dead && M.realmLeft(k) === 0);
}

sec("[2] Heart Incense: +1 per ended turn of another non-summon ally, 5 => 43% indirect on all");
{
  const { b, k, foes, allies } = await match(RED({ efh: 0 }), FOES3());
  for (let i = 0; i < 4; i++) await passTurn(b, allies[1 + i % 2], foes[0]);
  ok("4 ally turns: 4 stacks", M.heartOn(k) === 4, String(M.heartOn(k)));
  await act(b, k, "391_01", foes[0], "NORMAL");
  await passTurn(b, foes[0], allies[1]);
  await act(b, allies[1], allies[1].skills[0].ir.id, foes[0]);
  ok("own, enemy and pseudo turns give none", M.heartOn(k) === 4);
  const tr = await passTurn(b, allies[1], foes[0]);
  ok("5th: 43% indirect on every enemy, stacks used", foes.every(f => { const h = hitsOn(tr, k, f); return h.length === 1 && pct(h[0], k) === 43 && h[0].type === "INDIRECT"; }) && M.heartOn(k) === 0);
  ok("the burst leaves no Soul-Binding Incense", foes.every(f => !tr.some((t: any) => t.t === "STATUS_APPLY" && t.dst === f.id && t.status === M.BIND_ID)));
  closeRealm(k);
  await passTurn(b, allies[1], foes[0]);
  ok("no stack outside the realm", M.heartOn(k) === 0);
}

sec("[3] Soul-Binding Incense: 40% base chance per attacked enemy, -10% DEF each (max 5), 3 => Daze + 231%");
{
  const { b, k, foes } = await match(RED(), FOES3());
  const d0 = foes[0].prop("def");
  await act(b, k, "391_01", foes[0]);
  ok("1 stack, DEF -10%", M.bindOn(foes[0], k) === 1 && near(foes[0].prop("def"), d0 * 0.9), foes[0].prop("def") + "/" + d0);
  setOrbs(b, k, 3);
  await act(b, k, "391_03", foes[0]);
  ok("Bodhi Vow marks every enemy", M.bindOn(foes[0], k) === 2 && M.bindOn(foes[1], k) === 1 && M.bindOn(foes[2], k) === 1);
  const tr = await act(b, k, "391_01", foes[0]);
  const h = hitsOn(tr, k, foes[0]);
  ok("3rd: 125% then 231% indirect", h.map(t => pct(t, k)).join() === "125,231" && h[1].type === "INDIRECT", h.map(t => pct(t, k)).join());
  ok("stacks used, Daze, DEF loss stays (-30%)", M.bindOn(foes[0], k) === 0 && foes[0].hasStatus(M.DAZE_ID) && near(foes[0].prop("def"), d0 * 0.7));
  for (let i = 0; i < 4; i++) await act(b, k, "391_01", foes[0]);
  ok("DEF loss capped at 5 stacks (-50%)", near(foes[0].prop("def"), d0 * 0.5), foes[0].prop("def") + "/" + d0);
  ok("one Daze at a time", foes[0].statuses.filter((s: any) => s.def.id === M.DAZE_ID).length === 1);
  const st = foes[0].statuses.find((s: any) => s.def.id === M.DAZE_ID);
  ok("marks cannot be dispelled", !st.def.dispellable && !foes[0].dispel(M.LOSS_ID));
  closeRealm(k);
  const before = M.bindOn(foes[1], k);
  await act(b, k, "391_01", foes[1]);
  ok("no mark outside the realm", M.bindOn(foes[1], k) === before);
}
{
  let landed = 0;
  const { b, k, foes } = await match(RED({ efh: 0 }), FOES3());
  for (let i = 0; i < 200; i++) landed += (await act(b, k, "391_01", foes[0])).filter((t: any) => t.t === "STATUS_APPLY" && t.status === M.BIND_ID).length;
  ok("about 40% over 200 attacks", landed > 58 && landed < 102, String(landed));
  const r = await match(RED({ efh: 0 }), FOES3({ efr: 1e9 }));
  let n = 0;
  for (let i = 0; i < 40; i++) n += (await act(r.b, r.k, "391_01", r.foes[0])).filter((t: any) => t.t === "STATUS_APPLY" && t.status === M.BIND_ID).length;
  ok("effect RES resists it", n === 0);
}

sec("[4] Daze: the bearer's next turn is skipped, then it is gone");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  for (let i = 0; i < 3; i++) await act(b, k, "391_01", foes[0]);
  await act(b, foes[0], foes[0].skills[0].ir.id, allies[1]);
  ok("a pseudo turn neither skips nor uses it", foes[0].hasStatus(M.DAZE_ID));
  await b.damage(foes[1], k, 1e9, "NORMAL", 1, null);
  let mark = b.trace.length;
  await b.runTurn(foes[0], "NORMAL");
  const tr = b.trace.slice(mark) as any[];
  ok("turn skipped (Jinkougyou already defeated)", tr.some(t => t.t === "ACTION_PREVENTED" && t.actor === foes[0].id) && !tr.some(t => t.t === "SKILL_CAST" && t.actor === foes[0].id));
  ok("Daze gone", !foes[0].hasStatus(M.DAZE_ID) && !foes[0].hasStatus(M.SKIP_ID));
  mark = b.trace.length;
  await b.runTurn(foes[0], "NORMAL");
  ok("the turn after is normal", (b.trace.slice(mark) as any[]).some(t => t.t === "SKILL_CAST" && t.actor === foes[0].id));
}

sec("[5] Damage: +1% per 1% DEF gap in the realm; Bodhi Vow +12% per missing enemy (max 60%)");
{
  const { b, k, foes } = await match(RED({ efh: 0, def: 800 }), FOES3({ def: 200, efr: 1e9 }));
  const gap = 1 - foes[0].prop("def") / k.prop("def");
  const one = hitsOn(await act(b, k, "391_01", foes[0]), k, foes[0])[0];
  ok("bonus = the DEF gap", gap > 0.5 && near(bonus(one), 1 + gap), bonus(one) + " vs " + (1 + gap));
  setOrbs(b, k, 6);
  const v = hitsOn(await act(b, k, "391_03", foes[0]), k, foes[0])[0];
  ok("Bodhi Vow: 100% indirect, same bonus", pct(v, k) === 100 && v.type === "INDIRECT" && near(bonus(v), 1 + gap));
  foes[2].alive = false; foes[2].dead = true; foes[2].hp = 0;
  ok("1 enemy fewer: 112%", pct(hitsOn(await act(b, k, "391_03", foes[0]), k, foes[0])[0], k) === 112);
  closeRealm(k);
  ok("no bonus outside the realm", near(bonus(hitsOn(await act(b, k, "391_01", foes[0]), k, foes[0])[0]), 1));
  const r = await match(RED({ efh: 0, def: 200 }), FOES3({ def: 800, efr: 1e9 }));
  ok("higher enemy DEF: no malus", near(bonus(hitsOn(await act(r.b, r.k, "391_01", r.foes[0]), r.k, r.foes[0])[0]), 1));
}

sec("[6] Unique per side, separate state per unit");
{
  const { b, units, foes } = await match([...RED().slice(0, 2), unit(391, 60000)], [weak(203), weak(205), unit(391, 60000)]);
  const [a, second, blue] = units;
  ok("one realm per side at the start", M.realmOn(b, a) && !M.realmOn(b, second) && M.realmOn(b, blue));
  setOrbs(b, second, 4);
  await act(b, second, "391_02", second);
  ok("the second one opens nothing", M.realmLeft(second) === 0);
  await act(b, a, "391_01", foes[0]);
  ok("marks belong to their source", M.bindOn(foes[0], a) === 1 && M.bindOn(foes[0], blue) === 0);
}

sec("[7] AI: skill 2 only while the realm is closed, else 3; basic on an enemy below 20% HP or in Daze");
{
  const { b, k, foes } = await match(RED(), FOES3({ efr: 1e9 }));
  const chosen: string[] = [];
  const turn = async (orbs: number) => {
    setOrbs(b, k, orbs);
    const mark = b.trace.length;
    await b.runTurn(k, "NORMAL");
    const tr = b.trace.slice(mark) as any[];
    return { tr, name: tr.find(t => t.t === "AI_DECISION" && t.actor === k.id)?.chosen };
  };
  for (let i = 0; i < 6; i++) chosen.push((await turn(8)).name);
  ok("realm open: 3 every turn", chosen.join() === Array(6).fill("菩提愿").join(), chosen.join());
  closeRealm(k);
  ok("realm closed: skill 2 first", (await turn(8)).name === "缚梦明香");
  ok("2 onibi with the realm open: basic", (await turn(2)).name === "御香引");
  foes[1].addStatus((await import(R + "kernel/status.ts")).StatusBook.get(M.DAZE_ID) ?? M.dazeDef(), k.id, 1, 99999, [], 1);
  ok("basic on the enemy in Daze", hitsOn((await turn(0)).tr, k, foes[1]).length > 0);
  foes[2].hp = foes[2].maxHp * 0.1;
  ok("below 20% HP beats a full-HP Daze bearer", hitsOn((await turn(0)).tr, k, foes[2]).length > 0);
}

sec("[8] Full battle");
{
  const { b, k } = await match([unit(391, 60000, { spd: 130, efh: 100 }), unit(200, 60000), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(215, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("all three skills used", new Set(tr.filter(x => x.t === "AI_DECISION" && x.actor === k.id).map(x => x.chosen)).size === 3);
  ok("both bursts happened", [43, 231].every(p => tr.some(t => t.t === "DAMAGE" && t.src === k.id && pct(t, k) === p)));
  ok("no compiled mark applied", !tr.some(x => x.t === "STATUS_APPLY" && /^391[23]_1$/.test(String(x.status))));
}

sec("[9] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.handlers.some((h: any) => String(h.id).startsWith("betting:391")) && M.realmLeft(k) === 0);
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "391_01").ir) === null && M.KIT.ruleSkill!(b, k, () => 0) === null
    && M.KIT.target!(k, sk(k, "391_01").ir, b.teams[1].members) === null && await M.KIT.afterCast!(b, k, sk(k, "391_02").ir) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-33e: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
