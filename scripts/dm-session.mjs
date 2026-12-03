export function initSession(memory) {
  memory.session ??= { inbox: [], inFlight: null, pauseReason: 'Ready to resume' };
  memory.session.inbox ??= [];
  // Migrate checks from the temporary test timer without changing DCs or results.
  for (const check of Object.values(memory.checks?.pending ?? {})) check.expiresAt = null;
  return memory.session;
}

export function queueMessage(session, message) {
  if (session.inFlight?.message.key === message.key || session.inbox.some(m => m.key === message.key)) return false;
  if (session.inbox.length >= 20) throw new Error('Too many queued actions. DM paused; saved actions are retained.');
  session.inbox.push(message);
  return true;
}

export function recoverTurn(session) {
  if (!session.inFlight) return;
  if (session.inFlight.phase !== 'planning') throw new Error('A previous message or move may already have applied. Inspect it before resuming; no automatic replay.');
  session.inbox.unshift(session.inFlight.message);
  session.inFlight = null;
}

export function allowModelCall(calls, now = Date.now()) {
  while (calls.length && calls[0] <= now - 60000) calls.shift();
  if (calls.length >= 6) return false;
  calls.push(now);
  return true;
}

export function reusableReservedRoll(checks, message) {
  const check = checks.pending[message.playerid];
  return !!(message.matchedCheck && check?.status === 'resolving' && check.rollKey === message.key && checks.consumed.includes(message.key));
}
