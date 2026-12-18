const db=require('../config/db');
const {ensureDocument,DocumentError}=require('./documentSnapshot');
async function transition({id,from,to,actor,ip,reason=null,generate=false,userType='Official'}) {
    const connection=await db.getConnection();
    try{
        await connection.beginTransaction();
        const [rows]=await connection.execute('SELECT request_status,resident_id FROM tbl_Requests WHERE request_id=? FOR UPDATE',[id]);
        if(!rows.length)throw new DocumentError('Request not found.',404);
        if(userType==='Resident'&&Number(rows[0].resident_id)!==Number(actor))throw new DocumentError('Request not found.',404);
        if(!from.includes(rows[0].request_status))throw new DocumentError('The request is no longer in an eligible state. Refresh the queue.');
        if(generate)await ensureDocument(connection,id);
        await connection.execute(`UPDATE tbl_Requests SET request_status=?,rejection_reason=COALESCE(?,rejection_reason),processed_by=COALESCE(?,processed_by),pickup_date=CASE WHEN ?='Issued' THEN NOW() ELSE pickup_date END WHERE request_id=?`,[to,reason,userType==='Official'?actor:null,to,id]);
        await connection.execute('INSERT INTO tbl_AuditLogs (user_id,user_type,table_affected,record_id,action_type,old_value,new_value,ip_address) VALUES (?,?,?,?,?,?,?,?)',[actor,userType,'tbl_Requests',id,'STATUS_CHANGE',JSON.stringify({status:rows[0].request_status}),JSON.stringify({status:to,...(reason?{reason}: {})}),ip||'0.0.0.0']);
        await connection.commit();
    }catch(e){await connection.rollback();throw e;}finally{connection.release();}
}
module.exports={transition};
