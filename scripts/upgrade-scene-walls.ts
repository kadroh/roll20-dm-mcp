// Upgrade a published scene's lighting walls to centerline walls, so players can see the outside of
// a building from the street. Defaults to the active scene.
//   npx tsx scripts/upgrade-scene-walls.ts [--bundle <id>] [--dry-run]
// --dry-run checks the live page and prints the plan without writing anything.
import 'dotenv/config';
import { readFileSync, writeFileSync, renameSync, existsSync, copyFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getActiveCampaign } from '../src/registry/campaigns.js';
import { relayCommand } from '../src/bridge/roll20.js';
// @ts-ignore Local offline modules are exercised by Vitest.
import { activeSceneFiles, sceneFiles } from './active-scene.mjs';
// @ts-ignore Local offline module.
import { upgradeWalls, planWallUpgrade } from './wall-upgrade.mjs';

const arg = (name: string) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined;
const dryRun = process.argv.includes('--dry-run');
const files = arg('--bundle') ? sceneFiles(arg('--bundle')) : activeSceneFiles();
const map = JSON.parse(readFileSync(resolve(files.bundle, 'map-source.json'), 'utf8'));
const publication = JSON.parse(readFileSync(files.publicationFile, 'utf8'));

const save = async (value: unknown) => {
  const tmp = files.publicationFile + '.tmp';
  writeFileSync(tmp, JSON.stringify(value, null, 2));
  renameSync(tmp, files.publicationFile);
};
const backup = files.publicationFile.replace(/\.json$/, '.before-centerline.json');

console.log(`Scene ${files.bundleId} (${map.name}), page ${publication.pageId}:`, JSON.stringify(planWallUpgrade(map, publication)));
try {
  if (!dryRun && !existsSync(backup)) copyFileSync(files.publicationFile, backup);
  const result = await upgradeWalls({ map, publication, save, dryRun,
    relay: (command: any) => relayCommand(command), campaignId: async () => getActiveCampaign().roll20CampaignId });
  console.log(JSON.stringify(result));
  if (result.status === 'upgraded') console.log(`Done. Previous publication record: ${backup}`);
} catch (error) {
  console.error(`Stopped: ${(error as Error).message}. No automatic retry; ${files.publicationFile} records what happened.`);
  process.exitCode = 1;
}
