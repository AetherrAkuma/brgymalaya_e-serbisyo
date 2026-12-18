const test=require('node:test');
const assert=require('node:assert/strict');
process.env.JWT_SECRET='test-only-not-a-real-application-secret-1234567';
process.env.ENCRYPTION_KEY='ab'.repeat(32);
const {parseCsv,toCsv,validateRow}=require('../services/dataTransfer');
const db=require('../config/db');
const {recordPayment}=require('../services/paymentService');
test('CSV handles quoted commas, quotes, line breaks, and formula-safe export',()=>{
    assert.deepEqual(parseCsv('a,b\r\n"x,y","he said ""hello"""\r\n"one\ntwo",3'),[['a','b'],['x,y','he said "hello"'],['one\ntwo','3']]);
    assert.throws(()=>parseCsv('a,b\n"unfinished'));
    assert.match(toCsv(['name'],[{name:'=5+5'}]),/"'=5\+5"/);
    assert.equal(validateRow({first_name:'A',middle_name:'',last_name:'B',date_of_birth:'2000-01-01',civil_status:'Single',address_street:'Street',email_address:'x@example.com',contact_number:'09123456789'}),undefined);
});
test('payment stores actual fee and audit records, not received cash, atomically',async()=>{
    const original=db.getConnection;const calls=[];let committed=false;
    const mock={beginTransaction:async()=>{},execute:async(sql,args)=>{calls.push([sql,args]);if(sql.startsWith('SELECT'))return [[{request_status:'For Payment',base_fee:'50.00',payor_name:'Test Resident',purpose:'Clearance'}]];return [{affectedRows:1}];},commit:async()=>{committed=true;},rollback:async()=>{},release:()=>{}};
    db.getConnection=async()=>mock;
    try{
        const r=await recordPayment({requestId:1,amount:100,receipt:'TEST-1',actorId:2,ip:'127.0.0.1'});
        assert.equal(r.charged,50);assert.equal(r.change,50);assert.equal(committed,true);
        assert.equal(calls.find(([sql])=>sql.startsWith('INSERT INTO tbl_Payments'))[1][1],50);
        assert.equal(calls.filter(([sql])=>sql.startsWith('INSERT INTO tbl_AuditLogs')).length,2);
    }finally{db.getConnection=original;}
});
test.after(()=>db.end());
