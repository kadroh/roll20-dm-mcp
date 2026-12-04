// The adventure brief: a GM-only Markdown file naming the setting, the hook, the secrets and how the
// story ends. DM_ADVENTURE points at it (relative to the repo, e.g. adventures/the-cold-forge.md).
// Both DMs get it: the agent DM's rules and the classic reply model, which also designs scene maps.
// Without DM_ADVENTURE nothing changes (a new story opens at the village inn, as before).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const ADVENTURE_MAX_CHARS = 12000;

export function loadAdventure(path = process.env.DM_ADVENTURE) {
  if (typeof path !== 'string' || !path.trim()) return null;
  const text = readFileSync(resolve(path.trim()), 'utf8').trim();
  if (!text) throw new Error(`The adventure brief ${path} is empty`);
  if (text.length > ADVENTURE_MAX_CHARS) throw new Error(`The adventure brief ${path} is over ${ADVENTURE_MAX_CHARS} characters; shorten it`);
  return text;
}

export function adventureSection(text) {
  if (!text) return '';
  return '\n\n## Adventure brief (GM only)\n\nRun this adventure. For a new story with no history, open with its opening scene; '
    + 'otherwise continue where the story is. Its secrets are for you: never reveal one before the players discover it in play, '
    + 'and never put one in a public memory record before then.\n\n' + text + '\n';
}
