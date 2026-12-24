// tests/betting-mechanics-29e.ts — pool kit 孔雀明王 550 Kujaku-Myoo (betting-kujaku-myoo550.ts), MAX (betting) mode:
//   wiring + IR patches, Feathers, Bloom (entry, stats, immunity, end), both Bloom skills, Feather Barrier, disarm
//   (no basic attack, dispel penalty), KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-29e.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { castRecordOf } = await import(R + "compile/cast-record.ts");
const K = await import(R + "compile/betting-kujaku-myoo550.ts");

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
const RED = (extra: any = {}) => [unit(550, 40000, extra), weak(202, 30000), weak(203, 30000)];
const BLUE = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
async function match(red: any[] = RED(), blue: any[] = BLUE(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t29e" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = K.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members[0];
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const basicOf = (e: any) => e.skills.find((s: any) => Number(s.cost) === 0);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const turn = async (b: any, e: any, skill: any, target: any) => { await b.runTurnInner(e, "NORMAL", { skill, target }); await b.drainEvents(); };
const pseudo = async (b: any, e: any, skill: any, target: any) => { await b.runPseudoTurn(e, "PSEUDO_TURN", { skill, target }); await b.drainEvents(); };
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const dmgOn = (tr: any[], src: number, dst: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst);
const fixRng = (b: any, v: number) => { b.rng.next = () => v; };
const debuff = (i: number, extra: any = {}) => markDef({ id: "t29e:deb" + i, name: "debuff" + i, category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN", dispellable: true, desc: "test " + i, ...extra } as any, StatusBook);
const give = (e: any, def: any, src: any, n = 9) => e.addStatus(def, src.id, 1, n, [], 1);
const drop = (e: any, id: string) => e.statuses.filter((s: any) => s.def.id === id).forEach((s: any) => e.expireStatus(s));
const st = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
/** Basic turns until she stands at `n` Feathers (outside Bloom). */
const feed = async (b: any, k: any, foe: any, n: number) => { while (K.feathersOf(k) < n) await turn(b, k, sk(k, "550_01"), foe); };
const bloomed = async (red?: any[], blue?: any[]) => {
  const m = await match(red, blue);
  fixRng(m.b, 0.999);
  await feed(m.b, m.k, m.foes[0], 5);
  return m;
};
/** Final damage of one 100% ATK hit, for ratio checks. */
const unitHit = (atk: number, def: number) => atk * 300 / (300 + def);

sec("[0] Wiring");
{
  ok("kit in POOL_KITS", POOL_KITS.includes(K.KIT));
  ok("coverage lists the three skills", ["550_01", "550_02", "550_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kujaku-myoo550.ts"));
  ok("no hand-written AI rule", !bettingAiRuleOf(550) && !K.KIT.ruleSkill);
  const { b, k, installed } = await match();
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  K.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: 125% kept, compiled disarm / field dropped", sk(k, "550_01").ir.damage[0].ratioMax === 125 && !sk(k, "550_01").ir.controlRefs.length && !sk(k, "550_03").ir.field);
}

sec("[1] Feathers");
{
  const { b, k, foes, allies } = await match();
  fixRng(b, 0.999);
  ok("1 Feather and the barrier at battle start", K.feathersOf(k) === 1 && !!K.barrierOf(b, k));
  ok("+15% effect hit", near(k.prop("efh"), 0.15), String(k.prop("efh")));
  give(allies[1], debuff(1), foes[0]); give(allies[1], debuff(2), foes[0]); give(k, debuff(1), foes[0]);
  await turn(b, k, sk(k, "550_01"), foes[0]);
  ok("own turn end: +1, one debuff dispelled per ally", K.feathersOf(k) === 2 && !st(allies[1], "t29e:deb1") && !!st(allies[1], "t29e:deb2") && !st(k, "t29e:deb1"));
  await pseudo(b, k, sk(k, "550_01"), foes[0]);
  await turn(b, allies[1], basicOf(allies[1]), foes[0]);
  ok("pseudo turn / ally turn: none", K.feathersOf(k) === 2);
  setOrbs(b, k, 4);
  await turn(b, k, sk(k, "550_03"), k);
  ok("skill 3: 2 onibi, +1 cast +1 turn end", b.teams[0].orbs.current === 2 && K.feathersOf(k) === 4);
  const spd = k.prop("spd");
  await turn(b, k, sk(k, "550_01"), foes[0]);
  ok("5 Feathers: +75% effect hit, +50% SPD", K.feathersOf(k) === 5 && near(k.prop("efh"), 0.75) && near(k.prop("spd"), spd * 1.5), spd + " -> " + k.prop("spd"));
  const r = await match();
  fixRng(r.b, 0.999);
  give(r.k, debuff(9, { suppressPassive: true, dispellable: false }), r.foes[0]);
  await turn(r.b, r.k, sk(r.k, "550_01"), r.foes[0]);
  ok("passive suppressed: no Feather", K.feathersOf(r.k) === 1);
}

sec("[2] Bloom: entry, stats, immunity, end");
{
  const { b, k, foes } = await bloomed();
  const atk = k.prop("atk");
  give(k, debuff(3, { dispellable: false }), foes[0]);
  let inTurn: any = null;
  b.bus.register({ id: "t29e:probe", ownerId: 0, code: "SKILL_SELECT", range: "ALL", priority: 0, passive: false, fn: async (ctx: any) => {
    if (ctx.actor.id !== k.id || inTurn) return;
    const hp = k.hp;
    await b.damage(foes[0], k, 5000, "NORMAL", 1, null);
    inTurn = { hurt: hp - k.hp, atk: k.prop("atk"), efh: k.prop("efh"), cri: k.prop("cri") };
  } });
  const mk = b.trace.length;
  await turn(b, k, sk(k, "550_01"), foes[0]);
  ok("Bloom at turn start, Feathers spent, debuff removed", K.inBloom(k) && K.feathersOf(k) === 0 && !st(k, "t29e:deb3"));
  ok("+40% crit, +75% effect hit, ATK x1.75", near(inTurn.cri, 0.4) && near(inTurn.efh, 0.75) && near(inTurn.atk, atk * 1.75, 1e-3), JSON.stringify(inTurn));
  ok("immune to damage in her own turn", inTurn.hurt === 0);
  ok("skill table swapped, ids kept", sk(k, "550_01").name === "流羽斩" && sk(k, "550_03").name === "雀舞斩棘" && sk(k, "550_03").cost === 3);
  const hp = k.hp;
  await b.damage(foes[0], k, 5000, "NORMAL", 1, null);
  ok("not immune outside her turn", k.hp < hp && !st(k, K.WARD_ID));
  await turn(b, k, sk(k, "550_01"), foes[0]);
  ok("second Bloom turn: no Feather", K.inBloom(k) && K.feathersOf(k) === 0);
  await turn(b, k, sk(k, "550_01"), foes[0]);
  ok("after 3 own turns: Bloom ends, 1 Feather, skills and ATK back", !K.inBloom(k) && K.feathersOf(k) === 1 && sk(k, "550_01").name === "流羽风" && sk(k, "550_03").cost === 2 && near(k.prop("atk"), atk));
  const r = await bloomed();
  give(r.k, StatusBook.get("stun"), r.foes[0], 2);
  const m2 = r.b.trace.length;
  await turn(r.b, r.k, sk(r.k, "550_01"), r.foes[0]);
  ok("control removed: she acts, Bloom lasts 1 turn", !since(r.b, m2).some((t: any) => t.t === "ACTION_PREVENTED") && !K.inBloom(r.k) && K.feathersOf(r.k) === 1);
}

sec("[3] Bloom skills: numbers");
{
  const { b, k, foes } = await bloomed();
  setOrbs(b, k, 8);
  // First Bloom turn: AI-free forced cast of the swapped skill (the table is swapped at turn start).
  let mk = b.trace.length;
  b.skillSelector = () => sk(k, "550_03");
  await b.runTurnInner(k, "NORMAL"); await b.drainEvents();
  let tr = since(b, mk);
  const rows = foes.map((f: any) => dmgOn(tr, k.id, f.id));
  ok("first cast: 8 + 2 hits on every enemy", rows.every((r: any[]) => r.length === 10), rows.map((r: any[]) => r.length).join(","));
  ok("3 onibi paid and recorded", castRecordOf(k, "雀舞斩棘")?.paid === 3);
  const base = unitHit(k.prop("atk"), foes[0].prop("def"));
  const pierced = unitHit(k.prop("atk"), Math.max(0, foes[0].prop("def") - 240));
  ok("45% per hit", near(Number(rows[0][0].final), base * 0.45, 2), rows[0][0].final + " / " + base * 0.45);
  ok("slashes 60% ignoring 240 DEF", near(Number(rows[0][9].final), pierced * 0.6, 2), rows[0][9].final + " / " + pierced * 0.6);
  setOrbs(b, k, 8);
  mk = b.trace.length;
  await b.runTurnInner(k, "NORMAL"); await b.drainEvents();
  ok("second cast: 4 + 2 hits", dmgOn(since(b, mk), k.id, foes[0].id).length === 6);
  mk = b.trace.length;
  fixRng(b, 0);
  k.addModifier({ prop: "cri", value: 0, mode: "SET", source: "t" });
  await pseudo(b, k, sk(k, "550_01"), foes[1]);
  tr = since(b, mk);
  ok("流羽斩: 200% ATK, disarm", near(Number(dmgOn(tr, k.id, foes[1].id)[0].final), unitHit(k.prop("atk"), foes[1].prop("def")) * 2 * (dmgOn(tr, k.id, foes[1].id)[0].crit ? k.prop("crid") : 1), 2) && !!st(foes[1], "disarm"));
  setOrbs(b, k, 0);
  mk = b.trace.length;
  await pseudo(b, k, sk(k, "550_03"), foes[0]);
  ok("onibi-short: falls back to 流羽斩", castRecordOf(k, "雀舞斩棘")?.fellBack === true && dmgOn(since(b, mk), k.id, foes[0].id).length === 1);
}

sec("[4] Feather Barrier");
{
  const { b, k, foes, allies } = await match(RED(), BLUE({ efr: 50 }));
  fixRng(b, 0.999);
  ok("enemies -30% effect RES", foes.every((f: any) => near(f.prop("efr"), 0.2)), String(foes[0].prop("efr")));
  const strike = async (src: any, dst: any) => { const m = b.trace.length; await b.damage(src, dst, 5000, "NORMAL", 1, null); return Number(dmgOn(since(b, m), src.id, dst.id)[0].final); };
  const inA = await strike(foes[0], allies[1]), inK = await strike(foes[0], k);
  await turn(b, k, sk(k, "550_01"), foes[0]);
  ok("opening barrier survives own turn 1", !!K.barrierOf(b, k));
  await turn(b, k, sk(k, "550_01"), foes[0]);
  ok("gone after own turn 2, RES restored", !K.barrierOf(b, k) && near(foes[0].prop("efr"), 0.5));
  const outA = await strike(foes[0], allies[1]), outK = await strike(foes[0], k);
  ok("single-target damage x0.7", near(inA / outA, 0.7, 1e-3), (inA / outA).toFixed(4));
  ok("on herself x0.49", near(inK / outK, 0.49, 1e-3), (inK / outK).toFixed(4));
  setOrbs(b, k, 8);
  await turn(b, k, sk(k, "550_03"), k);
  await turn(b, k, sk(k, "550_01"), foes[0]);
  ok("cast barrier: casting turn not counted", !!K.barrierOf(b, k));
  k.hp = 1;
  await b.damage(foes[0], k, 1e7, "TRUE", 1, null);
  ok("her death closes it", !k.alive && !K.barrierOf(b, k) && near(foes[0].prop("efr"), 0.5));
}

sec("[5] Disarm: rolls");
{
  const { b, k, foes, allies } = await match();
  fixRng(b, 0.999);
  allies[1].hp = 5000;
  fixRng(b, 0.3);
  await b.damage(foes[0], k, 10, "NORMAL", 1, null);
  ok("a healthier ally damaged: nothing", !st(foes[0], "disarm"));
  await b.damage(foes[0], allies[1], 10, "NORMAL", 1, null);
  ok("lowest-HP ally damaged: source disarmed", !!st(foes[0], "disarm"));
  fixRng(b, 0.5);   // 40% x 1.15 = 46%
  await b.damage(foes[1], allies[1], 10, "NORMAL", 1, null);
  ok("roll 0.5 above 46%: none", !st(foes[1], "disarm"));
  drop(foes[0], "disarm");
  fixRng(b, 0.33);  // 30% x 1.15 = 34.5%
  await turn(b, k, sk(k, "550_01"), foes[2]);
  ok("basic: 0.33 disarms (30% base x effect hit)", !!st(foes[2], "disarm"));
  drop(foes[2], "disarm");
  setOrbs(b, k, 8);
  await turn(b, k, sk(k, "550_03"), k);
  ok("skill 3 disarms every enemy", foes.every((f: any) => !!st(f, "disarm")));
  drop(foes[0], "disarm");
  foes[0].addStatus(markDef({ id: "t29e:cimm", name: "控制免疫", category: StatusCategory.BUFF_STATE, immuneTo: ["CONTROL"], desc: "t" } as any, StatusBook), foes[0].id, 1, 9, [], 1);
  await turn(b, k, sk(k, "550_01"), foes[0]);
  ok("control immunity blocks it", !st(foes[0], "disarm"));
}

sec("[6] Disarm: no basic attack, dispel penalty");
{
  const { b, k, foes } = await match();
  fixRng(b, 0);
  await pseudo(b, k, sk(k, "550_01"), foes[0]);
  let mk = b.trace.length;
  await b.counterAttack(foes[0], k.id);
  ok("no counterattack", !dmgOn(since(b, mk), foes[0].id, k.id).length && !!st(foes[0], "disarm"));
  b.skillSelector = (_b: any, a: any) => basicOf(a);
  mk = b.trace.length;
  await b.runTurnInner(foes[0], "NORMAL"); await b.drainEvents();
  ok("basic chosen: action lost", !since(b, mk).some((t: any) => t.t === "SKILL_CAST" && t.actor === foes[0].id));
  ok("disarm gone after that turn", !st(foes[0], "disarm"));
  mk = b.trace.length;
  fixRng(b, 0.999);
  await b.runTurnInner(foes[0], "NORMAL"); await b.drainEvents();
  const full = since(b, mk).filter((t: any) => t.t === "DAMAGE" && t.src === foes[0].id);
  ok("next turn: basic again", full.length > 0);
  // onibi skill stays castable
  const strong = foes[1].skills.find((s: any) => s.cost > 0);
  if (strong) {
    foes[1].addStatus(StatusBook.get("disarm"), k.id, 1, 3, [], 1);
    setOrbs(b, foes[1], 8);
    mk = b.trace.length;
    await turn(b, foes[1], strong, k);
    ok("other skills stay castable", since(b, mk).some((t: any) => t.t === "SKILL_CAST" && t.actor === foes[1].id && t.skill === strong.name));
  }
  // dispelled => basic -20%
  const f = foes[0];
  const hitK = async () => { const m = b.trace.length; await pseudo(b, f, basicOf(f), k); return dmgOn(since(b, m), f.id, k.id).reduce((s: number, t: any) => s + t.breakdown.final, 0); };
  const before = await hitK();
  b.queueEvent("STATUS_REMOVE", { battle: b, entity: f, status: "disarm", name: "缴械", by: "DISPEL", src: f.id }, f.id, f.teamId);
  await b.drainEvents();
  const after = await hitK();
  ok("dispelled: basic x0.8", before > 0 && near(after / before, 0.8, 1e-3), (after / before).toFixed(4));
  await turn(b, f, basicOf(f), k);
  ok("penalty gone after 1 turn", near((await hitK()) / before, 1, 1e-3));
}

sec("[7] Full battle");
{
  const { b, k } = await match([unit(550, 60000, { spd: 130, efh: 30 }), unit(202, 60000), unit(203, 60000)],
    [unit(203, 90000, { spd: 120 }), unit(205, 90000), unit(202, 90000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === k.id).map((x: any) => x.chosen);
  ok("AI plays both stances", dec.includes("迷离之境") && dec.includes("雀舞斩棘"), dec.join(","));
  const tgt = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === k.id && /流羽/.test(x.skill));
  ok("basic keeps the KB target rule", !tgt.length || tgt.every((x: any) => x.rule === "优先选择血量低于20%的单位"), String(tgt.length));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed, foes } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:550:start:" + k.id) && !b.bus.hasHandler("betting:550:no-basic"));
  await turn(b, k, sk(k, "550_01"), foes[0]);
  ok("BASE: no kit Feather, barrier or afterCast", K.feathersOf(k) === 0 && !st(k, K.BLOOM_ID) && (await K.KIT.afterCast!(b, k, { id: "550_03" })) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-29e: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
