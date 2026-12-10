// compile/betting-hiyoribo297.ts — 日和坊 (SR 297, Global "Hiyoribo") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 297_01..297_03 (+ upgrade lines), data/kb/en-text.json (Global: Heat Haze /
// Fair Weather and Rain / Nourishment, same meaning), KB AI row 297 ("3技能", no condition). Not the SP 580 晴思日和坊
// (betting-hiyoribou580.ts). Before this module the passive did nothing (its "30% of lost HP" was compiled as a plain
// 30% max-HP heal slot), the triggered revive was not wired (compiled IR: unmodeled 复活) and the active cast did
// nothing (the misparsed 100% team heal was already removed by skill-patches.gen.ts).
//   阳炎 Heat Haze (297_01) · 125% ATK on one enemy (compiled, kept).
//   晴雨 Fair Weather and Rain (297_02, passive) · sunlight energy is stored in the teru teru bozu (doll), capped at her
//        max HP. A non-summon ally (herself included) dealing damage stores 25% of it (HP lost + shield absorbed); an
//        enemy receiving a heal stores 20% of the HP actually healed. After every enemy turn: the living non-summon ally
//        with the lowest HP ratio is healed for min(energy, 30% of its lost HP), paid from the energy.
//   滋养 Nourishment (297_03, 2 onibi) · when a non-summon ally dies, if her passive is not sealed and the doll exists:
//        the doll is sacrificed, 1 random dead non-summon ally is revived with 100% of its max HP, then 100% (L4) of the
//        energy is shared evenly as heals among the living non-summon allies. The doll is reborn after 3 (4, L5 −1) of
//        her turns. On cast: doll present ⇒ store 40% (L3) of her max HP; doll sacrificed ⇒ rebirth turns −1.
//        Several Hiyoribo on one team: one death sacrifices every doll of the team (one revive; each doll's energy is
//        shared).
//   AI (KB) · 滋养 whenever affordable, otherwise Heat Haze — the compiled rule does exactly that (no ruleSkill here).
// Readings (unverified — listed in the coverage note):
//   · "非召唤物的友方伤害" = damage DEALT by a non-summon ally (the Global text says "deals damage"; the KB Chinese lacks
//     the verb). Her own damage counts.
//   · Energy lives in the doll: while the doll is sacrificed nothing is stored (DOLL_GATES_STORE). After a revive the
//     L4 share spends all of it, so the turn-end heal also stops until the rebirth.
//   · "生命最低" = lowest HP ratio; a full-HP ally needs no heal (nothing spent). Heals are fixed amounts (no crit);
//     heal modifiers (heal-down etc.) apply on top, the energy pays the base amount.
//   · "敌方回合结束" = the end of any enemy unit's turn (summons included). "4回合" = her own turn ends.
//   · She cannot revive herself (a dead unit's passive does not run); a death while she is dead or sealed (压制) does
//     nothing, and the doll is not spent.
//   · The revive picks among every dead non-summon ally (revive-blocked units excluded), the one just fallen included.
import type { Entity } from "../kernel/entity.ts";
import { EV } from "../kernel/types.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { bettingActive, isSummonUnit, skillById, registerOwnerHandler, noteValue, setNote, passiveSuppressed } from "./betting-shared.ts";
import { GameMath } from "../kernel/gamemath.ts";

export const HIYORIBO = Object.freeze({
  dmgStore: 0.25, healStore: 0.2, healLost: 0.3, castStore: 0.4, share: 1, reviveHp: 1, rebirth: 3, castCut: 1,
});
/** See the module header: true = no energy is stored while the doll is sacrificed. */
export const DOLL_GATES_STORE = { value: true };
const N_ENERGY = "297:energy=", N_DOLL = "297:doll=", N_REBIRTH = "297:rebirth=";
const PASSIVE = "晴雨", ULT = "滋养";

export const isHiyoribo297 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "297_02") && !!skillById(e, "297_03");
const num = (e: Entity, k: string): number => Number(noteValue(e, k) ?? 0);
export const energyOf = (h: Entity): number => num(h, N_ENERGY);
export const hasDoll = (h: Entity): boolean => noteValue(h, N_DOLL) !== "0";
export const rebirthLeft = (h: Entity): number => (hasDoll(h) ? 0 : num(h, N_REBIRTH));
const livingAllies = (battle: any, h: Entity): Entity[] =>
  (battle.teams[h.teamId].members as Entity[]).filter(m => m.alive && !isSummonUnit(m));

/** Stores sunlight energy (capped at her max HP). Returns what was actually stored. */
export function storeEnergy(battle: any, h: Entity, amount: number, why: string): number {
  if (DOLL_GATES_STORE.value && !hasDoll(h)) return 0;
  const before = energyOf(h);
  const after = Math.min(h.maxHp, before + Math.max(0, amount));
  const got = after - before;
  if (!(got > 0)) return 0;
  setNote(h, N_ENERGY, after);
  if (why === "CAST") battle.trace.push({ t: "PASSIVE_PROC", actor: h.id, skill: ULT, effect: "日光能量 +" + GameMath.display(got) + " (施放)", target: h.id });
  return got;
}
const spend = (h: Entity, amount: number): void => setNote(h, N_ENERGY, Math.max(0, energyOf(h) - amount));

/** 晴雨: after an enemy turn, heal the lowest-HP-ratio non-summon ally for min(energy, 30% of its lost HP). */
export async function turnEndHeal(battle: any, h: Entity): Promise<number> {
  const t = livingAllies(battle, h).reduce<Entity | null>((a, b) => (!a || b.hp / b.maxHp < a.hp / a.maxHp ? b : a), null);
  if (!t) return 0;
  const want = Math.min(energyOf(h), HIYORIBO.healLost * (t.maxHp - t.hp));
  if (!(want > 0)) return 0;
  spend(h, want);
  battle.trace.push({ t: "PASSIVE_PROC", actor: h.id, skill: PASSIVE, effect: "消耗日光能量治疗（已损失生命30%以内）" + GameMath.display(want), target: t.id });
  await battle.heal(h, t, want, { crit: false });
  return want;
}

function killDoll(battle: any, h: Entity, why: string): void {
  setNote(h, N_DOLL, 0);
  setNote(h, N_REBIRTH, HIYORIBO.rebirth);
  battle.trace.push({ t: "PASSIVE_PROC", actor: h.id, skill: ULT, effect: "牺牲晴天娃娃（" + why + "），" + HIYORIBO.rebirth + "回合后重生", target: h.id });
}
function cutRebirth(battle: any, h: Entity, n: number, why: string): void {
  if (hasDoll(h)) return;
  const left = Math.max(0, num(h, N_REBIRTH) - n);
  setNote(h, N_REBIRTH, left);
  if (left > 0) return;
  setNote(h, N_DOLL, null);
  setNote(h, N_REBIRTH, null);
  battle.trace.push({ t: "PASSIVE_PROC", actor: h.id, skill: ULT, effect: "晴天娃娃重生（" + why + "）", target: h.id });
}

/** Shares `share` × energy evenly as heals among the living non-summon allies (energy spent). */
async function shareEnergy(battle: any, h: Entity): Promise<void> {
  const pot = energyOf(h) * HIYORIBO.share;
  const team = livingAllies(battle, h);
  if (!(pot > 0) || !team.length) return;
  spend(h, pot);
  const each = pot / team.length;
  battle.trace.push({ t: "PASSIVE_PROC", actor: h.id, skill: ULT, effect: "日光能量均分治疗 " + GameMath.display(pot) + " / " + team.length, target: h.id });
  for (const m of team) await battle.heal(h, m, each, { crit: false });
}

/** 滋养 trigger: one ally death ⇒ every doll of the team sacrificed, 1 random dead ally revived at 100%, energy shared. */
export async function nourish(battle: any, h: Entity, fallen: Entity): Promise<boolean> {
  if (!h.alive || !hasDoll(h) || passiveSuppressed(h)) return false;
  const hs = (battle.teams[h.teamId].members as Entity[]).filter(m => m.alive && isHiyoribo297(m) && hasDoll(m));
  for (const x of hs) killDoll(battle, x, "友方阵亡 " + fallen.id);
  const pool = (battle.teams[h.teamId].members as Entity[]).filter(m => !m.alive && m.dead && !m.reviveBlocked && !m.transformed && !isSummonUnit(m));
  battle.rng.expect("hiyoribo297_revive:" + h.id);
  const r: Entity | undefined = pool.length === 1 ? pool[0] : battle.rng.pick(pool);
  if (r && await battle.revive(r, r.maxHp * HIYORIBO.reviveHp)) {
    battle.trace.push({ t: "PASSIVE_PROC", actor: h.id, skill: ULT, effect: "牺牲晴天娃娃，复活并治疗生命上限100%", target: r.id });
  }
  for (const x of hs) await shareEnergy(battle, x);
  return true;
}

async function afterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || x?.id !== "297_03" || !isHiyoribo297(self)) return false;
  if (hasDoll(self)) storeEnergy(battle, self, HIYORIBO.castStore * self.maxHp, "CAST");
  else cutRebirth(battle, self, HIYORIBO.castCut, "施放滋养");
  return true;
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  for (const h of entities.filter(isHiyoribo297)) {
    const reg = (id: string, code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive: boolean) =>
      registerOwnerHandler(battle, "betting:297:" + id + ":" + h.id, h.id, code, fn, range, { passive });
    // 晴雨: energy from non-summon allies' damage on enemies.
    reg("dmg", EV.AFTER_DAMAGE, (ctx: any) => {
      const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target;
      if (!src || !dst || src.teamId !== h.teamId || dst.teamId === h.teamId || isSummonUnit(src) || !h.alive) return;
      const dealt = Number(ctx?.result?.applied ?? 0) + Number(ctx?.result?.absorbed ?? 0);
      if (dealt > 0) storeEnergy(battle, h, dealt * HIYORIBO.dmgStore, "DAMAGE");
    }, "ALL", true);
    // 晴雨: energy from heals received by enemies.
    reg("heal", EV.HEAL, (ctx: any) => {
      const dst: Entity | undefined = ctx?.target;
      if (!dst || dst.teamId === h.teamId || !h.alive) return;
      const got = Number(ctx?.amount ?? 0);
      if (got > 0) storeEnergy(battle, h, got * HIYORIBO.healStore, "HEAL");
    }, "ALL", true);
    // 晴雨: after every enemy turn, the energy heals the lowest ally.
    reg("tick", EV.TURN_END, async (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (!a || a.teamId === h.teamId || !h.alive) return;
      if (await turnEndHeal(battle, h)) await battle.drainEvents();
    }, "ALL", true);
    // 滋养: triggered revive (passive-gated: "若自身被动技能未失效").
    reg("death", EV.DEATH, async (ctx: any) => {
      const v: Entity | undefined = ctx?.target;
      if (!v || v.id === h.id || v.teamId !== h.teamId || isSummonUnit(v) || v.alive) return;
      await nourish(battle, h, v);
    }, "ALL", true);
    // 滋养: doll rebirth counted on her own turn ends.
    reg("rebirth", EV.TURN_END, (ctx: any) => {
      if (ctx?.actor?.id === h.id && !hasDoll(h)) cutRebirth(battle, h, 1, "回合结束");
    }, "SELF", false);
    out.push({ entityId: h.id, mechanic: "晴雨 (energy in the doll, cap max HP: 25% of non-summon allies' damage + 20% of enemy heals; after each enemy turn heals the lowest ally min(energy, 30% lost HP)) · 滋养 (ally death ⇒ doll sacrificed, random dead ally revived 100%, 100% energy shared; rebirth 3 own turns; cast +40% max HP energy / rebirth −1)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "297_02": { note: "晴雨: energy store and the energy-paid turn-end heal (≤30% of lost HP) run in betting-hiyoribo297.ts; the compiled 30% max-HP heal slot is removed", patch: { heal: [] } },
  }),
  afterCast,
  install,
};
