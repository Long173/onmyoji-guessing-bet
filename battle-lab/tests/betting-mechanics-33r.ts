// tests/betting-mechanics-33r.ts — 阿修罗 364 Asura (betting-asura.ts), November 2026 rework, MAX (betting) mode:
//   诛灭 (30% initial ATK steal, any killer, max 3 per target, gain cap), saved units, 无间杀戮 (6 Reason, enemies only,
//   randomHitTarget, refill), form cycle over real turns, two Asuras, full battle; BASE: nothing.
// The unchanged rules of the kit are covered by tests/betting-mechanics-14.ts [A1]..[A4].
// Run: node battle-lab/tests/betting-mechanics-33r.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType, TurnType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { markDef } = await import(R + "compile/betting-shared.ts");
const { setRandomHitRule } = await import(R + "compile/betting-random-hit.ts");
const M = await import(R + "compile/betting-asura.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(b));

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId, soulIds: [] as number[],
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
});
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t33r" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  if (startup) await b.runStartup();
  return { b, a: b.teams[0].members[0], allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const basicOf = (e: any) => e.skills.find((s: any) => s.cost === 0);
const hitsOf = (b: any, mark: number, src: number) => (b.trace as any[]).slice(mark).filter(t => t.t === "DAMAGE" && t.src === src);
const lethal = (b: any, src: any, v: any) => b.damage(src, v, 1e9, DamageType.NORMAL);
const turn = async (b: any, e: any, target: any, id = basicOf(e).ir.id) => { await b.runPseudoTurn(e, TurnType.NORMAL, { skill: sk(e, id), target }); await b.drainEvents(); };
const stacks = (v: any) => v.statuses.filter((s: any) => s.def.id === M.ANNIHILATE_ID).reduce((n: number, s: any) => n + s.stacks, 0);
const FOES = (extra: any = {}) => [unit(203, 90000, extra), unit(205, 90000, extra), unit(200, 90000, extra)];

sec("[1] Annihilation: any killer, 30% of the victim's initial ATK, Asura on the field");
{
  const { b, a, allies, foes } = await match([unit(364, 90000), unit(203, 90000)], FOES({ atk: 2000 }));
  await lethal(b, allies[1], foes[0]);
  ok("an ally's kill marks the victim", stacks(foes[0]) === 1 && near(foes[0].prop("atk"), 2000 * 0.7), String(foes[0].prop("atk")));
  ok("Asura gains 600 ATK", near(a.prop("atk"), 3600), String(a.prop("atk")));
  ok("an ally's kill does not switch the form", M.asuraForm(a) === "CRUSH");
  const st = foes[0].statuses.find((s: any) => s.def.id === M.ANNIHILATE_ID);
  ok("a general mark: not dispellable", st.def.category === StatusCategory.COMMON_MARK && !st.def.dispellable && !st.def.removable);
  await b.revive(foes[0], 1000);
  ok("the loss stays after a revival", near(foes[0].prop("atk"), 1400));
  await lethal(b, a, foes[0]);
  ok("second fatal hit: 2 stacks, ATK -60%, own kill switches the form", stacks(foes[0]) === 2 && near(foes[0].prop("atk"), 800) && near(a.prop("atk"), 4200) && M.asuraForm(a) === "SLAUGHTER", String(foes[0].prop("atk")));
  for (let i = 0; i < 2; i++) { await b.revive(foes[0], 1000); await lethal(b, allies[1], foes[0]); }
  ok("at most 3 times on one target", stacks(foes[0]) === 3 && near(foes[0].prop("atk"), 200) && near(a.prop("atk"), 4800), String(a.prop("atk")));
  await lethal(b, foes[1], allies[1]);
  ok("a fallen ally is not marked", stacks(allies[1]) === 0 && near(a.prop("atk"), 4800));
  await lethal(b, foes[1], a);
  await lethal(b, foes[2], foes[1]);
  ok("nothing once Asura has fallen", !a.alive && stacks(foes[1]) === 0);
}

sec("[2] Gain capped at 100% of Asura's initial ATK");
{
  const { b, a, allies, foes } = await match([unit(364, 90000), unit(203, 90000)], FOES({ atk: 8000 }));
  await lethal(b, allies[1], foes[0]);
  ok("first steal: +2400", near(a.prop("atk"), 5400), String(a.prop("atk")));
  await lethal(b, allies[1], foes[1]);
  ok("capped at +3000", near(a.prop("atk"), 6000), String(a.prop("atk")));
  ok("the victim still loses its full 30%", near(foes[1].prop("atk"), 5600), String(foes[1].prop("atk")));
}

sec("[3] Fatal damage that does not defeat");
{
  const { b, a, allies, foes } = await match([unit(364, 90000), unit(203, 90000)], FOES({ atk: 2000 }));
  const guard = markDef({ id: "t33r:guard", name: "t", category: StatusCategory.COMMON_MARK, preventsLethal: "ONE", desc: "免疫下1次受到的致命伤害" } as any, StatusBook);
  foes[0].addStatus(guard, foes[0].id, 1, 99, [], 1);
  await b.damage(a, foes[0], 100, DamageType.NORMAL);
  ok("a hit that is not fatal marks nothing", stacks(foes[0]) === 0);
  await lethal(b, a, foes[0]);
  ok("saved from a fatal hit: marked, form unchanged", foes[0].alive && stacks(foes[0]) === 1 && near(a.prop("atk"), 3600) && M.asuraForm(a) === "CRUSH", JSON.stringify({ alive: foes[0].alive, n: stacks(foes[0]) }));
  foes[1].addShield({ value: 5e5, sourceId: foes[1].id, dispellable: true, tag: "t" });
  await b.damage(allies[1], foes[1], 1e5, DamageType.NORMAL);
  ok("absorbed by a shield: not fatal", stacks(foes[1]) === 0);
  b.lose(foes[2], 1e9);
  await b.resolveLethal(foes[2], allies[1].id);
  ok("an HP loss is not damage", !foes[2].alive && stacks(foes[2]) === 0);
  const s = await match([unit(364, 90000)], [unit(345, 90000), unit(203, 90000)]);
  await lethal(s.b, s.a, s.foes[0]);
  ok("Kidomaru enters Shura: one steal, the mark is wiped with his others", s.foes[0].alive && stacks(s.foes[0]) === 0 && near(s.a.prop("atk"), 3900), String(s.a.prop("atk")));
  s.foes[0].hp = 1; s.foes[0].shields = [];
  for (let i = 0; i < 4; i++) { if (!s.foes[0].alive) await s.b.revive(s.foes[0], 1); await lethal(s.b, s.a, s.foes[0]); }
  ok("the 3 steals stay counted after the wipe", near(s.a.prop("atk"), 5700), String(s.a.prop("atk")));
}

sec("[4] Endless Slaughter: enemies only, 263% / 113%, back to 6 Reason");
{
  const { b, a, allies, foes } = await match([unit(364, 9e6), unit(203, 9e6), unit(205, 9e6)], [unit(203, 9e6), unit(205, 9e6), unit(200, 9e6)]);
  M.setForm(b, a, "SLAUGHTER", "TEST");
  await M.setReason(b, a, 2, "TEST");
  a.hp = a.maxHp * 0.1;
  const hp = a.hp, m = b.trace.length;
  await M.slaughter(b, a);
  const hits = hitsOf(b, m, a.id), atk = a.prop("atk") * (300 / 700) * (1 - 2 * 0.06);
  ok("one sword 263%, two rain hits 113%, all on enemies", hits.length === 3 && new Set(hits.map(t => t.dst)).size === 3 && hits.every(t => foes.some(f => f.id === t.dst))
    && near(hits[0].final, atk * 2.63, 1e-3) && hits.slice(1).every(t => near(t.final, atk * 1.13, 1e-3)), hits.map(t => t.dst + ":" + t.final).join(" "));
  ok("allies untouched", allies.slice(1).every(e => e.hp === e.maxHp));
  ok("Reason 2 => 6, 4 points heal 32%", M.reasonOf(a) === 6 && near((a.hp - hp) / a.maxHp, 0.32, 1e-3), String((a.hp - hp) / a.maxHp));
  setRandomHitRule(b, () => foes[2]);
  const m2 = b.trace.length;
  await M.setReason(b, a, 0, "TEST");
  await M.slaughter(b, a);
  const h2 = hitsOf(b, m2, a.id);
  ok("the random sword goes through randomHitTarget, the rain hits the others", h2[0].dst === foes[2].id && h2.length === 3 && new Set(h2.map(t => t.dst)).size === 3);
}

sec("[5] Form cycle over real turns");
{
  const { b, a, allies, foes } = await match([unit(364, 9e6), unit(203, 9e6), unit(205, 9e6)], [unit(203, 9e6), unit(205, 9e6)]);
  M.setForm(b, a, "SLAUGHTER", "TEST");
  await M.setReason(b, a, 5, "TEST");
  let m = b.trace.length;
  await turn(b, a, foes[0]);
  ok("5 Reason: slaughter, refill to 6, then the basic spends 1", hitsOf(b, m, a.id).length === 3 && M.reasonOf(a) === 5 && M.asuraForm(a) === "SLAUGHTER", String(M.reasonOf(a)));
  await turn(b, allies[1], foes[0]);
  await turn(b, foes[0], a);
  ok("+1 per ally turn, none per enemy turn", M.reasonOf(a) === 6, String(M.reasonOf(a)));
  await turn(b, allies[2], foes[0]);
  ok("allies still raise it above 6", M.reasonOf(a) === 7);
  m = b.trace.length;
  await turn(b, a, foes[0]);
  ok("7 Reason: Mighty Crush, refill to 9, only the basic", hitsOf(b, m, a.id).length === 1 && M.asuraForm(a) === "CRUSH" && M.reasonOf(a) === 8, String(M.reasonOf(a)));
}

sec("[5b] Taishakuten's turn end: 3 points more");
{
  const { b, a, allies, foes } = await match([unit(364, 9e6), unit(363, 9e6)], [unit(203, 9e6), unit(205, 9e6)]);
  M.setForm(b, a, "SLAUGHTER", "TEST");
  await M.setReason(b, a, 1, "TEST");
  await turn(b, allies[1], foes[0]);
  ok("1 + 1 + 3 = 5 Reason", M.reasonOf(a) === 5, String(M.reasonOf(a)));
}

sec("[6] Two Asuras keep their own state; one per side");
{
  const { b, allies, foes } = await match([unit(364, 90000), unit(364, 90000)], [unit(364, 90000, { atk: 1000 }), unit(203, 90000, { atk: 2000 })]);
  await lethal(b, allies[1], foes[1]);
  ok("both living Asuras steal, only the killer switches", near(allies[0].prop("atk"), 3600) && near(allies[1].prop("atk"), 3600)
    && M.asuraForm(allies[0]) === "CRUSH" && M.asuraForm(allies[1]) === "SLAUGHTER");
  ok("the enemy Asura takes nothing from its own side", near(foes[0].prop("atk"), 1000));
}

sec("[7] Coverage and full battle");
{
  ok("coverage text is the rework", /30%/.test(String(bettingKitSkillOf("364_01")?.note ?? "")) && /6/.test(String(bettingKitSkillOf("364_02")?.note)));
  const { b, a } = await match([unit(364, 40000, { atk: 6000, spd: 130 }), unit(203, 40000), unit(205, 40000)], FOES(), 4, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes, 诛灭 applied", b.winner !== null && tr.some(t => t.t === "STATUS_APPLY" && t.status === M.ANNIHILATE_ID), String(b.winner));
  ok("slaughter never hits his own side", !tr.some(t => t.t === "DAMAGE" && t.src === a.id && b.teams[0].members.some((e: any) => e.id === t.dst)));
}

sec("[8] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, a, foes } = await match([unit(364, 90000)], FOES());
  await lethal(b, a, foes[0]);
  ok("BASE: no mark, no gain, no form", stacks(foes[0]) === 0 && near(a.prop("atk"), 3000) && M.asuraForm(a) === "CRUSH");
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-33r: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
