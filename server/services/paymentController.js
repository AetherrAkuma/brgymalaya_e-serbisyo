const db=require('../config/db');
const {recordPayment,PaymentError}=require('../services/paymentService');
const {sendEmail}=require('../utils/emailSender');
async function paymentHandler(req,res,exempt=false) {
    try {
        const id=req.params.request_id||req.body.request_id;
        const result=await recordPayment({requestId:id,amount:req.body.amount_paid,receipt:req.body.or_number,actorId:req.user.id,ip:req.ip,exempt});
        res.status(200).json({status:'success',message:'Payment cleared. Request is now processing.',data:result});
        try{
            const [rows]=await db.execute('SELECT r.reference_no,res.email_address FROM tbl_Requests r JOIN tbl_Residents res ON res.resident_id=r.resident_id WHERE r.request_id=?',[id]);
            if(rows[0])await sendEmail(rows[0].email_address,'Document processing','Your request '+rows[0].reference_no+' has cleared payment and is now processing.');
        }catch(e){console.error('[Notification] Unable to send payment update.');}
    }catch(e){res.status(e instanceof PaymentError?e.status:500).json({error:e instanceof PaymentError?e.message:'Unable to record payment.',message:e instanceof PaymentError?e.message:'Unable to record payment.'});}
}
module.exports={paymentHandler};
