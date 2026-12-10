// compile/betting-void-menreiki.ts — 空相面灵气 (SP 366, Global "Void Menreiki") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 366_01..366_03 (+ upgrade lines), buffs 3661_1 未面 (Faceless) / 3663_1 一线目
// (Thread Eye) / 3664_1 黑光 (Black Light), tips_5 间接伤害 / tips_11 唯一效果, KB AI row 366; data/kb/en-text.json
// (Global, same meaning). The KB never gives the Thread Eye ignition damage nor the 『轮回一息』 (Breath of Samsara)
// skill: both come from the Vietnamese translation onmyojicltl.wordpress.com/2024/03/06/ky-nang-khong-tuong-dien-linh-khi/
// (2026-12-10). Before this module the compiled IR put a 1-turn Thread Eye on all three of her allies (targeting read
// 全体友方), aimed the ult at an ally, Two Faces did nothing and could be picked alone with < 4 Faceless, no stance.
//   存湮 Annihilated Existence (366_01) · 125% (L5) ATK indirect damage (compiled, kept).
//   表里之相 Two Faces of Truth (366_02, 0 onibi; passive lines unique per side, sealed by passive suppression) ·
//        a non-summon unit (either side, not herself) dies ⇒ +1 Faceless (max 7; each: her attacks ignore 50 DEF).
//        Lethal damage outside Black Light ⇒ the hit is prevented and she enters Black Light.
//        [Cast] needs ≥ 4 Faceless (Faceless kept): ignites the enemy's Thread Eye, enters Black Light; L5 new turn.
//        L2 in Black Light every ally +5 SPD per Faceless. L3 each Faceless +1 hit to Breath of Samsara.
//        L4 no Faceless gained between the end of her turn and the start of her next ⇒ +1 Faceless at that turn's end.
//   黑光 Black Light (buff 3664_1, permanent stance) · on entering: Thread Eye removed (not ignited), all her debuffs and
//        controls removed, HP restored to 100%, Dream Void Realm replaced by Breath of Samsara; her attacks ignore
//        200 more DEF and carry 15% lifesteal.
//   梦虚空境 Dream Void Realm (366_03, 3 onibi) · ignites her Thread Eye if one exists, then Thread Eye on the target
//        enemy (KB target: highest current HP, non-summon first) and +25% action bar to every ally.
//        L5 the new bearer is the one just ignited ⇒ its passives are sealed until the end of her next turn
//        (undispellable).
//   一线目 Thread Eye (buff 3663_1, one per Menreiki) · −20% DEF. Grudge recorded on it: L2 her turn start +131% of
//        her ATK; L3 +20% of every damage her side deals to the enemy side; L4 damage she takes is reduced by 30% and
//        that 30% is recorded. Grudge cap 4000% of the summed base ATK of her side's shikigami (wiki). Ignition =
//        indirect damage equal to 100% of the grudge on the bearer, then the mark is gone; it ignites by itself after
//        3 of the bearer's turns.
//   轮回一息 Breath of Samsara (366_03s, 3 onibi, Black Light only; wiki) · (1 + Faceless) hits of 63% ATK indirect
//        damage on the target (KB 4技能: lowest max HP enemy, summons included); target dead ⇒ remaining hits on the
//        lowest current HP enemy.
//   AI (KB row 366, hand-written) · Black Light: Breath of Samsara when affordable, else basic. Otherwise ≥ 2 living
//        allies (herself included) ⇒ Dream Void Realm when affordable; only herself alive and ≥ 4 Faceless ⇒ Two Faces;
//        else basic.
// Readings (unverified, listed in the coverage note):
//   · Faceless come from any non-summon death, both sides ("非召唤物的目标"; the wiki translation says "ally").
//   · L2 SPD +5 per Faceless (KB; the wiki says +10). L4 window = her turn end → her next turn start (battle start
//     opens the first window).
//   · Ignition damage = indirect damage with base = grudge (DEF / crit / damage modifiers apply; Faceless / Black
//     Light DEF ignore do not: not an attack). L3 counts the damage's final value (before shields), not the
//     ignition itself. L4 applies to any damage source but herself, only while a Thread Eye exists.
//   · Grudge cap read as 40 × Σ base ATK of her side's non-summon shikigami. Grudge is lost when the bearer or she dies.
//   · In Black Light the KB "=1 ⇒ 2技能" row never applies (Two Faces is spent); Breath of Samsara is cast whenever
//     affordable. The duel note "一线目选择攻击最低的敌方" conflicts with the KB AI row: the AI row is used.
//   · Black Light SPD aura not sealed by passive suppression (stance effect).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, HpMutation, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { GameMath } from "../kernel/gamemath.ts";
import { applyLifesteal } from "../kernel/damage.ts";
import { grantExtraTurn } from "../kernel/extra-turn.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, noteValue, setNote,
  setStackedStatus, stacksOn, shiftBar, untargetableInBetting, isDebuffOrControl, kbBaseAtk, payOrFallback, PERSIST,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export const VM = Object.freeze({
  facelessCap: 7, facelessDef: 50, castNeed: 4, blackDef: 200, blackLifesteal: 0.15, spdPerFaceless: 5,
  breathRatio: 63, breathCost: 3, eyeDef: -0.2, eyeTurns: 3, ultBar: 0.25,
  imprintAtk: 1.31, imprintAlly: 0.2, imprintTaken: 0.3, grudgeCapAtk: 40,
});
export const FACELESS_ID = "366_faceless", EYE_ID = "366_eye", BLACK_ID = "366_black", SEAL_ID = "366_seal";
export const BREATH_ID = "366_03s";
const N_EYE = "366:eye=", N_LEFT = "366:eyeLeft=", N_GRUDGE = "366:grudge=", N_BLACK = "366:black";
const N_GOT = "366:got=", N_PEND = "366:l4=", N_SEAL = "366:seal=", N_SEAL_LEFT = "366:sealLeft=";
const spdSrc = (m: Entity) => "betting:366:spd:" + m.id + ":";

const facelessDef = () => markDef({ id: FACELESS_ID, name: "未面", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】最多可获得7张，每张使自身攻击时无视50点防御。" }, StatusBook);
const eyeDef = () => markDef({ id: EYE_ID, name: "一线目", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】唯一效果。降低目标20%防御。引燃后移除，持续3个回合后自动引燃（造成等同于怨痕100%的间接伤害）。" }, StatusBook);
const blackDef = () => markDef({ id: BLACK_ID, name: "黑光", category: StatusCategory.COMMON_MARK,
  desc: "【通用、印记】移除一线目和自身所有减益，将「梦虚空境」替换成「轮回一息」，恢复100%生命，攻击时额外无视200点防御并附加15%吸血效果。" }, StatusBook);
const sealDef = () => markDef({ id: SEAL_ID, name: "一线目·被动失效", category: StatusCategory.DEBUFF_STATE, suppressPassive: true,
  desc: "梦虚空境 L5：一线目重复附身同一目标时，使其被动失效直到空相面灵气下一回合结束，且不可被驱散。" }, StatusBook);

export const isVoidMenreiki = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "366_02")
  && (!!skillById(e, "366_03") || !!skillById(e, BREATH_ID));
export const faceless = (m: Entity): number => stacksOn(m, FACELESS_ID, m.id);
export const inBlackLight = (m: Entity): boolean => noteValue(m, N_BLACK) !== null;
export const grudgeOf = (m: Entity): number => Number(noteValue(m, N_GRUDGE) ?? 0);
export const eyeTurnsLeft = (m: Entity): number => Number(noteValue(m, N_LEFT) ?? 0);
const byId = (battle: any, id: number): Entity | null => (battle.allEntities() as Entity[]).find(e => e.id === id) ?? null;
const turnAction = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";
const foesOf = (battle: any, m: Entity): Entity[] =>
  (battle.enemiesOf(m.teamId) as Entity[]).filter(v => v.alive && !untargetableInBetting(v));
const sideOf = (battle: any, m: Entity): Entity[] => {
  const t = battle.teams[m.teamId];
  return [...t.members, ...(t.summons ?? [])] as Entity[];
};
const highestHp = (pool: Entity[]): Entity => pool.reduce((a, b) => (b.hp > a.hp ? b : a));
const lowestHp = (pool: Entity[]): Entity => pool.reduce((a, b) => (b.hp < a.hp ? b : a));
const lowestMaxHp = (pool: Entity[]): Entity => pool.reduce((a, b) => (b.maxHp < a.maxHp ? b : a));

/** The unit carrying her Thread Eye (alive), or null. */
export function eyeBearer(battle: any, m: Entity): Entity | null {
  const id = noteValue(m, N_EYE);
  if (id === null) return null;
  const v = byId(battle, Number(id));
  return v && v.alive && v.statuses.some(s => s.def.id === EYE_ID && s.sourceId === m.id) ? v : null;
}

/** Last compiled 366_02 / 366_03 cast that ran to its end (set by afterCast, read by the SKILL_END handler). */
const completed = new WeakMap<object, string>();

/** Ignition in progress (its own damage is not recorded by L3 and ignores no DEF). */
const igniting = new WeakMap<object, number>();

// ───────────────────────── Faceless / Black Light ─────────────────────────

export function gainFaceless(battle: any, m: Entity, n: number, why: string): number {
  const before = faceless(m);
  const next = setStackedStatus(m, facelessDef(), before + n, VM.facelessCap, m.id, []);
  setNote(m, N_GOT, 1);
  battle.trace.push({ t: "STACKS", id: m.id, status: FACELESS_ID, name: "未面", stacks: next, gained: next - before, skill: "表里之相", reason: why });
  refreshSpeed(battle, m);
  return next;
}

/** L2: in Black Light every ally +5 SPD per Faceless (rebuilt from scratch). */
export function refreshSpeed(battle: any, m: Entity): void {
  const src = spdSrc(m);
  const n = faceless(m);
  const on = m.alive && inBlackLight(m) && n > 0;
  for (const a of sideOf(battle, m)) {
    a.removeModifiersBySource(src);
    if (on && a.alive) a.addModifier({ prop: "spd", value: VM.spdPerFaceless * n, mode: "FIXED", source: src + "aura" });
  }
}

function syncTable(battle: any, m: Entity): void {
  if (!inBlackLight(m) || skillById(m, BREATH_ID)) return;
  m.skills = m.skills.map((x: any) => (x?.ir?.id === "366_03" ? breath(x) : x));
  battle?.trace?.push({ t: "SKILL_TABLE_SWAP", id: m.id, form: "黑光", skills: m.skills.map((x: any) => x.name) });
}

/** Black Light: eye removed, own debuffs removed, 100% HP, table swap, SPD aura. */
export function enterBlackLight(battle: any, m: Entity, reason: string): void {
  if (inBlackLight(m)) return;
  setNote(m, N_BLACK, 1);
  clearEye(battle, m, "BLACK_LIGHT");
  for (const st of [...m.statuses]) {
    if (!isDebuffOrControl(st.def) || !m.expireStatus(st)) continue;
    battle.trace.push({ t: "STATUS_REMOVE", id: m.id, status: st.def.id, name: st.def.name, by: "REMOVE", side: "ALLY", what: "DEBUFF", src: m.id, skill: "黑光" });
  }
  const r = m.mutateHp(HpMutation.RECOVER, m.maxHp, "recover");
  battle.trace.push({ t: "RECOVER", src: m.id, dst: m.id, amount: GameMath.display(r.applied), hpBefore: GameMath.display(r.hpBefore), hpAfter: GameMath.display(r.hpAfter), skill: "黑光" });
  m.addStatus(blackDef(), m.id, 1, PERSIST, [], 1);
  battle.trace.push({ t: "STATE_SWITCH", id: m.id, state: "黑光", skill: "表里之相", reason });
  syncTable(battle, m);
  refreshSpeed(battle, m);
}

// ───────────────────────── Thread Eye ─────────────────────────

const grudgeCap = (battle: any, m: Entity): number =>
  VM.grudgeCapAtk * (battle.teams[m.teamId].members as Entity[]).filter(a => !isSummonUnit(a)).reduce((s, a) => s + kbBaseAtk(a), 0);

export function addGrudge(battle: any, m: Entity, amount: number, why: string): number {
  if (!(amount > 0) || !eyeBearer(battle, m)) return 0;
  const g = Math.min(grudgeCap(battle, m), grudgeOf(m) + amount);
  setNote(m, N_GRUDGE, g);
  battle.trace.push({ t: "GRUDGE", actor: m.id, add: GameMath.display(amount), grudge: GameMath.display(g), reason: why, skill: "梦虚空境" });
  return g;
}

function clearEye(battle: any, m: Entity, reason: string): void {
  const id = noteValue(m, N_EYE);
  setNote(m, N_EYE, null); setNote(m, N_LEFT, null); setNote(m, N_GRUDGE, null);
  const v = id === null ? null : byId(battle, Number(id));
  if (!v) return;
  for (const st of v.statuses.filter(s => s.def.id === EYE_ID && s.sourceId === m.id)) {
    v.expireStatus(st);
    battle.trace.push({ t: "STATUS_EXPIRE", id: v.id, status: EYE_ID, name: "一线目", reason });
  }
}

/** Ignites her Thread Eye: indirect damage = grudge on the bearer, then the mark is gone. */
export async function ignite(battle: any, m: Entity, why: string): Promise<Entity | null> {
  const v = eyeBearer(battle, m);
  if (!v) return null;
  const g = grudgeOf(m);
  setNote(m, N_LEFT, null);
  battle.trace.push({ t: "PASSIVE_PROC", actor: m.id, skill: "一线目", target: v.id, effect: "引燃：造成等同于怨痕100%的间接伤害", grudge: GameMath.display(g), reason: why });
  // The mark (−20% DEF) is still on the bearer during the ignition hit; removed right after.
  if (g > 0) {
    igniting.set(battle, (igniting.get(battle) ?? 0) + 1);
    try {
      await battle.withinResolution({ id: "HIT:一线目·引燃", type: "HIT" }, () => battle.damage(m, v, g, DamageType.INDIRECT, 1, null));
    } finally { igniting.set(battle, (igniting.get(battle) ?? 1) - 1); }
  }
  clearEye(battle, m, "IGNITED");
  return v;
}

function possess(battle: any, m: Entity, v: Entity, skill: string): void {
  v.addStatus(eyeDef(), m.id, 1, PERSIST, [{ prop: "def", value: VM.eyeDef, mode: "ADD_RATE" }], 1);
  setNote(m, N_EYE, v.id); setNote(m, N_LEFT, VM.eyeTurns); setNote(m, N_GRUDGE, 0);
  battle.trace.push({ t: "STATUS_APPLY", src: m.id, dst: v.id, status: EYE_ID, name: "一线目", category: StatusCategory.COMMON_MARK, duration: VM.eyeTurns, ref: "buff_3663_1", known: true, skill });
}

function clearSeal(battle: any, m: Entity, reason: string): void {
  const id = noteValue(m, N_SEAL);
  setNote(m, N_SEAL, null); setNote(m, N_SEAL_LEFT, null);
  const v = id === null ? null : byId(battle, Number(id));
  if (!v) return;
  for (const st of v.statuses.filter(s => s.def.id === SEAL_ID && s.sourceId === m.id)) {
    v.expireStatus(st);
    battle.trace.push({ t: "STATUS_EXPIRE", id: v.id, status: SEAL_ID, name: "一线目·被动失效", reason });
  }
}

/** L5: passives sealed until the end of her next turn (2 own turn ends when cast in her turn). */
function seal(battle: any, m: Entity, v: Entity): void {
  clearSeal(battle, m, "REPLACED");
  v.addStatus(sealDef(), m.id, 1, PERSIST, [], 1);
  setNote(m, N_SEAL, v.id); setNote(m, N_SEAL_LEFT, inOwnTurn(battle, m) ? 2 : 1);
  battle.trace.push({ t: "STATUS_APPLY", src: m.id, dst: v.id, status: SEAL_ID, name: "一线目·被动失效", category: StatusCategory.DEBUFF_STATE, duration: 1, known: true, skill: "梦虚空境", note: "L5 重复附身：被动失效直到空相面灵气下一回合结束" });
}

// ───────────────────────── casts ─────────────────────────

export async function castDream(battle: any, m: Entity, primary: Entity | null): Promise<void> {
  const foes = foesOf(battle, m);
  const pool = foes.filter(v => !isSummonUnit(v)).length ? foes.filter(v => !isSummonUnit(v)) : foes;
  const target = primary && primary.alive && primary.teamId !== m.teamId && !untargetableInBetting(primary) ? primary : (pool.length ? highestHp(pool) : null);
  const old = await ignite(battle, m, "梦虚空境：重新附身");
  if (target && target.alive) {
    possess(battle, m, target, "梦虚空境");
    if (old && old.id === target.id) seal(battle, m, target);
  }
  for (const a of sideOf(battle, m)) if (a.alive && battle.timeline.get(a.id)) shiftBar(battle, a, VM.ultBar, "梦虚空境");
}

export async function castFaces(battle: any, m: Entity): Promise<void> {
  await ignite(battle, m, "表里之相");
  if (!m.alive) return;
  enterBlackLight(battle, m, "CAST");
  grantExtraTurn(battle, m, "表里之相 L5");
  battle.trace.push({ t: "PASSIVE_PROC", actor: m.id, skill: "表里之相", effect: "L5：施放后获得新回合" });
}

function breath(orig: any): any {
  const name = "轮回一息";
  const sk: any = {
    name, cost: VM.breathCost, selectable: true, index: orig.index, aiProfile: orig.aiProfile,
    ir: { id: BREATH_ID, blackOf: "366_03", charId: 366, name, cost: VM.breathCost, hits: 1, damage: [{ ratio: VM.breathRatio, type: DamageType.INDIRECT, base: "atk" }] },
    pickTarget: (battle: any, self: Entity, enemies: Entity[]) => {
      const pool = (enemies ?? []).filter(v => v.alive && !untargetableInBetting(v));
      const chosen = pool.length ? lowestMaxHp(pool) : (enemies ?? [])[0];
      battle?.trace?.push({ t: "AI_TARGET", actor: self.id, skill: name, mode: "ENEMY_ONE", pool: "ENEMY", rule: "当前生命上限最低敌方（含召唤物）(KB 4技能)", applied: !!chosen, candidates: pool.map(e => e.id), chosen: chosen?.id ?? null });
      return chosen;
    },
    execute: async (battle: any, self: Entity, target: Entity, _ctx?: any, opts?: { free?: boolean }) => {
      self.usedSkills.add(name);
      const hits = 1 + faceless(self);
      battle.trace.push({ t: "SKILL_CAST", actor: self.id, skill: name, cost: VM.breathCost, target: target?.id ?? null, hits });
      if (!(await payOrFallback(battle, self, sk, VM.breathCost, target, !!opts?.free))) return;
      let v: Entity | null = target?.alive && target.teamId !== self.teamId ? target : null;
      for (let h = 0; h < hits; h++) {
        if (!self.alive) return;
        if (!v || !v.alive) {
          const pool = foesOf(battle, self);
          if (!pool.length) return;
          v = lowestHp(pool);
          if (h > 0) battle.trace.push({ t: "RETARGET", actor: self.id, skill: name, target: v.id, hit: h + 1, rule: "目标阵亡 ⇒ 剩余段数转移至生命最低的敌方" });
        }
        const dst = v;
        await battle.withinResolution({ id: "HIT:" + name + "#" + (h + 1), type: "HIT" }, () =>
          battle.damage(self, dst, self.prop("atk") * (VM.breathRatio / 100), DamageType.INDIRECT, 1, null));
      }
    },
  };
  return sk;
}

// ───────────────────────── handlers ─────────────────────────

function onBeforeDamage(battle: any, m: Entity, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!src || !dst || !res || !m.alive) return;
  // L4 (Dream Void Realm): 30% of the damage she takes is recorded and negated while a Thread Eye exists.
  if (dst.id === m.id && src.id !== m.id && res.final > 0 && eyeBearer(battle, m)) {
    const cut = res.final * VM.imprintTaken;
    res.final -= cut;
    addGrudge(battle, m, cut, "L4 受到伤害");
  }
  // Faceless (50 DEF each) + Black Light (200 DEF) when she attacks.
  if (src.id !== m.id || dst.teamId === m.teamId || (igniting.get(battle) ?? 0) > 0) return;
  const ignore = VM.facelessDef * faceless(m) + (inBlackLight(m) ? VM.blackDef : 0);
  const old = res.defenseMultiplier;
  if (!(ignore > 0) || !(old > 0) || old >= 1) return;
  const def = Math.max(0, dst.prop("def"));
  const next = 300 / (300 + Math.max(0, def - ignore));
  res.final *= next / old;
  res.defenseMultiplier = next;
}

async function onAfterDamage(battle: any, m: Entity, ctx: any): Promise<void> {
  const src: Entity | undefined = ctx?.input?.source, dst: Entity | undefined = ctx?.input?.target, res = ctx?.result;
  if (!src || !dst || !res || !m.alive) return;
  // L3: 20% of the damage her side deals to the enemy side.
  if (src.teamId === m.teamId && dst.teamId !== m.teamId && !((igniting.get(battle) ?? 0) > 0) && res.final > 0) {
    addGrudge(battle, m, res.final * VM.imprintAlly, "L3 友方造成伤害");
  }
  if (src.id === m.id && inBlackLight(m) && dst.teamId !== m.teamId) await applyLifesteal(battle, m, VM.blackLifesteal, res, "黑光");
}

function onDeath(battle: any, ctx: any): void {
  const t: Entity | undefined = ctx?.target;
  if (!t) return;
  for (const m of (battle.allEntities() as Entity[]).filter(isVoidMenreiki)) {
    if (m.id === t.id) {
      clearEye(battle, m, "OWNER_DEAD");
      clearSeal(battle, m, "OWNER_DEAD");
      refreshSpeed(battle, m);
      continue;
    }
    if (noteValue(m, N_EYE) === String(t.id)) clearEye(battle, m, "BEARER_DEAD");
    if (noteValue(m, N_SEAL) === String(t.id)) clearSeal(battle, m, "BEARER_DEAD");
  }
}

function installUnit(battle: any, m: Entity, unique: boolean): void {
  const reg = (code: string, ev: string, fn: (ctx: any) => Promise<void> | void, range: "SELF" | "ALL", passive: boolean) =>
    registerOwnerHandler(battle, "betting:366:" + code + ":" + m.id, m.id, ev, fn, range, { passive });
  reg("cast", EV.SKILL_END, async (ctx: any) => {
    if (ctx?.actor?.id !== m.id) return;
    const id = ctx?.skill?.ir?.id;
    // Only a cast that really completed (afterCast ran): an onibi-short cast falls back to the basic attack while
    // SKILL_END still names the chosen skill.
    if (completed.get(m) !== id) return;
    completed.delete(m);
    if (id === "366_03") await castDream(battle, m, ctx?.target ?? null);
    else if (id === "366_02" && !inBlackLight(m)) await castFaces(battle, m);
  }, "ALL", false);
  reg("before-dmg", EV.BEFORE_DAMAGE, (ctx: any) => onBeforeDamage(battle, m, ctx), "ALL", false);
  reg("after-dmg", EV.AFTER_DAMAGE, (ctx: any) => onAfterDamage(battle, m, ctx), "ALL", false);
  reg("turn-start", EV.TURN_START, (ctx: any) => {
    if (ctx?.actor?.id !== m.id || !turnAction(ctx)) return;
    syncTable(battle, m);
    addGrudge(battle, m, m.prop("atk") * VM.imprintAtk, "L2 回合开始");
  }, "ALL", false);
  reg("eye-tick", EV.TURN_END, async (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (!a || !turnAction(ctx)) return;
    const v = eyeBearer(battle, m);
    if (v && v.id === a.id) {
      const left = eyeTurnsLeft(m) - 1;
      setNote(m, N_LEFT, left);
      if (left <= 0) await ignite(battle, m, "持续3个回合后自动引燃");
    }
    if (a.id === m.id && noteValue(m, N_SEAL) !== null) {
      const sl = Number(noteValue(m, N_SEAL_LEFT) ?? 1) - 1;
      if (sl <= 0) clearSeal(battle, m, "EXPIRED"); else setNote(m, N_SEAL_LEFT, sl);
    }
  }, "ALL", false);
  reg("aura", EV.ACTION_END, () => { if (inBlackLight(m)) refreshSpeed(battle, m); }, "ALL", false);
  if (!unique) return;
  // Two Faces of Truth passive lines (unique per side, sealed by passive suppression).
  reg("faceless", EV.DEATH, (ctx: any) => {
    const t: Entity | undefined = ctx?.target;
    if (!t || t.id === m.id || isSummonUnit(t) || !m.alive) return;
    gainFaceless(battle, m, 1, "非召唤物阵亡");
  }, "ALL", true);
  reg("lethal", EV.DEATH_PREVENTION, (hook: any) => {
    if (hook?.target?.id !== m.id || hook.prevented || inBlackLight(m)) return;
    hook.prevented = true;
    (m as any).hpZero = false; m.alive = true; (m as any).dead = false; m.hp = 0;
    enterBlackLight(battle, m, "LETHAL");
  }, "SELF", true);
  reg("l4-start", EV.TURN_START, (ctx: any) => {
    if (ctx?.actor?.id !== m.id || !turnAction(ctx)) return;
    setNote(m, N_PEND, noteValue(m, N_GOT) === null ? 1 : null);
  }, "ALL", true);
  reg("l4-end", EV.TURN_END, (ctx: any) => {
    if (ctx?.actor?.id !== m.id || !turnAction(ctx)) return;
    if (noteValue(m, N_PEND) !== null) {
      setNote(m, N_PEND, null);
      gainFaceless(battle, m, 1, "L4 上回合结束至本回合开始未获得未面");
    }
    setNote(m, N_GOT, null);
  }, "ALL", true);
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isVoidMenreiki);
  if (!units.length) return out;
  facelessDef(); eyeDef(); blackDef(); sealDef();
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:366:death", EV.DEATH, (ctx: any) => onDeath(battle, ctx));
  const sides = new Set<number>();
  for (const m of units) {
    const unique = !sides.has(m.teamId);
    sides.add(m.teamId);
    installUnit(battle, m, unique);
    out.push({ entityId: m.id, mechanic: "Thread Eye (−20% DEF, grudge L2/L3/L4, ignite 100% grudge, 3 bearer turns, L5 passive seal) · Dream Void Realm +25% bar"
      + (unique ? " · Faceless (deaths, max 7, 50 DEF each, L4) · lethal ⇒ Black Light" : " (Two Faces passive: not unique)")
      + " · Two Faces cast (≥4 Faceless, ignite, Black Light, L5 new turn) · Black Light (+200 DEF ignore, 15% lifesteal, L2 SPD) · Breath of Samsara · KB AI hand-written" });
  }
  return out;
}

// ───────────────────────── kit hooks ─────────────────────────

const aliveAllies = (battle: any, m: Entity): number =>
  (battle.teams[m.teamId].members as Entity[]).filter(a => a.alive && !isSummonUnit(a)).length;

/** KB AI row 366 (+ Black Light: Breath of Samsara when affordable). */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isVoidMenreiki(self)) return null;
  syncTable(battle, self);
  const basic = skillById(self, "366_01");
  const can = (sk: any) => !!sk && (!(costOf(sk) > 0) || battle.teams[self.teamId].orbs.canPay(costOf(sk)));
  const fallback = (why: string) => (basic ? { skill: basic, rule: "空相面灵气: " + why + " → 存湮" } : null);
  if (inBlackLight(self)) {
    const br = skillById(self, BREATH_ID);
    return can(br) ? { skill: br, rule: "空相面灵气: 黑光姿态 → 轮回一息" } : fallback("黑光·鬼火不足");
  }
  const n = aliveAllies(battle, self);
  const dream = skillById(self, "366_03"), faces = skillById(self, "366_02");
  if (n >= 2 && can(dream)) return { skill: dream, rule: "空相面灵气: 我方存活数量≥2 → 梦虚空境 (KB AI)" };
  if (n === 1 && faces && faceless(self) >= VM.castNeed) return { skill: faces, rule: "空相面灵气: 我方存活数量=1 且未面≥4 → 表里之相 (KB AI)" };
  return fallback(n >= 2 ? "鬼火不足" : "未面不足4张");
}

/** Two Faces: ≥ 4 Faceless and not yet in Black Light. */
function gate(_battle: any, self: Entity, sk: any): string | null {
  if (!bettingActive() || sk?.ir?.id !== "366_02" || !isVoidMenreiki(self)) return null;
  if (inBlackLight(self)) return "IN_BLACK_LIGHT";
  return faceless(self) >= VM.castNeed ? null : "FACELESS_BELOW_4";
}

/** KB targets: Dream Void Realm → highest current HP enemy (non-summon first); Two Faces → her Thread Eye bearer. */
function target(self: Entity, x: any, cands: Entity[]): { target: Entity; rule: string } | null {
  if (!bettingActive() || !isVoidMenreiki(self) || (x?.id !== "366_03" && x?.id !== "366_02")) return null;
  const foes = cands.filter(v => v.alive && v.teamId !== self.teamId && !untargetableInBetting(v));
  if (!foes.length) return null;
  if (x.id === "366_02") {
    const eye = foes.find(v => v.statuses.some(s => s.def.id === EYE_ID && s.sourceId === self.id));
    if (eye) return { target: eye, rule: "表里之相: 引燃一线目所在的敌方" };
  }
  const pool = foes.filter(v => !isSummonUnit(v)).length ? foes.filter(v => !isSummonUnit(v)) : foes;
  return { target: highestHp(pool), rule: "梦虚空境: 优先选择绝对血量更高的敌方 (KB)" };
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "366_02": { note: "表里之相: Faceless, lethal ⇒ Black Light, cast (≥4 Faceless, ignite, Black Light, L5 new turn), L2..L5 run in betting-void-menreiki.ts (compiled status slots removed)", patch: { statusRefConditionOnly: [0, 1, 2, 3], targeting: ["敌方目标"] } },
    "366_03": { note: "梦虚空境: Thread Eye on ONE enemy (compiled: 1-turn eye on every ally, ally target), grudge / ignite / L5 seal and the +25% team bar run in betting-void-menreiki.ts", patch: { statusRefConditionOnly: [0, 1], timeline: [], targeting: ["敌方目标"] } },
  }),
  afterCast: (_battle: any, self: Entity, x: any) => {
    if (bettingActive() && (x?.id === "366_02" || x?.id === "366_03") && isVoidMenreiki(self)) completed.set(self, x.id);
    return false;
  },
  ruleSkill,
  gate,
  target,
  install,
};
