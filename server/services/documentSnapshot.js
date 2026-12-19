const crypto=require('node:crypto');
const {publicBase,reviewerMode,port}=require('../config/env');
const {seal,open,decryptFileBuffer}=require('../utils/fileCrypto');
const {generateBarangayPDF}=require('../utils/pdfGenerator');
class DocumentError extends Error { constructor(message,status=409){super(message);this.status=status;} }
// Caller holds request row lock in a transaction. Never regenerate an existing issued artifact.
async function ensureDocument(connection,id,{allowGenerate=true}={}) {
    const [rows]=await connection.execute(`SELECT r.*,res.first_name,res.last_name,res.address_street,dt.type_name,dt.layout_config,dt.template_file FROM tbl_Requests r JOIN tbl_Residents res ON res.resident_id=r.resident_id JOIN tbl_DocumentTypes dt ON dt.doc_type_id=r.doc_type_id WHERE r.request_id=? FOR UPDATE`,[id]);
    const request=rows[0];
    if(!request)throw new DocumentError('Request not found.',404);
    const fileId=`document_${request.request_id}.pdf.enc`;
    const [stored]=await connection.execute('SELECT content FROM tbl_StoredFiles WHERE file_id=?',[fileId]);
    if(stored.length)return {buffer:open(stored[0].content,fileId),request};
    if(!allowGenerate)throw new DocumentError('No original PDF was archived for this request; do not recreate it as an issued original.');
    const [signatures]=await connection.execute("SELECT s.signature_blob FROM tbl_DigitalSignatures s JOIN tbl_BarangayOfficials o ON o.user_id=s.official_id WHERE s.status='Active' AND o.account_status='Active' AND o.role='Captain' ORDER BY s.uploaded_at DESC,s.signature_id DESC LIMIT 1");
    if(!signatures.length)throw new DocumentError('Configure an active Captain signature before approval.');
    if(!request.template_file)throw new DocumentError('Upload a document template before approval.');
    let sig,template;
    try{sig=await decryptFileBuffer(signatures[0].signature_blob,false,connection);template=await decryptFileBuffer(request.template_file,false,connection);}catch{throw new DocumentError('The configured signature or template cannot be read. Re-upload it before approval.');}
    const [settings]=await connection.execute("SELECT setting_key,setting_value FROM tbl_SystemSettings WHERE is_encrypted=FALSE AND setting_key IN ('barangay_name','barangay_address','contact_number','contact_email')");
    const config=Object.fromEntries(settings.map(s=>[s.setting_key,s.setting_value]));
    const layout=typeof request.layout_config==='string'?JSON.parse(request.layout_config||'{}'):(request.layout_config||{});
    const qr=request.qr_code_string||crypto.randomBytes(32).toString('hex');
    const verificationBase=reviewerMode?'http://127.0.0.1:'+port:publicBase;
    const buffer=await generateBarangayPDF({...request,settings:config,approved_date:new Date()},sig,`${verificationBase}/verify/${qr}`,layout,template,{strict:true});
    await connection.execute('INSERT INTO tbl_StoredFiles (file_id,content,mime_type,is_public) VALUES (?,?,?,FALSE)',[fileId,seal(buffer,fileId),'application/pdf']);
    await connection.execute('UPDATE tbl_Requests SET qr_code_string=? WHERE request_id=?',[qr,id]);
    return {buffer,request};
}
module.exports={ensureDocument,DocumentError};
