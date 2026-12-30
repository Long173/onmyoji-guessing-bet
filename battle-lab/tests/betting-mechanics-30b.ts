// tests/betting-mechanics-30b.ts — pool kit 龙吟铃鹿御前 568 Draconic Suzuka Gozen (betting-draconic-suzuka568.ts), MAX mode:
//   wiring, 麓魂 (grants, 155% initial ATK for one attack), fixed damage on absorption, shield defense, 远征 (3 x 80%, crit DMG,
//   debuff immunity), compiled AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30b.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, stacksOn, applyContested } = await import(R + "compile/betting-shared.ts");
const S = await import(R + "compile/betting-draconic-suzuka568.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps;

const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId, stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds: [] as number[],
});
const RED = (extra: any = {}) => [unit(568, 60000, extra), unit(202, 30000), unit(203, 30000)];
const BLUE = (hp = 900000) => [203, 205, 202].map(id => unit(id, hp, { atk: 1000, spd: 50 }));
async function match(red = RED(), blue = BLUE(), o: { startup?: boolean; seed?: number } = {}) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30b" }, red, blue } as any, { seed: o.seed ?? 1, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = S.KIT.install!(b, b.allEntities());
  if (o.startup !== false) await b.runStartup();
  const allies = b.teams[0].members as any[], foes = b.teams[1].members as any[];
  return { b, installed, allies, foes, s: allies[0] };
}
const sk = (e: any, id: string) => e.skills.find((x: any) => x.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const hits = (tr: any[], src: any, dst: any, type = "NORMAL") => tr.filter(t => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id && t.type === type);
const shield = (e: any, value: number) => e.addShield({ value, sourceId: e.id, dispellable: true, tag: "t30b" });
const souls = (e: any) => stacksOn(e, S.SOUL_ID);
const DEF = 300 / 700;

setSkillLevelMode("MAX");

sec("[0] Wiring");
{
  const { b, s, installed } = await match();
  ok("kit listed in POOL_KITS", POOL_KITS.includes(S.KIT));
  ok("coverage declares all three skills", ["568_01", "568_02", "568_03"].every(id => bettingKitSkillOf(id)?.module === "betting-draconic-suzuka568.ts"));
  ok("installed for her only", installed.length === 1 && installed[0].entityId === s.id);
  const n = b.bus.handlers.length;
  S.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: 120%; 2 onibi, 3 x 80%", sk(s, "568_01").ir.damage[0].ratioMax === 120 && sk(s, "568_03").ir.orb.cost === 2 && sk(s, "568_03").ir.hits === 3 && sk(s, "568_03").ir.damage[0].ratioMax === 80);
  ok("IR: passive has no compiled damage", sk(s, "568_02").ir.damage.length === 0);
}

sec("[1] 麓魂: grants and the ATK raise");
{
  const { b, s, allies, foes } = await match();
  const a = allies[1];
  ok("battle start: 3 on the other allies, none on her or the enemies", souls(a) === 3 && souls(allies[2]) === 3 && souls(s) === 0 && foes.every((f: any) => souls(f) === 0));
  const id = a.skills.find((x: any) => x.cost === 0).ir.id;
  const ratio = sk(a, id).ir.damage[0].ratioMax / 100;
  let tr = await cast(b, a, id, foes[0]);
  ok("attack at 155% initial ATK, 1 stack used", near(hits(tr, a, foes[0])[0].applied, 3000 * 1.55 * ratio * DEF, 0.5) && souls(a) === 2, JSON.stringify([hits(tr, a, foes[0])[0].applied, souls(a)]));
  ok("ATK back to normal after the attack", near(a.prop("atk"), 3000));
  a.addModifier({ prop: "atk", value: 0.3, mode: "ADD_RATE", source: "t30b:buff" });
  tr = await cast(b, a, id, foes[0]);
  ok("with +30% ATK: still raised TO 155%", near(hits(tr, a, foes[0])[0].applied, 3000 * 1.55 * ratio * DEF, 0.5));
  a.addModifier({ prop: "atk", value: 0.5, mode: "ADD_RATE", source: "t30b:buff" });
  tr = await cast(b, a, id, foes[0]);
  ok("already at 180%: no change, stack still used", near(hits(tr, a, foes[0])[0].applied, 3000 * 1.8 * ratio * DEF, 0.5) && souls(a) === 0);
  a.removeModifiersBySource("t30b:buff");
  tr = await cast(b, a, id, foes[0]);
  ok("no stack left: plain attack", near(hits(tr, a, foes[0])[0].applied, 3000 * ratio * DEF, 0.5));
  await cast(b, allies[2], "203_01", foes[0], "NORMAL");
  ok("an ally's turn does not refill", souls(a) === 0);
  await cast(b, s, "568_01", foes[0], "NORMAL");
  ok("her turn start refills to 3 (cap 3)", souls(a) === 3 && souls(allies[2]) === 3 && souls(s) === 0);
  const seal = markDef({ id: "t30b:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook);
  await cast(b, a, id, foes[0]);
  s.addStatus(seal, foes[0].id, 1, 9, [], 1);
  await cast(b, s, "568_01", foes[0], "NORMAL");
  ok("passive suppression stops the refill", souls(a) === 2, String(souls(a)));
}

sec("[2] Absorbed damage => fixed damage ignoring shields");
{
  const { b, s, foes } = await match();
  const cap = 3000 * 1.2;
  let tr = await cast(b, s, "568_01", foes[0]);
  ok("120% ATK; no shield: no fixed damage", near(hits(tr, s, foes[0])[0].applied, 3600 * DEF, 0.5) && hits(tr, s, foes[0], "FIXED").length === 0);
  const sh = shield(foes[0], 100000), hp0 = foes[0].hp;
  tr = await cast(b, s, "568_01", foes[0]);
  ok("fully absorbed: 120% initial ATK (cap) on the HP, shield only loses the hit", near(hp0 - foes[0].hp, cap) && near(100000 - sh.value, 3600 * DEF, 0.5) && !sh.broken, JSON.stringify([hp0 - foes[0].hp, sh.value]));
  foes[1].maxHp = 20000; foes[1].hp = 20000;
  shield(foes[1], 100);
  tr = await cast(b, s, "568_01", foes[1]);
  ok("partly absorbed: 10% max HP", hits(tr, s, foes[1], "FIXED").length === 1 && near(hits(tr, s, foes[1], "FIXED")[0].applied, 2000));
  setOrbs(b, s, 8);
  tr = await cast(b, s, "568_03", foes[0]);
  ok("远征: once per absorbed hit (3)", hits(tr, s, foes[0], "FIXED").length === 3 && hits(tr, s, foes[2], "FIXED").length === 0);
  s.addModifier({ prop: "atk", value: 1, mode: "ADD_RATE", source: "t30b:buff" });
  ok("cap uses the initial ATK", near(S.fixedDamage(s, foes[0]), cap));
  foes[1].hp = 500; shield(foes[1], 100000);
  await cast(b, s, "568_01", foes[1]);
  ok("fixed damage can defeat a shielded enemy", !foes[1].alive);
}

sec("[3] 破刃 L5: -50% damage while an enemy has a shield");
{
  const { b, s, foes, allies } = await match();
  const plain = hits(await cast(b, foes[0], "203_01", s), foes[0], s)[0].applied;
  const sh = shield(foes[2], 5000);
  ok("halved with a shield on any enemy", near(hits(await cast(b, foes[0], "203_01", s), foes[0], s)[0].applied, plain / 2));
  const ally = hits(await cast(b, foes[0], "203_01", allies[1]), foes[0], allies[1])[0].applied;
  ok("allies unaffected", near(ally, plain), JSON.stringify([ally, plain]));
  sh.broken = true;
  shield(allies[1], 5000);
  ok("shield gone (an ally's does not count): full damage", near(hits(await cast(b, foes[0], "203_01", s), foes[0], s)[0].applied, plain));
}

sec("[4] 远征");
{
  const { b, s, foes } = await match(RED({ cri: 100 }));
  setOrbs(b, s, 2);
  const freeze = markDef({ id: "t30b:debuff", name: "测试减益", category: StatusCategory.DEBUFF_STATE, dispellable: true, desc: "test debuff" } as any, StatusBook);
  const landed: boolean[] = [];
  b.bus.register({ id: "t30b:on-hit", ownerId: 0, code: EV.AFTER_DAMAGE, range: "ALL", priority: 0, passive: false, fn: async (ctx: any) => {
    if (ctx.input.source.id === s.id) landed.push(await applyContested(b, foes[0], s, freeze, 100, 2, [], { skill: "test" }));
  } });
  const tr = await cast(b, s, "568_03", foes[0]);
  ok("3 hits on every enemy, 80% x crit DMG 250%", foes.every((f: any) => hits(tr, s, f).length === 3) && near(hits(tr, s, foes[0])[0].applied, 2400 * 2.5 * DEF, 0.5), String(hits(tr, s, foes[0])[0].applied));
  ok("2 onibi paid", b.teams[0].orbs.current === 0);
  ok("debuffs blocked during all 9 hits", landed.length === 9 && landed.every(x => !x) && !s.hasStatus("t30b:debuff"));
  ok("immunity ends with the attack", !s.hasStatus(S.WARD_ID));
  ok("crit DMG buff: 1 bearer turn", s.statuses.find((x: any) => x.def.id === S.CRID_ID)?.remaining === 1 && near(s.prop("crid"), 2.5));
  await cast(b, s, "568_01", foes[0], "NORMAL");
  ok("gone after her next turn; 破刃 gives no immunity", near(s.prop("crid"), 1.5) && landed.at(-1) === true);
  const m2 = await match();
  setOrbs(m2.b, m2.s, 2);
  await cast(m2.b, m2.s, "568_03", m2.foes[0], "NORMAL");
  ok("cast in her own turn: lasts through her next turn", m2.s.statuses.find((x: any) => x.def.id === S.CRID_ID)?.remaining === 1);
  const m3 = await match();
  setOrbs(m3.b, m3.s, 1);
  const short = await cast(m3.b, m3.s, "568_03", m3.foes[0]);
  ok("onibi short: basic only, no crit DMG", hits(short, m3.s, m3.foes[0]).length === 1 && hits(short, m3.s, m3.foes[1]).length === 0 && near(m3.s.prop("crid"), 1.5));
}

sec("[5] AI and full battle");
{
  const { b, s, foes } = await match(RED(), BLUE(50000), { startup: false, seed: 3 });
  foes[1].hp = foes[1].maxHp * 0.1;
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter(x => x.t === "AI_DECISION" && x.actor === s.id);
  ok("AI: 远征 when affordable, else 破刃", dec.length > 0 && dec.every(x => x.chosen === (x.orbs >= 2 ? "麓魂·远征" : "麓魂·破刃")), String(dec.length));
  const t = tr.filter(x => x.t === "AI_TARGET" && x.actor === s.id && x.skill === "麓魂·破刃");
  ok("破刃 target rule compiled", t.length === 0 || t.every(x => x.applied && x.rule === "优先选择血量低于20%的单位"), String(t.length));
  ok("麓魂 used by allies in battle", tr.some(x => x.t === "STACKS" && x.status === S.SOUL_ID));
  ok("no ATK bonus left over", b.allEntities().every((e: any) => !e.effects.some((x: any) => x.source.startsWith("betting:568:"))));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, s, allies, installed } = await match();
  ok("nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:568:attack-start"));
  ok("no 麓魂, hook inert", souls(allies[1]) === 0 && S.KIT.damageHook!(sk(s, "568_03").ir) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30b: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
