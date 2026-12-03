import 'dotenv/config';
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync, openSync, closeSync, unlinkSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { getActiveCampaign } from '../src/registry/campaigns.js';
import { relayCommand } from '../src/bridge/roll20.js';
import { relayVersionAtLeast } from '../src/bridge/relay-version.js';
// @ts-ignore Tested local module.
import { planCharacterSetup, applyCharacterSetup, SETUP_CAMPAIGN } from './character-setup.mjs';
const output = resolve('../../outputs'), root = resolve('data/dm-poc');
mkdirSync(root, { recursive: true });
const lockPath = join(root, 'character-setup.lock');
const planPath = join(output, 'Character-setup-preview.json');
const recordPath = join(root, 'character-setup-result.json');
const bindingsPath = join(root, 'character-bindings.json');
const save = (path: string, value: unknown) => { writeFileSync(path + '.tmp', JSON.stringify(value, null, 2)); renameSync(path + '.tmp', path); };
let lock: number | undefined;
const timer = setTimeout(() => { console.error('Setup timed out; inspect the saved result before retrying.'); process.exit(1); }, 60_000);
try {
  lock = openSync(lockPath, 'wx');
  if (getActiveCampaign().roll20CampaignId !== SETUP_CAMPAIGN) throw new Error('Wrong campaign');
  const ping = await relayCommand<any>({ action: 'ping' });
  if (!relayVersionAtLeast(ping.version, '2.12.4')) throw new Error('Deploy relay v2.12.4 before character setup');
  if (!process.argv.includes('--apply')) {
    if (existsSync(recordPath)) throw new Error('A previous setup result exists; inspect it before preparing another change');
    const config = JSON.parse(readFileSync(join(output, 'Character-setup-config.json'), 'utf8'));
    const snapshot = await relayCommand({ action: 'getTokenSetup', tokenId: config.binding.tokenId });
    const plan = planCharacterSetup(config.binding, snapshot, config.vision);
    save(planPath, plan);
    console.log('Prepared outputs/Character-setup-preview.json. No game changes. Review the desired settings before applying.');
  } else {
    const plan = JSON.parse(readFileSync(planPath, 'utf8'));
    const journal = existsSync(recordPath) ? JSON.parse(readFileSync(recordPath, 'utf8')) : {};
    const binding = await applyCharacterSetup(plan, {
      campaignId: async () => getActiveCampaign().roll20CampaignId,
      read: (tokenId: string) => relayCommand({ action: 'getTokenSetup', tokenId }),
      apply: (value: any) => relayCommand({ action: 'applyTokenVision', ...value.binding, expected: value.expected, vision: value.desired }),
    }, journal, async (value: unknown) => save(recordPath, value));
    const bindings = existsSync(bindingsPath) ? JSON.parse(readFileSync(bindingsPath, 'utf8')) : [];
    if (!Array.isArray(bindings)) throw new Error('Invalid binding file');
    save(bindingsPath, [...bindings.filter((item: any) => item.playerId !== binding.playerId), binding]);
    console.log('Vision settings read back successfully and character binding saved. Player-view testing is still required. No HP, ownership, position or layer was changed.');
  }
} catch {
  console.error('Character setup stopped. Check the config, connection, relay version and saved setup result. No automatic retry; inspect any pending result before another attempt.');
  process.exitCode = 1;
} finally {
  clearTimeout(timer);
  if (lock !== undefined) { closeSync(lock); unlinkSync(lockPath); }
}
process.exit(process.exitCode ?? 0);
