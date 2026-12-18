const { validateEnvironment } = require('../config/env');
const db = require('../config/db');
const { verifyXamppConnection } = require('../config/xampp');
(async()=>{
    try {
        validateEnvironment();
        const info = await verifyXamppConnection(db);
        console.log('[OK] XAMPP MySQL reachable on 127.0.0.1:3306; bundled engine '+info.version);
        if (info.maxPacket < 8 * 1024 * 1024) {
            console.warn('[WARNING] MySQL max_allowed_packet is below 8 MB. Large database-backed uploads and backups may fail. Set max_allowed_packet=32M in XAMPP my.ini [mysqld], then restart MySQL.');
        }
    }catch(e){console.error('[ERROR] Database preflight:',e.code || e.message);process.exitCode=1;}
    finally{await db.end();}
})();
