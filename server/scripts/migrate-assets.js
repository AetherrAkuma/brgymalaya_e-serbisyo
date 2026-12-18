const crypto = require('node:crypto');
const db = require('../config/db');
const fs = require('node:fs/promises');
const path = require('node:path');
const { decryptFileBuffer, encryptAndSaveFile, safeId } = require('../utils/fileCrypto');
const root = path.join(__dirname, '..', 'uploads');
async function run() {
    let copied = 0, skipped = 0;
    for (const publicOnly of [false, true]) {
        const directory = publicOnly ? path.join(root, 'announcements') : root;
        for (const entry of await fs.readdir(directory, {withFileTypes:true}).catch(e => { if(e.code === 'ENOENT') return []; throw e; })) {
            if (!entry.isFile() || (!publicOnly && !entry.name.endsWith('.enc'))) continue;
            const id = safeId(entry.name);
            const [existing] = await db.execute('SELECT file_id FROM tbl_StoredFiles WHERE file_id = ?', [id]);
            if (existing.length) { skipped++; continue; }
            const contents = await decryptFileBuffer(id, publicOnly);
            await encryptAndSaveFile(contents, id, publicOnly);
            const verified = await decryptFileBuffer(id, publicOnly);
            if (!crypto.timingSafeEqual(crypto.createHash('sha256').update(contents).digest(), crypto.createHash('sha256').update(verified).digest())) throw new Error('Asset verification failed');
            copied++;
        }
    }
    console.log('Assets copied and verified: ' + copied + '; already in database: ' + skipped + '. Original files retained.');
}
run().catch(e => {console.error('Asset migration failed:', e.code || e.message); process.exitCode=1;}).finally(()=>db.end());
