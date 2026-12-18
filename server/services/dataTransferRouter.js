const express=require('express');
const multer=require('multer');
const {verifyJWT,roleGuard}=require('../middleware/auth');
const {importResidents,exportResidents,exportRequests}=require('../services/dataTransfer');
const {logAction}=require('../utils/auditLogger');
const router=express.Router();
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:2*1024*1024,files:1}});
router.use(verifyJWT,roleGuard(['Super Admin']));
router.get('/export/:dataset',async(req,res)=>{
    const exportFn={residents:exportResidents,requests:exportRequests}[req.params.dataset];
    if(!exportFn)return res.sendStatus(404);
    try{
        const csv=await exportFn();
        await logAction({user_id:req.user.id,user_type:'Official',table_affected:req.params.dataset,action_type:'CSV_EXPORT',ip_address:req.ip});
        res.attachment(req.params.dataset+'.csv').type('text/csv').send(csv);
    }catch{res.status(500).json({error:'Unable to export records.'});}
});
router.post('/import/residents',upload.single('file'),async(req,res)=>{
    if(!req.file)return res.status(400).json({error:'Select a CSV file.'});
    try{const preview=req.query.preview!=='false';
        const result=await importResidents(req.file.buffer.toString('utf8'),req.user.id,req.ip,preview);
        if(!preview)await logAction({user_id:req.user.id,user_type:'Official',table_affected:'tbl_Residents',action_type:'CSV_IMPORT_BATCH',new_value:{created:result.created,failed:result.errors.length},ip_address:req.ip});
        res.json({status:'success',preview,data:result});
    }catch(e){res.status(400).json({error:e.message.startsWith('CSV')||e.message.startsWith('Maximum')?e.message:'Import could not be completed.'});}
});
module.exports=router;
