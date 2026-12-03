import { describe, it, expect } from 'vitest';
import { createEncounter } from '../scripts/dm-combat.mjs';
import { previewAttack } from '../scripts/dm-combat-preview.mjs';

const setup = () => createEncounter([
  { id: 'hero', side: 'player', hp: 15, hpMax: 15, ac: 14, initiative: 16 },
  { id: 'enemy', side: 'enemy', hp: 7, hpMax: 7, ac: 12, initiative: 10 },
]);
const action = { id: 'a', actorId: 'hero', targetId: 'enemy', die: 12, bonus: 2, damage: 3 };
describe('combat previews', () => {
  it('proposes HP and turn changes without mutating the original', () => {
    const state = setup();
    const before = structuredClone(state);
    const preview = previewAttack(state, action);
    expect(state).toEqual(before);
    expect(preview.proposed.roster[1].hp).toBe(4);
    expect(preview.summary).toContain('Next: enemy, round 1');
    preview.proposed.roster[0].hp = 1;
    expect(state.roster[0].hp).toBe(15);
  });
  it('rejects an invalid action without changing the encounter', () => {
    const state = setup();
    const before = structuredClone(state);
    expect(() => previewAttack(state, { ...action, actorId: 'enemy' })).toThrow();
    expect(state).toEqual(before);
  });
  it('can replay a preview without consuming the real event', () => {
    const state = setup();
    expect(previewAttack(state, action)).toEqual(previewAttack(state, action));
    expect(state.events).toEqual([]);
    expect(() => previewAttack(previewAttack(state, action).proposed, action)).toThrow();
  });
});
