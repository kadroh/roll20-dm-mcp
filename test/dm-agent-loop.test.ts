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
    // Every agent run (player turns and NPC turns) is preceded by its own 'agent-acting' mark.
    const runs = [...loop.matchAll(/await runAgentTurn\(/g)].map(m => m.index!);
    expect(runs.length).toBe(2);
    let previous = 0;
    for (const run of runs) {
      expect(loop.lastIndexOf("'agent-acting'", run)).toBeGreaterThan(previous);
      previous = run;
    }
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

import { npcTurnFor, npcTurnProblem, readCombatState } from '../scripts/dm-agent-loop.mjs';
describe('NPC turns in the loop', () => {
  const npc = { id: 'b1', name: 'Bandit', kind: 'npc' };
  it('tells the agent whose turn it is and how to end it', () => {
    const turn = npcTurnFor(npc, { combat: { phase: 'active' } });
    expect(turn.operator).toContain('Bandit');
    expect(turn.operator).toContain('expectedCurrent "b1"');
  });
  it('stops for a person when the turn did not pass or a change was uncertain', () => {
    expect(npcTurnProblem(npc, { phase: 'active', current: npc })).toMatch(/did not end/);
    expect(npcTurnProblem(npc, { phase: 'uncertain' })).toMatch(/uncertain/);
    expect(npcTurnProblem(npc, { phase: 'active', current: { id: 'h', kind: 'player' } })).toBeNull();
    expect(npcTurnProblem(npc, { phase: 'none' })).toBeNull(); // the fight ended on its turn
  });
  it('treats a missing combat file as no fight', () => {
    expect(readCombatState('data/dm-poc/does-not-exist.json')).toMatchObject({ phase: 'none' });
  });
  it('plays NPC turns before queued player messages, and stops on an uncertain change', () => {
    const loop = readFileSync('scripts/dm-loop.mjs', 'utf8');
    expect(loop.indexOf('if (agentNpcDue()) {')).toBeLessThan(loop.indexOf('if (!queue.length) {'));
    expect(loop).toContain("if (problem) { pause(problem); break; }");
    expect(loop).toContain("if (readCombatState().phase === 'uncertain')");
  });
});
