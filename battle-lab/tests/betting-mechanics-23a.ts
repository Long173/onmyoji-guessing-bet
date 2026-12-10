// tests/betting-mechanics-23a.ts — match 17 Red kits, MAX (betting) mode:
//   萤草 238 (betting-hotarugusa.ts) · 祝福种子 (+60% base ATK × 2), 吸取 lifesteal / ×2 outside her turn, 生花 heal +
//     −30% / counter vs a weaker attacker (1 per turn), 治愈之光 光合作用 HoT + seed, seed echo of her heals;
//   御馔津 304 (betting-miketsu.ts) · 先机 狐狩界 + 4 灵符 aura, KB AI, 一矢·封魔 (strike + silence/seal/suppress/heal-down),
//     燃爆·破魔箭 +25% per 灵符 consumed;
//   full battle with both kits through the real dispatch (betting-m17.ts → betting-m7.ts hub); BASE mode: nothing.
// Run: node battle-lab/tests/betting-mechanics-23a.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { TurnType, EV, DamageType } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { kbBaseAtk } = await import(R + "compile/betting-shared.ts");
const { M17_KITS } = await import(R + "compile/betting-m17.ts");
const { m7DamageHook } = await import(R + "compile/betting-m7.ts");
const H = await import(R + "compile/betting-hotarugusa.ts");
const M = await import(R + "compile/betting-miketsu.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [],
});
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t23a" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = [...H.KIT.install!(b, b.allEntities()), ...M.KIT.install!(b, b.allEntities())];
  if (startup) await b.runStartup();
  const find = (charId: number, team = 0) => b.teams[team].members.find((e: any) => e.skills.some((s: any) => s.ir?.charId === charId));
  return { b, find, installed };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const costOf = (s: any) => Number(s.cost) || 0;
/** final damage of a 100%-ATK reference hit src → dst (same modifiers), to compare skill ratios. */
const ref = async (b: any, src: any, dst: any) => {
  const r = await dealDamage(b, { source: src, target: dst, base: src.prop("atk"), rate: 1, type: DamageType.NORMAL });
  await b.drainEvents();
  return r.final;
};
const hit = async (b: any, src: any, dst: any, base: number, type = DamageType.NORMAL) => {
  await dealDamage(b, { source: src, target: dst, base, rate: 1, type });
  await b.drainEvents();
};

sec("[0] Wiring");
{
  ok("both kits listed in M17_KITS", M17_KITS.includes(H.KIT) && M17_KITS.includes(M.KIT));
  ok("238_01 patch drops the 30% max-HP heal", JSON.stringify((H.KIT.patches as any)["238_01"].patch.heal) === "[]");
  ok("238_03 patch keeps one 104% ATK heal", (H.KIT.patches as any)["238_03"].patch.heal.length === 1);
  ok("hub damage hooks: 238_01 / 304_03", !!m7DamageHook({ id: "238_01" }) && !!m7DamageHook({ id: "304_03" }));
}

sec("[1] 萤草: seeds at battle start, 生花 vs a weaker / stronger attacker");
{
  const { b, find, installed } = await match([unit(238, 60000), unit(220, 60000)], [unit(220, 900000, { atk: 1000 }), unit(220, 900000, { atk: 99999 })]);
  const k = find(238, 0), [weak, strong] = b.teams[1].members;
  ok("installed for her", installed.some((i: any) => i.entityId === k.id));
  ok("2 祝福种子 on her", H.seedsOn(k) === 2);
  ok("ATK = panel + 2 × 60% base", Math.abs(k.prop("atk") - (3000 + 2 * 0.6 * kbBaseAtk(k))) < 1, `${k.prop("atk")} base ${kbBaseAtk(k)}`);
  k.hp = 30000;
  let m = b.trace.length;
  await hit(b, strong, k, 5000);
  const dS = since(b, m).find((t: any) => t.t === "DAMAGE" && t.dst === k.id);
  ok("stronger attacker: no counter", !since(b, m).some((t: any) => t.t === "COUNTER"));
  ok("heal 19% ATK on being attacked", since(b, m).some((t: any) => t.t === "HEAL" && t.dst === k.id && Math.abs(t.amount - k.prop("atk") * 0.19) < 2), JSON.stringify(since(b, m).filter((t: any) => t.t === "HEAL")));
  m = b.trace.length;
  await hit(b, weak, k, 5000);
  const tr = since(b, m);
  const dW = tr.find((t: any) => t.t === "DAMAGE" && t.dst === k.id);
  ok("weaker attacker: 30% less damage", dS && dW && Math.abs(dW.final / dS.final - 0.7) < 0.01, `${dW?.final} / ${dS?.final}`);
  ok("weaker attacker: countered", tr.some((t: any) => t.t === "COUNTER" && t.actor === k.id && t.target === weak.id));
  const cd = tr.find((t: any) => t.t === "DAMAGE" && t.src === k.id && t.dst === weak.id);
  const r1 = await ref(b, k, weak);
  ok("counter = 吸取 outside her turn: 250% ATK", !!cd && Math.abs(cd.final / r1 - 2.5) < 0.01, `${cd?.final} / ${r1}`);
  ok("吸取 lifesteal", tr.some((t: any) => t.t === "LIFESTEAL" && t.src === k.id && Math.abs(t.ratio - 0.3) < 1e-9));
  m = b.trace.length;
  await hit(b, weak, k, 5000);
  ok("second counter in the same turn refused", !since(b, m).some((t: any) => t.t === "COUNTER"));
}

sec("[2] 治愈之光: 光合作用 + a seed; seed carriers recover her heals; HoT after action; indirect → recovery");
{
  const { b, find } = await match([unit(238, 60000), unit(220, 60000), unit(220, 60000)], [unit(220, 900000)]);
  const k = find(238, 0), [, a1, a2] = b.teams[0].members;
  a1.hp = 20000; a2.hp = 50000; k.hp = 30000;
  ok("afterCast(238_03) handled", await H.KIT.afterCast!(b, k, sk(k, "238_03").ir) === true);
  ok("光合作用 on all allies (2 turns)", [k, a1, a2].every((e: any) => e.statuses.some((s: any) => s.def.id === H.PHOTO_ID && s.remaining === 2)));
  ok("seed to the lowest-HP-ratio ally", H.seedsOn(a1) === 1 && H.seedsOn(a2) === 0);
  const hpA1 = a1.hp;
  let m = b.trace.length;
  await b.heal(k, k, 1000, { crit: false });
  await b.drainEvents();
  ok("her heal echoed to the carrier as recovery", since(b, m).some((t: any) => t.t === "RECOVER" && t.dst === a1.id) && Math.abs(a1.hp - hpA1 - 1000) < 1, `${a1.hp - hpA1}`);
  ok("no echo to a non-carrier", !since(b, m).some((t: any) => t.t === "RECOVER" && t.dst === a2.id));
  m = b.trace.length;
  await b.bus.dispatch(EV.ACTION_END, { actor: a2, type: TurnType.NORMAL }, a2.id, a2.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
  ok("HoT 26% ATK after the bearer's action", since(b, m).some((t: any) => t.t === "HEAL" && t.dst === a2.id && Math.abs(t.amount - k.prop("atk") * 0.26) < 2));
  const hp2 = a2.hp;
  await hit(b, b.teams[1].members[0], a2, 3000, DamageType.INDIRECT);
  ok("first indirect damage converted (no HP lost)", a2.hp >= hp2);
  const hp3 = a2.hp;
  await hit(b, b.teams[1].members[0], a2, 3000, DamageType.INDIRECT);
  ok("second indirect damage in the same turn lands", a2.hp < hp3);
}

sec("[3] 御馔津: 先机 狐狩界, 灵符 aura, KB AI");
{
  const { b, find } = await match([unit(304, 60000), unit(220, 60000)], [unit(220, 900000)]);
  const mk = find(304, 0), ally = b.teams[0].members.find((e: any) => e.id !== mk.id);
  ok("先机 barrier up", M.barrierUp(mk));
  ok("4 灵符", M.talismansOn(mk) === 4);
  ok("aura on the ally: +8% dmg, +4 SPD", Math.abs(ally.prop("dmgDealtB") - 0.08) < 1e-9 && ally.prop("spd") === ally.base.spd + 4, `${ally.prop("dmgDealtB")} ${ally.prop("spd")}`);
  b.teams[0].orbs.orb = 8;
  const picks = new Set<string>();
  for (let i = 0; i < 20; i++) picks.add(M.KIT.ruleSkill!(b, mk, costOf)!.skill.ir.id);
  ok("with 灵符: both 狐狩界 and 燃爆 chosen", picks.has("304_02") && picks.has("304_03"), [...picks].join(","));
  M.setTalismans(b, mk, 0, "test");
  ok("no 灵符 ⇒ 狐狩界", M.KIT.ruleSkill!(b, mk, costOf)!.skill.ir.id === "304_02");
  ok("aura cleared with the stacks", ally.prop("dmgDealtB") === 0);
  b.teams[0].orbs.orb = 1;
  ok("onibi short ⇒ 一矢", M.KIT.ruleSkill!(b, mk, costOf)!.skill.ir.id === "304_01");
  await b.bus.dispatch(EV.TURN_START, { actor: mk, type: TurnType.NORMAL }, mk.id, mk.teamId, (id: number) => b.teamOf(id));
  ok("barrier ends at her turn start", !M.barrierUp(mk));
}

sec("[4] 一矢·封魔 and 燃爆·破魔箭");
{
  const { b, find } = await match([unit(304, 60000, { efh: 1 }), unit(220, 60000)], [unit(220, 900000)]);
  const mk = find(304, 0), foe = b.teams[1].members[0];
  const m = b.trace.length;
  await M.demonSeal(b, mk, foe);
  const tr = since(b, m);
  const d = tr.find((t: any) => t.t === "DAMAGE" && t.src === mk.id && t.dst === foe.id);
  const r0 = await ref(b, mk, foe);
  ok("strike = 100% ATK", !!d && Math.abs(d.final / r0 - 1) < 0.01, `${d?.final} / ${r0}`);
  const ids = foe.statuses.map((s: any) => s.def.id);
  ok("silence + seal + suppress + heal-down", ["silence", "bet:304_seal", "bet:304_suppress", "bet:304_healdown"].every(x => ids.includes(x)), ids.join(","));
  ok("heal-down 75%", Math.abs(foe.prop("healDown") - 0.75) < 1e-9);
  // Barrier up: some enemy action ends within 40 tries trigger it through the real handler.
  let procs = 0;
  for (let i = 0; i < 40; i++) {
    const mm = b.trace.length;
    await b.bus.dispatch(EV.ACTION_END, { actor: foe, type: TurnType.NORMAL }, foe.id, foe.teamId, (id: number) => b.teamOf(id));
    await b.drainEvents();
    if (since(b, mm).some((t: any) => t.t === "PASSIVE_PROC" && t.skill === "一矢·封魔")) procs++;
  }
  ok("handler procs in barrier (≈40%)", procs >= 6 && procs <= 28, String(procs));
  M.setTalismans(b, mk, 8, "test");
  const hook = M.KIT.damageHook!(sk(mk, "304_03").ir)!;
  const m2 = b.trace.length;
  await b.withinResolution({ id: "SKILL:燃爆·破魔箭", type: "SKILL" }, () => hook.run(b, mk, [], foe));
  const d3 = since(b, m2).find((t: any) => t.t === "DAMAGE" && t.src === mk.id);
  const r3 = await ref(b, mk, foe);
  ok("燃爆: 195% × (1 + 8 × 25%) = 585%", !!d3 && Math.abs(d3.final / r3 - 5.85) < 0.02, `${d3?.final} / ${r3}`);
  ok("灵符 consumed", M.talismansOn(mk) === 0);
}

sec("[5] Full battle (real dispatch)");
{
  const { b, find } = await match([unit(238, 60000, { spd: 120 }), unit(304, 60000, { spd: 130 }), unit(220, 60000)],
    [unit(220, 60000, { atk: 2000 }), unit(220, 60000), unit(220, 60000)], 3, false);
  const res = await b.run();
  const k = find(238, 0), mk = find(304, 0);
  ok("battle finished", res && res.turns > 0, JSON.stringify(res));
  ok("先机 狐狩界 in a real battle", b.trace.some((t: any) => t.t === "FIELD_APPLY" && t.src === mk.id));
  const ks = b.turnLog.filter((l: any) => l.actorId === k.id).map((l: any) => l.skill);
  ok("萤草 cast 治愈之光", ks.includes(sk(k, "238_03").name), ks.join(","));
  ok("光合作用 applied in a real battle", b.trace.some((t: any) => t.t === "STATUS_APPLY" && t.status === H.PHOTO_ID));
  const ms = b.turnLog.filter((l: any) => l.actorId === mk.id).map((l: any) => l.skill);
  ok("御馔津 cast skills via the KB AI", ms.some((n: string) => n === sk(mk, "304_02").name || n === sk(mk, "304_03").name), ms.join(","));
  ok("一矢·封魔 procs in a real battle", b.trace.some((t: any) => t.t === "PASSIVE_PROC" && t.skill === "一矢·封魔"));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, find, installed } = await match([unit(238, 30000), unit(304, 30000)], [unit(220, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no seeds", H.seedsOn(find(238, 0)) === 0);
  ok("BASE: no rule / hooks", M.KIT.ruleSkill!(b, find(304, 0), costOf) === null && H.KIT.damageHook!({ id: "238_01" }) === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-23a: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
