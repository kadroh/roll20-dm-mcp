import 'dotenv/config';
import {createInterface} from 'node:readline/promises';
import {readFileSync, existsSync, writeFileSync, renameSync, openSync, closeSync, unlinkSync, mkdirSync} from 'node:fs';
import {rtGet} from '../src/bridge/roll20-rt.js';
import {relayCommand} from '../src/bridge/roll20.js';
import {getActiveCampaign} from '../src/registry/campaigns.js';

const prompt = createInterface({input:process.stdin, output:process.stdout});
const ask = async (label:string) => (await prompt.question(label)).trim();
async function configure() {
  if (getActiveCampaign().roll20CampaignId !== '22248465') throw Error('Wrong campaign.');
  const characters = await rtGet('characters') as Record<string,{name:string,archived?:boolean}>;
  const entries = Object.entries(characters).filter(([,c]) => !c.archived);
  entries.forEach(([,c],i) => console.log(i+1, c.name));
  const selected = entries[Number(await ask('Character number: '))-1];
  if (!selected) throw Error('Unknown character.');
  const [charId] = selected;
  const choice = await ask('Configure spell, potion, cure, or cure LEVEL (1-9)? ');
  const cure = /^cure(?: ([1-9]))?$/.exec(choice);
  const level = Number(cure?.[1] ?? 1);
  const kind = cure ? 'cure' : choice;
  if (!['spell','cure','potion'].includes(kind)) throw Error('Choose spell, healing spell, cure or potion.');
  const labels = kind === 'spell' ? {slot:'remaining level 3 spell slots', dc:'spell save DC'} : kind==='cure' ? {[level===3?'slot':'slot'+level]:'remaining level '+level+' spell slots',spellMod:'spellcasting ability modifier'} : {potion:'available healing potion count'};
  const updates: Record<string,string> = {};
  for (const [key,label] of Object.entries(labels)) {
    const field = await ask('Exact sheet field name for '+label+': ');
    if (!/^[\w.-]{1,120}$/.test(field)) throw Error('Invalid field name.');
    const expected = await ask('Current value shown on the sheet for '+label+': ');
    const data = await relayCommand<any>({action:'getSheetItem',charId,names:[field],__forceMod:true});
    const actual = data.values?.[field];
    if (!(key==='spellMod'?/^[+-]?\d+$/:/^\d+$/).test(expected) || !Number.isSafeInteger(actual) || actual !== Number(expected) ||
        (key === 'dc' && actual < 1) || data.failed?.includes(field)) throw Error('Sheet value could not be verified.');
    updates[key] = field;
  }
  mkdirSync('data/dm-poc',{recursive:true});
  const path = 'data/dm-poc/spell-fields.json';
  const lock = openSync(path+'.lock','wx');
  try {
    const all = existsSync(path) ? JSON.parse(readFileSync(path,'utf8')) : {};
    const fields = {...all[charId], ...updates};
    if (new Set(Object.values(fields)).size !== Object.keys(fields).length) throw Error('Each resource needs a distinct field.');
    all[charId] = fields;
    writeFileSync(path+'.tmp', JSON.stringify(all,null,2));
    renameSync(path+'.tmp',path);
  } finally { closeSync(lock); unlinkSync(path+'.lock'); }
  console.log('Verified and saved locally for '+selected[1].name+'.');
}
try { await configure(); } catch { console.error('Setup did not finish. Check the connection, field names and displayed values.'); process.exitCode=1; }
finally { prompt.close(); }
