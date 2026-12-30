// compile/betting-susanoo.ts — 须佐之男 (SSR 389, Global "Susanoo") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 389_01..389_03 (+ upgrade lines), tips_11 唯一效果, tips_3896 雷冢 (Thunder
// Tomb); data/kb/en-text.json (Global: Thunderbolt Form / Divine Domain / Myriad Heavenly Thunders, "Heavenly Might");
// KB AI row 389 (cast 3技能 always; 1技能 target <20% HP first; 3技能 target highest absolute HP). Game expert (user,
// 2026-12-10): in duel betting nobody uses the granted skill 「天威」 Heavenly Might — "Susanoo trong cược ko dùng skill
// phụ đâu, tới lượt là dùng skill 3 thôi, đồng đội ko dùng skill phụ của Susanoo được".
// Before this module: Thunderbolt Form 125% (correct), Divine Domain only the Thunder Tomb seal (engine, kernel/battle.ts
// resolveLethal, kept), no fighting spirit, Myriad Heavenly Thunders a plain 6 x 80% with no max-HP bonus.
//   雷霆式 Thunderbolt Form (389_01) · 125% ATK (L5, compiled, kept). KB target (an enemy below 20% HP first, lowest
//        ratio): hand-written.
//   神之领域 Divine Domain (389_02, passive) · Thunder Tomb (tips_3896, engine): an enemy shikigami taking lethal damage
//        from Susanoo is sealed into a tomb (150% of his ATK, cannot act); killing the tomb revives it at 1 HP; once per
//        shikigami; only tombs left = defeat. Ame-no-Habakiri swords, Heavenly Might and its L4 thunder shield are not
//        modelled (nobody uses Heavenly Might in duel betting, user).
//   天雷万象 Myriad Heavenly Thunders (389_03, 3 onibi) · 6 x 80% (L5) ATK on the target, +3% per full 10% by which its
//        max HP exceeds his, at most +80% (L4). L5 fighting spirit ("not protected by a thunder shield"): always on,
//        so each hit +20% ATK (100%) and the bonus cap +20% (100%). Volley stops when the target falls. KB AI (cast
//        whenever affordable, target highest absolute HP): compiled, kept.
// Readings (unverified — listed in the coverage note):
//   · The thunder shield only comes from Heavenly Might uses, which never happen in duel betting: he never has one, so
//     the L5 fighting spirit is active on every Myriad Heavenly Thunders cast.
//   · "额外提升20%" read as +20 points on both the per-hit ratio and the bonus cap; bonus fixed at cast start.
import type { Entity } from "../kernel/entity.ts";
import { DamageType } from "../kernel/types.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { bettingActive, isSummonUnit, skillById, untargetableInBetting, isVictim } from "./betting-shared.ts";

export const SUSANOO = Object.freeze({
  ultRatio: 80, ultHits: 6, // 389_03 L5
  stepHp: 0.1, stepBonus: 0.03, bonusCap: 0.8,   // 389_03 + L4
  spiritRatio: 20, spiritCap: 0.2,               // 389_02 L5 (always: no thunder shield in betting)
  lowHp: 0.2,               // KB AI: 1技能优先选择血量低于20%的单位
});

export const isSusanoo = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "389_02") && !!skillById(e, "389_03");
const foesOf = (battle: any, u: Entity): Entity[] =>
  (battle.enemiesOf(u.teamId) as Entity[]).filter(e => e.alive && !untargetableInBetting(e));
const ratioOf = (e: Entity): number => e.hp / Math.max(1, e.maxHp);

/** Myriad Heavenly Thunders bonus: +3% per full 10% of max HP above Susanoo's, capped. */
export function hpBonus(u: Entity, v: Entity, cap: number): number {
  const over = v.maxHp / Math.max(1, u.maxHp) - 1;
  if (!(over > 0)) return 0;
  return Math.min(cap, Math.floor(over / SUSANOO.stepHp + 1e-9) * SUSANOO.stepBonus);
}

// ───────────────────────── 天雷万象 / 雷霆式 ─────────────────────────

function damageHook(x: any): any {
  if (!bettingActive() || x?.id !== "389_03") return null;
  const name = x.name ?? "天雷万象";
  return {
    kind: "SUSANOO_MYRIAD_THUNDERS",
    run: async (battle: any, u: Entity, hurt: Entity[], primary?: Entity) => {
      const v = primary?.alive && isVictim(u, primary) ? primary : foesOf(battle, u)[0];
      if (!v) return;
      const spirit = isSusanoo(u);   // never protected by a thunder shield in betting (reading)
      const ratio = Number(x.damage?.[0]?.ratioMax ?? SUSANOO.ultRatio) + (spirit ? SUSANOO.spiritRatio : 0);
      const bonus = hpBonus(u, v, SUSANOO.bonusCap + (spirit ? SUSANOO.spiritCap : 0));
      if (spirit) battle.trace.push({ t: "PASSIVE_PROC", actor: u.id, skill: "神之领域", effect: "未受雷盾保护，激发斗志：每次伤害与伤害提升上限额外提升20%", target: v.id });
      if (bonus > 0) battle.trace.push({ t: "PASSIVE_PROC", actor: u.id, skill: name, effect: "目标最大生命高于须佐之男，伤害提升" + Math.round(bonus * 100) + "%", target: v.id });
      hurt.push(v);
      const per = u.prop("atk") * (ratio / 100) * (1 + bonus);
      for (let i = 1; i <= SUSANOO.ultHits && v.alive; i++) {
        await battle.withinResolution({ id: "HIT:" + name + "#" + i, type: "HIT" },
          () => battle.damage(u, v, per, DamageType.NORMAL, 1, null));
      }
    },
  };
}

/** KB target rule of Thunderbolt Form (an enemy below 20% HP first, lowest ratio). */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || x?.id !== "389_01" || !isSusanoo(self)) return null;
  const low = cands.filter(c => c.alive && c.teamId !== self.teamId && ratioOf(c) < SUSANOO.lowHp).sort((a, b) => ratioOf(a) - ratioOf(b));
  return low[0] ? { target: low[0], rule: "须佐之男: 雷霆式优先选择血量低于20%的敌方 (KB)" } : null;
}

// ───────────────────────── install ─────────────────────────

function install(_battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  for (const u of entities.filter(isSusanoo)) {
    out.push({ entityId: u.id, mechanic: "雷霆式 125% (KB target <20% HP) · 神之领域 雷冢 seal (engine), no 天威 / swords / 雷盾 in betting · 天雷万象 6 x 80% +3%/10% max-HP gap (≤80%), L5 spirit always +20/+20%" });
  }
  return out;
}

export const KIT: BettingKit = {
  damageHook,
  target,
  install,
};
