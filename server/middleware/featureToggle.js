const {getSetting,enabled}=require('../repositories/settingsRepository');
function featureEnabled(key) {
    return async(req,res,next)=>{
        try { if(!enabled(await getSetting(key))) return res.status(403).json({error:'This service is currently disabled.',code:'FEATURE_DISABLED'}); next(); }
        catch {res.status(503).json({error:'Service configuration unavailable.'});}
    };
}
module.exports={featureEnabled};
