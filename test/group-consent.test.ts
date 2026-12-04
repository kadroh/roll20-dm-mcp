import { describe, it, expect } from 'vitest';
import { initGroup, setParty, proposeTransition, groupVote, noteGroupAction, transitionReady, approvedTransition, approvalStillValid, discussionContext, readinessText } from '../scripts/group-consent.mjs';

const checks = () => ({ pending: {} });
function fixture() {
  const group = initGroup({});
  setParty(group, [{ id: 'a', name: 'Alice' }, { id: 'b', name: 'Bob' }]);
  proposeTransition(group, { kind: 'travel', destination: 'Greywater Mill', reason: 'Investigate the courier route' }, 'a');
  return group;
}
const vote = (group, playerid, content) => groupVote(group, { playerid, content });

describe('group scene readiness', () => {
  it('does not treat the proposer or a silent player as having consented', () => {
    const group = fixture();
    expect(transitionReady(group, checks())).toBe(false);
    vote(group, 'a', 'ready 1');
    expect(transitionReady(group, checks())).toBe(false);
    vote(group, 'b', 'ready 1');
    expect(transitionReady(group, checks())).toBe(true);
  });
  it('wait or another action invalidates earlier readiness', () => {
    const group = fixture(); vote(group, 'a', 'ready 1'); vote(group, 'b', 'ready 1');
    vote(group, 'b', 'wait 1'); expect(transitionReady(group, checks())).toBe(false);
    vote(group, 'b', 'ready 1'); expect(transitionReady(group, checks())).toBe(false);
    vote(group, 'a', 'ready 1'); expect(transitionReady(group, checks())).toBe(true);
    noteGroupAction(group); expect(transitionReady(group, checks())).toBe(false);
  });
  it('cannot advance over queued actions or unresolved checks', () => {
    const group = fixture(); vote(group, 'a', 'ready 1'); vote(group, 'b', 'ready 1');
    expect(approvedTransition(group, checks(), 1)).toBeNull();
    expect(approvedTransition(group, { pending: { a: { status: 'pending' } } })).toBeNull();
    expect(approvedTransition(group, { pending: { a: { status: 'resolving' } } })).toBeNull();
  });
  it('rejects votes from outsiders, stale questions and plain chatter', () => {
    const group = fixture();
    expect(vote(group, 'outsider', 'ready 1').accepted).toBe(false);
    expect(vote(group, 'a', 'ready 99').accepted).toBe(false);
    expect(vote(group, 'a', 'Bob says ready 1')).toBeNull();
    expect(vote(group, 'a', 'ready now please')).toBeNull();
    expect(group.pending.votes).toEqual({});
  });
  it('freezes the proposed destination rather than accepting a new one mid-vote', () => {
    const group = fixture();
    proposeTransition(group, { kind: 'travel', destination: 'Castle', reason: 'Different plan' }, 'b');
    expect(group.pending.destination).toBe('Greywater Mill');
  });
  it('lets a participant cancel a proposal and rejects its stale votes afterward', () => {
    const group = fixture(); vote(group, 'a', 'ready 1');
    expect(vote(group, 'b', 'cancel 1').accepted).toBe(true);
    expect(group.pending).toBeNull();
    proposeTransition(group, { kind: 'rest', destination: 'Rest in the inn', reason: 'Recover' }, 'a');
    expect(group.pending.id).toBe('2');
    expect(vote(group, 'a', 'ready 1').accepted).toBe(false);
  });
  it('requires a confirmed roster and clears votes when membership changes', () => {
    const group = fixture(); vote(group, 'a', 'ready 1'); vote(group, 'b', 'ready 1');
    group.confirmed = false; expect(transitionReady(group, checks())).toBe(false);
    setParty(group, [{ id: 'a', name: 'Alice' }]); expect(transitionReady(group, checks())).toBe(false);
  });
  it('invalidates an approval if someone acts while the DM generates a transition', () => {
    const group = fixture(); vote(group, 'a', 'ready 1'); vote(group, 'b', 'ready 1');
    const approval = approvedTransition(group, checks());
    expect(approvalStillValid(group, approval, checks())).toBe(true);
    noteGroupAction(group);
    expect(approvalStillValid(group, approval, checks())).toBe(false);
  });
  it('keeps a generated approval valid when ready is repeated', () => {
    const group = fixture(); vote(group, 'a', 'ready 1'); vote(group, 'b', 'ready 1');
    const approval = approvedTransition(group, checks());
    expect(vote(group, 'a', 'ready 1').unchanged).toBe(true);
    expect(approvalStillValid(group, approval, checks())).toBe(true);
  });
  it('does not erase another player’s readiness when an existing wait is repeated', () => {
    const group = fixture(); vote(group, 'a', 'wait 1'); vote(group, 'b', 'ready 1');
    expect(vote(group, 'a', 'wait 1').unchanged).toBe(true);
    expect(group.pending.votes.b).toBe('ready');
    expect(transitionReady(group, checks())).toBe(false);
  });
  it('persists pending readiness without using elapsed time as consent', () => {
    const group = fixture(); vote(group, 'a', 'ready 1');
    const restored = JSON.parse(JSON.stringify(group));
    expect(transitionReady(restored, checks())).toBe(false);
    vote(restored, 'b', 'ready 1'); expect(transitionReady(restored, checks())).toBe(true);
  });
  it('gathers nearby intentions without claiming they have completed', () => {
    expect(discussionContext({ key: 'a', playerid: 'a', content: 'We leave' }, [
      { key: 'b', playerid: 'b', content: 'I inspect the satchel' }, { key: 'c', roll: { total: 19 } },
    ]).map(m => m.content)).toEqual(['We leave', 'I inspect the satchel']);
  });
});

describe('voting without the proposal number', () => {
  it('takes a bare ready, wait or cancel as a vote on the one open proposal', () => {
    const group = fixture();
    expect(vote(group, 'a', 'ready').accepted).toBe(true);
    expect(vote(group, 'b', 'Ready!').accepted).toBe(true);
    expect(transitionReady(group, checks())).toBe(true);
    expect(vote(group, 'a', 'wait').accepted).toBe(true);
    expect(transitionReady(group, checks())).toBe(false);
    expect(vote(group, 'a', 'cancel').accepted).toBe(true);
    expect(group.pending).toBeNull();
  });
  it('still accepts the number, and still refuses a stale one', () => {
    const group = fixture();
    expect(vote(group, 'a', 'ready #1').accepted).toBe(true);
    expect(vote(group, 'a', 'ready 99').accepted).toBe(false);
  });
  it('does not treat a sentence as a vote', () => {
    const group = fixture();
    expect(vote(group, 'a', 'ready the crossbow')).toBeNull();
    expect(vote(group, 'a', 'wait, what was that?')).toBeNull();
  });
  it('sets the question apart, names the plain words and no number', () => {
    const text = readinessText(fixture());
    expect(text.split('\n')[0]).toMatch(/^\*\*.+\*\*$/);
    expect(text).toMatch(/\*\*ready\*\*/);
    expect(text).not.toMatch(/ready \d/);
  });
});
