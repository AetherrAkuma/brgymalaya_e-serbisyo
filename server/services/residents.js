const db=require('../config/db');
const crypto=require('node:crypto');
const {residentFields}=require('./requirements');
const {hashPassword,encryptData}=require('../utils/crypto');
const {encryptAndSaveFile}=require('../utils/fileCrypto');
const residentLock='eserbisyo-residents-'+crypto.createHash('sha256').update(process.env.DB_NAME||'eserbisyo_db').digest('hex').slice(0,24);
class ResidentError extends Error{constructor(message,status=400){super(message);this.status=status;}}
async function createResident(input,{file,actor,ip,status='Pending',temporary=false,action='REGISTER_RESIDENT'}={}){
    let r;try{r=residentFields(input);}catch(e){throw new ResidentError(e.message);}
    if(!temporary&&(typeof input.password!=='string'||input.password.length<8||input.password.length>128))throw new ResidentError('Password must contain 8–128 characters.');
    const password=temporary?crypto.randomBytes(18).toString('base64url')+'Aa1!':input.password;
    const conn=await db.getConnection();const lock=residentLock;let locked=false;
    try{
        const [[l]]=await conn.execute('SELECT GET_LOCK(?,5) AS acquired',[lock]);if(Number(l.acquired)!==1)throw new ResidentError('Registration is busy. Please retry.',503);locked=true;
        await conn.beginTransaction();
        const [existing]=await conn.execute('SELECT resident_id FROM tbl_Residents WHERE email_address=? OR (LOWER(TRIM(first_name))=LOWER(TRIM(?)) AND LOWER(TRIM(last_name))=LOWER(TRIM(?)) AND LOWER(TRIM(address_street))=LOWER(TRIM(?)))',[r.email_address,r.first_name,r.last_name,r.address_street]);
        if(existing.length)throw new ResidentError('A resident with this email or name and address is already registered.',409);
        let fileId=null;if(file){const ext={'image/jpeg':'.jpg','image/png':'.png','application/pdf':'.pdf'}[file.mimetype];if(!ext)throw new ResidentError('Invalid ID proof format.');fileId='idproof_reg_'+crypto.randomUUID()+ext+'.enc';await encryptAndSaveFile(file.buffer,fileId,false,conn);}
        const [result]=await conn.execute('INSERT INTO tbl_Residents (first_name,middle_name,last_name,date_of_birth,civil_status,address_street,email_address,contact_number,password_hash,id_proof_image,account_status,require_password_change) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',[r.first_name,r.middle_name||null,r.last_name,r.date_of_birth,r.civil_status,r.address_street,r.email_address,encryptData(r.contact_number),hashPassword(password),fileId,status,temporary?1:0]);
        await conn.execute('INSERT INTO tbl_AuditLogs (user_id,user_type,table_affected,record_id,action_type,new_value,ip_address) VALUES (?,?,?,?,?,?,?)',[actor??result.insertId,actor?'Official':'Resident','tbl_Residents',result.insertId,action,JSON.stringify({status}),ip||'127.0.0.1']);
        await conn.commit();return {resident_id:result.insertId,...(temporary?{temp_password:password}:{})};
    }catch(e){await conn.rollback();if(e.code==='ER_DUP_ENTRY')throw new ResidentError('Resident already registered.',409);throw e;}finally{if(locked)await conn.execute('SELECT RELEASE_LOCK(?)',[lock]).catch(()=>{});conn.release();}
}
module.exports={createResident,ResidentError,residentLock};
