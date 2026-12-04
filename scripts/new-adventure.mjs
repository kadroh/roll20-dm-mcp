// Start a new adventure: move the current story out of the way so the next DM loop begins fresh.
//
//   node scripts/new-adventure.mjs            archive and reset
//   node scripts/new-adventure.mjs --dry-run  only say what would move
//   node scripts/new-adventure.mjs --new-party  also forget the confirmed party (players join again)
//
// Moves data/dm-poc/memory.json (chat history, campaign memory, session, map look) and
// agent-combat.json into data/dm-poc/archive/<timestamp>/. Nothing is deleted, and nothing in
// Roll20 changes: tokens, pages and character sheets stay as they are. Character bindings and
// player-readiness receipts are kept, since the same characters carry on. The confirmed party is
// kept too (a fresh memory.json holding only the roster), so the next loop can open the adventure
// right after the readiness check; --new-party leaves it out. Refuses while a DM loop
// is running (running.lock). Then start the loop with DM_ADVENTURE set to the brief.
import { existsSync, mkdirSync, renameSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const STORY_FILES = ['memory.json', 'agent-combat.json'];

// What a new story keeps from the old one: who is playing, and which chat messages were already handled.
export function carriedOver(memory) {
  const group = memory?.session?.group;
  if (!group?.confirmed || !group.members?.length) return null;
  return { history: [], seen: memory.seen ?? [], session: { inbox: [], inFlight: null, pauseReason: null, partyRound: null,
    group: { members: group.members, confirmed: true, nextId: 1, pending: null }, knownPlayers: memory.session.knownPlayers ?? [] } };
}

export function archiveStory(root, { dryRun = false, now = new Date(), keepParty = true } = {}) {
  if (existsSync(join(root, 'running.lock'))) {
    throw new Error('A DM loop is running (data/dm-poc/running.lock). Stop it first; if none is running, the lock is stale: delete it.');
  }
  const combatPath = join(root, 'agent-combat.json');
  if (existsSync(combatPath)) {
    const combat = JSON.parse(readFileSync(combatPath, 'utf8'));
    if (combat?.phase && combat.phase !== 'none') throw new Error(`A fight is in progress (phase ${combat.phase}). End it before starting a new adventure.`);
  }
  const present = STORY_FILES.filter(name => existsSync(join(root, name)));
  const memoryPath = join(root, 'memory.json');
  const kept = keepParty && existsSync(memoryPath) ? carriedOver(JSON.parse(readFileSync(memoryPath, 'utf8'))) : null;
  const folder = join(root, 'archive', now.toISOString().replace(/[:.]/g, '-'));
  if (!dryRun && present.length) {
    mkdirSync(folder, { recursive: true });
    for (const name of present) renameSync(join(root, name), join(folder, name));
    if (kept) writeFileSync(memoryPath, JSON.stringify(kept, null, 2));
  }
  return { folder, moved: present, party: kept?.session.group.members.map(m => m.name) ?? [] };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dryRun = process.argv.includes('--dry-run'), keepParty = !process.argv.includes('--new-party');
  try {
    const { folder, moved, party } = archiveStory(resolve('data/dm-poc'), { dryRun, keepParty });
    if (!moved.length) console.log('No story files to archive; the next DM loop already starts fresh.');
    else console.log(`${dryRun ? 'Would move' : 'Moved'} ${moved.join(', ')} to ${folder}`);
    console.log(party.length ? `${dryRun ? 'Would keep' : 'Kept'} the confirmed party: ${party.join(', ')}` : 'No confirmed party kept: players say join party, then type party all in the DM window.');
    if (!dryRun) console.log('Start the DM loop with DM_ADVENTURE set to the adventure brief, e.g. DM_ADVENTURE=adventures/the-cold-forge.md');
  } catch (error) { console.error(error.message); process.exit(1); }
}
