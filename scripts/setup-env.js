const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');

const files=[
    ['server/.env','server/.env.example'],
    ['client/.env','client/.env.example'],
    ['deployment.env','deployment.env.example'],
    ['server/.env.brevo.local','server/.env.brevo.local.example']
];
function writeMissing(file,content){
    try{fs.writeFileSync(file,content,{flag:'wx',mode:0o600});return true;}
    catch(e){if(e.code==='EEXIST')return false;throw e;}
}
function createConfiguration(root){
    const created=[],retained=[];
    for(const [target,example] of files){
        const filename=path.join(root,target);
        if(fs.existsSync(filename)){retained.push(target);continue;}
        let content=fs.readFileSync(path.join(root,example),'utf8');
        if(target==='server/.env'){
            // Generate once; never rotate existing database encryption material automatically.
            if(!/^JWT_SECRET=.*$/m.test(content)||!/^ENCRYPTION_KEY=.*$/m.test(content))throw Error('Backend .env.example is missing secret placeholders.');
            content=content.replace(/^JWT_SECRET=.*$/m,'JWT_SECRET='+crypto.randomBytes(48).toString('hex')).replace(/^ENCRYPTION_KEY=.*$/m,'ENCRYPTION_KEY='+crypto.randomBytes(32).toString('hex'));
        }
        if(target==='server/.env.brevo.local'){
            // Preserve any earlier Brevo setup stored in the backend env when introducing the private file.
            const legacy=fs.readFileSync(path.join(root,'server','.env'),'utf8');
            const names=['EMAIL_SERVICE_ENABLED','BREVO_API_KEY','BREVO_SENDER_EMAIL','BREVO_SENDER_NAME'];
            for(const name of names){
                const pattern=new RegExp('^'+name+'=.*$','m');
                const previous=legacy.match(pattern)?.[0];
                if(previous)content=pattern.test(content)?content.replace(pattern,()=>previous):content.trimEnd()+'\n'+previous+'\n';
            }
        }
        if(writeMissing(filename,content))(created.push(target));else retained.push(target);
    }
    return {created,retained};
}
function reviewerSecrets(root){
    const file=path.join(root,'server','.env.reviewer.local');
    writeMissing(file,'JWT_SECRET='+crypto.randomBytes(48).toString('hex')+'\nENCRYPTION_KEY='+crypto.randomBytes(32).toString('hex')+'\n');
    const content=fs.readFileSync(file,'utf8');
    const jwt=content.match(/^JWT_SECRET=([a-f0-9]{96})\r?$/m)?.[1];
    const key=content.match(/^ENCRYPTION_KEY=([a-f0-9]{64})\r?$/m)?.[1];
    if(!jwt||!key)throw Error('Invalid private reviewer keys; restore the original reviewer configuration.');
    return {JWT_SECRET:jwt,ENCRYPTION_KEY:key};
}
module.exports={createConfiguration,reviewerSecrets};
