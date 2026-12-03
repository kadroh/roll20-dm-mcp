export const skills = ['acrobatics', 'animal_handling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation', 'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion', 'sleight_of_hand', 'stealth', 'survival'];

import { mapRequestSchema } from './dm-map-requests.mjs';
import { memoryUpdateSchema } from './campaign-memory.mjs';
import { movementSchema } from './dm-movement.mjs';
import { transitionSchema } from './group-consent.mjs';

export const replySchema = {
  type: 'object', additionalProperties: false,
  properties: {
    narration: { type: 'string', maxLength: 2200 },
    check: { anyOf: [{ type: 'null' }, { type: 'string', enum: skills }] },
    dc: { anyOf: [{ type: 'null' }, { type: 'integer', minimum: 5, maximum: 30 }] },
    mapRequest: mapRequestSchema,
    memoryUpdates: memoryUpdateSchema,
    npcMove: movementSchema,
    transition: transitionSchema,
  },
  required: ['narration', 'check', 'dc', 'mapRequest', 'memoryUpdates', 'npcMove', 'transition'],
};

function unpack(result) {
  if (result.isError) throw new Error('Sheet read failed');
  return JSON.parse(result.content.find(item => item.type === 'text').text);
}

export async function readPlayerSkills(client, playerid, binding = null) {
  const characters = unpack(await client.callTool({ name: 'list_characters', arguments: {} })).characters;
  const matches = characters.filter(character => !character.archived &&
    String(character.controlledby).split(',').map(id => id.trim()).includes(playerid) &&
    (!binding || (binding.playerId === playerid && binding.campaignId === '22248465' && character.id === binding.characterId)));
  if (matches.length !== 1) return { available: false, reason: 'No unique character assigned to this player. Ask which character they are using.' };
  const character = matches[0];
  const data = unpack(await client.callTool({ name: 'get_sheet_item', arguments: {
    charSheetId: character.id, names: skills.map(skill => `${skill}_bonus`),
  } }));
  if (data.sheet?.sheetName !== 'dnd2024byroll20') return { available: false, reason: 'This sheet type is not supported yet.' };
  const bonuses = {};
  for (const skill of skills) {
    const value = data.values?.[`${skill}_bonus`];
    if (!data.failed?.includes(`${skill}_bonus`) && typeof value === 'number' && Number.isSafeInteger(value) && Math.abs(value) <= 100) bonuses[skill] = value;
  }
  return { available: true, characterId: character.id, characterName: character.name, bonuses };
}

export function composeCheck(reply, sheet) {
  if (!reply || typeof reply.narration !== 'string' || reply.narration.length > 2200 || !(reply.check === null || skills.includes(reply.check))) throw new Error('Invalid DM response');
  if (/\/r(?:oll)?\b|\b\d+d\d+\b/i.test(reply.narration)) throw new Error('DM placed a dice command outside the validated check field');
  if (reply.check === null) return reply.narration;
  const label = reply.check.replaceAll('_', ' ');
  const bonus = sheet?.bonuses?.[reply.check];
  if (!sheet?.available || !Number.isSafeInteger(bonus)) {
    return `${reply.narration}\n\nAn ${label} check is needed, but I could not verify your sheet bonus. Please confirm your character and sheet bonus before rolling; do not assume a +0 bonus.`;
  }
  const modifier = bonus >= 0 ? `+${bonus}` : String(bonus);
  return `${reply.narration}\n\n${sheet.characterName}: ${label} (${modifier}). Click ${label} on your character sheet, or type /roll 1d20${modifier}. Either result already includes your sheet's skill bonus; do not add it again.`;
}
