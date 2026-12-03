import { describe, it, expect, vi } from 'vitest';
import { bindTransitionParty, transitionMap, copiedPlayerProps, activateTransition } from '../scripts/scene-transition.mjs';

const publication = { verified: true, campaignId: '22248465', pageId: 'old' };
const members = [{ id: 'p', name: 'Player' }];
const token = { represents: 'c', name: 'Hero', layer: 'objects', width: 70, height: 70, imgsrc: 'art', has_bright_light_vision: true, bar1_value: 8, bar1_max: 12, bar1_link: 'hp', night_vision_distance: 0, gmnotes: 'private' };
const characters = { c: { controlledby: 'p' } };
describe('party transition binding', () => {
  it('preserves linked sheets, HP and vision without copying private notes', () => {
    const party = bindTransitionParty(members, publication, { playerpageid: 'old' }, { t: token }, characters);
    expect(party[0].characterId).toBe('c');
    const props = copiedPlayerProps(token);
    expect(props).toMatchObject({ represents: 'c', bar1_value: 8, bar1_link: 'hp', has_bright_light_vision: true });
    expect(props).not.toHaveProperty('gmnotes'); expect(props).not.toHaveProperty('left');
  });
  it('refuses missing, duplicated, shared, oversized and split-page characters', () => {
    const campaign = { playerpageid: 'old' };
    expect(() => bindTransitionParty(members, publication, campaign, {}, characters)).toThrow();
    expect(() => bindTransitionParty(members, publication, campaign, { t: token, duplicate: token }, characters)).toThrow();
    expect(() => bindTransitionParty(members, publication, campaign, { t: token }, { c: { controlledby: 'p,other' } })).toThrow();
    expect(() => bindTransitionParty(members, publication, campaign, { t: { ...token, width: 140 } }, characters)).toThrow();
    expect(() => bindTransitionParty(members, publication, { ...campaign, playerspecificpages: { p: 'other' } }, { t: token }, characters)).toThrow();
  });
  it('requires approved travel and enough player spawns', () => {
    const request = { template: 'road', partySize: 1, enemyCount: 0 };
    const approval = { kind: 'travel', destination: 'North road' };
    expect(transitionMap(request, approval, [{ playerId: 'p' }]).map.name).toBe('North road');
    expect(() => transitionMap(request, approval, [{ playerId: 'p' }, { playerId: 'q' }])).toThrow();
    expect(() => transitionMap(request, { ...approval, kind: 'rest' }, [{ playerId: 'p' }])).toThrow();
  });
});

function activationFixture() {
  const steps: string[] = [], journal: any = {};
  const adapter = Object.fromEntries(['assertPermission', 'verifyActive', 'configure', 'copyPlayer', 'revealNpcs', 'verifyPrepared', 'saveRegistry', 'switchPage'].map(name => [name, vi.fn(async () => { steps.push(name); })]));
  return { journal, save: vi.fn(async () => {}), adapter, bindings: [{ spawnId: 'hero' }], publication, steps };
}
describe('map activation ordering', () => {
  it('verifies prepared tokens and walls before changing the player page', async () => {
    const f = activationFixture(); await activateTransition(f);
    expect(f.steps.indexOf('verifyPrepared')).toBeLessThan(f.steps.indexOf('switchPage'));
    expect(f.steps.indexOf('saveRegistry')).toBeLessThan(f.steps.indexOf('switchPage'));
    expect(f.journal.verified).toBe(true);
  });
  it('leaves the player page alone when setup verification fails', async () => {
    const f = activationFixture(); f.adapter.verifyPrepared.mockRejectedValue(new Error('vision failed'));
    await expect(activateTransition(f)).rejects.toThrow();
    expect(f.adapter.switchPage).not.toHaveBeenCalled();
  });
  it('does not retry an uncertain switch or change a page without permission', async () => {
    const f = activationFixture(); f.adapter.switchPage.mockRejectedValue(new Error('timeout'));
    await expect(activateTransition(f)).rejects.toThrow();
    expect(f.journal.pending).toBe('player page switch');
    await expect(activateTransition(f)).rejects.toThrow('uncertain');
    expect(f.adapter.switchPage).toHaveBeenCalledTimes(1);
    const g = activationFixture(); g.adapter.assertPermission.mockRejectedValue(new Error('consent changed'));
    await expect(activateTransition(g)).rejects.toThrow(); expect(g.adapter.configure).not.toHaveBeenCalled();
  });
});
