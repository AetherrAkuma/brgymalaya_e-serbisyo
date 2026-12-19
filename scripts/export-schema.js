const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const components=['server/schema.sql','server/migrations/001_asset_storage.sql','server/migrations/002_email_outbox.sql','server/migrations/003_default_settings.sql'];
const indexes=[
 ['tbl_Requests','idx_requests_date_status','date_requested,request_status'],
 ['tbl_AuditLogs','idx_audit_record','table_affected,record_id,timestamp'],
 ['tbl_AuditLogs','idx_audit_user_date','user_id,timestamp'],
 ['tbl_Announcements','idx_announcement_visibility','status,target_audience,date_posted,expiry_date']
];
function generateSql(){
 return ['-- E-Serbisyo clean installation schema (XAMPP MySQL). No resident records, passwords, file data or API keys.','-- To use a different schema, change the database name below before import.','CREATE DATABASE IF NOT EXISTS eserbisyo_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;','USE eserbisyo_db;','SET SESSION time_zone = \'+08:00\';',...components.map(file=>fs.readFileSync(path.join(root,file),'utf8').trim()),...indexes.map(([table,name,columns])=>'CREATE INDEX IF NOT EXISTS '+name+' ON '+table+' ('+columns+');')].join('\n\n')+'\n';
}
if(require.main===module){
 const dest=path.join(root,'database','eserbisyo_db.sql'),sql=generateSql();
 if(process.argv.includes('--check')){if(!fs.existsSync(dest)||fs.readFileSync(dest,'utf8').replace(/\r\n/g,'\n')!==sql.replace(/\r\n/g,'\n')){console.error('Submission SQL does not match schema/migrations. Run node scripts/export-schema.js.');process.exitCode=1;}else console.log('[OK] Submission SQL matches schema and migrations.');}
 else{fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,sql);console.log('[OK] Clean SQL exported to database/eserbisyo_db.sql.');}
}
module.exports={generateSql,indexes};
