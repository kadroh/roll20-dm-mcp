import 'dotenv/config';
import {relayCommand} from '../src/bridge/roll20.js';
const attrs:any=await relayCommand({action:'getCharacterAttributes',charId:'-P7KdbPX3bcZcIDcazHW',__forceMod:true});
console.log(JSON.stringify(Object.fromEntries(Object.entries(attrs).filter(([k,v])=>/weapon|attack|damage|greataxe/i.test(k)||/greataxe/i.test(String(v)))),null,2));
process.exit(0);
