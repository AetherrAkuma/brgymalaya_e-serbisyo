// Read-only sample of readiness, response time and availability; not an SLA certification.
const {performance}=require('node:perf_hooks');
const origin=process.argv[2]||'http://127.0.0.1:3000';
const count=Number(process.argv[3]||10);
const interval=Number(process.argv[4]||5000);
if(!Number.isInteger(count)||count<1||count>10000||!Number.isFinite(interval)||interval<1000)throw Error('Usage: node scripts/verify-runtime.js [origin] [samples 1-10000] [interval ms >=1000]');
const endpoints=['/','/api/v1/health/db','/api/v1/public/announcements'];
async function main(){
    const stats=Object.fromEntries(endpoints.map(p=>[p,{ok:0,ms:[],failed:0}]));
    for(let i=0;i<count;i++){
        for(const endpoint of endpoints){const start=performance.now();try{const res=await fetch(new URL(endpoint,origin),{signal:AbortSignal.timeout(5000)});await res.arrayBuffer();if(!res.ok)throw Error(String(res.status));stats[endpoint].ok++;stats[endpoint].ms.push(performance.now()-start);}catch{stats[endpoint].failed++;}}
        if(i<count-1)await new Promise(r=>setTimeout(r,interval));
    }
    console.table(Object.entries(stats).map(([endpoint,s])=>{const values=s.ms.sort((a,b)=>a-b);return {endpoint,samples:count,availability:`${(100*s.ok/count).toFixed(2)}%`,p95_ms:values.length?Math.round(values[Math.ceil(values.length*.95)-1]):null,max_ms:values.length?Math.round(values.at(-1)):null,failed:s.failed,within_2s:s.ms.filter(n=>n<=2000).length};}));
    if(Object.values(stats).some(s=>s.failed||s.ms.some(n=>n>2000)))process.exitCode=1;
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
