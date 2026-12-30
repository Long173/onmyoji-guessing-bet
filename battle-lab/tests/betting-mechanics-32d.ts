// tests/betting-mechanics-32d.ts — pool kit 童男 212 Oguna (betting-dounan212.ts), MAX (betting) mode:
//   wiring + IR patches, Feather Blade (125%, -10% effect hit), Feather Robe block, Sacrifice of the Soul (revive all,
//   30% heal, +30% bar, self-sacrifice), AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-32d.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-dounan212.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const RED = (extra: any = {}) => [unit(212, 40000, extra), unit(202, 30000), unit(203, 30000)];
const BLUE = (extra: any = {}) => [unit(203, 900000, extra), unit(205, 800000, extra), unit(202, 700000, extra)];
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t32d" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const allies = b.teams[0].members as any[];
  return { b, d: allies.find((e: any) => M.isDounan(e)), installed, allies, foes: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
};
const kill = async (b: any, v: any, by: any) => { v.hp = 0; v.hpZero = true; await b.resolveLethal(v, by.id); await b.drainEvents(); };
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const blinds = (e: any) => e.statuses.filter((s: any) => s.def.id === M.BLIND_ID);
const seal = () => markDef({ id: "t32d:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["212_01", "212_02", "212_03"].every(id => bettingKitSkillOf(id)?.module === "betting-dounan212.ts"));
  ok("hand-written AI rule declared", bettingAiRuleOf(212) === "betting-dounan212.ts");
  const { b, d, installed } = await match(RED(), BLUE());
  ok("installed once", installed.length === 1 && installed[0].entityId === d.id);
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR: 212_01 125%, 212_03 cost 3 without compiled revive / heal", sk(d, "212_01").ir.damage[0].ratioMax === 125
    && sk(d, "212_03").ir.orb.cost === 3 && !sk(d, "212_03").ir.revive && sk(d, "212_03").ir.heal.length === 0);
}

sec("[1] Feather Blade: 125% ATK, -10% effect hit for 2 bearer turns");
{
  const { b, d, foes } = await match(RED({ efh: 10000 }), BLUE({ efh: 60 }));
  const f = foes[0], efh0 = f.prop("efh"), hp0 = f.hp;
  const want = d.prop("atk") * 1.25 * 300 / (300 + f.prop("def"));
  await cast(b, d, "212_01", f);
  ok("125% ATK", near(hp0 - f.hp, want, 1e-3), `${hp0 - f.hp} / ${want}`);
  ok("effect hit -0.1, 2 turns", near(f.prop("efh"), efh0 - 0.1) && blinds(f)[0]?.remaining === 2, String(f.prop("efh") - efh0));
  await cast(b, d, "212_01", f);
  ok("refresh does not stack", blinds(f).length === 1 && near(f.prop("efh"), efh0 - 0.1), String(f.prop("efh") - efh0));
  await cast(b, f, "203_01", d, "NORMAL");
  ok("one bearer turn later: 1 left", blinds(f)[0]?.remaining === 1);
  await cast(b, f, "203_01", d, "NORMAL");
  ok("two bearer turns later: gone, effect hit restored", blinds(f).length === 0 && near(f.prop("efh"), efh0));
  const r = await match(RED(), BLUE({ efr: 1000000 }));
  await cast(r.b, r.d, "212_01", r.foes[0]);
  ok("can be resisted", blinds(r.foes[0]).length === 0);
}

sec("[2] Feather Robe: blocks 5% max HP per hit, at most 40% of the hit");
{
  const { b, d, foes } = await match(RED(), BLUE());
  ok("pure: 10000 max HP: 1000 => 400, 2000 => 500", near(M.blockedBy(10000, 1000), 400) && near(M.blockedBy(10000, 2000), 500));
  const hit = async (mult: number) => {
    d.hp = d.maxHp;
    const raw = 3000 * mult;
    await b.damage(foes[0], d, raw, "TRUE", 1, null);
    return { raw, lost: d.maxHp - d.hp };
  };
  const small = await hit(1);
  ok("small hit: 40% blocked", near(small.lost, small.raw * 0.6, 1e-3), JSON.stringify(small));
  const again = await hit(1);
  ok("second hit: still exactly 40% (nothing piles up)", near(again.lost, small.lost, 1e-3) && d.shields.length === 0, JSON.stringify(again));
  const big = await hit(20);
  ok("big hit: 5% max HP blocked", near(big.lost, big.raw - d.maxHp * 0.05, 1e-3), JSON.stringify(big));
  d.hp = d.maxHp;
  b.lose(d, 1000);
  ok("HP loss is not blocked", near(d.maxHp - d.hp, 1000));
  d.addStatus(seal(), foes[1].id, 1, 5, [], 1);
  const sealed = await hit(1);
  ok("passive suppression seals it", near(sealed.lost, sealed.raw, 1e-3), JSON.stringify(sealed));
}

sec("[3] Sacrifice of the Soul");
{
  const { b, d, allies, foes } = await match(RED(), BLUE());
  await kill(b, allies[1], foes[0]); await kill(b, allies[2], foes[0]);
  setOrbs(b, d, 3);
  await cast(b, d, "212_03", d);
  ok("both allies revived", allies[1].alive && allies[2].alive && !allies[1].dead);
  ok("each at 30% of his max HP", [allies[1], allies[2]].every(a => near(a.hp, Math.min(a.maxHp, 1 + d.maxHp * 0.3), 1e-3)), `${allies[1].hp} / ${d.maxHp * 0.3}`);
  ok("each at +30% bar", [allies[1], allies[2]].every(a => near(pos(b, a), GOAL * 0.3)), String(pos(b, allies[1]) / GOAL));
  ok("he is dead, off the bar, 3 onibi paid", d.dead && !d.alive && !b.timeline.get(d.id) && b.teams[0].orbs.current === 0);
  ok("no kill credited", !(b.trace as any[]).some(t => t.t === "DEATH" && t.id === d.id && t.killer !== null));
  ok("he can be revived later", await b.revive(d, 1) === true);

  const r = await match(RED(), BLUE());
  await kill(r.b, r.allies[1], r.foes[0]);
  r.allies[2].hp = 100;
  r.b.bus.register({ id: "t32d:prevent", ownerId: 0, code: EV.DEATH_PREVENTION, range: "ALL", priority: 0, passive: false,
    fn: async (h: any) => { if (h.target.id === r.d.id) { h.prevented = true; h.target.hp = 1; h.target.hpZero = false; } } });
  setOrbs(r.b, r.d, 3);
  await cast(r.b, r.d, "212_03", r.d);
  ok("living ally: no heal", near(r.allies[2].hp, 100));
  ok("defeat prevention does not stop the sacrifice", r.d.dead);

  const s = await match(RED(), BLUE());
  await kill(s.b, s.allies[1], s.foes[0]);
  setOrbs(s.b, s.d, 2);
  await cast(s.b, s.d, "212_03", s.foes[0]);
  ok("onibi-short: basic only, no revive, no sacrifice", s.d.alive && s.allies[1].dead);
}

sec("[4] AI");
{
  const { b, d, allies, foes } = await match(RED(), BLUE());
  const costOf = (s: any) => Number(s?.ir?.orb?.cost ?? s?.cost ?? 0);
  const pick = () => M.KIT.ruleSkill!(b, d, costOf)!.skill.ir.id;
  setOrbs(b, d, 8);
  ok("nobody dead => Feather Blade", pick() === "212_01");
  await kill(b, allies[1], foes[0]);
  setOrbs(b, d, 3);
  ok("dead ally, 3 onibi => Sacrifice of the Soul", pick() === "212_03");
  setOrbs(b, d, 2);
  ok("dead ally, 2 onibi => Feather Blade", pick() === "212_01");
  setOrbs(b, d, 3);
  allies[1].reviveBlocked = true;
  ok("dead ally that cannot be revived => Feather Blade", pick() === "212_01");
}

sec("[5] Full battle");
{
  const { b, d } = await match([unit(212, 60000), unit(202, 9000), unit(203, 9000)], [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter(t => t.t === "AI_DECISION" && t.actor === d.id);
  ok("AI rows hand-written", dec.length > 0 && dec.every(t => JSON.stringify(t).includes("童男:")), JSON.stringify(dec[0] ?? {}).slice(0, 200));
  const at = (p: (t: any) => boolean) => tr.findIndex(p);
  const ult = at(t => t.t === "SKILL_CAST" && t.actor === d.id && t.skill === "魂之祭献");
  const firstDeath = at(t => t.t === "DEATH" && t.id !== d.id && t.id < 200);
  ok("ult cast only after an ally fell", ult > firstDeath && firstDeath >= 0, `${firstDeath} < ${ult}`);
  ok("then ally revived and he fell", tr.slice(ult).some(t => t.t === "REVIVE") && tr.slice(ult).some(t => t.t === "DEATH" && t.id === d.id && t.killer === null));
  const tgt = tr.filter(t => t.t === "AI_TARGET" && t.actor === d.id && t.skill === "羽刃");
  ok("KB target rule kept on the basic", tgt.length > 0 && tgt.every(t => t.rule === "优先选择血量低于20%的单位"));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, d, installed } = await match(RED(), BLUE());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:212:robe:" + d.id));
  ok("BASE: hooks inert", M.KIT.ruleSkill!(b, d, () => 0) === null && await M.KIT.afterCast!(b, d, sk(d, "212_03").ir, d) === false && d.alive);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-32d: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
