const crypto=require('node:crypto');
const BREVO_ENDPOINT='https://api.brevo.com/v3/smtp/email';
const validEmail=value=>typeof value==='string'&&value.length<=254&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value);
function emailConfiguration(env=process.env){
    const enabled=String(env.EMAIL_SERVICE_ENABLED||'').toLowerCase()==='true';
    const apiKey=(env.BREVO_API_KEY||'').trim();
    const senderEmail=(env.BREVO_SENDER_EMAIL||'').trim();
    const senderName=(env.BREVO_SENDER_NAME||'E-Serbisyo Barangay Malaya').trim();
    const issues=[];
    if(!apiKey)issues.push('BREVO_API_KEY');
    if(!validEmail(senderEmail))issues.push('BREVO_SENDER_EMAIL');
    if(!senderName||senderName.length>100)issues.push('BREVO_SENDER_NAME');
    return {enabled,ready:enabled&&!issues.length,issues,apiKey,senderEmail,senderName};
}
class BrevoDeliveryError extends Error {
    constructor(code,{status=0,retryAfter=0}={}){super(code);this.name='BrevoDeliveryError';this.code=code;this.status=status;this.retryAfter=retryAfter;}
}
function retryAfterSeconds(value,now=Date.now()){
    if(!value)return 0;
    const sec=Number(value);
    return Math.max(0,Math.min(86400,Number.isFinite(sec)?Math.ceil(sec):Math.ceil((Date.parse(value)-now)/1000)||0));
}
// Legacy queue rows already have unique encrypted payloads; derive a stable UUID for them.
function legacyIdempotencyKey(row){
    const hex=crypto.createHash('sha256').update(String(row.email_id)+':'+row.payload).digest('hex');
    return hex.slice(0,8)+'-'+hex.slice(8,12)+'-4'+hex.slice(13,16)+'-8'+hex.slice(17,20)+'-'+hex.slice(20,32);
}
async function deliverBrevo(message,{config=emailConfiguration(),fetchImpl=globalThis.fetch}={}){
    if(!config.ready)throw new BrevoDeliveryError('BREVO_NOT_CONFIGURED');
    const {to,subject,htmlContent,idempotencyKey}=message;
    if(!validEmail(to)||typeof subject!=='string'||!subject.trim()||typeof htmlContent!=='string'||!htmlContent.trim())throw new BrevoDeliveryError('INVALID_EMAIL_PAYLOAD');
    const body={sender:{email:config.senderEmail,name:config.senderName},to:[{email:to}],subject,htmlContent};
    if(idempotencyKey)body.headers={IdempotencyKey:idempotencyKey};
    let response;
    try{
        response=await fetchImpl(BREVO_ENDPOINT,{method:'POST',headers:{accept:'application/json','content-type':'application/json','api-key':config.apiKey},body:JSON.stringify(body),signal:AbortSignal.timeout(12000),redirect:'error'});
    }catch(error){throw new BrevoDeliveryError(error?.name==='TimeoutError'?'BREVO_TIMEOUT':'BREVO_NETWORK_ERROR');}
    let result;
    try{result=await response.json();}catch{result={};}
    if(response.status===201&&typeof result.messageId==='string')return {accepted:true,messageId:result.messageId};
    // Only explicitly idempotency-related duplicates may represent prior acceptance.
    if(response.status===400&&result.code==='duplicate_parameter'&&/idempotency/i.test(String(result.message||'')))return {accepted:true,duplicate:true};
    throw new BrevoDeliveryError('BREVO_HTTP_'+response.status,{status:response.status,retryAfter:retryAfterSeconds(response.headers.get('retry-after'))});
}
module.exports={emailConfiguration,validEmail,deliverBrevo,BrevoDeliveryError,retryAfterSeconds,legacyIdempotencyKey};
