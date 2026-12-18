const db=require('../config/db');
const crypto=require('node:crypto');
class PaymentError extends Error { constructor(message,status=400){super(message);this.status=status;} }
async function recordPayment({requestId,amount,receipt,actorId,ip,exempt=false}) {
    const connection=await db.getConnection();
    try {
        await connection.beginTransaction();
        const [rows]=await connection.execute("SELECT r.request_id,r.request_status,r.purpose,dt.base_fee, CONCAT_WS(' ',res.first_name,res.last_name) AS payor_name FROM tbl_Requests r JOIN tbl_DocumentTypes dt ON dt.doc_type_id=r.doc_type_id JOIN tbl_Residents res ON res.resident_id=r.resident_id WHERE r.request_id=? FOR UPDATE",[requestId]);
        const request=rows[0];
        if(!request)throw new PaymentError('Request not found.',404);
        if(request.request_status!=='For Payment')throw new PaymentError('Request is not awaiting payment.',409);
        const fee=Number(request.base_fee);
        if(!Number.isFinite(fee)||fee<0)throw new PaymentError('Invalid configured fee.');
        const received=Number(amount);
        if(exempt && fee!==0 && !request.purpose?.includes('[FIRST-TIME JOBSEEKER]'))throw new PaymentError('Request is not eligible for an exemption.');
        if(!exempt && (!Number.isFinite(received)||received<fee||fee<=0||!String(receipt||'').trim()||String(receipt).length>100))throw new PaymentError('A valid physical receipt and sufficient cash are required.');
        const charged=exempt?0:fee; // cash received is not the revenue amount; change is returned.
        const receiptNo=exempt?'EXEMPT-'+crypto.randomUUID():String(receipt).trim();
        const status=exempt?'Exempted':'Paid';
        const audit=crypto.createHash('sha256').update(JSON.stringify([requestId,charged,receiptNo,actorId,status])).digest('hex');
        await connection.execute('INSERT INTO tbl_Payments (request_id,amount_paid,or_number,treasurer_id,payment_status,payor_name,audit_hash) VALUES (?,?,?,?,?,?,?)',[requestId,charged,receiptNo,actorId,status,request.payor_name,audit]);
        await connection.execute("UPDATE tbl_Requests SET request_status='Processing',processed_by=? WHERE request_id=?",[actorId,requestId]);
        for(const [table,action,oldValue,newValue] of [['tbl_Payments','PAYMENT_ENCODED',null,{amount:charged,or_number:receiptNo,status}],['tbl_Requests','STATUS_CHANGE',{status:'For Payment'},{status:'Processing'}]]){
            await connection.execute("INSERT INTO tbl_AuditLogs (user_id,user_type,table_affected,record_id,action_type,old_value,new_value,ip_address) VALUES (?,'Official',?,?,?,?,?,?)",[actorId,table,requestId,action,oldValue?JSON.stringify(oldValue):null,JSON.stringify(newValue),ip||'0.0.0.0']);
        }
        await connection.commit();
        return {charged,change:exempt?0:Math.round((received-charged)*100)/100,receipt:receiptNo};
    }catch(e){await connection.rollback();if(e.code==='ER_DUP_ENTRY')throw new PaymentError('A payment or receipt already exists.',409);throw e;}
    finally{connection.release();}
}
module.exports={recordPayment,PaymentError};
