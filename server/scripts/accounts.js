// Local operator utility. Does not create, reactivate or promote accounts.
const crypto=require('node:crypto');
const db=require('../config/db');
const {verifyXamppConnection}=require('../config/xampp');
const {hashPassword}=require('../utils/crypto');

async function main(){
    const [action='list',kind,identity,confirm]=process.argv.slice(2);
    if(action!=='list'&&(action!=='reset'||!['official','resident'].includes(kind)||!identity||confirm!=='--confirm'))throw Error('Usage: node scripts/accounts.js list | reset official <username> --confirm | reset resident <email> --confirm');
    await verifyXamppConnection(db);
    if(action==='list'){
        const [officials]=await db.execute('SELECT username,role,account_status,require_password_change FROM tbl_BarangayOfficials ORDER BY user_id');
        const [residents]=await db.execute('SELECT email_address,account_status,require_password_change FROM tbl_Residents ORDER BY resident_id');
        console.log('Officials');console.table(officials);console.log('Residents');console.table(residents);return;
    }
    const resident=kind==='resident';
    const table=resident?'tbl_Residents':'tbl_BarangayOfficials';
    const idColumn=resident?'resident_id':'user_id';
    const identityColumn=resident?'email_address':'username';
    const connection=await db.getConnection();
    try{
        await connection.beginTransaction();
        const [rows]=await connection.execute(`SELECT ${idColumn} AS id,account_status FROM ${table} WHERE ${identityColumn}=? FOR UPDATE`,[identity]);
        if(rows.length!==1||rows[0].account_status!=='Active')throw Error('Exactly one active existing account is required. No status or role was changed.');
        const password=crypto.randomBytes(18).toString('base64url')+'aA1!';
        await connection.execute(`UPDATE ${table} SET password_hash=?,require_password_change=1 WHERE ${idColumn}=?`,[hashPassword(password),rows[0].id]);
        await connection.execute("INSERT INTO tbl_AuditLogs (user_id,user_type,table_affected,record_id,action_type,ip_address) VALUES (0,'System',?,?,'LOCAL_PASSWORD_RESET','127.0.0.1')",[table,rows[0].id]);
        await connection.commit();
        console.log('Account:',identity);console.log('Temporary password:',password);console.log('Change this password on first login. Existing sessions are invalidated.');
    }catch(e){await connection.rollback();throw e;}finally{connection.release();}
}
main().catch(e=>{console.error(e.code||e.message);process.exitCode=1;}).finally(()=>db.end());
