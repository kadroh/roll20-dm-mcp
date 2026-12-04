import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { agentMode, summarizeSheetCard, buildAgentTurn, nextAwaiting, rollPromptLine, openingStep, startOpening, openingDestination, openingTurn, OPENING_TRANSITION } from '../scripts/dm-agent-loop.mjs';
import { approvedTransition } from '../scripts/group-consent.mjs';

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
    // Every agent run (the opening, NPC turns and player turns) is preceded by its own 'agent-acting' mark.
    const runs = [...loop.matchAll(/await runAgentTurn\(/g)].map(m => m.index!);
    expect(runs.length).toBe(3);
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

import { allowAgentCall, openReaction, recordReactionAnswer, reactionDue, reactionResumeTurn, reactionPrompt } from '../scripts/dm-agent-loop.mjs';
describe('model-call allowances', () => {
  it('gives NPC turns their own allowance, apart from players', () => {
    const budget: any = {};
    for (let i = 0; i < 15; i++) expect(allowAgentCall(budget, { kind: 'npc' }, 1000)).toBe(true);
    expect(allowAgentCall(budget, { kind: 'npc' }, 1000)).toBe(false);
    expect(allowAgentCall(budget, { kind: 'player', playerId: 'a' }, 1000)).toBe(true);
    expect(allowAgentCall(budget, { kind: 'npc' }, 61001)).toBe(true); // a minute later
  });
  it('limits each player and the party, and a refusal costs nothing', () => {
    const budget: any = {};
    for (let i = 0; i < 4; i++) expect(allowAgentCall(budget, { kind: 'player', playerId: 'a' }, 0)).toBe(true);
    expect(allowAgentCall(budget, { kind: 'player', playerId: 'a' }, 0)).toBe(false);
    expect(budget.players).toHaveLength(4);
    for (const p of ['b', 'b', 'b', 'b', 'c', 'c', 'c', 'c']) expect(allowAgentCall(budget, { kind: 'player', playerId: p }, 0)).toBe(true);
    expect(allowAgentCall(budget, { kind: 'player', playerId: 'd' }, 0)).toBe(false); // party of 12 used
  });
});

describe('reaction windows', () => {
  const npc = { id: 'b1', name: 'Bandit', kind: 'npc' };
  const party = [{ characterName: 'Kekha', playerId: 'p1' }, { characterName: 'Test Hero', playerId: 'p2' }];
  const open = (players: string[], now = 0) => openReaction(npc, { players, trigger: 'the bandit leaves Kekha\'s reach', resumeNote: 'then moves to (3,4) and attacks Test Hero' }, party, { now, seconds: 60 });
  it('maps names to players and waits for each answer', () => {
    const w = open(['kekha', 'Test Hero']);
    expect(w.asked).toEqual([{ name: 'kekha', playerId: 'p1' }, { name: 'Test Hero', playerId: 'p2' }]);
    expect(reactionDue(w, 1000)).toBe(false);
    expect(recordReactionAnswer(w, { playerid: 'p3', content: 'hi' })).toBe(false);
    expect(recordReactionAnswer(w, { playerid: 'p1', content: 'attack 15', roll: true })).toBe(true);
    expect(recordReactionAnswer(w, { playerid: 'p1', content: 'again' })).toBe(false); // first answer counts
    expect(reactionDue(w, 1000)).toBe(false);
    recordReactionAnswer(w, { playerid: 'p2', content: 'no' });
    expect(reactionDue(w, 1000)).toBe(true);
    expect(w.answers).toEqual({ kekha: '(roll) attack 15', 'Test Hero': 'no' });
  });
  it('resumes when time is up, counting silence as no reaction', () => {
    const w = open(['Kekha', 'Stranger']);
    expect(reactionDue(w, 59999)).toBe(false);
    expect(reactionDue(w, 60000)).toBe(true);
    const turn = reactionResumeTurn(w, { combat: { phase: 'active' } });
    expect(turn.reactionAnswers).toEqual({ Kekha: 'no answer in time: no reaction', Stranger: 'not a player at this table: no reaction' });
    expect(turn.operator).toContain('expectedCurrent "b1"');
    expect(turn.operator).toContain('then moves to (3,4)');
    expect(reactionPrompt(w)).toBe('Reaction: Kekha, answer with your roll or say "no" within 60 seconds.');
  });
  it('is due at once when nobody named can answer, and counts repeat windows', () => {
    const w = open(['Stranger']);
    expect(reactionDue(w, 0)).toBe(true);
    expect(openReaction(npc, { players: ['Kekha'], trigger: 't', resumeNote: 'r' }, party, { previous: w }).count).toBe(2);
    expect(() => open([])).toThrow(/at least one/);
  });
  it('is wired into the loop: answers captured on arrival, waiting stops other work', () => {
    const loop = readFileSync('scripts/dm-loop.mjs', 'utf8');
    expect(loop.indexOf('recordReactionAnswer(session.agentReaction, message)')).toBeLessThan(loop.indexOf('const vote = groupVote(group, message)'));
    expect(loop).toContain('while (!paused && hasWork() && !stopped)');
    expect(loop).toContain('if (!paused && !stopped && hasWork()) kickDrain();');
    expect(loop).toMatch(/const agentNpcDue = \(\) => AGENT && !session\.agentReaction/);
  });
});

describe('opening a new adventure', () => {
  const party = () => ({ confirmed: true, members: [{ id: 'p1', name: 'PFL' }], nextId: 1, pending: null as any });

  it('starts with a scene change to a fresh map, already agreed by the confirmed party', () => {
    const group = party();
    const memory: any = { history: [] };
    expect(openingStep(memory, group, {})).toBe('map');
    memory.openingScene = startOpening(group);
    expect(group.pending).toMatchObject({ id: '1', kind: 'scene_change', destination: OPENING_TRANSITION.destination, votes: { p1: 'ready' } });
    expect(approvedTransition(group, { pending: {} })).toMatchObject({ id: '1', destination: OPENING_TRANSITION.destination });
    // While the map is being drawn and the party moved, nothing else is due.
    expect(openingStep(memory, group, {})).toBeNull();
  });

  it('welcomes the party once that scene change has finished, and only once', () => {
    const group = party();
    const memory: any = { history: [{ role: 'dm', content: 'You arrive at Alder Mill.' }], openingScene: '1' };
    const session = { lastGroupTransition: { id: '1', kind: 'scene_change', destination: 'Alder Mill' } };
    expect(openingStep(memory, group, session)).toBe('welcome');
    memory.opened = true;
    expect(openingStep(memory, group, session)).toBeNull();
  });

  it('does nothing for a story already under way, or before the party is confirmed', () => {
    expect(openingStep({ history: [{ role: 'player' }] }, party(), {})).toBeNull();
    expect(openingStep({ history: [] }, { ...party(), confirmed: false }, {})).toBeNull();
    expect(openingStep({ history: [] }, { ...party(), members: [] }, {})).toBeNull();
    expect(openingStep({ history: [], opened: true }, party(), {})).toBeNull();
  });

  it('names the opening scene after the place in the brief', () => {
    expect(openingDestination('# X\n\n## Opening scene: Alder Mill, in the hamlet of Millbrook\n\ntext')).toBe('Alder Mill, in the hamlet of Millbrook');
    expect(openingDestination(null)).toBe(OPENING_TRANSITION.destination);
    expect(openingDestination(readFileSync('adventures/the-cold-forge.md', 'utf8'))).toBe('Alder Mill, in the hamlet of Millbrook');
    const group = party();
    startOpening(group, 'Alder Mill');
    expect(group.pending.destination).toBe('Alder Mill');
  });

  it('names only the party and keeps the welcome hands-off', () => {
    const turn = openingTurn([{ name: 'PFL', characterName: 'Test Hero' }], { history: [{ role: 'dm', content: 'You arrive.' }] });
    expect(turn.operator).toMatch(/The party: Test Hero; nobody else is playing/);
    expect(turn.operator).toMatch(/setup/);
    expect(turn.operator).toMatch(/Do not roll, move tokens, reveal anyone or start a fight/);
    expect(turn.recentPublicHistory).toEqual([{ role: 'dm', content: 'You arrive.' }]);
  });
});

describe('the plain roll line under narration', () => {
  it('names the character and the roll', () => {
    expect(rollPromptLine('Test Hero', { roll: 'Wisdom (Insight) check' })).toBe('**Roll: Test Hero, Wisdom (Insight) check.** Roll it from your character sheet.');
  });
  it('never shows the DC, however the model wrote it', () => {
    for (const roll of ['Wisdom (Insight) check DC 12', 'Insight (DC 12)', 'Perception check, DC14', 'dc 13 Persuasion']) {
      expect(rollPromptLine('Test Hero', { roll })).not.toMatch(/DC|\d/i);
    }
  });
  it('adds nothing when no roll is awaited', () => {
    expect(rollPromptLine('Test Hero', null)).toBe('');
    expect(rollPromptLine('Test Hero', { roll: 'DC 12' })).toBe('');
  });
});
