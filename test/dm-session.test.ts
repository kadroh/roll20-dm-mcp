import { describe, it, expect } from 'vitest';
import { initSession, queueMessage, recoverTurn, allowModelCall, reusableReservedRoll } from '../scripts/dm-session.mjs';
import { prepareCheck, reserveRoll, finishCheck } from '../scripts/dm-checks.mjs';

describe('persistent DM sessions', () => {
  it('removes old check timers while preserving their difficulty and result', () => {
    const memory: any = { checks: { pending: { p: { expiresAt: 123, dc: 17, total: 19, status: 'resolving' } } } };
    initSession(memory);
    expect(memory.checks.pending.p).toEqual({ expiresAt: null, dc: 17, total: 19, status: 'resolving' });
  });
  it('supports hours of play and more than ten calls while bounding bursts', () => {
    const calls: number[] = [];
    for (let i = 0; i < 120; i++) expect(allowModelCall(calls, i * 61000)).toBe(true);
    const burst: number[] = [];
    for (let i = 0; i < 6; i++) expect(allowModelCall(burst, i)).toBe(true);
    expect(allowModelCall(burst, 7)).toBe(false);
    expect(allowModelCall(burst, 60001)).toBe(true);
  });
  it('preserves queued messages and ignores duplicate events across restart', () => {
    const memory: any = {};
    const session = initSession(memory);
    expect(queueMessage(session, { key: 'a', roll: { total: 19 } })).toBe(true);
    const restored = initSession(JSON.parse(JSON.stringify(memory)));
    expect(queueMessage(restored, { key: 'a' })).toBe(false);
    expect(restored.inbox[0].roll.total).toBe(19);
  });
  it('retries an interrupted generation with its original reserved roll', () => {
    const checks: any = { pending: {}, consumed: [] };
    prepareCheck(checks, { key: 'request', playerid: 'p' }, { check: 'insight', dc: 13 }, { available: true, characterId: 'hero', bonuses: { insight: 1 } });
    checks.pending.p.status = 'pending';
    const message: any = { key: 'roll', playerid: 'p', roll: { skill: 'insight', total: 19 } };
    message.matchedCheck = reserveRoll(checks, message).check;
    const memory: any = { checks, session: { inbox: [], inFlight: { message, phase: 'planning' } } };
    const restarted = JSON.parse(JSON.stringify(memory));
    const session = initSession(restarted); recoverTurn(session);
    expect(reusableReservedRoll(restarted.checks, session.inbox[0])).toBe(true);
    expect(restarted.checks.consumed).toEqual(['roll']);
    finishCheck(restarted.checks, session.inbox[0]);
    expect(reusableReservedRoll(restarted.checks, message)).toBe(false);
  });
  it.each(['moving', 'committing', 'sending'])('never retries a possibly applied %s operation', phase => {
    const session: any = { inbox: [], inFlight: { message: { key: 'event' }, phase } };
    expect(() => recoverTurn(session)).toThrow('may already have applied');
    expect(session.inbox).toHaveLength(0); expect(session.inFlight.phase).toBe(phase);
  });
  it('does not erase accepted actions when the queue is full', () => {
    const session = initSession({});
    for (let i = 0; i < 20; i++) queueMessage(session, { key: String(i) });
    expect(() => queueMessage(session, { key: 'overflow' })).toThrow();
    expect(session.inbox).toHaveLength(20);
  });
});
