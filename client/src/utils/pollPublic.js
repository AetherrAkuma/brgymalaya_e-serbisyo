import {subscribePublicUpdates} from './publicUpdates';

// Keep one request batch in flight, recover automatically, and avoid hammering an unavailable origin.
export function pollPublic(refresh,{interval=4000,maxInterval=60000}={}){
  let stopped=false,running=false,timer,failures=0,pending=false;
  async function tick(){
    if(stopped)return;
    if(running){pending=true;return;}
    clearTimeout(timer);running=true;
    try{await refresh();failures=0;}
    catch{failures=Math.min(failures+1,5);}
    finally{
      running=false;
      if(!stopped){
        const delay=pending&&!failures?0:Math.min(maxInterval,interval*2**failures);
        pending=false;timer=setTimeout(tick,delay);
      }
    }
  }
  const unsubscribe=subscribePublicUpdates(tick);
  void tick();
  return()=>{stopped=true;clearTimeout(timer);unsubscribe();};
}
