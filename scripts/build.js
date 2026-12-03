import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { synchronous } from './google-transform.js';

await mkdir('dist',{recursive:true});
const sync=synchronous(await readFile('google/sync.js','utf8'),{helpers:true});
const database=synchronous(await readFile('google/database.js','utf8'));
const registration=synchronous(await readFile('registration.js','utf8'),{core:true});
const route=synchronous(await readFile('index.js','utf8'),{core:true});
const schema=await readFile('registration.sql','utf8');
const runtime=await readFile('google/runtime.gs','utf8');
const code=`// Generated from the Profile repository. No game runtime or game database.\n${sync}\nconst gasAll=Immediate.all;\nconst crypto={randomUUID:()=>Utilities.getUuid()};\nconst PROFILE_SCHEMA=${JSON.stringify(schema)};\n${database}\n${registration}\n${route}\n${runtime}`;
await writeFile('dist/Code.gs',code);
await writeFile('dist/manifest.json',JSON.stringify({sha256:createHash('sha256').update(code).digest('hex'),bytes:Buffer.byteLength(code)},null,2)+'\n');
console.log('Profile build:',Buffer.byteLength(code),'bytes');
