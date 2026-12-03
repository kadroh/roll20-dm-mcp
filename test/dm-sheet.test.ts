import { describe, it, expect } from 'vitest';
import { composeCheck, readPlayerSkills } from '../scripts/dm-sheet.mjs';

describe('sheet-aware checks', () => {
  it('uses an explicit binding to disambiguate characters without granting ownership', async () => {
    const client = { callTool: async ({ name, arguments: args }) => ({ content: [{ type: 'text', text: JSON.stringify(name === 'list_characters'
      ? { characters: [{ id: 'first', controlledby: 'alice' }, { id: 'second', controlledby: 'alice' }, { id: 'other', controlledby: 'bob' }] }
      : { sheet: { sheetName: 'dnd2024byroll20' }, values: { insight_bonus: args.charSheetId === 'second' ? 4 : 1 } }) }] }) };
    expect((await readPlayerSkills(client, 'alice')).available).toBe(false);
    expect((await readPlayerSkills(client, 'alice', { campaignId: '22248465', playerId: 'alice', characterId: 'second' })).bonuses.insight).toBe(4);
    expect((await readPlayerSkills(client, 'alice', { campaignId: '22248465', playerId: 'alice', characterId: 'other' })).available).toBe(false);
  });
  it.each([-1, 0, 3])('constructs a roll with bonus %s once', bonus => {
    const output = composeCheck({ narration: 'Study the clue.', check: 'investigation' }, { available: true, characterName: 'Hero', bonuses: { investigation: bonus } });
    expect(output).toContain(`/roll 1d20${bonus >= 0 ? '+' : ''}${bonus}`);
  });
  it('does not invent an unavailable modifier', () => {
    expect(composeCheck({ narration: 'Study it.', check: 'investigation' }, { available: false })).not.toContain('/roll');
  });
  it('rejects model-authored dice commands', () => {
    expect(() => composeCheck({ narration: '/roll 1d20+99', check: null }, {})).toThrow();
  });
  it('does not select somebody else’s or ambiguous character', async () => {
    const client = { callTool: async () => ({ content: [{ type: 'text', text: JSON.stringify({ characters: [{ id: 'other', controlledby: 'other' }, { id: 'shared', controlledby: 'all' }] }) }] }) };
    expect((await readPlayerSkills(client, 'player')).available).toBe(false);
  });
  it('reads total bonuses without adding proficiency a second time', async () => {
    const client = { callTool: async ({ name }) => ({ content: [{ type: 'text', text: JSON.stringify(name === 'list_characters'
      ? { characters: [{ id: 'hero', name: 'Hero', controlledby: 'player' }] }
      : { sheet: { sheetName: 'dnd2024byroll20' }, values: { perception_bonus: 3, investigation_bonus: -1, stealth_bonus: null }, failed: [] }) }] }) };
    const sheet = await readPlayerSkills(client, 'player');
    expect(sheet.bonuses.perception).toBe(3);
    expect(sheet.bonuses.investigation).toBe(-1);
    expect(sheet.bonuses.stealth).toBeUndefined();
  });
});
