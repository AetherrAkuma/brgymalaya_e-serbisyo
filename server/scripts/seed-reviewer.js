const crypto=require('node:crypto');
const db=require('../config/db');
const {verifyXamppConnection}=require('../config/xampp');
const {hashPassword,encryptData}=require('../utils/crypto');
const {encryptAndSaveFile}=require('../utils/fileCrypto');
const {PDFDocument,StandardFonts,rgb}=require('pdf-lib');
const sharp=require('sharp');
async function assets(){
    const pdf=await PDFDocument.create(),page=pdf.addPage([595.28,841.89]),font=await pdf.embedFont(StandardFonts.HelveticaBold);
    page.drawText('E-SERBISYO - REVIEWER SAMPLE ONLY',{x:65,y:780,size:19,font});
    page.drawText('NOT AN OFFICIAL BARANGAY DOCUMENT',{x:65,y:746,size:13,font,color:rgb(0.65,0,0)});
    page.drawText('Synthetic resident and simulated approval',{x:65,y:690,size:12,font});
    page.drawText('Purpose:',{x:70,y:555,size:11,font});
    page.drawText('DEMO - NOT VALID',{x:120,y:395,size:34,font,color:rgb(0.75,0.75,0.75)});
    const sampleImage=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="120"><rect width="320" height="120" fill="#fff4db"/><text x="20" y="48" font-size="23" fill="#922">DEMO ONLY</text><text x="20" y="84" font-size="16" fill="#922">Not an actual ID or signature</text></svg>')).png().toBuffer();
    return {template:Buffer.from(await pdf.save()),sampleImage};
}
async function main(){
    if(process.env.ESERBISYO_REVIEWER!=='1'||process.env.DB_NAME!=='eserbisyo_reviewer')throw Error('Use start.bat --reviewer; refusing to seed an ordinary database.');
    await verifyXamppConnection(db);
    const conn=await db.getConnection();let lock=false;
    try{
        const [[l]]=await conn.execute("SELECT GET_LOCK('eserbisyo-reviewer-seed',5) AS acquired");if(Number(l.acquired)!==1)throw Error('Reviewer setup is busy.');lock=true;
        await conn.beginTransaction();
        const [marker]=await conn.execute("SELECT setting_value FROM tbl_SystemSettings WHERE setting_key='reviewer_seed'");
        if(marker.length){await conn.rollback();console.log('[OK] Existing reviewer records retained. Previous login credentials remain valid.');return;}
        const [[counts]]=await conn.query('SELECT (SELECT COUNT(*) FROM tbl_BarangayOfficials)+(SELECT COUNT(*) FROM tbl_Residents)+(SELECT COUNT(*) FROM tbl_DocumentTypes)+(SELECT COUNT(*) FROM tbl_Requests)+(SELECT COUNT(*) FROM tbl_StoredFiles) AS total');
        if(Number(counts.total)!==0)throw Error('The reviewer database contains existing records without a reviewer marker. Refusing to overwrite them.');
        const accounts=[];let captainId,adminId;
        for(const [username,role] of [['reviewadmin','Super Admin'],['reviewstaff','Admin'],['reviewcaptain','Captain'],['reviewsecretary','Secretary'],['reviewtreasurer','Treasurer']]){
            const password=crypto.randomBytes(12).toString('base64url')+'Aa1!';
            const [r]=await conn.execute("INSERT INTO tbl_BarangayOfficials (official_id,full_name,email_official,username,password_hash,role,require_password_change) VALUES (?,?,?,?,?,?,0)",['DEMO-'+username,'Sample '+role,username+'@example.invalid',username,hashPassword(password),role]);
            if(role==='Captain')captainId=r.insertId;if(role==='Super Admin')adminId=r.insertId;accounts.push({login:username,password,role});
        }
        const {template,sampleImage}=await assets();
        await encryptAndSaveFile(template,'reviewer-template.pdf.enc',false,conn);
        await encryptAndSaveFile(sampleImage,'reviewer-approval-placeholder.png.enc',false,conn);
        await encryptAndSaveFile(sampleImage,'reviewer-id-placeholder.png.enc',false,conn);
        await conn.execute("INSERT INTO tbl_DigitalSignatures (official_id,signature_blob,file_type,checksum,status) VALUES (?,?, 'image/png',?,'Active')",[captainId,'reviewer-approval-placeholder.png.enc',crypto.createHash('sha256').update(sampleImage).digest('hex')]);
        for(const [name,fee] of [['DEMO Barangay Clearance',50],['DEMO Certificate of Residency',0],['DEMO Certificate of Indigency',0]])await conn.execute('INSERT INTO tbl_DocumentTypes (type_name,description,base_fee,requirements,template_file,layout_config,updated_by) VALUES (?,?,?,?,?,?,?)',[name,'Synthetic evaluation only; not an official certificate.',fee,'Sample ID only','reviewer-template.pdf.enc','{}',adminId]);
        const password=crypto.randomBytes(12).toString('base64url')+'Aa1!';
        await conn.execute("INSERT INTO tbl_Residents (first_name,last_name,date_of_birth,civil_status,address_street,email_address,contact_number,password_hash,id_proof_image,account_status) VALUES ('Sample','Resident','2000-01-01','Single','Demonstration Address','reviewresident@example.invalid',?,?,?,'Active')",[encryptData('09000000000'),hashPassword(password),'reviewer-id-placeholder.png.enc']);
        accounts.push({login:'reviewresident@example.invalid',password,role:'Resident'});
        await conn.execute("INSERT INTO tbl_Announcements (title,target_audience,content_body,status,date_posted,posted_by) VALUES ('Reviewer demonstration','All','All records are synthetic and documents are marked as non-official.','Published',NOW(),?)",[adminId]);
        await conn.execute("INSERT INTO tbl_SystemSettings (setting_key,setting_value,description,category,data_type) VALUES ('reviewer_seed','1','Synthetic reviewer database marker','Internal','String')");
        await conn.commit();
        console.log('[REVIEWER] Synthetic local accounts (save these temporary credentials privately):');console.table(accounts);
    }catch(e){await conn.rollback();throw e;}finally{if(lock)await conn.execute("SELECT RELEASE_LOCK('eserbisyo-reviewer-seed')").catch(()=>{});conn.release();}
}
if(require.main===module)main().catch(e=>{console.error(e.code||e.message);process.exitCode=1;}).finally(()=>db.end());
module.exports={assets};
