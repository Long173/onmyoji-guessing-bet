// tests/betting-awakened-a.ts — awakened lines the local KB lacks (vdlonmyoji skills[].awake), MAX (betting) mode:
//   Tenjo Kudari 323, Kidomaru 345, Shokurei 369, Taishakuten 363, Yato no Kami 373, Takiyashahime 338.
// Run: node battle-lab/tests/betting-awakened-a.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { DamageType, EV, TurnType } = await import(R + "kernel/types.ts");
const { applyContested, setNote, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const TEN = await import(R + "compile/betting-tenjo.ts");
const KID = await import(R + "compile/betting-kidomaru.ts");
const SHO = await import(R + "compile/betting-shokurei.ts");
const TAI = await import(R + "compile/betting-taishakuten.ts");
const YAT = await import(R + "compile/betting-yato.ts");
const TAK = await import(R + "compile/betting-takiyashahime.ts");

setSkillLevelMode("MAX");
let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(b));

const unit = (shikigamiId: number, hp: number, extra: any = {}): any => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds: [],
});
async function match(red: any[], blue: any[], seed = 1) {
  const A: any = await assembleGuessingMatch({ _meta: { title: "awakened-a" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b = A.battle;
  b.rules.damageFloat = 0;
  await b.runStartup();
  await b.drainEvents();
  return { b, red: b.teams[0].members as any[], blue: b.teams[1].members as any[] };
}
const FOES = () => [unit(203, 900000), unit(205, 800000), unit(202, 700000)];
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const disp = (b: any, code: string, e: any, type: string = TurnType.NORMAL) => b.bus.dispatch(code, { actor: e, type }, e.id, e.teamId, (id: number) => b.teamOf(id));
const turnStart = (b: any, e: any) => disp(b, EV.TURN_START, e);
const turnEnd = async (b: any, e: any) => { await disp(b, EV.ACTION_END, e); await disp(b, EV.TURN_END, e); await b.drainEvents(); };
const setOrbs = (b: any, team: any, n: number) => { drainOrbs(b, team[0], team[0].teamId, 99, "test"); gainOrbs(b, team[0], team[0].teamId, n, "test"); };
const cast = async (b: any, e: any, id: string, target: any) => {
  await b.runPseudoTurn(e, TurnType.PSEUDO_TURN, { skill: sk(e, id), target });
  await b.drainEvents();
};
const kill = async (b: any, src: any, v: any) => { await b.damage(src, v, 1e9, DamageType.TRUE); await b.drainEvents(); };
const stun = () => StatusBook.get("stun") ?? [...StatusBook.values()].find((d: any) => d.preventsAction && String(d.category).startsWith("DEBUFF"));

sec("[1] Tenjo Kudari 323: +75% own effect RES while the house is awake, control immunity with Joy Marks");
{
  const { b, red, blue } = await match([unit(323, 30000), unit(202, 30000)], FOES());
  const [t, ally] = red;
  ok("asleep: only Rain Shelter (+50% / +25%)", near(t.prop("efr"), 0.5) && near(ally.prop("efr"), 0.25));
  ok("asleep, no marks: control lands", await applyContested(b, blue[0], t, stun(), null, 1, [], { skill: "test", ref: "t" }) === true);
  for (const s of [...t.statuses]) if (s.def.id === stun().id) t.expireStatus(s);
  await turnStart(b, t);
  ok("awake: Tenjo +125% effect RES in all, ally unchanged", near(t.prop("efr"), 1.25) && near(ally.prop("efr"), 0.25), t.prop("efr") + " / " + ally.prop("efr"));
  await cast(b, t, "323_03", ally);
  await turnEnd(b, t);
  ok("marks held outside her turn: still +75%", TEN.joyMarks(t) === 3 && near(t.prop("efr"), 1.25));
  ok("marks held: control is blocked, marks not consumed", await applyContested(b, blue[0], t, stun(), null, 1, [], { skill: "test", ref: "t" }) !== true
    && !t.hasStatus(stun().id) && TEN.joyMarks(t) === 3);
  ok("the ally is not immune", await applyContested(b, blue[0], ally, stun(), null, 1, [], { skill: "test", ref: "t" }) === true);
  for (let i = 0; i < 3; i++) await turnEnd(b, ally);
  ok("marks used up: asleep, back to +50%", TEN.joyMarks(t) === 0 && near(t.prop("efr"), 0.5), String(t.prop("efr")));
}

sec("[2] Kidomaru 345: lethal damage => statuses removed, Shura, once per battle");
{
  const { b, red, blue } = await match([unit(345, 30000), unit(202, 30000)], FOES());
  const k = red[0];
  k.addStatus(stun(), blue[0].id, 1, 1, [], 1);
  ok("concealed and stunned before", KID.concealed(k) && k.hasStatus(stun().id));
  await kill(b, blue[0], k);
  ok("survives at 1 HP in Shura", k.alive && k.hp === 1 && KID.inShura(k), k.alive + " " + k.hp);
  ok("every other status is gone", k.statuses.every((s: any) => s.def.id === KID.SHURA_ID), k.statuses.map((s: any) => s.def.id).join(","));
  const shield = () => k.shields.filter((s: any) => !s.broken).reduce((n: number, s: any) => n + s.value, 0);
  ok("Shura shield 160% ATK", near(shield(), k.prop("atk") * 1.6), String(shield()));
  k.notes = k.notes.filter((n: string) => !n.startsWith("kido345:lethal="));
  await kill(b, blue[0], k);
  ok("unused save: works from inside Shura, the broken old shield does not end the new state",
    k.alive && KID.inShura(k) && near(shield(), k.prop("atk") * 1.6), String(shield()));
  b.environment.round = Number(b.environment?.round ?? 0) + 1;
  await kill(b, blue[0], k);
  ok("second lethal hit kills, also after a referee round", !k.alive);
}
{
  const { b, red, blue } = await match([unit(345, 30000), unit(202, 30000)], FOES());
  const k = red[0];
  const seal = [...StatusBook.values()].find((d: any) => d.suppressPassive && !d.preventsAction)
    ?? { ...stun(), id: "t:seal", name: "seal", preventsAction: false, suppressPassive: true };
  k.addStatus(seal, blue[0].id, 1, 3, [], 1);
  await kill(b, blue[0], k);
  ok("passive sealed: he dies", !k.alive);
}

sec("[3] Shokurei 369: +30% ATK each time an ally enters Full, max 5");
{
  const { b, red } = await match([unit(369, 30000), unit(202, 30000)], FOES());
  const [c, ally] = red;
  const stacks = () => c.statuses.find((s: any) => s.def.id === SHO.CRAFT_ID)?.stacks ?? 0;
  const seen: number[] = [];
  for (let i = 0; i < 6; i++) {
    setOrbs(b, red, 8);
    await cast(b, c, "369_03", ally);
    if (i === 0) ok("eating is not Full yet: no stack", stacks() === 0 && near(c.prop("atk"), 3000));
    await turnStart(b, ally);
    await turnEnd(b, ally);
    b.turn = Number(b.turn ?? 0) + 1;
    seen.push(stacks());
  }
  ok("1, 2, 3, 4, 5 then capped at 5", seen.join(",") === "1,2,3,4,5,5", seen.join(","));
  ok("5 stacks = +150% ATK", near(c.prop("atk"), 7500), String(c.prop("atk")));
  ok("the eater gains no ATK", near(ally.prop("atk"), 3000));
}

sec("[4] Taishakuten 363: 2 more hits on the Golden Lotus bearer, own turn only");
{
  const { b, red, blue } = await match([unit(363, 30000, { efh: 900 }), unit(202, 30000)], FOES());
  const t = red[0], run = TAI.KIT.damageHook!(sk(t, "363_03").ir)!;
  const hits = async () => {
    const mark = b.trace.length;
    await run.run(b, t, [], blue[0]);
    return blue.map(v => since(b, mark).filter((x: any) => x.t === "DAMAGE" && x.src === t.id && x.dst === v.id));
  };
  await turnStart(b, t);
  ok("own turn, no lotus: 1 hit each", (await hits()).map(h => h.length).join() === "1,1,1");
  await TAI.applyLotus(b, t, blue[1], "test");
  ok("lotus landed", TAI.lotusBearer(b, t)?.id === blue[1].id);
  const own = await hits();
  ok("own turn: 3 hits on the bearer, 1 on the others", own.map(h => h.length).join() === "1,3,1", own.map(h => h.length).join());
  ok("each extra hit has the main ratio (159%)", own[1].every((h: any) => near(h.breakdown.atkPortion, t.prop("atk") * 1.59)));
  await turnEnd(b, t);
  ok("outside his turn: 1 hit each", (await hits()).map(h => h.length).join() === "1,1,1");
}

sec("[5] Yato no Kami 373: 7 Dance stacks => Nightfall on the enemy summon, 2 of his turns");
{
  const { b, red, blue } = await match([unit(373, 90000), unit(202, 30000)], [unit(356, 90000), unit(203, 900000)]);
  const y = red[0], s = blue[0];
  await cast(b, s, "356_03", s);
  const h = b.teams[1].summons.find((x: any) => x.alive);
  ok("the halberd stands and is targetable", !!h && b.enemiesOf(0).includes(h));
  let mark = b.trace.length;
  await turnStart(b, y);
  await YAT.gainWaltz(b, y, 7, "TEST");
  ok("Nightfall on it, stacks consumed, no strike", h.hasStatus(YAT.NIGHT_ID) && YAT.waltzStacks(y) === 0
    && !since(b, mark).some((x: any) => x.t === "DAMAGE" && x.src === y.id));
  ok("off the field: alive, slot kept, not targetable, SPD 0", h.alive && h.caps.occupiesSummonSlot && !b.enemiesOf(0).includes(h) && h.prop("spd") === 0);
  ok("bar locked", b.timeline.shift(h.id, 0.5) === false);
  const heals = () => since(b, mark).filter((x: any) => (x.t === "HEAL" || x.t === "RECOVER") && x.src === h.id).length;
  mark = b.trace.length;
  await b.damage(y, s, 3000, DamageType.NORMAL); await b.drainEvents();
  ok("its presence heal is sealed", heals() === 0);
  mark = b.trace.length;
  await YAT.gainWaltz(b, y, 7, "TEST");
  ok("already in Nightfall: the 3 x 77% strike instead", since(b, mark).filter((x: any) => x.t === "DAMAGE" && x.src === y.id && x.type === "TRUE").length === 3);
  await turnEnd(b, y);
  await turnEnd(b, s);
  await turnEnd(b, y);
  ok("still there after his next turn", h.hasStatus(YAT.NIGHT_ID));
  await turnEnd(b, y);
  ok("lifted after his 2nd turn: targetable again", !h.hasStatus(YAT.NIGHT_ID) && b.enemiesOf(0).includes(h));
  mark = b.trace.length;
  await b.damage(y, s, 3000, DamageType.NORMAL); await b.drainEvents();
  ok("its presence heal is back", heals() > 0);
  await YAT.gainWaltz(b, y, 7, "TEST");
  ok("Nightfall again", h.hasStatus(YAT.NIGHT_ID));
  await kill(b, s, y);
  ok("lifted when Yato is defeated", !y.alive && !h.hasStatus(YAT.NIGHT_ID) && h.caps.canBeTargeted);
}
{
  const { b, red } = await match([unit(373, 90000), unit(202, 30000)], FOES());
  const mark = b.trace.length;
  await YAT.gainWaltz(b, red[0], 7, "TEST");
  ok("no enemy summon: 3 x 77% true strike", since(b, mark).filter((x: any) => x.t === "DAMAGE" && x.src === red[0].id && x.type === "TRUE").length === 3);
}

sec("[6] Takiyashahime 338: 5 New Moon Blessings, 1 per own turn end becomes +20% damage");
{
  const { b, red } = await match([unit(338, 30000), unit(202, 30000)], FOES());
  const [t, ally] = red;
  const state = () => [t.prop("critRes"), t.prop("dmgDealtB")].map(v => v.toFixed(2)).join("/");
  ok("battle start: +100% crit RES, no damage bonus", state() === "1.00/0.00", state());
  ok("the ally has none", !ally.hasStatus(TAK.BLESS_ID) && ally.prop("critRes") === 0);
  await turnEnd(b, ally);
  ok("another unit's turn end converts nothing", state() === "1.00/0.00");
  await turnEnd(b, t);
  ok("own turn end: 80% / +20%", state() === "0.80/0.20", state());
  for (let i = 0; i < 5; i++) await turnEnd(b, t);
  ok("all converted: 0% / +100%, no further gain", state() === "0.00/1.00", state());
}

sec("[7] Coverage notes, full battles, BASE mode");
{
  ok("coverage names the awakened lines", ["323_03", "345_02", "369_02", "363_03", "338_01"].every(id => /awakened/.test(String(bettingKitSkillOf(id)?.note)))
    && /Nightfall/.test(String(bettingKitSkillOf("373_02")?.note)));
  const team = () => [unit(323, 12000), unit(345, 12000), unit(369, 12000), unit(363, 12000), unit(373, 12000)];
  const foe = () => [unit(356, 12000), unit(338, 12000), unit(365, 12000), unit(202, 12000), unit(203, 12000)];
  for (const seed of [1, 2, 3]) {
    const A: any = await assembleGuessingMatch({ _meta: { title: "awakened-a" }, red: team(), blue: foe() } as any, { seed, traceLevel: "FULL" });
    let err = "";
    try { await A.battle.run(); } catch (e: any) { err = String(e?.stack ?? e); }
    ok("full battle, seed " + seed, !err && !A.battle.trace.some((x: any) => x.t === "EVENT_OVERFLOW"), err || "winner " + A.battle.winner + ", turns " + A.battle.turn);
  }
  setSkillLevelMode("BASE");
  const { b, red, blue } = await match([unit(338, 30000), unit(345, 30000), unit(323, 30000)], FOES());
  ok("BASE: no blessing, no aura", !red[0].hasStatus(TAK.BLESS_ID) && near(red[2].prop("efr"), 0));
  await kill(b, blue[0], red[1]);
  ok("BASE: Kidomaru dies from a lethal hit", !red[1].alive);
  setSkillLevelMode("MAX");
}

console.log("\nbetting-awakened-a: " + pass + " passed, " + fail + " failed");
if (fail) process.exit(1);
