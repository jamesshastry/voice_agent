// Spending caps for live calls. Pure, so tests can cover every refusal.
//
// The store checks these and writes the reservation inside one transaction
// that holds a lock. Chaijai once counted a call and then timed out before
// charging it, and the visitor lost a call to that timeout.

import type { LiveArm, LiveSettings } from './settings.js';

export type CapReason = 'already-calling' | 'person-daily' | 'daily' | 'monthly-budget';

export interface LiveUsage {
  /** A call for this person that hasn't ended and hasn't gone stale. */
  activeForPerson: number;
  callsTodayForPerson: number;
  callsToday: number;
  /** Worst-case money already reserved for this provider this month. */
  reservedMicrosThisMonth: number;
}

/** Worst-case cost of one full call, in millionths of a dollar. */
export function reservedMicros(arm: LiveArm, sessionSeconds: number): number {
  return Math.round((sessionSeconds / 60) * arm.costPerMinuteUsd * 1_000_000);
}

export function checkCaps(
  usage: LiveUsage,
  settings: Pick<LiveSettings, 'dailyCalls' | 'dailyCallsPerPerson' | 'monthlyBudgetUsd'>,
  reservationMicros: number,
): CapReason | null {
  if (usage.activeForPerson > 0) return 'already-calling';
  if (usage.callsTodayForPerson >= settings.dailyCallsPerPerson) return 'person-daily';
  if (usage.callsToday >= settings.dailyCalls) return 'daily';
  // Voice only has no provider bill to protect, but it still costs model
  // and voice money, so the same monthly budget applies to every arm.
  if (usage.reservedMicrosThisMonth + reservationMicros > settings.monthlyBudgetUsd * 1_000_000) {
    return 'monthly-budget';
  }
  return null;
}

export function capMessage(reason: CapReason): string {
  switch (reason) {
    case 'already-calling':
      return 'This person already has a call open. End that call first.';
    case 'person-daily':
      return 'This person has reached the live call limit for today.';
    case 'daily':
      return 'This deployment has reached the live call limit for today.';
    case 'monthly-budget':
      return 'This provider has reached the monthly budget for live calls.';
  }
}

/** A reserved call stops blocking a person once it can't still be running. */
export function isStale(createdAt: Date, sessionSeconds: number, now: Date): boolean {
  return createdAt.getTime() + (sessionSeconds + 180) * 1000 <= now.getTime();
}

export function dayStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function monthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}
