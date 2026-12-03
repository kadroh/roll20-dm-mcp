function integer(value, label, minimum, maximum) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) throw new Error(`Invalid ${label}`);
}

export function createEncounter(combatants) {
  if (!Array.isArray(combatants) || combatants.length < 2 || combatants.length > 12) throw new Error('Use 2–12 combatants');
  const ids = new Set();
  const roster = combatants.map(combatant => {
    if (!combatant.id || ids.has(combatant.id)) throw new Error('Combatant IDs must be unique');
    ids.add(combatant.id);
    integer(combatant.hpMax, 'maximum HP', 1, 1000);
    integer(combatant.hp, 'HP', 1, combatant.hpMax);
    integer(combatant.ac, 'AC', 1, 50);
    integer(combatant.initiative, 'initiative', -100, 100);
    if (!['player', 'enemy'].includes(combatant.side)) throw new Error('Invalid combatant side');
    return { ...combatant };
  }).sort((first, second) => second.initiative - first.initiative || first.id.localeCompare(second.id));
  if (new Set(roster.map(combatant => combatant.side)).size !== 2) throw new Error('Both sides required');
  return { roster, turn: 0, round: 1, status: 'active', events: [] };
}

export function attack(state, action) {
  if (state.status !== 'active') throw new Error('Combat is stopped or complete');
  if (!action.id || state.events.includes(action.id)) throw new Error('Duplicate or missing action ID');
  const actor = state.roster[state.turn];
  const target = state.roster.find(combatant => combatant.id === action.targetId);
  if (actor.id !== action.actorId || actor.hp <= 0) throw new Error('Not this actor’s turn');
  if (!target || target.hp <= 0 || target.side === actor.side) throw new Error('Invalid target');
  integer(action.die, 'd20', 1, 20);
  integer(action.bonus, 'attack bonus', -100, 100);
  integer(action.damage, 'rolled damage', 0, 1000);
  const hit = action.die === 20 || (action.die !== 1 && action.die + action.bonus >= target.ac);
  const before = target.hp;
  if (hit) target.hp = Math.max(0, target.hp - action.damage);
  state.events.push(action.id);
  const activeSides = new Set(state.roster.filter(combatant => combatant.hp > 0).map(combatant => combatant.side));
  if (activeSides.size < 2) state.status = 'complete';
  else {
    do {
      state.turn = (state.turn + 1) % state.roster.length;
      if (state.turn === 0) state.round++;
    } while (state.roster[state.turn].hp <= 0);
  }
  return { hit, critical: action.die === 20, before, after: target.hp, status: state.status };
}

export function stopEncounter(state) {
  state.status = 'stopped';
}
