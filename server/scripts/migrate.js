const fs = require('node:fs');
const path = require('node:path');
const db = require('../config/db');

async function migrate() {
    await require('../config/xampp').verifyXamppConnection(db);
    const schema = fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8');
    // The checked-in schema contains only CREATE TABLE statements.
    for (const statement of schema.replace(/^\s*--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean)) {
        await db.query(statement);
    }
    const [columns] = await db.query("SHOW COLUMNS FROM tbl_Residents LIKE 'require_password_change'");
    if (!columns.length) await db.query('ALTER TABLE tbl_Residents ADD COLUMN require_password_change TINYINT(1) DEFAULT 0');
    const [announcementStatus] = await db.query("SHOW COLUMNS FROM tbl_Announcements LIKE 'status'");
    if (!announcementStatus[0]?.Type.includes('Pending Approval')) {
        await db.query("ALTER TABLE tbl_Announcements MODIFY COLUMN status ENUM('Draft','Pending Approval','Published','Archived') DEFAULT 'Draft'");
    }
    const sql = fs.readFileSync(path.join(__dirname, '..', 'migrations', '001_asset_storage.sql'), 'utf8');
    await db.query(sql);
    await db.query(fs.readFileSync(path.join(__dirname,'..','migrations','002_email_outbox.sql'),'utf8'));
    for(const [table,name,columns] of [ ['tbl_Requests','idx_requests_date_status','date_requested,request_status'],['tbl_AuditLogs','idx_audit_record','table_affected,record_id,timestamp'],['tbl_AuditLogs','idx_audit_user_date','user_id,timestamp'],['tbl_Announcements','idx_announcement_visibility','status,target_audience,date_posted,expiry_date'] ]){
        const [indexes]=await db.query(`SHOW INDEX FROM ${table} WHERE Key_name=?`,[name]);
        if(!indexes.length)await db.query(`CREATE INDEX ${name} ON ${table} (${columns})`);
    }
    await db.query("INSERT IGNORE INTO tbl_SystemSettings (setting_key, setting_value, description, category, data_type) VALUES ('resident_registration_enabled','true','Allow public registration','Features','Boolean'),('document_requests_enabled','true','Allow new online document requests','Features','Boolean'),('barangay_name','Barangay Malaya','Barangay display name','General','String'),('barangay_address','','Barangay address','General','String'),('contact_number','','Official phone number','General','String'),('contact_email','','Official email address','General','String'),('barangay_logo','','Barangay logo URL','General','String')");
    console.log('[OK] Database schema and asset storage available.');
}

if (require.main === module) {
    migrate().catch(err => { console.error('[Database migration]', err.code || err.message); process.exitCode = 1; }).finally(() => db.end());
}
module.exports = { migrate };
