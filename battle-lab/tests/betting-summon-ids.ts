// tests/betting-summon-ids.ts — Battle.addSummon never reuses the id of a summon that is still on the field.
// Run: node battle-lab/tests/betting-summon-ids.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { removeSummon } = await import(R + "kernel/summon.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) pass++; else fail++; console.log((c ? "  PASS " : "  FAIL ") + n + (x ? "  " + x : "")); };

setSkillLevelMode("MAX");
const unit = (id: number) => ({ name: "u" + id, shikigamiId: id, stats: { atk: 3000, hp: 20000, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0 }, soulIds: [] as number[] });
const { battle: b }: any = await assembleGuessingMatch({ _meta: { title: "ids" }, red: [unit(203)], blue: [unit(205)] } as any, { seed: 1, traceLevel: "FULL" });
const owner = b.teams[0].members[0];
b.teams[0].summonSlots = 9;
const spec = { tipsId: "test", name: "test", hp: null, inheritInitialStats: true, noAction: false, suppressSoul: true, suppressPassive: true, immuneTo: [], inherit: [], auras: [], spdBonus: null };
const add = () => b.addSummon(owner, spec, { hasSkills: false });

const [s1, s2] = [add(), add()];
ok("ids start at 901 and grow", s1.id === 901 && s2.id === 902, s1.id + ", " + s2.id);
await removeSummon(b, s1, "TEST");
const s3 = add();
ok("a new summon does not take the living summon's id", s3.id !== s2.id, s2.id + ", " + s3.id);
const ids = b.allEntities().map((e: any) => e.id);
ok("every id is unique", new Set(ids).size === ids.length, ids.join());
console.log(`betting-summon-ids: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
