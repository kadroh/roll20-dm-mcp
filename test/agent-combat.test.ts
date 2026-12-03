import { describe as group, it, expect } from 'vitest';
import { tokenKind, initiativeEntry, checkBegin, rotationsToNext, roundLeader, livingHostiles, npcToPlay, idleCombat } from '../scripts/agent-combat.mjs';

const tokens = (): any => ({
  hero: { name: 'Test Hero', layer: 'objects', represents: 'c1', controlledby: '' },
  kekha: { name: 'Kekha', layer: 'objects', controlledby: 'p2' },
  bandit: { name: 'Bandit', layer: 'objects', bar1_value: 11 },
  corpse: { name: 'Dead Bandit', layer: 'map', bar1_value: 0 },
  hidden: { name: 'Ogre', layer: 'gmlayer' },
});
const characters = { c1: { controlledby: 'p1' } };
const e = (id: string, pr: number) => ({ id, pr: String(pr), custom: '' });

group('agent combat rules', () => {
  it('tells players from NPCs through the token or its sheet', () => {
    const t = tokens();
    expect(tokenKind(t.hero, characters)).toBe('player');
    expect(tokenKind(t.kekha, characters)).toBe('player');
    expect(tokenKind(t.bandit, characters)).toBe('npc');
  });
  it("records only a visible player's own whole-number total", () => {
    const t = tokens();
    expect(initiativeEntry({ tokenId: 'hero', token: t.hero, characters, total: 14, pageId: 'p' })).toEqual({ id: 'hero', pr: '14', custom: '', _pageid: 'p' });
    expect(() => initiativeEntry({ tokenId: 'bandit', token: t.bandit, characters, total: 9, pageId: 'p' })).toThrow(/roll_initiative/);
    expect(() => initiativeEntry({ tokenId: 'hero', token: t.hero, characters, total: 14.5, pageId: 'p' })).toThrow(/whole-number/);
    expect(() => initiativeEntry({ tokenId: 'hidden', token: t.hidden, characters, total: 3, pageId: 'p' })).toThrow(/visible/);
  });
  it('begins only when every visible player has initiative and an NPC is in', () => {
    const t = tokens();
    expect(() => checkBegin([e('hero', 14), e('bandit', 9)], t, characters)).toThrow(/Kekha/);
    expect(() => checkBegin([e('hero', 14), e('kekha', 7)], t, characters)).toThrow(/No NPC/);
    expect(checkBegin([e('hero', 14), e('kekha', 7), e('bandit', 9)], t, characters)).toHaveLength(3);
  });
  it('skips creatures that left play and round markers when passing the turn', () => {
    const t = tokens();
    expect(rotationsToNext([e('hero', 14), e('bandit', 9)], t)).toBe(1);
    expect(rotationsToNext([e('hero', 14), e('corpse', 12), { id: '-1', pr: '1', custom: 'Round' }, e('bandit', 9)], t)).toBe(3);
    expect(rotationsToNext([e('hero', 14), e('corpse', 12)], t)).toBe(2); // wraps back to the hero
    expect(() => rotationsToNext([e('corpse', 12)], t)).toThrow(/Nobody/);
  });
  it('finds the round leader among creatures still in play', () => {
    expect(roundLeader([e('bandit', 9), e('corpse', 20), e('hero', 14)], tokens())).toBe('hero');
  });
  it('counts living hostiles: dead, zero-HP and removed NPCs do not count', () => {
    const t = tokens();
    expect(livingHostiles([e('hero', 14), e('bandit', 9), e('corpse', 5)], t, characters)).toEqual(['Bandit']);
    t.bandit.statusmarkers = 'dead'; expect(livingHostiles([e('bandit', 9)], t, characters)).toEqual([]);
    t.bandit.statusmarkers = ''; t.bandit.bar1_value = 0; expect(livingHostiles([e('bandit', 9)], t, characters)).toEqual([]);
  });
  it("hands the loop an NPC's turn only while combat is active", () => {
    expect(npcToPlay(idleCombat())).toBeNull();
    expect(npcToPlay({ phase: 'active', current: { id: 'b', name: 'Bandit', kind: 'npc' } })).toMatchObject({ id: 'b' });
    expect(npcToPlay({ phase: 'active', current: { id: 'h', name: 'Hero', kind: 'player' } })).toBeNull();
  });
});
