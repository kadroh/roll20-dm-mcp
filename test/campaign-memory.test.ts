import { describe, it, expect } from 'vitest';
import { applyMemoryUpdates, publicCampaignMemory } from '../scripts/campaign-memory.mjs';
const message = { key: 'event-1', playerid: 'alice', content: 'I think Marta is lying.' };
const narration = 'Marta owns the Drowsy Lantern. Tobin is missing.';
const update = { id: 'marta', kind: 'npc', text: 'Marta owns the Drowsy Lantern.', source: 'narration' };
describe('durable public campaign memory', () => {
  it('persists source-backed records independently of recent chat', () => {
    const first = applyMemoryUpdates(undefined, [update], message, narration);
    const restored = JSON.parse(JSON.stringify({ campaign: first, history: [] }));
    expect(publicCampaignMemory(restored.campaign)[0]).toMatchObject(update);
    expect(restored.campaign.records[0].eventKey).toBe('event-1');
  });
  it('rejects unsupported facts without altering existing memory', () => {
    const first = applyMemoryUpdates(undefined, [update], message, narration);
    expect(() => applyMemoryUpdates(first, [{ ...update, text: 'Marta is a dragon.' }], message, narration)).toThrow('source evidence');
    expect(first.records[0].text).toBe(update.text);
  });
  it('keeps player claims marked and prevents them overwriting world records', () => {
    const first = applyMemoryUpdates(undefined, [update], message, narration);
    const claim = { ...update, id: 'marta-suspicion', text: message.content, source: 'player' };
    expect(publicCampaignMemory(applyMemoryUpdates(first, [claim], message, narration))[1].source).toBe('player');
    expect(() => applyMemoryUpdates(first, [{ ...claim, id: 'marta' }], message, narration)).toThrow('cannot overwrite');
  });
  it('excludes GM notes from narration context and prevents public overwrites', () => {
    const secret = { version: 1, records: [{ ...update, text: 'Private twist', visibility: 'gm' }] };
    expect(publicCampaignMemory(secret)).toEqual([]);
    expect(() => applyMemoryUpdates(secret, [update], message, narration)).toThrow('GM records');
  });
  it('updates stable IDs without duplicating records', () => {
    const first = applyMemoryUpdates(undefined, [update], message, narration);
    const next = applyMemoryUpdates(first, [{ ...update, text: 'Marta has left.' }], message, 'Marta has left.');
    expect(next.records).toHaveLength(1);
    expect(first.records[0].text).toBe(update.text);
  });
  it('does not silently discard old records at capacity', () => {
    const full = { version: 1, records: Array.from({ length: 100 }, (_, i) => ({ ...update, id: `npc-${i}`, visibility: 'public' })) };
    expect(() => applyMemoryUpdates(full, [update], message, narration)).toThrow('full');
  });
});
