import { buildRequestedMap } from './dm-map-requests.mjs';
import { validateMap } from './map-builder.mjs';

const owners = value => String(value ?? '').split(',').filter(Boolean);
export function bindTransitionParty(members, publication, campaign, tokens, characters) {
  if (!Array.isArray(members) || members.length < 1 || members.length > 6 || new Set(members.map(m => m.id)).size !== members.length) throw new Error('Map transitions support 1–6 distinct players');
  if (!publication.verified || publication.pending || publication.campaignId !== '22248465' || campaign.playerpageid !== publication.pageId) throw new Error('Active source scene did not verify');
  if (campaign.initiativepage || (campaign.turnorder && campaign.turnorder !== '[]')) throw new Error('Finish combat before changing maps');
  let overrides = campaign.playerspecificpages;
  if (typeof overrides === 'string') overrides = JSON.parse(overrides);
  if (overrides && members.some(m => overrides[m.id] && overrides[m.id] !== publication.pageId)) throw new Error('Party is split across pages');
  return members.map(member => {
    const matches = Object.entries(tokens).filter(([, token]) => token.layer === 'objects' && token.represents && owners(characters[token.represents]?.controlledby).includes(member.id));
    if (matches.length !== 1) throw new Error('Each participant needs one identifiable character token on the current page');
    const [tokenId, token] = matches[0];
    if (owners(characters[token.represents].controlledby).length !== 1 || owners(token.controlledby).some(id => id !== member.id) || token.width !== 70 || token.height !== 70) throw new Error('Ambiguous ownership or unsupported token size');
    return { playerId: member.id, tokenId, characterId: token.represents, name: String(token.name ?? member.name) };
  });
}

export function transitionMap(request, approval, party) {
  if (!approval || !['travel', 'scene_change'].includes(approval.kind) || typeof approval.destination !== 'string' || !approval.destination.trim()) throw new Error('Approved travel or scene change required');
  const map = buildRequestedMap(request);
  const players = map.spawns.filter(s => s.side === 'player');
  if (players.length !== party.length) throw new Error('Map must have exactly one spawn for every party member');
  map.name = approval.destination.slice(0, 100);
  const bindings = players.map((spawn, index) => ({ ...party[index], spawnId: spawn.id }));
  validateMap(map);
  return { map, bindings };
}

export function copiedPlayerProps(token) {
  const keys = ['name', 'represents', 'controlledby', 'imgsrc', 'showname', 'showplayers_name', 'statusmarkers', 'tint_color',
    'has_bright_light_vision', 'has_night_vision', 'night_vision_distance', 'night_vision_effect', 'night_vision_tint',
    'emits_bright_light', 'bright_light_distance', 'emits_low_light', 'low_light_distance', 'lightColor', 'light_sensitivity_multiplier',
    'has_limit_field_of_vision', 'limit_field_of_vision_center', 'limit_field_of_vision_total',
    'has_limit_field_of_night_vision', 'limit_field_of_night_vision_center', 'limit_field_of_night_vision_total',
    'has_directional_bright_light', 'directional_bright_light_center', 'directional_bright_light_total',
    'has_directional_dim_light', 'directional_dim_light_center', 'directional_dim_light_total', 'dim_light_opacity'];
  for (let bar = 1; bar <= 3; bar++) for (const suffix of ['value', 'max', 'link', 'num_permission']) keys.push(`bar${bar}_${suffix}`);
  for (let bar = 1; bar <= 3; bar++) keys.push(`showplayers_bar${bar}`, `playersedit_bar${bar}`);
  const props = Object.fromEntries(keys.filter(key => token[key] !== undefined && token[key] !== null).map(key => [key, token[key]]));
  if (!props.represents || !props.imgsrc || props.has_bright_light_vision !== true) throw new Error('Player token needs a linked character, image and working vision');
  return { ...props, layer: 'objects' };
}

export async function activateTransition({ journal, save, adapter, bindings, publication }) {
  if (!publication.verified || publication.pending) throw new Error('Map publication is incomplete');
  if (journal.pending) throw new Error('Previous activation uncertain; inspect before retrying');
  if (journal.verified) { await adapter.verifyActive(); return journal; }
  async function write(stage, action) {
    await adapter.assertPermission(); journal.pending = stage; await save(journal);
    await action(); delete journal.pending; await save(journal);
  }
  await adapter.assertPermission();
  await write('vision and lighting setup', () => adapter.configure());
  for (const binding of bindings) {
    await write(`party token ${binding.spawnId}`, () => adapter.copyPlayer(binding));
  }
  await write('public NPC setup', () => adapter.revealNpcs());
  await adapter.verifyPrepared();
  // Registry is saved before switching so a crash cannot silently switch to an untracked page.
  await write('active scene registry', () => adapter.saveRegistry());
  await write('player page switch', () => adapter.switchPage());
  await adapter.verifyActive();
  journal.verified = true; await save(journal);
  return journal;
}
