const multer = require('multer');
const types = ['image/jpeg', 'image/png', 'application/pdf'];
const images = ['image/jpeg', 'image/png', 'image/webp'];
function makeUpload(allowed) {
    return multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 6, fields: 40 }, fileFilter(req, file, cb) {
        cb(allowed.includes(file.mimetype) ? null : new Error('Invalid file type'), allowed.includes(file.mimetype));
    }});
}
function verifyFileType(buffer, mime) {
    if (!Buffer.isBuffer(buffer)) return false;
    if (mime === 'image/jpeg') return buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
    if (mime === 'image/png') return buffer.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));
    if (mime === 'application/pdf') return buffer.subarray(0,5).toString() === '%PDF-';
    if (mime === 'image/webp') return buffer.subarray(0,4).toString() === 'RIFF' && buffer.subarray(8,12).toString() === 'WEBP';
    return false;
}
function validateFiles(req,res,next) {
    const files = [...(req.file ? [req.file] : []), ...Object.values(req.files || {}).flat()];
    if (files.some(f => !verifyFileType(f.buffer, f.mimetype))) return res.status(400).json({error:'Uploaded file content does not match its declared format.'});
    next();
}
module.exports = { upload: makeUpload(types), uploadAnnouncement: makeUpload(images), verifyFileType, validateFiles };
