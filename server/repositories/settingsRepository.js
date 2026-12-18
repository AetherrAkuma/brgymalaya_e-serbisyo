const db = require('../config/db');
async function getSetting(key, conn = db) {
    const [rows] = await conn.execute('SELECT setting_value FROM tbl_SystemSettings WHERE setting_key = ?', [key]);
    return rows[0]?.setting_value;
}
function enabled(value) { return value == null || !['false','0','off','disabled'].includes(String(value).toLowerCase().trim()); }
module.exports={getSetting,enabled};
