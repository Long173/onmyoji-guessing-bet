// tests/betting-mechanics-33d.ts — pool kit 巫蛊师 216 Kodokushi (betting-kodokushi216.ts), MAX (betting) mode: wiring + IR patches,
//   Gu Corrosion (chance, 3 bearer turns, not from the basic), +20% basic damage, puppets (who, stats, skill, revive block, end of
//   the battle with only puppets left), suppression, two copies, AI, full battles; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-33d.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, controlsOn } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-kodokushi216.ts");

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
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t33d" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isKodokushi(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(216, 40000, { efh: 10000, ...extra }), unit(200, 40000), unit(203, 40000)];
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(200, 700000, extra)];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const act = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
/** One empty own turn of `e` (its statuses tick) in which `during` runs before the action ends. */
const idle = (name: string, during?: () => void) => ({ name, cost: 0, ir: { id: "t", damage: [] }, execute: async () => { during?.(); } });
const turn = async (b: any, e: any, during?: () => void) => {
  const mark = b.trace.length;
  b.turn++;
  await b.runPseudoTurn(e, "NORMAL", { skill: idle("t33d", during), target: e });
  return (b.trace as any[]).slice(mark);
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const pct = (t: any, k: any) => Math.round(t.breakdown.base / k.prop("atk") * 1000) / 10;
const pcts = (tr: any[], k: any, v: any) => hitsOn(tr, k, v).map(t => pct(t, k)).join();
const mods = (t: any) => Number(t.breakdown.modifiers.product);
const stun = (src: any, v: any) => v.addStatus(bearerTurnControl("stun"), src.id, 1, 2, [], 1);
const NEVER_MISS = { efh: 100000 };
const puppets = (b: any, team = 0): any[] => (b.teams[team].summons ?? []).filter((s: any) => s.alive && M.isPuppet(s));
const gu = (k: any, v: any) => v.addStatus(M.guDef(), k.id, 1, 3, [], 1);
const kill = async (b: any, src: any, v: any) => { await b.damage(src, v, 1e9, "NORMAL", 1, null); await b.drainEvents(); };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["216_01", "216_02", "216_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kodokushi216.ts"));
  ok("KB AI rows kept (no hand-written rule)", bettingAiRuleOf(216) === null && !M.KIT.ruleSkill);
  const { b, k, installed } = await match(RED(), FOES3());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("costs 0 / 2", sk(k, "216_01").ir.orb.cost === 0 && sk(k, "216_03").ir.orb.cost === 2);
}

sec("[1] 魔蛊毒爆: 131% on all, 40% base chance of Gu for 3 of the bearer's turns");
{
  const { b, k, foes } = await match(RED(NEVER_MISS), FOES3());
  setOrbs(b, k, 2);
  const tr = await act(b, k, "216_03", foes[0]);
  ok("131% on each enemy", foes.every(f => pcts(tr, k, f) === "131"), foes.map(f => pcts(tr, k, f)).join(" | "));
  ok("Gu on all with a huge effect hit", foes.every(f => f.hasStatus(M.GU_ID)));
  ok("no compiled Gu", !b.trace.some((t: any) => t.t === "STATUS_APPLY" && t.status === "2163_1"));
  for (let i = 0; i < 4; i++) await turn(b, k);
  await turn(b, foes[0]); await turn(b, foes[0]);
  ok("on after 4 turns of Kodokushi and 2 of the bearer", foes[0].hasStatus(M.GU_ID));
  await turn(b, foes[0]);
  ok("gone after the bearer's 3rd turn, others keep theirs", !foes[0].hasStatus(M.GU_ID) && foes[1].hasStatus(M.GU_ID));
  let hit = 0;
  const low = await match(RED({ efh: 0 }), FOES3({ efr: 0 }), 5);
  for (let i = 0; i < 150; i++) {
    low.foes.forEach(f => { f.hp = f.maxHp; });
    setOrbs(low.b, low.k, 2);
    await act(low.b, low.k, "216_03", low.foes[0]);
    for (const f of low.foes) for (const s of f.statuses.filter((x: any) => x.def.id === M.GU_ID)) { hit++; f.expireStatus(s); }
  }
  ok("about 40% without effect hit", hit / 450 > 0.33 && hit / 450 < 0.47, String(hit / 450));
}

sec("[2] 施蛊: 120%, +20% damage on a Gu bearer, applies no Gu");
{
  const { b, k, foes } = await match(RED(NEVER_MISS), FOES3());
  const plain = hitsOn(await act(b, k, "216_01", foes[0]), k, foes[0]);
  ok("120%", plain.length === 1 && pct(plain[0], k) === 120);
  ok("no Gu applied", !foes[0].statuses.some((s: any) => s.def.id === M.GU_ID || s.def.id === "2163_1"));
  gu(k, foes[0]);
  const more = hitsOn(await act(b, k, "216_01", foes[0]), k, foes[0]);
  ok("x 1.2 on a bearer", near(more[0].final / plain[0].final, 1.2, 0.001), String(more[0].final / plain[0].final));
}

sec("[3] A Gu bearer that falls becomes a puppet");
{
  const { b, k, foes, allies } = await match(RED(), FOES3({ spd: 77, def: 321 }));
  await kill(b, k, foes[2]);
  ok("no Gu: no puppet", puppets(b).length === 0);
  gu(k, foes[0]);
  await kill(b, allies[1], foes[0]);
  const [p] = puppets(b);
  ok("puppet on Kodokushi's side, whoever kills", puppets(b).length === 1 && p.teamId === k.teamId);
  ok("30% of Kodokushi's HP, 50% of the ATK", near(p.maxHp, k.maxHp * 0.3, 1) && near(p.hp, p.maxHp, 1) && near(p.prop("atk"), k.prop("atk") * 0.5, 1), p.maxHp / k.maxHp + " / " + p.prop("atk") / k.prop("atk"));
  ok("SPD and DEF of the defeated unit", near(p.prop("spd"), foes[0].base.spd) && near(p.prop("def"), foes[0].base.def, 1), p.prop("spd") + "/" + foes[0].base.spd);
  ok("does not count for victory, takes no slot, no onibi gauge", !p.caps.countsForVictory && !p.caps.occupiesSummonSlot && !p.caps.advancesOrbGauge);
  const mark = b.trace.length;
  await b.runTurn(p, "NORMAL");
  await b.drainEvents();
  const tr = b.trace.slice(mark) as any[];
  const basic = foes[0].skills.find((s: any) => s.cost === 0).ir;
  const ratio = basic.damage[0].ratioMax ?? basic.damage[0].ratio;
  ok("its turn: basic attack on the enemy", hitsOn(tr, p, foes[1]).length === Math.max(1, basic.hits ?? 1) && pct(hitsOn(tr, p, foes[1])[0], p) === ratio, pcts(tr, p, foes[1]) + " vs " + ratio);
  ok("the enemy can target it", b.enemiesOf(1).some((e: any) => e.id === p.id));
  ok("the defeated unit cannot be revived while the puppet stands", foes[0].reviveBlocked === true);
  await kill(b, foes[1], p);
  ok("puppet destroyed: revive possible again, no new puppet", puppets(b).length === 0 && foes[0].reviveBlocked === false);
}

sec("[4] Several puppets; summons, sealed or fallen Kodokushi give none");
{
  const { b, k, foes } = await match(RED(), FOES3());
  gu(k, foes[0]); gu(k, foes[1]);
  await kill(b, k, foes[0]);
  await kill(b, k, foes[1]);
  ok("2 puppets, different ids", puppets(b).length === 2 && new Set(b.allEntities().map((e: any) => e.id)).size === b.allEntities().length);
  const seal = markDef({ id: "t33d:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  const s = await match(RED(), FOES3());
  s.k.addStatus(seal, s.foes[1].id, 1, 99, [], 1);
  gu(s.k, s.foes[0]);
  await kill(s.b, s.allies[1], s.foes[0]);
  ok("sealed: none", puppets(s.b).length === 0);
  const d = await match(RED(), FOES3());
  gu(d.k, d.foes[0]);
  await kill(d.b, d.foes[1], d.k);
  await kill(d.b, d.allies[1], d.foes[0]);
  ok("Kodokushi already fallen: none", puppets(d.b).length === 0);
}

sec("[5] Two copies: the one whose Gu it is owns the puppet, one puppet per defeat");
{
  const { b, foes, allies } = await match([unit(216, 40000), unit(216, 40000, { atk: 6000 }), unit(200, 40000)], FOES3());
  gu(allies[1], foes[0]);
  await kill(b, allies[2], foes[0]);
  ok("ATK of the second copy", puppets(b).length === 1 && near(puppets(b)[0].prop("atk"), allies[1].prop("atk") * 0.5, 1));
  gu(allies[0], foes[1]); gu(allies[1], foes[1]);
  await kill(b, allies[2], foes[1]);
  ok("both Gu: a single puppet", puppets(b).length === 2);
}

sec("[6] Only puppets left: the battle ends, the other side wins");
{
  const { b, k, foes, allies } = await match(RED(), FOES3());
  gu(k, foes[0]);
  await kill(b, k, foes[0]);
  for (const a of allies) { a.hp = 1; a.base.def = 0; }
  foes[1].base.atk = 5000; foes[2].base.atk = 5000;
  foes[1].base.spd = 300; foes[2].base.spd = 290;
  const p = puppets(b)[0];
  p.hp = p.maxHp = 1e9;
  await b.run();
  ok("winner = the enemy side while the puppet still stands", b.winner === 1 && p.alive && allies.every(a => a.dead), "winner " + b.winner + " in " + b.turn);
}

sec("[7] AI and full battles");
{
  const decide = async (orbs: number) => {
    const { b, k } = await match(RED(), FOES3());
    setOrbs(b, k, orbs);
    const mark = b.trace.length;
    await b.runTurn(k, "NORMAL");
    return (b.trace.slice(mark) as any[]).find((t: any) => t.t === "AI_DECISION" && t.actor === k.id)?.chosen;
  };
  ok("2 onibi => 魔蛊毒爆", await decide(2) === "魔蛊毒爆");
  ok("no onibi => 施蛊", await decide(0) === "施蛊");
  let made = 0;
  for (const both of [false, true]) for (const seed of [3, 4, 5]) {
    const { b } = await match([unit(216, 30000, { spd: 130, cri: 60, efh: 200 }), unit(200, 30000), unit(203, 30000)],
      [both ? unit(216, 30000, { spd: 128, cri: 60, efh: 200 }) : unit(215, 30000), unit(205, 30000), unit(203, 30000)], seed, false);
    await b.run();
    made += [0, 1].reduce((n, t) => n + (b.teams[t].summons ?? []).filter((s: any) => M.isPuppet(s)).length, 0);
    ok((both ? "mirror" : "one side") + " seed " + seed + ": battle finishes", b.winner !== undefined && b.winner !== null, b.winner + " in " + b.turn);
  }
  ok("puppets appeared in these battles", made > 0, String(made));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.handlers.some((h: any) => String(h.id).startsWith("betting:216:")));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(k, "216_01").ir) === null && (await M.KIT.afterCast!(b, k, sk(k, "216_03").ir)) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-33d: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
