// compile/betting-komatsumaru.ts — 小松丸 (SR 290, Global "Komatsumaru") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 290_01..290_03 (+ upgrade lines), tips_12 传导伤害 (Conduction damage) / tips_2
// 基础概率 / tips_107 变形 (Morph: "无法被驱散，无法动作，被动失效"); data/kb/en-text.json (Global: Pine Cone Strike /
// Timidity / Rage, same meaning); data/kb/ai.json row 290 (cast Rage whenever affordable; Pine Cone Strike target:
// HP below 30% first — both compiled, verified in a battle trace, unchanged). Before this module the passive did
// nothing (both hide sentences MECHANIC_UNPARSED) and Rage hit with a compiled 42% Morph counted on her own turns
// (SOURCE_TURN: it expired at the end of her turn before the target ever acted), without the repeat-stomp rules.
//   松果一击 Pine Cone Strike (290_01) · 125% ATK (L5, compiled, unchanged).
//   胆怯 Timidity (290_02, passive) · hit by enemy damage other than Conduction damage: L5 25% chance to hide behind the
//        living ally with the highest HP — immune to that damage and its effects. Single-target damage: that ally
//        takes 80% of it (fixed damage from the attacker) and the debuffs / controls it carried instead. On a hide,
//        50% base chance (effect hit / RES contest) to Provoke the attacker for 1 turn (bearer's turns; 2 when it
//        lands in its own real turn, whose end ticks it; counter / assist pseudo turns tick nothing). Sealed by passive
//        suppression / Morph.
//   怒气 Rage (290_03, 3 onibi) · 4 stomps: the 1st on the chosen enemy, the other 3 each on a random living enemy;
//        187% ATK (L5) each, 42% base chance to Morph for 1 turn (bearer's turns). A repeated stomp on the same target:
//        damage −40% per earlier stomp (×0.6, ×0.36, ×0.216), chance 20%, and a Morph landed again in this cast adds
//        1 turn (max 2).
// Readings (unverified — listed in the coverage note):
//   · One hide roll per attacker action (every hit of that action on her follows it), as Hoshiguma's dodge.
//   · "生命最高的友方" = highest current HP among the other living non-summon allies; none ⇒ she cannot hide.
//   · "单体伤害" = the running hit is not an all-enemy hit (random single hits, counters and DoTs count as single).
//     The ally takes 80% of the damage as computed on her (fixed damage, no re-roll of crit / defence); indirect
//     damage cannot be shared (only dodged).
//   · Effects: the debuffs / controls the attacker put on her during that action are taken off at its end (AoE) or
//     moved to the ally with the same turns and stacks (single target), no new RES contest; immediate effects
//     (bar pushes, onibi drain) are not undone.
//   · Damage decay is multiplicative (as Inugami's Heart Sword Dance); random stomps may repeat a target.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV } from "../kernel/types.ts";
import { findImmuneStatus } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, registerOwnerHandler, ensureGlobalHandler, applyContested,
  untargetableInBetting, isDebuffOrControl,
} from "./betting-shared.ts";
import { bearerTurnControl } from "./betting-fengyang.ts";
import { installTurnTracker, inOwnTurn, isAoeHit } from "./betting-scope.ts";
import { redirectShare, isShareDamage } from "./betting-amezaiku.ts";
import { randomHitTarget } from "./betting-random-hit.ts";

export const KOMATSU = Object.freeze({
  hide: 0.25, guardPart: 0.8, provoke: 0.5, provokeTurns: 1,
  stomps: 4, ultRatio: 187, morphFirst: 0.42, morphRepeat: 0.2, morphTurns: 1, morphMax: 2, repeatDecay: 0.4,
});
export const PROVOKE_ID = "provoke", MORPH_ID = "morph";

export const isKomatsumaru = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "290_02") && !!skillById(e, "290_03");

/** Ally she hides behind: highest current HP among the other living non-summon allies (null = nobody). */
export function shelterOf(battle: any, k: Entity): Entity | null {
  const pool = (battle.teams[k.teamId].members as Entity[]).filter(e => e.alive && e.id !== k.id && !isSummonUnit(e));
  return pool.length ? pool.reduce((a, b) => (b.hp > a.hp ? b : a)) : null;
}

/** Stomp multiplier after `n` earlier stomps on the same target. */
export const stompMul = (n: number): number => Math.pow(1 - KOMATSU.repeatDecay, n);

// ───────────────────────── 胆怯 Timidity ─────────────────────────

interface HideWindow { k: Entity; attacker: Entity; dodged: boolean; ally: Entity | null; single: boolean; before: Set<any> }
const WINDOWS = new WeakMap<object, Map<string, HideWindow>>();
const windowsOf = (battle: any): Map<string, HideWindow> => {
  let m = WINDOWS.get(battle);
  if (!m) { m = new Map(); WINDOWS.set(battle, m); }
  return m;
};

async function hideCheck(battle: any, k: Entity, ctx: any): Promise<void> {
  const src: Entity | undefined = ctx?.input?.source;
  if (ctx?.input?.target?.id !== k.id || !src || src.teamId === k.teamId || !ctx.result) return;
  if (ctx.result.type === DamageType.CONDUCTION || isShareDamage(ctx)) return;
  const ws = windowsOf(battle), key = k.id + ":" + src.id;
  let w = ws.get(key);
  if (!w) {
    const ally = shelterOf(battle, k);
    let dodged = false;
    if (ally) { battle.rng.expect("komatsumaru_hide:" + src.id); dodged = battle.rng.testHit(KOMATSU.hide); }
    w = { k, attacker: src, dodged, ally, single: false, before: new Set(k.statuses) };
    ws.set(key, w);
    if (dodged) {
      battle.trace.push({ t: "DODGE", id: k.id, src: src.id, skill: "胆怯", behind: ally!.id });
      const acting = inOwnTurn(battle, src);
      await applyContested(battle, k, src, bearerTurnControl(PROVOKE_ID), KOMATSU.provoke,
        KOMATSU.provokeTurns + (acting ? 1 : 0), [], { skill: "胆怯", ref: "CONTROL:provoke" });
    }
  }
  if (!w.dodged) return;
  const single = !isAoeHit(battle, src);
  if (single && w.ally?.alive) {
    w.single = true;
    await redirectShare(battle, ctx, w.ally, KOMATSU.guardPart, "胆怯");
  }
  ctx.cancelled = true;
}

/** End of the attacker's action: her new debuffs / controls from it are removed (AoE) or moved to the ally (single). */
function closeWindows(battle: any, attackerId: number | null): void {
  const ws = windowsOf(battle);
  for (const [key, w] of [...ws]) {
    if (attackerId !== null && w.attacker.id !== attackerId) continue;
    ws.delete(key);
    if (!w.dodged) continue;
    const fresh = w.k.statuses.filter(st => !w.before.has(st) && st.sourceId === w.attacker.id && isDebuffOrControl(st.def));
    for (const st of fresh) {
      if (!w.k.expireStatus(st)) continue;
      const to = w.single && w.ally?.alive ? w.ally : null;
      battle.trace.push({ t: "STATUS_REMOVE", id: w.k.id, status: st.def.id, name: st.def.name, by: "胆怯", movedTo: to?.id ?? null });
      if (!to) continue;
      const imm = findImmuneStatus(to, st.def, battle.policies?.immune?.debuffCoversControl ?? true);
      if (imm) {
        battle.trace.push({ t: "IMMUNE", src: w.attacker.id, dst: to.id, status: st.def.id, name: st.def.name, by: imm.def.id, kind: imm.kind, consumed: imm.consumed, ref: "290_02", skill: "胆怯" });
        continue;
      }
      const fx = st.effects.map((e: any) => ({ prop: e.prop, value: e.value, mode: e.mode }));
      const a = to.addStatus(st.def, st.sourceId, st.stacks, st.remaining, fx, st.cap ?? null);
      battle.trace.push({ t: "STATUS_APPLY", src: st.sourceId, dst: to.id, status: st.def.id, name: st.def.name, category: st.def.category, duration: st.remaining, ref: "290_02", known: true, tag: (a as any)?.tag ?? null, skill: "胆怯", note: "taken instead of Komatsumaru" });
    }
  }
}

// ───────────────────────── 怒气 Rage ─────────────────────────

async function stompMorph(battle: any, k: Entity, v: Entity, repeat: boolean, landedHere: Set<number>, skill: string): Promise<void> {
  if (!v.alive || !k.alive) return;
  const extra = inOwnTurn(battle, v) ? 1 : 0;
  const mine = () => v.statuses.find(s => s.def.id === MORPH_ID && s.sourceId === k.id);
  const before = mine()?.remaining ?? 0;
  const landed = await applyContested(battle, k, v, bearerTurnControl(MORPH_ID), repeat ? KOMATSU.morphRepeat : KOMATSU.morphFirst,
    KOMATSU.morphTurns + extra, [], { skill, ref: "CONTROL:morph" });
  if (!landed) return;
  const st = mine();
  if (st && landedHere.has(v.id)) {
    st.remaining = Math.min(KOMATSU.morphMax + extra, before + 1);
    battle.trace.push({ t: "STACKS", id: v.id, status: MORPH_ID, name: "变形", turns: st.remaining, skill, note: "重复踩踏：变形回合数叠加（最多2回合）" });
  }
  landedHere.add(v.id);
}

function rage(x: any): Hook | null {
  if (x?.id !== "290_03") return null;
  const name = x.name ?? "怒气";
  return {
    kind: "KOMATSUMARU_RAGE",
    run: async (battle, k, hurt, primary) => {
      const ratio = Number(x.damage?.[0]?.ratioMax ?? x.damage?.[0]?.ratio ?? KOMATSU.ultRatio) / 100;
      const seen = new Map<number, number>();
      const landedHere = new Set<number>();
      for (let h = 0; h < KOMATSU.stomps && k.alive; h++) {
        let victim: Entity | null = null, n = 0;
        await battle.withinResolution({ id: "HIT:" + name + "#" + (h + 1), type: "HIT" }, async () => {
          const pool = (battle.enemiesOf(k.teamId) as Entity[]).filter(v => v.alive && !untargetableInBetting(v));
          if (!pool.length) return;
          if (h === 0 && primary?.alive && primary.teamId !== k.teamId) victim = primary;
          else { battle.rng.expect("hit_target:" + name + "#" + (h + 1)); victim = randomHitTarget(battle, k, battle.rng.pick(pool) as Entity); }
          const v = victim!;
          n = seen.get(v.id) ?? 0;
          seen.set(v.id, n + 1);
          if (!hurt.includes(v)) hurt.push(v);
          await battle.damage(k, v, k.prop("atk") * ratio, x.damage?.[0]?.type ?? DamageType.NORMAL, stompMul(n), x.lifesteal ?? null);
        });
        if (victim) await stompMorph(battle, k, victim, n > 0, landedHere, name);
      }
    },
  };
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const ks = entities.filter(isKomatsumaru);
  if (!ks.length) return out;
  installTurnTracker(battle);
  // A hide lasts for the attacker's action (other units' counters inside it do not end it); any turn start closes all.
  ensureGlobalHandler(battle, "betting:290:close-action", EV.ACTION_END, (ctx: any) => closeWindows(battle, ctx?.actor?.id ?? null));
  ensureGlobalHandler(battle, "betting:290:close-turn", EV.TURN_START, () => closeWindows(battle, null));
  for (const k of ks) {
    registerOwnerHandler(battle, "betting:290:hide:" + k.id, k.id, EV.BEFORE_DAMAGE, (ctx: any) => hideCheck(battle, k, ctx), "ALL", { passive: true });
    out.push({ entityId: k.id, mechanic: "胆怯 25% hide behind the highest-HP ally (damage + effects avoided; single target: the ally takes 80% and the effects) + 50% Provoke on the attacker · 怒气 4 stomps 187%, 42% Morph (repeat: −40% damage each, 20%, Morph +1 turn up to 2)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "290_03": { note: "怒气: the 4 stomps (random after the first, repeat decay), Morph on the bearer's turns and its stacking run by betting-komatsumaru.ts (compiled SOURCE_TURN Morph removed)", patch: { controlRefs: [] } },
  }),
  damageHook: (x: any) => (bettingActive() ? rage(x) : null),
  install,
};
