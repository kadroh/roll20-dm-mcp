import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { rtGet } from '../src/bridge/roll20-rt.js';
import { getActiveCampaign } from '../src/registry/campaigns.js';
import { publicScene } from './dm-scene.mjs';
import { loadActiveScene } from './active-scene.mjs';

const timer = setTimeout(() => process.exit(2), 18000);
try {
  if (getActiveCampaign().roll20CampaignId !== '22248465') throw new Error('Wrong campaign');
  const { publication, map } = loadActiveScene();
  const campaign = await rtGet<any>('campaign');
  const tokens = await rtGet<any>(`graphics/page/${publication.pageId}`);
  console.log(JSON.stringify(publicScene(map, publication, campaign, tokens ?? {})));
} catch {
  console.log(JSON.stringify({ available: false, reason: 'Live scene could not be verified. Do not guess positions.' }));
  process.exitCode = 1;
} finally { clearTimeout(timer); }
process.exit(process.exitCode ?? 0);
