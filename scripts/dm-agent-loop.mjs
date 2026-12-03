// Agent mode for the play loop (DM_MODE=agent): pure helpers, so dm-loop.mjs only routes.
// The agent (dm-agent.mjs) resolves each player message with the roll20-dm tools. When it needs a
// player's roll it returns awaitingRoll; the player's next roll is then sent back WITH the original
// action, so the agent resolves the action rather than a bare number.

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
export function buildAgentTurn(message, { awaiting = null, character = null, history = [], campaignMemory = [] } = {}) {
  const base = { player: message.who, character: character ?? message.who, recentPublicHistory: history.slice(-12), campaignMemory };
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
