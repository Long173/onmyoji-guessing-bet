// tests/betting-mechanics-31q.ts — pool kit 荒川之主 248 Lord Arakawa (betting-arakawa248.ts), MAX (betting) mode:
//   wiring + IR patch, 逐流 (crit bonus, lifesteal, mark: DEF loss / 120 DEF ignored / free 吞噬 / bar pushes), 吞噬
//   (53% + Isolation + 270%, 君临 follow-ups), KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31q.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { DamageType, StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs, shiftBar } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-arakawa248.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t31q" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => M.isArakawa(e));
  return { b, k, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any, type = "PSEUDO_TURN") => {
  await b.runPseudoTurn(e, type, { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const hits = (b: any, mark: number, src: number, dst?: number) => (b.trace as any[]).slice(mark)
  .filter(t => t.t === "DAMAGE" && t.src === src && (dst === undefined || t.dst === dst));
const freeCasts = (b: any, mark: number) => (b.trace as any[]).slice(mark).filter(t => t.t === "PASSIVE_PROC" && String(t.effect).includes("无消耗施放吞噬")).length;
const pos = (b: any, e: any) => Number(b.timeline.get(e.id).pos) / GOAL;
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p * GOAL; };
const seal = () => markDef({ id: "t31q:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
const FOES = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
const RED = (extra: any = {}) => [unit(248, 40000, extra), unit(202, 30000), unit(203, 30000)];
const DEF_LEFT = 300 / (300 + 400 - 120);   // 400 DEF, 120 ignored

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["248_01", "248_02", "248_03"].every(id => bettingKitSkillOf(id)?.module === "betting-arakawa248.ts"));
  ok("KB AI kept (no hand-written rule)", bettingAiRuleOf(248) === null && !M.KIT.ruleSkill);
  const { b, k, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === k.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("IR: 125%, 53% + 270%, cost 3, no compiled passive damage", sk(k, "248_01").ir.damage[0].ratioMax === 125
    && sk(k, "248_03").ir.damage.map((d: any) => d.ratio).join() === "53,270" && sk(k, "248_03").ir.orb.cost === 3 && k.skills.every((s: any) => s.ir?.id !== "248_02" || s.ir.damage.length === 0));
  ok("mark from battle start: DEF -20%", k.hasStatus(M.FLOW_ID) && near(k.prop("def"), k.base.def * 0.8), String(k.prop("def")));
  ok("the SP version is another unit", !M.isArakawa({ type: k.type, skills: [{ ir: { id: "334_02" } }] }));
}

sec("[1] Passive: DEF ignored, crit bonus, lifesteal");
{
  const { b, k, foes } = await match(RED(), FOES());
  const def = foes[0].prop("def");
  let mk = b.trace.length;
  await cast(b, k, "248_01", foes[0]);
  const plain = Number(hits(b, mk, k.id, foes[0].id)[0].applied);
  ok("basic = 125% ATK against DEF - 120", near(def, 400) && near(plain, k.prop("atk") * 1.25 * DEF_LEFT, 0.01), String(plain));
  const c = await match(RED({ cri: 100 }), FOES());
  c.k.hp = 10000;
  mk = c.b.trace.length;
  await cast(c.b, c.k, "248_01", c.foes[0]);
  const h = hits(c.b, mk, c.k.id, c.foes[0].id)[0];
  ok("crit: x1.5 x1.2", h.crit && near(h.applied, plain * 1.8, 0.01), String(h.applied));
  ok("crit: heals 20% of the damage", near(c.k.hp - 10000, h.applied * 0.2, 0.01), String(c.k.hp));
  c.k.addStatus(seal(), c.foes[1].id, 1, 5, [], 1);
  const hp = c.k.hp;
  mk = c.b.trace.length;
  await cast(c.b, c.k, "248_01", c.foes[0]);
  ok("suppressed: plain crit, no lifesteal", near(hits(c.b, mk, c.k.id, c.foes[0].id)[0].applied, c.k.prop("atk") * 1.25 * 1.5 * 300 / 700, 0.01) && c.k.hp === hp);
}

sec("[2] Passive: 30% max HP taken => free Swallow");
{
  const { b, k, foes } = await match(RED({ efh: 10000 }), FOES());
  setOrbs(b, k, 0);
  const hurt = (ratio: number) => b.damage(foes[0], k, k.maxHp * ratio, DamageType.TRUE);
  const endTurn = async (e: any) => { b.turn++; await cast(b, e, "203_01", k, "NORMAL"); };
  let mk = b.trace.length;
  await hurt(0.2); await endTurn(foes[0]);
  ok("20%: no cast, damage kept", freeCasts(b, mk) === 0 && M.takenOf(k) >= k.maxHp * 0.2, String(M.takenOf(k) / k.maxHp));
  await hurt(0.11); await endTurn(foes[0]);
  ok("31%: cast at the turn end, count reset", freeCasts(b, mk) === 1 && M.takenOf(k) === 0);
  ok("both hits, on the lowest HP share, 53% + 270%", hits(b, mk, k.id).length === 2
    && near(hits(b, mk, k.id)[1].applied / hits(b, mk, k.id)[0].applied, 270 / 53, 1e-3));
  ok("no onibi paid", !(b.trace as any[]).slice(mk).some(t => t.t === "ORB_PAY" && t.actor === k.id));
  ok("Reign 2 turns (outside his turn)", k.statuses.find((s: any) => s.def.id === M.REIGN_ID)?.remaining === 2);
  // once per turn: a second threshold inside the same turn waits
  k.hp = k.maxHp;
  mk = b.trace.length;
  b.turn++;
  await hurt(0.35); await cast(b, foes[1], "205_01", k, "NORMAL");
  await hurt(0.35); await cast(b, foes[1], "205_01", k, "NORMAL");
  ok("once per turn", freeCasts(b, mk) === 1 && M.takenOf(k) > 0);
  // unable to act
  k.hp = k.maxHp;
  const stun = { ...StatusBook.get("stun")!, durationPolicy: "GLOBAL" };
  k.addStatus(stun, foes[0].id, 1, 1, [], 1);
  mk = b.trace.length;
  await hurt(0.35); await endTurn(foes[0]);
  ok("stunned: no cast, count kept", freeCasts(b, mk) === 0 && M.takenOf(k) >= k.maxHp * 0.3);
  k.addStatus(seal(), foes[1].id, 1, 1, [], 1);
  await hurt(0.01); await endTurn(foes[0]);
  ok("passive suppressed: no cast", freeCasts(b, mk) === 0);
}

sec("[3] Passive: pushes become +30% bar, twice per own turn");
{
  const { b, k, foes } = await match(RED(), FOES());
  setPos(b, k, 0.2);
  shiftBar(b, k, -0.1, "test");
  ok("1st push => +30%", near(pos(b, k), 0.5), String(pos(b, k)));
  shiftBar(b, k, -0.1, "test");
  ok("2nd push => +30%", near(pos(b, k), 0.8), String(pos(b, k)));
  shiftBar(b, k, -0.1, "test");
  ok("3rd push lands", near(pos(b, k), 0.7), String(pos(b, k)));
  shiftBar(b, k, 0.1, "test");
  ok("a pull is unchanged", near(pos(b, k), 0.8), String(pos(b, k)));
  setPos(b, foes[0], 0.5);
  shiftBar(b, foes[0], -0.1, "test");
  ok("other units are pushed", near(pos(b, foes[0]), 0.4));
  await cast(b, k, "248_01", foes[0]);
  setPos(b, k, 0.5); shiftBar(b, k, -0.1, "test");
  ok("a pseudo turn does not reset it", near(pos(b, k), 0.4), String(pos(b, k)));
  await cast(b, k, "248_01", foes[0], "NORMAL");
  setPos(b, k, 0.5); shiftBar(b, k, -0.1, "test");
  ok("his own turn resets it", near(pos(b, k), 0.8), String(pos(b, k)));
  k.addStatus(seal(), foes[1].id, 1, 5, [], 1);
  shiftBar(b, k, -0.1, "test");
  ok("passive suppressed: pushed", near(pos(b, k), 0.7), String(pos(b, k)));
}

sec("[4] Swallow: Isolation, Reign follow-ups");
{
  const { b, k, foes } = await match(RED({ efh: 10000 }), FOES());
  const iso = (e: any) => e.statuses.find((s: any) => s.def.id === M.ISOLATE_ID);
  const reign = () => k.statuses.find((s: any) => s.def.id === M.REIGN_ID);
  setOrbs(b, k, 8);
  const shared: Array<[number, boolean]> = [];
  b.bus.register({ id: "t31q:shared", ownerId: 0, code: "BEFORE_DAMAGE", range: "ALL", priority: 0, passive: false,
    fn: async (ctx: any) => { if (ctx.input.source.id === k.id) shared.push([ctx.input.target.id, ctx.result.canBeShared]); } });
  let mk = b.trace.length;
  await cast(b, k, "248_03", foes[0], "NORMAL");
  const h = hits(b, mk, k.id);
  ok("2 hits, 53% and 270%", h.length === 2 && near(h[0].applied, k.prop("atk") * 0.53 * DEF_LEFT, 0.01) && near(h[1].applied, k.prop("atk") * 2.7 * DEF_LEFT, 0.01), h.map(x => x.applied).join());
  ok("Isolation after the 1st hit: the 2nd cannot be shared", shared.length === 2 && shared[0][1] === true && shared[1][1] === false);
  ok("Isolation 2 bearer turns", iso(foes[0])?.remaining === 2 && iso(foes[0]).def.durationPolicy === "TARGET_TURN");
  ok("Reign: 2 of his turns after this one", reign()?.remaining === 2);
  mk = b.trace.length;
  await cast(b, k, "248_03", foes[1]);
  ok("Isolation moves (max 1 enemy)", !iso(foes[0]) && !!iso(foes[1]));
  const by = foes.map((f: any) => hits(b, mk, k.id, f.id));
  ok("Reign: the 2 lowest-HP enemies are hit twice, 100% each", by[0].length === 0 && by[1].length === 4 && by[2].length === 2
    && by[2].every((x: any) => near(x.applied, k.prop("atk") * DEF_LEFT, 0.01)), by.map((x: any) => x.length).join());
  ok("6 onibi paid for 2 casts", b.teams[0].orbs.current === 2, String(b.teams[0].orbs.current));
  await cast(b, k, "248_01", foes[0], "NORMAL");
  await cast(b, k, "248_01", foes[0], "NORMAL");
  ok("Reign ends after 2 own turns", !reign());
  setOrbs(b, k, 0);
  mk = b.trace.length;
  await cast(b, k, "248_03", foes[2]);
  ok("onibi-short: basic attack only, no Isolation, no Reign", hits(b, mk, k.id).length === 1 && !iso(foes[2]) && !reign());
  const r = await match(RED(), FOES({ efr: 1000000 }));
  setOrbs(r.b, r.k, 3);
  await cast(r.b, r.k, "248_03", r.foes[0]);
  ok("resisted: no Isolation, Reign anyway", !iso(r.foes[0]) && r.k.hasStatus(M.REIGN_ID));
}

sec("[5] Full battle and KB AI");
{
  const { b, k } = await match([unit(248, 60000, { spd: 130, cri: 60 }), unit(202, 60000), unit(203, 60000)], [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter(x => x.t === "AI_DECISION" && x.actor === k.id);
  ok("AI chooses Swallow", dec.some(x => x.chosen === "吞噬"), [...new Set(dec.map(x => x.chosen))].join());
  const tgt = tr.filter(x => x.t === "AI_TARGET" && x.actor === k.id);
  ok("Swallow on the lowest HP share", tgt.some(x => x.skill === "吞噬" && x.rule === "优先选择生命比例最低的单位"), JSON.stringify(tgt[0] ?? {}).slice(0, 200));
  ok("follow-ups happened", tr.some(x => x.t === "PASSIVE_PROC" && x.actor === k.id && x.skill === "君临"));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match(RED(), FOES());
  ok("nothing installed, no mark, no bar hook", installed.length === 0 && !k.hasStatus(M.FLOW_ID) && !b.timeline.shiftHook && !b.bus.hasHandler("betting:248:damage:" + k.id));
  ok("hooks inert", M.KIT.damageHook!(sk(k, "248_03").ir) === null && await M.KIT.afterCast!(b, k, sk(k, "248_03").ir) === false);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-31q: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
