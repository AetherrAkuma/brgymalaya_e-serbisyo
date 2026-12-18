const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const AdmZip=require('adm-zip');
const db=require('../config/db');
const {xamppRoot}=require('../config/env');
const {seal,open}=require('./fileCrypto');
const {verifyXamppConnection}=require('../config/xampp');
const BACKUP_DIR=path.join(__dirname,'..','backups');
const UPLOADS_DIR=path.join(__dirname,'..','uploads');
const allowed=/^backup_[0-9T.Z-]+\.zip$/;
fs.mkdirSync(BACKUP_DIR,{recursive:true});
let active=false;
function mysqlTool(name,args,input){
    const binary=path.join(xamppRoot,'mysql','bin',name+(process.platform==='win32'?'.exe':''));
    if(!fs.existsSync(binary))throw new Error('XAMPP database client tool not found.');
    return new Promise((resolve,reject)=>{
        const proc=spawn(binary,['--no-defaults','--host=127.0.0.1','--port=3306','--protocol=TCP','--user='+process.env.DB_USER,'--max-allowed-packet=64M',...args],{env:{...process.env,MYSQL_PWD:process.env.DB_PASSWORD||''},windowsHide:true,stdio:['pipe','pipe','pipe']});
        const chunks=[];proc.stdout.on('data',chunk=>chunks.push(chunk));proc.stderr.resume();
        proc.once('error',reject);proc.stdin.on('error',()=>{});
        proc.once('close',code=>code===0?resolve(Buffer.concat(chunks)):reject(new Error(name+' failed. Verify XAMPP privileges, connection and packet settings.')));
        proc.stdin.end(input);
    });
}
function safeEntries(zip){
    for(const entry of zip.getEntries()){
        const name=entry.entryName;
        if(name.includes('\\')||name.startsWith('/')||name.split('/').some(p=>p==='..')||(!name.startsWith('uploads/')&&name!=='backup.sql'))throw new Error('Invalid backup archive entry.');
    }
}
async function createBackupInternal(){
    await verifyXamppConnection(db);
    const filename='backup_'+new Date().toISOString().replace(/[:.]/g,'-')+'.zip';
    const destination=path.join(BACKUP_DIR,filename);
    const sql=await mysqlTool('mysqldump',['--single-transaction','--quick','--skip-lock-tables','--hex-blob','--skip-extended-insert','--default-character-set=utf8mb4',process.env.DB_NAME]);
    if(!sql.length)throw new Error('Database dump is empty.');
    const inner=new AdmZip();inner.addFile('backup.sql',sql);
    if(fs.existsSync(UPLOADS_DIR))inner.addLocalFolder(UPLOADS_DIR,'uploads');
    const outer=new AdmZip();outer.addFile('backup.enc',seal(inner.toBuffer(),'eserbisyo-backup-v2'));
    outer.addFile('README.txt',Buffer.from('E-Serbisyo encrypted database + legacy files backup. Restore using the original encryption key and the Super Admin console.'));
    const temp=destination+'.tmp';try{fs.writeFileSync(temp,outer.toBuffer(),{flag:'wx'});fs.renameSync(temp,destination);}finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}
    return {success:true,filename,path:destination};
}
async function createBackup(){
    if(active)throw new Error('Another backup or restore is in progress.');
    active=true;try{return await createBackupInternal();}finally{active=false;}
}
function listBackups(){
    return fs.readdirSync(BACKUP_DIR).filter(f=>allowed.test(f)).map(filename=>{const stat=fs.statSync(path.join(BACKUP_DIR,filename));return {filename,size:stat.size,createdAt:stat.mtime};}).sort((a,b)=>b.createdAt-a.createdAt);
}
function readBackup(filename){
    if(!allowed.test(filename))throw new Error('Invalid backup filename.');
    const outer=new AdmZip(path.join(BACKUP_DIR,filename));
    const encrypted=outer.getEntry('backup.enc');
    if(!encrypted)throw new Error('Legacy unencrypted backups require an offline manual restore. Create a new encrypted backup before using this utility.');
    const zip=new AdmZip(open(encrypted.getData(),'eserbisyo-backup-v2'));
    safeEntries(zip);
    const sql=zip.getEntry('backup.sql');if(!sql||!sql.getData().length)throw new Error('Backup contains no SQL dump.');
    return {zip,sql:sql.getData()};
}
async function restoreBackup(filename){
    if(active)throw new Error('Another backup or restore is in progress.');
    active=true;
    try{
        await verifyXamppConnection(db);
        const {zip,sql}=readBackup(filename);
        const safety=await createBackupInternal();
        try{
            await mysqlTool('mysql',['--binary-mode','--default-character-set=utf8mb4',process.env.DB_NAME],sql);
            for(const entry of zip.getEntries()){
                if(entry.isDirectory||!entry.entryName.startsWith('uploads/'))continue;
                const dest=path.resolve(UPLOADS_DIR,entry.entryName.slice('uploads/'.length));
                if(!dest.startsWith(path.resolve(UPLOADS_DIR)+path.sep))throw new Error('Invalid upload path.');
                fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,entry.getData());
            }
        }catch(e){throw new Error('Restore did not finish. Stop the application and review the pre-restore backup '+safety.filename+' before retrying.');}
        return {success:true,safetyBackup:safety.filename};
    }finally{active=false;}
}
function deleteBackup(filename){
    if(active)throw new Error('A backup or restore is in progress.');
    if(!allowed.test(filename))throw new Error('Invalid backup filename.');
    const file=path.join(BACKUP_DIR,filename);
    if(!fs.existsSync(file))return false;fs.unlinkSync(file);return true;
}
module.exports={createBackup,listBackups,restoreBackup,deleteBackup};
