const crypto=require('node:crypto');
const db=require('../config/db');
const {verifyXamppConnection}=require('../config/xampp');
const {hashPassword}=require('../utils/crypto');
async function main(){
    const [username,email,confirm,mode]=process.argv.slice(2);
    if(confirm!=='--confirm'||!username||!/^[a-zA-Z0-9_.-]{3,100}$/.test(username)||!email||email.length>255||!/^\S+@\S+\.\S+$/.test(email))throw Error('Usage: node scripts/bootstrap-admin.js <username> <email> --confirm');
    await verifyXamppConnection(db);
    const conn=await db.getConnection();let lock=false;
    try{
        const [[result]]=await conn.execute("SELECT GET_LOCK('eserbisyo-bootstrap-admin',5) AS acquired");if(Number(result.acquired)!==1)throw Error('Another account setup is active.');lock=true;
        await conn.beginTransaction();
        const [[{count}]]=await conn.query('SELECT COUNT(*) AS count FROM tbl_BarangayOfficials');
        if(Number(count)!==0){
            if(mode==='--if-empty'){await conn.rollback();console.log('[OK] Existing official accounts retained.');return;}
            throw Error('Official accounts already exist. No account created; use accounts.js to recover access.');
        }
        const password=crypto.randomBytes(18).toString('base64url')+'Aa1!';
        const [created]=await conn.execute("INSERT INTO tbl_BarangayOfficials (official_id,full_name,email_official,username,password_hash,role,account_status,require_password_change) VALUES (?,?,?,?,?,'Super Admin','Active',1)",['BOOTSTRAP-'+crypto.randomUUID(),'System Administrator',email,username,hashPassword(password)]);
        await conn.execute("INSERT INTO tbl_AuditLogs (user_id,user_type,table_affected,record_id,action_type,ip_address) VALUES (0,'System','tbl_BarangayOfficials',?,'BOOTSTRAP_SUPER_ADMIN','127.0.0.1')",[created.insertId]);
        await conn.commit();
        console.log('Username:',username);console.log('Temporary password:',password);console.log('Change the password on first login. Store it privately.');
    }catch(e){await conn.rollback();throw e;}finally{if(lock)await conn.execute("SELECT RELEASE_LOCK('eserbisyo-bootstrap-admin')").catch(()=>{});conn.release();}
}
main().catch(e=>{console.error(e.code||e.message);process.exitCode=1;}).finally(()=>db.end());
