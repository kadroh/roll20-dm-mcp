import { describe, it, expect } from 'vitest';
import { prepareCheck, reserveRoll, finishCheck } from '../scripts/dm-checks.mjs';

function fixture() {
  const state = { pending: {}, consumed: [] };
  const check = prepareCheck(state, { key: 'request', playerid: 'alice' }, { check: 'insight', dc: 12 }, { available: true, characterId: 'hero', characterName: 'Hero', bonuses: { insight: 1 } }, 100);
  check.status = 'pending';
  const roll = { key: 'roll1', playerid: 'alice', roll: { skill: 'insight', total: 18 } };
  return { state, check, roll };
}

describe('pending checks', () => {
  it('binds player, character, skill and bonus before a roll arrives', () => {
    const { check } = fixture();
    expect(check).toMatchObject({ playerid: 'alice', characterId: 'hero', skill: 'insight', bonus: 1 });
  });
  it('rejects a different player or skill without consuming the check', () => {
    const { state, check, roll } = fixture();
    expect(reserveRoll(state, { ...roll, playerid: 'bob' }, 200).accepted).toBe(false);
    expect(reserveRoll(state, { ...roll, roll: { skill: 'perception', total: 18 } }, 200).accepted).toBe(false);
    expect(check.status).toBe('pending');
  });
  it('consumes once and preserves the total without adding the bonus', () => {
    const { state, roll } = fixture();
    expect(reserveRoll(state, roll, 200).check.total).toBe(18);
    expect(reserveRoll(state, roll, 201).reason).toBe('duplicate');
    expect(reserveRoll(state, { ...roll, key: 'roll2' }, 202).accepted).toBe(false);
    finishCheck(state, roll);
    expect(state.pending.alice).toBeUndefined();
    expect(reserveRoll(state, roll, 203).accepted).toBe(false);
  });
  it('matches an unlabelled chat roll only to its sender’s check', () => {
    const { state, roll } = fixture();
    expect(reserveRoll(state, { ...roll, roll: { skill: null, total: 10 } }, 200).accepted).toBe(true);
  });
  it('does not replay a reserved roll after restart or uncertain delivery', () => {
    const { state, roll } = fixture();
    reserveRoll(state, roll, 200);
    const restored = JSON.parse(JSON.stringify(state));
    expect(reserveRoll(restored, roll, 201).accepted).toBe(false);
    expect(reserveRoll(restored, { ...roll, key: 'different' }, 202).accepted).toBe(false);
  });
  it('rejects expired and not-yet-delivered check requests', () => {
    const { state, check, roll } = fixture();
    check.expiresAt = 600100;
    expect(reserveRoll(state, roll, check.expiresAt + 1).reason).toBe('expired-check');
    check.status = 'prepared';
    expect(reserveRoll(state, roll, 200).reason).toBe('check-not-ready');
  });
  it('keeps new checks valid across long sessions and breaks', () => {
    const { state, check, roll } = fixture();
    expect(check.expiresAt).toBeNull();
    expect(reserveRoll(state, roll, 24 * 60 * 60 * 1000).accepted).toBe(true);
  });
  it('does not overwrite a pending request', () => {
    const { state } = fixture();
    expect(() => prepareCheck(state, { playerid: 'alice' }, { check: 'insight' }, { available: true, bonuses: { insight: 1 } })).toThrow();
  });
  it('keeps simultaneous players’ checks independent', () => {
    const { state, roll } = fixture();
    const second = prepareCheck(state, { key: 'request-b', playerid: 'bob' }, { check: 'perception', dc: 12 }, { available: true, characterId: 'hero-b', characterName: 'Other', bonuses: { perception: 3 } }, 100);
    second.status = 'pending';
    reserveRoll(state, roll, 200);
    finishCheck(state, roll);
    expect(state.pending.bob.status).toBe('pending');
    expect(reserveRoll(state, { key: 'bob-roll', playerid: 'bob', roll: { skill: 'perception', total: 12 } }, 210).accepted).toBe(true);
  });
  it('compares against the fixed DC with equality succeeding', () => {
    const { state, roll } = fixture();
    expect(reserveRoll(state, { ...roll, roll: { skill: 'insight', total: 12 } }, 200).check.success).toBe(true);
    const other = fixture();
    expect(reserveRoll(other.state, { ...other.roll, roll: { skill: 'insight', total: 11 } }, 200).check.success).toBe(false);
  });
  it('does not automatically succeed on a skill total of 20', () => {
    const { state, check, roll } = fixture();
    check.dc = 25;
    expect(reserveRoll(state, { ...roll, roll: { skill: 'insight', total: 20 } }, 200).check.success).toBe(false);
  });
});
