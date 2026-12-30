// tests/betting-mechanics-30y.ts — pool kit 心友犬神 574 Bosomboddy Inugami (betting-inugami574.ts), MAX (betting) mode:
//   wiring, Sparrow Seal (layers, move, defeat, enhanced basic), shields + stance, 一誓归心 (limits, souls, L4 basic), compiled
//   KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30y.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-inugami574.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(b));

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const RED = () => [unit(574, 60000), unit(202, 50000), unit(203, 40000)];
const BLUE = () => [203, 205, 202].map((id, i) => unit(id, 900000 - i * 100000, { atk: 1000, spd: 50 }));
async function match(red: any[] = RED(), blue: any[] = BLUE(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30y" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, installed, d: b.teams[0].members[0] as any, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const cast = async (b: any, e: any, id: string, target: any, free = true) => { await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target, free }); await b.drainEvents(); };
const has = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const layers = (d: any, foes: any[]) => foes.map(f => M.sealLayers(d, f)).join();
const since = (b: any, from: number, f: (t: any) => boolean) => b.trace.slice(from).filter(f);
const dmg = (b: any, from: number, src: any) => since(b, from, t => t.t === "DAMAGE" && t.src === src.id);
const casts = (b: any, from: number, name: string) => since(b, from, t => t.t === "SKILL_CAST" && t.skill === name).length;
const dropShields = (es: any[]) => { for (const e of es) for (const s of e.shields) s.broken = true; };
const expected = (d: any, v: any, pct: number) => d.prop("atk") * pct / 100 * 300 / (300 + v.prop("def"));

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["574_01", "574_02", "574_03"].every(id => bettingKitSkillOf(id)?.module === "betting-inugami574.ts"));
  const { b, d, installed } = await match();
  const n = b.bus.handlers.length;
  ok("installed once, idempotent", installed.length === 1 && M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n);
  ok("574_03 costs 3, compiled shield removed", sk(d, "574_03").cost === 3 && sk(d, "574_03").ir.shield.length === 0);
}

sec("[1] Sparrow Seal");
{
  const { b, d, foes } = await match();
  dropShields(b.teams[0].members);
  let from = b.trace.length;
  await cast(b, d, "574_01", foes[0]);
  ok("basic 125% ATK, 1 layer", near(dmg(b, from, d)[0].final, expected(d, foes[0], 125), 1e-3) && layers(d, foes) === "1,0,0", layers(d, foes));
  await cast(b, d, "574_01", foes[0]);
  await cast(b, d, "574_01", foes[1]);
  ok("new target: seal moves with its layers, +1", layers(d, foes) === "0,3,0", layers(d, foes));
  await cast(b, d, "574_01", foes[1]);
  from = b.trace.length;
  await cast(b, d, "574_01", foes[1]);
  const hits = dmg(b, from, d);
  ok("5th layer: basic + 5 x 80% on the bearer", hits.length === 6 && hits.slice(1).every((h: any) => h.dst === foes[1].id && near(h.final, expected(d, foes[1], 80), 1e-3)), String(hits.length));
  ok("layers consumed, enhanced basic leaves 1", layers(d, foes) === "0,1,0", layers(d, foes));

  await cast(b, d, "574_01", foes[1]);
  foes[2].hp = foes[2].maxHp * 0.3;
  foes[1].hp = 1;
  await cast(b, d, "574_01", foes[1]);
  ok("bearer defeated: 3 layers go to the lowest HP ratio", foes[1].dead && M.sealLayers(d, foes[2]) === 3 && M.sealLayers(d, foes[1]) === 0, layers(d, foes));

  const seal = markDef({ id: "t30y:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  d.addStatus(seal, foes[0].id, 1, 9, [], 1);
  await cast(b, d, "574_01", foes[2]);
  ok("passive suppression: no layer", M.sealLayers(d, foes[2]) === 3);
}

sec("[2] Ronin's Blade Return");
{
  const { b, d, allies, foes } = await match();
  const live = (e: any) => M.bladeShields(e);
  const shielded = allies.filter(a => live(a).length);
  ok("先机: free cast, self + 1 ally shielded, stance", shielded.length === 2 && live(d).length === 1 && !!has(d, M.STANCE_ID) && !b.trace.some((t: any) => t.t === "ORB_PAY"), shielded.length + "");
  ok("shield = 120% ATK, 2 turns", near(live(d)[0].value, d.prop("atk") * 1.2) && live(d)[0].ttl === 2 && has(d, M.STANCE_ID).remaining === 2);
  dropShields(allies);
  allies[2].hp = allies[2].maxHp * 0.5; d.hp = d.maxHp * 0.1;
  await cast(b, d, "574_03", d);
  await cast(b, d, "574_03", d);
  ok("lowest other ally; recast replaces", live(allies[2]).length === 1 && live(allies[1]).length === 0 && live(d).length === 1);
  for (let i = 0; i < 2; i++) await b.runTurn(allies[2], "NORMAL");
  ok("ally shield gone after 2 of its turns", live(allies[2]).length === 0 && live(d).length === 1);
  b.teams[0].orbs.orb = 8;
  await b.runTurn(d, "NORMAL");
  ok("own turn: 3 onibi, stance lasts 2 more own turns", has(d, M.STANCE_ID).remaining === 2 && live(d)[0].ttl === 2 && b.trace.some((t: any) => t.t === "ORB_PAY" && t.amount === 3), has(d, M.STANCE_ID).remaining + "/" + live(d)[0].ttl);
  b.teams[0].orbs.orb = 0;
  await b.runTurn(d, "NORMAL");
  b.teams[0].orbs.orb = 0;
  await b.runTurn(d, "NORMAL");
  ok("stance and shield expire", !has(d, M.STANCE_ID) && live(d).length === 0);
  const from = b.trace.length;
  d.addShield({ value: 1e6, sourceId: d.id, tag: "t" });
  await cast(b, foes[0], "203_01", d);
  ok("no stance: no answer", casts(b, from, M.OATH) === 0);
}

sec("[3] One Oath");
{
  const { b, d, allies, foes } = await match();
  const guard = (e: any) => e.addShield({ value: 1e6, sourceId: d.id, tag: "t" });
  dropShields(allies);
  let from = b.trace.length;
  await cast(b, foes[0], "203_01", allies[1]);
  ok("unshielded ally: no answer", casts(b, from, M.OATH) === 0);
  guard(allies[1]);
  foes[2].hp = foes[2].maxHp * 0.6;
  from = b.trace.length;
  b.turn = 10;
  await cast(b, foes[0], "203_01", allies[1]);
  let hits = dmg(b, from, d);
  ok("80% ATK on every enemy", casts(b, from, M.OATH) === 1 && hits.length === 3 && hits.every((h: any, i: number) => near(h.final, expected(d, foes[i], 80), 1e-3)), String(hits.length));
  ok("no seal out: put on the lowest HP ratio, 1 layer, no L4 basic", layers(d, foes) === "0,0,1", layers(d, foes));
  await cast(b, foes[1], "205_01", allies[1]);
  ok("once per turn", casts(b, from, M.OATH) === 1);
  b.turn = 11; from = b.trace.length;
  await cast(b, foes[0], "203_01", allies[1]);
  hits = dmg(b, from, d);
  ok("seal bearer hit: basic on it (L4), +1 layer", hits.length === 4 && hits[3].dst === foes[2].id && near(hits[3].final, expected(d, foes[2], 125), 1e-3) && layers(d, foes) === "0,0,2", layers(d, foes));
  const order = since(b, from, t => t.t === "SKILL_CAST").map((t: any) => t.skill);
  ok("after the enemy skill", order[1] === M.OATH, order.join(" > "));
  b.turn = 12; await cast(b, foes[0], "203_01", allies[1]);
  b.turn = 13; await cast(b, foes[0], "203_01", allies[1]);
  from = b.trace.length;
  b.turn = 14; await cast(b, foes[0], "203_01", allies[1]);
  ok("4 at most before his turn", casts(b, from, M.OATH) === 0);
  b.teams[0].orbs.orb = 0;
  await b.runTurn(d, "NORMAL");
  from = b.trace.length;
  b.turn = 15; await cast(b, foes[0], "203_01", allies[1]);
  ok("his turn start resets the 4", casts(b, from, M.OATH) === 1);
  d.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 1, [], 1);
  from = b.trace.length;
  b.turn = 16; await cast(b, foes[0], "203_01", allies[1]);
  ok("stunned: no answer", casts(b, from, M.OATH) === 0);
  d.expireStatus(has(d, "stun"));
  from = b.trace.length;
  b.turn = 17;
  await b.damage(foes[0], allies[1], 100, DamageType.INDIRECT, 1, null);
  await cast(b, foes[0], "203_01", allies[2]);
  ok("indirect damage is not an attack", casts(b, from, M.OATH) === 0);

  // enemy souls sealed during the oath, not during the L4 basic
  const seen: Array<[string, boolean]> = [];
  let running = "";
  b.bus.register({ id: "t30y:s", ownerId: 0, code: "BEFORE_DAMAGE", range: "ALL", priority: 0, passive: false,
    fn: async (ctx: any) => { if (ctx.input.source === d) { running = b.trace.filter((t: any) => t.t === "SKILL_CAST").at(-1).skill; seen.push([running, !!b.bus.suppressProvider(foes[0].id).soul]); } } });
  b.turn = 18; await cast(b, foes[0], "203_01", allies[1]);
  ok("enemy souls sealed for the oath only", seen.some(s => s[0] === M.OATH) && seen.some(s => s[0] !== M.OATH) && seen.every(s => s[1] === (s[0] === M.OATH)), JSON.stringify(seen));
}

sec("[4] Full battle, compiled AI");
{
  const { b, d } = await match([unit(574, 60000, { spd: 130 }), unit(202, 60000, { atk: 4000 }), unit(255, 60000)], [unit(255, 60000), unit(283, 60000), unit(202, 60000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== null && b.winner !== undefined, b.winner + " in " + b.turn);
  const dec = tr.filter(t => t.t === "AI_DECISION" && t.actor === d.id);
  ok("574_03 whenever affordable, 574_02 never", dec.length > 0 && dec.every(t => t.chosen !== "残心·雀守" && (t.orbs < 3 || t.chosen === "浪客归刀")), dec.map(t => t.orbs + ":" + t.chosen).join(" "));
  ok("oaths happen", tr.some(t => t.t === "SKILL_CAST" && t.skill === M.OATH));
  const r = await match();
  r.foes[1].hp = r.foes[1].maxHp * 0.1;
  ok("basic target: below 20% HP first", sk(r.d, "574_01").pickTarget(r.b, r.d, r.foes) === r.foes[1]);
  const mirror = await match([unit(574, 60000), unit(202, 60000)], [unit(574, 60000), unit(202, 60000)], 5, false);
  await mirror.b.run();
  ok("mirror battle finishes", mirror.b.winner !== null, String(mirror.b.turn));
}

sec("[5] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, d, foes, installed } = await match();
  await cast(b, d, "574_01", foes[0]);
  ok("BASE: nothing installed, no stance, no seal", installed.length === 0 && !has(d, M.STANCE_ID) && !has(foes[0], M.SEAL_ID) && M.KIT.damageHook!(sk(d, "574_01").ir) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30y: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
