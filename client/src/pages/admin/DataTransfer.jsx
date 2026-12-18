import {useState} from 'react';
import {Alert,Box,Button,Paper,Stack,Typography} from '@mui/material';
import api from '../../utils/axios';
export default function DataTransfer(){
    const [file,setFile]=useState(null);
    const [result,setResult]=useState(null);
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState('');
    const run=async(preview)=>{
        if(!file)return;
        setBusy(true);setError('');
        try{
            const form=new FormData();form.append('file',file);
            const response=await api.post('/admin/data/import/residents?preview='+preview,form);
            setResult({...response.data.data,preview});
        }catch(e){setError(e.response?.data?.error||'Unable to import CSV.');}
        finally{setBusy(false);}
    };
    const download=async(dataset)=>{
        setBusy(true);setError('');
        try{
            const response=await api.get('/admin/data/export/'+dataset,{responseType:'blob'});
            const url=URL.createObjectURL(response.data);
            const link=document.createElement('a');link.href=url;link.download=dataset+'.csv';link.click();
            setTimeout(()=>URL.revokeObjectURL(url),1000);
        }catch{setError('Unable to download records.');}
        finally{setBusy(false);}
    };
    return <Paper sx={{p:3,borderRadius:3,mt:3}}>
        <Typography variant="h6" fontWeight="bold">Import and export</Typography>
        <Typography color="text.secondary" variant="body2" sx={{mt:1}}>Export sensitive records only for authorized barangay use. Imported residents remain pending verification and must recover their account after approval.</Typography>
        <Stack direction={{xs:'column',sm:'row'}} spacing={1} sx={{my:2}}>
            <Button variant="outlined" disabled={busy} onClick={()=>download('residents')}>Export residents</Button>
            <Button variant="outlined" disabled={busy} onClick={()=>download('requests')}>Export requests</Button>
        </Stack>
        <Typography variant="subtitle2">Resident CSV import</Typography>
        <Typography variant="caption" color="text.secondary" sx={{display:'block',overflowWrap:'anywhere'}}>Required columns: first_name, middle_name, last_name, date_of_birth, civil_status, address_street, email_address, contact_number.</Typography>
        <Box sx={{my:2}}><Button component="label" variant="outlined" disabled={busy}>Select CSV<input hidden type="file" accept=".csv,text/csv" onChange={e=>{setFile(e.target.files?.[0]||null);setResult(null);setError('');}}/></Button> {file?.name}</Box>
        <Stack direction={{xs:'column',sm:'row'}} spacing={1}>
            <Button variant="contained" disabled={!file||busy} onClick={()=>run(true)}>Validate file</Button>
            <Button variant="outlined" disabled={!result?.preview||!result.valid||busy} onClick={()=>run(false)}>Import valid rows</Button>
        </Stack>
        {error&&<Alert severity="error" sx={{mt:2}}>{error}</Alert>}
        {result&&<Alert severity={result.errors.length?'warning':'success'} sx={{mt:2}}>
            {result.preview?'Preview':'Import complete'}: {result.valid} valid, {result.created} created, {result.errors.length} errors.
            {result.errors.map((row,i)=><Typography key={i} variant="body2">Row {row.row}: {row.reason}</Typography>)}
        </Alert>}
    </Paper>;
}
