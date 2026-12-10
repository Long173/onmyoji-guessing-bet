// tests/betting-mechanics-27g.ts — control durations of 稻荷神御馔津 326 (betting-inari.ts) and 御馔津 304
// (betting-miketsu.ts), MAX (betting) mode, through real turns (battle.runTurn):
//   狐铃's debuff and 一矢·封魔's silence / seal / suppress / heal-down are counted on the BEARER's turns — they survive
//   the caster's turn end and the victim's current turn end, stop the victim on its next turn (silence ⇒ basic attack
//   only), and expire at the end of that turn. Before: SOURCE_TURN / GLOBAL counts ended them before the victim acted.
//   Also: 304_01's compiled 100% silence on every basic attack is removed (it belongs to 一矢·封魔).
// Run: node battle-lab/tests/betting-mechanics-27g.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { TurnType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const I = await import(R + "compile/betting-inari.ts");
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
async function match(kit: any, red: any[], blue: any[], seed = 1) {
  const A = await assembleGuessingMatch({ _meta: { title: "t27g" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  kit.install!(b, b.allEntities());
  await b.runStartup();
  return { b, me: b.teams[0].members[0], foe: b.teams[1].members[0] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const stOf = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const casts = (tr: any[], e: any) => tr.filter((t: any) => t.t === "SKILL_CAST" && t.actor === e.id).map((t: any) => t.skill);
const expiredIn = (tr: any[], e: any, id: string) => tr.some((t: any) => t.t === "STATUS_EXPIRE" && t.id === e.id && t.status === id);
const BELL_IDS = ["silence", "bet:326_seal", "bet:326_suppress", "boundFeet"];
const SEAL_IDS = ["silence", "bet:304_seal", "bet:304_suppress", "bet:304_healdown"];

sec("[1] 稻荷神 狐铃 (active, her turn): the debuff outlives her turn and stops the victim on its next turn");
{
  const seen = new Set<string>();
  let silenced = false;
  for (let seed = 1; seed <= 40 && (!silenced || seen.size < BELL_IDS.length); seed++) {
    const { b, me, foe } = await match(I.KIT, [unit(326, 900000, { efh: 1 })], [unit(220, 900000)], seed);
    b.teams[0].orbs.orb = 0;                     // KB AI: no onibi ⇒ 狐铃
    let mk = b.trace.length;
    await b.runTurn(me, TurnType.NORMAL);
    const ap = since(b, mk).find((t: any) => t.t === "STATUS_APPLY" && t.dst === foe.id && BELL_IDS.includes(t.status));
    if (!ap) continue;
    const id = ap.status;
    if (seen.has(id) && (id !== "silence" || silenced)) continue;
    seen.add(id);
    const st = stOf(foe, id);
    ok(`${id}: still on the victim after her turn end (1 turn left, TARGET_TURN)`, !!st && st.remaining === 1 && st.def.durationPolicy === "TARGET_TURN",
      JSON.stringify({ rem: st?.remaining, pol: st?.def?.durationPolicy }));
    b.teams[1].orbs.orb = 8;
    mk = b.trace.length;
    await b.runTurn(foe, TurnType.NORMAL);
    const tr = since(b, mk);
    const cast = casts(tr, foe);
    const castAt = tr.findIndex((t: any) => t.t === "SKILL_CAST" && t.actor === foe.id);
    const expAt = tr.findIndex((t: any) => t.t === "STATUS_EXPIRE" && t.id === foe.id && t.status === id);
    ok(`${id}: present through the victim's action, expires at its turn end`, castAt >= 0 && expAt > castAt, `cast@${castAt} expire@${expAt}`);
    if (id === "silence") {
      silenced = true;
      ok("silence: the victim can only basic-attack on its next turn (8 onibi)", cast.length > 0 && cast.every((n: string) => n === sk(foe, "220_01").name), cast.join(","));
    }
  }
  ok("all four debuffs exercised", seen.size === BELL_IDS.length, [...seen].join(","));
  ok("silence case exercised", silenced);
}

sec("[2] 稻荷神 月影界 counter (victim's turn end): 2 of the victim's next turns");
{
  const { b, me, foe } = await match(I.KIT, [unit(326, 900000, { efh: 1 })], [unit(220, 900000)], 3);
  ok("先机 月影界 up", I.barrierOf(me) === "moon");
  let mk = b.trace.length;
  b.teams[1].orbs.orb = 0;
  await b.runTurn(foe, TurnType.NORMAL);
  const ap = since(b, mk).find((t: any) => t.t === "STATUS_APPLY" && t.dst === foe.id && BELL_IDS.includes(t.status));
  ok("counter landed a debuff", !!ap, JSON.stringify(ap));
  const id = ap?.status;
  ok("after the victim's own turn end: 2 turns left", stOf(foe, id)?.remaining === 2, String(stOf(foe, id)?.remaining));
  b.teams[0].orbs.orb = 0;
  await b.runTurn(me, TurnType.NORMAL);         // her turn: closes the barrier, 狐铃 may stack a new debuff
  ok("survives her turn", !!stOf(foe, id));
  mk = b.trace.length;
  await b.runTurn(foe, TurnType.NORMAL);
  ok("victim's 1st next turn: still on (1 left)", stOf(foe, id)?.remaining === 1 && !expiredIn(since(b, mk), foe, id), String(stOf(foe, id)?.remaining));
  mk = b.trace.length;
  await b.runTurn(foe, TurnType.NORMAL);
  ok("victim's 2nd next turn: expires at its end", expiredIn(since(b, mk), foe, id) && !stOf(foe, id));
}

sec("[3] 御馔津 一矢·封魔 (victim's turn end): silence / seal / suppress / heal-down cover the victim's next turn");
{
  ok("patch: 304_01 compiled control removed", Array.isArray((M7_PATCHES as any)["304_01"]?.patch?.controlRefs) && (M7_PATCHES as any)["304_01"].patch.controlRefs.length === 0);
  const { b, me, foe } = await match(M.KIT, [unit(304, 900000, { efh: 1 })], [unit(220, 900000)], 1);
  let procd = false;
  for (let i = 0; i < 30 && !procd; i++) {
    b.teams[1].orbs.orb = 0;
    const mk = b.trace.length;
    await b.runTurn(foe, TurnType.NORMAL);
    procd = since(b, mk).some((t: any) => t.t === "PASSIVE_PROC" && t.skill === "一矢·封魔");
  }
  ok("一矢·封魔 procced at the victim's turn end", procd);
  ok("all four on the victim with 1 turn left (TARGET_TURN)", SEAL_IDS.every(x => stOf(foe, x)?.remaining === 1 && stOf(foe, x)?.def.durationPolicy === "TARGET_TURN"),
    SEAL_IDS.map(x => `${x}:${stOf(foe, x)?.remaining}/${stOf(foe, x)?.def.durationPolicy}`).join(","));
  b.teams[0].orbs.orb = 0;                       // KB AI: basic 一矢
  let mk = b.trace.length;
  await b.runTurn(me, TurnType.NORMAL);
  const myTurn = since(b, mk);
  ok("her basic 一矢 puts no silence (compiled slot gone)", casts(myTurn, me).includes(sk(me, "304_01").name)
    && !myTurn.some((t: any) => t.t === "STATUS_APPLY" && t.src === me.id && t.status === "silence"), casts(myTurn, me).join(","));
  ok("all four survive her turn", SEAL_IDS.every(x => !!stOf(foe, x)));
  b.teams[1].orbs.orb = 8;
  me.addStatus(StatusBook.get("stun"), foe.id, 1, 5, [], 1);   // no fresh 一矢·封魔 at this turn's end
  mk = b.trace.length;
  await b.runTurn(foe, TurnType.NORMAL);
  const tr = since(b, mk);
  const cast = casts(tr, foe);
  ok("silenced victim only basic-attacks on its next turn (8 onibi)", cast.length > 0 && cast.every((n: string) => n === sk(foe, "220_01").name), cast.join(","));
  ok("all four expire at the end of that turn", SEAL_IDS.every(x => expiredIn(tr, foe, x) && !stOf(foe, x)));
}

sec("[4] demonSeal outside the victim's turn: exactly 1 turn");
{
  const { b, me, foe } = await match(M.KIT, [unit(304, 900000, { efh: 1 })], [unit(220, 900000)], 2);
  await M.demonSeal(b, me, foe);
  ok("1 turn left on each", SEAL_IDS.every(x => stOf(foe, x)?.remaining === 1));
}

console.log(`\nbetting-mechanics-27g: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
