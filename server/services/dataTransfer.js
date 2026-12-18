const db=require('../config/db');
const {decryptData}=require('../utils/crypto');
const {createResident}=require('./residents');
const fields=['first_name','middle_name','last_name','date_of_birth','civil_status','address_street','email_address','contact_number'];
function parseCsv(input){
    const text=String(input).replace(/^\uFEFF/,'');let row=[],rows=[],field='',quoted=false;
    for(let i=0;i<text.length;i++){
        const c=text[i];
        if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else quoted=false;}else field+=c;continue;}
        if(c==='"'&&field===''){quoted=true;continue;}
        if(c===','){row.push(field);field='';continue;}
        if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);if(row.some(x=>x!==''))rows.push(row);row=[];field='';continue;}
        field+=c;
    }
    if(quoted)throw Error('CSV contains an unclosed quoted value.');
    row.push(field);if(row.some(x=>x!==''))rows.push(row);
    return rows;
}
function csvCell(value){
    let str=String(value??'');
    // Neutralize spreadsheet formulas in exported user-supplied values.
    if(/^[\t\r\n =+@-]/.test(str))str="'"+str;
    return '"'+str.replaceAll('"','""')+'"';
}
function toCsv(columns,rows){return '\uFEFF'+[columns.join(','),...rows.map(row=>columns.map(k=>csvCell(row[k])).join(','))].join('\r\n');}
function validateRow(r){
    const required=fields.filter(f=>f!=='middle_name');
    if(required.some(f=>!r[f]?.trim()))return 'Required fields missing.';
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email_address)||r.email_address.length>255)return 'Invalid email.';
    if(!/^\d{4}-\d{2}-\d{2}$/.test(r.date_of_birth)||Number.isNaN(Date.parse(r.date_of_birth))||new Date(r.date_of_birth).toISOString().slice(0,10)!==r.date_of_birth||Date.parse(r.date_of_birth)>Date.now())return 'Invalid birth date.';
    if(!['Single','Married','Widowed','Divorced'].includes(r.civil_status))return 'Invalid civil status.';
    if(!/^(09|\+639)\d{9}$/.test(r.contact_number))return 'Invalid contact number.';
    if(r.first_name.length>100||r.middle_name.length>100||r.last_name.length>100||r.address_street.length>255)return 'Field length exceeded.';
}
async function importResidents(text,actor,ip,preview=false){
    const rows=parseCsv(text);const header=rows.shift()?.map(x=>x.trim().toLowerCase())||[];
    if(fields.some(f=>!header.includes(f))||new Set(header).size!==header.length)throw Error('CSV header must include: '+fields.join(', '));
    if(rows.length>500)throw Error('Maximum 500 residents per batch.');
    const result={created:0,valid:0,errors:[]};const seenEmails=new Set(),seenNames=new Set();
    for(let i=0;i<rows.length;i++){
        if(rows[i].length!==header.length){result.errors.push({row:i+2,reason:'Column count mismatch.'});continue;}
        const r=Object.fromEntries(header.map((h,j)=>[h,rows[i][j].trim()]));
        let err=validateRow(r);const email=r.email_address.toLowerCase(),identity=JSON.stringify([r.first_name,r.last_name,r.address_street].map(x=>x.toLowerCase()));
        if(!err&&(seenEmails.has(email)||seenNames.has(identity)))err='Duplicate within CSV batch.';
        if(!err){
            const [existing]=await db.execute('SELECT resident_id FROM tbl_Residents WHERE email_address=? OR (LOWER(TRIM(first_name))=LOWER(TRIM(?)) AND LOWER(TRIM(last_name))=LOWER(TRIM(?)) AND LOWER(TRIM(address_street))=LOWER(TRIM(?)))',[r.email_address,r.first_name,r.last_name,r.address_street]);
            if(existing.length)err='Duplicate resident.';
        }
        if(err){result.errors.push({row:i+2,reason:err});continue;}
        result.valid++;seenEmails.add(email);seenNames.add(identity);if(preview)continue;
        try{await createResident(r,{actor,ip,temporary:true,action:'CSV_IMPORT'});result.created++;}
        catch(e){result.errors.push({row:i+2,reason:e.status?e.message:'Unable to save record.'});}
    }
    return result;
}
async function exportResidents(){
    const [rows]=await db.query("SELECT resident_id,first_name,middle_name,last_name,DATE_FORMAT(date_of_birth,'%Y-%m-%d') AS date_of_birth,civil_status,address_street,email_address,contact_number,account_status FROM tbl_Residents ORDER BY resident_id");
    return toCsv(['resident_id',...fields,'account_status'],rows.map(r=>({...r,contact_number:decryptData(r.contact_number)})));
}
async function exportRequests(){
    const fields=['reference_no','resident_id','doc_type_id','purpose','request_status','date_requested','pickup_date','processed_by'];
    const [rows]=await db.query('SELECT '+fields.join(', ')+' FROM tbl_Requests ORDER BY request_id');
    return toCsv(fields,rows);
}
module.exports={parseCsv,toCsv,validateRow,importResidents,exportResidents,exportRequests};

