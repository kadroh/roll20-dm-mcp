// Agent mode for the play loop (DM_MODE=agent): pure helpers, so dm-loop.mjs only routes.
// The agent (dm-agent.mjs) resolves each player message with the roll20-dm tools. When it needs a
// player's roll it returns awaitingRoll; the player's next roll is then sent back WITH the original
// action, so the agent resolves the action rather than a bare number.

import { existsSync, readFileSync } from 'node:fs';
import { COMBAT_FILE, idleCombat, npcToPlay } from './agent-combat.mjs';

// The fight state the agent's tools keep (record_initiative, begin_combat, end_turn, end_combat).
export const readCombatState = (path = COMBAT_FILE) => existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : idleCombat();
export { npcToPlay };

// The operator turn that has the agent play one NPC's turn.
export function npcTurnFor(npc, { combat, history = [], campaignMemory = [] } = {}) {
  return { operator: `It is ${npc.name}'s turn (token ${npc.id}). Play its whole turn, then call end_turn with expectedCurrent "${npc.id}".`,
    combat, recentPublicHistory: history.slice(-12), campaignMemory };
}

// Opening a new story (agent mode), so the DM speaks first instead of waiting in silence:
//   'map'     the story is empty: start a scene change to the adventure's opening scene. It runs
//             through the normal group-transition path, which designs a new map, publishes it and
//             moves only the party's tokens onto it, so nothing from an older story stays on screen.
//   'welcome' that scene change finished: the DM welcomes the party and asks setup questions.
//   null      nothing to do (already opened, party not confirmed, or the scene change is under way).
export const OPENING_TRANSITION = Object.freeze({ kind: 'scene_change',
  destination: 'The opening scene of the new adventure', reason: 'A new adventure begins.' });

// The opening scene's place, from the brief's "## Opening scene: <place>" heading. It becomes the
// scene change's destination, and so the new map's (and page's) name.
export function openingDestination(brief) {
  const place = String(brief ?? '').match(/^##\s*Opening scene:\s*(.+?)\s*$/mi)?.[1];
  return place ? place.slice(0, 100) : OPENING_TRANSITION.destination;
}

export function openingStep(memory, group, session) {
  if (memory?.opened || !group?.confirmed || !(group?.members?.length > 0)) return null;
  if (!memory.openingScene) return (memory.history?.length ?? 0) === 0 && !group.pending ? 'map' : null;
  const done = session?.lastGroupTransition;
  return done?.id === memory.openingScene && done?.kind === OPENING_TRANSITION.kind ? 'welcome' : null;
}

// Starts the opening scene change, already agreed: confirming the party for a new adventure is the
// group's agreement to begin it. Returns the transition id to remember as memory.openingScene.
export function startOpening(group, destination = OPENING_TRANSITION.destination) {
  const pending = { id: String(group.nextId++), ...OPENING_TRANSITION, destination, requester: group.members[0].id, votes: {}, revision: 1 };
  for (const member of group.members) pending.votes[member.id] = 'ready';
  group.pending = pending;
  return pending.id;
}

// The operator turn that welcomes the party once they stand in the opening scene. players: the
// readiness gate's players ({ name: the player's name, characterName }).
export function openingTurn(players, { combat, history = [] } = {}) {
  const party = players.map(p => p.characterName ?? p.name ?? 'a player').join(', ');
  return {
    operator: `A new adventure has just begun: the party has arrived in its opening scene, described in recentPublicHistory. `
      + `The party: ${party}; nobody else is playing. Welcome them by their characters' names, ask one or two quick setup `
      + 'questions (for example what brought them here, or what they want from tonight), point them at what is in front of '
      + 'them in the adventure brief, and end by asking what they do. Do not repeat the whole scene description. Do not roll, '
      + 'move tokens, reveal anyone or start a fight. Keep it under 150 words.',
    combat, recentPublicHistory: history.slice(-12), campaignMemory: [],
  };
}

// After an NPC turn: why the loop must stop for a person, or null to carry on.
export function npcTurnProblem(npc, after) {
  if (after.phase === 'uncertain') return 'A turn change was uncertain. Check the turn order before resuming.';
  if (after.phase === 'active' && after.current?.id === npc.id) return `${npc.name}'s turn did not end. Check the turn order before resuming.`;
  return null;
}
export const MAX_NPC_TURNS_IN_A_ROW = 12;

export const agentMode = (env = process.env) => String(env.DM_MODE ?? '').trim().toLowerCase() === 'agent';

const decode = text => String(text).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const field = (html, cls) => decode(html.match(new RegExp(`class="${cls}[^"]*"[^>]*>([^<]{1,80})<`))?.[1] ?? '').trim();

// A 2024-sheet roll card (advancedroll) as one line for the agent, or null when it isn't a public
// sheet roll. Its text is player-influenced (weapon names), so it is passed as data, never as rules.
export function summarizeSheetCard(card) {
  if (card?.type !== 'advancedroll' || card.secret || card.whisper || card.whisperto || card.target || card.target_name || card.secrecy === 'private') return null;
  const html = String(card.content ?? '');
  const totals = [...html.matchAll(/data-result="([+-]?\d+)"/g)].map(m => Number(m[1])).slice(0, 6);
  if (!totals.length) return null;
  const who = field(html, 'meta__character-name');
  const title = field(html, 'header__title') || 'sheet roll';
  const kind = /result--[Cc]ritical|header__title--critical/.test(html) ? 'critical' : /result--[Ff]umble/.test(html) ? 'fumble' : 'normal';
  const naturals = [...html.matchAll(/data-rollname="Base"[^>]*>(\d{1,2})</g)].map(m => Number(m[1])).slice(0, 3);
  return `${who ? who + ' ' : ''}rolled ${title} from the sheet: total ${totals.join(' / ')}`
    + (naturals.length ? ` (natural d20: ${naturals.join(', ')})` : '') + (kind !== 'normal' ? ` [${kind}]` : '');
}

// The JSON one agent turn receives. awaiting: what the agent asked this player to roll, if anything.
export function buildAgentTurn(message, { awaiting = null, character = null, history = [], campaignMemory = [], combat = undefined } = {}) {
  const base = { player: message.who, character: character ?? message.who, recentPublicHistory: history.slice(-12), campaignMemory, ...(combat ? { combat } : {}) };
  if (message.roll && awaiting) {
    return { ...base, message: awaiting.action, roll: message.content, rollRequested: awaiting.roll };
  }
  if (message.roll) return { ...base, message: `(rolled with no roll requested) ${message.content}`, roll: message.content };
  return { ...base, message: message.content, ...(message.partyRound ? { partyRound: message.partyRound } : {}) };
}

// What to remember after a reply: the pending roll request for that player, or none.
export function nextAwaiting(turn, reply) {
  if (!reply?.awaitingRoll) return null;
  return { action: turn.message, roll: String(reply.awaitingRoll.roll).slice(0, 200), reason: String(reply.awaitingRoll.reason ?? '').slice(0, 300) };
}

// The plain line added under narration when the DM waits on a roll, so a player who missed an
// in-story hint ("read her face...") still knows to roll. The target number stays hidden: a DC
// the model wrote into the roll name is removed.
export function rollPromptLine(character, awaiting) {
  if (!awaiting?.roll) return '';
  const roll = String(awaiting.roll).replace(/[,;(]?\s*\bDC\s*\d+\s*\)?/gi, '').replace(/\s{2,}/g, ' ').trim().slice(0, 120);
  if (!roll) return '';
  const who = String(character ?? '').trim().slice(0, 100);
  return `**Roll: ${who ? who + ', ' : ''}${roll}.** Roll it from your character sheet.`;
}

// ---- Model-call allowances (agent mode) -------------------------------------------------------
// NPC turns (and reaction resumes) have their own allowance, so a big fight never starves the
// players; player messages are limited per party and per player, so five initiative rolls at once
// don't stall the table. A refusal means "wait", not "pause": the caller retries shortly.
export const AGENT_LIMITS = Object.freeze({ npcPerMinute: 15, playersPerMinute: 12, perPlayerPerMinute: 4 });
export function allowAgentCall(budget, { kind, playerId = '' }, now = Date.now(), limits = AGENT_LIMITS) {
  const recent = list => { while (list.length && list[0] <= now - 60000) list.shift(); return list; };
  budget.npc ??= []; budget.players ??= []; budget.byPlayer ??= {};
  if (kind === 'npc') {
    if (recent(budget.npc).length >= limits.npcPerMinute) return false;
    budget.npc.push(now); return true;
  }
  const mine = recent(budget.byPlayer[playerId] ??= []);
  if (recent(budget.players).length >= limits.playersPerMinute || mine.length >= limits.perPlayerPerMinute) return false;
  budget.players.push(now); mine.push(now); return true;
}

// ---- Reactions during NPC turns ---------------------------------------------------------------
// The agent stops an NPC turn at the moment a player could react (an opportunity attack, Shield...)
// and returns reactionWindow. The loop asks those players, takes the first message from each as the
// answer (a roll or "no"), and resumes the same NPC turn once all answered or the time is up.
export const MAX_REACTION_WINDOWS = 3;
export const reactionSeconds = (env = process.env) => {
  const n = Number(env.DM_REACTION_SECONDS ?? 60);
  return Number.isInteger(n) && n >= 10 && n <= 600 ? n : 60;
};

// players: [{ characterName, playerId }] of the confirmed party. A name with no player can't answer.
export function openReaction(npc, window, players, { now = Date.now(), seconds = 60, previous = null } = {}) {
  const names = [...new Set((window.players ?? []).map(n => String(n).trim().slice(0, 100)).filter(Boolean))].slice(0, 6);
  if (!names.length) throw new Error('A reaction window must name at least one player character');
  const asked = names.map(name => ({ name, playerId: players.find(p => p.characterName?.trim().toLowerCase() === name.toLowerCase())?.playerId ?? null }));
  return { npc: { id: npc.id, name: npc.name, kind: 'npc' }, trigger: String(window.trigger ?? '').slice(0, 300),
    resumeNote: String(window.resumeNote ?? '').slice(0, 600), asked, answers: {},
    openedAt: now, deadline: now + seconds * 1000, count: (previous?.count ?? 0) + 1 };
}

// True when the message answered the open window (and is recorded), false when it isn't an answer.
export function recordReactionAnswer(pending, message) {
  const who = pending?.asked.find(a => a.playerId && a.playerId === message.playerid);
  if (!who || pending.answers[who.name] !== undefined) return false;
  pending.answers[who.name] = `${message.roll ? '(roll) ' : ''}${String(message.content).slice(0, 500)}`;
  return true;
}

export const reactionDue = (pending, now = Date.now()) => Boolean(pending)
  && (now >= pending.deadline || pending.asked.every(a => !a.playerId || pending.answers[a.name] !== undefined));

export const reactionPrompt = pending =>
  `Reaction: ${pending.asked.filter(a => a.playerId).map(a => a.name).join(', ')}, answer with your roll or say "no" within ${Math.round((pending.deadline - pending.openedAt) / 1000)} seconds.`;

export function reactionResumeTurn(pending, { combat, history = [], campaignMemory = [] } = {}) {
  const reactionAnswers = Object.fromEntries(pending.asked.map(a => [a.name, pending.answers[a.name]
    ?? (a.playerId ? 'no answer in time: no reaction' : 'not a player at this table: no reaction')]));
  return {
    operator: `Resume ${pending.npc.name}'s turn (token ${pending.npc.id}). You paused it for reactions at: ${pending.trigger}. `
      + `Your note on the rest of the turn: ${pending.resumeNote}. Resolve the reactions in reactionAnswers first (a roll there is `
      + `the player's own; "no" or no answer means no reaction), then finish the turn and call end_turn with expectedCurrent "${pending.npc.id}".`,
    reactionAnswers, combat, recentPublicHistory: history.slice(-12), campaignMemory,
  };
}
