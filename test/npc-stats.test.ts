import { describe, it, expect } from 'vitest';
import { normalizeStatBlock, profileStatBlock } from '../scripts/npc-stats.mjs';

const bandit = { name: 'Bandit', source: '2024 SRD Bandit', hp: 11, ac: 12, speed: 30, initiative: 1,
  attacks: [{ name: 'Scimitar', bonus: 3, damage: '1d6 + 1', type: 'slashing' }, { name: 'Light Crossbow', bonus: 3, damage: '1d8+1', type: 'piercing', range: 80, longRange: 320 }] };

describe('NPC stat blocks', () => {
  it('keeps a valid block and tidies it', () => {
    const block = normalizeStatBlock({ ...bandit, junk: 'dropped' });
    expect(block).not.toHaveProperty('junk');
    expect(block.attacks[0]).toEqual({ name: 'Scimitar', bonus: 3, damage: '1d6+1', type: 'slashing', reach: 5 });
    expect(block.attacks[1]).toMatchObject({ range: 80, longRange: 320 });
    expect(block.attacks[1]).not.toHaveProperty('reach');
  });
  it('refuses impossible or malformed numbers', () => {
    expect(() => normalizeStatBlock({ ...bandit, hp: 0 })).toThrow(/hp/);
    expect(() => normalizeStatBlock({ ...bandit, ac: 12.5 })).toThrow(/ac/);
    expect(() => normalizeStatBlock({ ...bandit, attacks: [{ name: 'X', bonus: 3, damage: 'lots' }] })).toThrow(/damage/);
    expect(() => normalizeStatBlock({ ...bandit, saves: { luck: 2 } })).toThrow(/save/);
    expect(() => normalizeStatBlock({ ...bandit, name: '' })).toThrow(/name/);
  });
  it('turns the map builder profiles into blocks', () => {
    expect(profileStatBlock('guard')).toMatchObject({ name: 'Guard', hp: 16, ac: 15, saves: { dex: 0 }, attacks: [{ reach: 5, damage: '1d8+2' }] });
    const archer = profileStatBlock('archer');
    expect(archer.attacks).toHaveLength(2);
    expect(archer.attacks[0]).toMatchObject({ range: 80, longRange: 320, damage: '1d6+3' });
    expect(profileStatBlock('dragon')).toBeNull();
    expect(profileStatBlock('__proto__')).toBeNull();
  });
});

describe('attack text', () => {
  it('ignores spaces in damage and needs a real damage type', () => {
    expect(normalizeStatBlock({ ...bandit, attacks: [{ name: 'Scimitar', bonus: 3, damage: '1d6 + 1', type: 'Slashing' }] }).attacks[0])
      .toMatchObject({ damage: '1d6+1', type: 'slashing' });
    expect(() => normalizeStatBlock({ ...bandit, attacks: [{ name: 'Scimitar', bonus: 3, damage: '1d6+1', type: 'melee' }] })).toThrow(/damage type/);
    expect(() => normalizeStatBlock({ ...bandit, attacks: [{ name: 'Scimitar', bonus: 3, damage: '1d6+1 slashing', type: 'slashing' }] })).toThrow(/dice only|12 characters/);
  });
});
