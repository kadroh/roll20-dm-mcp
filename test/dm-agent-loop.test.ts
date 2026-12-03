import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { agentMode, summarizeSheetCard, buildAgentTurn, nextAwaiting } from '../scripts/dm-agent-loop.mjs';

const card = (inner: string, extra: Record<string, unknown> = {}) => ({ type: 'advancedroll', playerid: 'p1',
  content: `<rolltemplate class="dnd-2024--roll"><div class="meta__character-name">Test Hero</div>${inner}</rolltemplate>`, ...extra });

describe('agent mode switch', () => {
  it('is on only for DM_MODE=agent', () => {
    expect(agentMode({ DM_MODE: 'agent' })).toBe(true);
    expect(agentMode({ DM_MODE: ' Agent ' })).toBe(true);
    expect(agentMode({})).toBe(false);
    expect(agentMode({ DM_MODE: 'classic' })).toBe(false);
  });
});

describe('sheet roll cards', () => {
  it('summarises an attack card with its total and natural d20', () => {
    const text = summarizeSheetCard(card('<div class="header__title">Longsword</div><div class="result--Normal"><span data-result="16"></span><span data-rollname="Base" data-rollid="Base">13</span></div>'));
    expect(text).toBe('Test Hero rolled Longsword from the sheet: total 16 (natural d20: 13)');
  });
  it('marks a critical', () => {
    expect(summarizeSheetCard(card('<div class="header__title">Longsword</div><div class="result--Critical"><span data-result="25"></span></div>'))).toMatch(/\[critical\]$/);
  });
  it('ignores private, whispered or empty cards', () => {
    const inner = '<div class="header__title">Stealth</div><span data-result="9"></span>';
    expect(summarizeSheetCard(card(inner, { secrecy: 'private' }))).toBeNull();
    expect(summarizeSheetCard(card(inner, { whisper: true }))).toBeNull();
    expect(summarizeSheetCard(card('<div class="header__title">Notes</div>'))).toBeNull();
    expect(summarizeSheetCard({ type: 'general', content: 'I rolled 20' })).toBeNull();
  });
  it('keeps markup out of the summary', () => {
    expect(summarizeSheetCard(card('<div class="header__title">Axe &lt;b&gt;</div><span data-result="3"></span>'))).toBe('Test Hero rolled Axe <b> from the sheet: total 3');
  });
});

describe('agent turns', () => {
  const action = { key: 'k1', playerid: 'p1', who: 'Pat', content: 'I attack the bandit' };
  it('sends a plain action with the character name and recent history', () => {
    const turn = buildAgentTurn(action, { character: 'Test Hero', history: Array.from({ length: 20 }, (_, i) => ({ role: 'dm', content: String(i) })) });
    expect(turn).toMatchObject({ player: 'Pat', character: 'Test Hero', message: 'I attack the bandit' });
    expect(turn.recentPublicHistory).toHaveLength(12);
    expect(turn).not.toHaveProperty('roll');
  });
  it('pairs a requested roll with the action that asked for it', () => {
    const turn = buildAgentTurn({ ...action, key: 'k2', content: 'Test Hero rolled Longsword from the sheet: total 16', roll: { card: true } },
      { awaiting: { action: 'I attack the bandit', roll: 'Longsword attack and damage', reason: 'to hit' } });
    expect(turn).toMatchObject({ message: 'I attack the bandit', roll: 'Test Hero rolled Longsword from the sheet: total 16', rollRequested: 'Longsword attack and damage' });
  });
  it('labels an unrequested roll', () => {
    expect(buildAgentTurn({ ...action, content: 'Roll20 dice result: 12', roll: { total: 12 } }).message).toMatch(/no roll requested/);
  });
  it('remembers a roll request until the agent stops asking', () => {
    const turn = { message: 'I attack the bandit' };
    expect(nextAwaiting(turn, { awaitingRoll: { player: 'Test Hero', roll: 'Longsword attack', reason: 'to hit' } })).toEqual({ action: 'I attack the bandit', roll: 'Longsword attack', reason: 'to hit' });
    expect(nextAwaiting(turn, { awaitingRoll: null })).toBeNull();
  });
});

describe('play loop wiring', () => {
  const loop = readFileSync('scripts/dm-loop.mjs', 'utf8');
  it('keeps the typed-command combat engine out of agent mode', () => {
    expect(loop).toContain('if(!AGENT&&incoming&&!incoming.roll&&(session.combatEntry||declaredTarget(incoming.content))){');
  });
  it('marks an agent turn as acting before the agent runs, so an interruption is never replayed', () => {
    const marked = loop.indexOf("session.inFlight.phase = 'agent-acting'"), run = loop.indexOf('await runAgentTurn(turn');
    expect(marked).toBeGreaterThan(0);
    expect(marked).toBeLessThan(run);
  });
  it('leaves group-approved scene changes on the classic path, which prepares the map', () => {
    expect(loop).toContain('if (AGENT && !message.groupApproval) {');
  });
});

import { recoverTurn } from '../scripts/dm-session.mjs';
describe('an interrupted agent turn', () => {
  it('is refused on resume instead of replayed, because tool calls may have landed', () => {
    const session: any = { inbox: [], inFlight: { phase: 'agent-acting', message: { key: 'k' } } };
    expect(() => recoverTurn(session)).toThrow(/no automatic replay/);
    expect(session.inbox).toEqual([]);
  });
});
