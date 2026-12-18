const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
process.env.JWT_SECRET='test-only-secret-abcdefghijklmnopqrstuvwxyz';
process.env.ENCRYPTION_KEY='ab'.repeat(32);
const {emailConfiguration,deliverBrevo,retryAfterSeconds,legacyIdempotencyKey}=require('../utils/brevo');
const {sendEmail,processOutbox}=require('../utils/emailSender');
const {encryptData,decryptData}=require('../utils/crypto');
const db=require('../config/db');
const config=emailConfiguration({EMAIL_SERVICE_ENABLED:'true',BREVO_API_KEY:'synthetic-test-key',BREVO_SENDER_EMAIL:'sender@example.test',BREVO_SENDER_NAME:'E-Serbisyo'});
const message={to:'resident@example.test',subject:'Test notification',htmlContent:'<p>Synthetic test</p>',idempotencyKey:crypto.randomUUID()};
test('Brevo is disabled by default and requires verified sender configuration',()=>{
 assert.equal(emailConfiguration({}).ready,false);
 assert.deepEqual(emailConfiguration({EMAIL_SERVICE_ENABLED:'true'}).issues,['BREVO_API_KEY','BREVO_SENDER_EMAIL']);
 assert.equal(config.ready,true);
});
test('Brevo uses HTTPS transactional endpoint and preserves the existing HTML message',async()=>{
 const result=await deliverBrevo(message,{config,fetchImpl:async(url,options)=>{
  assert.equal(url,'https://api.brevo.com/v3/smtp/email');
  assert.equal(options.method,'POST');assert.equal(options.headers['api-key'],'synthetic-test-key');
  assert.equal(options.redirect,'error');
  assert.deepEqual(JSON.parse(options.body),{sender:{email:'sender@example.test',name:'E-Serbisyo'},to:[{email:message.to}],subject:message.subject,htmlContent:message.htmlContent,headers:{IdempotencyKey:message.idempotencyKey}});
  return new Response(JSON.stringify({messageId:'<synthetic@example.test>'}),{status:201});
 }});
 assert.equal(result.accepted,true);
});
test('Brevo rejects missing credentials, respects rate-limit delays and does not expose response data',async()=>{
 await assert.rejects(()=>deliverBrevo(message,{config:{ready:false},fetchImpl:()=>{throw Error('unexpected fetch');}}),{code:'BREVO_NOT_CONFIGURED'});
 await assert.rejects(()=>deliverBrevo(message,{config,fetchImpl:async()=>new Response(JSON.stringify({message:'sensitive provider response'}),{status:429,headers:{'Retry-After':'120'}})}),{code:'BREVO_HTTP_429',retryAfter:120});
 await assert.rejects(()=>deliverBrevo(message,{config,fetchImpl:async()=>{throw Error('private data');}}),{code:'BREVO_NETWORK_ERROR'});
 assert.equal(retryAfterSeconds('15'),15);
 assert.equal(retryAfterSeconds('invalid'),0);
});
test('Legacy queue messages have a stable UUID and explicit idempotency rejection is treated as already accepted',async()=>{
 const row={email_id:1,payload:'encrypted-existing-payload'};
 const key=legacyIdempotencyKey(row);
 assert.match(key,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-8[a-f0-9]{3}-[a-f0-9]{12}$/);
 assert.equal(key,legacyIdempotencyKey(row));assert.notEqual(key,legacyIdempotencyKey({...row,email_id:2}));
 const result=await deliverBrevo(message,{config,fetchImpl:async()=>new Response(JSON.stringify({code:'duplicate_parameter',message:'Duplicate idempotency key'}),{status:400})});
 assert.equal(result.duplicate,true);
 await assert.rejects(()=>deliverBrevo(message,{config,fetchImpl:async()=>new Response(JSON.stringify({code:'duplicate_parameter',message:'duplicate sender'}),{status:400})}),{code:'BREVO_HTTP_400'});
});
test('Password reset email is queued encrypted for 55 minutes, not reported as delivered',async()=>{
 const original=db.execute;
 const vars=['EMAIL_SERVICE_ENABLED','BREVO_API_KEY','BREVO_SENDER_EMAIL','BREVO_SENDER_NAME'];
 const previous=Object.fromEntries(vars.map(k=>[k,process.env[k]]));
 Object.assign(process.env,{EMAIL_SERVICE_ENABLED:'true',BREVO_API_KEY:'fake',BREVO_SENDER_EMAIL:'sender@example.test',BREVO_SENDER_NAME:'Test'});
 db.execute=async(sql,args)=>{
  assert.match(sql,/INSERT INTO tbl_EmailOutbox/);assert.equal(args[1],55);
  assert.ok(!args[0].includes(message.to));const payload=JSON.parse(decryptData(args[0]));
  assert.equal(payload.to,message.to);assert.ok(payload.idempotencyKey);return [{insertId:10}];
 };
 try{
  assert.deepEqual(await sendEmail(message.to,message.subject,message.htmlContent,{reset:true}),{success:true,queued:true,emailId:10});
 }finally{db.execute=original;for(const k of vars){if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];}}
});
test('Outbox deletes accepted deliveries and delays rejected ones without deleting them',async()=>{
 const calls=[];
 const row={email_id:1,payload:encryptData(JSON.stringify(message)),attempts:0};
 const database={execute:async(sql,args)=>{calls.push([sql,args]);if(sql.startsWith('SELECT email_id,payload'))return [[row]];if(sql.startsWith('SELECT email_id FROM'))return [[{email_id:1}]];return [{affectedRows:1}];}};
 await processOutbox({database,configured:()=>true,deliver:async m=>{assert.equal(m.idempotencyKey,message.idempotencyKey);return {accepted:true};}});
 assert.ok(calls.some(([sql,args])=>sql==='DELETE FROM tbl_EmailOutbox WHERE email_id=?'&&args[0]===1));
 calls.length=0;
 await processOutbox({database,configured:()=>true,deliver:async()=>{throw Object.assign(Error('test'),{status:429,retryAfter:180,code:'BREVO_HTTP_429'});}});
 assert.ok(calls.some(([sql,args])=>sql.startsWith('UPDATE tbl_EmailOutbox')&&args[0]===3));
 assert.ok(!calls.some(([sql])=>sql==='DELETE FROM tbl_EmailOutbox WHERE email_id=?'));
});
test.after(()=>db.end());
