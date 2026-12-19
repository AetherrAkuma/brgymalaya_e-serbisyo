const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const net = require('node:net');
const crypto = require('node:crypto');
const {createConfiguration,reviewerSecrets}=require('./setup-env');
const root = path.resolve(__dirname,'..');
const server = path.join(root,'server');
const client = path.join(root,'client');
const args = new Set(process.argv.slice(2));
const owned = new Set();
const env = {...process.env};
const banner = text => console.log('\n=== '+text+' ===');
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
function command(program, argv, cwd, extra={}) {
    const result=spawnSync(program,argv,{cwd,env:{...env,...extra},stdio:'inherit',shell:process.platform==='win32' && program==='npm'});
    if(result.error || result.status!==0) throw Error(program+' '+argv.join(' ')+' failed.');
}
function start(program,argv,cwd,extra={}) {
    const child=spawn(program,argv,{cwd,env:{...env,...extra},stdio:'inherit',windowsHide:true});
    owned.add(child); child.on('exit',()=>owned.delete(child)); child.on('error',e=>console.error('[Process]',e.message)); return child;
}
function parseFile(filename) {
    if(!fs.existsSync(filename)) return {};
    return Object.fromEntries(fs.readFileSync(filename,'utf8').split(/\r?\n/).map(line=>line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/)).filter(Boolean).map(m=>[m[1],m[2].replace(/^(['"])(.*)\1$/,'$2')]));
}
async function portFree(port) {
    return new Promise(resolve=>{const check=net.createServer();check.once('error',()=>resolve(false));check.listen(port,'127.0.0.1',()=>check.close(()=>resolve(true)));});
}
async function mysqlListening() {
    return new Promise(resolve=>{
        const socket = net.createConnection({host:'127.0.0.1',port:3306});
        let done = false;
        const finish = value => {
            if (done) return;
            done = true;
            socket.destroy();
            resolve(value);
        };
        socket.setTimeout(800);
        socket.once('connect',()=>finish(true));
        socket.once('timeout',()=>finish(false));
        socket.once('error',()=>finish(false));
    });
}
async function ensureXamppMysql(xamppRoot) {
    const executable=path.join(xamppRoot,'mysql','bin','mysqld.exe');
    const config=path.join(xamppRoot,'mysql','bin','my.ini');
    if (!fs.existsSync(executable) || !fs.existsSync(config)) {
        throw Error('XAMPP MySQL was not found. Set XAMPP_ROOT in deployment.env to your existing XAMPP installation.');
    }
    console.log('[OK] XAMPP MySQL installation found at '+xamppRoot);
    if (await mysqlListening()) {
        console.log('[OK] Port 3306 is listening; verifying it belongs to XAMPP.');
        return;
    }
    if (args.has('--check') || args.has('--no-db-start')) {
        throw Error('XAMPP MySQL is not reachable at 127.0.0.1:3306. Start MySQL in the XAMPP Control Panel, then retry.');
    }
    if (!await portFree(3306)) throw Error('Port 3306 is occupied or Windows denied binding. Start MySQL in the XAMPP Control Panel and retry. No database process was stopped.');
    console.log('[INFO] Starting XAMPP MySQL on 127.0.0.1:3306.');
    const logFile=path.join(root,'xampp-mysql-start.log');
    const fd=fs.openSync(logFile,'a');
    let mysql;
    try {
        mysql=spawn(executable,[
            '--defaults-file='+config,
            '--standalone',
            '--bind-address=127.0.0.1',
            '--port=3306',
            '--max-allowed-packet=32M'
        ],{cwd:xamppRoot,env,detached:true,windowsHide:true,stdio:['ignore',fd,fd]});
    } finally { fs.closeSync(fd); }
    let failure;
    mysql.on('error',err=>{failure=err.message;});
    mysql.unref();
    // XAMPP may also serve other local applications; never stop it on app exit.
    for (let i=0;i<45;i++) {
        if (failure || mysql.exitCode !== null) throw Error('XAMPP MySQL startup failed. Review '+logFile+' or the XAMPP Control Panel.');
        if (await mysqlListening()) {
            console.log('[OK] XAMPP MySQL is accepting connections. It will remain running when E-Serbisyo exits.');
            return;
        }
        await wait(1000);
    }
    throw Error('Timed out waiting for XAMPP MySQL. Review '+logFile+'. The launcher did not delete or reinitialize the database.');
}
async function healthy(url,child,label,accept=async res=>res.ok) {
    for(let i=0;i<40;i++){
        if(child.exitCode!==null || child.signalCode!==null) throw Error(label+' exited before becoming ready.');
        try{const res=await fetch(url,{signal:AbortSignal.timeout(2000)});if(await accept(res))return;}catch{}
        await wait(500);
    }
    throw Error(label+' health check timed out: '+url);
}
const isFrontend=async res=>res.ok && (res.headers.get('content-type')||'').includes('text/html') && /id=["']root["']/.test(await res.text());
function ensureDependencies(dir) {
    const lock=JSON.parse(fs.readFileSync(path.join(dir,'package-lock.json'),'utf8'));
    const manifest=JSON.parse(fs.readFileSync(path.join(dir,'package.json'),'utf8'));
    const missing = !fs.existsSync(path.join(dir,'node_modules','.package-lock.json')) || Object.keys({...manifest.dependencies,...manifest.devDependencies}).some(name=>!fs.existsSync(path.join(dir,'node_modules',name,'package.json')));
    const lockMismatch=Object.entries({...manifest.dependencies,...manifest.devDependencies}).some(([name,version])=>(lock.packages[''].dependencies?.[name] || lock.packages[''].devDependencies?.[name])!==version);
    if(lockMismatch) throw Error('Manifest and lockfile disagree in '+path.basename(dir)+'. Run npm install intentionally.');
    const stamp=path.join(dir,'node_modules','.eserbisyo-lock');
    const fingerprint=crypto.createHash('sha256').update(fs.readFileSync(path.join(dir,'package-lock.json'))).update(process.versions.node).digest('hex');
    let installedMatches=false;
    try{
        const installed=JSON.parse(fs.readFileSync(path.join(dir,'node_modules','.package-lock.json'),'utf8'));
        installedMatches=Object.entries(lock.packages).filter(([name,entry])=>name&&!entry.optional&&!entry.devOptional).every(([name,entry])=>installed.packages[name]?.version===entry.version&&fs.existsSync(path.join(dir,name,'package.json')));
    }catch{}
    const changed=fs.existsSync(stamp)?fs.readFileSync(stamp,'utf8')!==fingerprint:!installedMatches;
    if(missing || changed || args.has('--repair')) {
        console.log('[REPAIR] Installing locked dependencies for '+path.basename(dir));
        command('npm',['ci','--no-audit','--no-fund'],dir);
        fs.writeFileSync(stamp,fingerprint);
    }
    else {fs.writeFileSync(stamp,fingerprint);console.log('[OK] '+path.basename(dir)+' dependencies present.');}
}

function buildFrontend(){
    try{command('npm',['run','build'],client);}
    catch(e){console.warn('[REPAIR] Build failed; reinstalling frontend dependencies and retrying once.');command('npm',['ci','--no-audit','--no-fund'],client);command('npm',['run','build'],client);}
}
async function probe(url){
    try{const r=await fetch(url,{signal:AbortSignal.timeout(5000),redirect:'manual'});return {status:r.status,ok:r.ok};}
    catch(e){return {status:e.cause?.code||e.name,ok:false};}
}
async function checkPublic(publicBase,origin){
    const local=await probe(origin+'/api/v1/health/db');
    const remote=await probe(publicBase+'/api/v1/health/db');
    console.log('[ORIGIN] '+origin+'/api/v1/health/db: '+local.status);
    console.log('[PUBLIC] '+publicBase+'/api/v1/health/db: '+remote.status);
    if(!local.ok)console.warn('[DIAGNOSIS] Local API unavailable. Check backend and XAMPP startup logs.');
    else if(!remote.ok)console.warn('[DIAGNOSIS] Local API works; verify the existing Cloudflare hostname route points to '+origin+' and the named tunnel is connected. No Cloudflare settings were changed.');
    return local.ok&&remote.ok;
}
async function main() {
    banner('E-SERBISYO | Setup and Startup');
    if(args.has('--reviewer')){args.add('--local');if(args.has('--dev'))throw Error('Reviewer mode uses the production frontend; omit --dev.');if(args.has('--check')||args.has('--check-public')||args.has('--migrate-assets'))throw Error('--reviewer cannot be combined with check or legacy asset migration.');}
    if(args.has('--help')) {console.log('start.bat [--reviewer] [--setup-env] [--check] [--repair] [--check-public] [--setup-only] [--local] [--dev] [--migrate-assets] [--no-db-start]\nDefault: creates missing configuration, repairs dependencies, creates missing database, migrates, builds and serves frontend/API together.\n--reviewer seeds an isolated synthetic local database and skips external email/tunnel.\n--setup-env creates missing local configuration only, without installing packages or starting XAMPP.\n--check validates runtime and database without writes or starting services.\n--check-public compares local and named Cloudflare origin health.\n--setup-only initializes/migrates the database and builds frontend; does not start the API/tunnel.\n--repair forces dependency reinstall and rebuild without resetting database or secrets.\n--dev starts Vite on port 5173 and API separately; no tunnel.\n--local skips optional tunnel process.\n--migrate-assets copies legacy uploads into the database.\n--no-db-start requires XAMPP already running.');return;}
    if(Number(process.versions.node.split('.')[0])<24) throw Error('Node.js 24.10 or above required.');
    if(process.versions.node.split('.').map(Number)[0]===24 && Number(process.versions.node.split('.')[1])<10) throw Error('Node.js 24.10 or above required.');
    if(!args.has('--check')&&!args.has('--check-public')){
        banner('Local configuration');
        const result=createConfiguration(root);
        for(const file of result.created)console.log('[CREATED] '+file);
        for(const file of result.retained)console.log('[RETAINED] '+file);
        if(result.created.includes('server/.env'))console.log('[INFO] New unique JWT and encryption keys generated. Keep server/.env private; restore your original keys before importing an existing database.');
        if(result.created.includes('server/.env.brevo.local'))console.log('[INFO] Configure your verified Brevo sender and API key in server/.env.brevo.local when needed.');
        if(args.has('--setup-env'))return;
    }
    const deployment=parseFile(path.join(root,'deployment.env'));
    const port=args.has('--reviewer')?3457:Number(deployment.PORT || 3000);
    if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid deployment port.');
    const dev=args.has('--dev');
    const publicBase=deployment.PUBLIC_BASE_URL || 'https://eserbisyo.ragetech.dev';
    if(new URL(publicBase).protocol!=='https:')throw Error('Public origin must use HTTPS.');
    if(new URL(publicBase).hostname.toLowerCase().endsWith('.trycloudflare.com'))throw Error('Temporary Cloudflare hostnames are not supported. Use eserbisyo.ragetech.dev and your existing named tunnel.');
    if(deployment.TUNNEL_NAME && (deployment.TUNNEL_NAME.startsWith('-') || /[\r\n]/.test(deployment.TUNNEL_NAME)))throw Error('TUNNEL_NAME must be an existing named tunnel or UUID, not command options.');
    const xamppRoot=path.resolve(deployment.XAMPP_ROOT || env.XAMPP_ROOT || 'C:\\xampp');
    Object.assign(env,{PORT:String(port),DB_HOST:'127.0.0.1',DB_PORT:'3306',XAMPP_ROOT:xamppRoot,PUBLIC_BASE_URL:publicBase,VERIFICATION_BASE_URL:publicBase+'/verify',VITE_API_BASE_URL:'/api/v1',TRUST_PROXY:'true'});
    if(args.has('--reviewer')){
        Object.assign(env,reviewerSecrets(root),{DB_NAME:'eserbisyo_reviewer',ESERBISYO_REVIEWER:'1',EMAIL_SERVICE_ENABLED:'false',RUN_CRON:'false',TRUST_PROXY:'false',VERIFICATION_BASE_URL:'http://127.0.0.1:'+port+'/verify'});
        console.log('[REVIEWER] Local-only synthetic database; no Brevo delivery or Cloudflare tunnel.');
    }
    if(args.has('--check-public')){if(!await checkPublic(publicBase,'http://127.0.0.1:'+port))process.exitCode=1;return;}
    if(!fs.existsSync(path.join(server,'.env')))throw Error('server/.env missing; run start.bat --setup-env.');
    banner('Dependencies');
    if(!args.has('--check')){ensureDependencies(server);ensureDependencies(client);}
    banner('Database preflight');
    await ensureXamppMysql(xamppRoot);
    command(process.execPath,['scripts/ensure-db.js',...(args.has('--check')?['--check']:[])],server);
    command(process.execPath,['scripts/check-db.js'],server);
    if(args.has('--check')){console.log('[OK] Runtime and database check completed.');return;}
    if(!args.has('--setup-only')&&!await portFree(port))throw Error('Port '+port+' is already in use or reserved. Run start.bat --check-public to diagnose the current origin; stop the owning service before restarting. No unrelated processes were terminated.');
    if(!args.has('--setup-only')&&dev && (port===5173 || !await portFree(5173)))throw Error('Frontend port 5173 is already in use. Stop the owning service before using --dev.');
    banner('Database migrations');
    command(process.execPath,['scripts/migrate.js'],server);
    if(args.has('--reviewer'))command(process.execPath,['scripts/seed-reviewer.js'],server);
    else command(process.execPath,['scripts/bootstrap-admin.js','superadmin','admin@example.invalid','--confirm','--if-empty'],server);
    if(args.has('--migrate-assets')) command(process.execPath,['scripts/migrate-assets.js'],server);
    if(!dev||args.has('--setup-only')){
        banner('Frontend production build');
        buildFrontend();
    }
    if(args.has('--setup-only')){console.log('[OK] Database, initial accounts and frontend prepared. See README.md.');return;}
    banner('Backend');
    const startBackend=()=>start(process.execPath,['server.js'],server,{NODE_ENV:dev?'development':'production',ESERBISYO_DEV_FRONTEND:dev?'1':'0'});
    let backend=startBackend();
    const backendUrl='http://127.0.0.1:'+port;
    await healthy(backendUrl+'/api/v1/health/db',backend,'Backend');
    for(const route of ['settings','announcements','document-types'])await healthy(backendUrl+'/api/v1/public/'+route,backend,'Public API '+route,async res=>res.ok&&(await res.json()).status==='success');
    console.log('[OK] Backend API: '+backendUrl+'/api/v1');
    banner('Frontend');
    let frontend;
    const frontendUrl=dev?'http://127.0.0.1:5173':backendUrl;
    if(dev)frontend=start(process.execPath,[path.join(client,'node_modules','vite','bin','vite.js'),'--host','127.0.0.1','--port','5173','--strictPort'],client,{NODE_ENV:'development',ESERBISYO_BACKEND_URL:backendUrl});
    await healthy(frontendUrl+'/',frontend||backend,'Frontend',isFrontend);
    if(dev)await healthy(frontendUrl+'/api/v1/health/db',frontend,'Frontend API proxy');
    console.log('[OK] Frontend ready: '+frontendUrl);
    if(!args.has('--local')&&!dev)console.log('[INFO] Public hostname: '+publicBase);
    if(dev){console.log('[INFO] Development mode: local frontend only; no tunnel launched.');}
    else if(!args.has('--local') && deployment.TUNNEL_NAME) {
        const binary=fs.existsSync(path.join(root,'cloudflared.exe'))?path.join(root,'cloudflared.exe'):'cloudflared';
        const flags=['tunnel'];if(deployment.TUNNEL_CONFIG)flags.push('--config',deployment.TUNNEL_CONFIG);
        flags.push('run',deployment.TUNNEL_NAME);
        const tunnel=start(binary,flags,root);
        tunnel.once('exit',code=>console.warn('[TUNNEL] Existing named tunnel process exited ('+code+'). Local app remains available.'));
    }else if(!args.has('--local')){console.log('[INFO] Existing Cloudflare service can route '+publicBase+' to http://127.0.0.1:'+port+'. No new tunnel launched.');}
    if(!dev&&!args.has('--local'))await checkPublic(publicBase,backendUrl);
    console.log('[INFO] Ctrl+C stops only services started by this launcher. Keep this window open.');
    const onExit=(child,label)=>new Promise(resolve=>{
        const stopped=code=>resolve({label,code});
        if(child.exitCode!==null || child.signalCode!==null)stopped(child.exitCode);
        else child.once('exit',stopped);
    });
    const frontendExit=frontend?onExit(frontend,'Frontend'):new Promise(()=>{});
    let restarts=0;
    while(true){
        const runningSince=Date.now();
        const stopped=await Promise.race([onExit(backend,'Backend'),frontendExit]);
        if(stopped.code===0)return;
        if(stopped.label==='Frontend')throw Error('Frontend stopped unexpectedly. Restart with start.bat --repair --dev.');
        if(Date.now()-runningSince>5*60*1000)restarts=0;
        if(++restarts>3)throw Error('Backend repeatedly stopped. Inspect its console output and run start.bat --repair.');
        console.warn('[RECOVERY] Backend stopped; attempting restart '+restarts+'/3.');
        await wait(restarts*2000);
        await ensureXamppMysql(xamppRoot);
        backend=startBackend();
        await healthy(backendUrl+'/api/v1/health/db',backend,'Recovered backend');
        console.log('[OK] Backend recovered.');
    }
}
function cleanup(){ for(const child of owned){try{child.kill();}catch{}} }
process.on('SIGINT',()=>{cleanup();process.exit(130);});
process.on('SIGTERM',()=>{cleanup();process.exit(143);});
main().catch(e=>{console.error('[ERROR]',e.message);process.exitCode=1;}).finally(cleanup);
