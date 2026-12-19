const { validateEnvironment, port: PORT, publicBase, dataRoot } = require('./config/env');
validateEnvironment();
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const db = require('./config/db');
const crypto = require('crypto'); // Built-in for QR Hash generation

// Phase 1.2 Utilities
const { hashPassword, encryptData, decryptData } = require('./utils/crypto');
// Phase 1.3 Middleware
const { generateToken, verifyJWT, roleGuard } = require('./middleware/auth');
const { sqlSanitizer } = require('./middleware/sanitizer');
// Phase 1.4 File Handling
const { encryptAndSaveFile, decryptFileBuffer, listSupportFiles, readFileDate, deleteStoredFile, mime, safeId } = require('./utils/fileCrypto');
const { upload, uploadAnnouncement, validateFiles, verifyFileType } = require('./middleware/upload');
// Phase 7 PDF Engine
const { generateBarangayPDF } = require('./utils/pdfGenerator');
// Phase 8 Audit Logger
const { logAction, logLogin, logStatusChange, logDocumentPrint, logPayment } = require('./utils/auditLogger');
const { sendEmail, processOutbox, emailReady } = require('./utils/emailSender');
const { validEmail, emailConfiguration } = require('./utils/brevo');
const { validateEmailFormat, isDisposableEmail, checkDomainMx } = require('./utils/emailValidator');
const {
    generalLimiter,
    publicReadLimiter,
    authLimiter,
    registerLimiter,
    passwordResetLimiter,
    requestCreationLimiter,
    fileUploadLimiter,
    adminLimiter
} = require('./middleware/rateLimiter');

const { featureEnabled } = require('./middleware/featureToggle');
const { paymentHandler } = require('./services/paymentController');
const { announcementWindow, localDateTime, dateRange, documentFields, residentFields } = require('./services/requirements');
const {createResident,ResidentError,residentLock}=require('./services/residents');
const {auditedMutation}=require('./services/auditedMutation');
const { ensureDocument, DocumentError } = require('./services/documentSnapshot');
const {createRequest,RequestError}=require('./services/requestSubmission');
const { transition } = require('./services/requestHistory');
const liveUpdates=require('./services/liveUpdates');
const app = express();
let maintenance=false, inFlight=0,backgroundJobs=0;
app.use((req,res,next)=>{
    if(maintenance)return res.status(503).json({error:'System maintenance is in progress. Please try again shortly.'});
    if(req.path==='/api/v1/public/events')return next();
    if(['POST','PUT','DELETE'].includes(req.method)&&/^\/api\/v1\/admin\/(settings|announcements|document-types)(\/|$)/.test(req.path))res.once('finish',()=>{if(res.statusCode<300)liveUpdates.publish();});
    inFlight++;let done=false;const finish=()=>{if(!done){done=true;inFlight--;}};
    res.once('finish',finish);res.once('close',finish);next();
});


// CORS Configuration - Allow all origins for development/testing
app.use(cors({
    origin: (origin, callback) => callback(null, !origin || [publicBase, 'http://localhost:5173','http://127.0.0.1:5173','http://localhost:'+PORT,'http://127.0.0.1:'+PORT].includes(origin)),
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 'loopback' : false);
app.use((req,res,next) => {
    const publicHost=new URL(publicBase).hostname;
    if(req.hostname===publicHost&&!req.secure)return res.redirect(308,publicBase+req.originalUrl);
    if(req.secure)res.setHeader('Strict-Transport-Security','max-age=31536000');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Referrer-Policy','no-referrer');
    if(req.path.startsWith('/api/')) res.setHeader('Cache-Control','no-store');
    next();
});
app.use(express.json({limit:'1mb'}));

function getPublicFrontendBaseUrl(req) {
    const configuredBase = [
        process.env.FRONTEND_BASE_URL,
        process.env.PUBLIC_FRONTEND_URL,
        process.env.PUBLIC_URL,
        process.env.VERIFICATION_BASE_URL
    ].find(value => typeof value === 'string' && value.trim());

    if (configuredBase) {
        try {
            const parsed = new URL(configuredBase.trim());
            return `${parsed.protocol}//${parsed.host}`;
        } catch {
            return configuredBase.trim().replace(/\/+$/, '').replace(/\/(verify|reset-password)$/i, '');
        }
    }

    // Check forwarded headers first (set by Cloudflare tunnel / proxies)
    const fwdProto = req.headers['x-forwarded-proto'];
    const fwdHost = req.headers['x-forwarded-host'];
    const p = Array.isArray(fwdProto) ? fwdProto[0] : fwdProto;
    const h = Array.isArray(fwdHost) ? fwdHost[0] : fwdHost;
    if (p && h) {
        return `${p}://${h}`.replace(/\/+$/, '');
    }

    // Fall back to Origin/Referer from the request
    const originHeader = req.headers.origin || req.headers.referer || '';
    if (originHeader) {
        try {
            return new URL(originHeader).origin;
        } catch {
            // fall through to request host detection
        }
    }

    // Final fallback using Host header
    const fallbackProto = fwdProto || req.headers['x-forwarded-proto'] || 'http';
    const fallbackHost = fwdHost || req.headers['x-forwarded-host'] || req.headers.host || 'localhost:5173';
    const proto = Array.isArray(fallbackProto) ? fallbackProto[0] : fallbackProto;
    const host = Array.isArray(fallbackHost) ? fallbackHost[0] : fallbackHost;
    return `${proto}://${host}`.replace(/\/+$/, '');
}

// Safety Net Middleware for JSON Parsing Errors
app.use((err, req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
        return res.status(400).json({
            error: 'Malformed JSON or incorrect Content-Type header. If uploading a file, uncheck Content-Type in your headers and use form-data or binary.'
        });
    }
    next();
});

app.use('/api/v1', generalLimiter);
app.use(['/api/v1/public/announcements','/api/v1/public/settings','/api/v1/public/document-types'],publicReadLimiter);
// Parameterized queries preserve legitimate input; validate fields at their endpoints.

// Public static route: serve announcement images without auth (they are public content)
app.get('/uploads/announcements/:filename', async (req,res) => {
    try {
        const id = safeId(req.params.filename);
        const [rows] = await db.execute("SELECT announcement_id FROM tbl_Announcements WHERE image_path = ? AND status = 'Published' AND target_audience = 'All' AND date_posted <= NOW() AND (expiry_date IS NULL OR expiry_date > NOW())", ['/uploads/announcements/' + id]);
        if (!rows.length) return res.sendStatus(404);
        res.type(mime(id)).set('Cache-Control','no-cache').send(await decryptFileBuffer(id,true));
    } catch { res.sendStatus(404); }
});
async function deleteAnnouncementImage(imagePath) {
    if (!imagePath?.startsWith('/uploads/announcements/')) return;
    await deleteStoredFile(path.posix.basename(imagePath),true).catch(()=>{});
}

// Prefix rate limiters for administrative API groups
app.use('/api/v1/admin', verifyJWT, adminLimiter);
app.use('/api/v1/payments', verifyJWT, adminLimiter);

// ==========================================
// PHASE 1.1: DATABASE ENDPOINTS
// ==========================================
app.get('/api/v1/health', (req, res) => {
    res.status(200).json({ status: 'OK', uptime: process.uptime(), timestamp: new Date() });
});

app.get('/api/v1/health/db', async(req,res) => {
    try { await db.query('SELECT 1'); await db.query('SELECT file_id FROM tbl_StoredFiles LIMIT 0'); res.json({status:'success'}); }
    catch {res.status(503).json({status:'unavailable'});}
});

app.get('/api/v1/files/:filename', verifyJWT, roleGuard(['Admin', 'Captain', 'Secretary', 'Treasurer']), fileUploadLimiter, async (req, res) => {
    try {
        const decryptedBuffer = await decryptFileBuffer(req.params.filename);
        let mimeType = 'application/octet-stream';
        if (req.params.filename.includes('.png')) mimeType = 'image/png';
        else if (req.params.filename.includes('.jpg') || req.params.filename.includes('.jpeg')) mimeType = 'image/jpeg';
        else if (req.params.filename.includes('.pdf')) mimeType = 'application/pdf';

        res.setHeader('Content-Type', mimeType);
        res.send(decryptedBuffer);
    } catch (error) {
        res.status(404).json({ status: 'error', message: error.message });
    }
});

// ==========================================
// PHASE 2: IDENTITY & ACCOUNT MANAGEMENT
// ==========================================

app.post('/api/v1/auth/resident/register', registerLimiter, featureEnabled('resident_registration_enabled'), upload.single('id_proof_image'), validateFiles, async (req, res) => {
    try {
        if (!req.file?.buffer) return res.status(400).json({ error: 'Official ID proof is required.' });

        const normalizedEmail = String(req.body?.email_address || '').trim().toLowerCase();
        if (!validateEmailFormat(normalizedEmail)) {
            return res.status(400).json({ error: 'Please provide a valid email address.' });
        }
        const domain = normalizedEmail.split('@')[1];
        if (isDisposableEmail(domain)) {
            return res.status(400).json({ error: 'Temporary email addresses are not allowed. Please use a permanent email address.' });
        }
        try {
            const hasMx = await checkDomainMx(domain);
            if (!hasMx) {
                return res.status(400).json({ error: 'The email domain does not appear to be valid.' });
            }
        } catch (mxError) {
            console.warn('[EMAIL MX WARNING] Could not verify MX for domain:', domain, mxError.message);
        }

        const result = await createResident({ ...req.body, email_address: normalizedEmail }, { file: req.file, ip: req.ip });

        try {
            const rawToken = crypto.randomBytes(32).toString('hex');
            const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
            const ip = req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress;
            const userAgent = req.headers['user-agent'] || 'Unknown';

            await db.query(
                'INSERT INTO tbl_EmailVerification (user_id, email, token_hash, ip_request, user_agent, expires_at) VALUES (?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL 1 HOUR))',
                [result.resident_id, normalizedEmail, tokenHash, ip, userAgent]
            );

            if (emailReady()) {
                const frontendBaseUrl = getPublicFrontendBaseUrl(req);
                const verifyUrl = `${frontendBaseUrl}/verify-email?token=${rawToken}&email=${encodeURIComponent(normalizedEmail)}`;
                const emailSubject = 'Verify Your E-Serbisyo Account';
                const emailHtml = `
                    <h3>Welcome to E-Serbisyo Barangay Malaya!</h3>
                    <p>Thank you for registering, ${req.body.first_name || 'Resident'}. Please click the button below to verify your email address:</p>
                    <p style="margin: 20px 0;">
                        <a href="${verifyUrl}" style="background-color: #3b82f6; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Verify Email</a>
                    </p>
                    <p>This link is valid for 1 hour. If you did not register for E-Serbisyo, you can safely ignore this email.</p>
                    <br/>
                    <p>Best regards,<br/>E-Serbisyo Barangay Malaya Support</p>
                `;
                await sendEmail(normalizedEmail, emailSubject, emailHtml);
            }
        } catch (verifyErr) {
            console.warn('[EMAIL VERIFICATION WARNING]:', verifyErr.message);
        }

        res.status(201).json({ status: 'success', message: 'Resident registered. Await barangay verification.', ...result });
    } catch (e) {
        res.status(e instanceof ResidentError ? e.status : 500).json({ error: e instanceof ResidentError ? e.message : 'Unable to register. Verify your details and retry.' });
    }
});

// Endpoint: Verify Email
app.post('/api/v1/auth/verify-email', async (req, res) => {
    try {
        const { token, email } = req.body;

        if (!token || !email) {
            return res.status(400).json({ error: 'Verification token and email are required.' });
        }

        const normalizedEmail = String(email || '').trim().toLowerCase();
        const tokenStr = String(token).trim();
        const tokenHash = crypto.createHash('sha256').update(tokenStr).digest('hex');

        let [records] = await db.query(
            'SELECT verification_id FROM tbl_EmailVerification WHERE token_hash = ? AND email = ? AND is_verified = FALSE AND expires_at > NOW()',
            [tokenHash, normalizedEmail]
        );

        if (records && records.length > 0) {
            await db.query(
                'UPDATE tbl_EmailVerification SET is_verified = TRUE, verified_at = NOW() WHERE verification_id = ?',
                [records[0].verification_id]
            );
            return res.status(200).json({
                status: 'success',
                message: 'Email verified successfully! Your account is pending approval from Barangay Officials.',
                verified: true,
                already_verified: false
            });
        }

        let [alreadyVerified] = await db.query(
            'SELECT 1 FROM tbl_EmailVerification WHERE token_hash = ? AND email = ? AND is_verified = TRUE',
            [tokenHash, normalizedEmail]
        );

        if (alreadyVerified && alreadyVerified.length > 0) {
            return res.status(200).json({
                status: 'success',
                message: 'Email was already verified. Your account is pending approval from Barangay Officials.',
                verified: true,
                already_verified: true
            });
        }

        return res.status(400).json({ error: 'Invalid or expired verification link. Please try registering again.', verified: false });

    } catch (error) {
        console.error('[VERIFY EMAIL ERROR]:', error);
        res.status(500).json({ error: 'Internal server error during email verification.' });
    }
});

// Endpoint: Check Verification Status (no token required — safe to refresh)
app.get('/api/v1/auth/verify-status', async (req, res) => {
    try {
        const email = req.query.email;
        if (!email) {
            return res.status(400).json({ error: 'Email is required.' });
        }
        const normalizedEmail = String(email || '').trim().toLowerCase();
        const [records] = await db.query(
            'SELECT is_verified, expires_at FROM tbl_EmailVerification WHERE email = ? ORDER BY created_at DESC LIMIT 1',
            [normalizedEmail]
        );
        if (records && records.length > 0) {
            return res.json({
                status: 'success',
                verified: records[0].is_verified === 1 || records[0].is_verified === true,
                expires_at: records[0].expires_at,
                email: normalizedEmail
            });
        }
        return res.json({ status: 'success', verified: false, email: normalizedEmail });
    } catch (error) {
        console.error('[VERIFY STATUS ERROR]:', error);
        res.status(500).json({ error: 'Internal server error.' });
    }
});
// Endpoint: Unified Login (Handles both Officials and Residents)
app.post('/api/v1/auth/login', authLimiter, async (req, res) => {
    try {
        const { email_or_username, password } = req.body;

        if (typeof email_or_username !== 'string' || typeof password !== 'string' || !email_or_username.trim() || !password || email_or_username.length>255 || password.length>512) {
            await logAction({user_id:0,user_type:'System',table_affected:'auth',action_type:'LOGIN_FAILED',ip_address:req.ip});
            return res.status(400).json({ status: 'error', message: 'Credentials are required.' });
        }

        const hashedPassword = crypto.createHash('sha256').update(password).digest('hex');

        // 1. CHECK BARANGAY OFFICIALS TABLE
        const [officials] = await db.query(
            'SELECT user_id, full_name, username, role, account_status, require_password_change FROM tbl_BarangayOfficials WHERE (email_official = ? OR username = ?) AND password_hash = ?',
            [email_or_username, email_or_username, hashedPassword]
        );

        if (officials.length > 0) {
            const official = officials[0];

            if (official.account_status !== 'Active') {
                await logAction({user_id:official.user_id,user_type:'Official',table_affected:'auth',action_type:'LOGIN_DENIED',ip_address:req.ip});
                return res.status(403).json({ status: 'error', message: `Account is ${official.account_status}.` });
            }

            await db.query('UPDATE tbl_BarangayOfficials SET last_login = NOW() WHERE user_id = ?', [official.user_id]);

            const token = generateToken({ id: official.user_id, role: official.role, passwordHash: hashedPassword });
            await logLogin(official.user_id, 'Official', req.ip, req.headers['user-agent'], 'success');

            // [Inference] The frontend uses 'mustChange' to trigger the security modal.
            return res.status(200).json({
                status: 'success',
                message: 'Official login successful',
                token: token,
                role: official.role,
                first_name: official.full_name,
                // ONLY true if the DB flag is 1
                mustChange: official.require_password_change === 1
            });
        }

        // ---------------------------------------------------------
        // 2. CHECK RESIDENTS TABLE (If not an official)
        // ---------------------------------------------------------
        // FIX: Ensuring the variable is strictly named 'residents'
        const [residents] = await db.query(
            'SELECT resident_id, first_name, email_address, account_status, require_password_change FROM tbl_Residents WHERE email_address = ? AND password_hash = ?',
            [email_or_username, hashedPassword]
        );

        if (residents.length > 0) {
            const resident = residents[0];

            if (resident.account_status !== 'Active') {
                await logAction({user_id:resident.resident_id,user_type:'Resident',table_affected:'auth',action_type:'LOGIN_DENIED',ip_address:req.ip});
                // For blocked accounts: fetch rejection reason from Audit Logs (no schema column needed)
                let rejectionReason = null;
                if (resident.account_status === 'Blocked') {
                    try {
                        const [logs] = await db.query(
                            `SELECT new_value FROM tbl_AuditLogs
                             WHERE table_affected = 'tbl_Residents' AND record_id = ? AND action_type = 'registration.reject'
                             ORDER BY timestamp DESC LIMIT 1`,
                            [resident.resident_id]
                        );
                        if (logs.length > 0) {
                            const parsed = typeof logs[0].new_value === 'string' ? JSON.parse(logs[0].new_value) : logs[0].new_value;
                            rejectionReason = parsed?.rejection_reason || null;
                        }
                    } catch (_) { /* non-critical, proceed without reason */ }

                    return res.status(403).json({
                        status: 'error',
                        account_status: 'Blocked',
                        message: 'Your registration has been rejected by the Barangay.',
                        rejection_reason: rejectionReason
                    });
                }

                // Pending account
                return res.status(403).json({
                    status: 'error',
                    account_status: 'Pending',
                    message: 'Your account is still pending verification. You will be notified via email once approved.'
                });
            }

            // Generate Token
            const token = generateToken({ id: resident.resident_id, role: 'Resident', passwordHash: hashedPassword });
            await logLogin(resident.resident_id, 'Resident', req.ip);

            await logLogin(resident.resident_id, 'Resident', req.ip, req.headers['user-agent'], 'success');

            return res.status(200).json({
                status: 'success',
                message: 'Resident login successful',
                token: token,
                role: 'Resident',
                first_name: resident.first_name,
                mustChange: resident.require_password_change === 1
            });
        }

        // ---------------------------------------------------------
        // 3. NO MATCH FOUND IN EITHER TABLE
        // ---------------------------------------------------------
        await logAction({
            user_id: 0, user_type: 'System',
            table_affected: 'auth', record_id: null,
            action_type: 'user.login', outcome: 'failure',
            old_value: null, new_value: { attempted_credential: email_or_username },
            ip_address: req.ip, user_agent: req.headers['user-agent']
        });
        return res.status(401).json({ status: 'error', message: 'Invalid credentials. Please check your username/email and password.' });

    } catch (error) {
        console.error("[LOGIN ERROR]:", error);
        res.status(500).json({ status: 'error', message: 'Internal server error during login.' });
    }
});

// Endpoint: Forgot Password
app.post('/api/v1/auth/forgot-password', passwordResetLimiter, async (req, res) => {
    try {
        const rawEmail = req.body?.email;
        const normalizedEmail = String(rawEmail || '').trim().toLowerCase();
        if (!validEmail(normalizedEmail)) return res.status(400).json({ error: 'Enter a valid email address.' });
        // Same response for every account while delivery is disabled or unconfigured.
        if (!emailReady()) return res.status(503).json({ error: 'Password reset email is temporarily unavailable. Contact the barangay office for account assistance.' });

        let userId = null;
        let firstName = '';
        let isResident = false;

        // 1. Check if resident exists (allow password resets for existing accounts even if pending)
        const [residents] = await db.query('SELECT resident_id, first_name FROM tbl_Residents WHERE LOWER(TRIM(email_address)) = ?', [normalizedEmail]);
        if (residents.length > 0) {
            userId = residents[0].resident_id;
            firstName = residents[0].first_name;
            isResident = true;
        } else {
            // 2. Check if official exists
            const [officials] = await db.query('SELECT user_id, full_name FROM tbl_BarangayOfficials WHERE LOWER(TRIM(email_official)) = ?', [normalizedEmail]);
            if (officials.length > 0) {
                userId = officials[0].user_id;
                firstName = officials[0].full_name.split(' ')[0]; // Use first name
            }
        }

        // Security best practice: If email is not found, respond with the same success message to prevent user enumeration
        if (!userId) {
            return res.status(200).json({ status: 'success', message: 'If the account exists, password reset instructions will be emailed. Check your inbox and spam folder.' });
        }

        // 3. Generate secure reset token
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

        // 4. Save to tbl_PasswordReset
        const ip = req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress;
        const userAgent = req.headers['user-agent'] || 'Unknown';
        await db.query(
            'INSERT INTO tbl_PasswordReset (user_id, token_hash, email, ip_request, user_agent, expires_at) VALUES (?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL 1 HOUR))',
            [userId, tokenHash, normalizedEmail, ip, userAgent]
        );

        // 5. Construct Reset URL using VERIFICATION_BASE_URL (removing /verify subpath if it exists)
        const baseUrl = (publicBase + '/verify').replace('/verify', '');
        const resetUrl = `${baseUrl}/reset-password?token=${rawToken}&email=${encodeURIComponent(normalizedEmail)}`;

        // 6. Send email
        const emailSubject = 'Reset Your E-Serbisyo Account Password';
        const emailHtml = `
            <h3>Reset Password Request</h3>
            <p>Hi ${firstName},</p>
            <p>You requested a password reset for your E-Serbisyo account. Please click the button below to set a new password:</p>
            <p style="margin: 20px 0;">
                <a href="${resetUrl}" style="background-color: #3b82f6; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Reset Password</a>
            </p>
            <p>This link is valid for 1 hour. If you did not make this request, you can safely ignore this email.</p>
            <br/>
            <p>Best regards,<br/>E-Serbisyo Barangay Malaya Support</p>
        `;

        const queued = await sendEmail(normalizedEmail, emailSubject, emailHtml, { reset: true });
        if (!queued.success) await db.execute('UPDATE tbl_PasswordReset SET is_used=TRUE WHERE token_hash=?', [tokenHash]);

        await logAction({
            user_id: userId, user_type: 'System',
            table_affected: 'auth', record_id: null,
            action_type: 'user.forgot_password',
            old_value: null, new_value: { email: normalizedEmail, is_resident: isResident },
            ip_address: req.ip, user_agent: req.headers['user-agent']
        });

        res.status(200).json({ status: 'success', message: 'If the account exists, password reset instructions will be emailed. Check your inbox and spam folder.' });
    } catch (error) {
        console.error('[FORGOT PASSWORD ERROR]:', error);
        res.status(500).json({ error: 'Internal server error processing password reset.' });
    }
});

// Endpoint: Reset Password
app.post('/api/v1/auth/reset-password', passwordResetLimiter, async (req, res) => {
    try {
        const { email, token, new_password } = req.body;
        const normalizedEmail = String(email || '').trim().toLowerCase();

        if (!normalizedEmail || !token || !new_password) {
            return res.status(400).json({ error: 'Email, reset token, and new password are required.' });
        }

        // Backend password strength validation
        if (new_password.length < 8) {
            return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
        }

        // 1. Hash incoming token to match database
        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

        // 2. Query tbl_PasswordReset
        const [resets] = await db.query(
            'SELECT * FROM tbl_PasswordReset WHERE email = ? AND token_hash = ? AND is_used = FALSE AND expires_at > NOW() LIMIT 1',
            [normalizedEmail, tokenHash]
        );

        if (resets.length === 0) {
            // Increment attempt_count on all valid tokens for this email on mismatch
            await db.query(
                'UPDATE tbl_PasswordReset SET attempt_count = attempt_count + 1 WHERE email = ? AND is_used = FALSE AND expires_at > NOW()',
                [normalizedEmail]
            );
            // Auto-invalidate tokens that have exceeded the attempt threshold
            await db.query(
                'UPDATE tbl_PasswordReset SET is_used = TRUE WHERE email = ? AND attempt_count >= 5 AND is_used = FALSE',
                [normalizedEmail]
            );
            return res.status(400).json({ error: 'Invalid or expired password reset link.' });
        }

        const resetRecord = resets[0];

        // 3. Check if this token has been brute-forced
        if (resetRecord.attempt_count >= 5) {
            await db.query('UPDATE tbl_PasswordReset SET is_used = TRUE WHERE reset_id = ?', [resetRecord.reset_id]);
            return res.status(400).json({ error: 'This reset link has been invalidated due to too many failed attempts. Please request a new one.' });
        }

        // 4. Hash the new password
        const hashedPassword = hashPassword(new_password);

        // 5. Update the user password in appropriate table
        const connection = await db.getConnection();
        try {
            await connection.beginTransaction();
            const [claimed] = await connection.execute('UPDATE tbl_PasswordReset SET is_used=TRUE WHERE reset_id=? AND is_used=FALSE AND expires_at>NOW() AND attempt_count<5', [resetRecord.reset_id]);
            if (!claimed.affectedRows) { await connection.rollback(); return res.status(400).json({ error: 'Invalid or expired password reset link.' }); }
            const [resident] = await connection.execute("UPDATE tbl_Residents SET password_hash=?,require_password_change=0 WHERE resident_id=? AND LOWER(TRIM(email_address))=? AND account_status='Active'", [hashedPassword, resetRecord.user_id, normalizedEmail]);
            if (!resident.affectedRows) {
                const [official] = await connection.execute("UPDATE tbl_BarangayOfficials SET password_hash=?,require_password_change=0 WHERE user_id=? AND LOWER(TRIM(email_official))=? AND account_status='Active'", [hashedPassword, resetRecord.user_id, normalizedEmail]);
                if (!official.affectedRows) { await connection.rollback(); return res.status(400).json({ error: 'User account unavailable.' }); }
            }
            await connection.execute('UPDATE tbl_PasswordReset SET is_used=TRUE WHERE email=?', [normalizedEmail]);
            await connection.commit();
        } catch (e) { await connection.rollback(); throw e; } finally { connection.release(); }

        await logAction({
            user_id: resetRecord.user_id, user_type: 'System',
            table_affected: 'auth', record_id: resetRecord.reset_id,
            action_type: 'user.password_reset',
            old_value: null, new_value: { email: normalizedEmail },
            ip_address: req.ip, user_agent: req.headers['user-agent']
        });

        res.status(200).json({ status: 'success', message: 'Password has been reset successfully. You can now log in.' });
    } catch (error) {
        console.error('[RESET PASSWORD ERROR]:', error);
        res.status(500).json({ error: 'Internal server error resetting password.' });
    }
});

app.get('/api/v1/public/events', liveUpdates.connect);
app.get('/api/v1/public/announcements', async (req, res) => {
    try {
        const query = `
            SELECT announcement_id, title, content_body, image_path, target_audience, is_pinned, date_posted, status
            FROM tbl_Announcements
            WHERE (LOWER(status) = 'published' OR LOWER(status) = 'active') 
              AND date_posted <= NOW() AND target_audience = 'All' AND (expiry_date IS NULL OR expiry_date > NOW())
            ORDER BY is_pinned DESC, date_posted DESC
        `;
        const [announcements] = await db.query(query);
        res.status(200).json({ status: 'success', data: announcements });
    } catch (error) {
        console.error("[PUBLIC ANNOUNCEMENT FETCH ERROR]:", error);
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

app.get('/api/v1/public/document-types', async (req, res) => {
    try {
        const query = `
            SELECT doc_type_id, type_name, description, base_fee, requirements 
            FROM tbl_DocumentTypes 
            WHERE is_available = 1
        `;
        const [documents] = await db.query(query);
        res.status(200).json({ status: 'success', data: documents });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

app.get('/api/v1/public/settings', async (req, res) => {
    try {
        const query = `
            SELECT setting_key, setting_value, description 
            FROM tbl_SystemSettings 
            WHERE is_encrypted = FALSE AND setting_key IN ('barangay_name','barangay_address','contact_number','contact_email','barangay_logo','resident_registration_enabled','document_requests_enabled')
        `;
        const [settings] = await db.query(query);
        const formattedSettings = {};
        settings.forEach(setting => {
            formattedSettings[setting.setting_key] = setting.setting_value;
        });

        res.status(200).json({ status: 'success', data: formattedSettings });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

app.put('/api/v1/admin/settings/:setting_key', verifyJWT, roleGuard(['Super Admin']), async (req, res) => {
    try {
        const { setting_value } = req.body;
        const { setting_key } = req.params;

        if (setting_value === undefined || setting_value === null) {
            return res.status(400).json({ error: 'setting_value is required.' });
        }

        const [result] = await db.query(
            'UPDATE tbl_SystemSettings SET setting_value = ?, updated_by = ?, last_updated = NOW() WHERE setting_key = ?',
            [setting_value, req.user.id, setting_key]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ error: 'Setting key not found.' });
        }
        await logAction({user_id:req.user.id,user_type:'Official',table_affected:'tbl_SystemSettings',action_type:'UPDATE',new_value:{setting_key},ip_address:req.ip});

        // Audit Log
        await logAction({
            user_id: req.user.id, user_type: 'Official',
            table_affected: 'tbl_SystemSettings', record_id: null,
            action_type: 'system.settings_update',
            old_value: null, new_value: { setting_key, setting_value },
            ip_address: req.ip, user_agent: req.headers['user-agent']
        });

        res.status(200).json({ status: 'success', message: `Setting '${setting_key}' updated successfully.` });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 18: Create a Document Type (Captain, Secretary)
app.post('/api/v1/admin/document-types', verifyJWT, roleGuard(['Captain', 'Secretary']), async (req, res) => {
    try {
        let data;try{data=documentFields(req.body);}catch(e){return res.status(400).json({error:e.message});}
        const {type_name,description,base_fee,requirements,validity_days,is_available}=data;

        const insertQuery = `
            INSERT INTO tbl_DocumentTypes 
            (type_name, description, base_fee, requirements, validity_days, is_available, updated_by)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `;

        await auditedMutation(req,{table:'tbl_DocumentTypes',action:'CREATE',sql:insertQuery,params:[
            type_name, description || null, base_fee || 0.00, requirements || null,
            validity_days || 180, is_available !== undefined ? is_available : true, req.user.id
        ]});

        res.status(201).json({ status: 'success', message: 'Document type created successfully.' });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 18.5: Get All Document Types (Admin View - Includes Unavailable)
app.get('/api/v1/admin/document-types', verifyJWT, roleGuard(['Admin', 'Captain', 'Secretary']), async (req, res) => {
    try {
        const query = `SELECT * FROM tbl_DocumentTypes ORDER BY type_name ASC`;
        const [documents] = await db.query(query);
        res.status(200).json({ status: 'success', data: documents });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 19: Update a Document Type
app.put('/api/v1/admin/document-types/:id', verifyJWT, roleGuard(['Captain', 'Secretary']), async (req, res) => {
    try {
        let data;try{data=documentFields(req.body);}catch(e){return res.status(400).json({error:e.message});}
        const {type_name,description,base_fee,requirements,validity_days,is_available}=data;
        const { id } = req.params;

        const updateQuery = `
            UPDATE tbl_DocumentTypes 
            SET type_name = ?, description = ?, base_fee = ?, requirements = ?, validity_days = ?, is_available = ?, updated_by = ?
            WHERE doc_type_id = ?
        `;

        const result = await auditedMutation(req,{table:'tbl_DocumentTypes',id,action:'UPDATE',sql:updateQuery,params:[type_name,description??null,base_fee,requirements??null,validity_days,is_available,req.user.id,id]});

        if (result.affectedRows === 0) return res.status(404).json({ error: 'Document type not found.' });

        // Audit Log
        await logAction({
            user_id: req.user.id, user_type: 'Official',
            table_affected: 'tbl_DocumentTypes', record_id: Number(id),
            action_type: 'document_type.update',
            old_value: null, new_value: { type_name, base_fee, is_available },
            ip_address: req.ip, user_agent: req.headers['user-agent']
        });

        res.status(200).json({ status: 'success', message: 'Document type updated successfully.' });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// NEW Endpoint 19.5: Update Document Layout Config (Captain / Secretary)
app.put('/api/v1/admin/document-types/:id/layout', verifyJWT, roleGuard(['Captain', 'Secretary']), async (req, res) => {
    try {
        const { id } = req.params;
        const { layout_config } = req.body; // Expected format: { "name": {"x": 10, "y": 20}, ... }

        if (!layout_config || typeof layout_config !== 'object') {
            return res.status(400).json({ error: 'A valid layout_config object is required.' });
        }

        const configString = JSON.stringify(layout_config);
        const result = await auditedMutation(req,{table:'tbl_DocumentTypes',id,action:'UPDATE_LAYOUT',sql:'UPDATE tbl_DocumentTypes SET layout_config = ? WHERE doc_type_id = ?',params:[configString,id]});

        if (result.affectedRows === 0) return res.status(404).json({ error: 'Document type not found.' });

        await logAction({
            user_id: req.user.id, user_type: 'Official',
            table_affected: 'tbl_DocumentTypes', record_id: Number(id),
            action_type: 'document_type.layout_update',
            old_value: null, new_value: { layout_config: configString },
            ip_address: req.ip, user_agent: req.headers['user-agent']
        });

        res.status(200).json({ status: 'success', message: 'Layout configuration updated successfully.' });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});


// ==========================================
// PHASE: ANNOUNCEMENTS MANAGER
// ==========================================

// Endpoint 38: Get All Announcements (Admin View)
app.get('/api/v1/admin/announcements', verifyJWT, roleGuard(['Captain', 'Admin', 'Secretary', 'Treasurer']), async (req, res) => {
    try {
        const query = `
            SELECT a.*, o.full_name as posted_by_name 
            FROM tbl_Announcements a
            LEFT JOIN tbl_BarangayOfficials o ON a.posted_by = o.user_id
            ORDER BY a.is_pinned DESC, a.date_posted DESC
        `;
        const [announcements] = await db.query(query);
        res.status(200).json({ status: 'success', data: announcements });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 39: Create Announcement
// Endpoint 38.5: Upload Announcement Image (returns local image path)
app.post('/api/v1/admin/announcements/upload-image', verifyJWT, roleGuard(['Admin', 'Captain', 'Secretary']), fileUploadLimiter, uploadAnnouncement.single('announcement_image'), validateFiles, async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ status: 'error', message: 'No image file provided.' });
        const ext = {'image/png':'.png','image/jpeg':'.jpg','image/webp':'.webp'}[req.file.mimetype];
        const id = 'announcement_' + crypto.randomUUID() + ext;
        await encryptAndSaveFile(req.file.buffer,id,true);
        const imageUrl = '/uploads/announcements/' + id;
        res.status(200).json({ status: 'success', image_path: imageUrl });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 39: Create Announcement
app.post('/api/v1/admin/announcements', verifyJWT, roleGuard(['Captain', 'Admin', 'Secretary']), async (req, res) => {
    try {
        const { title, content_body, target_audience, is_pinned, status, date_posted, expiry_date, image_path } = req.body;
        let window; try { window=announcementWindow(date_posted,expiry_date); } catch(e) { return res.status(400).json({error:e.message}); }
        if(typeof title!=='string'||!title.trim()||title.length>255||typeof content_body!=='string'||!content_body.trim())return res.status(400).json({error:'Provide a title (up to 255 characters) and announcement content.'});
        const posted_by = req.user.id;
        const userRole = req.user.role;

        let finalStatus = status || 'Draft';
        if (userRole === 'Admin' && finalStatus === 'Published') {
            finalStatus = 'Pending Approval';
        }

        const insertQuery = `
            INSERT INTO tbl_Announcements (title, content_body, target_audience, is_pinned, status, date_posted, expiry_date, image_path, posted_by)
            VALUES (?, ?, ?, ?, ?, COALESCE(?,NOW()), ?, ?, ?)
        `;

        const [created]=await db.query(insertQuery, [
            title, content_body, target_audience || 'All',
            is_pinned ? 1 : 0, finalStatus,
            window.from, window.until, image_path || null, posted_by
        ]);
        await logAction({user_id:posted_by,user_type:'Official',table_affected:'tbl_Announcements',record_id:created.insertId,action_type:'CREATE',new_value:{status:finalStatus},ip_address:req.ip});

        // Audit Log
        await logAction({
            user_id: posted_by, user_type: 'Official',
            table_affected: 'tbl_Announcements', record_id: annResult.insertId,
            action_type: 'announcement.create',
            old_value: null, new_value: { title, status: finalStatus },
            ip_address: req.ip, user_agent: req.headers['user-agent']
        });

        const msg = finalStatus === 'Pending Approval'
            ? 'Announcement submitted for approval. It will be published once reviewed.'
            : 'Announcement created successfully.';
        res.status(201).json({ status: 'success', message: msg });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 40: Update Announcement (Supports native image_path)
app.put('/api/v1/admin/announcements/:id', verifyJWT, roleGuard(['Captain', 'Admin', 'Secretary']), async (req, res) => {
    try {
        const { id } = req.params;
        const { title, content_body, target_audience, is_pinned, status, date_posted, expiry_date, image_path, rejection_reason } = req.body;
        const userRole = req.user.role;
        const userId = req.user.id;

        const [existing] = await db.query('SELECT * FROM tbl_Announcements WHERE announcement_id = ?', [id]);
        if (existing.length === 0) return res.status(404).json({ error: 'Announcement not found.' });
        const announcement = existing[0];

        if (userRole === 'Admin' && announcement.posted_by !== userId) {
            return res.status(403).json({ error: 'You can only edit your own announcements.' });
        }

        if (title && content_body) {
            let window; try { window=announcementWindow(date_posted,expiry_date); } catch(e) { return res.status(400).json({error:e.message}); }
            let finalStatus = status || announcement.status;
            if (userRole === 'Admin') {
                if (finalStatus === 'Published') finalStatus = 'Pending Approval';
            }

            // If the image is being replaced or removed, delete the old file from disk
            const oldImagePath = announcement.image_path;
            const newImagePath = image_path !== undefined ? (image_path || null) : oldImagePath;
            const updateQuery = `
                UPDATE tbl_Announcements
                SET title = ?, content_body = ?, target_audience = ?, is_pinned = ?, status = ?, date_posted = CASE WHEN ? THEN COALESCE(?,NOW()) ELSE date_posted END, expiry_date = ?, image_path = ?
                WHERE announcement_id = ?
            `;
            await db.query(updateQuery, [
                title, content_body, target_audience,
                is_pinned ? 1 : 0, finalStatus,
                date_posted!==undefined, window.from, expiry_date===undefined?announcement.expiry_date:window.until, newImagePath, id
            ]);
            if(oldImagePath&&oldImagePath!==newImagePath)await deleteAnnouncementImage(oldImagePath);

            if (userRole !== 'Admin' && status === 'Published' && announcement.status === 'Pending Approval') {
                await logAction({
                    user_id: userId, user_type: 'Official', table_affected: 'tbl_Announcements',
                    record_id: id, action_type: 'announcement.approve',
                    old_value: { status: announcement.status }, new_value: { status: 'Published' },
                    ip_address: req.ip, user_agent: req.headers['user-agent']
                });
            }

            if (userRole !== 'Admin' && status === 'Draft' && announcement.status === 'Pending Approval' && rejection_reason) {
                // rejection_reason is NOT stored in tbl_Announcements column (not in PDF schema).
                // It is stored exclusively in tbl_AuditLogs.new_value JSON below.

                const [creator] = await db.query(
                    'SELECT o.full_name, o.email_official FROM tbl_BarangayOfficials o WHERE o.user_id = ?',
                    [announcement.posted_by]
                );
                if (creator.length > 0) {
                    await sendEmail(
                        creator[0].email_official,
                        'Announcement Rejected - E-Serbisyo',
                        `Hi ${creator[0].full_name},<br/><br/>Your announcement "<b>${announcement.title}</b>" was not approved.<br/><br/><b>Reason:</b> ${rejection_reason}<br/><br/>You can edit and resubmit it from the Broadcast Center.`
                    );
                }

                // Store rejection reason in Audit Log (new_value JSON) — zero schema changes
                await logAction({
                    user_id: userId, user_type: 'Official', table_affected: 'tbl_Announcements',
                    record_id: id, action_type: 'announcement.reject',
                    old_value: { status: announcement.status },
                    new_value: { status: 'Draft', rejection_reason },
                    ip_address: req.ip, user_agent: req.headers['user-agent']
                });
            }
        } else {
            let finalStatus = status || announcement.status;
            if (userRole === 'Admin' && finalStatus === 'Published') {
                return res.status(403).json({ error: 'Admins cannot publish announcements directly.' });
            }
            const updateQuery = `UPDATE tbl_Announcements SET is_pinned = ?, status = ? WHERE announcement_id = ?`;
            await db.query(updateQuery, [is_pinned ? 1 : 0, finalStatus, id]);
        }

        await logAction({user_id:userId,user_type:'Official',table_affected:'tbl_Announcements',record_id:id,action_type:'UPDATE',old_value:{status:announcement.status},new_value:{status:status||announcement.status},ip_address:req.ip});
        res.status(200).json({ status: 'success', message: 'Announcement updated successfully.' });
    } catch (error) {
        console.error("[ANNOUNCEMENT UPDATE ERROR]:", error);
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 40.5: Get Announcement Rejection Reason from Audit Logs (No schema column needed)
app.get('/api/v1/admin/announcements/:id/rejection-reason', verifyJWT, roleGuard(['Admin', 'Captain', 'Secretary']), async (req, res) => {
    try {
        const { id } = req.params;
        const [logs] = await db.query(
            `SELECT new_value FROM tbl_AuditLogs
             WHERE table_affected = 'tbl_Announcements' AND record_id = ? AND action_type = 'announcement.reject'
             ORDER BY timestamp DESC LIMIT 1`,
            [id]
        );
        if (logs.length === 0) return res.status(200).json({ status: 'success', rejection_reason: null });
        const parsed = typeof logs[0].new_value === 'string' ? JSON.parse(logs[0].new_value) : logs[0].new_value;
        res.status(200).json({ status: 'success', rejection_reason: parsed?.rejection_reason || null });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 41: Delete Announcement
app.delete('/api/v1/admin/announcements/:id', verifyJWT, roleGuard(['Captain', 'Admin']), async (req, res) => {
    try {
        const { id } = req.params;
        // Fetch image_path before deleting so we can clean up the file
        const [rows] = await db.query('SELECT image_path FROM tbl_Announcements WHERE announcement_id = ?', [id]);
        if(!rows.length)return res.status(404).json({error:'Announcement not found.'});
        await auditedMutation(req,{table:'tbl_Announcements',id,action:'DELETE',sql:'DELETE FROM tbl_Announcements WHERE announcement_id = ?',params:[id]});
        await deleteAnnouncementImage(rows[0].image_path);
        res.status(200).json({ status: 'success', message: 'Announcement deleted.' });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});


// Endpoint 37: Get All Residents for Admin Verification (All Officials Can View)
app.get('/api/v1/admin/residents', verifyJWT, roleGuard(['Admin', 'Captain', 'Secretary', 'Treasurer']), async (req, res) => {
    try {
        const query = `
            SELECT resident_id, first_name, middle_name, last_name, email_address, 
                   DATE_FORMAT(date_of_birth,'%Y-%m-%d') AS date_of_birth, civil_status, contact_number, address_street, account_status, id_proof_image
            FROM tbl_Residents
            ORDER BY CASE WHEN account_status = 'Pending' THEN 1 ELSE 2 END, last_name ASC
        `;
        const [residents] = await db.query(query);

        res.status(200).json({ status: 'success', data: residents.map(r=>({...r,contact_number:decryptData(r.contact_number)})) });
    } catch (error) {
        console.error("[FETCH RESIDENTS ERROR]:", error);
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Upgraded Endpoint 20.5: Manage Resident Account Status
app.put('/api/v1/admin/residents/:id/status', verifyJWT, roleGuard(['Admin', 'Captain', 'Secretary']), async (req, res) => {
    try {
        const { account_status } = req.body;
        const { id } = req.params;

        if (!['Pending', 'Active', 'Blocked'].includes(account_status)) {
            return res.status(400).json({ error: "Invalid status. Must be 'Pending', 'Active', or 'Blocked'." });
        }
        if(account_status!=='Active'&&!['Super Admin','Captain'].includes(req.user.role))return res.status(403).json({error:'Only the Captain or Super Admin can block or suspend accounts.'});
        const [current]=await db.execute('SELECT account_status,id_proof_image,email_address FROM tbl_Residents WHERE resident_id=?',[id]);
        if(!current.length)return res.status(404).json({error:'Resident not found.'});
        if(account_status==='Active'&&current[0].account_status==='Pending'&&!current[0].id_proof_image)return res.status(409).json({error:'A valid ID proof is required before activation.'});

        const [result] = await db.query(
            'UPDATE tbl_Residents SET account_status = ? WHERE resident_id = ?',
            [account_status, id]
        );

        if (result.affectedRows === 0) return res.status(404).json({ error: 'Resident not found.' });
        await logStatusChange(req.user.id,'Official','tbl_Residents',id,current[0].account_status,account_status,req.ip);
        if(account_status!==current[0].account_status)await sendEmail(current[0].email_address,'E-Serbisyo account status',`Your resident account status has been changed to ${account_status}. Sign in to review your account or contact the barangay.`);

        // Audit Log
        await logAction({
            user_id: req.user.id, user_type: 'Official',
            table_affected: 'tbl_Residents', record_id: Number(id),
            action_type: 'resident.status_change',
            old_value: null, new_value: { account_status },
            ip_address: req.ip, user_agent: req.headers['user-agent']
        });

        res.status(200).json({ status: 'success', message: `Resident account successfully marked as ${account_status}.` });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

app.put('/api/v1/admin/residents/:id/profile',verifyJWT,roleGuard(['Super Admin']),async(req,res)=>{
    let connection,locked=false;
    try{
        connection=await db.getConnection();
        const [[lock]]=await connection.execute('SELECT GET_LOCK(?,5) AS acquired',[residentLock]);
        if(Number(lock.acquired)!==1)return res.status(503).json({error:'Resident records are busy; retry shortly.'});
        locked=true;await connection.beginTransaction();
        const [rows]=await connection.execute("SELECT first_name,middle_name,last_name,DATE_FORMAT(date_of_birth,'%Y-%m-%d') AS date_of_birth,civil_status,email_address,contact_number,address_street FROM tbl_Residents WHERE resident_id=? FOR UPDATE",[req.params.id]);
        if(!rows.length){await connection.rollback();return res.status(404).json({error:'Resident not found.'});}
        const old={...rows[0],contact_number:decryptData(rows[0].contact_number)};
        let r;try{r=residentFields({...old,...req.body});}catch(e){await connection.rollback();return res.status(400).json({error:e.message});}
        const [duplicates]=await connection.execute('SELECT resident_id FROM tbl_Residents WHERE resident_id<>? AND (email_address=? OR (LOWER(TRIM(first_name))=LOWER(TRIM(?)) AND LOWER(TRIM(last_name))=LOWER(TRIM(?)) AND LOWER(TRIM(address_street))=LOWER(TRIM(?))))',[req.params.id,r.email_address,r.first_name,r.last_name,r.address_street]);
        if(duplicates.length){await connection.rollback();return res.status(409).json({error:'Another resident has this email or name and address.'});}
        await connection.execute('UPDATE tbl_Residents SET first_name=?,middle_name=?,last_name=?,date_of_birth=?,civil_status=?,email_address=?,contact_number=?,address_street=? WHERE resident_id=?',[r.first_name,r.middle_name||null,r.last_name,r.date_of_birth,r.civil_status,r.email_address,encryptData(r.contact_number),r.address_street,req.params.id]);
        if(old.email_address!==r.email_address)await connection.execute('UPDATE tbl_PasswordReset SET is_used=TRUE WHERE email=?',[old.email_address]);
        await connection.execute("INSERT INTO tbl_AuditLogs (user_id,user_type,table_affected,record_id,action_type,new_value,ip_address) VALUES (?,'Official','tbl_Residents',?,'UPDATE',?,?)",[req.user.id,req.params.id,JSON.stringify({fields:Object.keys(r).filter(k=>String(old[k]??'')!==r[k])}),req.ip]);
        await connection.commit();res.json({message:'Resident profile corrected; archived documents are unchanged.'});
    }catch(e){if(connection)await connection.rollback();res.status(e.code==='ER_DUP_ENTRY'?409:500).json({error:e.code==='ER_DUP_ENTRY'?'Email already belongs to another resident.':'Unable to correct resident profile.'});}finally{if(connection){if(locked)await connection.execute('SELECT RELEASE_LOCK(?)',[residentLock]).catch(()=>{});connection.release();}}
});

// Endpoint 20.6: Reject Resident Registration (Admin/Captain/Secretary)
// NOTE: rejection_reason is NOT stored in tbl_Residents column (not in PDF schema).
// It is stored in tbl_AuditLogs.new_value JSON (action_type: 'registration.reject').
app.put('/api/v1/admin/residents/:id/reject', verifyJWT, roleGuard(['Admin', 'Captain', 'Secretary']), async (req, res) => {
    try {
        const { id } = req.params;
        const { rejection_reason } = req.body;
        const userId = req.user.id;

        if (!rejection_reason || !rejection_reason.trim()) {
            return res.status(400).json({ error: 'Rejection reason is required.' });
        }

        const [resident] = await db.query(
            'SELECT first_name, email_address FROM tbl_Residents WHERE resident_id = ? AND account_status = ?',
            [id, 'Pending']
        );
        if (resident.length === 0) return res.status(404).json({ error: 'Pending resident not found.' });

        // Only update account_status — rejection_reason lives in tbl_AuditLogs
        await db.query(
            'UPDATE tbl_Residents SET account_status = ? WHERE resident_id = ?',
            ['Blocked', id]
        );

        await sendEmail(
            resident[0].email_address,
            'Registration Rejected - E-Serbisyo Barangay Malaya',
            `Hi ${resident[0].first_name},<br/><br/>Your registration was not approved.<br/><br/><b>Reason:</b> ${rejection_reason}<br/><br/>If you have questions, please visit the Barangay Hall for assistance.`
        );

        // Store rejection reason in the Audit Log (new_value JSON) — zero schema changes
        await logAction({
            user_id: userId, user_type: 'Official', table_affected: 'tbl_Residents',
            record_id: id, action_type: 'registration.reject',
            old_value: { account_status: 'Pending' },
            new_value: { account_status: 'Blocked', rejection_reason },
            ip_address: req.ip, user_agent: req.headers['user-agent']
        });

        res.status(200).json({ status: 'success', message: 'Registration rejected. Resident has been notified.' });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 20.7: Get Resident Rejection Reason from Audit Logs (No schema column needed)
app.get('/api/v1/admin/residents/:id/rejection-reason', verifyJWT, roleGuard(['Admin', 'Captain', 'Secretary']), async (req, res) => {
    try {
        const { id } = req.params;
        const [logs] = await db.query(
            `SELECT new_value FROM tbl_AuditLogs
             WHERE table_affected = 'tbl_Residents' AND record_id = ? AND action_type = 'registration.reject'
             ORDER BY timestamp DESC LIMIT 1`,
            [id]
        );
        if (logs.length === 0) return res.status(200).json({ status: 'success', rejection_reason: null });
        const parsed = typeof logs[0].new_value === 'string' ? JSON.parse(logs[0].new_value) : logs[0].new_value;
        res.status(200).json({ status: 'success', rejection_reason: parsed?.rejection_reason || null });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// ==========================================
// PHASE 5: THE DOCUMENT REQUEST ENGINE
// ==========================================

// Endpoint 21: Submit a Document Request (Resident Only)
// FIX: Added upload.single('id_proof_image') to parse the FormData!
// Endpoint 21: Create Document Request (With Secure Server-Side File Loophole)
// UPDATE: Changed from upload.single to upload.fields
app.post('/api/v1/requests',verifyJWT,roleGuard(['Resident']),requestCreationLimiter,featureEnabled('document_requests_enabled'),upload.fields([{name:'id_proof_image',maxCount:1},{name:'supporting_docs',maxCount:5}]),validateFiles,async(req,res)=>{
    try{
        const result=await createRequest({residentId:req.user.id,docTypeId:req.body.doc_type_id,purpose:req.body.purpose,files:req.files,actor:req.user.id,ip:req.ip});
        res.status(201).json({status:'success',message:'Document request submitted successfully.',...result});
    }catch(e){res.status(e instanceof RequestError?e.status:500).json({error:e instanceof RequestError?e.message:'Unable to submit the request. Check your details and try again.'});}
});

// Endpoint 22: View My Requests (Resident Only)
app.get('/api/v1/requests/resident/me', verifyJWT, roleGuard(['Resident']), async (req, res) => {
    try {
        const resident_id = req.user.id;

        const query = `
            SELECT r.request_id, r.reference_no, dt.type_name, r.purpose, r.request_status, r.date_requested, r.pickup_date, r.rejection_reason
            FROM tbl_Requests r
            JOIN tbl_DocumentTypes dt ON r.doc_type_id = dt.doc_type_id
            WHERE r.resident_id = ?
            ORDER BY r.date_requested DESC
        `;
        const [requests] = await db.query(query, [resident_id]);

        res.status(200).json({ status: 'success', data: requests });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 23: Get Pending Requests (Secretary / Captain)
app.get('/api/v1/requests/pending', verifyJWT, roleGuard(['Secretary', 'Captain']), adminLimiter, async (req, res) => {
    try {
        const query = `
            SELECT r.request_id, r.reference_no, res.first_name, res.last_name, res.id_proof_image, dt.type_name, r.purpose, r.date_requested
            FROM tbl_Requests r
            JOIN tbl_Residents res ON r.resident_id = res.resident_id
            JOIN tbl_DocumentTypes dt ON r.doc_type_id = dt.doc_type_id
            WHERE r.request_status = 'Pending'
            ORDER BY r.date_requested ASC
        `;
        const [pendingRequests] = await db.query(query);

        res.status(200).json({ status: 'success', data: pendingRequests });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});


// Endpoint 24: Initial Verification (Secretary / Captain)
// Upgraded Endpoint 24: Initial Verification (With Audit Logging)
app.put('/api/v1/requests/:request_id/verify', verifyJWT, roleGuard(['Admin', 'Captain', 'Secretary', 'Treasurer']), adminLimiter, async (req, res) => {
    try {
        const { action, rejection_reason } = req.body; // action: 'Approve' or 'Reject'
        const { request_id } = req.params;
        const official_id = req.user.id;

        if (action === 'Reject' && !String(rejection_reason || '').trim()) return res.status(400).json({error:'A rejection reason is required.'});
        if (!['Approve', 'Reject'].includes(action)) {
            return res.status(400).json({ error: "Invalid action. Must be 'Approve' or 'Reject'." });
        }

        // 1. Get current status, reference number, resident contact info, and document details
        const [current] = await db.query(`
            SELECT r.request_status, r.reference_no, r.resident_id, res.first_name, res.email_address, dt.type_name, dt.base_fee, r.purpose
            FROM tbl_Requests r
            JOIN tbl_Residents res ON r.resident_id = res.resident_id
            JOIN tbl_DocumentTypes dt ON r.doc_type_id = dt.doc_type_id
            WHERE r.request_id = ?
        `, [request_id]);
        if (current.length === 0) return res.status(404).json({ error: 'Request not found.' });

        const oldStatus = current[0].request_status;
        const refNo = current[0].reference_no;
        const resident_id = current[0].resident_id;
        const { first_name, email_address, type_name, base_fee, purpose } = current[0];

        let newStatus = action === 'Reject' ? 'Rejected' : (Number(base_fee) === 0 ? 'Processing' : 'For Payment');

        // 2. Update the database
        await transition({id:request_id,from:['Pending'],to:newStatus,actor:official_id,ip:req.ip,reason:action==='Reject'?String(rejection_reason).trim():null,generate:action==='Approve'});

        // 4. Send Email Notification
        let emailSubject = '';
        let emailHtml = '';

        if (newStatus !== 'Rejected') {
            const isJobseeker = purpose && purpose.includes('[FIRST-TIME JOBSEEKER]');
            const isFree = Number(base_fee) === 0;

            emailSubject = `Document Request Approved - Reference #${refNo}`;
            
            if (isJobseeker) {
                emailHtml = `Hi ${first_name},<br/><br/>Your request for <b>${type_name}</b> (Reference No: <b>${refNo}</b>) has been approved!<br/><br/>Under the First-Time Jobseekers Assistance Act (RA 11261), your document is <b>exempted from fees</b>. Please present your Reference Number and original signed Oath/Agreement at the Treasurer's desk to verify your exemption.<br/><br/>Thank you!`;
            } else if (isFree) {
                emailHtml = `Hi ${first_name},<br/><br/>Your request for <b>${type_name}</b> (Reference No: <b>${refNo}</b>) has been approved!<br/><br/>This document is <b>free of charge</b> and will proceed directly to processing.<br/><br/>Thank you!`;
            } else {
                emailHtml = `Hi ${first_name},<br/><br/>Your request for <b>${type_name}</b> (Reference No: <b>${refNo}</b>) has been approved!<br/><br/>To proceed with document processing, please pay the fee of <b>PHP ${base_fee}</b> at the Barangay Treasurer's office.<br/><br/>Thank you!`;
            }
        } else {
            emailSubject = `Document Request Rejected - Reference #${refNo}`;
            emailHtml = `Hi ${first_name},<br/><br/>Your request for <b>${type_name}</b> (Reference No: <b>${refNo}</b>) was rejected.<br/><br/><b>Reason for Rejection:</b> ${rejection_reason || 'No specific reason provided.'}<br/><br/>If you have questions, please visit or contact the Barangay Hall.`;
        }

        await sendEmail(email_address, emailSubject, emailHtml);

        res.status(200).json({
            status: 'success',
            message: `Request successfully marked as ${newStatus}.`
        });

    } catch (error) {
        console.error("[VERIFICATION ERROR]:", error);
        if(error instanceof DocumentError)return res.status(error.status).json({error:error.message,message:error.message});
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 24.3: Get Admin Dashboard Statistics (Upgraded with Chart Data)
app.get('/api/v1/admin/dashboard-stats', verifyJWT, roleGuard(['Admin', 'Captain', 'Secretary', 'Treasurer']), async (req, res) => {
    try {
        // 1. Get Request Status Counts from tbl_Requests
        const [reqStats] = await db.query(`
            SELECT 
                SUM(CASE WHEN request_status = 'Pending' THEN 1 ELSE 0 END) as pending_count,
                SUM(CASE WHEN request_status = 'For Payment' THEN 1 ELSE 0 END) as payment_count,
                SUM(CASE WHEN request_status = 'Processing' THEN 1 ELSE 0 END) as processing_count,
                SUM(CASE WHEN request_status = 'Ready for Pickup' THEN 1 ELSE 0 END) as ready_count,
                COUNT(*) as total_requests
            FROM tbl_Requests
        `);

        // 2. Get Collection Stats (Handling public funds, not profit)
        const [finStats] = await db.query(`
            SELECT SUM(amount_paid) as total_collections 
            FROM tbl_Payments 
            WHERE payment_status = 'Paid'
        `);

        // 2a. Today's collections
        const [todayCollections] = await db.query(`
            SELECT SUM(amount_paid) as today_collections 
            FROM tbl_Payments 
            WHERE payment_status = 'Paid' AND DATE(payment_date) = CURDATE()
        `);

        // 2b. This week's collections
        const [weekCollections] = await db.query(`
            SELECT SUM(amount_paid) as week_collections 
            FROM tbl_Payments 
            WHERE payment_status = 'Paid' AND payment_date >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
        `);

        // 2c. This month's collections
        const [monthCollections] = await db.query(`
            SELECT SUM(amount_paid) as month_collections 
            FROM tbl_Payments 
            WHERE payment_status = 'Paid' AND payment_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
        `);

        // 3. NEW: Document Demand (For the Doughnut Chart)
        const [docDemand] = await db.query(`
            SELECT dt.type_name as name, COUNT(r.request_id) as value 
            FROM tbl_Requests r 
            JOIN tbl_DocumentTypes dt ON r.doc_type_id = dt.doc_type_id 
            GROUP BY dt.type_name
        `);

        // 4. NEW: 7-Day Trend (For the Area Chart)
        const [trend] = await db.query(`
            SELECT DATE_FORMAT(date_requested, '%b %d') as date, COUNT(*) as count 
            FROM tbl_Requests 
            WHERE date_requested >= DATE_SUB(CURDATE(), INTERVAL 7 DAY) 
            GROUP BY DATE_FORMAT(date_requested, '%b %d') 
            ORDER BY MIN(date_requested) ASC
        `);

        // 5. Recent payment history for Treasurer Ledger
        const [recentPayments] = await db.query(`
            SELECT 
                p.payment_id,
                p.amount_paid,
                p.or_number,
                p.payment_date,
                p.payor_name,
                dt.type_name,
                r.reference_no
            FROM tbl_Payments p
            JOIN tbl_Requests r ON p.request_id = r.request_id
            JOIN tbl_DocumentTypes dt ON r.doc_type_id = dt.doc_type_id
            ORDER BY p.payment_date DESC
            LIMIT 5
        `);

        // 6. Get Pending Residents Count
        const [resStats] = await db.query(`
            SELECT COUNT(*) as pending_residents 
            FROM tbl_Residents 
            WHERE account_status = 'Pending'
        `);

        // 7. System health info
        let dbStatus = 'connected';
        let tableCount = 0;
        let dbError = null;
        try {
            const [tables] = await db.query('SHOW TABLES');
            tableCount = tables.length;
        } catch (e) {
            dbStatus = 'disconnected';
            dbError = e.message;
        }

        // 8. Resident / Official counts
        const [residentCount] = await db.query('SELECT COUNT(*) as c FROM tbl_Residents');
        const [officialCount] = await db.query('SELECT COUNT(*) as c FROM tbl_BarangayOfficials');

        // 9. Activity in last 24h
        const [recentActivity] = await db.query(`
            SELECT COUNT(*) as c FROM tbl_AuditLogs
            WHERE timestamp >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
        `);

        res.status(200).json({ 
            status: 'success', 
            data: {
                pending: Number(reqStats[0].pending_count || 0),
                forPayment: Number(reqStats[0].payment_count || 0),
                processing: Number(reqStats[0].processing_count || 0),
                ready: Number(reqStats[0].ready_count || 0),
                totalRequests: Number(reqStats[0].total_requests || 0),
                totalCollections: Number(finStats[0].total_collections || 0),
                todayCollections: Number(todayCollections[0].today_collections || 0),
                weekCollections: Number(weekCollections[0].week_collections || 0),
                monthCollections: Number(monthCollections[0].month_collections || 0),
                documentDemand: docDemand,
                trendData: trend,
                recentPayments: recentPayments,
                pendingResidents: Number(resStats[0].pending_residents || 0),
                system: {
                    uptime: Math.floor(process.uptime()),
                    nodeVersion: process.version,
                    platform: process.platform,
                    memoryUsage: process.memoryUsage(),
                    dbStatus,
                    dbTables: tableCount,
                    dbError,
                    totalResidents: Number(residentCount[0].c || 0),
                    totalOfficials: Number(officialCount[0].c || 0),
                    activity24h: Number(recentActivity[0].c || 0)
                }
            }
        });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 29: Process Payment (Treasurer/Admin Only)
app.put('/api/v1/payments/:request_id', verifyJWT, roleGuard(['Treasurer']), (req,res)=>paymentHandler(req,res));

app.get('/api/v1/residents/me/id-proof', verifyJWT, roleGuard(['Resident']), async (req, res) => {
    try {
        const residentId = req.user.id;
        const [rows] = await db.query(
            'SELECT id_proof_image FROM tbl_Residents WHERE resident_id = ?',
            [residentId]
        );

        if (rows.length === 0 || !rows[0].id_proof_image) {
            return res.status(404).json({ status: 'error', message: 'ID Proof not found.' });
        }

        const filename = rows[0].id_proof_image;
        const decryptedBuffer = await decryptFileBuffer(filename);

        let mimeType = 'application/octet-stream';
        if (filename.toLowerCase().includes('.png')) mimeType = 'image/png';
        else if (filename.toLowerCase().includes('.jpg') || filename.toLowerCase().includes('.jpeg')) mimeType = 'image/jpeg';
        else if (filename.toLowerCase().includes('.pdf')) mimeType = 'application/pdf';

        res.setHeader('Content-Type', mimeType);
        res.send(decryptedBuffer);
    } catch (error) {
        console.error("[RESIDENT GET ID PROOF ERROR]:", error);
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 24.5b: Update Resident ID Proof File (Resident Only)
app.put('/api/v1/residents/me/update-id', verifyJWT, roleGuard(['Resident']), fileUploadLimiter, upload.single('id_proof_image'), validateFiles, async (req, res) => {
    try {
        const residentId = req.user.id;
        if (!req.file || !req.file.buffer) {
            return res.status(400).json({ status: 'error', message: 'No file uploaded.' });
        }

        const idFile = req.file;
        let ext = '.bin';
        if (idFile.mimetype === 'image/jpeg') ext = '.jpg';
        else if (idFile.mimetype === 'image/png') ext = '.png';
        else if (idFile.mimetype === 'application/pdf') ext = '.pdf';

        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const savedFilename = `idproof_reg_${uniqueSuffix}${ext}.enc`;

        await encryptAndSaveFile(idFile.buffer, savedFilename);

        await db.query('UPDATE tbl_Residents SET id_proof_image = ? WHERE resident_id = ?', [savedFilename, residentId]);

        res.status(200).json({ status: 'success', message: 'ID Proof updated successfully.', filename: savedFilename });
    } catch (error) {
        console.error("[UPDATE ID PROOF ERROR]:", error);
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 24.6: Get My Profile (Resident Only)
app.get('/api/v1/residents/me/profile', verifyJWT, roleGuard(['Resident']), async (req, res) => {
    try {
        const residentId = req.user.id;

        // 1. Match the real column names: address_street and contact_number
        const [rows] = await db.query(
            'SELECT first_name, last_name, email_address, contact_number, address_street, account_status, id_proof_image, require_password_change FROM tbl_Residents WHERE resident_id = ?',
            [residentId]
        );

        if (rows.length === 0) {
            return res.status(404).json({ status: 'error', message: 'User not found.' });
        }

        const user = rows[0];

        // 2. Decrypt the contact number (using your Phase 1 utility)
        // If it was encrypted with encryptData, we use decryptData here.
        try {
            if (user.contact_number) {
                user.contact_number = decryptData(user.contact_number);
            }
        } catch (decErr) {
            console.error("Decryption failed, showing raw value instead.");
        }

        res.status(200).json({ status: 'success', data: user });
    } catch (error) {
        console.error("PROFILE FETCH ERROR:", error.message);
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint: Update Resident Password (Resident Only)
app.put('/api/v1/residents/me/password', verifyJWT, roleGuard(['Resident']), async (req, res) => {
    try {
        const { current_password, new_password } = req.body;
        if(typeof current_password !== 'string' || typeof new_password !== 'string' || current_password === new_password) return res.status(400).json({error:'Enter a different password.'});
        const residentId = req.user.id;

        if (!current_password || !new_password) {
            return res.status(400).json({ error: 'Current and new password are required.' });
        }
        if (new_password.length < 8) {
            return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
        }

        const [user] = await db.query('SELECT password_hash FROM tbl_Residents WHERE resident_id = ?', [residentId]);
        if (user.length === 0) {
            return res.status(404).json({ error: 'Resident not found' });
        }

        const hashedCurrent = crypto.createHash('sha256').update(current_password).digest('hex');
        if (hashedCurrent !== user[0].password_hash) {
            return res.status(400).json({ error: 'Incorrect current password' });
        }

        const hashedNew = crypto.createHash('sha256').update(new_password).digest('hex');

        await db.query(
            'UPDATE tbl_Residents SET password_hash = ?, require_password_change = 0 WHERE resident_id = ?',
            [hashedNew, residentId]
        );

        await logAction({
            user_id: residentId, user_type: 'Resident',
            table_affected: 'tbl_Residents', record_id: residentId,
            action_type: 'user.password_change',
            old_value: null, new_value: { changed_at: new Date().toISOString() },
            ip_address: req.ip, user_agent: req.headers['user-agent']
        });

        res.status(200).json({ status: 'success', message: 'Password updated successfully and account secured.', token: generateToken({ id: residentId, role: 'Resident', passwordHash: hashedNew }) });
    } catch (error) {
        console.error("RESIDENT PASSWORD UPDATE ERROR:", error.message);
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 42: Get Current Official's Profile
app.get('/api/v1/admin/profile', verifyJWT, roleGuard(['Admin', 'Captain', 'Secretary', 'Treasurer']), async (req, res) => {
    try {
        const [user] = await db.query(
            'SELECT official_id, full_name, email_official, username, role, account_status FROM tbl_BarangayOfficials WHERE user_id = ?',
            [req.user.id]
        );
        if (user.length === 0) return res.status(404).json({ error: 'User not found' });
        res.status(200).json({ status: 'success', data: user[0] });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 42b: Live Security Check (Database Triggered)
app.get('/api/v1/admin/profile/security-check', verifyJWT, roleGuard(['Admin', 'Captain', 'Secretary', 'Treasurer']), async (req, res) => {
    try {
        const [user] = await db.query(
            'SELECT require_password_change, role FROM tbl_BarangayOfficials WHERE user_id = ?',
            [req.user.id]
        );
        if (user.length === 0) return res.status(404).json({ error: 'Official not found' });
        
        res.status(200).json({ 
            status: 'success', 
            mustChange: user[0].require_password_change === 1,
            role: user[0].role
        });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 43: Update Profile Password
app.put('/api/v1/admin/profile/password', verifyJWT, roleGuard(['Admin', 'Captain', 'Secretary', 'Treasurer']), async (req, res) => {
    try {
        const { current_password, new_password } = req.body;
        if(typeof current_password !== 'string' || typeof new_password !== 'string' || new_password.length < 8 || current_password === new_password) return res.status(400).json({error:'Enter your current password and a different password of at least 8 characters.'});
        const userId = req.user.id;

        // [Inference] We fetch the current hash to verify identity or allow forced reset
        const [user] = await db.query('SELECT password_hash FROM tbl_BarangayOfficials WHERE user_id = ?', [userId]);

        // [Unverified] This assumes the 'ForcePasswordChange' modal sends the temporary password as current_password
        const hashedCurrent = crypto.createHash('sha256').update(current_password).digest('hex');

        // Skip current password check ONLY if backend logic allows a "forced reset" keyword 
        // OR simply verify the current password provided matches the temp one.
        if (!user.length || hashedCurrent !== user[0].password_hash) {
            return res.status(400).json({ error: 'Incorrect current password' });
        }

        const hashedNew = crypto.createHash('sha256').update(new_password).digest('hex');

        // CRITICAL: Set require_password_change = 0 so they aren't asked again
        await db.query(
            'UPDATE tbl_BarangayOfficials SET password_hash = ?, require_password_change = 0 WHERE user_id = ?',
            [hashedNew, userId]
        );

        res.status(200).json({ status: 'success', message: 'Password updated and account secured.', token: generateToken({id:userId,role:req.user.role,passwordHash:hashedNew}) });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// ==========================================
// PHASE 6: FINANCIAL ENCODING & FINAL VALIDATION
// ==========================================

// Endpoint 25: Get Treasurer's Payment Queue (Treasurer / Captain)
app.get('/api/v1/payments/queue', verifyJWT, roleGuard(['Treasurer', 'Captain']), async (req, res) => {
    try {
        const query = `
            SELECT r.request_id, r.reference_no, res.first_name, res.last_name, dt.type_name, dt.base_fee, r.date_requested
            FROM tbl_Requests r
            JOIN tbl_Residents res ON r.resident_id = res.resident_id
            JOIN tbl_DocumentTypes dt ON r.doc_type_id = dt.doc_type_id
            WHERE r.request_status = 'For Payment'
            ORDER BY r.date_requested ASC
        `;
        const [paymentQueue] = await db.query(query);
        res.status(200).json({ status: 'success', data: paymentQueue });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 25.5: Get All Requests for Admin Queue
app.get('/api/v1/admin/requests', verifyJWT, roleGuard(['Admin', 'Captain', 'Secretary', 'Treasurer']), async (req, res) => {
    try {
        const query = `
            SELECT 
                r.request_id, r.reference_no, r.purpose, r.request_status, r.date_requested,
                dt.type_name, dt.base_fee,
                res.first_name, res.last_name, res.id_proof_image, res.address_street
            FROM tbl_Requests r
            JOIN tbl_DocumentTypes dt ON r.doc_type_id = dt.doc_type_id
            JOIN tbl_Residents res ON r.resident_id = res.resident_id
            ORDER BY 
                CASE r.request_status 
                    WHEN 'Pending' THEN 1 
                    WHEN 'For Clearance' THEN 2 
                    WHEN 'Processing' THEN 3
                    WHEN 'Ready for Pickup' THEN 4
                    ELSE 5 
                END,
                r.date_requested ASC
        `;

        const [requests] = await db.query(query);
        res.status(200).json({ status: 'success', data: requests });
    } catch (error) {
        console.error("[ADMIN REQUESTS ERROR]:", error);
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 26.3: Decrypt and Stream Files for Admin Viewing (FIXED)
app.get('/api/v1/admin/view-file/:filename', verifyJWT, roleGuard(['Admin', 'Captain', 'Secretary', 'Treasurer']), async (req, res) => {
    try {
        const { filename } = req.params;

        // Use the utility function correctly by passing just the filename
        const decryptedBuffer = await decryptFileBuffer(filename);

        let contentType = 'application/octet-stream';
        if (filename.toLowerCase().includes('.jpg') || filename.toLowerCase().includes('.jpeg')) contentType = 'image/jpeg';
        else if (filename.toLowerCase().includes('.png')) contentType = 'image/png';
        else if (filename.toLowerCase().includes('.pdf')) contentType = 'application/pdf';

        res.setHeader('Content-Type', contentType);
        res.setHeader('Content-Disposition', 'inline');
        res.send(decryptedBuffer);

    } catch (error) {
        console.error("[FILE VIEW ERROR]:", error);
        res.status(404).json({ status: 'error', message: 'File not found or decryption failed.' });
    }
});

// Endpoint 26.4: List Supporting Files for a Specific Reference No
app.get('/api/v1/admin/request-files/:refNo', verifyJWT, roleGuard(['Admin', 'Captain', 'Secretary']), async (req, res) => {
    try {
        const { refNo } = req.params;
        const matchingFiles = await listSupportFiles(refNo);

        res.status(200).json({ status: 'success', files: matchingFiles });
    } catch (error) {
        res.status(500).json({ status: 'error', message: 'Error scanning files.' });
    }
});

// Endpoint 26: Process a Payment / Update Payment Status (Treasurer / Captain)
app.post('/api/v1/payments', verifyJWT, roleGuard(['Treasurer']), (req,res)=>{
    if(req.body.payment_status && req.body.payment_status !== 'Paid')return res.status(400).json({error:'Use the dedicated payment workflow.'});
    return paymentHandler(req,res);
});
app.post('/api/v1/payments/exempt/:request_id',verifyJWT,roleGuard(['Treasurer']),(req,res)=>paymentHandler(req,res,true));

// All status changes use the dedicated, validated workflow endpoints.
app.put('/api/v1/requests/:request_id/ready', verifyJWT, roleGuard(['Admin', 'Captain', 'Secretary']), adminLimiter, async (req, res) => {
    try {
        const { request_id } = req.params;

        await transition({id:request_id,from:['Processing'],to:'Ready for Pickup',actor:req.user.id,ip:req.ip,generate:true});

        // Fetch request and resident details for email
        const [reqDetails] = await db.query(`
            SELECT r.reference_no, res.first_name, res.email_address, dt.type_name
            FROM tbl_Requests r
            JOIN tbl_Residents res ON r.resident_id = res.resident_id
            JOIN tbl_DocumentTypes dt ON r.doc_type_id = dt.doc_type_id
            WHERE r.request_id = ?
        `, [request_id]);

        if (reqDetails.length > 0) {
            const { reference_no, first_name, email_address, type_name } = reqDetails[0];
            await sendEmail(
                email_address,
                `Document Ready for Pickup - Reference #${reference_no}`,
                `Hi ${first_name},<br/><br/>Your requested document <b>${type_name}</b> (Reference No: <b>${reference_no}</b>) is now printed and <b>Ready for Pickup</b> at the Barangay Hall.<br/><br/>Please bring a valid ID and show this reference number when claiming your document.<br/><br/>Thank you!`
            );
        }

        res.status(200).json({ status: 'success', message: 'Request marked as Ready for Pickup.' });
    } catch (error) {
        if(error instanceof DocumentError)return res.status(error.status).json({error:error.message,message:error.message});
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 29: Issue Document (Secretary / Captain)
app.put('/api/v1/requests/:request_id/issue', verifyJWT, roleGuard(['Admin', 'Captain', 'Secretary']), adminLimiter, async (req, res) => {
    try {
        const { request_id } = req.params;

        await transition({id:request_id,from:['Ready for Pickup'],to:'Issued',actor:req.user.id,ip:req.ip,generate:true});

        // Fetch request and resident details for email
        const [reqDetails] = await db.query(`
            SELECT r.reference_no, res.first_name, res.email_address, dt.type_name
            FROM tbl_Requests r
            JOIN tbl_Residents res ON r.resident_id = res.resident_id
            JOIN tbl_DocumentTypes dt ON r.doc_type_id = dt.doc_type_id
            WHERE r.request_id = ?
        `, [request_id]);

        if (reqDetails.length > 0) {
            const { reference_no, first_name, email_address, type_name } = reqDetails[0];
            await sendEmail(
                email_address,
                `Document Successfully Issued - Reference #${reference_no}`,
                `Hi ${first_name},<br/><br/>Your requested document <b>${type_name}</b> (Reference No: <b>${reference_no}</b>) has been successfully <b>Issued</b> and recorded.<br/><br/>Thank you for using E-Serbisyo Barangay Malaya!`
            );
        }

        res.status(200).json({ status: 'success', message: 'Document successfully issued and recorded in the database.' });
    } catch (error) {
        if(error instanceof DocumentError)return res.status(error.status).json({error:error.message,message:error.message});
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// ==========================================
// PHASE 7: DOCUMENT GENERATION & CRYPTOGRAPHY
// ==========================================

// Endpoint 30: Signature Vault - Upload Signature (Captain / Captain)
app.post('/api/v1/admin/signatures/upload', verifyJWT, roleGuard(['Captain']), express.raw({ type: 'image/png', limit: '2mb' }), async (req, res) => {
    try {
        if(!verifyFileType(req.body,'image/png'))return res.status(400).json({error:'A valid PNG signature is required.'});
        if (!Buffer.isBuffer(req.body)) return res.status(400).json({ error: 'No PNG signature provided in binary body.' });

        const filename = `sig_${req.user.id}_${Date.now()}.png.enc`;
        await encryptAndSaveFile(req.body, filename);

        // Update tbl_DigitalSignatures
        await db.query(`
            INSERT INTO tbl_DigitalSignatures (official_id, signature_blob, status)
            VALUES (?, ?, 'Active')
            ON DUPLICATE KEY UPDATE signature_blob = VALUES(signature_blob), uploaded_at = NOW()
        `, [req.user.id, filename]);

        await logAction({
            user_id: req.user.id, user_type: 'Official',
            table_affected: 'tbl_DigitalSignatures', record_id: req.user.id,
            action_type: 'document.signature_upload',
            old_value: null, new_value: { filename },
            ip_address: req.ip, user_agent: req.headers['user-agent']
        });

        res.status(200).json({ status: 'success', message: 'Digital signature securely vaulted.', filename });
    } catch (error) { res.status(500).json({status:'error',message:'Unable to complete the operation.'}); }
});

// Endpoint 30.2: Get My Active Signature (Captain / Captain Only)
app.get('/api/v1/admin/signatures/me', verifyJWT, roleGuard(['Captain']), async (req, res) => {
    try {
        const [sig] = await db.query(
            "SELECT signature_blob FROM tbl_DigitalSignatures WHERE official_id = ? AND status = 'Active' LIMIT 1",
            [req.user.id]
        );
        res.status(200).json({ status: 'success', data: sig[0] || null });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 34.5: Get All Barangay Officials (Captain Only)
app.get('/api/v1/admin/officials', verifyJWT, roleGuard(['Super Admin']), async (req, res) => {
    try {
        const query = `
            SELECT user_id, official_id, full_name, email_official, username, role, account_status, last_login 
            FROM tbl_BarangayOfficials 
            ORDER BY full_name ASC
        `;
        const [officials] = await db.query(query);
        res.status(200).json({ status: 'success', data: officials });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 31: PDF Generation & QR Stamping (Secretary / Captain)
app.get('/api/v1/requests/:request_id/generate-pdf', verifyJWT, roleGuard(['Secretary', 'Captain']), adminLimiter, async (req, res) => {
    const connection=await db.getConnection();
    try {
        await connection.beginTransaction();
        const [rows]=await connection.execute('SELECT request_status FROM tbl_Requests WHERE request_id=? FOR UPDATE',[req.params.request_id]);
        if(!rows.length||!['Processing','Ready for Pickup','Issued'].includes(rows[0].request_status))throw new DocumentError('Request is not cleared for printing.');
        const {buffer,request}=await ensureDocument(connection,req.params.request_id,{allowGenerate:rows[0].request_status!=='Issued'});
        await connection.execute("INSERT INTO tbl_AuditLogs (user_id,user_type,table_affected,record_id,action_type,new_value,ip_address) VALUES (?,'Official','tbl_Requests',?,'DOCUMENT_PRINTED',?,?)",[req.user.id,request.request_id,JSON.stringify({reference_no:request.reference_no}),req.ip]);
        await connection.commit();
        res.type('application/pdf').attachment(`${request.reference_no}.pdf`).send(buffer);
    }catch(error){await connection.rollback();res.status(error.status||500).json({error:error instanceof DocumentError?error.message:'Unable to generate the document. Check the configured template and signature.'});}
    finally{connection.release();}
});
// ==========================================
// PHASE 7: DOCUMENT GENERATION & CRYPTOGRAPHY (Continued)
// ==========================================

// Endpoint 30.5: Template Upload (Background Document Template)
// Using multer for file upload
app.post('/api/v1/admin/document-types/:id/template', verifyJWT, roleGuard(['Captain', 'Secretary']), upload.single('file'), validateFiles, async (req, res) => {
    try {
        const { id } = req.params;

        if (!req.file || !req.file.buffer) {
            return res.status(400).json({ error: 'No template file uploaded.' });
        }

        const fileBuffer = req.file.buffer;
        const mimetype = req.file.mimetype;

        let fileExtension = '.bin';
        if (mimetype.includes('image/jpeg')) fileExtension = '.jpg';
        else if (mimetype.includes('image/png')) fileExtension = '.png';
        else if (mimetype.includes('application/pdf')) fileExtension = '.pdf';

        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const savedFilename = `template_${id}_${uniqueSuffix}${fileExtension}.enc`;

        await encryptAndSaveFile(fileBuffer, savedFilename);

        // Update tbl_DocumentTypes.template_file
        await db.query(
            'UPDATE tbl_DocumentTypes SET template_file = ?, updated_by = ? WHERE doc_type_id = ?',
            [savedFilename, req.user.id, id]
        );

        await logAction({
            user_id: req.user.id, user_type: 'Official',
            table_affected: 'tbl_DocumentTypes', record_id: Number(id),
            action_type: 'document_type.template_upload',
            old_value: null, new_value: { filename: savedFilename },
            ip_address: req.ip, user_agent: req.headers['user-agent']
        });

        res.status(200).json({
            status: 'success',
            message: 'Document template uploaded and encrypted successfully.',
            filename: savedFilename
        });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 30.8: Test Print Layout Configurations (Generates Dummy PDF)
app.post('/api/v1/admin/document-types/:id/test-pdf', verifyJWT, roleGuard(['Captain', 'Secretary', 'Admin']), async (req, res) => {
    try {
        const { id } = req.params;
        const { layout_config } = req.body;

        const [docRows] = await db.query('SELECT template_file FROM tbl_DocumentTypes WHERE doc_type_id = ?', [id]);
        if (docRows.length === 0) return res.status(404).json({ error: 'Document type not found.' });

        let templateBuffer = null;
        if (docRows[0].template_file) {
            try {
                templateBuffer = await decryptFileBuffer(docRows[0].template_file);
            } catch (e) {
                console.error("Template decryption failed:", e.message);
            }
        }

        const [sigRows] = await db.query("SELECT signature_blob FROM tbl_DigitalSignatures WHERE status = 'Active' LIMIT 1");
        let sigBuffer = null;
        if (sigRows.length > 0) {
            try { sigBuffer = await decryptFileBuffer(sigRows[0].signature_blob); } catch (e) { }
        }

        const dummyData = {
            first_name: "JUAN",
            last_name: "DELA CRUZ",
            purpose: "FOR MEDICAL ASSISTANCE",
            reference_no: "TEST-0000-XYZ"
        };

        let parsedLayout = {};
        try {
            parsedLayout = typeof layout_config === 'string' ? JSON.parse(layout_config) : (layout_config || {});
        } catch (e) {
            console.error("Test print layout parse error:", e);
        }

        const pdfBuffer = await generateBarangayPDF(dummyData, sigBuffer, "dummyqrhash123", parsedLayout, templateBuffer);

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename=test_print.pdf`);
        res.send(pdfBuffer);
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 32: Public QR Scanner Verification (7.4)
app.get('/api/v1/public/verify/:qr_hash', async (req, res) => {
    try {
        const { qr_hash } = req.params;
        const normalizedInput = String(qr_hash || '').trim();
        const query = `
            SELECT r.reference_no, r.request_status, r.date_requested, dt.type_name, dt.validity_days, res.first_name, res.last_name, r.pickup_date
            FROM tbl_Requests r
            JOIN tbl_Residents res ON r.resident_id = res.resident_id
            JOIN tbl_DocumentTypes dt ON r.doc_type_id = dt.doc_type_id
            WHERE r.qr_code_string = ? OR r.reference_no = ?
        `;
        const [rows] = await db.query(query, [normalizedInput, normalizedInput]);

        if (rows.length === 0) {
            return res.status(200).json({ status: 'invalid', message: 'This document record was not found or may be a forgery.' });
        }

        const doc = rows[0];
        const allowedStatuses = ['Issued'];
        const expiry = doc.pickup_date ? new Date(new Date(doc.pickup_date).getTime() + Number(doc.validity_days || 180) * 86400000) : null;
        const isValid = allowedStatuses.includes(doc.request_status) && expiry && expiry > new Date();

        let message = 'This document request has been recorded and is currently under review.';
        if (doc.request_status === 'For Verification') {
            message = 'This document request has been recorded and is currently being verified.';
        } else if (doc.request_status === 'For Payment') {
            message = 'This document request has been recorded and is awaiting payment clearance.';
        } else if (doc.request_status === 'Processing') {
            message = 'This document has been generated and is currently in processing.';
        } else if (doc.request_status === 'Ready for Pickup') {
            message = 'This document is authentic and is ready for pickup at the Barangay Hall.';
        } else if (doc.request_status === 'Issued') {
            message = 'This is an authentic Barangay Document.';
        }

        const issuedOn = doc.request_status === 'Issued' ? doc.pickup_date : null;

        res.status(200).json({
            status: isValid ? 'Valid' : 'Revoked/Invalid',
            message: isValid ? message : 'This request was cancelled or rejected and is no longer valid.',
            details: {
                reference: doc.reference_no,
                document: doc.type_name,
                owner: `${doc.first_name} ${doc.last_name}`,
                issued_on: issuedOn,
                requested_on: doc.date_requested,
                status: doc.request_status
            }
        });
    } catch (error) { res.status(500).json({ error: error.message }); }
});

// ==========================================
// PHASE 8: SYSTEM ADMINISTRATION & AUDITING
// ==========================================

// Endpoint 33: Create Official Account (Captain Only)
app.post('/api/v1/admin/officials', verifyJWT, roleGuard(['Super Admin']), async (req, res) => {
    try {
        const { official_id, full_name, email_official, username, password, role } = req.body;

        // Validate required fields
        if (!official_id || !full_name || !email_official || !username || !password || !role) {
            return res.status(400).json({ error: 'All fields are required: official_id, full_name, email_official, username, password, role' });
        }

        // Validate role
        const validRoles = ['Admin', 'Secretary', 'Treasurer', 'Captain', 'Super Admin'];
        if (!validRoles.includes(role)) {
            return res.status(400).json({ error: `Invalid role. Must be one of: ${validRoles.join(', ')}` });
        }

        // Check for duplicate username or email
        const [existing] = await db.query(
            'SELECT user_id FROM tbl_BarangayOfficials WHERE username = ? OR email_official = ?',
            [username, email_official]
        );
        if (existing.length > 0) {
            return res.status(400).json({ error: 'Username or email already exists.' });
        }

        // Hash password and create official
        const hashedPassword = hashPassword(password);

        const insertQuery = `
            INSERT INTO tbl_BarangayOfficials 
            (official_id, full_name, email_official, username, password_hash, role, account_status, require_password_change)
            VALUES (?, ?, ?, ?, ?, ?, 'Active', 1)
        `;

        const [result] = await db.query(insertQuery, [
            official_id, full_name, email_official, username, hashedPassword, role
        ]);

        // Audit Log
        await logAction({
            user_id: req.user.id,
            user_type: 'Official',
            table_affected: 'tbl_BarangayOfficials',
            record_id: result.insertId,
            action_type: 'official.create',
            old_value: null,
            new_value: { official_id, username, role },
            ip_address: req.ip,
            user_agent: req.headers['user-agent']
        });

        res.status(201).json({
            status: 'success',
            message: `Official account created successfully.`,
            official_id: result.insertId
        });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 34: Update Official Account Status (Captain Only)
app.put('/api/v1/admin/officials/:id',verifyJWT,roleGuard(['Super Admin']),async(req,res)=>{
    const {official_id,full_name,email_official,username,role}=req.body;
    if(![official_id,full_name,email_official,username,role].every(v=>typeof v==='string'&&v.trim())||official_id.length>50||full_name.length>255||username.length>100||email_official.length>255||!/^\S+@\S+\.\S+$/.test(email_official)||!['Admin','Secretary','Treasurer','Captain','Super Admin'].includes(role))return res.status(400).json({error:'Enter valid official details.'});
    if(Number(req.params.id)===Number(req.user.id)&&role!=='Super Admin')return res.status(400).json({error:'You cannot remove your own Super Admin role.'});
    const connection=await db.getConnection();
    try{await connection.beginTransaction();const [old]=await connection.execute('SELECT official_id,full_name,email_official,username,role FROM tbl_BarangayOfficials WHERE user_id=? FOR UPDATE',[req.params.id]);if(!old.length){await connection.rollback();return res.status(404).json({error:'Official not found.'});}
        await connection.execute('UPDATE tbl_BarangayOfficials SET official_id=?,full_name=?,email_official=?,username=?,role=? WHERE user_id=?',[official_id.trim(),full_name.trim(),email_official.trim(),username.trim(),role,req.params.id]);
        await connection.execute("INSERT INTO tbl_AuditLogs (user_id,user_type,table_affected,record_id,action_type,old_value,new_value,ip_address) VALUES (?,'Official','tbl_BarangayOfficials',?,'UPDATE',?,?,?)",[req.user.id,req.params.id,JSON.stringify({role:old[0].role}),JSON.stringify({role,username}),req.ip]);await connection.commit();res.json({message:'Official details updated.'});
    }catch(e){await connection.rollback();res.status(e.code==='ER_DUP_ENTRY'?409:500).json({error:e.code==='ER_DUP_ENTRY'?'Official ID, email or username already exists.':'Unable to update official.'});}finally{connection.release();}
});
app.put('/api/v1/admin/officials/:id/status', verifyJWT, roleGuard(['Super Admin']), async (req, res) => {
    try {
        const { id } = req.params;
        const { account_status } = req.body;

        // Validate status
        const validStatuses = ['Active', 'Inactive', 'Suspended'];
        if (!validStatuses.includes(account_status)) {
            return res.status(400).json({ error: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
        }

        // Get current status for audit
        const [current] = await db.query('SELECT account_status, username, role FROM tbl_BarangayOfficials WHERE user_id = ?', [id]);
        if (current.length === 0) {
            return res.status(404).json({ error: 'Official account not found.' });
        }

        // Prevent Captain from deactivating themselves
        if (parseInt(id) === req.user.id) {
            return res.status(400).json({ error: 'You cannot modify your own account status.' });
        }

        const [result] = await db.query(
            'UPDATE tbl_BarangayOfficials SET account_status = ? WHERE user_id = ?',
            [account_status, id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({ error: 'Official account not found.' });
        }

        // Audit Log
        await logAction({
            user_id: req.user.id,
            user_type: 'Official',
            table_affected: 'tbl_BarangayOfficials',
            record_id: id,
            action_type: 'official.status_change',
            old_value: { account_status: current[0].account_status },
            new_value: { account_status },
            ip_address: req.ip,
            user_agent: req.headers['user-agent']
        });

        res.status(200).json({
            status: 'success',
            message: `Official account status updated to ${account_status}.`
        });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 35: View Audit Logs (Captain Only) - Forensic Dashboard
// Endpoint 35: View Audit Logs (Captain Only) - Forensic Dashboard
app.get('/api/v1/admin/audit-logs', verifyJWT, roleGuard(['Super Admin']), async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 100;
        const offset = Math.max(0,parseInt(req.query.offset) || 0);
        const safeLimit = Math.min(Math.max(limit, 1), 500);
        const conditions=[],params=[];
        if(req.query.user_id){if(!/^\d+$/.test(req.query.user_id))return res.status(400).json({error:'Invalid user ID.'});conditions.push('a.user_id=?');params.push(req.query.user_id);}
        for(const [key,op] of [['from','>='],['to','<=']])if(req.query[key]){const date=localDateTime(req.query[key]);if(!date)return res.status(400).json({error:'Invalid date/time filter.'});conditions.push(`a.timestamp ${op} ?`);params.push(date);}

        // UPGRADED QUERY: Joins Officials and Residents tables to pull real names
        const query = `
            SELECT 
                a.log_id, a.user_id, a.user_type, a.table_affected, a.record_id, 
                a.action_type, a.outcome, a.old_value, a.new_value, a.timestamp, a.ip_address, a.user_agent,
                o.full_name as official_name, o.role as official_role,
                r.first_name as res_first, r.last_name as res_last
            FROM tbl_AuditLogs a
            LEFT JOIN tbl_BarangayOfficials o ON a.user_id = o.user_id AND a.user_type = 'Official'
            LEFT JOIN tbl_Residents r ON a.user_id = r.resident_id AND a.user_type = 'Resident'
            ${conditions.length?'WHERE '+conditions.join(' AND '):''}
            ORDER BY a.timestamp DESC,a.log_id DESC
            LIMIT ? OFFSET ?
        `;

        const [logs] = await db.query(query, [...params,safeLimit, offset]);

        // Parse JSON fields
        const formattedLogs = logs.map(log => ({
            ...log,
            old_value: typeof log.old_value==='string'?JSON.parse(log.old_value):log.old_value,
            new_value: typeof log.new_value==='string'?JSON.parse(log.new_value):log.new_value
        }));

        res.status(200).json({
            status: 'success',
            data: formattedLogs,
            pagination: { limit: safeLimit, offset: offset }
        });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 34.6: Delete Official Account (Captain and Captain)
app.delete('/api/v1/admin/officials/:id', verifyJWT, roleGuard(['Super Admin']), async (req, res) => {
    try {
        const { id } = req.params;

        // Prevent self-deletion to avoid system lockout
        if (parseInt(id) === req.user.id) {
            return res.status(400).json({ error: 'You cannot delete your own account while logged in.' });
        }

        // Fetch target data for the forensic audit log
        const [target] = await db.query('SELECT username, role FROM tbl_BarangayOfficials WHERE user_id = ?', [id]);
        if (target.length === 0) return res.status(404).json({ error: 'Official not found.' });

        // Log the deletion to tbl_auditlogs before removal
        await logAction({
            user_id: req.user.id,
            user_type: 'Official',
            table_affected: 'tbl_BarangayOfficials',
            record_id: id,
            action_type: 'official.delete',
            old_value: { username: target[0].username, role: target[0].role },
            new_value: null,
            ip_address: req.ip,
            user_agent: req.headers['user-agent']
        });

        await db.query('DELETE FROM tbl_BarangayOfficials WHERE user_id = ?', [id]);

        res.status(200).json({ status: 'success', message: 'Official account permanently removed.' });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Endpoint 36: View System Settings (Captain Only)
app.get('/api/v1/admin/settings', verifyJWT, roleGuard(['Super Admin']), async (req, res) => {
    try {
        const query = `
            SELECT setting_id, setting_key, setting_value, description, category, data_type, is_encrypted, last_updated
            FROM tbl_SystemSettings
            ORDER BY category, setting_key
        `;

        const [settings] = await db.query(query);

        res.status(200).json({
            status: 'success',
            data: settings
        });
    } catch (error) {
        res.status(500).json({status:'error',message:'Unable to complete the operation.'});
    }
});

// Backup Endpoints (Restricted to Barangay Captain / Super Admin)
app.get('/api/v1/admin/backups', verifyJWT, roleGuard(['Super Admin']), async (req, res) => {
    try {
        const { listBackups } = require('./utils/backupRestore');
        res.status(200).json({ status: 'success', data: listBackups() });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.post('/api/v1/admin/backups/create', verifyJWT, roleGuard(['Super Admin']), async (req, res) => {
    try {
        const { createBackup } = require('./utils/backupRestore');
        const result = await createBackup();

        // Log to audit trail
        await logAction({
            user_id: req.user.id,
            user_type: 'Official',
            table_affected: 'tbl_SystemSettings',
            record_id: null,
            action_type: 'system.backup',
            old_value: null,
            new_value: { filename: result.filename },
            ip_address: req.ip,
            user_agent: req.headers['user-agent']
        });

        res.status(201).json({ status: 'success', message: 'Backup created successfully.', filename: result.filename });
    } catch (error) {
        console.error('[BACKUP CREATE ERROR]:', error);
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/v1/admin/backups/download/:filename', verifyJWT, roleGuard(['Super Admin']), (req, res) => {
    try {
        const { filename } = req.params;
        const backupPath = path.join(dataRoot, 'backups', filename);
        if (!/^backup_[0-9T.Z-]+\.zip$/.test(filename) || !fs.existsSync(backupPath)) {
            return res.status(404).json({ error: 'Backup file not found.' });
        }
        res.download(backupPath, filename);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.post('/api/v1/admin/backups/restore/:filename', verifyJWT, roleGuard(['Super Admin']), async (req, res) => {
    if(maintenance)return res.status(503).json({error:'Maintenance already underway.'});
    maintenance=true;let partialFailure=false;
    try {
        const deadline=Date.now()+15000;
        while((inFlight>1||backgroundJobs>0)&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,250));
        if(inFlight>1||backgroundJobs>0)return res.status(409).json({error:'Other operations are still active. Retry restore when the system is idle.'});
        const { filename } = req.params;
        const { restoreBackup } = require('./utils/backupRestore');
        await restoreBackup(filename);

        // Log to audit trail
        await logAction({
            user_id: req.user.id,
            user_type: 'Official',
            table_affected: 'tbl_SystemSettings',
            record_id: null,
            action_type: 'system.restore',
            old_value: null,
            new_value: { restored_from: filename },
            ip_address: req.ip,
            user_agent: req.headers['user-agent']
        });

        res.status(200).json({ status: 'success', message: 'System database and files successfully restored.' });
    } catch (error) {
        partialFailure=String(error.message).startsWith('Restore did not finish.');
        console.error('[BACKUP RESTORE ERROR]:', error);
        res.status(500).json({ error: error.message });
    }finally{if(!partialFailure)maintenance=false;}
});

app.delete('/api/v1/admin/backups/:filename', verifyJWT, roleGuard(['Super Admin']), async (req, res) => {
    try {
        const { filename } = req.params;
        const { deleteBackup } = require('./utils/backupRestore');
        const deleted = deleteBackup(filename);

        if (!deleted) {
            return res.status(404).json({ error: 'Backup file not found.' });
        }

        // Log to audit trail
        await logAction({
            user_id: req.user.id,
            user_type: 'Official',
            table_affected: 'tbl_SystemSettings',
            record_id: null,
            action_type: 'system.backup_delete',
            old_value: null,
            new_value: { filename },
            ip_address: req.ip,
            user_agent: req.headers['user-agent']
        });

        res.status(200).json({ status: 'success', message: 'Backup file deleted successfully.' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Daily Cron Job (at 00:00) to Backup Database and Files
const cron = require('node-cron');
const { createBackup, listBackups, deleteBackup } = require('./utils/backupRestore');

// Guard to prevent duplicate cron jobs when running behind a load balancer or PM2 cluster
const shouldRunCron = process.env.RUN_CRON !== 'false' && (process.env.NODE_APP_INSTANCE === undefined || process.env.NODE_APP_INSTANCE === '0' || process.env.RUN_CRON === 'true');

if(shouldRunCron)cron.schedule('*/15 * * * * *',async()=>{
    if(maintenance)return; backgroundJobs++;
    try{await processOutbox();}catch(e){console.warn('[EMAIL] Queue worker unavailable:',e.code||e.name);}finally{backgroundJobs--;}
},{timezone:'Asia/Manila'});

if (shouldRunCron) {
    cron.schedule('0 0 * * *', async () => {
        if(maintenance)return; backgroundJobs++;
        console.log('[CRON] Starting scheduled daily backup...');
        try {
            const result = await createBackup();
            console.log(`[CRON] Scheduled backup created: ${result.filename}`);

            // Maintain last 7 backups (Rotate older files)
            const backups = listBackups();
            if (backups.length > 7) {
                const olderBackups = backups.slice(7);
                for (const oldBackup of olderBackups) {
                    deleteBackup(oldBackup.filename);
                    console.log(`[CRON] Rotated (deleted) old backup file: ${oldBackup.filename}`);
                }
            }
        } catch (error) {
            console.error('[CRON ERROR] Scheduled daily backup failed:', error.message);
        }finally{backgroundJobs--;}
    },{timezone:'Asia/Manila'});
} else {
    console.log('[CRON] Scheduled daily backup is disabled on this instance (running in clustered mode).');
}

// Auto-Delete Cron: cleanup expired ID proof images (runs every hour)
if (shouldRunCron) {
    cron.schedule('0 * * * *', async () => {
        if(maintenance)return; backgroundJobs++;
        try {
            const [rows] = await db.query("SELECT setting_value FROM tbl_SystemSettings WHERE setting_key = 'auto_delete_id_proof_hours'");
            const hours = parseInt(rows[0]?.setting_value || '12', 10);
            if (hours <= 0) return;

            const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000);
            const [residents] = await db.query(
                "SELECT resident_id, id_proof_image FROM tbl_Residents WHERE id_proof_image IS NOT NULL AND account_status = 'Pending'"
            );

            for (const resident of residents) {
                const filePath = path.join(dataRoot, 'uploads', resident.id_proof_image);
                try {
                    const created = await readFileDate(resident.id_proof_image);
                    if (created < cutoff) {
                        await deleteStoredFile(resident.id_proof_image);
                        await db.query("UPDATE tbl_Residents SET id_proof_image = NULL WHERE resident_id = ?", [resident.resident_id]);
                        await logAction({
                            user_id: 0, user_type: 'System', table_affected: 'tbl_Residents',
                            record_id: resident.resident_id, action_type: 'document.auto_delete_id_proof',
                            old_value: { id_proof_image: resident.id_proof_image }, new_value: { id_proof_image: null }
                        });
                        console.log(`[AUTO-DELETE] Deleted ID proof for resident ${resident.resident_id}`);
                    }
                } catch (err) {
                    if (err.code === 'ENOENT') {
                        await db.query("UPDATE tbl_Residents SET id_proof_image = NULL WHERE resident_id = ?", [resident.resident_id]);
                    } else {
                        console.error(`[AUTO-DELETE] Error resident ${resident.resident_id}:`, err.message);
                    }
                }
            }
        } catch (err) {
            console.error('[AUTO-DELETE CRON] Error:', err.message);
        }finally{backgroundJobs--;}
    },{timezone:'Asia/Manila'});
}

// ==========================================
// WALK-IN SYSTEM INTEGRATION
// ==========================================

// Endpoint: Quick Register Resident (Admin, Captain, Secretary)
app.post('/api/v1/admin/residents/quick-register',verifyJWT,roleGuard(['Admin','Captain','Secretary']),upload.single('id_proof_image'),validateFiles,async(req,res)=>{
    try{
        if(!req.file?.buffer)return res.status(400).json({error:'Official ID proof is required.'});
        const result=await createResident(req.body,{file:req.file,actor:req.user.id,ip:req.ip,status:'Active',temporary:true,action:'QUICK_REGISTER_RESIDENT'});
        res.status(201).json({status:'success',message:'Resident registered successfully.',...result});
    }catch(e){res.status(e instanceof ResidentError?e.status:500).json({error:e instanceof ResidentError?e.message:'Unable to register resident. Verify details and retry.'});}
});
// Endpoint: Submit Walk-In Request (Admin, Captain, Secretary)
app.post('/api/v1/admin/walkin-request',verifyJWT,roleGuard(['Admin','Captain','Secretary']),upload.fields([{name:'supporting_docs',maxCount:5}]),validateFiles,async(req,res)=>{
    try{
        const result=await createRequest({residentId:req.body.resident_id,docTypeId:req.body.doc_type_id,purpose:req.body.purpose,files:req.files,actor:req.user.id,ip:req.ip,walkIn:true});
        res.status(201).json({status:'success',message:'Walk-in request registered.',...result});
        try{
            const [rows]=await db.execute('SELECT email_address FROM tbl_Residents WHERE resident_id=?',[req.body.resident_id]);
            if(rows[0])await sendEmail(rows[0].email_address,'Walk-in document request registered','Your request '+result.reference_no+' is now '+result.request_status+'. Sign in for details.');
        }catch{console.warn('[Notification] Walk-in email could not be queued.');}
    }catch(e){res.status(e instanceof RequestError?e.status:500).json({error:e instanceof RequestError?e.message:'Unable to submit walk-in request. Check the resident and document details.'});}
});

app.put('/api/v1/admin/requests/:id/revoke',verifyJWT,roleGuard(['Super Admin']),async(req,res)=>{
    const reason=String(req.body.reason||'').trim();
    if(!reason)return res.status(400).json({error:'A revocation reason is required.'});
    const conn=await db.getConnection();
    try{
        await conn.beginTransaction();
        const [result]=await conn.execute("UPDATE tbl_Requests SET request_status='Cancelled',rejection_reason=? WHERE request_id=? AND request_status='Issued'",[reason,req.params.id]);
        if(!result.affectedRows){await conn.rollback();return res.status(409).json({error:'Only issued documents can be revoked.'});}
        await conn.execute("INSERT INTO tbl_AuditLogs (user_id,user_type,table_affected,record_id,action_type,new_value,ip_address) VALUES (?,'Official','tbl_Requests',?,'DOCUMENT_REVOKED',?,?)",[req.user.id,req.params.id,JSON.stringify({reason}),req.ip]);
        await conn.commit();res.json({status:'success'});
    }catch(e){await conn.rollback();res.status(500).json({error:'Revocation failed.'});}finally{conn.release();}
});
app.get('/api/v1/admin/requests/:id/history',verifyJWT,roleGuard(['Admin','Captain','Secretary','Treasurer']),async(req,res)=>{
    const [requests]=await db.execute('SELECT request_id, resident_id, date_requested, request_status, rejection_reason FROM tbl_Requests WHERE request_id=?',[req.params.id]);
    if(!requests.length)return res.status(404).json({error:'Request not found.'});
    const [events]=await db.execute(`SELECT a.log_id,a.user_id,a.user_type,a.action_type,a.old_value,a.new_value,a.timestamp,o.full_name AS official_name FROM tbl_AuditLogs a LEFT JOIN tbl_BarangayOfficials o ON a.user_type='Official' AND a.user_id=o.user_id WHERE a.table_affected='tbl_Requests' AND a.record_id=? ORDER BY a.timestamp,a.log_id`,[req.params.id]);
    res.json({data:{request:requests[0],events:events.map(e=>({...e,old_value:typeof e.old_value==='string'?JSON.parse(e.old_value):e.old_value,new_value:typeof e.new_value==='string'?JSON.parse(e.new_value):e.new_value}))}});
});
app.get('/api/v1/residents/me/notifications',verifyJWT,roleGuard(['Resident']),async(req,res)=>{
    const [[announcements],[updates]]=await Promise.all([
        db.execute("SELECT announcement_id,title,content_body,date_posted FROM tbl_Announcements WHERE status='Published' AND target_audience IN ('All','Residents') AND date_posted<=NOW() AND (expiry_date IS NULL OR expiry_date>NOW()) ORDER BY is_pinned DESC,date_posted DESC LIMIT 100"),
        db.execute("SELECT a.log_id,r.reference_no,a.new_value,a.timestamp FROM tbl_AuditLogs a JOIN tbl_Requests r ON r.request_id=a.record_id WHERE a.table_affected='tbl_Requests' AND a.action_type IN ('STATUS_CHANGE','DOCUMENT_REVOKED') AND r.resident_id=? ORDER BY a.timestamp DESC,a.log_id DESC LIMIT 100",[req.user.id])
    ]);res.json({data:{announcements,updates:updates.map(u=>({...u,new_value:typeof u.new_value==='string'?JSON.parse(u.new_value):u.new_value}))}});
});
app.put('/api/v1/requests/:id/cancel',verifyJWT,roleGuard(['Resident']),async(req,res)=>{
    try{await transition({id:req.params.id,from:['Pending','For Verification','For Payment'],to:'Cancelled',actor:req.user.id,userType:'Resident',ip:req.ip,reason:'Cancelled by resident'});res.json({message:'Request cancelled.'});}
    catch(e){res.status(e.status||500).json({error:e instanceof DocumentError?e.message:'Unable to cancel the request.'});}
});
app.get('/api/v1/admin/analytics',verifyJWT,roleGuard(['Admin','Captain','Secretary','Treasurer']),async(req,res)=>{
    let range;try{range=dateRange(req.query.from,req.query.to);}catch(e){return res.status(400).json({error:e.message});}
    const filter='r.date_requested >= ? AND r.date_requested < DATE_ADD(?, INTERVAL 1 DAY)';
    const [[status],[monthly],[kpi],[demographics],[services]]=await Promise.all([
        db.execute(`SELECT request_status AS name,COUNT(*) AS value FROM tbl_Requests r WHERE ${filter} GROUP BY request_status`,range),
        db.execute(`SELECT DATE_FORMAT(date_requested,'%Y-%m') AS name,COUNT(*) AS value FROM tbl_Requests r WHERE ${filter} GROUP BY name ORDER BY name`,range),
        db.execute(`SELECT COUNT(*) AS total, AVG(CASE WHEN request_status='Issued' THEN TIMESTAMPDIFF(MINUTE,date_requested,pickup_date)/60.0 END) AS avg_hours, SUM(CASE WHEN request_status='Issued' THEN 1 ELSE 0 END) AS issued FROM tbl_Requests r WHERE ${filter}`,range),
        db.execute(`SELECT CASE WHEN TIMESTAMPDIFF(YEAR,date_of_birth,CURDATE())<18 THEN 'Under 18' WHEN TIMESTAMPDIFF(YEAR,date_of_birth,CURDATE())<30 THEN '18-29' WHEN TIMESTAMPDIFF(YEAR,date_of_birth,CURDATE())<60 THEN '30-59' ELSE '60+' END AS name,COUNT(*) AS value FROM tbl_Residents WHERE account_status='Active' GROUP BY name`),
        db.execute(`SELECT d.type_name AS name,COUNT(*) AS value FROM tbl_Requests r JOIN tbl_DocumentTypes d ON r.doc_type_id=d.doc_type_id WHERE ${filter} GROUP BY d.type_name ORDER BY value DESC`,range)
    ]);
    res.json({data:{status,monthly,kpi:kpi[0],demographics,services}});
});
app.use('/api/v1/admin/data', require('./services/dataTransferRouter'));
app.use('/api', (req,res) => res.status(404).json({error:'API endpoint not found.'}));
const dist = path.join(__dirname,'..','client','dist');
if (process.env.ESERBISYO_DEV_FRONTEND !== '1' && fs.existsSync(path.join(dist,'index.html'))) {
    app.use(express.static(dist,{setHeaders(res,file){
        if(file.endsWith('.html'))res.setHeader('Cache-Control','no-store');
        else if(path.basename(path.dirname(file))==='assets')res.setHeader('Cache-Control','public, max-age=31536000, immutable');
    }}));
    app.get('/{*splat}', (req,res)=>{
        if(req.path.startsWith('/assets/'))return res.sendStatus(404);
        res.set('Cache-Control','no-store').sendFile(path.join(dist,'index.html'));
    });
}
app.use((err,req,res,next) => {
    if (res.headersSent) return next(err);
    console.error('[Request error]',err.code || err.name);
    res.status(err.status === 400 || err.name === 'MulterError' ? 400 : 500).json({error:'Unable to process request.'});
});
async function start() {
    try {
        await require('./config/xampp').verifyXamppConnection(db);
        await db.query('SELECT file_id FROM tbl_StoredFiles LIMIT 0');
        const mail=emailConfiguration();
        if(mail.ready)console.log('[EMAIL] Brevo transactional API configured; encrypted outbox active.');
        else console.warn('[EMAIL] Brevo delivery '+(mail.enabled?'not configured; check '+mail.issues.join(', '):'disabled in server/.env')+'.');
        const server = app.listen(PORT,'127.0.0.1',()=>console.log('[OK] E-Serbisyo listening on port '+PORT));
        const stop=()=>{liveUpdates.close();server.close(()=>db.end().finally(()=>process.exit(0)));};
        process.on('SIGINT',stop); process.on('SIGTERM',stop);
    } catch(e) {
        console.error('[Startup] Database unavailable or migrations required:', e.code || e.message);
        await db.end(); process.exit(1);
    }
}
if (require.main === module) start();
module.exports=app;
