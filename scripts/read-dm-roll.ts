import 'dotenv/config';
import { rtGet } from '../src/bridge/roll20-rt.js';
import { cleanChat } from '../src/bridge/rt-helpers.js';
import { getActiveCampaign } from '../src/registry/campaigns.js';
import { publicMessage } from './dm-loop-policy.mjs';
const timer = setTimeout(() => process.exit(2), 18000);
try {
  const key = process.argv[2];
  const alphabet = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
  if (!key || key.length !== 20 || [...key].some(c => !alphabet.includes(c)) || getActiveCampaign().roll20CampaignId !== '22248465') throw new Error();
  const raw = await rtGet<any>(`chat/${key}`);
  const message = publicMessage({ type: 'chat-message', message: { ...raw, key, content: cleanChat(raw?.content) } });
  if (!message?.roll) throw new Error();
  const rolledAt = [...key.slice(0, 8)].reduce((time, c) => time * 64 + alphabet.indexOf(c), 0);
  console.log(JSON.stringify({ ...message, recoveredRollTimestamp: rolledAt }));
} catch { console.log(JSON.stringify({ error: 'Cannot recover a verified public roll' })); process.exitCode = 1; }
clearTimeout(timer); process.exit(process.exitCode ?? 0);
