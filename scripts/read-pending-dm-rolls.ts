import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { ref, get, query, orderByKey, startAt, limitToFirst } from 'firebase/database';
import { rtRawDb } from '../src/bridge/roll20-rt.js';
import { getActiveCampaign } from '../src/registry/campaigns.js';
import { cleanChat } from '../src/bridge/rt-helpers.js';
import { publicMessage } from './dm-loop-policy.mjs';
const timer = setTimeout(() => process.exit(2), 18000);
try {
  if (getActiveCampaign().roll20CampaignId !== '22248465') throw new Error();
  const memory = JSON.parse(readFileSync('data/dm-poc/memory.json', 'utf8'));
  const { db, storagePath } = await rtRawDb();
  const messages: any[] = [];
  for (const check of Object.values(memory.checks.pending) as any[]) {
    if (check.status !== 'pending') continue;
    // Start at the check request: select the first matching result, never the best reroll.
    const snapshot = await get(query(ref(db, `${storagePath}/chat`), orderByKey(), startAt(check.id), limitToFirst(200)));
    let found: any = null;
    snapshot.forEach(s => {
      if (found || s.key! <= check.id || memory.checks.consumed.includes(s.key)) return;
      const raw = s.val();
      const message = publicMessage({ type: 'chat-message', message: { ...raw, key: s.key, content: cleanChat(raw.content) } });
      if (message?.roll && message.playerid === check.playerid && (!message.roll.skill || message.roll.skill === check.skill)) found = message;
    });
    if (found) messages.push(found);
  }
  console.log(JSON.stringify(messages));
} catch { process.exitCode = 1; }
clearTimeout(timer); process.exit(process.exitCode ?? 0);
