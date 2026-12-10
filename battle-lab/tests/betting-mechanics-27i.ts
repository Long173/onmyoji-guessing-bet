// tests/betting-mechanics-27i.ts — engine: enemies can target summons (user ruling "nhắm đc vật triệu hồi").
//   Targetable summons follow the shikigami in Battle.enemiesOf (untargetable ones and off-field forms stay out);
//   a single-target AI rule can pick a summon, an all-enemy skill hits it; a summon dying never ends the battle and
//   victory counts shikigami only; in a real battle the Serpent God (Fallen God Orochi) is defeated, Orochi returns
//   (kernel returnForm drops the off-field note) and can be healed. MAX (betting) mode.
// Run: node battle-lab/tests/betting-mechanics-27i.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, DamageType } = await import(R + "kernel/types.ts");
const { dealDamage, healTarget } = await import(R + "kernel/damage.ts");
const { gainOrbs, ensureGlobalHandler } = await import(R + "compile/betting-shared.ts");
const K = await import(R + "compile/betting-kyonshi-imoto.ts");
const O = await import(R + "compile/betting-fallen-god-orochi.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t27i" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  K.KIT.install!(b, b.allEntities());
  O.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, red: b.teams[0].members as any[], blue: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((x: any) => x.ir?.id === id);
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
async function kill(b: any, src: any, dst: any) {
  await dealDamage(b, { source: src, target: dst, base: 1e9, rate: 1, type: DamageType.NORMAL });
  await b.drainEvents();
}
const plainSummon = (b: any, owner: any, name: string) => b.addSummon(owner, {
  tipsId: "t27i_" + name, name, hp: { prop: "hp", ratio: 0.5 }, inheritInitialStats: false, noAction: true,
  suppressSoul: true, suppressPassive: true, immuneTo: [], inherit: [], spdBonus: 0, onDefeatRevive: null,
  victoryRule: null, oncePerTarget: false, maxEntries: null, evidence: "test",
}, { hasSkills: false });

sec("[1] enemiesOf lists targetable summons after the shikigami");
{
  const { b, red, blue } = await match([unit(226, 30000), unit(243, 30000)], [unit(201, 30000), unit(237, 30000)]);
  const d = K.summonDog(b, red[0]);
  const list = b.enemiesOf(blue[0].teamId);
  ok("Tomato is an enemy target", list.includes(d));
  ok("shikigami first, summon last", list[list.length - 1] === d && list.slice(0, 2).every((e: any) => red.includes(e)), list.map((e: any) => e.id).join(","));
  ok("own summons are not enemies", !b.enemiesOf(red[0].teamId).includes(d));
  d.setTargetable(false, "t27i");
  ok("explicitly untargetable summon stays out", !b.enemiesOf(blue[0].teamId).includes(d));
  d.setTargetable(true, "t27i");
  d.alive = false;
  ok("dead summon stays out", !b.enemiesOf(blue[0].teamId).includes(d));
}

sec("[2] Single-target attack on a summon (AI rule + hit)");
{
  const { b, red, blue } = await match([unit(226, 30000), unit(243, 30000)], [unit(226, 30000), unit(237, 30000)]);
  const d = K.summonDog(b, red[0]);
  d.hp = d.maxHp * 0.1;   // blue Kyonshi Imoto's KB basic rule: "优先选择血量低于20%的单位"
  const basic = sk(blue[0], "226_01");
  const picked = basic.pickTarget(b, blue[0], b.enemiesOf(blue[0].teamId));
  ok("AI rule (<20% HP first) picks the summon", picked === d, String(picked?.id));
  const mk = b.trace.length;
  await b.runPseudoTurn(blue[0], "PSEUDO_TURN", { skill: basic, target: picked });
  await b.drainEvents();
  ok("the single-target attack hits the summon", since(b, mk).some((t: any) => t.t === "DAMAGE" && t.src === blue[0].id && t.dst === d.id));
}

sec("[3] All-enemy attack hits the summon");
{
  const { b, red, blue } = await match([unit(226, 30000), unit(243, 30000)], [unit(201, 30000), unit(237, 30000)]);
  const d = K.summonDog(b, red[0]);
  gainOrbs(b, blue[0], blue[0].teamId, 8, "t27i");
  const mk = b.trace.length;
  await b.runPseudoTurn(blue[0], "PSEUDO_TURN", { skill: sk(blue[0], "201_03"), target: red[0] });
  await b.drainEvents();
  const dst = new Set(since(b, mk).filter((t: any) => t.t === "DAMAGE" && t.src === blue[0].id).map((t: any) => t.dst));
  ok("暴风雪 (all enemies) hits both shikigami and the summon", dst.has(red[0].id) && dst.has(red[1].id) && dst.has(d.id), [...dst].join(","));
  ok("the summon lost HP", d.hp < d.maxHp);
}

sec("[4] Victory ignores summons");
{
  const { b, red, blue } = await match([unit(243, 30000), unit(237, 30000)], [unit(201, 30000), unit(205, 30000)]);
  const s = plainSummon(b, red[0], "a");
  ok("summon created on Red", !!s && b.teams[0].summons.includes(s));
  await kill(b, blue[0], s);
  ok("a summon dying does not end the battle", !s.alive && b.checkVictory() === false && b.winner == null);
  const s2 = plainSummon(b, red[0], "b");
  ok("a second summon can take the freed slot", !!s2 && s2.alive && s2.id !== s.id);
  for (const m of red) await kill(b, blue[0], m);
  ok("every Red shikigami dead with a Red summon alive ⇒ Blue wins", s2.alive && b.checkVictory() === true && b.winner === 1, b.endReason);
  ok("first death recorded is a shikigami, not the summon", b.firstDeathId === red[0].id, String(b.firstDeathId));
}

sec("[5] Real battles: the Serpent God is defeated, Orochi returns and can be healed");
{
  let defeats = 0, returned = 0, healable = 0, healedOk = 0, serpentHit = 0, finished = 0;
  for (let seed = 1; seed <= 6; seed++) {
    // Low-ATK Orochi ⇒ a small Serpent God (380% of his ATK) that the enemy AoE can break before its Ritual.
    const { b } = await match([unit(383, 30000, { atk: 600 }), unit(203, 30000), unit(205, 30000)],
      [unit(201, 40000, { atk: 6000 }), unit(243, 40000, { atk: 6000 }), unit(221, 40000, { atk: 6000 }), unit(237, 40000, { atk: 6000 })], seed, false);
    ensureGlobalHandler(b, "t27i:serpent-death", EV.DEATH, async (ctx: any) => {
      const t = ctx?.target;
      if (!t || !O.isSerpent(t)) return;
      defeats++;
      const o = O.ownerOf(b, t);
      if (!o?.alive) return;
      if (o.caps.canBeTargeted !== false && !o.statuses.some((s: any) => s.def.id === "form_off_field")) returned++;
      if (!o.notes.some((n: string) => n.startsWith("offField:form:"))) healable++;
      const hp0 = o.hp;
      o.hp = Math.max(1, o.hp - 500);
      const healed = await healTarget(b, o, o, 100);
      if (healed > 0) healedOk++;
      o.hp = hp0;
    });
    await b.run();
    const tr = b.trace as any[];
    const serpents = new Set(tr.filter((t: any) => t.t === "SUMMON_CREATE" && t.tipsId === "3831").map((t: any) => t.summon));
    serpentHit += tr.filter((t: any) => t.t === "DAMAGE" && t.src >= 200 && serpents.has(t.dst)).length;
    if (b.winner === 0 || b.winner === 1) finished++;
  }
  ok("battles finish", finished === 6, String(finished));
  ok("enemies hit the Serpent God", serpentHit > 0, String(serpentHit));
  ok("the Serpent God is defeated in real battles", defeats > 0, String(defeats));
  ok("Orochi is back on the field when it falls", returned > 0 && returned === healable, returned + "/" + healable);
  ok("returned Orochi can be healed (no stale off-field note)", healedOk > 0 && healedOk === returned, healedOk + "/" + returned);
}

console.log(`\nbetting-mechanics-27i: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
