import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { confinedAsset, importAdventureMap } from './adventure-map-import.mjs';
const file = process.argv[2];
if (!file) throw new Error('Provide a manifest filename under data/adventure-assets');
const root = resolve('data/adventure-assets');
const manifest = JSON.parse(readFileSync(confinedAsset(root, file), 'utf8'));
if (!/^[a-z0-9-]{1,40}$/.test(manifest.id)) throw new Error('Manifest needs a simple unique id');
console.log(await importAdventureMap(manifest, root, resolve('../../outputs/adventure-maps', manifest.id)));
