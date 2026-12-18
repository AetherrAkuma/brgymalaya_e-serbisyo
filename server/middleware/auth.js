const jwt = require('jsonwebtoken');
const crypto = require('node:crypto');
const db = require('../config/db');
require('../config/env');
const secret = process.env.JWT_SECRET;
const version = hash => crypto.createHmac('sha256', secret).update(hash).digest('hex');
function generateToken(user) {
    return jwt.sign({ id: user.id, role: user.role, sessionVersion: version(user.passwordHash) }, secret, { algorithm:'HS256', expiresIn:'8h' });
}
async function verifyJWT(req,res,next) {
    if (req.user) return next();
    try {
        const token = req.headers.authorization?.match(/^Bearer ([^\s]+)$/)?.[1];
        if (!token) return res.status(401).json({error:'Sign in to continue.'});
        let decoded;
        try { decoded = jwt.verify(token, secret, {algorithms:['HS256']}); }
        catch { return res.status(401).json({error:'Session expired or invalid.'}); }
        const resident = decoded.role === 'Resident';
        const [rows] = await db.execute(resident
            ? 'SELECT password_hash, account_status, require_password_change FROM tbl_Residents WHERE resident_id = ?'
            : 'SELECT password_hash, account_status, require_password_change, role FROM tbl_BarangayOfficials WHERE user_id = ?', [decoded.id]);
        const account = rows[0];
        if (!account || account.account_status !== 'Active' || decoded.sessionVersion !== version(account.password_hash) || (!resident && decoded.role !== account.role)) return res.status(401).json({error:'Session revoked. Sign in again.'});
        const allowed = resident ? ['/api/v1/residents/me/profile','/api/v1/residents/me/password'] : ['/api/v1/admin/profile','/api/v1/admin/profile/security-check','/api/v1/admin/profile/password'];
        if (account.require_password_change && !allowed.includes(req.originalUrl.split('?')[0])) return res.status(403).json({error:'Change your temporary password first.',code:'PASSWORD_CHANGE_REQUIRED'});
        req.user = {id:decoded.id, role:decoded.role};
        next();
    } catch { res.status(503).json({error:'Authentication service unavailable.'}); }
}
const roleGuard = allowed => (req,res,next) => {
    const role = req.user?.role;
    if (!role) return res.status(401).json({error:'Authentication required.'});
    if (allowed.includes(role) || (role === 'Super Admin' && allowed.some(r => r !== 'Resident'))) return next();
    return res.status(403).json({error:'Insufficient permissions.'});
};
module.exports = { generateToken, verifyJWT, roleGuard };
