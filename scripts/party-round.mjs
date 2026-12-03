export function startPartyRound(playerIds) {
  if (!Array.isArray(playerIds) || playerIds.length < 2 || playerIds.length > 5 || new Set(playerIds).size !== playerIds.length || playerIds.some(id => typeof id !== 'string' || !id.trim() || id === 'API')) throw new Error('Choose 2–5 distinct player IDs');
  return { players: [...playerIds], actions: {}, status: 'collecting' };
}

export function collectPartyAction(round, message) {
  if (!round || round.status !== 'collecting') return { accepted: false, reason: 'not-collecting' };
  if (!round.players.includes(message.playerid)) return { accepted: false, reason: 'not-in-party' };
  if (message.roll) return { accepted: false, reason: 'resolve-roll-separately' };
  if (round.actions[message.playerid]) return { accepted: false, reason: 'already-submitted' };
  if (!message.key || typeof message.content !== 'string' || !message.content.trim()) return { accepted: false, reason: 'empty-action' };
  round.actions[message.playerid] = structuredClone(message);
  const waiting = round.players.filter(id => !round.actions[id]);
  if (waiting.length) return { accepted: true, waiting, ready: false };
  round.status = 'ready';
  const allActions = round.players.map(id => round.actions[id]);
  return { accepted: true, ready: true, waiting: [], messages: allActions.map((action, index) => ({ ...action,
    partyRound: { index, total: allActions.length, actions: allActions.map(({ playerid, who, content }) => ({ playerid, who, content })) },
  })) };
}
