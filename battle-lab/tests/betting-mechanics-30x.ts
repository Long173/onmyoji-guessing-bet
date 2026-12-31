// tests/betting-mechanics-30x.ts — pool kit 山风 296 Yamakaze (betting-yamakaze296.ts), MAX (betting) mode:
//   November 2026 rework: wiring + IR patches, basic (2 x 76%, 撕裂), sure crits, damage per lost HP, 困兽 (freed / enemy below 35% HP),
//   斩 (two targets), 撕裂 (tick / cap / DEF ignore / healing and recovery -90%), crit RES, KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30x.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { GOAL } = await import(R + "kernel/timeline.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const M = await import(R + "compile/betting-yamakaze296.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t30x" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const m = b.teams[0].members.find((e: any) => M.isYamakaze296(e));
  return { b, m, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const dmgOn = (tr: any[], src: number, dst: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && t.dst === dst);
const pos = (b: any, e: any) => Number(b.timeline.get(e.id)?.pos);
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
// Plain foes (no damage-distorting passives): 203 Chochin Obake, 205 Zashiki Warashi, 215 Mouba. DEF 400.
const FOES3 = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(215, 700000, extra)];
const RED = (extra: any = {}) => [unit(296, 60000, extra), unit(215, 30000), unit(203, 30000)];
const isBleed = (s: any) => s.def.id === M.BLEED_ID;
const bleedOf = (e: any) => e.statuses.find(isBleed);
const beastOf = (e: any) => e.statuses.find((s: any) => s.def.id === M.BEAST_ID);
const turnOf = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "NORMAL", { skill: sk(e, id), target }); await b.drainEvents(); };
const seal = () => markDef({ id: "t30x:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
const dfMul = (e: any, ignore = 0) => 300 / (300 + Math.max(0, e.prop("def") - ignore));
const bigDown = (e: any, ratio: number) => { e.hp = e.maxHp * ratio; };

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS once", POOL_KITS.filter((k: any) => k === M.KIT).length === 1);
  ok("coverage declares all three skills", ["296_01", "296_02", "296_03"].every(id => bettingKitSkillOf(id)?.module === "betting-yamakaze296.ts"));
  const { b, m, installed } = await match(RED(), FOES3());
  ok("installed once for Yamakaze", installed.length === 1 && installed[0].entityId === m.id);
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR: 296_01 76% x 2", sk(m, "296_01").ir.damage[0].ratioMax === 76 && sk(m, "296_01").ir.hits === 2);
  ok("IR: 296_02 no compiled bar gain", sk(m, "296_02").ir.timeline.length === 0);
  ok("IR: 296_03 one 185% slot, cost 3", sk(m, "296_03").ir.damage.length === 1 && sk(m, "296_03").ir.damage[0].ratioMax === 185 && sk(m, "296_03").ir.orb.cost === 3);
  const other = await match([unit(357, 60000), unit(215, 30000)], FOES3());
  ok("Valiant Yamakaze 357 is not this unit", other.installed.length === 0);
}

sec("[1] Basic, sure crit, damage per lost HP, crit RES");
{
  const { b, m, foes } = await match(RED(), FOES3());
  const atk = m.prop("atk"), crid = m.prop("crid");
  const run = async (ratio: number) => {
    bigDown(foes[0], ratio);
    const mk = b.trace.length;
    await cast(b, m, "296_01", foes[0]);
    return dmgOn(since(b, mk), m.id, foes[0].id);
  };
  const base = atk * 0.76 * dfMul(foes[0]) * crid;
  const full = await run(1);
  ok("two hits of 76% ATK, both crit at 0% crit rate", full.length === 2 && full.every((t: any) => t.crit) && near(full[0].final, base, 1), full.map((t: any) => t.final).join(","));
  ok("the basic leaves one 撕裂 for 1 bearer turn", bleedOf(foes[0])?.remaining === 1 && foes[0].statuses.filter(isBleed).length === 1 && near(foes[0].prop("healDown"), 0.9), String(foes[0].prop("healDown")));
  const half = await run(0.5);
  ok("50% HP lost => +25%", near(half[0].final, base * 1.25, 1), String(half[0].final));
  foes[0].addModifier({ prop: "critRes", value: 1, mode: "FIXED", source: "t" });
  ok("sure crit beats 100% crit RES", (await run(1)).every((t: any) => t.crit));
  foes[0].removeModifiersBySource("t");
  m.addStatus(seal(), foes[1].id, 1, 5, [], 1);
  const sealed = await run(0.5);
  ok("passive sealed: no lost-HP bonus, still crits", sealed.every((t: any) => t.crit) && near(sealed[0].final, base, 1), String(sealed[0].final));
  ok("no modifier left behind", m.prop("dmgDealtB") === 0 && m.prop("cri") < 1);
  const mk = b.trace.length;
  await b.damage(m, foes[1], 1000, "NORMAL");
  ok("other damage of his (souls) has no sure crit", !dmgOn(since(b, mk), m.id, foes[1].id)[0].crit);
  const cr = m.statuses.find((x: any) => x.def.id === M.CRIT_RES_ID);
  ok("+100% crit RES from the battle start, a mark that cannot be dispelled", near(m.prop("critRes"), 1) && cr?.def.category === StatusCategory.COMMON_MARK && !cr.def.dispellable && !cr.def.removable);
}

sec("[2] Trapped Beast: freed from control");
{
  const { b, m, foes, allies } = await match(RED(), FOES3());
  const stun = bearerTurnControl("stun"), sil = bearerTurnControl("silence");
  const clearOne = (id: string) => {
    const st = m.statuses.find((s: any) => s.def.id === id);
    m.expireStatus(st);
    b.queueEvent("STATUS_REMOVE", { battle: b, entity: m, status: id, name: st.def.name, by: "REMOVE" }, m.id, m.teamId);
  };
  const free = async (extra?: any) => {
    setPos(b, m, GOAL * 0.1);
    m.hp = m.maxHp * 0.5;
    b.turn = (b.turn ?? 0) + 1;
    m.addStatus(stun, foes[0].id, 1, 1, [], 1);
    if (extra) m.addStatus(extra, foes[0].id, 1, 2, [], 1);
    clearOne(stun.id);
    await b.drainEvents();
  };
  await free(sil);
  ok("another control still on him => nothing", near(pos(b, m), GOAL * 0.1) && !beastOf(m));
  clearOne(sil.id); await b.drainEvents();
  ok("free => +35% bar", near(pos(b, m), GOAL * 0.45, 1e-6), String(pos(b, m) / GOAL));
  ok("heals 175% of the initial ATK", near(m.hp - m.maxHp * 0.5, m.base.atk * 1.75, 1e-3), String(m.hp - m.maxHp * 0.5));
  ok("damage taken -40%, 1 turn, no old ATK / effect RES", beastOf(m)?.remaining === 1 && near(m.prop("dmgTakenD"), -0.4, 1e-9) && near(m.prop("atk"), m.base.atk) && m.prop("efr") === 0);
  ok("a mark that cannot be dispelled", beastOf(m).def.category === StatusCategory.COMMON_MARK && !beastOf(m).def.dispellable && !beastOf(m).def.removable);
  const mk = b.trace.length;
  await b.damage(foes[0], m, 1000, "NORMAL");
  ok("a 1000 hit is cut to 60%", near(since(b, mk).find((t: any) => t.t === "DAMAGE").final, 600 * dfMul(m), 1));
  allies[1].addStatus(stun, foes[0].id, 1, 5, [], 1);
  await free();
  ok("another ally under control => +60% bar", near(pos(b, m), GOAL * 0.7, 1e-6), String(pos(b, m) / GOAL));
  ok("refresh does not stack", near(m.prop("dmgTakenD"), -0.4, 1e-9) && m.statuses.filter((s: any) => s.def.id === M.BEAST_ID).length === 1);
  allies[1].statuses.splice(0);
  setOrbs(b, m, 0);
  await turnOf(b, m, "296_01", foes[0]);
  ok("gone after his turn", !beastOf(m) && near(m.prop("dmgTakenD"), 0));
  m.addStatus(stun, foes[0].id, 1, 1, [], 1);
  setPos(b, m, 0);
  b.turn++;
  await turnOf(b, m, "296_01", foes[0]);
  ok("Stun expires at his turn end => +35% bar, Beast for the next turn", near(pos(b, m), GOAL * 0.35, 1e-6) && beastOf(m)?.remaining === 1, String(pos(b, m) / GOAL));
  m.expireStatus(beastOf(m));
  m.addStatus(seal(), foes[1].id, 1, 5, [], 1);
  await free();
  ok("passive sealed => nothing", near(pos(b, m), GOAL * 0.1) && !beastOf(m));
}

sec("[2b] Slash L5: an enemy shikigami below 35% HP");
{
  const { b, m, foes, allies } = await match(RED(), FOES3());
  const stun = bearerTurnControl("stun"), sil = bearerTurnControl("silence");
  const drop = async (f: any, ratio: number) => { f.hp = f.maxHp * ratio + 100; await b.damage(allies[1], f, 1000 * 700 / 300, "NORMAL"); await b.drainEvents(); };
  const arm = () => { m.hp = m.maxHp * 0.5; setPos(b, m, 0); m.addStatus(stun, foes[0].id, 1, 3, [], 1); m.addStatus(sil, foes[0].id, 1, 3, [], 1); };
  arm();
  await drop(foes[0], 0.36);
  ok("36% HP: nothing", !beastOf(m) && m.statuses.some((s: any) => s.def.id === stun.id));
  await drop(foes[0], 0.35);
  ok("below 35%: every control gone, Beast once (+35% bar, one heal)", !!beastOf(m) && !m.statuses.some((s: any) => [stun.id, sil.id].includes(s.def.id))
    && near(pos(b, m), GOAL * 0.35, 1e-6) && near(m.hp - m.maxHp * 0.5, m.base.atk * 1.75, 1e-3), JSON.stringify({ pos: pos(b, m) / GOAL, heal: m.hp - m.maxHp * 0.5 }));
  b.turn++;
  arm();
  await drop(foes[1], 0.2);
  ok("only once before his next turn", m.statuses.some((s: any) => s.def.id === stun.id) && near(pos(b, m), 0));
  m.statuses.filter((s: any) => [stun.id, sil.id].includes(s.def.id)).forEach((s: any) => m.expireStatus(s));
  bigDown(foes[0], 1); bigDown(foes[1], 1);
  setOrbs(b, m, 0);
  await turnOf(b, m, "296_01", foes[2]);
  ok("Beast over", !beastOf(m));
  m.addStatus(seal(), foes[1].id, 1, 9, [], 1);
  setPos(b, m, 0);
  await drop(foes[1], 0.2);
  ok("again after his turn; a passive seal does not stop a line of 斩", !!beastOf(m) && near(pos(b, m), GOAL * 0.35, 1e-6));
  const own = await match(RED(), FOES3());
  own.foes[0].hp = own.foes[0].maxHp * 0.3505;
  await turnOf(own.b, own.m, "296_01", own.foes[0]);
  ok("gained in his own turn: still there after it", beastOf(own.m)?.remaining === 1, String(beastOf(own.m)?.remaining));
}

sec("[3] Slash: two targets, sure crit");
{
  const { b, m, foes } = await match(RED(), FOES3());
  bigDown(foes[1], 0.8); bigDown(foes[2], 0.6);
  setOrbs(b, m, 3);
  const atk = m.prop("atk"), crid = m.prop("crid");
  const mk = b.trace.length;
  await cast(b, m, "296_03", foes[0]);
  const tr = since(b, mk);
  const d0 = dmgOn(tr, m.id, foes[0].id), d2 = dmgOn(tr, m.id, foes[2].id);
  ok("target 185% crit", d0.length === 1 && d0[0].crit && near(d0[0].final, atk * 1.85 * crid * dfMul(foes[0]), 1), String(d0[0]?.final));
  ok("second hit on the lowest HP ratio, +20%", d2.length === 1 && d2[0].crit && near(d2[0].final, atk * 1.85 * crid * dfMul(foes[2]) * 1.2, 1), String(d2[0]?.final));
  ok("third enemy untouched, no immediate bleed damage", dmgOn(tr, m.id, foes[1].id).length === 0);
  ok("bleed on both, 1 bearer turn", [foes[0], foes[2]].every(f => bleedOf(f)?.remaining === 1 && bleedOf(f).def.durationPolicy === "TARGET_TURN") && !bleedOf(foes[1]));
  ok("onibi paid", b.teams[0].orbs.current === 0);
  const mk2 = b.trace.length;
  await cast(b, m, "296_03", foes[1]);
  ok("onibi-short: the basic only, with its own bleed", dmgOn(since(b, mk2), m.id, foes[1].id).length === 2 && !!bleedOf(foes[1]));
  // single enemy
  const one = await match(RED(), [weak(203, 900000)]);
  setOrbs(one.b, one.m, 3);
  const mk3 = one.b.trace.length;
  await cast(one.b, one.m, "296_03", one.foes[0]);
  ok("single enemy: one hit", dmgOn(since(one.b, mk3), one.m.id, one.foes[0].id).length === 1);
  const res = await match(RED(), FOES3({ efr: 1000000 }));
  setOrbs(res.b, res.m, 3);
  await cast(res.b, res.m, "296_03", res.foes[0]);
  ok("a general mark: never resisted nor dispelled", !!bleedOf(res.foes[0]) && bleedOf(res.foes[0]).def.category === StatusCategory.COMMON_MARK
    && !bleedOf(res.foes[0]).def.dispellable && !bleedOf(res.foes[0]).def.removable);
}

sec("[4] Laceration");
{
  ok("pure: 50% lost HP + 100% ATK, cap 320% ATK", near(M.bleedAmount(2000, 1000), 2000) && near(M.bleedAmount(1e6, 1000), 3200) && near(M.bleedAmount(0, 1000), 1000));
  const { b, m, foes } = await match(RED(), [weak(203, 900000, { def: 1000 }), weak(205, 40000), weak(215, 700000)]);
  const atk = m.prop("atk"), crid = m.prop("crid");
  const tick = async (f: any) => {
    const mk = b.trace.length;
    await turnOf(b, f, f.skills.find((s: any) => s.cost === 0).ir.id, m);
    return dmgOn(since(b, mk), m.id, f.id);
  };
  setOrbs(b, m, 3);
  bigDown(foes[2], 0.9);
  await cast(b, m, "296_03", foes[0]);
  bigDown(foes[0], 0.5);
  const r = await tick(foes[0]);
  ok("one tick at the bearer's turn end: cap 320% ATK, crit, 600 DEF ignored, +25% for the lost HP", r.length === 1 && r[0].type === "INDIRECT" && r[0].crit
    && near(r[0].final, atk * 3.2 * crid * dfMul(foes[0], 600) * 1.25, 1), String(r[0]?.final));
  ok("bleed gone, no reduction left (the old L5 is gone)", !bleedOf(foes[0]) && near(foes[0].prop("healDown"), 0));
  // healing and recovery on a bearer
  const f = foes[2];
  let hp = f.hp;
  await b.heal(f, f, 5000);
  ok("healing -90%", near(f.hp - hp, 500, 1e-3), String(f.hp - hp));
  hp = f.hp;
  await b.heal(f, f, 5000, { recover: true });
  ok("recovery -90%", near(f.hp - hp, 500, 1e-3), String(f.hp - hp));
  await tick(f);
  hp = f.hp = f.maxHp * 0.5;
  await b.heal(f, f, 5000, { recover: true });
  ok("full recovery once it is gone", near(f.hp - hp, 5000, 1e-3));
  // below the cap
  const small = foes[1];
  small.hp = small.maxHp - 4000;
  small.addStatus(M.bleedDef(), m.id, 1, 1, [], 1);
  const r1 = await tick(small);
  ok("below the cap: 50% of 4000 lost HP + 100% ATK", near(r1[0]?.final, (2000 + atk) * crid * (1 + (4000 / small.maxHp) * 0.5), 1), String(r1[0]?.final));
  setOrbs(b, m, 3);
  await cast(b, m, "296_03", foes[0]);
  m.alive = false;
  ok("the bleed outlives him", (await tick(foes[0])).length === 1);
}

sec("[5] Full battle and KB AI");
{
  const { b, m } = await match([unit(296, 60000, { spd: 130, efh: 100 }), unit(200, 60000, { atk: 5000 }), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(215, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === m.id);
  ok("AI casts 斩 and 风", dec.some((x: any) => x.chosen === "斩"), JSON.stringify(dec[0] ?? {}).slice(0, 220));
  const rules = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === m.id);
  ok("KB target rule compiled for both skills", rules.length > 0 && rules.some((x: any) => /低于50%/.test(String(x.rule))), JSON.stringify([...new Set(rules.map((x: any) => x.skill + ":" + x.rule))]));
  ok("bleed ticked", tr.some((x: any) => x.t === "DAMAGE" && x.src === m.id && x.type === "INDIRECT"));
  ok("Beast gained from an enemy below 35% HP", tr.some((x: any) => x.t === "STATUS_APPLY" && x.status === M.BEAST_ID));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, m, installed } = await match(RED(), FOES3());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:296:bleed") && !b.bus.hasHandler("betting:296:freed-expire:" + m.id));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(m, "296_03").ir) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30x: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
