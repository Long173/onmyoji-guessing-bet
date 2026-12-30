// compile/betting-vampira599.ts — 蚀月吸血姬 (SP 599, Global "Moonclipse Vampira") at max skill level. MAX mode only.
//
// Sources: data/kb/shikigami.json 599_01..599_03; data/kb/glossary.json 5991 蝙蝠 / 5992 此身即夜 / 5993 喰噬 /
// 5994 飞缘魔; onmyojicltl "Kỹ năng Thực Nguyệt Hấp Huyết Cơ" (official text, adjusted 2026-08-05) for the
// 蚀月为冕 numbers (108% ×3, 178% AoE, 150% lifesteal), 喰噬 cap (600% initial ATK, 10 stacks) and 飞缘魔 (+30%);
// data/kb/ai.json row 599 (always 3技能 when affordable; 3技能 target = highest HP) — KB AI kept, no ruleSkill.
//   蝠击 (599_01)    · 1 bat: 100% with 100% lifesteal.
//   寐息 (599_02)    · passive (unique). Every 喰噬 stack makes the target lose 6% of its max HP to her (per target
//       at most 10 stacks / 600% of her battle-start ATK, 2 target turns, refreshed on a new stack; released when it
//       expires or the target dies). Each max-HP gain: 夜帷 stack +20 SPD and 8% damage reduction (max 5), all
//       stacks end at the end of her next turn after the latest gain.
//       L2: a non-summon enemy loses > 25% of its max HP in one damage instance ⇒ 1 bat attacks it.
//       L3: a non-summon ally dies ⇒ 2 bats attack the killer.  L4: she is attacked ⇒ 1 bat attacks the attacker
//       after its skill.  L5: cost 1 (compiled). [Cast] heal is compiled (+2 bats counted); the KB AI never casts it.
//       Off-cast bats: 100% ATK, no lifesteal, 1 喰噬 each.
//   月染幽红 (599_03) · 3 bats on the target: 3 × 100% with 100% lifesteal.
//   蝙蝠 · every bat attack adds 1 喰噬; 12 bats in total ⇒ 此身即夜: controls removed, 月染幽红 becomes 蚀月为冕 and is
//       cast once for free at once; afterwards every 16 more bats ⇒ controls removed + free 蚀月为冕. In the form her
//       damage is +0.3% per 1% that the target's HP ratio is below hers.
//   蚀月为冕 (form S3, 3 onibi) · 3 × 108% on the target, then 178% to all enemies ignoring their souls and
//       passives, 150% lifesteal on every hit; +30% AoE per 飞缘魔 (one per dead enemy shikigami, max 2).
//       Free casts target the enemy with the most 喰噬 (KB 回合外 rule), ties highest HP.
// Not modelled: the 飞缘魔 unit itself (slot occupation / it soaking AoE / victory rule) — only its AoE bonus.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, setStackedStatus, stacksOn, clearControls,
  withEnemiesSuppressed, entityById, isVictim
} from "./betting-shared.ts";

export const VAMP599 = Object.freeze({
  batRatio: 100, devourPct: 0.06, devourCapAtk: 6, devourMax: 10, devourTurns: 2,
  veilSpd: 20, veilCut: 0.08, veilMax: 5, formAt: 12, recastEvery: 16, formPerPct: 0.003,
  crownHit: 108, crownHits: 3, crownAoe: 178, crownLs: 1.5, hienBonus: 0.3, hienMax: 2, l2Loss: 0.25, s2Bats: 2,
});
export const VEIL_ID = "599_veil";
export const DEVOUR_ID = "5993";

interface Devour { stacks: number; stolen: number; ttl: number; baseMax: number }
interface VState {
  bats: number; inForm: boolean; nextRecast: number; initAtk: number; hien: number;
  busy: boolean; pending: number; inTurn: boolean; turnsDone: number; veilUntil: number; l2Busy: boolean;
  devour: Map<number, Devour>; attackers: Set<number>;
}
const STATES = new WeakMap<any, Map<number, VState>>();

export function vampState(battle: any, s: Entity): VState {
  let m = STATES.get(battle);
  if (!m) { m = new Map(); STATES.set(battle, m); }
  let st = m.get(s.id);
  if (!st) {
    st = { bats: 0, inForm: false, nextRecast: 0, initAtk: s.prop("atk"), hien: 0, busy: false, pending: 0, inTurn: false,
      turnsDone: 0, veilUntil: 0, l2Busy: false, devour: new Map(), attackers: new Set() };
    m.set(s.id, st);
  }
  return st;
}

const veilDef = () => markDef({ id: VEIL_ID, name: "夜帷", category: StatusCategory.BUFF_STATE, durationPolicy: "GLOBAL",
  desc: "【增益、状态】寐息：每次获得生命上限提升时，速度+20、受到伤害-8%，维持1回合（至多5层）。" }, StatusBook);
const veilFx = [{ prop: "spd", value: VAMP599.veilSpd, mode: "FIXED" as const }, { prop: "dmgTakenD", value: -VAMP599.veilCut, mode: "FIXED" as const }];

export const isVamp599 = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "599_02") && !!skillById(e, "599_03");
export const veilOn = (e: Entity): number => stacksOn(e, VEIL_ID);
const enemies = (battle: any, s: Entity): Entity[] => battle.enemiesOf(s.teamId).filter((v: Entity) => v.alive);
const ratioOf = (x: any): number => Number(x?.damage?.[0]?.ratioMax ?? x?.damage?.[0]?.ratio ?? VAMP599.batRatio);

function formMul(st: VState, s: Entity, v: Entity): number {
  if (!st.inForm) return 1;
  const gap = (s.hp / s.maxHp - v.hp / v.maxHp) * 100;
  return gap > 0 ? 1 + gap * VAMP599.formPerPct : 1;
}

function gainVeil(battle: any, s: Entity, st: VState): void {
  setStackedStatus(s, veilDef(), veilOn(s) + 1, VAMP599.veilMax, s.id, veilFx);
  st.veilUntil = st.turnsDone + (st.inTurn ? 2 : 1);
  battle.trace.push({ t: "STATUS_APPLY", src: s.id, dst: s.id, status: VEIL_ID, name: "夜帷", category: StatusCategory.BUFF_STATE,
    stacks: veilOn(s), ref: VEIL_ID, known: true, skill: "寐息" });
}

/** Moves `delta` max HP from the enemy to her (negative: gives it back). */
function moveMaxHp(battle: any, s: Entity, v: Entity, delta: number, reason: string): void {
  if (v.alive) { v.maxHp = Math.max(1, v.maxHp - delta); if (v.hp > v.maxHp) v.hp = v.maxHp; }
  if (s.alive) {
    s.maxHp = Math.max(1, s.maxHp + delta);
    if (delta > 0) s.hp = Math.min(s.maxHp, s.hp + delta); else if (s.hp > s.maxHp) s.hp = s.maxHp;
  }
  battle.trace.push({ t: "MAX_HP_STEAL", src: s.id, dst: v.id, value: GameMath.display(delta), herMax: GameMath.display(s.maxHp), theirMax: GameMath.display(v.maxHp), reason, skill: "喰噬" });
}

export function addDevour(battle: any, s: Entity, v: Entity, n: number): void {
  if (!v.alive || isSummonUnit(v) || !s.alive) return;
  const st = vampState(battle, s);
  const rec = st.devour.get(v.id) ?? { stacks: 0, stolen: 0, ttl: 0, baseMax: v.maxHp };
  rec.stacks = Math.min(VAMP599.devourMax, rec.stacks + n);
  rec.ttl = VAMP599.devourTurns;
  st.devour.set(v.id, rec);
  const want = Math.min(VAMP599.devourPct * rec.stacks * rec.baseMax, VAMP599.devourCapAtk * st.initAtk);
  const delta = want - rec.stolen;
  if (!(delta > 0)) return;
  rec.stolen = want;
  moveMaxHp(battle, s, v, delta, "DEVOUR");
  gainVeil(battle, s, st);
}

function releaseDevour(battle: any, s: Entity, v: Entity, reason: string): void {
  const st = vampState(battle, s);
  const rec = st.devour.get(v.id);
  if (!rec) return;
  st.devour.delete(v.id);
  if (rec.stolen > 0) moveMaxHp(battle, s, v, -rec.stolen, reason);
}

export const devourOn = (battle: any, s: Entity, v: Entity): number => vampState(battle, s).devour.get(v.id)?.stacks ?? 0;

async function hit(battle: any, s: Entity, v: Entity, ratio: number, ls: { ratio: number } | null, id: string): Promise<void> {
  if (!v.alive || !s.alive) return;
  const st = vampState(battle, s);
  await battle.withinResolution({ id: "HIT:" + id, type: "HIT" }, () =>
    battle.damage(s, v, s.prop("atk") * (ratio / 100), DamageType.NORMAL, formMul(st, s, v), ls));
}

/** `n` bats attack `v` once each (1 喰噬 per bat), then the bats are counted. */
async function bats(battle: any, s: Entity, v: Entity, n: number, ratio: number, ls: { ratio: number } | null, id: string, hurt?: Entity[]): Promise<void> {
  for (let k = 1; k <= n && s.alive; k++) {
    if (!v.alive) break;
    if (hurt && !hurt.includes(v)) hurt.push(v);
    await hit(battle, s, v, ratio, ls, id + "#" + k);
    addDevour(battle, s, v, 1);
  }
  await countBats(battle, s, n, id);
}

async function countBats(battle: any, s: Entity, n: number, why: string): Promise<void> {
  const st = vampState(battle, s);
  st.bats += n;
  battle.trace.push({ t: "COUNTER", id: s.id, name: "蝙蝠", value: st.bats, add: n, reason: why });
  if (!st.inForm && st.bats >= VAMP599.formAt) {
    st.inForm = true;
    st.nextRecast = st.bats + VAMP599.recastEvery;
    st.pending++;
    battle.trace.push({ t: "FORM_ENTER", id: s.id, form: "此身即夜", skill: "月染幽红", to: "蚀月为冕" });
  } else if (st.inForm) {
    while (st.bats >= st.nextRecast) { st.pending++; st.nextRecast += VAMP599.recastEvery; }
  }
  await flush(battle, s);
}

const offTurnTarget = (battle: any, s: Entity): Entity | null => {
  const foes = enemies(battle, s);
  if (!foes.length) return null;
  return foes.reduce((a, b) => {
    const da = devourOn(battle, s, a), db = devourOn(battle, s, b);
    return db > da || (db === da && b.hp > a.hp) ? b : a;
  });
};

/** Free 蚀月为冕 casts (form entry / every 16 bats): controls removed first. Never nested in another cast. */
async function flush(battle: any, s: Entity): Promise<void> {
  const st = vampState(battle, s);
  if (st.busy) return;
  while (st.pending > 0 && s.alive) {
    st.pending--;
    const t = offTurnTarget(battle, s);
    if (!t) { st.pending = 0; break; }
    clearControls(battle, s, s, "此身即夜");
    battle.trace.push({ t: "FREE_CAST", actor: s.id, skill: "蚀月为冕", target: t.id, reason: "此身即夜" });
    st.busy = true;
    try { await crown(battle, s, t, []); } finally { st.busy = false; }
  }
}

/** 蚀月为冕: 3 × 108% on the target, 178% (+30%/飞缘魔) AoE ignoring souls and passives, 150% lifesteal. */
async function crown(battle: any, s: Entity, primary: Entity, hurt: Entity[]): Promise<void> {
  const st = vampState(battle, s);
  const ls = { ratio: VAMP599.crownLs };
  for (let k = 1; k <= VAMP599.crownHits && s.alive && primary.alive; k++) {
    if (!hurt.includes(primary)) hurt.push(primary);
    await hit(battle, s, primary, VAMP599.crownHit, ls, "蚀月为冕#" + k);
    addDevour(battle, s, primary, 1);
  }
  const aoe = VAMP599.crownAoe * (1 + VAMP599.hienBonus * Math.min(VAMP599.hienMax, st.hien));
  await withEnemiesSuppressed(battle, s, { soul: true, passive: true }, async () => {
    if (!s.alive) return;
    await battle.withinResolution({ id: "HIT:蚀月为冕#aoe", type: "HIT" }, async () => {
      for (const v of enemies(battle, s)) {
        if (!hurt.includes(v)) hurt.push(v);
        await battle.damage(s, v, s.prop("atk") * (aoe / 100), DamageType.NORMAL, formMul(st, s, v), ls);
      }
    });
  });
  await countBats(battle, s, VAMP599.crownHits, "蚀月为冕");
}

export function vamp599DamageHook(x: any): { kind: string; run: (battle: any, self: Entity, hurt: Entity[], primary?: Entity) => Promise<void> } | null {
  if (!bettingActive() || (x?.id !== "599_01" && x?.id !== "599_03")) return null;
  return {
    kind: x.id === "599_01" ? "BAT_STRIKE" : "MOON_DYED",
    run: async (battle, s, hurt, primary) => {
      const t = primary && primary.alive && isVictim(s, primary) ? primary : enemies(battle, s)[0];
      if (!t) return;
      const st = vampState(battle, s);
      st.busy = true;
      try {
        if (x.id === "599_03" && st.inForm) await crown(battle, s, t, hurt);
        else await bats(battle, s, t, x.id === "599_01" ? 1 : 3, ratioOf(x), x.lifesteal ?? null, x.name, hurt);
      } finally { st.busy = false; }
      await flush(battle, s);
    },
  };
}

/** 寐息 [Cast]: the compiled heal ran; the 2 summoned bats are counted. */
export async function vamp599AfterCast(battle: any, self: Entity, x: any): Promise<boolean> {
  if (!bettingActive() || x?.id !== "599_02" || !isVamp599(self)) return false;
  await countBats(battle, self, VAMP599.s2Bats, "寐息");
  return true;
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const seen = new Set<number>();
  for (const s of entities.filter(isVamp599)) {
    if (seen.has(s.teamId)) continue;   // 唯一效果
    seen.add(s.teamId);
    const st = vampState(battle, s);
    const reg = (code: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL" = "ALL") =>
      registerOwnerHandler(battle, "betting:599:" + code + ":" + s.id, s.id, code, fn, range, { passive: true });
    reg(EV.BATTLE_START, () => { st.initAtk = s.prop("atk"); }, "SELF");
    reg(EV.AFTER_DAMAGE, async (ctx: any) => {
      const inp = ctx?.input, res = ctx?.result;
      const v: Entity | undefined = inp?.target, src: Entity | undefined = inp?.source;
      if (!v || !s.alive) return;
      if (v.id === s.id && src && src.teamId !== s.teamId && inp.type !== DamageType.INDIRECT) st.attackers.add(src.id);
      // L2: one damage instance takes > 25% of a non-summon enemy's max HP ⇒ 1 bat attacks it.
      if (v.teamId === s.teamId || !v.alive || isSummonUnit(v) || st.l2Busy) return;
      if (!(Number(res?.applied ?? 0) > VAMP599.l2Loss * v.maxHp)) return;
      st.l2Busy = true;
      try { await bats(battle, s, v, 1, VAMP599.batRatio, null, "寐息·L2"); } finally { st.l2Busy = false; }
    });
    // L4: after an enemy's skill that attacked her, 1 bat attacks that enemy.
    reg(EV.SKILL_END, async (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (!a || !st.attackers.has(a.id)) return;
      st.attackers.delete(a.id);
      if (s.alive && a.alive) await bats(battle, s, a, 1, VAMP599.batRatio, null, "寐息·L4");
    });
    reg(EV.DEATH, async (ctx: any) => {
      const v: Entity | undefined = ctx?.target;
      if (!v || v.id === s.id || isSummonUnit(v)) return;
      if (v.teamId !== s.teamId) {
        releaseDevour(battle, s, v, "TARGET_DIED");
        if (s.alive && st.hien < VAMP599.hienMax) {
          st.hien++;
          battle.trace.push({ t: "PASSIVE_PROC", id: s.id, skill: "月染幽红", effect: "飞缘魔 ×" + st.hien + "（蚀月为冕群攻 +30%/个）", dead: v.id });
        }
        return;
      }
      // L3: a non-summon ally died ⇒ 2 bats attack the killer.
      const k = entityById(battle, ctx?.killerId ?? null);
      if (s.alive && k && k.alive && k.teamId !== s.teamId) await bats(battle, s, k, 2, VAMP599.batRatio, null, "寐息·L3");
    });
    reg(EV.TURN_START, (ctx: any) => { if (ctx?.actor?.id === s.id) st.inTurn = true; });
    reg(EV.TURN_END, (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (!a) return;
      st.attackers.delete(a.id);
      if (a.id === s.id) {
        st.inTurn = false;
        st.turnsDone++;
        if (veilOn(s) > 0 && st.turnsDone >= st.veilUntil) setStackedStatus(s, veilDef(), 0, VAMP599.veilMax, s.id, veilFx);
        return;
      }
      const rec = st.devour.get(a.id);
      if (rec && --rec.ttl <= 0) releaseDevour(battle, s, a, "EXPIRED");
    });
    out.push({ entityId: s.id, mechanic: "bats + 喰噬 max-HP steal · 夜帷 SPD/DR stacks · L2/L3/L4 off-turn bats · 此身即夜 form (free 蚀月为冕 at 12 / every 16 bats) · 飞缘魔 AoE bonus" });
  }
  return out;
}

export const KIT: BettingKit = Object.freeze({
  damageHook: vamp599DamageHook,
  afterCast: vamp599AfterCast,
  install,
});
