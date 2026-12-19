const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const db = require('../config/db');
const root = path.join(require('../config/env').dataRoot,'uploads');

function key() {
    const raw = process.env.ENCRYPTION_KEY || '';
    if (!/^[0-9a-f]{64}$/i.test(raw)) throw new Error('Invalid encryption key');
    return Buffer.from(raw, 'hex');
}
function safeId(id) {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_.-]{1,255}$/.test(id) || id === '.' || id === '..') throw new Error('Invalid file identifier');
    return id;
}
function mime(id) {
    if (/\.png(?:\.enc)?$/i.test(id)) return 'image/png';
    if (/\.jpe?g(?:\.enc)?$/i.test(id)) return 'image/jpeg';
    if (/\.webp(?:\.enc)?$/i.test(id)) return 'image/webp';
    if (/\.pdf(?:\.enc)?$/i.test(id)) return 'application/pdf';
    return 'application/octet-stream';
}
function seal(buffer, id) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
    cipher.setAAD(Buffer.from(id));
    const bytes = Buffer.concat([cipher.update(buffer), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), bytes]);
}
function open(buffer, id) {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), buffer.subarray(0,12));
    decipher.setAAD(Buffer.from(id));
    decipher.setAuthTag(buffer.subarray(12,28));
    return Buffer.concat([decipher.update(buffer.subarray(28)), decipher.final()]);
}
async function encryptAndSaveFile(buffer, id, isPublic = false, connection = db) {
    safeId(id);
    await connection.execute('INSERT INTO tbl_StoredFiles (file_id, content, mime_type, is_public) VALUES (?, ?, ?, ?)', [id, seal(buffer, id), mime(id), isPublic]);
    return id;
}
async function decryptFileBuffer(id, publicOnly = false, connection = db) {
    safeId(id);
    const [rows] = await connection.execute('SELECT content, is_public FROM tbl_StoredFiles WHERE file_id = ?', [id]);
    if (rows.length) {
        if (publicOnly && !rows[0].is_public) throw new Error('File not found');
        return open(rows[0].content, id);
    }
    // Read-only compatibility for previously encrypted files; migrate explicitly.
    if (publicOnly) return fs.readFile(path.join(root, 'announcements', id));
    const legacy = await fs.readFile(path.join(root, id));
    const decipher = crypto.createDecipheriv('aes-256-cbc', key(), legacy.subarray(0,16));
    return Buffer.concat([decipher.update(legacy.subarray(16)), decipher.final()]);
}
async function listSupportFiles(ref) {
    safeId(ref);
    const prefix = 'support_' + ref + '_';
    const [rows] = await db.execute('SELECT file_id FROM tbl_StoredFiles WHERE LEFT(file_id, ?) = ? AND is_public = FALSE', [prefix.length, prefix]);
    const legacy = await fs.readdir(root).catch(err => { if (err.code === 'ENOENT') return []; throw err; });
    return [...new Set([...rows.map(r => r.file_id), ...legacy.filter(id => id.startsWith(prefix))])];
}
async function readFileDate(id) {
    safeId(id);
    const [rows] = await db.execute('SELECT created_at FROM tbl_StoredFiles WHERE file_id = ?', [id]);
    if (rows.length) return new Date(rows[0].created_at);
    return (await fs.stat(path.join(root, id))).mtime;
}
async function deleteStoredFile(id, publicOnly = false) {
    safeId(id);
    await db.execute('DELETE FROM tbl_StoredFiles WHERE file_id = ? AND is_public = ?', [id, publicOnly]);
    await fs.unlink(path.join(root, ...(publicOnly ? ['announcements'] : []), id)).catch(e => { if (e.code !== 'ENOENT') throw e; });
}
module.exports = { encryptAndSaveFile, decryptFileBuffer, listSupportFiles, readFileDate, deleteStoredFile, mime, seal, open, safeId };
