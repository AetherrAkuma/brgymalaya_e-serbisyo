const fs = require('node:fs');
const path = require('node:path');
const { xamppRoot } = require('./env');

function normalizeDirectory(directory, platform = process.platform) {
    const nativePath = platform === 'win32' ? path.win32 : path.posix;
    let result = nativePath.normalize(String(directory).replace(/[\\/]+$/, ''));
    if (platform === 'win32') result = result.toLowerCase();
    return result;
}

function isXamppBase(directory, root = xamppRoot, platform = process.platform) {
    const nativePath = platform === 'win32' ? path.win32 : path.posix;
    return normalizeDirectory(directory, platform) === normalizeDirectory(nativePath.join(root, 'mysql'), platform);
}

async function verifyXamppConnection(db) {
    const [rows] = await db.query('SELECT VERSION() AS version, @@basedir AS base_dir, @@port AS port, @@max_allowed_packet AS max_packet');
    const info = rows[0];
    if (!fs.existsSync(path.join(xamppRoot, 'mysql', 'bin', 'mysqld.exe')) && process.platform === 'win32') {
        throw new Error('XAMPP MySQL installation not found at the configured XAMPP_ROOT.');
    }
    if (!isXamppBase(info.base_dir) || Number(info.port) !== 3306) {
        throw new Error('Port 3306 is connected to a different database installation. Only XAMPP MySQL is permitted.');
    }
    return { version: info.version, maxPacket: Number(info.max_packet) };
}

module.exports = { isXamppBase, verifyXamppConnection };
