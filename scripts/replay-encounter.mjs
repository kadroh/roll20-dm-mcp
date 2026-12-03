import {readFileSync} from 'node:fs';
import {applyEncounterEvent} from './encounter-events.mjs';
const {encounter,events}=JSON.parse(readFileSync(process.argv[2],'utf8'));
console.log(JSON.stringify(events.reduce(applyEncounterEvent,encounter),null,2));
