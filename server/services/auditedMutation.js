const db=require('../config/db');
// Fixed metadata and parameterized SQL supplied by server routes, never by clients.
async function auditedMutation(req,{table,id,action,sql,params,details=null}){
    const conn=await db.getConnection();
    try{
        await conn.beginTransaction();
        const [result]=await conn.execute(sql,params);
        if(result.affectedRows){await conn.execute("INSERT INTO tbl_AuditLogs (user_id,user_type,table_affected,record_id,action_type,new_value,ip_address) VALUES (?,'Official',?,?,?,?,?)",[req.user.id,table,id??result.insertId??null,action,details?JSON.stringify(details):null,req.ip||'127.0.0.1']);}
        await conn.commit();return result;
    }catch(e){await conn.rollback();throw e;}finally{conn.release();}
}
module.exports={auditedMutation};
