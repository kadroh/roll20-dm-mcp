import { attack } from './dm-combat.mjs';

// A preview never changes the supplied encounter or contacts Roll20.
export function previewAttack(state, action) {
  const proposed = structuredClone(state);
  const result = attack(proposed, action);
  const actor = state.roster.find(member => member.id === action.actorId);
  const target = state.roster.find(member => member.id === action.targetId);
  return {
    action: structuredClone(action), result, proposed,
    summary: `${actor.id} attacks ${target.id}: ${action.die} + ${action.bonus} = ${action.die + action.bonus} versus AC ${target.ac}. ` +
      `${result.hit ? 'Hit' : 'Miss'}${result.critical ? ' (critical; supplied damage must already include critical dice)' : ''}. ` +
      `Proposed HP: ${result.before} -> ${result.after}. ` +
      (proposed.status === 'complete' ? 'Encounter complete.' : `Next: ${proposed.roster[proposed.turn].id}, round ${proposed.round}.`),
  };
}
