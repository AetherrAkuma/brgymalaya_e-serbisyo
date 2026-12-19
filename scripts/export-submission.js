const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const target=path.join(root,'submission-clean');
if(fs.existsSync(target))throw Error('submission-clean already exists. Rename it before exporting a new snapshot.');
const result=spawnSync('git',['ls-files','-z','--cached','--others','--exclude-standard'],{cwd:root,encoding:'utf8'});
if(result.status!==0)throw Error('Run inside the original Git repository.');
const rootFiles=new Set(['.gitignore','start.bat','deployment.env.example','Final Document-1-81 (1).pdf']);
function allowed(file){
 if(/(^|\/)\.env(?:\.|$)/.test(file)&&!file.endsWith('.example'))return false;
 if(/(^|\/)(node_modules|dist|build|backups|uploads|reviewer-data|coverage)(\/|$)/i.test(file))return false;
 if(/\.(zip|exe|pem|key|log)$/i.test(file)||file==='server/test-qr-seed.js')return false;
 if(file==='database/eserbisyo_db.sql')return true;
 if(file.endsWith('.sql')&&!/^server\/(schema\.sql|migrations\/[^/]+\.sql)$/.test(file))return false;
 return rootFiles.has(file)||/^[^/]+\.md$/i.test(file)||/^(client|server|scripts)\//.test(file);
}
const files=[...new Set(result.stdout.split('\0').filter(Boolean))].filter(allowed);
for(const file of ['README.md','start.bat','client/package-lock.json','server/package-lock.json','database/eserbisyo_db.sql','scripts/setup-env.js','server/scripts/seed-reviewer.js'])if(!files.includes(file))throw Error('Missing required source: '+file);
fs.mkdirSync(target);
for(const file of files){
 const source=path.resolve(root,file),destination=path.resolve(target,file);
 if(!source.startsWith(root+path.sep)||!destination.startsWith(target+path.sep))throw Error('Unsafe path: '+file);
 if(!fs.existsSync(source))continue;
 const stat=fs.lstatSync(source);
 if(!stat.isFile()||stat.isSymbolicLink())throw Error('Unexpected non-file: '+file);
 fs.mkdirSync(path.dirname(destination),{recursive:true});
 fs.copyFileSync(source,destination,fs.constants.COPYFILE_EXCL);
}
console.log('[OK] Created '+target+' from '+files.length+' source paths; no Git history, private configuration, backups, or legacy dump.');
console.log('Review the files, then initialize a NEW Git repository here. Do not push to a repository that contains private history.');
