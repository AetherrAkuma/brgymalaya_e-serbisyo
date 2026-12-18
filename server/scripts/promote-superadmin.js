const db=require('../config/db');
const username=process.argv[2];
(async()=>{
    try {
        if(!username || process.argv[3]!=='--confirm') throw Error('Usage: node scripts/promote-superadmin.js <existing-username> --confirm');
        const [rows]=await db.execute("SELECT user_id,role,account_status FROM tbl_BarangayOfficials WHERE username=?",[username]);
        if(!rows.length || rows[0].account_status!=='Active')throw Error('Active official account not found.');
        const conn=await db.getConnection();
        try{
            await conn.beginTransaction();
            await conn.execute("UPDATE tbl_BarangayOfficials SET role='Super Admin' WHERE user_id=?",[rows[0].user_id]);
            await conn.execute("INSERT INTO tbl_AuditLogs (user_id,user_type,table_affected,record_id,action_type,new_value,ip_address) VALUES (0,'System','tbl_BarangayOfficials',?,'LOCAL_ROLE_PROMOTION',?,'127.0.0.1')",[rows[0].user_id,JSON.stringify({old_role:rows[0].role,role:'Super Admin'})]);
            await conn.commit();
            console.log('Existing account promoted; sign in again.');
        }catch(e){await conn.rollback();throw e;}finally{conn.release();}
    }catch(e){console.error(e.code||e.message);process.exitCode=1;}finally{await db.end();}
})();
