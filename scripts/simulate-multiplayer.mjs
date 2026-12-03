import assert from 'node:assert/strict';
import { assessPlayerReadiness } from './player-readiness.mjs';
import { setParty } from './group-consent.mjs';
import { startPartyRound, collectPartyAction } from './party-round.mjs';
import { newCombat, addInitiative, resolveAttack, resolveDamage, currentActor } from './combat-controller.mjs';
import { resumeIssue } from './combat-board-policy.mjs';

class SimulatedTable {
  board = {group:{}, campaign:{playerpageid:'mill'}, page:{dynamic_lighting_enabled:true,daylight_mode_enabled:true}, tokens:{}, characters:{}, sheets:{}, receipts:{}};
  members = [];
  join(id, sight) {
    this.members.push({id,name:id});
    this.board.characters[id]={name:id,controlledby:id};
    this.board.tokens[id]={represents:id,layer:'objects',width:70,height:70,has_bright_light_vision:sight};
    this.board.sheets[id]={sheet:{sheetName:'dnd2024byroll20'},values:{hp_current:12,hp_max:12,ac:12,initiative_bonus:1}};
    setParty(this.board.group,this.members);
  }
  get readiness(){return assessPlayerReadiness(this.board);}
  confirm(id){
    const player=this.readiness.players.find(p=>p.playerId===id);
    assert.ok(player.structuralReady);
    this.board.receipts[id]={fingerprint:player.fingerprint};
  }
}

const table=new SimulatedTable();
table.join('River',true);
table.confirm('River');
assert.ok(table.readiness.ready);
table.join('Ash',undefined);
assert.equal(table.readiness.ready,false);
assert.match(table.readiness.players[1].problems.join(' '),/Vision/);
table.board.tokens.Ash.has_bright_light_vision=true;
table.confirm('Ash');
assert.ok(table.readiness.ready);
console.log('PASS Joining, missing vision and individual confirmations');

for(const order of [['River','Ash'],['Ash','River']]){
  let round=startPartyRound(table.members.map(m=>m.id));
  const send=id=>collectPartyAction(round,{playerid:id,who:id,key:id,content:'Inspect the bridge',timestamp:100});
  assert.equal(send(order[0]).ready,false);
  round=JSON.parse(JSON.stringify(round)); // reconnect with persisted round
  assert.equal(send(order[0]).accepted,false);
  assert.deepEqual(send(order[1]).messages.map(m=>m.playerid),['River','Ash']);
}
console.log('PASS Simultaneous actions in either delivery order and replay after reconnect');

const stats={hp:12,hpMax:12,ac:12,bonus:3,damageBonus:1,initBonus:1};
const combat=newCombat([...table.members.map(m=>({...stats,id:m.id,playerId:m.id,side:'player'})),{...stats,id:'Bandit',side:'enemy'}]);
for(const [id,total] of [['Ash',10],['Bandit',5],['River',18]])addInitiative(combat,id,total,id);
const attack=id=>resolveAttack(combat,{actorId:id,targetId:'Bandit',die:14,total:17,key:'attack'});
assert.throws(()=>attack('Ash'));
assert.ok(attack('River').hit);
const damage={actorId:'River',dice:[5],total:6,key:'damage'};
assert.equal(resolveDamage(combat,damage).after,6);
const saved=JSON.parse(JSON.stringify({pageId:'mill',combat}));
const live={pageId:'mill',hpById:{River:12,Ash:12,Bandit:6},tracker:[{id:'Ash',pr:10},{id:'Bandit',pr:5},{id:'River',pr:18}]};
assert.equal(resumeIssue(saved,live),null);
assert.equal(currentActor(saved.combat).id,'Ash');
assert.ok(resolveDamage(saved.combat,damage).duplicate);
live.hpById.Bandit=4;
assert.match(resumeIssue(saved,live),/HP/);
console.log('PASS Turn ownership, damage and reconnect with matching or changed HP');
