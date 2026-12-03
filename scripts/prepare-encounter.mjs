import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { prepareBoundEncounter } from './character-setup.mjs';
const bindings = JSON.parse(readFileSync('data/dm-poc/character-bindings.json', 'utf8'));
const config = JSON.parse(readFileSync(resolve('../../outputs/Encounter-config.json'), 'utf8'));
const encounter = prepareBoundEncounter(bindings, config.combatants);
writeFileSync(resolve('../../outputs/Encounter-preview.json'), JSON.stringify({ previewOnly: true, statsSource: 'GM-supplied config; not automatically read from sheets', encounter }, null, 2));
console.log('Prepared Encounter-preview.json. No dice, HP, initiative or live game changes.');
