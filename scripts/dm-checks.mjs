import { skills } from './dm-sheet.mjs';

export function prepareCheck(state, message, reply, sheet, now = Date.now()) {
  if (reply.check === null || !sheet.available || !skills.includes(reply.check) || !Number.isSafeInteger(sheet.bonuses?.[reply.check])) return null;
  if (!Number.isSafeInteger(reply.dc) || reply.dc < 5 || reply.dc > 30) throw new Error('A valid DC is required before requesting a check');
  if (state.pending[message.playerid]) throw new Error('Player already has a pending check');
  const check = { id: message.key, playerid: message.playerid, characterId: sheet.characterId,
    characterName: sheet.characterName, skill: reply.check, bonus: sheet.bonuses[reply.check],
    dc: reply.dc, status: 'prepared', createdAt: now, expiresAt: null };
  state.pending[message.playerid] = check;
  return check;
}

export function reserveRoll(state, message, now = Date.now()) {
  if (!message.roll) return { accepted: false, reason: 'not-roll' };
  if (state.consumed.includes(message.key)) return { accepted: false, reason: 'duplicate' };
  const check = state.pending[message.playerid];
  if (!check) return { accepted: false, reason: 'no-pending-check' };
  if (check.status !== 'pending') return { accepted: false, reason: 'check-not-ready' };
  if (Number.isFinite(check.expiresAt) && now > check.expiresAt) return { accepted: false, reason: 'expired-check' };
  if (!Number.isSafeInteger(check.dc)) return { accepted: false, reason: 'legacy-check-without-dc' };
  if (message.roll.skill && message.roll.skill !== check.skill) return { accepted: false, reason: 'wrong-skill' };
  if (!Number.isFinite(message.roll.total)) return { accepted: false, reason: 'invalid-total' };
  check.status = 'resolving';
  check.rollKey = message.key;
  check.total = message.roll.total;
  check.success = message.roll.total >= check.dc;
  state.consumed.push(message.key);
  state.consumed = state.consumed.slice(-1000);
  return { accepted: true, check: { ...check } };
}

export function finishCheck(state, message) {
  const check = state.pending[message.playerid];
  if (!check || check.status !== 'resolving' || check.rollKey !== message.key) throw new Error('Check completion mismatch');
  delete state.pending[message.playerid];
}
