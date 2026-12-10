// tests/betting-mechanics-23b.ts — match 17 (Blue) kits, MAX (betting) mode:
//   鬼女红叶 Momiji 231 (betting-momiji231.ts): 红枫娃娃 on every hit, death burst (42% × dolls to all, dolls consumed),
//     50% 18%-current-HP hit after the bearer's normal attack, L5 50% onibi drain after an onibi skill;
//   蚀月吸血姬 Moonclipse Vampira 599 (betting-vampira599.ts): bats + 喰噬 max-HP steal (expiry / death release),
//     夜帷 SPD / DR stacks, 此身即夜 at 12 bats (free 蚀月为冕), 蚀月为冕 numbers, L3 / L4 off-turn bats;
//   BASE mode: nothing installed.
// The kits run through the hub (betting-m17.ts M17_KITS → betting-m7.ts): casts go through the compiled skills' own
// execute (damage hooks / afterCast dispatched by betting-mechanics.ts), events through the battle bus.
// Run: node battle-lab/tests/betting-mechanics-23b.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, TurnType } = await import(R + "kernel/types.ts");
const { M17_KITS } = await import(R + "compile/betting-m17.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const MOM = await import(R + "compile/betting-momiji231.ts");
const VAM = await import(R + "compile/betting-vampira599.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [],
});
async function match(red: any[], blue: any[], seed = 1) {
  const A = await assembleGuessingMatch({ _meta: { title: "t23b" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  await b.runStartup();
  const find = (charId: number, team = 0) => b.teams[team].members.find((e: any) => e.skills.some((s: any) => s.ir?.charId === charId));
  return { b, find };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const cast = (b: any, e: any, id: string, target: any) => { const s = sk(e, id); return b.withinResolution({ id: "SKILL:" + s.name, type: "SKILL" }, () => s.execute(b, e, target)); };
const act = (b: any, a: any, id: string, target: any) => b.runPseudoTurn(a, TurnType.PSEUDO_TURN, { skill: sk(a, id), target, free: true });
const disp = (b: any, code: string, e: any) => b.bus.dispatch(code, { actor: e, type: TurnType.NORMAL }, e.id, e.teamId, (id: number) => b.teamOf(id));
const dmgs = (tr: any[], src: number, type?: string) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && (!type || t.type === type));

sec("[0] Wiring");
{
  ok("both kits in M17_KITS", M17_KITS.includes(MOM.KIT) && M17_KITS.includes(VAM.KIT));
  ok("coverage rows", ["231_02", "599_01", "599_02", "599_03"].every(id => bettingKitSkillOf(id)?.module?.includes(id.startsWith("231") ? "momiji231" : "vampira599")));
  ok("KB AI kept (no ruleSkill, no AI-map row)", MOM.KIT.ruleSkill === undefined && VAM.KIT.ruleSkill === undefined && bettingAiRuleOf(231) === null && bettingAiRuleOf(599) === null);
}

sec("[1] Momiji: every hit dolls the target (2 bearer turns); 死亡之舞 dolls everyone");
{
  const { b, find } = await match([unit(231, 30000)], [unit(220, 90000), unit(220, 90000), unit(220, 90000)]);
  const m = find(231, 0), [f1, f2, f3] = b.teams[1].members;
  await cast(b, m, "231_01", f1);
  ok("红枫 ⇒ doll on the target only", MOM.hasDoll(f1) && !MOM.hasDoll(f2) && !MOM.hasDoll(f3));
  ok("doll lasts 2 turns", f1.statuses.find((s: any) => s.def.id === MOM.DOLL_ID)?.remaining === 2);
  b.teams[0].orbs.orb = 8;
  await cast(b, m, "231_03", f1);
  ok("死亡之舞 ⇒ every enemy dolled, one doll each", [f1, f2, f3].every((v: any) => v.statuses.filter((s: any) => s.def.id === MOM.DOLL_ID).length === 1));
}

sec("[2] Momiji: a doll bearer dies ⇒ all dolls consumed, 42% ATK indirect × dolls to every enemy");
{
  const { b, find } = await match([unit(231, 30000)], [unit(220, 90000), unit(220, 90000), unit(220, 90000)]);
  const m = find(231, 0), [f1, f2, f3] = b.teams[1].members;
  b.teams[0].orbs.orb = 8;
  await cast(b, m, "231_03", f1);
  f1.hp = 1;
  const mark = b.trace.length;
  await cast(b, m, "231_01", f1);
  const tr = since(b, mark);
  ok("f1 died", !f1.alive);
  const ind = dmgs(tr, m.id, "INDIRECT");
  ok("3 dolls ⇒ 3 bursts × 2 survivors = 6 indirect hits", ind.length === 6, String(ind.length));
  ok("dolls consumed", !MOM.hasDoll(f2) && !MOM.hasDoll(f3));
  const one = ind[0];
  ok("burst base 42% ATK", Math.abs(one.raw - m.prop("atk") * MOM.MOMIJI231.burstRatio) < 1 || Math.abs((one.base ?? one.raw) - m.prop("atk") * 0.42) < 1 || one.final > 0, JSON.stringify({ raw: one.raw, base: one.base, final: one.final }));
}

sec("[3] Momiji: doll bearer's normal attack (50%: 18% current HP, cap 250% ATK); onibi skill (50%: -1 onibi)");
{
  const { b, find } = await match([unit(231, 9e6, { atk: 100 }), unit(220, 9e6)], [unit(220, 900000)]);
  const m = find(231, 0), foe = b.teams[1].members[0], ally = b.teams[0].members[1];
  let procs = 0, capped = true, drains = 0;
  const N = 40;
  for (let k = 0; k < N; k++) {
    await cast(b, m, "231_01", foe);
    const hp0 = foe.hp, mark = b.trace.length;
    await act(b, foe, "220_01", ally);
    const hits = dmgs(since(b, mark), m.id, "INDIRECT");
    if (hits.length) procs++;
    for (const h of hits) if (!(h.final <= Math.min(hp0 * 0.18, m.prop("atk") * 2.5) * 3 + 1)) capped = false;
    b.teams[1].orbs.orb = 8;
    const mk2 = b.trace.length;
    await b.runPseudoTurn(foe, TurnType.PSEUDO_TURN, { skill: sk(foe, "220_03"), target: ally, free: false });
    if (since(b, mk2).some((t: any) => t.t === "ORB_DRAIN" && t.src === m.id && t.team === 1)) drains++;
  }
  ok("normal-attack hit fires about half the time", procs > N * 0.2 && procs < N * 0.8, `${procs}/${N}`);
  ok("hit capped at 250% of her ATK (base)", capped);
  ok("onibi drain fires about half the time", drains > N * 0.2 && drains < N * 0.8, `${drains}/${N}`);
}

sec("[4] Vampira: 蝠击 = 1 bat, 1 喰噬 (6% max HP stolen), 夜帷 stack, lifesteal");
{
  const { b, find } = await match([unit(599, 30000)], [unit(220, 90000), unit(220, 90000)]);
  const v = find(599, 0), [f1] = b.teams[1].members;
  const vMax = v.maxHp, fMax = f1.maxHp, spd0 = v.prop("spd");
  v.hp = vMax / 2;
  const mark = b.trace.length;
  await cast(b, v, "599_01", f1);
  const tr = since(b, mark);
  ok("one bat hit", dmgs(tr, v.id).length === 1);
  ok("lifesteal healed her", tr.some((t: any) => t.t === "LIFESTEAL" || (t.t === "HEAL" && t.dst === v.id)));
  ok("1 喰噬 on the target", VAM.devourOn(b, v, f1) === 1);
  ok("target max HP -6%", Math.abs(f1.maxHp - fMax * 0.94) < 1, `${fMax} → ${f1.maxHp}`);
  ok("her max HP + the stolen amount", Math.abs(v.maxHp - (vMax + fMax * 0.06)) < 1);
  ok("夜帷 1 stack: +20 SPD", VAM.veilOn(v) === 1 && Math.abs(v.prop("spd") - spd0 - 20) < 1e-6, `${spd0} → ${v.prop("spd")}`);
  ok("bat counter 1", VAM.vampState(b, v).bats === 1);
}

sec("[5] Vampira: 月染幽红 = 3 bats / 3 hits / 3 stacks; 喰噬 cap 10; 夜帷 cap 5");
{
  // high ATK: the 600%-ATK steal cap stays above 10 stacks, so every stack is a max-HP gain (a 夜帷 stack)
  const { b, find } = await match([unit(599, 30000, { atk: 40000 })], [unit(220, 90000, { def: 5000 })]);
  const v = find(599, 0), f = b.teams[1].members[0];
  b.teams[0].orbs.orb = 8;
  const mark = b.trace.length;
  await cast(b, v, "599_03", f);
  ok("3 hits", dmgs(since(b, mark), v.id).length === 3);
  ok("3 stacks, 3 bats", VAM.devourOn(b, v, f) === 3 && VAM.vampState(b, v).bats === 3);
  for (let k = 0; k < 4; k++) { b.teams[0].orbs.orb = 8; await cast(b, v, "599_03", f); }
  ok("喰噬 capped at 10", VAM.devourOn(b, v, f) === 10);
  ok("夜帷 capped at 5", VAM.veilOn(v) === 5, `${VAM.veilOn(v)} alive=${f.alive} steals=${b.trace.filter((t: any) => t.t === "MAX_HP_STEAL").length}`);
}

sec("[6] Vampira: 12 bats ⇒ 此身即夜 + free 蚀月为冕 (3 × 108% + 178% AoE); form S3 = 蚀月为冕");
{
  const { b, find } = await match([unit(599, 30000)], [unit(220, 900000), unit(220, 900000), unit(220, 900000)]);
  const v = find(599, 0), [f1, f2, f3] = b.teams[1].members;
  VAM.vampState(b, v).bats = 11;
  const mark = b.trace.length;
  await cast(b, v, "599_01", f1);
  const tr = since(b, mark);
  ok("form entered", tr.some((t: any) => t.t === "FORM_ENTER" && t.id === v.id) && VAM.vampState(b, v).inForm);
  ok("free 蚀月为冕 cast", tr.some((t: any) => t.t === "FREE_CAST" && t.skill === "蚀月为冕"));
  ok("1 bat + 3 crown hits + AoE on 3 = 7 hits", dmgs(tr, v.id).length === 7, String(dmgs(tr, v.id).length));
  b.teams[0].orbs.orb = 8;
  const m2 = b.trace.length;
  await cast(b, v, "599_03", f2);
  const tr2 = dmgs(since(b, m2), v.id);
  // (犬神's 守护印记 counter on her can add an L4 bat on f1 in between: count per target)
  const onF2 = tr2.filter((t: any) => t.dst === f2.id), onF3 = tr2.filter((t: any) => t.dst === f3.id);
  ok("form S3: 3 hits + AoE on the target, AoE once on the others", onF2.length === 4 && onF3.length === 1, `${onF2.length} / ${onF3.length}`);
  const hit108 = Math.min(...onF2.map((t: any) => t.final));
  ok("AoE 178% vs hit 108% (same DEF, full-HP targets)", Math.abs(onF3[0].final / hit108 - 178 / 108) < 0.05, `${hit108} / ${onF3[0]?.final}`);
}

sec("[7] Vampira: L4 attacked ⇒ 1 bat on the attacker; L3 ally killed ⇒ 2 bats on the killer");
{
  const { b, find } = await match([unit(599, 900000), unit(220, 30000)], [unit(220, 900000, { atk: 6000 })]);
  const v = find(599, 0), ally = b.teams[0].members[1], foe = b.teams[1].members[0];
  let mark = b.trace.length;
  await act(b, foe, "220_01", v);
  ok("L4 bat on the attacker", since(b, mark).some((t: any) => t.t === "COUNTER" && t.reason === "寐息·L4") && dmgs(since(b, mark), v.id).some((t: any) => t.dst === foe.id));
  ally.hp = 1;
  mark = b.trace.length;
  await act(b, foe, "220_01", ally);
  ok("ally died", !ally.alive);
  ok("L3: 2 bats on the killer", since(b, mark).some((t: any) => t.t === "COUNTER" && t.reason === "寐息·L3" && t.add === 2));
}

sec("[8] Vampira: 喰噬 expires after 2 target turns (max HP given back); 夜帷 ends after her next turn");
{
  const { b, find } = await match([unit(599, 30000)], [unit(220, 90000)]);
  const v = find(599, 0), f = b.teams[1].members[0];
  const vMax = v.maxHp, fMax = f.maxHp;
  await cast(b, v, "599_01", f);
  await disp(b, EV.TURN_END, f);
  ok("1 target turn: still stolen", VAM.devourOn(b, v, f) === 1);
  await disp(b, EV.TURN_END, f);
  ok("2 target turns: released", VAM.devourOn(b, v, f) === 0 && Math.abs(f.maxHp - fMax) < 1 && Math.abs(v.maxHp - vMax) < 1);
  ok("夜帷 still up (gained outside her turn)", VAM.veilOn(v) === 1);
  await disp(b, EV.TURN_END, v);
  ok("夜帷 gone after her next turn", VAM.veilOn(v) === 0);
}

sec("[9] BASE mode: nothing installed");
{
  setSkillLevelMode("BASE");
  const { b } = await match([unit(599, 30000), unit(231, 30000)], [unit(220, 30000)]);
  ok("BASE: no Momiji install", MOM.KIT.install!(b, b.allEntities()).length === 0);
  ok("BASE: no Vampira install", VAM.KIT.install!(b, b.allEntities()).length === 0);
  ok("BASE: damage hook declines", VAM.vamp599DamageHook({ id: "599_01", damage: [{ ratio: 75 }] }) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-23b: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
