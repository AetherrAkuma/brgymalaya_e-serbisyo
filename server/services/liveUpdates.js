const clients=new Set();
function connect(req,res){
    if(clients.size>=200)return res.status(503).json({error:'Live updates busy; periodic refresh remains available.'});
    res.status(200).set({'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no','Connection':'keep-alive'});
    res.flushHeaders();res.write('retry: 5000\n: connected\n\n');
    clients.add(res);
    const heartbeat=setInterval(()=>{if(!res.write(': heartbeat\n\n'))res.end();},15000);
    res.once('close',()=>{clearInterval(heartbeat);clients.delete(res);});
}
function publish(){
    for(const res of clients){if(!res.write('event: update\ndata: {}\n\n'))res.end();}
}
function close(){for(const res of clients)res.end();}
module.exports={connect,publish,close};
