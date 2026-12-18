const mysql=require('mysql2/promise');
const {dbHost,dbPort,validateEnvironment}=require('../config/env');
const {verifyXamppConnection}=require('../config/xampp');

function databaseIdentifier(value){
    if(typeof value!=='string'||!(/^[a-zA-Z0-9_]{1,64}$/).test(value))throw Error('DB_NAME must contain 1-64 letters, digits or underscores.');
    if(['mysql','information_schema','performance_schema','sys','phpmyadmin'].includes(value.toLowerCase()))throw Error('Refusing to initialize a system database.');
    return '\x60'+value+'\x60';
}
async function ensureDatabase(connection,name,{check=false,verify=verifyXamppConnection}={}){
    const identifier=databaseIdentifier(name);
    await verify(connection);
    try{await connection.query('USE '+identifier);return false;}
    catch(e){if(e.code!=='ER_BAD_DB_ERROR'||check)throw e;}
    // No SQL dump import, DROP, or overwrite of existing records.
    await connection.query('CREATE DATABASE IF NOT EXISTS '+identifier+' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
    await connection.query('USE '+identifier);
    return true;
}
async function main(){
    validateEnvironment();
    const connection=await mysql.createConnection({host:dbHost,port:dbPort,user:process.env.DB_USER,password:process.env.DB_PASSWORD||'',connectTimeout:5000});
    try{
        const created=await ensureDatabase(connection,process.env.DB_NAME,{check:process.argv.includes('--check')});
        console.log(created?'[OK] Created empty application database.':'[OK] Existing application database retained.');
    }finally{await connection.end();}
}
if(require.main===module)main().catch(e=>{
    console.error('[Database setup]',e.code||e.message);
    if(e.code==='ER_ACCESS_DENIED_ERROR'||e.code==='ER_DBACCESS_DENIED_ERROR')console.error('Verify DB_USER/DB_PASSWORD in server/.env and database permissions in XAMPP.');
    process.exitCode=1;
});
module.exports={databaseIdentifier,ensureDatabase};
