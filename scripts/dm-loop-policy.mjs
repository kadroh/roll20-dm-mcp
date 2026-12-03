import { skills } from './dm-sheet.mjs';

export function sheetSkillRoll(content) {
  const labels = skills.map(skill => skill.replaceAll('_', ' ')).join('|');
  const matches = [...content.matchAll(new RegExp(`\\b(${labels}) Check\\s+([+-]?\\d+)(?=\\s+Details\\b|\\s*$)`, 'gi'))];
  if (matches.length !== 1) return null;
  const match = matches[0];
  const total = Number(match[2]);
  const breakdowns = [...content.matchAll(/\bTotal\s+([+-]?\d+)\b/gi)];
  if (!Number.isSafeInteger(total) || breakdowns.length > 1 || (breakdowns.length === 1 && Number(breakdowns[0][1]) !== total)) return null;
  return { skill: match[1].toLowerCase().replaceAll(' ', '_'), total };
}

export function publicMessage(event) {
  const message = event?.message;
  if (event?.type !== 'chat-message' || !message?.key || !message.playerid || message.playerid === 'API') return null;
  if (!['general', 'emote', 'rollresult', 'advancedroll'].includes(message.type)) return null;
  if (message.whisper || message.whisperto || message.target || message.target_name) return null;
  if (message.isCommand || typeof message.content !== 'string' || message.content.startsWith('!')) return null;
  let content = message.content;
  let sheetRoll = null;
  if (message.type === 'advancedroll') {
    sheetRoll = sheetSkillRoll(content);
    if (!sheetRoll) return null;
    content = `Roll20 character-sheet ${sheetRoll.skill.replaceAll('_', ' ')} check: total ${sheetRoll.total}. This total already includes sheet modifiers; do not add them again.`;
  }
  if (message.type === 'rollresult') {
    try {
      const roll = JSON.parse(content);
      if (!Number.isFinite(roll.total)) return null;
      sheetRoll = { skill: null, total: roll.total };
      content = `Roll20 dice result: ${roll.total}`;
    } catch { return null; }
  }
  return { key: message.key, playerid: message.playerid, who: String(message.who).slice(0, 80), content: content.slice(0, 1000), ...(sheetRoll ? { roll: sheetRoll } : {}) };
}

export function safeNarration(text) {
  if (typeof text !== 'string' || !text.trim() || text.length > 3000) throw new Error('Invalid narration');
  return text.replace(/\[\[|@\{|%\{|&\{/g, ' ').replace(/^\s*\//gm, '')
    .replace(/[<>&]/g, character => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[character]))
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
    .replace(/\r?\n/g, '<br>');
}
