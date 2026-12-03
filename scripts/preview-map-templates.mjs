import { resolve } from 'node:path';
import { saveMapRequest } from './dm-map-requests.mjs';
for (const template of ['mill', 'road', 'tavern']) {
  const result = await saveMapRequest({ template, partySize: 2, enemyCount: 2 }, `sample-${template}`, resolve('../../outputs/map-template-samples'));
  console.log(`${template}: ${result.folder}`);
}
