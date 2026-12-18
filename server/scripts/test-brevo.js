require('../config/env');
const crypto=require('node:crypto');
const {emailConfiguration,deliverBrevo,validEmail}=require('../utils/brevo');
async function main(){
    const [action='--check',recipient,confirm]=process.argv.slice(2);
    if(!['--check','--send'].includes(action))throw Error('Usage: node scripts/test-brevo.js --check | --send YOUR_EMAIL --confirm');
    const config=emailConfiguration();
    console.log('[BREVO] Email enabled:',config.enabled);
    console.log('[BREVO] Configuration ready:',config.ready);
    if(config.issues.length)console.log('[BREVO] Missing/invalid settings:',config.issues.join(', '));
    if(!config.ready){process.exitCode=1;return;}
    if(action==='--check'){console.log('[OK] Local configuration only. No email sent and no API credits used.');return;}
    if(confirm!=='--confirm'||!validEmail(recipient))throw Error('Use --send with a valid recipient address and --confirm to send exactly one test email.');
    await deliverBrevo({to:recipient,subject:'E-Serbisyo Brevo integration test',htmlContent:'<h2>E-Serbisyo email test</h2><p>Your Brevo transactional API accepted this message.</p>',idempotencyKey:crypto.randomUUID()},{config});
    console.log('[OK] Brevo accepted the test email. Check the recipient inbox and Brevo transactional logs to confirm delivery.');
}
main().catch(e=>{console.error('[BREVO]',e.code||e.message);process.exitCode=1;});
