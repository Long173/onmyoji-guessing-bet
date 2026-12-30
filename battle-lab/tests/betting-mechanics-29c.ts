// tests/betting-mechanics-29c.ts — pool kit 初翎山风 357 Valiant Yamakaze (betting-valiant-yamakaze357.ts), MAX (betting) mode:
//   wiring, damage bonuses, Gale's gauge and three skills, freed-from-control bar, AoE cut, ally-crit bar, sealing,
//   unique effect, hand-written AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-29c.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, clearControls, setNote } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const Y = await import(R + "compile/betting-valiant-yamakaze357.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const RED = (extra: any = {}) => [unit(357, 40000, { efh: 10000, ...extra }), unit(202, 40000), unit(203, 40000)];
const BLUE = (extra: any = {}) => [203, 205, 202].map(id => unit(id, 900000, { atk: 1, spd: 50, ...extra }));
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t29c" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = Y.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, k: b.teams[0].members.find((e: any) => Y.isYamakaze(e)), installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const setGauge = (k: any, n: number) => setNote(k, "bet:357:gauge=", n);
const bar = (b: any, e: any) => Number(b.timeline.get(e.id).pos) / GOAL;
const setBar = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p * GOAL; };
const act = async (b: any, e: any, id: string, target: any, type = "NORMAL") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const hits = (tr: any[], src: any, dst: any) => tr.filter(t => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id).map(t => Number(t.final));
const has = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const plainHit = (ratio: number, def = 400) => 3000 * ratio * 300 / (300 + def);

sec("[0] Wiring");
{
  ok("kit in POOL_KITS", POOL_KITS.includes(Y.KIT));
  ok("coverage declares the three skills", ["357_01", "357_02", "357_03"].every(id => bettingKitSkillOf(id)?.module === "betting-valiant-yamakaze357.ts"));
  ok("AI rule declared", bettingAiRuleOf(357) === "betting-valiant-yamakaze357.ts" && !!Y.KIT.ruleSkill);
  const { b, k, installed } = await match(RED(), BLUE());
  const n = b.bus.handlers.length;
  Y.KIT.install!(b, b.allEntities());
  ok("installed for him, idempotent", installed.length === 1 && installed[0].entityId === k.id && b.bus.handlers.length === n);
  ok("inert bar rows removed from the IR", sk(k, "357_02").ir.timeline.length === 0);
  ok("gauge 20 at the start, no bar for it", Y.gaugeOf(k) === 20 && near(bar(b, k), 0), String(bar(b, k)));
}

sec("[1] Damage bonuses");
{
  const { b, k, foes } = await match(RED(), BLUE());
  setOrbs(b, k, 8);
  let h = hits(await act(b, k, "357_01", foes[0], "PSEUDO_TURN"), k, foes[0]);
  ok("basic 2 x 50%", h.length === 2 && h.every(v => near(v, plainHit(0.5), 1)), h.join());
  foes[1].hp = foes[1].maxHp * 0.4;
  h = hits(await act(b, k, "357_03", foes[1], "PSEUDO_TURN"), k, foes[1]);
  ok("skill 3: 4 x 75%, +30% on a target that lost 60%", h.length === 4 && near(h[0], plainHit(0.75) * 1.3, 2), h.join());
  ok("bonuses removed after the hits", !k.effects.some((e: any) => String(e.source).startsWith("bet:357:bonus")));
  const c = await match(RED({ cri: 100, crid: 200 }), BLUE());
  setGauge(c.k, 60);
  h = hits(await act(c.b, c.k, "357_01", c.foes[0]), c.k, c.foes[0]);
  ok("crit damage +60 points, gauge read before Gale's +40", near(h[0], 3000 * 0.5 * 300 / (300 + 400 * 0.65) * 2.6, 3), h.join());
}

sec("[2] Hunter's Eye and the gauge");
{
  const { b, k, foes } = await match(RED(), BLUE());
  foes[1].hp = foes[1].maxHp * 0.9;
  setBar(b, k, 0);
  await act(b, k, "357_01", foes[0]);
  ok("on the lowest HP ratio: -35% ATK / SPD / DEF", !!has(foes[1], Y.EYE_ID) && near(foes[1].prop("def"), 260) && near(foes[1].prop("spd"), 32.5) && near(foes[1].prop("atk"), 0.65));
  ok("2 bearer turns", has(foes[1], Y.EYE_ID)?.remaining === 2 && has(foes[1], Y.EYE_ID)?.def.durationPolicy === "TARGET_TURN");
  ok("gauge 20 -> 60, +40% bar", Y.gaugeOf(k) === 60 && near(bar(b, k), 0.4), String(bar(b, k)));
  foes[2].hp = foes[2].maxHp * 0.5;
  await act(b, k, "357_01", foes[0]);
  ok("one bearer: it moved", !has(foes[1], Y.EYE_ID) && !!has(foes[2], Y.EYE_ID) && near(foes[1].prop("def"), 400));
  ok("gauge capped at 100", Y.gaugeOf(k) === 100);
  setGauge(k, 20);
  await act(b, k, "357_01", foes[0]);
  ok("refresh does not double it", near(foes[2].prop("def"), 260));
  await act(b, foes[2], "202_01", k); await act(b, foes[2], "202_01", k);
  ok("gone after 2 bearer turns", !has(foes[2], Y.EYE_ID) && near(foes[2].prop("def"), 400));
  const g = Y.gaugeOf(k);
  await act(b, k, "357_01", foes[0], "PSEUDO_TURN");
  ok("no Gale in a pseudo turn", Y.gaugeOf(k) === g);
}

sec("[3] Feather Shelter");
{
  const { b, k, foes, allies } = await match(RED(), BLUE({ cri: 100 }));
  const a = allies[1];
  a.hp = a.maxHp * 0.1;
  await act(b, k, "357_01", foes[0]);
  const shield = () => (a.shields ?? []).filter((s: any) => !s.broken);
  ok("ally below 20%: shield 75% ATK, undispellable, +100% crit RES", shield().length === 1 && near(shield()[0].value, 2250) && shield()[0].dispellable === false && near(a.prop("critRes"), 1));
  ok("no Hunter's Eye that turn, gauge +40", !foes.some(f => has(f, Y.EYE_ID)) && Y.gaugeOf(k) === 60);
  let tr = await act(b, foes[0], "203_01", a, "PSEUDO_TURN");
  ok("enemy with 100% crit does not crit", tr.filter(t => t.t === "DAMAGE" && t.dst === a.id).every(t => !t.crit) && tr.some(t => t.t === "DAMAGE" && t.dst === a.id));
  await b.damage(foes[0], a, 100, "NORMAL");
  ok("hit absorbed, shield still up: crit RES stays", shield().length === 1 && !!has(a, Y.SHELTER_ID) && near(a.prop("critRes"), 1));
  await b.damage(foes[0], a, 6000, "NORMAL");
  ok("shield broken => crit RES gone", shield().length === 0 && !has(a, Y.SHELTER_ID) && near(a.prop("critRes"), 0));
  a.hp = a.maxHp * 0.1;
  setGauge(k, 20);
  await act(b, k, "357_01", foes[0]);
  await act(b, a, "202_01", foes[0]);
  ok("still there after 1 of the ally's turns", shield().length === 1 && !!has(a, Y.SHELTER_ID));
  await act(b, a, "202_01", foes[0]);
  ok("gone after 2", shield().length === 0 && !has(a, Y.SHELTER_ID));
}

sec("[4] Sky Strike");
{
  const { b, k, foes } = await match(RED(), BLUE());
  foes[0].hp = foes[0].maxHp * 0.5; foes[1].hp = foes[1].maxHp * 0.8;
  setGauge(k, 80); setBar(b, k, 0);
  let during: any = null;
  b.bus.register({ id: "t29c:watch", ownerId: 0, code: "BEFORE_DAMAGE", range: "ALL", priority: 0, passive: false,
    fn: async (ctx: any) => { if (ctx.input.target.id === foes[2].id) during = b.bus.suppressProvider(foes[2].id); } });
  const tr = await act(b, k, "357_01", foes[0]);
  const dmg = tr.filter(t => t.t === "DAMAGE" && t.src === k.id);
  ok("highest HP ratio enemy, lands after his 2 hits", dmg.length === 3 && dmg[2].dst === foes[2].id && dmg[0].dst === foes[0].id);
  ok("240% ATK", near(Number(dmg[2].final), plainHit(2.4), 2), String(dmg[2]?.final));
  ok("passives and souls off while it lands, back afterwards", during?.passive === true && during?.soul === true && !has(foes[2], Y.LIFT_ID) && !b.bus.suppressProvider(foes[2].id).passive);
  ok("gauge 80 -> 20, no bar", Y.gaugeOf(k) === 20 && near(bar(b, k), 0));
  setGauge(k, 79);
  await act(b, k, "357_01", foes[0]);
  ok("79 gauge => Hunter's Eye", Y.gaugeOf(k) === 100 && !!has(foes[0], Y.EYE_ID));
}

sec("[5] Freed from control");
{
  const { b, k, foes } = await match(RED(), BLUE());
  const stun = bearerTurnControl("stun");
  setGauge(k, 80); setBar(b, k, 0);
  k.addStatus(stun, foes[0].id, 1, 1, [], 1);
  await act(b, k, "357_01", foes[0]);
  ok("stunned: Gale stays home; freed at the turn end: +30% + 60 gauge", Y.gaugeOf(k) === 20 && near(bar(b, k), 0.9) && !foes.some(f => has(f, Y.LIFT_ID) || has(f, Y.EYE_ID)), bar(b, k) + "/" + Y.gaugeOf(k));
  setBar(b, k, 0); b.turn++;
  k.addStatus(stun, foes[0].id, 1, 3, [], 1);
  k.addStatus(bearerTurnControl("silence"), foes[0].id, 1, 3, [], 1);
  clearControls(b, k, k, "test"); await b.drainEvents();
  ok("two controls removed at once count once: +30% + 20 gauge", Y.gaugeOf(k) === 0 && near(bar(b, k), 0.5), String(bar(b, k)));
}

sec("[6] AoE cut and ally crits");
{
  const run = async (sealed: boolean) => {
    const m = await match([...RED().slice(0, 2), unit(215, 40000)], [unit(215, 900000, { atk: 1000, cri: 100, spd: 50 }), ...BLUE().slice(1)]);
    if (sealed) m.k.addStatus(markDef({ id: "t29c:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook), m.foes[0].id, 1, 9, [], 1);
    setOrbs(m.b, m.foes[0], 8); setBar(m.b, m.k, 0);
    const tr = await act(m.b, m.foes[0], "215_03", m.k, "PSEUDO_TURN");
    return { ...m, on: (e: any) => hits(tr, m.foes[0], e)[0] };
  };
  const a = await run(false), s = await run(true);
  ok("AoE damage halved", near(a.on(a.k) / a.on(a.allies[1]), 0.5, 1e-2), a.on(a.k) + "/" + a.on(a.allies[1]));
  const pushed = (m: any) => (m.b.trace as any[]).filter(t => t.t === "TIMELINE_SHIFT" && t.id === m.k.id && t.skill === "令").map(t => t.percent);
  ok("3 allies crit by one attack => +10% once", JSON.stringify(pushed(a)) === "[0.1]", JSON.stringify(pushed(a)));
  ok("sealed: full AoE damage, no bar", near(s.on(s.k) / s.on(s.allies[1]), 1, 1e-2) && pushed(s).length === 0);
  setGauge(s.k, 60);
  await act(s.b, s.k, "357_01", s.foes[1]);
  ok("sealed: Gale does not act", Y.gaugeOf(s.k) === 60 && !s.foes.some((f: any) => has(f, Y.EYE_ID)));
  setBar(a.b, a.k, 0);
  await act(a.b, a.foes[0], "215_01", a.allies[1], "PSEUDO_TURN");
  await act(a.b, a.foes[0], "215_01", a.allies[1], "PSEUDO_TURN");
  ok("two separate attacks => twice", pushed(a).length === 3, JSON.stringify(pushed(a)));
}

sec("[7] AI and unique effect");
{
  const { b, k, foes } = await match(RED(), BLUE());
  const costOf = (s: any) => Number(s?.ir?.orb?.cost ?? 0);
  setOrbs(b, k, 3);
  ok("3 onibi => skill 3", Y.KIT.ruleSkill!(b, k, costOf)!.skill.ir.id === "357_03");
  setOrbs(b, k, 2);
  ok("2 onibi => basic", Y.KIT.ruleSkill!(b, k, costOf)!.skill.ir.id === "357_01");
  foes[2].hp = foes[2].maxHp * 0.6;
  ok("skill 3 targets the lowest HP ratio", sk(k, "357_03").pickTarget(b, k, b.enemiesOf(k.teamId)).id === foes[2].id);
  const two = await match([unit(357, 40000), unit(357, 40000), unit(203, 40000)], BLUE());
  ok("one Gale per side", two.installed.length === 2 && Y.gaugeOf(two.allies[0]) === 20 && Y.gaugeOf(two.allies[1]) === 0
    && !two.b.bus.hasHandler("betting:357:gale:" + two.allies[1].id));
}

sec("[8] Full battle");
{
  const { b, k } = await match([unit(357, 40000, { spd: 130, cri: 80, efh: 100 }), unit(202, 40000), unit(203, 40000)], [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null);
  ok("AI casts skill 3 by the hand-written rule", tr.some(t => t.t === "AI_DECISION" && t.actor === k.id && t.chosen === "岚" && JSON.stringify(t).includes("初翎山风")));
  ok("Hunter's Eye and Sky Strike both used", [Y.EYE_ID, Y.LIFT_ID].every(id => tr.some(t => t.t === "STATUS_APPLY" && t.src === k.id && t.status === id)));
  ok("nobody left in the air", !b.allEntities().some((e: any) => has(e, Y.LIFT_ID)));
}

sec("[9] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), BLUE());
  ok("nothing installed, no handler, no gauge", installed.length === 0 && !b.bus.hasHandler("betting:357:gale:" + k.id) && Y.gaugeOf(k) === 0);
  ok("hooks inert", Y.KIT.damageHook!(sk(k, "357_03").ir) === null && Y.KIT.ruleSkill!(b, k, () => 0) === null && Y.KIT.target!(k, sk(k, "357_03").ir, b.enemiesOf(0)) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-29c: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
