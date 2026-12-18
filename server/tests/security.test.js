const test=require('node:test'); const assert=require('node:assert/strict');
process.env.JWT_SECRET='test-secret-only-for-unit-tests-0000000000000';
process.env.ENCRYPTION_KEY='ab'.repeat(32);
const {encryptData,decryptData,hashPassword}=require('../utils/crypto');
const {seal,open,safeId}=require('../utils/fileCrypto');
const {verifyFileType}=require('../middleware/upload');
const {enabled}=require('../repositories/settingsRepository');
const {generateToken,verifyJWT,roleGuard}=require('../middleware/auth');
const db=require('../config/db');
test('AES-256-GCM round trip and tamper rejection',()=>{
    const input='09123456789';const encrypted=encryptData(input);
    assert.equal(decryptData(encrypted),input);assert.notEqual(encrypted,encryptData(input));
    const parts=encrypted.split(':');parts[3]=(parts[3][0]==='0'?'1':'0')+parts[3].slice(1);
    assert.throws(()=>decryptData(parts.join(':')));
});
test('database asset encryption binds encrypted data to identifier',()=>{
    const content=Buffer.from('private document');const encrypted=seal(content,'document.pdf.enc');
    assert.deepEqual(open(encrypted,'document.pdf.enc'),content);
    assert.throws(()=>open(encrypted,'other.pdf.enc'));
    assert.throws(()=>safeId('../secret'));assert.throws(()=>safeId('..'));
});
test('upload magic bytes',()=>{
    assert.equal(verifyFileType(Buffer.from('%PDF-1.7'),'application/pdf'),true);
    assert.equal(verifyFileType(Buffer.from('invalid'),'application/pdf'),false);
    assert.equal(verifyFileType(Buffer.from('89504e470d0a1a0a','hex'),'image/png'),true);
});
test('feature settings interpret false and true consistently',()=>{
    for(const value of ['false','0','off','disabled'])assert.equal(enabled(value),false);
    for(const value of ['true','1','on',undefined])assert.equal(enabled(value),true);
});
function response(){return {statusCode:200,status(n){this.statusCode=n;return this;},json(body){this.body=body;return this;}};}
test('Captain cannot access Super Admin operations',()=>{
    const res=response();roleGuard(['Super Admin'])({user:{role:'Captain'}},res,()=>assert.fail('unexpected permission'));
    assert.equal(res.statusCode,403);
});
test('sessions are invalidated by account block and changed password',async()=>{
    const original=db.execute; const hash=hashPassword('temporary');
    const token=generateToken({id:1,role:'Resident',passwordHash:hash});
    const req=()=>({headers:{authorization:'Bearer '+token},originalUrl:'/api/v1/requests/resident/me'});
    try{
        db.execute=async()=>[[{password_hash:hash,account_status:'Blocked',require_password_change:0}]];
        let result=response();await verifyJWT(req(),result,()=>assert.fail('blocked user passed'));assert.equal(result.statusCode,401);
        db.execute=async()=>[[{password_hash:hashPassword('changed'),account_status:'Active',require_password_change:0}]];
        result=response();await verifyJWT(req(),result,()=>assert.fail('old token passed'));assert.equal(result.statusCode,401);
        db.execute=async()=>[[{password_hash:hash,account_status:'Active',require_password_change:1}]];
        result=response();await verifyJWT(req(),result,()=>assert.fail('temporary password passed'));assert.equal(result.statusCode,403);
    }finally{db.execute=original;}
});
test.after(()=>db.end());
