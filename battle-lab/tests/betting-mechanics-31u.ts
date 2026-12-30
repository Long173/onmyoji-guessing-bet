// tests/betting-mechanics-31u.ts — pool kit 兵俑 227 Samurai X / Heiyou (betting-heiyou227.ts), MAX (betting) mode:
//   wiring + IR patch, DEF-based basic (out-of-turn x3, cap, taunt), team DEF per missing HP, Petrify / SPD when unable to act,
//   counterattack, 65% share, -30% basic damage, cast (Petrify + taunts), forced target, KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31u.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-heiyou227.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
// Plain units without damage-distorting passives: 203 Chochin Obake, 205 Zashiki Warashi, 202 Kitsune.
const RED = (extra: any = {}) => [unit(227, 60000, extra), unit(202, 60000), unit(203, 60000)];
const BLUE = (extra: any = {}) => [203, 205, 202].map(id => unit(id, 900000, { atk: 1000, spd: 50, ...extra }));
async function match(red: any[] = RED(), blue: any[] = BLUE(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31u" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const allies = b.teams[0].members as any[];
  return { b, k: allies.find((e: any) => M.isHeiyou(e)), installed, allies, foes: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const hits = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const setHp = async (b: any, e: any, ratio: number) => { b.lose(e, e.hp - e.maxHp * ratio); await b.drainEvents(); };
const seal = () => markDef({ id: "t31u:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
const force = (b: any, hit: boolean) => { b.rng.testHit = () => { b.rng.next(); return hit; }; };
const unforce = (b: any) => { delete b.rng.testHit; };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares the three skills", ["227_01", "227_02", "227_03"].every(id => bettingKitSkillOf(id)?.module === "betting-heiyou227.ts"));
  ok("no hand-written AI rule declared", bettingAiRuleOf(227) === null && !M.KIT.ruleSkill);
  const { b, k, installed } = await match();
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR 227_03: cost 2, no compiled taunt", sk(k, "227_03").ir.orb.cost === 2 && sk(k, "227_03").ir.controlRefs.length === 0);
}

sec("[1] Slash: 420% DEF, x3 out of turn, cap 400% initial ATK, 30% taunt in turn");
{
  ok("pure: in turn, out of turn, capped", near(M.slashBase(400, 3000, false), 1680) && near(M.slashBase(400, 3000, true), 5040) && near(M.slashBase(1000, 3000, true), 12000));
  const { b, k, foes } = await match();
  const mul = 300 / 700;
  force(b, false);
  let mk = b.trace.length;
  await act(b, k, "227_01", foes[0], "NORMAL");
  ok("own turn: 420% DEF", near(hits(since(b, mk), k, foes[0])[0]?.breakdown.base, 1680) && near(hits(since(b, mk), k, foes[0])[0].breakdown.final, 1680 * mul, 1e-3));
  ok("30% roll failed: no taunt", !st(foes[0], "taunt"));
  mk = b.trace.length;
  force(b, true);
  await act(b, k, "227_01", foes[1]);
  ok("out of turn: x3", near(hits(since(b, mk), k, foes[1])[0]?.breakdown.base, 5040));
  ok("out of turn: no taunt even with a won roll", !st(foes[1], "taunt"));
  await act(b, k, "227_01", foes[0], "NORMAL");
  const t = st(foes[0], "taunt");
  ok("own turn, roll won: taunt 1 bearer turn", t?.sourceId === k.id && t.def.durationPolicy === "TARGET_TURN" && t.remaining === 1);
}

sec("[2] Hard Armor: +12% DEF to the team per 20% HP missing");
{
  ok("steps", M.armorSteps(100, 100) === 0 && M.armorSteps(81, 100) === 0 && M.armorSteps(80, 100) === 1 && M.armorSteps(40, 100) === 3 && M.armorSteps(1, 100) === 4);
  const { b, k, allies, foes } = await match();
  const base = allies.map((a: any) => a.prop("def"));
  const ratios = () => allies.map((a: any, i: number) => a.prop("def") / base[i]);
  await setHp(b, k, 0.55);
  ok("55% HP: +24% on every ally", ratios().every(r => near(r, 1.24)), ratios().join(","));
  ok("enemies unchanged", foes.every((f: any) => !st(f, M.ARMOR_ID)));
  b.heal(k, k, k.maxHp, { recover: true });
  await b.drainEvents();
  ok("healed: bonus gone", ratios().every(r => near(r, 1)));
  await setHp(b, k, 0.1);
  ok("10% HP: +48%", ratios().every(r => near(r, 1.48)));
  k.addStatus(seal(), foes[0].id, 1, 5, [], 1);
  await b.drainEvents();
  ok("passive sealed: bonus gone", ratios().every(r => near(r, 1)));
  k.expireStatus(st(k, "t31u:seal"));
  b.lose(k, 1);
  await b.drainEvents();
  ok("seal over: bonus back", ratios().every(r => near(r, 1.48)));
  await b.damage(foes[0], k, 1e9, DamageType.TRUE);
  await b.drainEvents();
  ok("dead: bonus gone", !k.alive && allies.slice(1).every((a: any) => !st(a, M.ARMOR_ID)));
}

sec("[3] Unable to act: Petrify and +100 SPD for 2 turns");
{
  const { b, k, allies, foes } = await match();
  const def = k.prop("def"), spd = k.prop("spd");
  k.addStatus(bearerTurnControl("silence"), foes[0].id, 1, 1, [], 1);
  await b.drainEvents();
  ok("Silence: nothing", !st(k, M.PETRIFY_ID) && near(k.prop("spd"), spd));
  allies[1].addStatus(bearerTurnControl("stun"), foes[0].id, 1, 1, [], 1);
  await b.drainEvents();
  ok("ally stunned: nothing", !st(k, M.PETRIFY_ID));
  k.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 1, [], 1);
  await b.drainEvents();
  ok("stunned: +150% DEF, +100 SPD, 2 turns, still stunned", near(k.prop("def"), def * 2.5) && near(k.prop("spd"), spd + 100)
    && st(k, M.PETRIFY_ID).remaining === 2 && st(k, M.HASTE_ID).remaining === 2 && !!st(k, "stun"));
  const p = b.timeline.get(k.id);
  p.pos = GOAL * 0.5;
  ok("action bar locked", b.timeline.shift(k.id, -0.3) === false && near(p.pos, GOAL * 0.5));
  ok("cannot crit", k.prop("cri") <= 0);
  await b.runPseudoTurn(k, "NORMAL"); await b.drainEvents();
  ok("after 1 own turn: still there", st(k, M.PETRIFY_ID)?.remaining === 1);
  await b.runPseudoTurn(k, "NORMAL", { skill: sk(k, "227_01"), target: foes[0] }); await b.drainEvents();
  ok("after 2 own turns: both gone", !st(k, M.PETRIFY_ID) && !st(k, M.HASTE_ID) && near(k.prop("spd"), spd));
}

sec("[4] Enemy basic on him: -30%, one counterattack per turn");
{
  const { b, k, foes } = await match();
  const plain = 1000 * 1.25 * 300 / 700;
  force(b, false);
  let mk = b.trace.length;
  await act(b, foes[0], "203_01", k, "NORMAL");
  let tr = since(b, mk);
  const h = hits(tr, foes[0], k)[0];
  ok("basic damage taken x0.7", near(h.breakdown.final / (h.breakdown.base * h.breakdown.rate * 300 / 700), 0.7, 1e-6), JSON.stringify({ final: h.final, plain }));
  ok("counterattack x3 on the attacker", near(hits(tr, k, foes[0])[0]?.breakdown.base, 5040) && tr.filter((x: any) => x.t === "COUNTER" && x.actor === k.id).length === 1);
  mk = b.trace.length;
  const turn = b.turn;
  await act(b, foes[1], "205_01", k, "NORMAL");
  tr = since(b, mk);
  ok("second basic in the same turn: no counterattack", b.turn === turn && hits(tr, foes[1], k).length > 0 && hits(tr, k, foes[1]).length === 0);
  b.turn++;
  mk = b.trace.length;
  await act(b, foes[1], "205_01", k, "NORMAL");
  ok("next turn: counterattack again", hits(since(b, mk), k, foes[1]).length === 1);
  b.turn++;
  mk = b.trace.length;
  await act(b, foes[2], "202_01", k);
  ok("out-of-turn basic: no counterattack chain", hits(since(b, mk), k, foes[2]).length === 0);
  // damage outside a basic attack is not reduced
  mk = b.trace.length;
  await b.damage(foes[0], k, 1000, DamageType.NORMAL);
  ok("other damage: not reduced", near(hits(since(b, mk), foes[0], k)[0].breakdown.final, 1000 * 300 / 700, 1e-3));
  k.addStatus(seal(), foes[0].id, 1, 9, [], 1);
  b.turn++;
  mk = b.trace.length;
  await act(b, foes[0], "203_01", k, "NORMAL");
  const s = hits(since(b, mk), foes[0], k)[0].breakdown;
  ok("sealed: full damage, no counterattack", near(s.final, s.base * s.rate * 300 / 700, 1e-3) && hits(since(b, mk), k, foes[0]).length === 0);
}

sec("[5] Ally hit by an enemy basic: he takes 65%");
{
  const { b, k, allies, foes } = await match();
  force(b, false);
  let mk = b.trace.length;
  await act(b, foes[0], "203_01", allies[1], "NORMAL");
  let tr = since(b, mk);
  const own = hits(tr, foes[0], allies[1])[0], moved = hits(tr, foes[0], k)[0];
  const full = own.breakdown.base * own.breakdown.rate * 300 / 700;
  ok("ally 35%, Heiyou 65%", near(own.breakdown.final, full * 0.35, 1e-3) && near(moved?.breakdown.final, full * 0.65, 1e-3), JSON.stringify({ full, own: own.final, moved: moved?.final }));
  ok("moved part is fixed damage without souls", moved.type === DamageType.FIXED);
  ok("no counterattack for a shared hit", hits(tr, k, foes[0]).length === 0);
  mk = b.trace.length;
  await b.damage(foes[0], allies[1], 1000, DamageType.NORMAL);
  ok("damage outside a basic: not shared", hits(since(b, mk), foes[0], k).length === 0);
  allies[1].addStatus(markDef({ id: "t31u:iso", name: "孤立", category: StatusCategory.DEBUFF_STATE, desc: "test" } as any, StatusBook), foes[0].id, 1, 9, [], 1);
  mk = b.trace.length;
  await act(b, foes[0], "203_01", allies[1], "NORMAL");
  ok("isolated ally: not shared", hits(since(b, mk), foes[0], k).length === 0);
  k.addStatus(seal(), foes[0].id, 1, 9, [], 1);
  mk = b.trace.length;
  await act(b, foes[0], "203_01", allies[2], "NORMAL");
  ok("sealed: not shared", hits(since(b, mk), foes[0], k).length === 0);
}

sec("[6] Unbreakable: Petrify + 50% taunt on every enemy; the taunted attack him");
{
  const { b, k, allies, foes } = await match();
  const def = k.prop("def");
  setOrbs(b, k, 4);
  force(b, true);
  await act(b, k, "227_03", foes[0], "NORMAL");
  unforce(b);
  ok("2 onibi paid", b.teams[0].orbs.current === 2, String(b.teams[0].orbs.current));
  ok("Petrify: +150% DEF through his next turn", near(k.prop("def"), def * 2.5) && st(k, M.PETRIFY_ID).remaining === 1);
  ok("no SPD gain from the cast", !st(k, M.HASTE_ID));
  ok("every enemy taunted for 1 bearer turn", foes.every((f: any) => st(f, "taunt")?.sourceId === k.id && st(f, "taunt").remaining === 1));
  allies[1].hp = 1;   // the KB rule of a free basic would pick the low ally
  const mk = b.trace.length;
  await b.runPseudoTurn(foes[0], "NORMAL"); await b.drainEvents();
  const tr = since(b, mk);
  ok("taunted enemy: basic attack on Heiyou", hits(tr, foes[0], k).length > 0 && hits(tr, foes[0], allies[1]).length === 0);
  ok("taunt over after the bearer's turn", !st(foes[0], "taunt"));
  // probability
  let landed = 0;
  const N = 100;
  const p = await match();
  for (let i = 0; i < N; i++) {
    setOrbs(p.b, p.k, 2);
    await act(p.b, p.k, "227_03", p.foes[0]);
    for (const f of p.foes) { const t = st(f, "taunt"); if (t) { landed++; f.expireStatus(t); } }
  }
  ok("about 50% each", Math.abs(landed / (3 * N) - 0.5) < 0.1, String(landed / (3 * N)));
  // onibi short: basic attack only
  const s = await match();
  setOrbs(s.b, s.k, 0);
  force(s.b, false);
  await act(s.b, s.k, "227_03", s.foes[0]);
  ok("onibi short: no Petrify, no taunt", !st(s.k, M.PETRIFY_ID) && s.foes.every((f: any) => !st(f, "taunt")));
}

sec("[7] Unique effect: two Heiyou on one side");
{
  const { b, allies, foes } = await match([unit(227, 60000), unit(227, 60000), unit(202, 60000)]);
  const def = allies[2].prop("def");
  await setHp(b, allies[0], 0.55);
  await setHp(b, allies[1], 0.1);
  ok("only the first one counts", near(allies[2].prop("def"), def * 1.24), String(allies[2].prop("def") / def));
  force(b, false);
  const mk = b.trace.length;
  await act(b, foes[0], "203_01", allies[2], "NORMAL");
  ok("only one share", since(b, mk).filter((t: any) => t.t === "DAMAGE_SHARED").length === 1);
}

sec("[8] Full battle and KB AI");
{
  const { b, k } = await match([unit(202, 60000, { atk: 5000 }), unit(203, 60000), unit(227, 60000, { spd: 130 })],
    [unit(203, 150000), unit(205, 150000), unit(202, 150000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === k.id);
  ok("AI casts Unbreakable", dec.some((x: any) => x.chosen === "坚不可破"), JSON.stringify(dec[0] ?? {}).slice(0, 300));
  ok("AI: basic only when onibi are short", tr.some((x: any) => x.t === "SKILL_CAST" && x.actor === k.id && x.skill === "挥斩"));
  const seen = {
    petrify: tr.some((x: any) => x.t === "STATUS_APPLY" && x.status === M.PETRIFY_ID),
    taunt: tr.some((x: any) => x.t === "STATUS_APPLY" && x.status === "taunt" && x.src === k.id),
    counter: tr.some((x: any) => x.t === "COUNTER" && x.actor === k.id),
    share: tr.some((x: any) => x.t === "DAMAGE_SHARED" && x.to === k.id),
  };
  ok("Petrify, taunt, counterattack and share seen", Object.values(seen).every(Boolean), JSON.stringify(seen));
}

sec("[9] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:227:share:" + k.id) && !b.bus.hasHandler("betting:227:forced"));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "227_01").ir) === null && await M.KIT.afterCast!(b, k, sk(k, "227_03").ir) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31u: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
