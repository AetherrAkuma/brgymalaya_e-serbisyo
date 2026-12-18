import api from './axios';
const listeners=new Set();
let source,retry,failures=0;
function connect(){
    retry=undefined;
    if(!listeners.size||source||typeof EventSource==='undefined')return;
    source=new EventSource(api.defaults.baseURL.replace(/\/$/,'')+'/public/events');
    source.addEventListener('open',()=>{failures=0;});
    source.addEventListener('update',()=>{for(const callback of listeners)callback();});
    source.addEventListener('error',()=>{
        source?.close();source=undefined;
        if(listeners.size){failures=Math.min(failures+1,4);retry=setTimeout(connect,Math.min(60000,5000*2**failures));}
    });
}
export function subscribePublicUpdates(listener){
    listeners.add(listener);
    if(!source&&!retry)connect();
    return ()=>{
        listeners.delete(listener);
        if(!listeners.size){source?.close();source=undefined;clearTimeout(retry);retry=undefined;failures=0;}
    };
}
