const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
process.env.JWT_SECRET='test-only-not-a-real-application-secret-1234567';
process.env.ENCRYPTION_KEY='ab'.repeat(32);
const db=require('../config/db');
const {residentFields,documentFields}=require('../services/requirements');
const {createResident}=require('../services/residents');
const {connect,publish,close}=require('../services/liveUpdates');
const {importResidents}=require('../services/dataTransfer');
const {createRequest}=require('../services/requestSubmission');
const input={first_name:'Test',middle_name:'',last_name:'Resident',date_of_birth:'2000-01-01',civil_status:'Single',address_street:'Test street',email_address:'TEST@example.test',contact_number:'09123456789',password:'TestPassword!123'};
test('registration and document data validation reject invalid values',()=>{
 assert.equal(residentFields(input).email_address,'test@example.test');
 for(const invalid of [{contact_number:'123'},{date_of_birth:'2000-02-30'},{date_of_birth:'2099-01-01'},{civil_status:'wrong'},{email_address:'not-email'}])assert.throws(()=>residentFields({...input,...invalid}));
 assert.throws(()=>documentFields({type_name:'Clearance',base_fee:-1}));
 assert.throws(()=>documentFields({type_name:'Clearance',validity_days:1.5}));
 assert.equal(documentFields({type_name:'Clearance',base_fee:'45.25'}).base_fee,45.25);
});
test('registration stores encrypted contact, file and audit within one transaction',async()=>{
 const original=db.getConnection;const calls=[];let committed=false,rolledBack=false;
 const conn={beginTransaction:async()=>{},execute:async(sql,args)=>{
  calls.push([sql,args]);if(sql.includes('GET_LOCK'))return [[{acquired:1}]];if(sql.startsWith('SELECT resident_id'))return [[]];if(sql.startsWith('INSERT INTO tbl_Residents'))return [{insertId:1}];return [{affectedRows:1}];
 },commit:async()=>{committed=true;},rollback:async()=>{rolledBack=true;},release:()=>{}};
 db.getConnection=async()=>conn;
 try{
  const result=await createResident(input,{file:{mimetype:'image/png',buffer:Buffer.from('test-file')},ip:'127.0.0.1'});
  assert.equal(result.resident_id,1);assert.equal(committed,true);assert.equal(rolledBack,false);
  assert.notEqual(calls.find(([sql])=>sql.startsWith('INSERT INTO tbl_Residents'))[1][7],input.contact_number);
  assert.ok(calls.find(([sql])=>sql.startsWith('INSERT INTO tbl_StoredFiles')));
  assert.ok(calls.find(([sql])=>sql.startsWith('INSERT INTO tbl_AuditLogs')));
  assert.ok(calls.find(([sql])=>sql.includes('RELEASE_LOCK')));
 }finally{db.getConnection=original;}
});
test('CSV preview detects repeated identities within the same batch',async()=>{
 const original=db.execute;db.execute=async()=>[[]];
 try{
  const header='first_name,middle_name,last_name,date_of_birth,civil_status,address_street,email_address,contact_number';
  const row='Test,,Resident,2000-01-01,Single,Test Street,test@example.test,09123456789';
  const result=await importResidents(header+'\n'+row+'\n'+row,1,'127.0.0.1',true);
  assert.equal(result.valid,1);assert.equal(result.errors[0].reason,'Duplicate within CSV batch.');
 }finally{db.execute=original;}
});
test('live updates send change events and remove disconnected subscribers',()=>{
 const res=new EventEmitter();const output=[];res.status=()=>res;res.set=()=>res;res.flushHeaders=()=>{};res.write=v=>{output.push(v);return true;};res.end=()=>res.emit('close');
 connect({},res);publish();assert.match(output.join(''),/event: update/);res.emit('close');const count=output.length;publish();assert.equal(output.length,count);close();
});
test('request submission serializes duplicate checks and records creation with assets atomically',async()=>{
 const original=db.getConnection;const calls=[];let committed=false,rolledBack=false,duplicate=false;
 const conn={beginTransaction:async()=>{},execute:async(sql,args)=>{
  calls.push([sql,args]);if(sql.startsWith('SELECT resident_id'))return [[{resident_id:1,account_status:'Active',id_proof_image:'id.png.enc'}]];
  if(sql.startsWith('SELECT base_fee'))return [[{base_fee:0,is_available:1}]];
  if(sql.startsWith('SELECT request_id'))return [duplicate?[{request_id:1}]:[]];
  if(sql.startsWith('INSERT INTO tbl_Requests'))return [{insertId:42}];return [{affectedRows:1}];
 },commit:async()=>{committed=true;},rollback:async()=>{rolledBack=true;},release:()=>{}};
 db.getConnection=async()=>conn;
 try{
  const request=await createRequest({residentId:1,docTypeId:2,purpose:'Residency',actor:1,files:{supporting_docs:[{mimetype:'image/png',buffer:Buffer.from('test')}]}});
  assert.equal(request.request_status,'Pending');assert.equal(request.request_id,42);assert.match(request.reference_no,/^REQ-\d{8}-[A-F0-9]{12}$/);
  assert.ok(committed);assert.ok(calls.find(([sql])=>sql.includes('FROM tbl_Residents')&&sql.includes('FOR UPDATE')));assert.ok(calls.find(([sql])=>sql.startsWith('INSERT INTO tbl_StoredFiles')));assert.ok(calls.find(([sql])=>sql.startsWith('INSERT INTO tbl_AuditLogs')));
  duplicate=true;committed=false;await assert.rejects(()=>createRequest({residentId:1,docTypeId:2,purpose:'Residency',actor:1}),/already exists/);assert.equal(committed,false);assert.equal(rolledBack,true);
 }finally{db.getConnection=original;}
});
test.after(()=>db.end());
