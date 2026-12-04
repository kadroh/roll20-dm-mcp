import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, existsSync, readdirSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadAdventure, adventureSection, ADVENTURE_MAX_CHARS } from '../scripts/adventure.mjs';
import { archiveStory } from '../scripts/new-adventure.mjs';
import { agentInstructions } from '../scripts/dm-agent.mjs';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'adventure-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); delete process.env.DM_ADVENTURE; });

describe('adventure brief', () => {
  it('is off unless DM_ADVENTURE names a file', () => {
    expect(loadAdventure(undefined)).toBeNull();
    expect(loadAdventure('  ')).toBeNull();
    expect(adventureSection(null)).toBe('');
  });

  it('wraps the brief as GM-only, with the rule about secrets', () => {
    const file = join(dir, 'a.md');
    writeFileSync(file, '# Tiny\n\nThe smith is tied up.\n');
    const section = adventureSection(loadAdventure(file));
    expect(section).toMatch(/Adventure brief \(GM only\)/);
    expect(section).toMatch(/never reveal one before the players discover it/);
    expect(section).toContain('The smith is tied up.');
  });

  it('refuses an empty or oversized brief', () => {
    const empty = join(dir, 'empty.md'); writeFileSync(empty, '  \n');
    expect(() => loadAdventure(empty)).toThrow(/empty/);
    const big = join(dir, 'big.md'); writeFileSync(big, 'x'.repeat(ADVENTURE_MAX_CHARS + 1));
    expect(() => loadAdventure(big)).toThrow(/shorten/);
  });

  it('reaches the agent DM rules when set, and leaves them alone when not', () => {
    const plain = agentInstructions();
    expect(plain).not.toMatch(/Adventure brief/);
    process.env.DM_ADVENTURE = 'adventures/the-cold-forge.md';
    const withBrief = agentInstructions();
    expect(withBrief.startsWith(plain)).toBe(true);
    expect(withBrief).toMatch(/The Cold Forge/);
  });

  it('ships a brief within the size limit', () => {
    expect(loadAdventure('adventures/the-cold-forge.md')!.length).toBeLessThanOrEqual(ADVENTURE_MAX_CHARS);
  });
});

describe('new-adventure archive', () => {
  const now = new Date('2026-12-04T10:00:00Z');

  it('moves the story files into a timestamped archive and keeps the rest', () => {
    writeFileSync(join(dir, 'memory.json'), '{"history":[1]}');
    writeFileSync(join(dir, 'agent-combat.json'), '{"phase":"none"}');
    writeFileSync(join(dir, 'character-bindings.json'), '[]');
    const { folder, moved } = archiveStory(dir, { now });
    expect(moved).toEqual(['memory.json', 'agent-combat.json']);
    expect(existsSync(join(dir, 'memory.json'))).toBe(false);
    expect(existsSync(join(dir, 'character-bindings.json'))).toBe(true);
    expect(readFileSync(join(folder, 'memory.json'), 'utf8')).toBe('{"history":[1]}');
  });

  it('changes nothing on a dry run', () => {
    writeFileSync(join(dir, 'memory.json'), '{}');
    expect(archiveStory(dir, { dryRun: true, now }).moved).toEqual(['memory.json']);
    expect(existsSync(join(dir, 'memory.json'))).toBe(true);
    expect(existsSync(join(dir, 'archive'))).toBe(false);
  });

  it('refuses while a DM loop holds the lock', () => {
    writeFileSync(join(dir, 'memory.json'), '{}');
    writeFileSync(join(dir, 'running.lock'), '');
    expect(() => archiveStory(dir, { now })).toThrow(/DM loop is running/);
    expect(existsSync(join(dir, 'memory.json'))).toBe(true);
  });

  it('refuses during a fight', () => {
    writeFileSync(join(dir, 'agent-combat.json'), '{"phase":"active"}');
    expect(() => archiveStory(dir, { now })).toThrow(/fight is in progress/);
    expect(readdirSync(dir)).toEqual(['agent-combat.json']);
  });

  it('keeps the confirmed party and the handled chat, and nothing of the story', () => {
    writeFileSync(join(dir, 'memory.json'), JSON.stringify({ history: [{ role: 'dm', content: 'old' }], seen: ['k1'], opened: true,
      campaign: { version: 1, records: [{ id: 'old' }] },
      session: { group: { members: [{ id: 'p1', name: 'PFL' }], confirmed: true, nextId: 4, pending: { id: '3' } }, knownPlayers: [['p1', 'Test Hero']] } }));
    const { party } = archiveStory(dir, { now });
    expect(party).toEqual(['PFL']);
    const fresh = JSON.parse(readFileSync(join(dir, 'memory.json'), 'utf8'));
    expect(fresh).toEqual({ history: [], seen: ['k1'], session: { inbox: [], inFlight: null, pauseReason: null, partyRound: null,
      group: { members: [{ id: 'p1', name: 'PFL' }], confirmed: true, nextId: 1, pending: null }, knownPlayers: [['p1', 'Test Hero']] } });
  });

  it('forgets the party with keepParty false', () => {
    writeFileSync(join(dir, 'memory.json'), JSON.stringify({ history: [], session: { group: { members: [{ id: 'p1', name: 'PFL' }], confirmed: true } } }));
    expect(archiveStory(dir, { now, keepParty: false }).party).toEqual([]);
    expect(existsSync(join(dir, 'memory.json'))).toBe(false);
  });
});
