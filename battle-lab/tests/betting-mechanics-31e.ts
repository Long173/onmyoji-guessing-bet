// tests/betting-mechanics-31e.ts — pool kit 彼岸花 288 Higanbana (betting-higanbana288.ts), MAX (betting) mode:
//   wiring + IR patches, Sea of Flowers (start, damage per stack, decay, cap by HP, 25% lines), Blood Sea of Flowers
//   (stacks, conditional shield, duration), passive suppression, one per side, AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31e.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-higanbana288.ts");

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
const RED = (extra: any = {}) => [unit(288, 40000, extra), unit(202, 30000), unit(203, 30000)];
const FOES = () => [weak(203, 900000), weak(205, 800000), weak(202, 700000)];
async function match(red: any[] = RED(), blue: any[] = FOES(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31e" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, h: b.teams[0].members[0] as any, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target }); await b.drainEvents(); };
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const live = (e: any) => (e.shields ?? []).filter((s: any) => !s.broken);
const DEF = 300 / 700;
/** Raw damage that removes `share` of the unit's max HP. */
const hurt = async (b: any, src: any, dst: any, share: number) => {
  await b.damage(src, dst, dst.maxHp * share / (300 / (300 + dst.prop("def"))), "NORMAL");
  await b.drainEvents();
};
const turnStart = async (b: any, e: any, type = "NORMAL") => { await b.bus.dispatch("TURN_START", { actor: e, type }, e.id, e.teamId, (id: number) => b.teamOf(id)); await b.drainEvents(); };
const turnEnd = async (b: any, e: any) => { await b.bus.dispatch("TURN_END", { actor: e, type: "NORMAL" }, e.id, e.teamId, (id: number) => b.teamOf(id)); await b.drainEvents(); };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["288_01", "288_02", "288_03"].every(id => bettingKitSkillOf(id)?.module === "betting-higanbana288.ts"));
  ok("hand-written AI declared", bettingAiRuleOf(288) === "betting-higanbana288.ts");
  const { b, h, installed } = await match();
  ok("installed once", installed.length === 1 && installed[0].entityId === h.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: compiled layer field / shield / stack grant removed", !sk(h, "288_02").ir.layerField && sk(h, "288_02").ir.damage.length === 0
    && sk(h, "288_03").ir.shield.length === 0 && !sk(h, "288_03").ir.grantLayers);
  ok("IR: basic 125%, Blood Sea costs 3", sk(h, "288_01").ir.damage[0].ratioMax === 125 && sk(h, "288_03").ir.orb.cost === 3);
}

sec("[1] Field damage and decay");
{
  const { b, h, foes, allies } = await match();
  ok("battle start: 3 stacks", M.layersOf(h) === 3);
  const per = h.prop("atk") * 0.48 * DEF;
  let hp = foes[0].hp;
  await turnStart(b, foes[0]);
  ok("enemy turn start: 3 x 48% ATK", near(hp - foes[0].hp, per * 3, 1e-3), String(hp - foes[0].hp));
  ok("only the acting enemy is hit", foes[1].hp === foes[1].maxHp);
  await turnStart(b, allies[1]);
  ok("ally turn: nothing", allies[1].hp === allies[1].maxHp && M.layersOf(h) === 3);
  await turnStart(b, h);
  ok("own turn: 2 stacks", M.layersOf(h) === 2);
  hp = foes[1].hp;
  await turnStart(b, foes[1], "NEW_TURN");
  ok("extra turn: 2 x 48% ATK", near(hp - foes[1].hp, per * 2, 1e-3));
  await turnStart(b, h); await turnStart(b, h);
  ok("never below 1 stack", M.layersOf(h) === 1);
  hp = foes[0].hp;
  await b.runPseudoTurn(foes[0], "PSEUDO_TURN", { skill: sk(foes[0], "203_01"), target: h });
  ok("pseudo turn: no field damage", foes[0].hp === hp);
  const r = await match(RED({ cri: 100 }));
  hp = r.foes[0].hp;
  await turnStart(r.b, r.foes[0]);
  ok("field damage can crit", hp - r.foes[0].hp > per * 3 * 1.2, String((hp - r.foes[0].hp) / (per * 3)));
}

sec("[2] Cap by HP and 25% lines");
{
  const { b, h, foes } = await match();
  const at = (r: number) => { h.hp = h.maxHp * r; const c = M.layerCap(h); h.hp = h.maxHp; return c; };
  ok("cap 3 / 3 / 4 / 5 / 6", [1, 0.76, 0.75, 0.5, 0.25].map(at).join() === "3,3,4,5,6");
  await hurt(b, foes[0], h, 0.2);
  ok("80% HP: no line, no stack, no shield", M.layersOf(h) === 3 && live(h).length === 0);
  await hurt(b, foes[0], h, 0.1);
  ok("70% HP: 4 stacks", M.layersOf(h) === 4);
  ok("shield 28% of the lost HP, undispellable", live(h).length === 1 && near(live(h)[0].value, h.maxHp * 0.3 * 0.28, 1e-3) && live(h)[0].dispellable === false, String(live(h)[0]?.value / h.maxHp));
  await turnEnd(b, h);
  ok("shield still there after 1 own turn", live(h).length === 1);
  await turnEnd(b, h);
  ok("shield gone after 2 own turns", live(h).length === 0);
  await hurt(b, foes[0], h, 0.5);
  ok("70% -> 20%: two lines, 6 stacks, one shield", M.layersOf(h) === 6 && live(h).length === 1 && near(live(h)[0].value, h.maxHp * 0.8 * 0.28, 1e-3));
  await b.heal(h, h, h.maxHp); await b.drainEvents();
  ok("healed to full: trimmed to 3", M.layersOf(h) === 3, String(M.layersOf(h)));
  live(h).forEach((s: any) => { s.broken = true; });
  b.lose(h, h.maxHp * 0.3); await b.drainEvents();
  ok("HP loss crosses the 75% line too", M.layersOf(h) === 4 && live(h).length === 1);
  const k = await match();
  await hurt(k.b, k.foes[0], k.h, 5);
  await turnStart(k.b, k.foes[0]);
  ok("defeated: no field damage", !k.h.alive && k.foes[0].hp === k.foes[0].maxHp);
}

sec("[3] Blood Sea of Flowers");
{
  const run = async (hp: number, layers: number, orbs = 8) => {
    const m = await match();
    m.h.hp = m.h.maxHp * hp;
    m.h.notes = m.h.notes.filter((n: string) => !n.startsWith("betting:288:layers=")).concat("betting:288:layers=" + layers);
    setOrbs(m.b, m.h, orbs);
    await cast(m.b, m.h, "288_03", m.foes[0]);
    return m;
  };
  const a = await run(1, 1);
  ok("full HP: 1 + 2 = 3 stacks, no shield, 3 onibi paid", M.layersOf(a.h) === 3 && live(a.h).length === 0 && a.b.teams[0].orbs.current === 5);
  const a2 = await run(0.6, 1);
  ok("60% HP: +2 stacks, shield 28% of 40%", M.layersOf(a2.h) === 3 && live(a2.h).length === 1 && near(live(a2.h)[0].value, a2.h.maxHp * 0.4 * 0.28, 1e-3));
  const a3 = await run(0.4, 1);
  ok("40% HP: +3 stacks", M.layersOf(a3.h) === 4);
  const big = live(a3.h)[0].value;
  a3.h.hp = a3.h.maxHp * 0.7;
  setOrbs(a3.b, a3.h, 3);
  await cast(a3.b, a3.h, "288_03", a3.foes[0]);
  ok("recast: one shield, the larger kept, 4 stacks (cap)", live(a3.h).length === 1 && near(live(a3.h)[0].value, big, 1e-3) && M.layersOf(a3.h) === 4);
  const a4 = await run(0.4, 1, 0);
  ok("onibi-short: basic attack, no stack, no shield", M.layersOf(a4.h) === 1 && live(a4.h).length === 0 && a4.foes[0].hp < a4.foes[0].maxHp);
}

sec("[4] Passive suppression, one per side");
{
  const { b, h, foes } = await match();
  const seal = markDef({ id: "t31e:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  h.addStatus(seal, foes[1].id, 1, 5, [], 1);
  await turnStart(b, foes[0]);
  await hurt(b, foes[0], h, 0.3);
  ok("sealed: no field damage, no stack, no shield", foes[0].hp === foes[0].maxHp && M.layersOf(h) === 3 && live(h).length === 0);
  const t = await match([unit(288, 40000), unit(288, 40000), unit(203, 30000)]);
  const hp = t.foes[0].hp;
  await turnStart(t.b, t.foes[0]);
  ok("two Higanbana: one field", near(hp - t.foes[0].hp, t.h.prop("atk") * 0.48 * 3 * DEF, 1e-3));
  setOrbs(t.b, t.h, 8);
  const pick = (e: any) => M.KIT.ruleSkill!(t.b, e, () => 3)!.skill.ir.id;
  ok("two Higanbana, full HP: basic", pick(t.h) === "288_01");
  t.h.hp = t.h.maxHp * 0.6;
  ok("two Higanbana, 60% HP: Blood Sea", pick(t.h) === "288_03");
}

sec("[5] AI and full battle");
{
  const { b, h } = await match();
  const pick = () => M.KIT.ruleSkill!(b, h, () => 3)!.skill.ir.id;
  setOrbs(b, h, 3);
  ok("3 onibi: Blood Sea of Flowers", pick() === "288_03");
  setOrbs(b, h, 2);
  ok("2 onibi: Flower of Death", pick() === "288_01");
  const f = await match([unit(288, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)], [unit(203, 60000), unit(205, 60000), unit(202, 60000)], 3, false);
  await f.b.run();
  const tr = f.b.trace as any[];
  ok("battle finishes", f.b.winner !== undefined && f.b.winner !== null, String(f.b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === f.h.id);
  ok("AI chose Blood Sea of Flowers", dec.some((x: any) => x.chosen === "血之花海"), [...new Set(dec.map((x: any) => x.chosen))].join(","));
  const tgt = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === f.h.id && x.skill === "死亡之花");
  ok("basic target rule compiled", tgt.length > 0 && tgt.every((x: any) => x.rule === "优先选择血量低于20%的单位"), String(tgt.length));
  ok("field damage dealt", tr.some((x: any) => x.t === "LAYER_FIELD_DAMAGE" && x.owner === f.h.id));
  const layers = tr.filter((x: any) => x.t === "LAYER_FIELD_SET").map((x: any) => x.after);
  ok("stacks always within 1..6", layers.length > 0 && layers.every((n: number) => n >= 1 && n <= 6), layers.join(","));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, h, installed } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:288:turn:" + h.id) && M.layersOf(h) === 0);
  ok("BASE: IR untouched, hooks inert", !!sk(h, "288_02").ir.layerField && M.KIT.ruleSkill!(b, h, () => 0) === null && M.KIT.afterCast!(b, h, sk(h, "288_03").ir) === false);
  setSkillLevelMode("MAX");
}

console.log("\nbetting-mechanics-31e: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
