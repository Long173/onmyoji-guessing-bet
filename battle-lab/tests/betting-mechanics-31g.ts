// tests/betting-mechanics-31g.ts — pool kit 风狸 349 Furi (betting-fuuri349.ts), MAX (betting) mode:
//   wiring + IR patches, basic + SPD, bombs (attach, detonate, ignored DEF growth), DEF ignore / crit cut by ATK, dodge,
//   passive suppression, onibi-short fallback, AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-31g.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-fuuri349.ts");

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
const RED = (extra: any = {}) => [unit(349, 40000, extra), unit(202, 30000), unit(203, 30000)];
const FOES = (extra: any = {}) => [weak(203, 900000, extra), weak(205, 800000, extra), weak(202, 700000, extra)];
async function match(red: any[] = RED(), blue: any[] = FOES(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t31g" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, f: b.teams[0].members[0] as any, installed, foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => { await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target }); await b.drainEvents(); };
/** 349_03 with enough onibi: HP lost by each enemy. */
const windmill = async (m: any, target: any): Promise<number[]> => {
  const before = m.foes.map((v: any) => v.hp);
  setOrbs(m.b, m.f, 3);
  await cast(m.b, m.f, "349_03", target);
  return m.foes.map((v: any, i: number) => before[i] - v.hp);
};
const near = (a: number, b: number, eps = 1) => Math.abs(a - b) < eps;
const defMul = (def: number) => 300 / (300 + Math.max(0, def));
const statusOf = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const seal = () => markDef({ id: "t31g:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
const stun = () => markDef({ id: "t31g:stun", name: "眩晕", category: StatusCategory.DEBUFF_STATE, preventsAction: true, dispellable: true, removable: true, desc: "test stun" } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["349_01", "349_02", "349_03"].every(id => bettingKitSkillOf(id)?.module === "betting-fuuri349.ts"));
  ok("skill choice stays compiled", bettingAiRuleOf(349) === null);
  const { b, f, installed } = await match();
  ok("installed once", installed.length === 1 && installed[0].entityId === f.id);
  const n = b.bus.handlers.length;
  M.KIT.install!(b, b.allEntities());
  ok("install idempotent", b.bus.handlers.length === n);
  ok("windmill costs 3", sk(f, "349_03").ir.orb.cost === 3);
}

sec("[1] Basic attack and SPD");
{
  const m = await match();
  const atk = m.f.prop("atk"), spd = m.f.prop("spd");
  const hp = m.foes[0].hp;
  await cast(m.b, m.f, "349_01", m.foes[0]);
  ok("125% ATK, 300 of 400 DEF ignored", near(hp - m.foes[0].hp, atk * 1.25 * defMul(100)), String(hp - m.foes[0].hp));
  ok("+30 SPD, 1 turn outside his turn", m.f.prop("spd") === spd + 30 && statusOf(m.f, M.HASTE_ID)?.remaining === 1);
  await cast(m.b, m.f, "349_01", m.foes[0]);
  ok("recast does not stack", m.f.prop("spd") === spd + 30);
}

sec("[2] Bombs");
{
  const m = await match();
  const [a, c, d] = m.foes, atk = m.f.prop("atk");
  let lost = await windmill(m, a);
  ok("first cast: hit only, no detonation", near(lost[0], atk * 1.25 * defMul(100)) && lost[1] === 0 && lost[2] === 0, lost.join());
  ok("bomb on the target only", M.hasBombOf(a, m.f) && !M.hasBombOf(c, m.f) && m.b.teams[0].orbs.current === 0);
  lost = await windmill(m, c);
  ok("second cast: 125% on the target, 350% indirect on the bomb bearer", near(lost[1], atk * 1.25 * defMul(100)) && near(lost[0], atk * 3.5 * defMul(100)) && lost[2] === 0, lost.join());
  ok("bomb moved, ignored DEF 350", !M.hasBombOf(a, m.f) && M.hasBombOf(c, m.f) && M.ignoredDefOf(m.f) === 350);
  lost = await windmill(m, c);
  ok("same target: its own bomb detonates, a new one is attached", near(lost[1], atk * (1.25 + 3.5) * defMul(50)) && lost[0] === 0 && M.hasBombOf(c, m.f) && M.ignoredDefOf(m.f) === 400, lost.join());
  const bomb = m.b.trace.filter((t: any) => t.t === "DAMAGE" && t.type === "INDIRECT");
  ok("detonation is indirect damage", bomb.length === 2);
  for (let i = 0; i < 8; i++) await windmill(m, i % 2 ? c : d);
  ok("ignored DEF capped at 600", M.ignoredDefOf(m.f) === 600, String(M.ignoredDefOf(m.f)));
  const hp = a.hp;
  await cast(m.b, m.f, "349_01", a);
  ok("never more than the DEF of the unit", near(hp - a.hp, atk * 1.25));

  const s = await match();
  setOrbs(s.b, s.f, 0);
  await cast(s.b, s.f, "349_03", s.foes[0]);
  ok("onibi-short: basic attack, no bomb", !M.hasBombOf(s.foes[0], s.f) && s.foes[0].hp < s.foes[0].maxHp && !!statusOf(s.f, M.HASTE_ID));
  const k = await match(RED(), [weak(203, 900000), weak(205, 10), weak(202, 700000)]);
  await windmill(k, k.foes[0]);
  const after = await windmill(k, k.foes[1]);
  ok("target defeated: the other bomb still detonates, no bomb on the defeated", !k.foes[1].alive && after[0] > 0 && !M.hasBombOf(k.foes[1], k.f));
}

sec("[3] 欺软怕硬");
{
  const strong = await match(RED({ cri: 100 }), FOES({ atk: 9000 }));
  const atk = strong.f.prop("atk");
  let crits = 0;
  for (let i = 0; i < 60; i++) {
    strong.foes[0].hp = strong.foes[0].maxHp;
    await cast(strong.b, strong.f, "349_01", strong.foes[0]);
    if (strong.foes[0].maxHp - strong.foes[0].hp > atk * 1.25 * defMul(400) * 1.2) crits++;
  }
  ok("stronger unit: 100% crit becomes about 20%", crits >= 3 && crits <= 25, crits + "/60");
  ok("the crit cut never stays on him", near(strong.f.prop("cri"), 1, 1e-9));
  const s0 = await match(RED(), FOES({ atk: 9000 }));
  let lost = await windmill(s0, s0.foes[0]);
  ok("stronger unit: full DEF", near(lost[0], atk * 1.25 * defMul(400)), String(lost[0]));
  const eq = await match(RED(), FOES({ atk: 3000 }));
  lost = await windmill(eq, eq.foes[0]);
  ok("equal ATK: full DEF", eq.foes[0].prop("atk") === eq.f.prop("atk") && near(lost[0], atk * 1.25 * defMul(400)));
  const w = await match(RED({ cri: 100 }));
  lost = await windmill(w, w.foes[0]);
  ok("weaker unit: crit untouched", near(lost[0], atk * 1.25 * defMul(100) * w.f.prop("crid")), String(lost[0]));
  const p = await match();
  p.f.addStatus(seal(), p.foes[1].id, 1, 5, [], 1);
  lost = await windmill(p, p.foes[0]);
  ok("passive sealed: full DEF, bomb still attached", near(lost[0], atk * 1.25 * defMul(400)) && M.hasBombOf(p.foes[0], p.f));
}

sec("[4] Dodge");
{
  const trial = async (prep: (m: any) => void, n = 100) => {
    const m = await match(RED(), [unit(203, 900000), unit(205, 800000), unit(202, 700000)]);
    let dodged = 0;
    for (let i = 0; i < n; i++) {
      m.f.hp = m.f.maxHp;
      prep(m);
      await cast(m.b, m.foes[0], "203_01", m.f);
      if (m.f.hp === m.f.maxHp) dodged++;
    }
    return { m, dodged };
  };
  const a = await trial(() => {});
  ok("about 40% of basic attacks dodged", a.dodged >= 25 && a.dodged <= 55, a.dodged + "/100");
  ok("dodged => +100% crit RES, 2 turns, not stacking", near(a.m.f.prop("critRes"), 1, 1e-9) && statusOf(a.m.f, M.CRIT_RES_ID)?.remaining === 2);
  ok("dodge state gone after the action", !statusOf(a.m.f, M.DODGE_ID));
  const s = await trial(m => { if (!statusOf(m.f, "t31g:stun")) m.f.addStatus(stun(), m.foes[1].id, 1, 99999, [], 1); }, 30);
  ok("unable to act: never", s.dodged === 0);
  const p = await trial(m => { if (!statusOf(m.f, "t31g:seal")) m.f.addStatus(seal(), m.foes[1].id, 1, 99999, [], 1); }, 30);
  ok("passive sealed: never", p.dodged === 0);
  const venom = await match(RED(), [unit(285, 900000), unit(205, 800000), unit(202, 700000)]);
  const basic = venom.foes[0].skills.find((x: any) => x.cost === 0);
  let clean = 0, dirty = 0, landed = 0;
  for (let i = 0; i < 30; i++) {
    venom.f.hp = venom.f.maxHp;
    for (const st of venom.f.statuses.filter((x: any) => x.sourceId === venom.foes[0].id)) venom.f.expireStatus(st);
    await cast(venom.b, venom.foes[0], basic.ir.id, venom.f);
    const debuffed = venom.f.statuses.some((x: any) => x.sourceId === venom.foes[0].id && String(x.def.category).startsWith("DEBUFF"));
    if (venom.f.hp === venom.f.maxHp) { if (!debuffed) clean++; else dirty++; }
    else if (debuffed) landed++;
  }
  ok("dodge also blocks the debuffs of the basic attack", clean > 0 && dirty === 0 && landed > 0, clean + " dodged clean, " + dirty + " dodged with a debuff, " + landed + " hit with a debuff");
  const raw = await match();
  let hits = 0;
  for (let i = 0; i < 30; i++) { raw.f.hp = raw.f.maxHp; await raw.b.damage(raw.foes[0], raw.f, 1000, "NORMAL"); if (raw.f.hp < raw.f.maxHp) hits++; }
  ok("damage outside a basic attack: never dodged", hits === 30);
}

sec("[5] AI and full battle");
{
  const f = await match([unit(349, 60000, { spd: 130 }), unit(202, 60000), unit(203, 60000)], [unit(203, 60000), unit(205, 60000), unit(202, 60000)], 3, false);
  await f.b.run();
  const tr = f.b.trace as any[];
  ok("battle finishes", f.b.winner !== undefined && f.b.winner !== null, String(f.b.winner));
  const dec = tr.filter((x: any) => x.t === "AI_DECISION" && x.actor === f.f.id);
  ok("AI casts the windmill", dec.some((x: any) => x.chosen === "风车·雷火弹"), [...new Set(dec.map((x: any) => x.chosen))].join(","));
  const tgt = tr.filter((x: any) => x.t === "AI_TARGET" && x.actor === f.f.id);
  const mine = (name: string) => tgt.filter((x: any) => x.skill === name);
  ok("windmill target rule compiled", mine("风车·雷火弹").length > 0 && mine("风车·雷火弹").every((x: any) => x.applied && x.rule === "优先选择没有雷火弹buff的敌方单位"));
  ok("bombs detonate in a real battle", tr.some((x: any) => x.t === "STATUS_EXPIRE" && x.status === M.BOMB_ID && x.reason === "DETONATED"));
  const haste = tr.filter((x: any) => x.t === "STATUS_APPLY" && x.status === M.HASTE_ID && x.src === f.f.id);
  ok("SPD gained in his own turn lasts 2 ticks", haste.length > 0 && haste.some((x: any) => x.duration === 2), String(haste.length));

  const m = await match();
  const pick = sk(m.f, "349_03").pickTarget;
  ok("no bomb: first enemy", pick(m.b, m.f, m.foes) === m.foes[0]);
  await windmill(m, m.foes[0]);
  ok("skips the enemy with a bomb", pick(m.b, m.f, m.foes) === m.foes[1]);
  const seen = new Set<number>();
  for (let i = 0; i < 40; i++) seen.add(sk(m.f, "349_01").pickTarget(m.b, m.f, m.foes).id);
  ok("basic attack: random enemy", seen.size === 3);
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, f, foes, installed } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:349:dodge:" + f.id) && !b.bus.hasHandler("betting:349:pierce"));
  const x = sk(f, "349_03").ir;
  ok("BASE: IR untouched, hooks inert", !x.statusRefConditionOnly && M.KIT.damageHook!(x) === null
    && M.KIT.target!(f, sk(f, "349_01").ir, foes) === null && M.KIT.afterCast!(b, f, sk(f, "349_01").ir) === false);
  setSkillLevelMode("MAX");
}

console.log("\nbetting-mechanics-31g: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
