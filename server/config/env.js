const path = require('node:path');
// Load private Brevo configuration first; explicit OS environment values still win.
require('dotenv').config({ path: [path.join(__dirname, '..', '.env.brevo.local'),path.join(__dirname, '..', '.env')], quiet: true });

const port = Number(process.env.PORT || 3000);
const dbHost = '127.0.0.1';
const dbPort = 3306;
const xamppRoot = path.resolve(process.env.XAMPP_ROOT || (process.platform === 'win32' ? 'C:\\xampp' : '/opt/lampp'));
const publicBase = process.env.PUBLIC_BASE_URL || 'https://eserbisyo.ragetech.dev';
const reviewerMode=process.env.ESERBISYO_REVIEWER==='1'&&process.env.DB_NAME==='eserbisyo_reviewer';
const dataRoot=path.join(__dirname,'..',...(reviewerMode?['reviewer-data']:[]));

function validateEnvironment() {
    const errors = [];
    if (!Number.isInteger(port) || port < 1 || port > 65535) errors.push('Invalid PORT');
    if (process.env.DB_HOST && !['localhost', dbHost].includes(process.env.DB_HOST)) errors.push('XAMPP MySQL must use 127.0.0.1');
    if (process.env.DB_PORT && Number(process.env.DB_PORT) !== dbPort) errors.push('XAMPP MySQL must use port 3306');
    if (!process.env.DB_USER || !process.env.DB_NAME) errors.push('Database user and name are required');
    if(process.env.ESERBISYO_REVIEWER==='1'&&!reviewerMode)errors.push('Reviewer mode must use the dedicated eserbisyo_reviewer database');
    if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) errors.push('JWT_SECRET must be at least 32 characters');
    if (!/^[a-f0-9]{64}$/i.test(process.env.ENCRYPTION_KEY || '')) errors.push('ENCRYPTION_KEY must contain 64 hexadecimal characters');
    try { const origin=new URL(publicBase); if (origin.protocol !== 'https:') errors.push('PUBLIC_BASE_URL must use HTTPS'); if(origin.hostname.toLowerCase().endsWith('.trycloudflare.com'))errors.push('Temporary tunnel hostnames are not supported'); }
    catch { errors.push('Invalid PUBLIC_BASE_URL'); }
    if (errors.length) throw new Error(errors.join('; '));
}

module.exports = { port, dbHost, dbPort, xamppRoot, publicBase, reviewerMode,dataRoot,validateEnvironment };
