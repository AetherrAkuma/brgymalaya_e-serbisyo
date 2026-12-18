const test=require('node:test');
const assert=require('node:assert/strict');
const {announcementWindow,dateRange,localDateTime}=require('../services/requirements');
const {seal}=require('../utils/fileCrypto');
const {ensureDocument}=require('../services/documentSnapshot');
const {PDFDocument}=require('pdf-lib');
test('announcements use valid Philippine wall clock values and require ordered dates',()=>{
    assert.deepEqual(announcementWindow('2026-12-18T12:30','2026-12-19T09:30'),{from:'2026-12-18 12:30:00',until:'2026-12-19 09:30:00'});
    assert.throws(()=>announcementWindow('2026-12-18T12:30','2026-12-18T11:00'));
    assert.equal(localDateTime('2026-02-30T10:30'),null);
    assert.throws(()=>dateRange('2026-12-19','2026-12-18'));
    assert.deepEqual(dateRange('2026-12-01','2026-12-18'),['2026-12-01','2026-12-18']);
});
test('document reprint returns exactly the stored PDF without touching template, QR or signature',async()=>{
    const bytes=Buffer.from('%PDF-1.7\narchived bytes');let calls=0;
    const conn={execute:async(sql)=>{calls++;if(sql.includes('FROM tbl_Requests'))return [[{request_id:18,reference_no:'REQ-18'}]];if(sql.includes('FROM tbl_StoredFiles'))return [[{content:seal(bytes,'document_18.pdf.enc')}]];throw Error('Unexpected write or data read');}};
    const result=await ensureDocument(conn,18,{allowGenerate:false});assert.deepEqual(result.buffer,bytes);assert.equal(calls,2);
});
test('legacy issued document with no snapshot is not silently regenerated',async()=>{
    const conn={execute:async sql=>sql.includes('FROM tbl_Requests')?[[{request_id:18}]]:[[]]};
    await assert.rejects(()=>ensureDocument(conn,18,{allowGenerate:false}),/No original PDF/);
});
test('approved request generates a real PDF, encrypted archive and unique QR identifier',async()=>{
    const template=await PDFDocument.create();template.addPage([595.28,841.89]);
    const templateBytes=Buffer.from(await template.save());
    const sig=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR7sAAAAASUVORK5CYII=','base64');
    const request={request_id:19,reference_no:'REQ-19',first_name:'Maria',last_name:'Cruz',purpose:'Residency',address_street:'Sample Street',template_file:'template.pdf.enc',layout_config:'{}'};
    const writes=[];
    const conn={execute:async(sql,params)=>{
        if(sql.includes('FROM tbl_Requests'))return [[request]];
        if(sql.includes('FROM tbl_StoredFiles')){if(params[0]==='document_19.pdf.enc')return [[]];const bytes=params[0]==='signature.png.enc'?sig:templateBytes;return [[{content:seal(bytes,params[0]),is_public:0}]];}
        if(sql.includes('FROM tbl_DigitalSignatures'))return [[{signature_blob:'signature.png.enc'}]];
        if(sql.includes('FROM tbl_SystemSettings'))return [[{setting_key:'barangay_name',setting_value:'Barangay Malaya'}]];
        writes.push([sql,params]);return [{affectedRows:1}];
    }};
    const output=await ensureDocument(conn,19);assert.equal((await PDFDocument.load(output.buffer)).getPageCount(),1);
    assert.equal(writes.length,2);assert.equal(writes[0][1][0],'document_19.pdf.enc');assert.match(writes[1][1][0],/^[a-f0-9]{64}$/);
});
