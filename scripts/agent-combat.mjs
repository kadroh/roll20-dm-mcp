// Combat turn flow for the agent DM: pure rules behind the roll20-dm-agent tools
// (record_initiative, begin_combat, end_turn, end_combat) and the play loop's NPC turns.
// State lives in COMBAT_FILE; the live turn order stays the authority for whose turn it is.
//   phase 'none'       — no fight.
//   phase 'initiative' — NPCs rolled (roll_initiative), players' own rolls being recorded.
//   phase 'active'     — turns running; `current` is the creature whose turn it is; `firstId` marks a new round.

export const COMBAT_FILE = 'data/dm-poc/agent-combat.json';
export const idleCombat = () => ({ phase: 'none', round: 0, current: null, firstId: null });

const isTokenEntry = entry => entry && entry.id != null && String(entry.id) !== '-1';
export const tokenKind = (token, characters = {}) =>
  token?.controlledby || (token?.represents && characters[token.represents]?.controlledby) ? 'player' : 'npc';

// Entries whose token is still on the board (a killed NPC moves to the map layer and is skipped).
export const inPlay = (entry, tokens) => isTokenEntry(entry) && tokens[entry.id]?.layer === 'objects';

export function describe(entry, tokens, characters) {
  const token = tokens[entry.id];
  return { id: entry.id, name: String(token?.name ?? entry.custom ?? '?').slice(0, 100), kind: tokenKind(token, characters) };
}

// A player's own initiative total, mirrored into the order. NPCs roll with roll_initiative instead.
export function initiativeEntry({ tokenId, token, characters, total, pageId }) {
  if (!token || token.layer !== 'objects') throw new Error('No visible token with that id');
  if (tokenKind(token, characters) !== 'player') throw new Error('NPC initiative is rolled with roll_initiative, not recorded');
  if (!Number.isInteger(total) || total < -10 || total > 60) throw new Error('Initiative must be the whole-number total the player rolled');
  return { id: tokenId, pr: String(total), custom: '', _pageid: pageId };
}

// begin_combat: every visible player token needs an entry, and there must be someone to fight.
export function checkBegin(order, tokens, characters) {
  const visiblePlayers = Object.entries(tokens).filter(([, t]) => t?.layer === 'objects' && tokenKind(t, characters) === 'player');
  const missing = visiblePlayers.filter(([id]) => !order.some(e => String(e.id) === id)).map(([, t]) => String(t.name ?? '?'));
  if (missing.length) throw new Error(`Still waiting for initiative from: ${missing.join(', ')}`);
  const live = order.filter(e => inPlay(e, tokens));
  if (!live.some(e => tokenKind(tokens[e.id], characters) === 'npc')) throw new Error('No NPC has initiative; roll it with roll_initiative first');
  return live;
}

// How many single rotations bring the next creature still in play to the top of the order.
export function rotationsToNext(order, tokens) {
  for (let step = 1; step <= order.length; step++) {
    if (inPlay(order[step % order.length], tokens)) return step;
  }
  throw new Error('Nobody left in the turn order');
}

// The highest initiative still in play: when play reaches it again, a new round starts.
export function roundLeader(order, tokens) {
  const live = order.filter(e => inPlay(e, tokens));
  if (!live.length) return null;
  return live.reduce((best, e) => (Number(e.pr) > Number(best.pr) ? e : best)).id;
}

export function livingHostiles(order, tokens, characters) {
  return order.filter(e => inPlay(e, tokens) && tokenKind(tokens[e.id], characters) === 'npc'
    && !String(tokens[e.id].statusmarkers ?? '').toLowerCase().includes('dead')
    && !(Number.isFinite(Number(tokens[e.id].bar1_value)) && tokens[e.id].bar1_value !== '' && Number(tokens[e.id].bar1_value) <= 0))
    .map(e => String(tokens[e.id].name ?? e.id));
}

// The play loop: is it an NPC's turn that the agent should play now?
export function npcToPlay(state) {
  return state?.phase === 'active' && state.current?.kind === 'npc' ? state.current : null;
}
