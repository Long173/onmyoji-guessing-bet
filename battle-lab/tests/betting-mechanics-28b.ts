// tests/betting-mechanics-28b.ts — pool kit 伊邪那美 557 Izanami (betting-izanami557.ts), MAX (betting) mode:
//   wiring + IR patches, opening Ruin, Ruin levels / DEF ignore (bearer and Izanami), recast, 1-HP guard and the 1-HP buff,
//   Wither + Sinking, Dance of the Doomed World with Trance (extra turn without action), AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-28b.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-izanami557.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const SURE = 10000;   // effect hit that makes every base chance land
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t28b" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const z = b.teams[0].members.find((e: any) => M.isIzanami(e));
  return { b, z, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
};
/** A real turn of `e` in which it uses its basic attack `id`. */
const turn = (b: any, e: any, id: string, target: any) => cast(b, e, id, target, "NORMAL");
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const mul = (def: number) => 300 / (300 + Math.max(0, def));
// Ally 202 (Kitsune) has the highest ATK: the opening Ruin goes to it. Foes: plain units, DEF 400.
const RED = (extra: any = {}) => [unit(557, 60000, extra), unit(202, 40000, { atk: 5000 }), unit(203, 40000)];
const FOES = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
/** Damage of one hit of `src` on `dst` through the kernel (no skill scope). */
const hit = async (b: any, src: any, dst: any, type = "NORMAL") => { const h = dst.hp; await b.damage(src, dst, 1000, type); return h - dst.hp; };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["557_01", "557_02", "557_03"].every(id => bettingKitSkillOf(id)?.module === "betting-izanami557.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(557) === "betting-izanami557.ts" && !!M.KIT.ruleSkill);
  const { b, z, installed } = await match(RED(), FOES());
  ok("installed once for Izanami", installed.length === 1 && installed[0].entityId === z.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: 125% basic, 2 / 3 onibi, guard kept", sk(z, "557_01").ir.damage[0].ratioMax === 125 && sk(z, "557_02").ir.orb.cost === 2
    && sk(z, "557_03").ir.orb.cost === 3 && sk(z, "557_02").ir.allyGuard?.totalMax === 3);
  ok("IR: compiled statuses condition-only", sk(z, "557_02").ir.statusRefConditionOnly.length === 4 && sk(z, "557_03").ir.statusRefConditionOnly.length === 1);
}

sec("[1] Opening Ruin, levels, DEF ignore");
{
  const { b, z, foes, allies } = await match(RED(), FOES());
  const [, a, c] = allies;
  ok("free Ruin on the highest-ATK ally", !!st(a, M.RUIN_ID) && !st(c, M.RUIN_ID) && !st(z, M.RUIN_ID));
  ok("level 0: ignore 100, DEF 400", M.ruinLevel(a) === 0 && M.ruinIgnoreOf(a) === 100 && a.prop("def") === 400);
  ok("bearer hit ignores 100 DEF", near(await hit(b, a, foes[0]), 1000 * mul(300)));
  ok("bearer indirect damage too", near(await hit(b, a, foes[0], "INDIRECT"), 1000 * mul(300)));
  ok("Izanami's attack uses it", near(await hit(b, z, foes[0]), 1000 * mul(300)));
  ok("Izanami's indirect damage does not", near(await hit(b, z, foes[0], "INDIRECT"), 1000 * mul(400)));
  ok("other ally does not", near(await hit(b, c, foes[0]), 1000 * mul(400)));
  await turn(b, a, "202_01", foes[0]);
  ok("own turn start: level 1, DEF 300, ignore 140", M.ruinLevel(a) === 1 && a.prop("def") === 300 && M.ruinIgnoreOf(a) === 140);
  ok("bearer hit ignores 140 DEF", near(await hit(b, a, foes[0]), 1000 * mul(260)));
  await cast(b, a, "202_01", foes[0]);
  ok("counter (pseudo turn) does not raise it", M.ruinLevel(a) === 1);
  for (let i = 0; i < 6; i++) await turn(b, a, "202_01", foes[0]);
  ok("level capped at 5: DEF 0, ignore 300, Ruin still there", M.ruinLevel(a) === 5 && a.prop("def") === 0 && M.ruinIgnoreOf(a) === 300);
  ok("Izanami uses the current level", near(await hit(b, z, foes[0]), 1000 * mul(100)));
  a.expireStatus(st(a, M.RUIN_ID));
  ok("Ruin gone: DEF back", a.prop("def") === 400 && M.ruinIgnoreOf(a) === 0);
}

sec("[2] Kiss of the Divine: move, recast, onibi-short");
{
  const { b, z, foes, allies } = await match(RED(), FOES());
  const [, a, c] = allies;
  setOrbs(b, z, 8);
  const hp0 = a.hp;
  await turn(b, a, "202_01", foes[0]);
  await cast(b, z, "557_02", a);
  ok("recast on the bearer: -50% max HP, level kept, 2 onibi", near(hp0 - a.hp, a.maxHp / 2) && M.ruinLevel(a) === 1 && b.teams[0].orbs.current === 6);
  await cast(b, z, "557_02", a);
  ok("not lethal: 1 HP", a.alive && a.hp === 1);
  const brink = st(a, M.BRINK_ID);
  ok("first left at 1 HP: SPD x1.5, Crit DMG +50%, 2 bearer turns", near(a.prop("spd"), 150) && near(a.prop("crid"), 2) && brink?.remaining === 2);
  await cast(b, z, "557_02", c);
  ok("cast on another ally moves Ruin", !st(a, M.RUIN_ID) && !!st(c, M.RUIN_ID) && a.prop("def") === 400);
  await turn(b, a, "202_01", foes[0]);
  await turn(b, a, "202_01", foes[0]);
  ok("1-HP buff ends after 2 bearer turns", !st(a, M.BRINK_ID) && near(a.prop("spd"), 100));
  a.hp = 5000;
  b.lose(a, 4999); await b.drainEvents();
  ok("once per ally", a.hp === 1 && !st(a, M.BRINK_ID));
  setOrbs(b, z, 0);
  await cast(b, z, "557_02", a);
  ok("onibi-short: Ruin does not move", !st(a, M.RUIN_ID) && !!st(c, M.RUIN_ID));
}

sec("[3] 1-HP guard");
{
  const { b, z, foes, allies } = await match(RED(), FOES());
  const [, a, c] = allies;
  const kill = (dst: any) => b.damage(foes[0], dst, 1e7, "NORMAL");
  await kill(a);
  ok("lethal hit leaves the bearer at 1 HP with the buff", a.alive && a.hp === 1 && !!st(a, M.BRINK_ID));
  for (let i = 0; i < 2; i++) { await turn(b, a, "202_01", foes[0]); await kill(a); }
  ok("saved again after each of its turn starts (level-ups keep the count)", a.alive && M.ruinLevel(a) === 2);
  await turn(b, a, "202_01", foes[0]);
  await kill(a);
  ok("4th lethal hit kills", !a.alive);
  await kill(c);
  ok("ally without Ruin dies", !c.alive);
  const r2 = await match(RED(), FOES());
  await r2.b.damage(r2.foes[0], r2.allies[1], 1e7, "NORMAL");
  await r2.b.damage(r2.foes[0], r2.allies[1], 1e7, "NORMAL");
  ok("second lethal hit in the same window kills", !r2.allies[1].alive);
  const r3 = await match(RED(), FOES());
  await r3.b.damage(r3.foes[0], r3.z, 1e7, "NORMAL");
  await r3.b.damage(r3.foes[0], r3.allies[1], 1e7, "NORMAL");
  ok("no guard once Izanami is dead", !r3.z.alive && !r3.allies[1].alive);
  const r4 = await match([...RED(), unit(205, 40000), unit(203, 40000)], FOES());
  for (const m of r4.allies.slice(1)) { r4.b.lose(m, m.hp - 1); await r4.b.drainEvents(); }
  ok("at most 3 allies per battle get the buff", r4.allies.filter((m: any) => st(m, M.BRINK_ID)).length === 3);
}

sec("[4] Annihilation: Wither, Sinking");
{
  const { b, z, foes, allies } = await match(RED({ efh: SURE }), FOES());
  const f = foes[0];
  let h = f.hp;
  await cast(b, z, "557_01", f);
  ok("125% ATK with 100 DEF ignored", near(h - f.hp, 3000 * 1.25 * mul(300)), String(h - f.hp));
  ok("Wither 1 turn (DEF 300) + Sinking 1 turn", st(f, M.WITHER_ID)?.remaining === 1 && f.prop("def") === 300 && st(f, M.SINK_ID)?.remaining === 1);
  await cast(b, z, "557_01", f);
  ok("refresh keeps one DEF -100", f.prop("def") === 300);
  h = f.hp;
  await turn(b, allies[2], "203_01", foes[1]);
  ok("another unit's turn: no tick", f.hp === h && !!st(f, M.WITHER_ID));
  const mk = b.trace.length;
  await turn(b, f, "203_01", z);
  ok("Sinking: the bearer cannot act", b.trace.slice(mk).some((t: any) => t.t === "ACTION_PREVENTED" && t.actor === f.id));
  ok("bearer turn end: 120% ATK indirect", near(h - f.hp, 3000 * 1.2 * mul(300)), String(h - f.hp));
  ok("both gone after its turn", !st(f, M.WITHER_ID) && !st(f, M.SINK_ID) && f.prop("def") === 400);
  const r = await match(RED(), FOES({ efr: 1000000 }));
  for (let i = 0; i < 10; i++) await cast(r.b, r.z, "557_01", r.foes[0]);
  ok("high effect RES: no Wither, no Sinking", !st(r.foes[0], M.WITHER_ID) && !st(r.foes[0], M.SINK_ID));
  const p = await match(RED(), FOES());
  let landed = 0;
  for (let i = 0; i < 400; i++) {
    p.foes[0].hp = p.foes[0].maxHp;
    await cast(p.b, p.z, "557_01", p.foes[0]);
    const w = st(p.foes[0], M.WITHER_ID);
    if (w) { landed++; p.foes[0].expireStatus(w); }
  }
  ok("25% base chance", landed > 70 && landed < 130, landed + "/400");
}

sec("[5] Dance of the Doomed World: damage, Sinking bonus, Trance");
{
  const { b, z, foes } = await match(RED({ efh: SURE }), FOES());
  const [f, g] = foes;
  setOrbs(b, z, 8);
  const pos = b.timeline.get(f.id).pos, h = foes.map((x: any) => x.hp);
  await turn(b, z, "557_03", f);
  const wave = 3600 * mul(300), serpent = 3600 * mul(200) * 1.1;
  ok("120% on every other enemy", near(h[1] - g.hp, wave) && near(h[2] - foes[2].hp, wave), String(h[1] - g.hp));
  ok("target: 120% + 120% (Wither DEF -100, Sinking +10% in her own turn)", near(h[0] - f.hp, wave + serpent), String(h[0] - f.hp));
  ok("Wither 2 turns on all, Sinking 1 (target 2)", foes.every((x: any) => st(x, M.WITHER_ID)?.remaining === 2)
    && st(g, M.SINK_ID)?.remaining === 1 && st(f, M.SINK_ID)?.remaining === 2);
  const h1 = f.hp, mk = b.trace.length;
  await b.runExtraTurns();
  const tr = b.trace.slice(mk);
  ok("Trance: one extra turn of the target, no action", tr.filter((t: any) => t.t === "EXTRA_TURN" && t.actor === f.id).length === 1
    && tr.some((t: any) => t.t === "ACTION_PREVENTED" && t.actor === f.id && t.by.includes(M.TRANCE_ID)) && !tr.some((t: any) => t.t === "SKILL_CAST"));
  ok("Wither ticks in it, durations -1, bar untouched", near(h1 - f.hp, 3600 * mul(300)) && st(f, M.WITHER_ID)?.remaining === 1
    && st(f, M.SINK_ID)?.remaining === 1 && !st(f, M.TRANCE_ID) && b.timeline.get(f.id).pos === pos);
  // Sinking bonus: own-turn attacks only
  ok("outside her turn: no +10%", near(await hit(b, z, f), 1000 * mul(200)));
  // nothing lands: Trance still works
  const r = await match(RED(), FOES({ efr: 1000000 }));
  setOrbs(r.b, r.z, 8);
  await turn(r.b, r.z, "557_03", r.foes[0]);
  const mk2 = r.b.trace.length;
  await r.b.runExtraTurns();
  ok("resisted: no Wither / Sinking, Trance turn without action", r.foes.every((x: any) => !st(x, M.WITHER_ID) && !st(x, M.SINK_ID))
    && r.b.trace.slice(mk2).some((t: any) => t.t === "ACTION_PREVENTED" && t.actor === r.foes[0].id));
  // onibi-short: basic only
  const s = await match(RED({ efh: SURE }), FOES());
  setOrbs(s.b, s.z, 0);
  await turn(s.b, s.z, "557_03", s.foes[0]);
  const n = s.b.trace.length;
  await s.b.runExtraTurns();
  ok("onibi-short: basic attack, no Trance, others untouched", !s.b.trace.slice(n).some((t: any) => t.t === "EXTRA_TURN")
    && s.foes[1].hp === s.foes[1].maxHp && s.foes[0].hp < s.foes[0].maxHp);
}

sec("[6] AI");
{
  const { b, z, foes, allies } = await match(RED(), FOES());
  const decide = async (orbs: number) => {
    setOrbs(b, z, orbs);
    const n = b.trace.length;
    await b.runTurn(z, "NORMAL");
    await b.runExtraTurns();
    const tr = b.trace.slice(n);
    return { chosen: tr.find((t: any) => t.t === "AI_DECISION" && t.actor === z.id)?.chosen, target: tr.find((t: any) => t.t === "AI_TARGET" && t.actor === z.id)?.chosen };
  };
  foes[0].hp = 1000; foes[2].hp = foes[2].maxHp;
  foes[1].hp = foes[2].hp - 1;
  let d = await decide(4);
  ok("Ruin on our side: Dance of the Doomed World on the highest-HP enemy", d.chosen === "灭世之舞" && d.target === foes[2].id, JSON.stringify(d));
  d = await decide(2);
  ok("Ruin, 2 onibi: basic attack", d.chosen === "湮灭", JSON.stringify(d));
  allies[1].expireStatus(st(allies[1], M.RUIN_ID));
  d = await decide(8);
  ok("no Ruin: Kiss of the Divine on the highest-ATK ally", d.chosen === "神赐之吻" && d.target === allies[1].id && !!st(allies[1], M.RUIN_ID), JSON.stringify(d));
  for (const m of allies.slice(1)) { m.alive = false; m.dead = true; m.hp = 0; }
  d = await decide(8);
  ok("alone: skill 2 refused, basic attack", d.chosen === "湮灭" && !st(z, M.RUIN_ID), JSON.stringify(d));
}

sec("[7] Full battle");
{
  const { b, z } = await match([unit(557, 60000, { spd: 130, efh: 100 }), unit(202, 60000, { atk: 5000 }), unit(203, 60000)],
    [unit(203, 90000), unit(205, 90000), unit(202, 90000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  const chosen = new Set(tr.filter(t => t.t === "AI_DECISION" && t.actor === z.id).map(t => t.chosen));
  ok("battle finishes", b.winner !== null && b.winner !== undefined, String(b.winner));
  ok("Dance of the Doomed World cast by the AI", chosen.has("灭世之舞"), [...chosen].join(","));
  ok("Trance turns played without an action", tr.some(t => t.t === "EXTRA_TURN" && t.reason === "恍惚") && tr.some(t => t.t === "ACTION_PREVENTED" && t.by.includes(M.TRANCE_ID)));
  ok("Wither applied and ticking", tr.some(t => t.t === "STATUS_APPLY" && t.status === M.WITHER_ID) && tr.some(t => t.t === "DAMAGE" && t.type === "INDIRECT" && t.src === z.id));
  ok("Ruin levels rise", tr.some(t => t.t === "STACKS_GAINED" && t.name === "毁灭"));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, z, installed, foes, allies } = await match(RED(), FOES());
  ok("BASE: nothing installed, no handler", installed.length === 0 && !b.bus.handlers.some((h: any) => h.id.startsWith("betting:557")));
  ok("BASE: no opening Ruin", !allies.some((m: any) => st(m, M.RUIN_ID)));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(z, "557_03").ir) === null && await M.KIT.afterCast!(b, z, sk(z, "557_01").ir, foes[0]) === false
    && M.KIT.target!(z, sk(z, "557_03").ir, foes) === null && M.KIT.ruleSkill!(b, z, () => 0) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-28b: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
