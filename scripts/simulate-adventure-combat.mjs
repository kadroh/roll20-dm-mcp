import {applyEncounterEvent as apply} from './encounter-events.mjs';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,renameSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

const dir=process.argv[2]||mkdtempSync(join(tmpdir(),'mill-encounter-'));
const path=join(dir,'encounter.json');
const last={id:'yield',actor:'Scout',kind:'surrender'};
if(process.argv[2]){
  const saved=JSON.parse(readFileSync(path,'utf8'));
  assert.deepEqual(apply(saved,last),saved);
  assert.equal(saved.phase,'exploration');
  assert.deepEqual(saved.outcome,{eventId:'yield',surrendered:['Scout'],defeated:['Guard']});
  assert.deepEqual(saved.roster.map(a=>a.hp),[15,6,0,8]);
  assert.equal(saved.roster[0].resources.potion,0);
}else{
 try{
  const roster=['River','Ash','Guard','Scout'].map((id,i)=>({id,side:i<2?'player':'enemy',hp:[15,8,4,10][i],hpMax:15,ac:12,resources:{potion:1}}));
  roster[0].attacksPerAction=2;
  let state={phase:'exploration',order:['River','Guard','Scout','Ash'],roster};
  function event(kind,actor,extra={}){
    state=apply(state,{kind,actor,id:String(state.processed?.length??0),...extra});
    writeFileSync(path+'.tmp',JSON.stringify(state));renameSync(path+'.tmp',path);
  }
  function hit(actor,target,amount){event('attack',actor,{target,die:15,bonus:3,damage:[{type:'slashing',amount}]});}
  event('hostileAction','River',{target:'Guard'});
  event('startTurn','River');hit('River','Guard',4);hit('River','Scout',2);
  event('startTurn','Scout');hit('Scout','Ash',8);
  event('startTurn','Ash');event('deathSave','Ash',{die:7});
  event('startTurn','River');event('heal','River',{target:'Ash',resource:'potion',amount:6});
  event('surrender','Scout',last);
  const restart=spawnSync(process.execPath,[process.argv[1],dir],{encoding:'utf8'});
  assert.equal(restart.status,0,restart.stderr);
  console.log('PASS Two heroes, split attacks, knockout, healing, surrender, exploration and fresh-process recovery');
 }finally{rmSync(dir,{recursive:true,force:true});}
}
