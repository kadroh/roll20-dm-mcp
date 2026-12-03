import {applyPacket} from './combat-defenses.mjs';
import { terrain } from './map-builder.mjs';
import {evaluatedDamage} from './combat-sheet-rolls.mjs';

const number = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max;
export function newCombat(roster) {
  if (roster.length !== 3 || roster.filter(a => a.side === 'player').length !== 2 || roster.filter(a => a.side === 'enemy').length !== 1) throw Error('Rehearsal requires two heroes and one enemy');
  if (new Set(roster.map(a => a.id)).size !== roster.length || new Set(roster.filter(a => a.side === 'player').map(a => a.playerId)).size !== 2) throw Error('Duplicate combatant or owner');
  for (const a of roster) if (!number(a.hp, 1, 1000) || !number(a.hpMax, a.hp, 1000) || !number(a.ac, 1, 50) || !number(a.bonus, -10, 30) || !number(a.damageBonus, 0, 30) || !number(a.initBonus, -10, 30)) throw Error('Unverified combat stats');
  return { status: 'initiative', roster: structuredClone(roster), initiatives: {}, order: [], turn: 0, round: 1, phase: 'attack', critical: false, events: [] };
}

export function addInitiative(state, actorId, total, key) {
  if (state.status !== 'initiative' || !number(total, -20, 60) || !state.roster.some(a => a.id === actorId)) throw Error('Unexpected initiative');
  if (state.events.includes(key) || state.initiatives[actorId] !== undefined) return false;
  state.events.push(key); state.initiatives[actorId] = total;
  if (Object.keys(state.initiatives).length === state.roster.length) {
    state.order = state.roster.map(a => a.id).sort((a,b) => state.initiatives[b] - state.initiatives[a] || a.localeCompare(b));
    state.status = 'active';
  }
  return true;
}
export const currentActor = state => state.roster.find(a => a.id === state.order[state.turn]);
function nextTurn(state) {
  state.phase = 'attack'; state.critical = false; delete state.targetId;
  if (state.roster.some(a => a.side === 'player' && a.hp === 0) || state.roster.every(a => a.side !== 'enemy' || a.hp === 0)) { state.status = 'complete'; return; }
  do { state.turn = (state.turn + 1) % state.order.length; if (state.turn === 0) state.round++; } while (currentActor(state).hp === 0);
}
export function resolveAttack(state, { actorId, targetId, die, total, key }) {
  if (state.events.includes(key)) return { duplicate: true };
  const actor = currentActor(state), target = state.roster.find(a => a.id === targetId);
  if (state.status !== 'active' || state.phase !== 'attack' || actor?.id !== actorId) throw Error('Not this actor’s attack turn');
  if (!target || target.side === actor.side || target.hp <= 0) throw Error('Invalid target');
  if (!number(die,1,20) || total !== die + actor.bonus) throw Error('Attack roll does not match verified bonus');
  state.events.push(key);
  const hit = die === 20 || (die !== 1 && total >= target.ac + (target.coverBonus ?? 0));
  if (hit) { state.phase = 'damage'; state.critical = die === 20; state.targetId = targetId; }
  else nextTurn(state);
  return { hit, critical: hit && die === 20 };
}
export function resolveDamage(state, { actorId, dice, total, key }) {
  if (state.events.includes(key)) return { duplicate: true };
  const actor = currentActor(state), target = state.roster.find(a => a.id === state.targetId);
  if (state.status !== 'active' || state.phase !== 'damage' || actor?.id !== actorId || !target) throw Error('No matching damage request');
  if (dice.length !== (actor.damageCount ?? 1) * (state.critical ? 2 : 1) || dice.some(d => !number(d,1,actor.damageSides ?? 6)) || total !== dice.reduce((a,b)=>a+b,0)+actor.damageBonus) throw Error('Damage roll does not match the requested dice and bonus');
  const packet = applyPacket(target,total,actor.damageType); state.events.push(key); nextTurn(state);
  return {targetId:target.id,...packet};
}
export function passTurn(state, actorId, key) {
  if (state.events.includes(key)) return false;
  if (state.status !== 'active' || state.phase !== 'attack' || currentActor(state)?.id !== actorId) throw Error('Cannot pass this turn');
  state.events.push(key); nextTurn(state); return true;
}

// Sheet damage is already evaluated (including critical dice); never double it here.
export function resolveSheetDamage(state,{actorId,roll,key}){
 if(state.events.includes(key))return {duplicate:true};
 const actor=currentActor(state),target=state.roster.find(a=>a.id===state.targetId);
 if(state.status!=='active'||state.phase!=='damage'||actor?.id!==actorId||!target)throw Error('No matching damage request');
 if(!actor.pendingWeaponRow||roll.rowId!==actor.pendingWeaponRow||roll.kind!=='damage'||roll.critical!==state.critical)throw Error('Damage does not match pending weapon hit');
 if(!Array.isArray(roll.components)||!roll.components.length||roll.components.length>12)throw Error('Invalid damage components');
 const total=roll.components.reduce((sum,c)=>{
  const checked=evaluatedDamage({resultType:'sum',total:c.total,rolls:[...c.groups.map(g=>({type:'R',sides:g.sides,results:g.dice.map(v=>({v}))})),{type:'M',expr:String(c.modifier)}]});
  return sum+checked.total;
 },0);
 if(total!==roll.total)throw Error('Damage total mismatch');
 const packet=applyPacket(target,total,actor.damageType);state.events.push(key);nextTurn(state);
 return {targetId:target.id,...packet};
}

export function pathToAdjacent(rows, start, target, occupied = [], maxSteps = 6) {
  const key = p => `${p.x},${p.y}`, blocked = new Set(occupied.map(key));
  const queue = [{ ...start, path: [] }], seen = new Set([key(start)]);
  while (queue.length) {
    const cell = queue.shift();
    if (Math.abs(cell.x-target.x)+Math.abs(cell.y-target.y) === 1) return cell.path;
    if (cell.path.length >= maxSteps) continue;
    for (const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const next = {x:cell.x+dx,y:cell.y+dy};
      if (!terrain[rows[next.y]?.[next.x]]?.walkable || seen.has(key(next)) || blocked.has(key(next)) || key(next) === key(target)) continue;
      seen.add(key(next)); queue.push({...next,path:[...cell.path,next]});
    }
  }
  return null;
}

// Only real Roll20 roll records are accepted. Typed totals never count as dice.
export function parseCombatRoll(message, expected) {
  if (!message || message.playerid === 'API' || message.whisper || message.whisperto || message.target || message.target_name) return null;
  let roll;
  if (message.type === 'rollresult') { try { roll = JSON.parse(message.content); } catch { return null; } }
  else if (message.type === 'general' && /Practice (Initiative|Attack|Damage|Critical)/.test(message.content)) {
    if (!Array.isArray(message.inlinerolls) || message.inlinerolls.length !== 1) return null;
    roll = message.inlinerolls[0].results;
  } else if (message.type === 'advancedroll') {
    const html = message.content;
    // Beacon's single normal roll card, including its evaluated base dice. Reject advantage,
    // multiple totals, damage bundles and unknown layouts instead of guessing.
    if (!html.includes('dnd-2024--roll') || !html.includes('result--Normal') || /result--(?:Advantage|Disadvantage)/i.test(html)) return null;
    const names = [...html.matchAll(/class="meta__character-name"[^>]*>([^<]+)</g)];
    if (names.length !== 1 || names[0][1].trim() !== expected.name) return null;
    const titles = [...html.matchAll(/class="header__title"[^>]*>([^<]+)</g)];
    const title = titles[0]?.[1] ?? '';
    if (expected.kind === 'initiative' ? !/initiative/i.test(title) : !/Practice Sword|Practice (Attack|Damage|Critical)/i.test(title)) return null;
    const totals = [...html.matchAll(/data-result="([+-]?\d+)"/g)];
    const base = [...html.matchAll(/data-rollname="Base"[^>]*>\s*(\d+)\s*</g)];
    if (totals.length !== 1 || base.length !== 1 || expected.count !== 1) return null;
    roll = { total: Number(totals[0][1]), rolls: [{type:'R',sides:expected.sides,dice:1,results:[{v:Number(base[0][1])}]}] };
  } else return null;
  const tag = String(message.origRoll ?? roll?.origRoll ?? '').match(/\[Practice (Initiative|Attack|Damage|Critical)\]/i)?.[1]?.toLowerCase();
  const wantedTag = expected.kind === 'damage' && expected.count === 2 ? 'critical' : expected.kind;
  if (tag && tag !== wantedTag) return null;
  const groups = roll?.rolls?.filter(r => r.type === 'R');
  if (!Array.isArray(groups) || groups.length !== 1 || roll.rolls.some(r => !['R','M','L'].includes(r.type))) return null;
  const group = groups[0];
  if (group.sides !== expected.sides || group.results?.length !== expected.count || group.results.some(r => r.d || !number(r.v,1,expected.sides))) return null;
  const dice = group.results.map(r=>r.v);
  if (!Number.isSafeInteger(roll.total) || roll.total !== dice.reduce((a,b)=>a+b,0)+expected.bonus) return null;
  return { dice, total: roll.total };
}

export async function journaledStep(journal, save, label, action) {
  if (journal.pending) throw Error('An earlier operation is uncertain; inspect before retrying');
  journal.pending = label; await save();
  const result = await action();
  journal.pending = null; await save(); return result;
}
