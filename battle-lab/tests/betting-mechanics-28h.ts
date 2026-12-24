// tests/betting-mechanics-28h.ts — pool kit 鬼切 312 Onikiri (betting-onikiri312.ts), MAX (betting) mode:
//   wiring, swords (battle start, random / all activation, Tomogiri, Higekiri assist, literal Lion's Child), +15% ATK per
//   active sword, Rashomon follow-ups (thresholds, shields, sharing, souls / passives, RES), target rule, full battle;
//   BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-28h.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV, DamageType } = await import(R + "kernel/types.ts");
const { EntityType } = await import(R + "kernel/entity.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, registerOwnerHandler, stacksOn } = await import(R + "compile/betting-shared.ts");
const O = await import(R + "compile/betting-onikiri312.ts");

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
const FOES = () => [unit(203, 900000, { atk: 1 }), unit(205, 900000, { atk: 1 }), unit(202, 900000, { atk: 1 })];
const RED = () => [unit(312, 60000), unit(202, 60000), unit(203, 60000)];
async function match(red: any[] = RED(), blue: any[] = FOES(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t28h" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = O.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, installed, o: b.teams[0].members[0] as any, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const hits = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const baseOf = (t: any): number => Number(t.breakdown.atkPortion);
const drop = (o: any, ...ids: string[]) => {
  for (const id of ids) { const st = o.statuses.find((s: any) => s.def.id === id); if (st) o.expireStatus(st); }
  O.syncAtk(o);
};
const ALL = [O.HIGEKIRI_ID, O.TOMOGIRI_ID, O.LION_ID];
const seal = (o: any) => {
  o.addStatus(markDef({ id: "t28h:seal", name: "t28h", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, desc: "test seal" } as any, StatusBook), 999, 1, 9, [], 1);
  O.syncAtk(o);
};

sec("[0] Wiring");
{
  ok("kit in POOL_KITS", POOL_KITS.includes(O.KIT));
  ok("coverage declares all three skills", ["312_01", "312_02", "312_03"].every(id => bettingKitSkillOf(id)?.module === "betting-onikiri312.ts"));
  ok("no hand-written skill rule", bettingAiRuleOf(312) === null && !O.KIT.ruleSkill);
  const { b, o, installed } = await match();
  const n = b.bus.handlers.length;
  ok("installed once, idempotent", installed.length === 1 && O.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("IR ratios: 100% / 125% / 100%, cost 3", sk(o, "312_01").ir.damage[0].ratioMax === 100 && sk(o, "312_02").ir.damage[0].ratio === 125
    && sk(o, "312_03").ir.damage[0].ratioMax === 100 && sk(o, "312_03").ir.orb.cost === 3);
}

sec("[1] Swords and ATK");
{
  const { b, o, foes } = await match();
  const atk0 = o.base.atk;
  ok("battle start: 3 swords, ATK +45%", O.activeSwords(o) === 3 && near(o.prop("atk"), atk0 * 1.45, 1e-3), String(o.prop("atk") / atk0));
  drop(o, O.LION_ID);
  ok("one sword gone: +30%", near(o.prop("atk"), atk0 * 1.3, 1e-3));
  drop(o, ...ALL);
  ok("no sword: base ATK", near(o.prop("atk"), atk0, 1e-3));
  const seen = new Set<string>();
  let single = true;
  for (let i = 0; i < 25; i++) {
    drop(o, ...ALL);
    const tr = await cast(b, o, "312_01", foes[0]);
    single &&= O.activeSwords(o) === 1 && near(baseOf(hits(tr, o, foes[0])[0]), atk0, 1e-3);
    for (const id of ALL) if (stacksOn(o, id, o.id)) seen.add(id);
  }
  ok("Demon Slash: 100% ATK, then exactly 1 random sword", single && seen.size === 3, [...seen].join(","));
  drop(o, ...ALL);
  setOrbs(b, o, 3);
  const tr = await cast(b, o, "312_03", foes[0]);
  const h = hits(tr, o, foes[0]);
  ok("Demon Shadow Flash: 3 hits, 100% then 145% base", h.length === 3 && near(baseOf(h[0]), atk0, 1e-3) && near(baseOf(h[1]), atk0 * 1.45, 1e-3) && near(baseOf(h[2]), atk0 * 1.45, 1e-3), h.map(baseOf).join("/"));
  ok("no follow-up at >= 85% HP", !tr.some((t: any) => t.skill === "鬼刃·罗城门"));
  seal(o);
  ok("passive sealed: no ATK bonus, swords kept", near(o.prop("atk"), atk0, 1e-3) && O.activeSwords(o) === 3);
  drop(o, ...ALL);
  setOrbs(b, o, 0);
  await cast(b, o, "312_03", foes[0]);
  ok("onibi-short: falls back to Demon Slash (1 sword)", O.activeSwords(o) === 1);
}

sec("[2] Tomogiri / Higekiri duration");
{
  const { b, o, foes } = await match();
  const lost: number[] = [];
  for (let i = 0; i < 4; i++) { const hp = o.hp + 0; await b.damage(foes[0], o, 5000, DamageType.NORMAL); lost.push(hp - o.hp); }
  ok("3 damages halved, the 4th full", near(lost[0] * 2, lost[3], 1e-3) && near(lost[2], lost[0], 1e-3) && lost[3] > 0, lost.join("/"));
  ok("Tomogiri removed: +30% ATK left", stacksOn(o, O.TOMOGIRI_ID, o.id) === 0 && near(o.prop("atk"), o.base.atk * 1.3, 1e-3));
  O.activateSword(b, o, "TOMOGIRI", "t"); await b.damage(foes[0], o, 5000, DamageType.NORMAL);
  O.activateSword(b, o, "TOMOGIRI", "t");
  ok("re-activation refreshes to 3 triggers", stacksOn(o, O.TOMOGIRI_ID, o.id) === 3);
  const m2 = await match();
  setOrbs(m2.b, m2.o, 3);
  await cast(m2.b, m2.o, "312_03", m2.foes[0], "NORMAL");
  const st = () => m2.o.statuses.find((s: any) => s.def.id === O.HIGEKIRI_ID);
  ok("Higekiri from his own turn survives it (1 turn left)", st()?.remaining === 1, String(st()?.remaining));
  await cast(m2.b, m2.foes[0], "203_01", m2.allies[1], "NORMAL");
  ok("other units' turns do not tick it", st()?.remaining === 1);
}

sec("[3] Higekiri assist");
{
  const { b, o, allies, foes } = await match();
  let n = 0;
  const N = 400;
  for (let i = 0; i < N; i++) {
    O.activateSword(b, o, "HIGEKIRI", "t");
    const tr = await cast(b, allies[1], "202_01", foes[1], "NORMAL");
    const a = tr.filter((t: any) => t.t === "ASSIST" && t.actor === o.id);
    if (a.length) { n++; if (a.length > 1 || a[0].target !== foes[1].id || !hits(tr, o, foes[1]).length) n = -9999; }
    for (const f of foes) f.hp = f.maxHp;
  }
  ok("assist rate about 20%, one Demon Slash on the same enemy", n / N > 0.13 && n / N < 0.27, String(n / N));
  drop(o, O.HIGEKIRI_ID);
  let any = false;
  for (let i = 0; i < 40; i++) any ||= (await cast(b, allies[1], "202_01", foes[1], "NORMAL")).some((t: any) => t.t === "ASSIST" && t.actor === o.id);
  ok("no Higekiri: no assist", !any);
}

sec("[4] Lion's Child (literal: the Onmyoji's kill)");
{
  const { b, o, allies, foes } = await match();
  foes[2].hp = foes[2].maxHp * 0.95;
  foes[0].hp = 1;
  await b.damage(o, foes[0], 5000, DamageType.NORMAL);
  ok("his own kill: nothing, sword kept", !foes[0].alive && stacksOn(o, O.LION_ID, o.id) === 1);
  allies[2].type = EntityType.ONMYOJI;
  foes[1].hp = 1;
  const mk = b.trace.length;
  await b.damage(allies[2], foes[1], 5000, DamageType.NORMAL);
  const tr = (b.trace as any[]).slice(mk);
  ok("Onmyoji's kill: Demon Slash on the lowest-HP enemy, sword removed", hits(tr, o, foes[2]).length === 1 && stacksOn(o, O.LION_ID, o.id) === 0);
}

sec("[5] Rashomon");
{
  const { b, o, foes } = await match();
  const atk = o.prop("atk");
  foes[0].hp = foes[0].maxHp * 0.8;
  let tr = await cast(b, o, "312_01", foes[0]);
  let h = hits(tr, o, foes[0]);
  ok("80% HP: basic + one 125% slash, target only", h.length === 2 && near(baseOf(h[1]), atk * 1.25, 1e-3) && hits(tr, o, foes[1]).length === 0, h.map(baseOf).join("/"));
  const res = () => o.statuses.filter((s: any) => s.def.id === O.RES_ID);
  ok("+50% effect RES, 1 turn", res().length === 1 && res()[0].remaining === 1 && near(o.prop("efr"), Number(o.base.efr ?? 0) + 0.5), String(o.prop("efr")));
  foes[0].hp = foes[0].maxHp * 0.6;
  tr = await cast(b, o, "312_01", foes[0]);
  ok("60% HP: + one 125% slash on every enemy", hits(tr, o, foes[0]).length === 3 && [1, 2].every(i => hits(tr, o, foes[i]).length === 1 && near(baseOf(hits(tr, o, foes[i])[0]), atk * 1.25, 1e-3)));
  ok("RES not stacked", res().length === 1 && near(o.prop("efr"), Number(o.base.efr ?? 0) + 0.5));
  setOrbs(b, o, 3);
  tr = await cast(b, o, "312_03", foes[0]);
  ok("after the 3-hit skill the follow-up runs once (3 + 1 + 1)", hits(tr, o, foes[0]).length === 5 && hits(tr, o, foes[1]).length === 1);

  // shields: the basic attack is absorbed, the slashes are not
  foes[0].addShield({ value: 1e7, sourceId: foes[0].id, dispellable: true, tag: "t28h" });
  foes[0].hp = foes[0].maxHp * 0.8;
  tr = await cast(b, o, "312_01", foes[0]);
  h = hits(tr, o, foes[0]);
  const live = foes[0].shields.filter((s: any) => !s.broken);
  ok("shield absorbs the basic, not the slash; shield intact", h[0].applied === 0 && h[1].absorbed === 0 && h[1].applied > 0
    && live.length === 1 && near(1e7 - live[0].value, h[0].absorbed, 1e-3), JSON.stringify(h.map((t: any) => [t.applied, t.absorbed])));
  ok("no mutateHp override left on the target", !Object.hasOwn(foes[0], "mutateHp"));

  // not shareable, and the hit unit's passives / souls silent for the slashes only
  const seenBy: Record<string, number> = { target: 0, other: 0 };
  const share: boolean[] = [];
  registerOwnerHandler(b, "t28h:p0", foes[0].id, EV.AFTER_DAMAGE, (c: any) => { if (c.input.target.id === foes[0].id) { seenBy.target++; } }, "ALL");
  registerOwnerHandler(b, "t28h:p1", foes[1].id, EV.AFTER_DAMAGE, (c: any) => { if (c.input.target.id === foes[0].id) { seenBy.other++; share.push(c.result.canBeShared); } }, "ALL");
  foes[0].hp = foes[0].maxHp * 0.8;
  await cast(b, o, "312_01", foes[0]);
  ok("target's passive sees the basic only, another enemy's sees both", seenBy.target === 1 && seenBy.other === 2, JSON.stringify(seenBy));
  ok("slash cannot be shared", share[0] === true && share[1] === false, share.join(","));

  // thresholds are strict on a living target
  foes[1].hp = 1;
  tr = await cast(b, o, "312_01", foes[1]);
  ok("target defeated by the attack: no follow-up", !foes[1].alive && !tr.some((t: any) => t.skill === "鬼刃·罗城门"));
  seal(o);
  foes[0].hp = foes[0].maxHp * 0.5;
  tr = await cast(b, o, "312_01", foes[0]);
  ok("sealed: no follow-up", hits(tr, o, foes[0]).length === 1);
}

sec("[6] Target rule and full battle");
{
  const { b, o, foes } = await match();
  foes[1].hp = foes[1].maxHp * 0.9; foes[2].hp = foes[2].maxHp * 0.7;
  ok("lowest HP ratio for both attacks", ["312_01", "312_03"].every(id => O.KIT.target!(o, sk(o, id).ir, foes)?.target.id === foes[2].id));
  ok("other units untouched", O.KIT.target!(foes[0], sk(foes[0], "203_01").ir, [o]) === null);
  const f = await match([unit(312, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)], [unit(203, 50000), unit(205, 40000), unit(202, 45000)], 3, false);
  await f.b.run();
  const tr = f.b.trace as any[];
  ok("battle finishes", f.b.winner !== undefined && f.b.winner !== null, String(f.b.winner));
  ok("AI: Demon Shadow Flash when affordable", tr.some((t: any) => t.t === "AI_DECISION" && t.actor === f.o.id && t.chosen === "鬼影闪"));
  const tg = tr.filter((t: any) => t.t === "AI_TARGET" && t.actor === f.o.id);
  ok("AI target rule applied every time", tg.length > 0 && tg.every((t: any) => t.applied && String(t.rule).startsWith("鬼切")));
  ok("follow-ups happen", tr.some((t: any) => t.t === "PASSIVE_PROC" && t.actor === f.o.id && t.skill === "鬼刃·罗城门"));
}

sec("[7] BASE mode: nothing");
{
  setSkillLevelMode("BASE");
  const { b, o, foes, installed } = await match();
  ok("nothing installed, no swords", installed.length === 0 && !b.bus.handlers.some((h: any) => String(h.id).startsWith("betting:312")) && O.activeSwords(o) === 0);
  ok("hooks inert", O.KIT.damageHook!(sk(o, "312_03").ir) === null && O.KIT.target!(o, sk(o, "312_01").ir, foes) === null && await O.KIT.afterCast!(b, o, sk(o, "312_01").ir, foes[0]) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-28h: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
