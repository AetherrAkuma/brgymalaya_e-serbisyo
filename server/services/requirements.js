// Calendar values entered in the portals are Philippine wall-clock time.
function localDateTime(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?$/.test(value)) return null;
    const normalized=value.length===10?value+'T00:00:00':value.replace(' ','T')+(value.length===16?':00':'');
    const date=new Date(normalized+'Z');
    if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,19)!==normalized)return null;
    return normalized.replace('T',' ');
}
function announcementWindow(start,end) {
    const from=start?localDateTime(start):null;
    const until=end?localDateTime(end):null;
    if((start&&!from)||(end&&!until)||(from&&until&&until<=from))throw new Error('Enter valid Philippine start and end dates; the end must follow the start.');
    return {from,until};
}
function dateRange(from,to) {
    if(typeof from!=='string'||typeof to!=='string'||from.length!==10||to.length!==10||!localDateTime(from)||!localDateTime(to)||from>to)throw new Error('Choose a valid date range.');
    return [from,to];
}
function residentFields(input){
    const fields=['first_name','middle_name','last_name','date_of_birth','civil_status','address_street','email_address','contact_number'];
    const value={};for(const field of fields){const raw=input[field]??(field==='middle_name'?'':null);if(typeof raw!=='string')throw Error(`Enter a valid ${field.replaceAll('_',' ')}.`);value[field]=raw.trim();}
    for(const field of ['first_name','last_name','address_street'])if(!value[field])throw Error(`Provide ${field.replaceAll('_',' ')}.`);
    if(['first_name','middle_name','last_name'].some(k=>value[k].length>100)||value.address_street.length>255)throw Error('Name or address exceeds the permitted length.');
    if(value.date_of_birth.length!==10||!localDateTime(value.date_of_birth)||value.date_of_birth>new Date(Date.now()+8*3600000).toISOString().slice(0,10))throw Error('Enter a valid birth date that is not in the future.');
    if(!['Single','Married','Widowed','Divorced'].includes(value.civil_status))throw Error('Choose a valid civil status.');
    if(value.email_address.length>255||!/^\S+@\S+\.\S+$/.test(value.email_address))throw Error('Enter a valid email address.');
    if(!/^(09|\+639)\d{9}$/.test(value.contact_number))throw Error('Enter a Philippine mobile number beginning with 09 or +639.');
    value.email_address=value.email_address.toLowerCase();return value;
}
function documentFields(input){
    const name=typeof input.type_name==='string'?input.type_name.trim():'';const fee=Number(input.base_fee??0);const days=Number(input.validity_days??180);
    if(!name||name.length>150)throw Error('Document name must contain 1–150 characters.');
    if(!Number.isFinite(fee)||fee<0||fee>99999999.99||Math.abs(fee*100-Math.round(fee*100))>0.00001)throw Error('Enter a nonnegative fee with at most two decimal places.');
    if(!Number.isInteger(days)||days<1||days>36500)throw Error('Validity must be a positive whole number of days.');
    if(input.description!=null&&typeof input.description!=='string'||input.requirements!=null&&typeof input.requirements!=='string')throw Error('Description and requirements must be text.');
    if(input.is_available!==undefined&&![true,false,0,1].includes(input.is_available))throw Error('Availability must be on or off.');
    return {...input,type_name:name,base_fee:fee,validity_days:days,is_available:input.is_available??true};
}
module.exports={localDateTime,announcementWindow,dateRange,residentFields,documentFields};
