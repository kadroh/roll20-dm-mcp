import { describe, it, expect } from 'vitest';
import { startPartyRound, collectPartyAction } from '../scripts/party-round.mjs';
const action = (playerid, content = 'I examine the door.') => ({ key: `event-${playerid}`, playerid, who: playerid, content });
describe('multiplayer action collection', () => {
  it('waits for everyone and resolves in roster order, retaining sender identity', () => {
    const round = startPartyRound(['alice', 'bob']);
    expect(collectPartyAction(round, action('bob'))).toMatchObject({ ready: false, waiting: ['alice'] });
    const result = collectPartyAction(round, action('alice'));
    expect(result.messages.map(m => m.playerid)).toEqual(['alice', 'bob']);
    expect(result.messages[0].partyRound.actions).toHaveLength(2);
    expect(collectPartyAction(round, action('alice')).accepted).toBe(false);
  });
  it('rejects duplicate actions and outsiders without replacing a submitted action', () => {
    const round = startPartyRound(['alice', 'bob']);
    collectPartyAction(round, action('alice'));
    expect(collectPartyAction(round, action('alice', 'Changed my mind')).reason).toBe('already-submitted');
    expect(collectPartyAction(round, action('outsider')).reason).toBe('not-in-party');
    expect(round.actions.alice.content).toBe('I examine the door.');
  });
  it('accepts pass without inventing an action and does not swallow a roll as an action', () => {
    const round = startPartyRound(['alice', 'bob']);
    expect(collectPartyAction(round, { ...action('bob'), roll: { total: 12 } }).reason).toBe('resolve-roll-separately');
    collectPartyAction(round, action('alice', 'pass'));
    expect(collectPartyAction(round, action('bob')).messages[0].content).toBe('pass');
  });
  it('rejects empty/duplicate parties', () => {
    expect(() => startPartyRound([])).toThrow();
    expect(() => startPartyRound(['alice', 'alice'])).toThrow();
  });
});
