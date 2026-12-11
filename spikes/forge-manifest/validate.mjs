import { createRequire } from 'module';
const root = process.env.HOME + '/.nvm/versions/node/v24.24.0/lib/node_modules/@forge/cli/node_modules/@forge/manifest/out/index.js';
const m = await import(root);
const r = await m.validate(false, process.argv[2]);
console.log(JSON.stringify({ success: r.success, errors: r.errors?.map(e=>({message:e.message, reference:e.reference?.slice?.(0,200), level:e.level, name: e.errorName})) , manifest: undefined }, null, 1).slice(0, 6000));
