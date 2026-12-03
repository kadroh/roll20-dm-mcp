import { createEncounter } from './dm-combat.mjs';
import { previewAttack } from './dm-combat-preview.mjs';

console.log('OFFLINE COMBAT REHEARSAL — invented stats and fixed dice, no live game connection.\n');
let state = createEncounter([
  { id: 'Practice Hero', side: 'player', hp: 15, hpMax: 15, ac: 14, initiative: 16 },
  { id: 'Practice Bandit', side: 'enemy', hp: 7, hpMax: 7, ac: 12, initiative: 10 },
]);
const actions = [
  { id: 'practice-1', actorId: 'Practice Hero', targetId: 'Practice Bandit', die: 12, bonus: 2, damage: 3 },
  { id: 'practice-2', actorId: 'Practice Bandit', targetId: 'Practice Hero', die: 5, bonus: 2, damage: 3 },
  { id: 'practice-3', actorId: 'Practice Hero', targetId: 'Practice Bandit', die: 18, bonus: 2, damage: 4 },
];
for (const action of actions) {
  const preview = previewAttack(state, action);
  console.log(preview.summary);
  // Advance only this in-memory demonstration, never a live sheet.
  state = preview.proposed;
}
console.log('\nNo HP, tokens, chat, story memory or credentials were read or changed.');
console.log('Simplified combat only: no death saves, temporary HP, conditions, advantage or multiattack.');
