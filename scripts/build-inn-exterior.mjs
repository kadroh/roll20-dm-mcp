import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { saveMapRequest } from './dm-map-requests.mjs';

const rows = Array.from({ length: 20 }, () => Array(26).fill('.'));
// The inn is a roofed footprint; entering it is a separate scene transition.
for (let y = 2; y <= 9; y++) for (let x = 2; x <= 13; x++) rows[y][x] = '#';
rows[9][8] = '+'; rows[9][9] = '+';
for (let y = 10; y <= 15; y++) for (let x = 3; x <= 22; x++) rows[y][x] = ',';
for (let y = 0; y < 20; y++) for (const x of [14, 15, 16]) rows[y][x] = ',';
for (let y = 3; y <= 8; y++) for (let x = 19; x <= 24; x++) rows[y][x] = y === 3 || x === 19 || x === 24 ? '#' : 'f';
for (const [x, y] of [[3, 12], [4, 12], [22, 13], [23, 13], [20, 5], [21, 5], [5, 17], [6, 17]]) rows[y][x] = 'O';
for (const [x, y] of [[10, 14], [11, 14], [18, 11], [18, 12]]) rows[y][x] = '~';
const map = { version: 1, name: 'Outside the Drowsy Lantern', feetPerCell: 5, rows: rows.map(row => row.join('')),
  entry: { x: 8, y: 10 }, spawns: [{ id: 'test-hero', side: 'player', x: 8, y: 11 }, { id: 'tobins-bay-mare', side: 'npc', x: 21, y: 7 }],
  landmarks: [{ label: 'Drowsy Lantern doorway', x: 8, y: 10 }, { label: 'North road to Greywater Mill', x: 15, y: 1 },
    { label: 'Stable eaves and tethered mare', x: 21, y: 8 }, { label: 'Rain-soaked courtyard', x: 12, y: 12 }] };
mkdirSync(resolve('../../outputs'), { recursive: true });
writeFileSync(resolve('../../outputs/inn-exterior-map-request.json'), JSON.stringify({ layout: map }, null, 2));
const result = await saveMapRequest({ layout: map }, 'inn-exterior-preview', resolve('../../outputs/dm-map-proposals'));
console.log(JSON.stringify({ preview: result.folder, request: resolve('../../outputs/inn-exterior-map-request.json') }));
