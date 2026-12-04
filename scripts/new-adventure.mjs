// Start a new adventure: move the current story out of the way so the next DM loop begins fresh.
//
//   node scripts/new-adventure.mjs            archive and reset
//   node scripts/new-adventure.mjs --dry-run  only say what would move
//
// Moves data/dm-poc/memory.json (chat history, campaign memory, session, map look) and
// agent-combat.json into data/dm-poc/archive/<timestamp>/. Nothing is deleted, and nothing in
// Roll20 changes: tokens, pages and character sheets stay as they are. Character bindings and
// player-readiness receipts are kept, since the same characters carry on. Refuses while a DM loop
// is running (running.lock). Then start the loop with DM_ADVENTURE set to the brief.
import { existsSync, mkdirSync, renameSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const STORY_FILES = ['memory.json', 'agent-combat.json'];

export function archiveStory(root, { dryRun = false, now = new Date() } = {}) {
  if (existsSync(join(root, 'running.lock'))) {
    throw new Error('A DM loop is running (data/dm-poc/running.lock). Stop it first; if none is running, the lock is stale: delete it.');
  }
  const combatPath = join(root, 'agent-combat.json');
  if (existsSync(combatPath)) {
    const combat = JSON.parse(readFileSync(combatPath, 'utf8'));
    if (combat?.phase && combat.phase !== 'none') throw new Error(`A fight is in progress (phase ${combat.phase}). End it before starting a new adventure.`);
  }
  const present = STORY_FILES.filter(name => existsSync(join(root, name)));
  const folder = join(root, 'archive', now.toISOString().replace(/[:.]/g, '-'));
  if (!dryRun && present.length) {
    mkdirSync(folder, { recursive: true });
    for (const name of present) renameSync(join(root, name), join(folder, name));
  }
  return { folder, moved: present };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dryRun = process.argv.includes('--dry-run');
  try {
    const { folder, moved } = archiveStory(resolve('data/dm-poc'), { dryRun });
    if (!moved.length) console.log('No story files to archive; the next DM loop already starts fresh.');
    else console.log(`${dryRun ? 'Would move' : 'Moved'} ${moved.join(', ')} to ${folder}`);
    if (!dryRun) console.log('Start the DM loop with DM_ADVENTURE set to the adventure brief, e.g. DM_ADVENTURE=adventures/the-cold-forge.md');
  } catch (error) { console.error(error.message); process.exit(1); }
}
