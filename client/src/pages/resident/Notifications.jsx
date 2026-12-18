import {useEffect,useState} from 'react';
import {Alert,Box,Paper,Stack,Typography} from '@mui/material';
import api from '../../utils/axios';
import {formatPhilippineTime} from '../../utils/philippineTime';
export default function Notifications(){
  const [data,setData]=useState(null);const [error,setError]=useState('');
  useEffect(()=>{let active=true;const load=()=>api.get('/residents/me/notifications').then(r=>{if(active){setData(r.data.data);setError('');}}).catch(()=>{if(active)setError('Unable to load notifications. Retrying shortly.');});load();const timer=setInterval(load,10000);return()=>{active=false;clearInterval(timer);};},[]);
  return <Box sx={{p:{xs:2,md:4}}}><Typography variant="h4" fontWeight={800} mb={2}>Notifications</Typography>{error&&<Alert severity="warning">{error}</Alert>}{!data?<Typography role="status">Loading notifications…</Typography>:<Stack spacing={2}>
    <Typography variant="h6">Request updates</Typography>{data.updates.length?data.updates.map(u=><Paper key={u.log_id} variant="outlined" sx={{p:2}}><Typography fontWeight={700}>{u.reference_no}: {u.new_value.status||'Revoked'}</Typography><Typography variant="body2" color="text.secondary">{formatPhilippineTime(u.timestamp)}</Typography>{(u.new_value.reason||u.new_value.rejection_reason)&&<Typography>{u.new_value.reason||u.new_value.rejection_reason}</Typography>}</Paper>):<Typography color="text.secondary">No request updates yet.</Typography>}
    <Typography variant="h6">Barangay announcements</Typography>{data.announcements.length?data.announcements.map(a=><Paper key={a.announcement_id} variant="outlined" sx={{p:2}}><Typography fontWeight={700}>{a.title}</Typography><Typography color="text.secondary" variant="body2">{formatPhilippineTime(a.date_posted)}</Typography><Typography sx={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{a.content_body.split('|||LINK|||')[0]}</Typography></Paper>):<Typography color="text.secondary">No active announcements.</Typography>}
  </Stack>}</Box>;
}
