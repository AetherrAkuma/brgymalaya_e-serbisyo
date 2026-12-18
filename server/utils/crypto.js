const crypto = require('node:crypto');
require('../config/env');
function getKey() {
    const raw=process.env.ENCRYPTION_KEY || '';
    if(!/^[a-f0-9]{64}$/i.test(raw))throw Error('Invalid encryption key');
    return Buffer.from(raw,'hex');
}
// SHA256 retained for FR6; changes to password hash algorithm need specification approval.
const hashPassword=password=>crypto.createHash('sha256').update(password).digest('hex');
function encryptData(text) {
    if(!text)return text;
    const iv=crypto.randomBytes(12);
    const cipher=crypto.createCipheriv('aes-256-gcm',getKey(),iv);
    const data=Buffer.concat([cipher.update(text,'utf8'),cipher.final()]);
    return ['v2',iv.toString('hex'),cipher.getAuthTag().toString('hex'),data.toString('hex')].join(':');
}
function decryptData(text) {
    if(!text||!text.includes(':'))return text;
    const parts=text.split(':');
    if(parts[0]==='v2'){
        const cipher=crypto.createDecipheriv('aes-256-gcm',getKey(),Buffer.from(parts[1],'hex'));
        cipher.setAuthTag(Buffer.from(parts[2],'hex'));
        return Buffer.concat([cipher.update(Buffer.from(parts[3],'hex')),cipher.final()]).toString('utf8');
    }
    const cipher=crypto.createDecipheriv('aes-256-cbc',getKey(),Buffer.from(parts[0],'hex'));
    return Buffer.concat([cipher.update(Buffer.from(parts[1],'hex')),cipher.final()]).toString('utf8');
}
module.exports={hashPassword,encryptData,decryptData};
