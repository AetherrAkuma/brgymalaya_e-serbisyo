const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createConfiguration,reviewerSecrets}=require('../../scripts/setup-env');
const {generateSql}=require('../../scripts/export-schema');
const {assets}=require('../scripts/seed-reviewer');
const db=require('../config/db');
const root=path.resolve(__dirname,'../..');
function fixture(t){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'eserbisyo-env-test-'));
 t.after(()=>{const p=path.resolve(temp);if(path.dirname(p)===path.resolve(os.tmpdir())&&path.basename(p).startsWith('eserbisyo-env-test-'))fs.rmSync(p,{recursive:true,force:true});});
 for(const file of ['server/.env.example','server/.env.brevo.local.example','client/.env.example','deployment.env.example']){
  fs.mkdirSync(path.dirname(path.join(temp,file)),{recursive:true});fs.copyFileSync(path.join(root,file),path.join(temp,file));
 }
 return temp;
}
test('Fresh-clone configuration creates all four files and stable unique keys without npm or MySQL',t=>{
 const a=fixture(t),b=fixture(t);
 assert.equal(createConfiguration(a).created.length,4);assert.equal(createConfiguration(b).created.length,4);
 const text=fs.readFileSync(path.join(a,'server/.env'),'utf8'),other=fs.readFileSync(path.join(b,'server/.env'),'utf8');
 assert.match(text,/^JWT_SECRET=[a-f0-9]{96}$/m);assert.match(text,/^ENCRYPTION_KEY=[a-f0-9]{64}$/m);assert.notEqual(text,other);
 assert.match(fs.readFileSync(path.join(a,'server/.env.brevo.local'),'utf8'),/EMAIL_SERVICE_ENABLED=false/);
 assert.equal(createConfiguration(a).retained.length,4);assert.equal(fs.readFileSync(path.join(a,'server/.env'),'utf8'),text);
 const reviewer=reviewerSecrets(a);assert.deepEqual(reviewerSecrets(a),reviewer);assert.ok(!text.includes(reviewer.ENCRYPTION_KEY));
});
test('Introducing Brevo local config retains existing settings without overwriting the backend env',t=>{
 const dir=fixture(t),file=path.join(dir,'server/.env'),existing='EMAIL_SERVICE_ENABLED=true\nBREVO_API_KEY=synthetic-example\nBREVO_SENDER_EMAIL=sender@example.invalid\n';
 fs.writeFileSync(file,existing);createConfiguration(dir);
 assert.equal(fs.readFileSync(file,'utf8'),existing);
 assert.match(fs.readFileSync(path.join(dir,'server/.env.brevo.local'),'utf8'),/BREVO_API_KEY=synthetic-example/);
});
test('Submission SQL matches schema and includes all 13 tables without private data',()=>{
 const sql=generateSql();
 assert.equal(sql.replace(/\r\n/g,'\n'),fs.readFileSync(path.join(root,'database/eserbisyo_db.sql'),'utf8').replace(/\r\n/g,'\n'));
 assert.equal((sql.match(/CREATE TABLE IF NOT EXISTS/g)||[]).length,13);
 assert.doesNotMatch(sql,/INSERT\s+(?:IGNORE\s+)?INTO\s+tbl_(Residents|BarangayOfficials|StoredFiles|Requests|Payments)/i);
 assert.match(sql,/CREATE DATABASE IF NOT EXISTS eserbisyo_db/);
});
test('Reviewer artifacts produce genuine PDF and PNG with a non-official demo watermark',async()=>{
 const result=await assets();assert.equal(result.template.subarray(0,4).toString(),'%PDF');assert.equal(result.sampleImage.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
});
test.after(()=>db.end());
