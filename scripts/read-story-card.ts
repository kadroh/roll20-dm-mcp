import 'dotenv/config';
import {rtGet} from '../src/bridge/roll20-rt.js';
import {getActiveCampaign} from '../src/registry/campaigns.js';
const key=process.argv[2];
if(!/^[a-zA-Z0-9_-]{20}$/.test(key)||getActiveCampaign().roll20CampaignId!=='22248465')process.exit(1);
const m:any=await rtGet('chat/'+key);
console.log(JSON.stringify({type:m.type,content:m.content,origRoll:m.origRoll,playerid:m.playerid,rolls:m.rolls,action:m.action,characterId:m.characterId,rolledByCharacterId:m.rolledByCharacterId,secret:m.secret,whisper:m.whisper,target:m.target,secrecy:m.secrecy,whisperto:m.whisperto,target_name:m.target_name}));
process.exit(0);
