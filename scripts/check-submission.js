const {spawnSync}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const git=args=>spawnSync('git',args,{cwd:root,encoding:'utf8'});
const files=git(['ls-files']);
if(files.status!==0){console.error('Cannot inspect Git index. Run inside the repository.');process.exit(1);}
const tracked=files.stdout.trim().split(/\r?\n/);
const unsafe=tracked.filter(file=>/(^|\/)\.env(?:\.|$)/.test(file)&&!file.endsWith('.example')||file==='deployment.env'||file==='eserbisyo_db.sql'||/^server\/(backups|uploads|reviewer-data)\//.test(file)||/\.(pem|key)$/i.test(file));
const required=['README.md','start.bat','scripts/launch.js','scripts/setup-env.js','scripts/export-schema.js','database/eserbisyo_db.sql','server/schema.sql','server/migrations/003_default_settings.sql','server/scripts/seed-reviewer.js','server/.env.example','server/.env.brevo.local.example','client/.env.example','deployment.env.example','client/package-lock.json','server/package-lock.json','server/server.js','client/src/App.jsx'];
const missing=required.filter(file=>!tracked.includes(file));
const changed=git(['status','--porcelain']).stdout.trim();
if(unsafe.length){console.error('[BLOCKER] Tracked private files (remove from index without deleting local copies):');unsafe.forEach(file=>console.error('  '+file));}
if(missing.length){console.error('[BLOCKER] Required files not yet tracked:');missing.forEach(file=>console.error('  '+file));}
if(changed)console.warn('[WARNING] Working tree has uncommitted changes; GitHub clone will not contain them.');
const branch=git(['branch','--show-current']).stdout.trim();console.log('[INFO] Current branch:',branch);
console.log('[INFO] Submit the branch containing the final commit, not an older default branch.');
const schema=spawnSync(process.execPath,[path.join(root,'scripts','export-schema.js'),'--check'],{cwd:root,stdio:'inherit'});
if(unsafe.length||missing.length||changed||schema.status!==0){process.exitCode=1;}else console.log('[OK] Submission file audit passed. Run runtime tests separately.');
