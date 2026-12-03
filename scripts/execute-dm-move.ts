import 'dotenv/config';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { rtGet } from '../src/bridge/roll20-rt.js';
import { relayCommand } from '../src/bridge/roll20.js';
import { getActiveCampaign } from '../src/registry/campaigns.js';
import { executeNpcMove } from './dm-movement.mjs';
import { loadActiveScene } from './active-scene.mjs';

const timer = setTimeout(() => process.exit(2), 25000);
try {
  let input = '';
  for await (const chunk of process.stdin) {
    input += chunk;
    if (input.length > 20000) throw new Error('Oversized request');
  }
  const { request, expectedScene, eventKey } = JSON.parse(input);
  if (typeof eventKey !== 'string' || !eventKey || eventKey.length > 200) throw new Error('Missing event identity');
  if (getActiveCampaign().roll20CampaignId !== '22248465') throw new Error('Wrong campaign');
  const { publication, map } = loadActiveScene();
  if (publication.campaignId !== '22248465') throw new Error('Wrong publication');
  const folder = 'data/dm-poc/movements';
  mkdirSync(folder, { recursive: true });
  const journalPath = `${folder}/${createHash('sha256').update(eventKey).digest('hex')}.json`;
  let journal: any;
  const result = await executeNpcMove({ request, expectedScene,
    readState: async () => {
      const walls = await relayCommand({ action: 'getWalls', pageId: publication.pageId, includePoints: true });
      const campaign = await rtGet('campaign');
      const tokens = await rtGet(`graphics/page/${publication.pageId}`);
      return { map, publication, campaign, tokens, walls };
    },
    claim: async (plan: any) => {
      journal = { eventKey, plan, status: 'pending', createdAt: new Date().toISOString() };
      writeFileSync(journalPath, JSON.stringify(journal, null, 2), { flag: 'wx' });
    },
    write: async (plan: any) => {
      // Recheck immediately before sending to reduce the planning-to-write race.
      const campaign = await rtGet<any>('campaign');
      const token = await rtGet<any>(`graphics/page/${plan.pageId}/${plan.tokenId}`);
      if (campaign.playerpageid !== plan.pageId || token?.left !== plan.before.left || token?.top !== plan.before.top || token?.controlledby || token?.represents || token?.layer !== 'objects') throw new Error('Scene changed before write');
      await relayCommand({ action: 'setTokenProps', tokenId: plan.tokenId, props: { ...plan.after, lastmove: plan.lastmove } });
    },
    verify: (plan: any) => rtGet(`graphics/page/${plan.pageId}/${plan.tokenId}`),
    finish: async (result: any) => writeFileSync(journalPath, JSON.stringify({ ...journal, status: 'verified', result }, null, 2)),
  });
  console.log(JSON.stringify(result));
} catch {
  console.log(JSON.stringify({ verified: false, reason: 'Move blocked or uncertain. No narration or automatic retry; inspect the local movement journal.' }));
  process.exitCode = 1;
} finally { clearTimeout(timer); }
process.exit(process.exitCode ?? 0);
