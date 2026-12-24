// compile/cast-record.ts — what a unit's latest cast of each skill did (target, onibi paid, basic-attack fallback).
// Kit logic must read this, never battle.trace: win-rate runs use traceLevel NONE and keep no trace.
import type { Entity } from "../kernel/entity.ts";

export interface CastRecord { readonly targetId: number; readonly paid: number; readonly fellBack: boolean }

const records = new WeakMap<Entity, Map<string, CastRecord>>();

export function recordCast(actor: Entity, skillName: string, record: CastRecord): void {
  const own = records.get(actor) ?? new Map<string, CastRecord>();
  own.set(skillName, Object.freeze({ ...record }));
  records.set(actor, own);
}

/** Latest cast of `skillName` by `actor`, or null when it was never cast. */
export function castRecordOf(actor: Entity, skillName: string | undefined): CastRecord | null {
  return skillName === undefined ? null : records.get(actor)?.get(skillName) ?? null;
}
