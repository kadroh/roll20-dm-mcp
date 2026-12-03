import 'dotenv/config';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { rtGet, rtUpdate } from '../src/bridge/roll20-rt.js';
import { relayCommand } from '../src/bridge/roll20.js';
import { getActiveCampaign } from '../src/registry/campaigns.js';
import { loadActiveScene } from './active-scene.mjs';
import { validateMap } from './map-builder.mjs';
const journalPath = 'data/dm-poc/ley-test-hero.json';
const timer = setTimeout(() => process.exit(2), 60000);
const journal: any = {};
function save() { writeFileSync(journalPath, JSON.stringify(journal, null, 2)); }
try {
  if (getActiveCampaign().roll20CampaignId !== '22248465' || existsSync(journalPath)) throw new Error('Wrong campaign or previous setup exists; inspect before retry');
  const scene = loadActiveScene();
  const campaign = await rtGet<any>('campaign');
  if (campaign.playerpageid !== scene.publication.pageId) throw new Error('Scene changed');
  const players = await rtGet<any>('players');
  const matches = Object.entries(players).filter(([, p]: any) => p.displayname === 'Ley');
  if (matches.length !== 1) throw new Error('Ley not uniquely identified');
  const playerId = matches[0][0];
  const characters = await rtGet<any>('characters');
  if (Object.values(characters).some((c: any) => c.name === 'Test Hero 2')) throw new Error('Character already exists');
  const tokens = await rtGet<any>(`graphics/page/${campaign.playerpageid}`);
  const hero: any = Object.values(tokens).find((t: any) => t.name === 'Test Hero' && t.layer === 'objects');
  if (!hero?.imgsrc || !hero.has_bright_light_vision) throw new Error('Source hero unavailable');
  const x = Math.round((hero.left - 35) / 70), y = Math.round((hero.top - 35) / 70);
  const cell = [[x+1,y],[x-1,y],[x,y+1],[x,y-1]].find(([a,b]) => {
    if (!scene.map.rows[b]?.[a] || '#O~'.includes(scene.map.rows[b][a])) return false;
    return !Object.values(tokens).some((t: any) => t.layer === 'objects' && Math.abs(t.left-(a*70+35)) < 65 && Math.abs(t.top-(b*70+35)) < 65);
  });
  if (!cell) throw new Error('No adjacent open square');
  scene.map.spawns.push({ id: 'test-hero-2', side: 'player', x: cell[0], y: cell[1] }); validateMap(scene.map);
  Object.assign(journal, { playerId, pageId: campaign.playerpageid, cell, pending: 'create character' }); save();
  const character = await relayCommand<any>({ action: 'createCharacter', name: 'Test Hero 2', controlledby: playerId, inplayerjournals: playerId, avatar: hero.imgsrc, __forceMod: true });
  journal.characterId = character.id; journal.pending = 'create token'; save();
  const token = await relayCommand<any>({ action: 'createGraphic', pageId: campaign.playerpageid, layer: 'objects', name: 'Test Hero 2', imgsrc: hero.imgsrc, left: cell[0]*70+35, top: cell[1]*70+35, width: 70, height: 70, __forceMod: true });
  journal.tokenId = token.id; journal.pending = 'token control and vision'; save();
  await relayCommand({ action: 'setTokenProps', tokenId: token.id, props: { represents: character.id, controlledby: playerId, name: 'Test Hero 2', showname: true, showplayers_name: true, tint_color: '#64b5f6', has_bright_light_vision: true, has_night_vision: false, emits_bright_light: false, emits_low_light: false, lightColor: 'transparent', light_sensitivity_multiplier: 1 }, __forceMod: true });
  let overrides = campaign.playerspecificpages;
  const stringOverrides = typeof overrides === 'string'; if (stringOverrides) overrides = JSON.parse(overrides);
  if (overrides?.[playerId] && overrides[playerId] !== campaign.playerpageid) {
    overrides[playerId] = campaign.playerpageid;
    await rtUpdate('campaign', { playerspecificpages: stringOverrides ? JSON.stringify(overrides) : overrides });
  }
  const actual: any = await relayCommand({ action: 'getTokenSetup', tokenId: token.id, __forceMod: true });
  const ch: any = await rtGet(`characters/${character.id}`);
  if (actual.represents !== character.id || actual.charControlledby !== playerId || !actual.vision.has_bright_light_vision || ch.inplayerjournals !== playerId) throw new Error('Ownership or vision verification failed');
  journal.pending = 'local roster registration'; save();
  scene.publication.stagedTokens['test-hero-2'] = token.id;
  writeFileSync(scene.publicationFile, JSON.stringify(scene.publication, null, 2));
  writeFileSync(join(scene.bundle, 'map-source.json'), JSON.stringify(scene.map, null, 2));
  const bindingsPath = 'data/dm-poc/character-bindings.json';
  const bindings = existsSync(bindingsPath) ? JSON.parse(readFileSync(bindingsPath, 'utf8')) : [];
  bindings.push({ campaignId: '22248465', playerId, characterId: character.id, tokenId: token.id });
  writeFileSync(bindingsPath, JSON.stringify(bindings, null, 2));
  journal.pending = null; journal.verified = true; save();
  console.log(JSON.stringify({ verified: true, name: 'Test Hero 2', player: 'Ley', vision: true, ...journal }));
} catch (error: any) { console.log('Setup stopped: ' + error.message); process.exitCode = 1; }
finally { clearTimeout(timer); }
process.exit(process.exitCode ?? 0);
