const db=require('../config/db');
const crypto=require('node:crypto');
const {encryptAndSaveFile}=require('../utils/fileCrypto');
class RequestError extends Error{constructor(message,status=400){super(message);this.status=status;}}
async function createRequest({residentId,docTypeId,purpose,files={},actor,ip,walkIn=false}){
    if(!/^\d+$/.test(String(residentId))||!/^\d+$/.test(String(docTypeId))||typeof purpose!=='string'||!purpose.trim()||purpose.length>255)throw new RequestError('Choose a resident, document type and purpose (maximum 255 characters).');
    const conn=await db.getConnection();
    try{
        await conn.beginTransaction();
        // Lock the resident to serialize online and walk-in submissions for that resident.
        const [residents]=await conn.execute('SELECT resident_id,account_status,id_proof_image FROM tbl_Residents WHERE resident_id=? FOR UPDATE',[residentId]);
        if(!residents.length)throw new RequestError('Resident not found.',404);
        if(residents[0].account_status!=='Active')throw new RequestError('Resident account must be active.',403);
        const [types]=await conn.execute('SELECT base_fee,is_available FROM tbl_DocumentTypes WHERE doc_type_id=? FOR UPDATE',[docTypeId]);
        if(!types[0]?.is_available)throw new RequestError('Document type unavailable.');
        const [existing]=await conn.execute("SELECT request_id FROM tbl_Requests WHERE resident_id=? AND doc_type_id=? AND request_status IN ('Pending','For Verification','For Payment','Processing','Ready for Pickup') FOR UPDATE",[residentId,docTypeId]);
        if(existing.length)throw new RequestError('An active request for this document type already exists.',403);
        const date=new Date(Date.now()+8*3600000).toISOString().slice(0,10).replaceAll('-','');
        const reference_no=(walkIn?'WLK':'REQ')+'-'+date+'-'+crypto.randomBytes(6).toString('hex').toUpperCase();
        const ext=f=>({'image/jpeg':'.jpg','image/png':'.png','application/pdf':'.pdf'})[f.mimetype];
        const idFile=files.id_proof_image?.[0];
        if(idFile){
            const id='idproof_'+residentId+'_'+crypto.randomUUID()+ext(idFile)+'.enc';
            await encryptAndSaveFile(idFile.buffer,id,false,conn);
            await conn.execute('UPDATE tbl_Residents SET id_proof_image=? WHERE resident_id=?',[id,residentId]);
        }else if(!residents[0].id_proof_image)throw new RequestError('Upload an ID proof before submitting a request.');
        for(const [index,file] of (files.supporting_docs||[]).entries()){
            const id='support_'+reference_no+'_'+index+'_'+crypto.randomUUID()+ext(file)+'.enc';
            await encryptAndSaveFile(file.buffer,id,false,conn);
        }
        const status=walkIn?(Number(types[0].base_fee)===0?'Processing':'For Payment'):'Pending';
        const [result]=await conn.execute('INSERT INTO tbl_Requests (resident_id,doc_type_id,reference_no,purpose,request_status,processed_by) VALUES (?,?,?,?,?,?)',[residentId,docTypeId,reference_no,purpose.trim(),status,walkIn?actor:null]);
        await conn.execute('INSERT INTO tbl_AuditLogs (user_id,user_type,table_affected,record_id,action_type,new_value,ip_address) VALUES (?,?,?,?,?,?,?)',[actor,walkIn?'Official':'Resident','tbl_Requests',result.insertId,'CREATE',JSON.stringify({status,channel:walkIn?'Walk-in':'Online'}),ip||'127.0.0.1']);
        await conn.commit();return {reference_no,request_id:Number(result.insertId),request_status:status};
    }catch(e){await conn.rollback();throw e;}finally{conn.release();}
}
module.exports={createRequest,RequestError};
