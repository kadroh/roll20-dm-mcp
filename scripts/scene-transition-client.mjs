import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function runMapTransition(command, signal) {
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('./transition-map.ts', import.meta.url))],
      { cwd: fileURLToPath(new URL('../', import.meta.url)), windowsHide: true, timeout: 190000, maxBuffer: 128000, signal },
      (error, stdout) => {
        let result;
        try { result = JSON.parse(stdout.trim().split('\n').at(-1)); } catch { /* Never forward raw subprocess errors or credential details. */ }
        if (error || !result?.ok) return reject(Object.assign(new Error(result?.reason ?? 'Map preparation or activation was interrupted. Inspect data/scene-transitions before retrying.'),
          { safeToRetry: result?.safeToRetry === true }));
        resolve(result);
      });
    child.stdin.on('error', () => reject(new Error('Map transition input closed')));
    child.stdin.end(JSON.stringify(command));
  });
}

export const automaticMapProtocol = 'For an APPROVED group travel or scene_change only, mapRequest MUST contain a new {layout:...} matching the approved destination, public story details and group member count. Include exactly one player spawn per confirmed group member, and only NPCs/enemies already established at that destination. Vary geography for the actual scene; do not reuse the previous map. The controller stages this map and switches only after validation; your narration is held until the switch verifies. Do not claim player token movement or map publication yourself. Other map requests remain local previews. Rest/time-skip/group commitments do not automatically replace the map.';
