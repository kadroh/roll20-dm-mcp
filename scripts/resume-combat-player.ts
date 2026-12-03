import 'dotenv/config';
import {readFileSync,writeFileSync,existsSync,unlinkSync} from 'node:fs';
import {rtGet} from '../src/bridge/roll20-rt.js';
const path='data/dm-poc/combat-rehearsal.json';
const j=JSON.parse(readFileSync(path,'utf8'));
if(j.pending||j.proposedCombat||j.setup!=='running'||j.combat.status!=='active'||j.combat.roster.find((a:any)=>a.id===j.combat.order[j.combat.turn]).side!=='player')throw Error('Not a clean player turn');
// Operator stopped session 15271 before this migration. Skip all paused diagnostic rolls.
j.since=Object.keys(await rtGet<any>('chat')).sort().at(-1);
writeFileSync(path,JSON.stringify(j,null,2));
if(existsSync('data/dm-poc/running.lock'))unlinkSync('data/dm-poc/running.lock');
console.log('Sample rolls skipped; saved turn preserved.');
process.exit(0);
