const crypto=require('node:crypto');
const db=require('../config/db');
const {encryptData,decryptData}=require('./crypto');
const {emailConfiguration,validEmail,deliverBrevo,legacyIdempotencyKey}=require('./brevo');
const emailReady=()=>emailConfiguration().ready;
let running=false,pauseUntil=0;
async function sendEmail(to,subject,htmlContent,{reset=false}={}){
    if(!emailReady())return {success:false,queued:false,reason:'EMAIL_NOT_CONFIGURED'};
    if(!validEmail(to)||typeof subject!=='string'||!subject.trim()||typeof htmlContent!=='string'||!htmlContent.trim())return {success:false,queued:false,reason:'INVALID_EMAIL_PAYLOAD'};
    try{
        const payload=encryptData(JSON.stringify({to,subject,htmlContent,idempotencyKey:crypto.randomUUID()}));
        const [result]=await db.execute('INSERT INTO tbl_EmailOutbox (payload,expires_at) VALUES (?,DATE_ADD(NOW(),INTERVAL ? MINUTE))',[payload,reset?55:7*24*60]);
        return {success:true,queued:true,emailId:result.insertId};
    }catch(e){console.error('[EMAIL] Unable to queue notification:',e.code||e.name);return {success:false,queued:false,reason:'OUTBOX_UNAVAILABLE'};}
}
async function processOutbox({database=db,deliver=deliverBrevo,configured=emailReady,now=Date.now}={}){
    if(running||!configured()||now()<pauseUntil)return;
    running=true;
    try{
        await database.execute('DELETE FROM tbl_EmailOutbox WHERE expires_at<=NOW()');
        const [rows]=await database.execute('SELECT email_id,payload,attempts FROM tbl_EmailOutbox WHERE next_attempt<=NOW() AND expires_at>NOW() ORDER BY email_id LIMIT 10');
        for(const row of rows){
            try{
                // The row may expire while another request is waiting for Brevo.
                const [due]=await database.execute('SELECT email_id FROM tbl_EmailOutbox WHERE email_id=? AND expires_at>NOW()',[row.email_id]);
                if(!due.length)continue;
                const message=JSON.parse(decryptData(row.payload));
                const result=await deliver({...message,idempotencyKey:message.idempotencyKey||legacyIdempotencyKey(row)});
                if(!result?.accepted)throw Error('BREVO_NOT_ACCEPTED');
                await database.execute('DELETE FROM tbl_EmailOutbox WHERE email_id=?',[row.email_id]);
            }catch(e){
                const minutes=Math.max(Math.min(60,2**Math.min(6,Number(row.attempts)||0)),Math.ceil((e.retryAfter||0)/60));
                // Allow the retry to expire naturally rather than sending stale reset tokens.
                await database.execute('UPDATE tbl_EmailOutbox SET attempts=attempts+1,next_attempt=DATE_ADD(NOW(),INTERVAL ? MINUTE) WHERE email_id=?',[minutes,row.email_id]);
                console.warn('[EMAIL] Brevo delivery deferred; outbox ID',row.email_id,e.code||e.name);
                // Stop the batch during service-wide failures and avoid pounding quota limits.
                if([401,403,429].includes(e.status)||e.status>=500||['BREVO_NETWORK_ERROR','BREVO_TIMEOUT'].includes(e.code)){
                    pauseUntil=now()+Math.max(minutes*60000,[401,403].includes(e.status)?300000:0);
                    break;
                }
            }
        }
    }finally{running=false;}
}
module.exports={sendEmail,processOutbox,emailReady};
