const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const net=require('node:net');
const crypto=require('node:crypto');
const {spawn,spawnSync}=require('node:child_process');
const mysql=require('../node_modules/mysql2/promise');
const root=process.env.XAMPP_ROOT||'C:\\xampp';
const bin=path.join(root,'mysql','bin');
const port=3456;
const password=crypto.randomBytes(16).toString('hex');
const dbName='eserbisyo_isolated_test';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function available(port){return new Promise(resolve=>{const s=net.createServer();s.once('error',()=>resolve(false));s.listen(port,'127.0.0.1',()=>s.close(()=>resolve(true)));});}
async function retry(fn){let last;for(let i=0;i<80;i++){try{return await fn();}catch(e){last=e;await wait(250);}}throw last;}
async function main(){
 if(!await available(3306)||!await available(port))throw Error('Isolated test requires free ports 3306 and 3456; no existing service will be stopped.');
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'eserbisyo-isolated-'));
 const env={...process.env,DB_HOST:'127.0.0.1',DB_PORT:'3306',DB_USER:'root',DB_PASSWORD:password,DB_NAME:dbName,XAMPP_ROOT:root,PORT:String(port),JWT_SECRET:crypto.randomBytes(48).toString('hex'),ENCRYPTION_KEY:crypto.randomBytes(32).toString('hex'),EMAIL_SERVICE_ENABLED:'false',PUBLIC_BASE_URL:'https://eserbisyo.ragetech.dev',ESERBISYO_DEV_FRONTEND:'0'};
 let sql,server,conn,verified=false,logs='';
 const observe=child=>{child.stdout?.on('data',v=>logs=(logs+v).slice(-10000));child.stderr?.on('data',v=>logs=(logs+v).slice(-10000));};
 try{
  const init=spawnSync(path.join(bin,'mysql_install_db.exe'),['--datadir='+temp,'--port=3306','--password='+password,'--skip-networking=0'],{encoding:'utf8',windowsHide:true,timeout:60000});
  assert.equal(init.status,0,'Isolated XAMPP initialization failed: '+init.stderr);
  sql=spawn(path.join(bin,'mysqld.exe'),['--no-defaults','--standalone','--console','--basedir='+path.join(root,'mysql'),'--datadir='+temp,'--bind-address=127.0.0.1','--port=3306','--max-allowed-packet=32M'],{windowsHide:true,stdio:['ignore','pipe','pipe']});observe(sql);
  conn=await retry(()=>mysql.createConnection({host:'127.0.0.1',port:3306,user:'root',password,connectTimeout:1000}));
  const [[info]]=await conn.query('SELECT @@datadir AS directory');
  assert.equal(path.resolve(info.directory).toLowerCase(),path.resolve(temp).toLowerCase(),'Refusing to modify any non-test database');
  verified=true;
  // Import the actual submission SQL on the verified disposable instance; never use a live data directory.
  const submission=fs.readFileSync(path.resolve(__dirname,'../../database/eserbisyo_db.sql'),'utf8');
  for(const statement of submission.replace(/^\s*--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean))await conn.query(statement);
  const [tables]=await conn.query('SHOW TABLES FROM eserbisyo_db');assert.equal(tables.length,13);
  const setupEnv={...env,DB_NAME:'eserbisyo_db'};
  function setupScript(file,args,childEnv){
   const result=spawnSync(process.execPath,[file,...args],{cwd:path.join(__dirname,'..'),env:childEnv,encoding:'utf8',timeout:60000});
   assert.equal(result.status,0,file+' failed: '+result.stderr);return result.stdout;
  }
  const bootstrapArgs=['superadmin','admin@example.invalid','--confirm','--if-empty'];
  assert.match(setupScript('scripts/bootstrap-admin.js',bootstrapArgs,setupEnv),/Temporary password:/);
  assert.match(setupScript('scripts/bootstrap-admin.js',bootstrapArgs,setupEnv),/Existing official accounts retained/);
  const [[officialCount]]=await conn.query('SELECT COUNT(*) AS n FROM eserbisyo_db.tbl_BarangayOfficials');assert.equal(officialCount.n,1);
  const reviewerEnv={...env,DB_NAME:'eserbisyo_reviewer',ESERBISYO_REVIEWER:'1',RUN_CRON:'false',JWT_SECRET:crypto.randomBytes(48).toString('hex'),ENCRYPTION_KEY:crypto.randomBytes(32).toString('hex')};
  setupScript('scripts/ensure-db.js',[],reviewerEnv);
  setupScript('scripts/migrate.js',[],reviewerEnv);
  assert.match(setupScript('scripts/seed-reviewer.js',[],reviewerEnv),/Synthetic local accounts/);
  assert.match(setupScript('scripts/seed-reviewer.js',[],reviewerEnv),/Existing reviewer records retained/);
  const [[reviewer]]=await conn.query('SELECT (SELECT COUNT(*) FROM eserbisyo_reviewer.tbl_BarangayOfficials) AS staff,(SELECT COUNT(*) FROM eserbisyo_reviewer.tbl_Residents) AS residents,(SELECT COUNT(*) FROM eserbisyo_reviewer.tbl_DocumentTypes) AS types,(SELECT COUNT(*) FROM eserbisyo_reviewer.tbl_StoredFiles) AS assets');
  assert.deepEqual(reviewer,{staff:5,residents:1,types:3,assets:3});
  console.log('PASS: clean SQL import, fresh administrator bootstrap, separate reviewer database and idempotent seed.');
  await conn.query('CREATE DATABASE '+dbName+' CHARACTER SET utf8mb4');
  await conn.query('USE '+dbName);
  const migration=spawnSync(process.execPath,['scripts/migrate.js'],{cwd:path.join(__dirname,'..'),env,encoding:'utf8',timeout:60000});
  assert.equal(migration.status,0,migration.stdout+migration.stderr);
  const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
  const pass='Test-only-password!22';
  for(const [name,role] of [['super','Super Admin'],['captain','Captain'],['secretary','Secretary'],['treasurer','Treasurer']])await conn.execute('INSERT INTO tbl_BarangayOfficials (official_id,full_name,email_official,username,password_hash,role,require_password_change) VALUES (?,?,?,?,?,?,0)',[name,name,name+'@example.test',name,hash(pass),role]);
  server=spawn(process.execPath,['server.js'],{cwd:path.join(__dirname,'..'),env,windowsHide:true,stdio:['ignore','pipe','pipe']});observe(server);
  const base='http://127.0.0.1:'+port+'/api/v1';
  let assertions=0;
  async function api(route,status,{method='GET',token,body}={}){
   const headers={};if(token)headers.Authorization='Bearer '+token;if(body&&!(body instanceof FormData)){headers['Content-Type']='application/json';body=JSON.stringify(body);}
   const response=await fetch(base+route,{method,headers,body,signal:AbortSignal.timeout(10000)});
   const data=await response.json();assert.equal(response.status,status,route+' '+JSON.stringify(data));assertions++;return data;
  }
  await retry(()=>api('/health/db',200));
  async function login(name,status=200){return (await api('/auth/login',status,{method:'POST',body:{email_or_username:name,password:pass}})).token;}
  const superToken=await login('super'),captain=await login('captain'),secretary=await login('secretary'),treasurer=await login('treasurer');
  await api('/admin/residents',401);
  const fields={first_name:'Synthetic',middle_name:'',last_name:'Resident',date_of_birth:'2000-01-01',civil_status:'Single',address_street:'1 Test Street',email_address:'resident@example.test',contact_number:'09123456789',password:pass};
  function registration(overrides={}){const f=new FormData();for(const [k,v] of Object.entries({...fields,...overrides}))f.append(k,v);f.append('id_proof_image',new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR7sAAAAASUVORK5CYII=','base64')],{type:'image/png'}),'id.png');return f;}
  await api('/auth/resident/register',400,{method:'POST',body:registration({date_of_birth:'2099-01-01'})});
  const reg=await api('/auth/resident/register',201,{method:'POST',body:registration()});
  await api('/auth/resident/register',409,{method:'POST',body:registration()});
  await login(fields.email_address,403);
  await api('/admin/residents/'+reg.resident_id+'/status',200,{method:'PUT',token:secretary,body:{account_status:'Active'}});
  const resident=await login(fields.email_address);
  await api('/admin/residents',403,{token:resident});
  await api('/residents/me/profile',200,{token:resident});
  const [[stored]]=await conn.execute('SELECT contact_number,id_proof_image FROM tbl_Residents WHERE resident_id=?',[reg.resident_id]);assert.notEqual(stored.contact_number,fields.contact_number);
  const [[file]]=await conn.execute('SELECT content FROM tbl_StoredFiles WHERE file_id=?',[stored.id_proof_image]);assert.equal(file.content.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')),false);
  await api('/admin/document-types',403,{method:'POST',token:resident,body:{type_name:'Test',base_fee:25}});
  await api('/admin/document-types',400,{method:'POST',token:captain,body:{type_name:'Test',base_fee:-1}});
  await api('/admin/document-types',201,{method:'POST',token:captain,body:{type_name:'Test Clearance',base_fee:25,validity_days:180}});
  const types=await api('/public/document-types',200);assert.equal(types.data.length,1);
  const requestData={doc_type_id:types.data[0].doc_type_id,purpose:'Synthetic integration check'};
  const request=await api('/requests',201,{method:'POST',token:resident,body:requestData});
  await api('/requests',403,{method:'POST',token:resident,body:requestData});
  await api('/admin/requests/'+request.request_id+'/history',200,{token:captain});
  await api('/requests/'+request.request_id+'/cancel',200,{method:'PUT',token:resident});
  await api('/admin/settings/resident_registration_enabled',200,{method:'PUT',token:superToken,body:{setting_value:'false'}});
  await api('/auth/resident/register',403,{method:'POST',body:registration({email_address:'other@example.test',last_name:'Other'})});
  await api('/admin/settings/resident_registration_enabled',200,{method:'PUT',token:superToken,body:{setting_value:'true'}});
  await api('/admin/analytics?from=2020-01-01&to=2030-01-01',200,{token:captain});
  await api('/payments/queue',200,{token:treasurer});
  const [[audit]]=await conn.query("SELECT COUNT(*) AS n FROM tbl_AuditLogs WHERE action_type IN ('REGISTER_RESIDENT','CREATE','LOGIN_DENIED')");assert.ok(audit.n>=3);
  const page=await fetch('http://127.0.0.1:'+port+'/');assert.equal(page.status,200);assert.match(await page.text(),/<html/i);
  console.log('PASS: '+assertions+' HTTP checks, encrypted SQL assets/contact, audit events and production frontend HTML.');
 }catch(e){console.error(logs);throw e;}
 finally{
  if(server&&!server.killed){server.kill();await wait(300);}
  if(conn){await conn.end().catch(()=>{});}
  if(sql&&!sql.killed){if(verified)spawnSync(path.join(bin,'mysqladmin.exe'),['--no-defaults','-h','127.0.0.1','-P','3306','-u','root','--password='+password,'shutdown'],{windowsHide:true,timeout:5000});if(sql.exitCode===null)sql.kill();await wait(500);}
  const parent=path.resolve(os.tmpdir());const resolved=path.resolve(temp);
  if(path.dirname(resolved)===parent&&path.basename(resolved).startsWith('eserbisyo-isolated-'))try{fs.rmSync(resolved,{recursive:true,force:true,maxRetries:3,retryDelay:250});}catch(e){console.warn('Temporary isolated database cleanup:',e.code);}
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;});

