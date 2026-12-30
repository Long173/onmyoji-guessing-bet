// tests/betting-awakened-c.ts — kits corrected from the vdlonmyoji sub-skills (skills[].awake.extra), MAX (betting) mode:
//   Dodomeki 293 (2934 Evil Light), Shiranui 330 (3305 per-onibi strikes), Bake-kujira 332 (Offense stance 3324-3326),
//   Suzuhikohime 376 (3764 heals per dead ally), Kingyo 282 (2824 Fish Fury, 40% damage sharing); BASE: nothing.
// Run: node battle-lab/tests/betting-awakened-c.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const DO = await import(R + "compile/betting-dodomeki.ts");
const SH = await import(R + "compile/betting-shiranui.ts");
const KU = await import(R + "compile/betting-kujira.ts");
const SU = await import(R + "compile/betting-suzuhiko.ts");
const KI = await import(R + "compile/betting-kingyo282.ts");
const { goldfishOf } = await import(R + "compile/betting-mechanics.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}, soulIds: number[] = []) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds,
});
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "awakened-c" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  if (startup) await b.runStartup();
  const team = b.teams[0].members as any[];
  return { b, me: team[0], team, foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const cast = async (b: any, e: any, id: string, target: any, opts?: any) => {
  const s = sk(e, id);
  await b.withinResolution({ id: "SKILL:" + s.name, type: "SKILL" }, () => s.execute(b, e, target, undefined, opts));
  await b.drainEvents();
};
const dispatch = async (b: any, code: string, a: any, more: any = {}) => {
  await b.bus.dispatch(code, { battle: b, actor: a, type: "NORMAL", ...more }, a.id, a.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const kill = async (b: any, src: any, dst: any) => { await b.damage(src, dst, 1e9, DamageType.TRUE, 1, null); await b.drainEvents(); };
/** Forces every probability roll of the next calls. */
const forceRolls = (b: any, value: boolean) => { b.rng.testHit = () => value; };
const FOES = () => [unit(243, 40000), unit(201, 40000), unit(210, 40000)];
const damages = (tr: any[], src: any, dst?: any) => tr.filter(t => t.t === "DAMAGE" && t.src === src.id && (!dst || t.dst === dst.id));

sec("[1] Dodomeki 293: Evil Light");
{
  ok("base: 244% + 8% max HP per gazed enemy", near(DO.evilLightBase(10000, 50000, 2), 24400 + 8000));
  ok("whole hit capped at 600% ATK", near(DO.evilLightBase(1000, 1e6, 3), 6000));
  const { b, me: d, foes } = await match([unit(293, 40000, { atk: 20000 }), unit(237, 40000)], FOES());
  const [v, f2, f3] = foes;
  b.teams[0].orbs.orb = 8;
  for (const f of foes) f.addStatus(DO.gazeDef(), d.id, 1, 1, [], 1);
  b.teams[1].orbs.orb = 4;
  const mark = b.trace.length;
  await b.runTurn(v, "NORMAL");
  const tr = since(b, mark), hits = damages(tr, d, v).filter(t => t.type === "INDIRECT");
  ok("one indirect hit by Dodomeki on the caster", hits.length === 1, String(hits.length));
  ok("amount counts all 3 gazed enemies", near(hits[0]?.breakdown?.base ?? 0, 20000 * 2.44 + v.maxHp * 0.24, 1), String(hits[0]?.breakdown?.base));
  ok("the other gazed enemies are not hit by Evil Light", !damages(tr, d, f2).length && !damages(tr, d, f3).length);
  ok("Gaze State removed from all her enemies", foes.every(f => !DO.gazeOf(f)));
  for (const f of foes) f.addStatus(DO.gazeDef(), d.id, 1, 1, [], 1);
  b.teams[1].orbs.orb = 2;
  await b.runTurn(f2, "NORMAL");
  ok("short of onibi: not cast, the others stay gazed", !!DO.gazeOf(v) && !!DO.gazeOf(f3));
}

sec("[2] Shiranui 330: 46% ATK on 1 random enemy per onibi left");
{
  const { b, me: s, foes } = await match([unit(330, 40000), unit(237, 40000)], FOES());
  await kill(b, foes[0], s);
  ok("Parting Sorrow", SH.inSorrow(s));
  const songHits = (tr: any[]) => {
    const i = tr.findIndex(t => t.t === "SKILL_FORM" && t.skill === "离歌");
    return i < 0 ? [] : damages(tr.slice(i), s);
  };
  b.teams[0].orbs.orb = 7;
  let mark = b.trace.length;
  await cast(b, s, "330_03s", foes[0]);
  let hits = songHits(since(b, mark));
  ok("4 onibi paid, 3 left: 3 single strikes, not 3 per enemy", b.teams[0].orbs.current === 3 && hits.length === 3, b.teams[0].orbs.current + " / " + hits.length);
  ok("each strike is 46% ATK", hits.every(t => near(t.breakdown.base, s.prop("atk") * 0.46, 1)), hits.map(t => t.breakdown.base).join(","));
  const seen = new Set<number>();
  for (let i = 0; i < 6; i++) { b.teams[0].orbs.orb = 7; mark = b.trace.length; await cast(b, s, "330_03s", foes[0]); songHits(since(b, mark)).forEach(t => seen.add(t.dst)); }
  ok("targets vary (random)", seen.size > 1, String(seen.size));
  b.teams[0].orbs.orb = 4;
  mark = b.trace.length;
  await cast(b, s, "330_03s", foes[0]);
  ok("no onibi left: no strike", !songHits(since(b, mark)).length);
  b.teams[0].orbs.orb = 5;
  mark = b.trace.length;
  await cast(b, s, "330_03s", foes[0], { free: true });
  hits = songHits(since(b, mark));
  ok("a free cast gives no strike", !hits.length && b.teams[0].orbs.current === 5, String(hits.length));
}

sec("[3] Bake-kujira 332: Offense stance");
{
  const { b, me: k, team, foes } = await match([unit(332, 40000, { atk: 4000 }), unit(237, 40000), unit(262, 40000)], FOES());
  const [, a] = team, v = foes[1];
  const spd0 = a.prop("spd"), crid0 = a.prop("crid");
  ok("Defense stance: no SPD / crit damage aura", !a.hasStatus(KU.OFFENSE_AURA_ID));
  b.teams[0].orbs.orb = 8;
  await cast(b, k, "332_03", k);
  ok("Offense aura: +30 SPD, +30% crit damage; Defense aura gone", KU.stanceOf(k) === "OFFENSE" && near(a.prop("spd") - spd0, 30) && near(a.prop("crid") - crid0, 0.3) && !a.hasStatus(KU.AURA_ID),
    (a.prop("spd") - spd0) + " / " + (a.prop("crid") - crid0));
  const strike = async (crit: boolean) => { b.rng.testHit = () => crit; const m = b.trace.length; await cast(b, k, "332_01", v); return damages(since(b, m), k, v)[0]; };
  const plain = await strike(false), crit = await strike(true), crid = k.prop("crid");
  ok("Whalebone: Open: a crit is a Double Crit", !plain.crit && crit.crit && near(crit.final / plain.final, crid * crid, 0.01), (crit.final / plain.final).toFixed(3) + " vs " + (crid * crid).toFixed(3));
  ok("no Bone Shield in Offense stance", !team.some(e => KU.hasBone(e)));
  const allyBasic = async (roll: boolean, type = "NORMAL", id = "237_01") => {
    forceRolls(b, roll); const m = b.trace.length;
    await dispatch(b, EV.SKILL_END, a, { skill: sk(a, id), target: v, type });
    return since(b, m).filter(t => t.t === "ASSIST" && t.actor === k.id).length;
  };
  ok("assist chance 30%", KU.KUJIRA.assist === 0.3);
  ok("ally normal attack, roll won: assist", await allyBasic(true) === 1);
  ok("roll lost: none", await allyBasic(false) === 0);
  ok("ally counter / assist (pseudo turn): none", await allyBasic(true, "PSEUDO_TURN") === 0);
  forceRolls(b, false);
  b.teams[0].orbs.orb = 8;
  await cast(b, k, "332_03", k);
  const shield = (e: any) => e.shields.filter((x: any) => !x.broken && String(x.id).includes(KU.SHIELD_TAG));
  ok("Circular Formation: Defense stance, 108% ATK shield on every ally", KU.stanceOf(k) === "DEFENSE" && team.every(e => shield(e).length === 1 && near(shield(e)[0].value, k.prop("atk") * 1.08, 1)), team.map(e => shield(e)[0]?.value).join(","));
  ok("undispellable, 2 turns, Offense aura gone", team.every(e => shield(e)[0].dispellable === false && shield(e)[0].ttl === 2) && near(a.prop("spd"), spd0) && a.hasStatus(KU.AURA_ID));
  await dispatch(b, EV.TURN_END, a);
  ok("still up after 1 bearer turn", shield(a).length === 1);
  await dispatch(b, EV.TURN_END, a);
  ok("gone after 2", shield(a).length === 0);
  ok("Defense stance: no assist", await allyBasic(true) === 0);
}
{
  const { b, me: k, team, foes } = await match([unit(332, 40000, { atk: 1e6 }), unit(237, 40000)], FOES());
  KU.setStance(b, k, "OFFENSE", "test");
  b.teams[0].orbs.orb = 8;
  await cast(b, k, "332_03", k);
  ok("shield capped at the ally's max HP", near(team[1].shields.find((x: any) => String(x.id).includes(KU.SHIELD_TAG)).value, team[1].maxHp, 1));
  KU.setStance(b, k, "OFFENSE", "test");
  await kill(b, foes[0], k);
  ok("his death removes the Offense aura", !team[1].hasStatus(KU.OFFENSE_AURA_ID));
}

sec("[4] Suzuhikohime 376: Undying Flame heals per dead ALLY");
{
  const { b, me: s, team, foes } = await match([unit(376, 40000), unit(237, 40000), unit(262, 40000), unit(201, 40000)], FOES());
  await kill(b, foes[0], s);
  ok("enters at 50% max HP", SU.inUndying(s) && near(s.hp / s.maxHp, 0.5, 0.01), String(s.hp / s.maxHp));
  ok("self +100% DEF / Crit RES, allies +40%", near(s.prop("def"), 800) && near(s.prop("critRes"), 1) && near(team[1].prop("def"), 560) && near(team[1].prop("critRes"), 0.4));
  s.hp = s.maxHp * 0.2;
  await kill(b, team[1], foes[0]);
  ok("an enemy's death heals nothing", near(s.hp / s.maxHp, 0.2), String(s.hp / s.maxHp));
  await kill(b, foes[1], team[1]);
  ok("an ally's death: +50% max HP", near(s.hp / s.maxHp, 0.7), String(s.hp / s.maxHp));
  await kill(b, foes[1], team[2]);
  ok("back to max HP: returns, ally bonus gone", !SU.inUndying(s) && s.alive && near(team[3].prop("critRes") || 0, 0));
}

sec("[5] Kingyo 282: Fish Fury and damage sharing");
const withFish = async (seed = 1, blue = FOES()) => {
  const x = await match([unit(282, 40000), unit(237, 40000), unit(262, 40000)], blue, seed);
  x.b.teams[0].orbs.orb = 8;
  await cast(x.b, x.me, "282_03", x.me);
  return { ...x, g: goldfishOf(x.b, x.me) as any };
};
{
  const { b, me: k, g, foes } = await withFish();
  ok("the Goldfish is on the action bar with Kingyo's base SPD", !!b.timeline.get(g.id) && near(g.speed, k.base.spd), String(g?.speed));
  const turn = async (push: boolean) => { forceRolls(b, push); const m = b.trace.length; await b.runTurn(g, "NORMAL"); return since(b, m); };
  let tr = await turn(false);
  const hits = damages(tr, g);
  ok("its turn: 1 hit of 100% ATK on 1 enemy", hits.length === 1 && near(hits[0].breakdown.base, g.prop("atk"), 1) && foes.some(f => f.id === hits[0].dst), String(hits.length));
  ok("push lost: no push", !tr.some(t => t.t === "TIMELINE_SHIFT" && t.skill === "鱼之怒"));
  tr = await turn(true);
  ok("push won: target -30% bar", tr.some(t => t.t === "TIMELINE_SHIFT" && t.skill === "鱼之怒" && t.percent === -0.3 && t.id === damages(tr, g)[0].dst));
  g.addStatus(StatusBook.get("stun")!, foes[0].id, 1, 3, [], null);
  ok("unable to act: no Fish Fury", !damages(await turn(false), g).length);
}
{
  const { b, me: k, g, foes } = await withFish(2);
  forceRolls(b, true);
  const mark = b.trace.length;
  for (let i = 0; i < 8; i++) await dispatch(b, EV.TURN_END, foes[0]);
  const tr = since(b, mark);
  ok("counter after 8 enemy turns: 120% on every enemy, no push", foes.every(f => damages(tr, g, f).some(t => near(t.breakdown.base, g.prop("atk") * 1.2, 1))) && !tr.some(t => t.t === "TIMELINE_SHIFT" && t.direction === "push"));
  const left = (f: any) => f.statuses.find((x: any) => x.def.id === "silence");
  ok("Silence runs on the bearer's turns (+1 for the unit whose turn is ending)", left(foes[0])?.remaining === 2 && left(foes[1])?.remaining === 1 && left(foes[1])?.def.durationPolicy === "TARGET_TURN" && k.alive,
    left(foes[0])?.remaining + " / " + left(foes[1])?.remaining);
}
{
  const { b, team, g, foes } = await withFish(3);
  const [, a, c] = team, src = foes[1], basic = src.skills.find((s: any) => s.cost === 0);
  const inSkill = (name: string, fn: () => Promise<any>) => b.withinResolution({ id: "SKILL:" + name, type: "SKILL" }, fn);
  let ha = a.hp, hc = c.hp, hg = g.hp;
  await inSkill(basic.name, async () => { await b.damage(src, a, 1000, DamageType.TRUE); await b.damage(src, a, 1000, DamageType.TRUE); await b.damage(src, c, 1000, DamageType.TRUE); });
  ok("single-target attack: 40% of every hit on the first ally", near(ha - a.hp, 1200, 1) && near(hg - g.hp, 800, 1), (ha - a.hp) + " / " + (hg - g.hp));
  ok("once per attack: a second ally is not protected", near(hc - c.hp, 1000, 1), String(hc - c.hp));
  hc = c.hp;
  await inSkill(basic.name, () => b.damage(src, c, 1000, DamageType.TRUE));
  ok("the next attack protects again", near(hc - c.hp, 600, 1), String(hc - c.hp));
  ha = a.hp; hg = g.hp;
  await b.damage(src, a, 1000, DamageType.TRUE);
  ok("damage outside an attack is not shared", near(ha - a.hp, 1000, 1) && near(g.hp, hg));
  const aoe = src.skills.find((s: any) => JSON.stringify(s.ir?.targeting ?? "").includes("敌方全体"));
  ha = a.hp;
  await inSkill(aoe.name, () => b.damage(src, a, 1000, DamageType.TRUE));
  ok("all-enemy attack is not shared (" + aoe.ir.id + ")", near(ha - a.hp, 1000, 1), String(ha - a.hp));
}

sec("[6] Full battles");
{
  let done = 0, fury = 0, shared = 0, evil = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const { b } = await match([unit(282, 40000), unit(332, 40000), unit(376, 40000), unit(330, 40000), unit(293, 40000)],
      [unit(243, 40000), unit(201, 40000), unit(210, 40000), unit(269, 40000), unit(285, 40000)], seed, false);
    await b.run();
    const tr = b.trace as any[];
    if (b.winner !== undefined && b.winner !== null) done++;
    fury += tr.filter(t => t.t === "SUBCAST" && t.skill === "鱼之怒").length;
    shared += tr.filter(t => t.t === "DAMAGE_SHARED" && t.skill === "金鱼·助阵").length;
    evil += tr.filter(t => t.t === "SKILL_CAST" && t.skill === DO.EVIL_LIGHT).length;
  }
  ok("battles finish", done === 4, String(done));
  ok("Fish Fury, sharing and Evil Light happen", fury > 0 && shared > 0 && evil > 0, [fury, shared, evil].join(" / "));
}

sec("[7] BASE mode: nothing");
{
  setSkillLevelMode("BASE");
  const { b, me: k, team } = await match([unit(282, 40000), unit(332, 40000)], FOES());
  ok("no handlers", !b.bus.hasHandler("betting:282:fury:" + k.id) && !b.bus.hasHandler("betting:282:share:" + k.id) && !b.bus.hasHandler("betting:332:double-crit"));
  ok("no aura", !team.some(e => e.hasStatus(KU.AURA_ID) || e.hasStatus(KU.OFFENSE_AURA_ID)));
  setSkillLevelMode("MAX");
}

console.log("\nbetting-awakened-c: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
