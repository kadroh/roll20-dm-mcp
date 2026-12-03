import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

export function sceneFiles(bundleId) {
  if (!/^[a-z0-9-]{1,40}$/.test(bundleId)) throw new Error('Invalid scene bundle');
  return { bundleId, bundle: resolve('../../outputs/adventure-maps', bundleId),
    publicationFile: resolve('data/map-publications', `adventure-${bundleId}`, 'publication.json') };
}

export function activeSceneFiles() {
  const path = 'data/dm-poc/active-scene.json';
  return sceneFiles(existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')).bundleId : 'drowsy-lantern');
}

export function loadActiveScene() {
  const files = activeSceneFiles();
  return { ...files, publication: JSON.parse(readFileSync(files.publicationFile, 'utf8')),
    map: JSON.parse(readFileSync(resolve(files.bundle, 'map-source.json'), 'utf8')) };
}
