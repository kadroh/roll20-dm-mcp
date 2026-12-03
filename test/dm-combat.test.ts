import { describe, it, expect } from 'vitest';
import { createEncounter, attack, stopEncounter } from '../scripts/dm-combat.mjs';

const setup = () => createEncounter([
  { id: 'hero', side: 'player', hp: 15, hpMax: 15, ac: 14, initiative: 15 },
  { id: 'enemy', side: 'enemy', hp: 7, hpMax: 7, ac: 12, initiative: 10 },
]);
const action = { id: 'one', actorId: 'hero', targetId: 'enemy', die: 12, bonus: 2, damage: 3 };
describe('offline combat rehearsal', () => {
  it('applies damage, advances turns and starts a new round', () => {
    const state = setup();
    expect(attack(state, action)).toMatchObject({ hit: true, before: 7, after: 4 });
    expect(state.roster[state.turn].id).toBe('enemy');
    attack(state, { id: 'two', actorId: 'enemy', targetId: 'hero', die: 5, bonus: 0, damage: 3 });
    expect(state.round).toBe(2);
    expect(state.roster[0].hp).toBe(15);
  });
  it('rejects wrong turns and duplicates without changing HP', () => {
    const state = setup();
    expect(() => attack(state, { ...action, actorId: 'enemy' })).toThrow();
    attack(state, action);
    expect(() => attack(state, action)).toThrow();
    expect(state.roster[1].hp).toBe(4);
  });
  it('handles natural 1, natural 20, and clamps HP at zero', () => {
    expect(attack(setup(), { ...action, die: 1, bonus: 99 }).hit).toBe(false);
    const state = setup();
    expect(attack(state, { ...action, die: 20, bonus: -99, damage: 99 })).toMatchObject({ hit: true, critical: true, after: 0, status: 'complete' });
    expect(() => attack(state, { ...action, id: 'later' })).toThrow();
  });
  it('stops cleanly without changing HP', () => {
    const state = setup();
    stopEncounter(state);
    expect(() => attack(state, action)).toThrow();
    expect(state.roster[1].hp).toBe(7);
  });
  it('rejects bad dice and damage before mutation', () => {
    const state = setup();
    expect(() => attack(state, { ...action, damage: -3 })).toThrow();
    expect(() => attack(state, { ...action, die: 21 })).toThrow();
    expect(state.events).toEqual([]);
  });
});
