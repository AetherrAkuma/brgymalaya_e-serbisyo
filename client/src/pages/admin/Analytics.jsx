import {useEffect,useState} from 'react';
import {Alert,Box,Button,Paper,Stack,TextField,Typography} from '@mui/material';
import {BarChart,Bar,XAxis,YAxis,Tooltip,CartesianGrid} from 'recharts';
import api from '../../utils/axios';
import MeasuredChart from '../../components/MeasuredChart';
import {philippineDateInput} from '../../utils/philippineTime';

function Chart({title,rows}){
  return <Paper variant="outlined" sx={{p:2,minWidth:0}}><Typography variant="h6" mb={2}>{title}</Typography>
    {rows.length?<><Box sx={{height:260,minWidth:0,width:"100%"}}><MeasuredChart><BarChart data={rows.map(r=>({...r,value:Number(r.value)}))} margin={{bottom:45}}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="name" angle={-25} textAnchor="end" interval={0} height={70} tick={{fontSize:11}}/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="value" name="Count" fill="#1565c0"/></BarChart></MeasuredChart></Box><Stack component="ul" sx={{pl:3}}>{rows.map(r=><Typography component="li" key={r.name} variant="body2">{r.name}: {r.value}</Typography>)}</Stack></>:<Typography color="text.secondary">No matching records.</Typography>}
  </Paper>;
}
export default function Analytics(){
  const today=philippineDateInput(new Date()).slice(0,10);
  const [from,setFrom]=useState(today.slice(0,7)+'-01');const [to,setTo]=useState(today);
  const [query,setQuery]=useState({from:today.slice(0,7)+'-01',to:today});
  const [data,setData]=useState(null);const [error,setError]=useState('');const [loading,setLoading]=useState(true);
  useEffect(()=>{let active=true;api.get('/admin/analytics',{params:query}).then(r=>{if(active){setData(r.data.data);setError('');}}).catch(e=>{if(active)setError(e.response?.data?.error||'Could not load analytics. Please retry.');}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[query]);
  return <Box sx={{p:{xs:0,md:2},minWidth:0}}><Typography variant="h4" fontWeight={800} mb={2}>Analytics and reporting</Typography>
    <Stack component="form" onSubmit={e=>{e.preventDefault();setLoading(true);setQuery({from,to});}} direction={{xs:'column',sm:'row'}} spacing={2} mb={3}>
      <TextField type="date" label="From (PH time)" slotProps={{inputLabel:{shrink:true}}} required value={from} onChange={e=>setFrom(e.target.value)}/><TextField type="date" label="To (PH time)" slotProps={{inputLabel:{shrink:true}}} required value={to} onChange={e=>setTo(e.target.value)}/><Button variant="contained" type="submit" disabled={loading||from>to}>Generate report</Button>
    </Stack>{error&&<Alert severity="error">{error}</Alert>}{loading&&<Typography role="status">Loading report…</Typography>}
    {data&&!loading&&<><Stack direction={{xs:'column',md:'row'}} spacing={2} mb={3}>{[['Requests filed',data.kpi.total],['Issued',data.kpi.issued??0],['Average time to issue',data.kpi.avg_hours==null?'No issued requests':`${Number(data.kpi.avg_hours).toFixed(1)} hours`]].map(([label,value])=><Paper key={label} variant="outlined" sx={{p:3,flex:1}}><Typography color="text.secondary">{label}</Typography><Typography variant="h5" fontWeight={700}>{value}</Typography></Paper>)}</Stack>
    <Box sx={{display:'grid',gridTemplateColumns:{xs:'minmax(0,1fr)',lg:'repeat(2,minmax(0,1fr))'},gap:2}}><Chart title="Request statuses" rows={data.status}/><Chart title="Monthly requests" rows={data.monthly}/><Chart title="Active residents by age (current)" rows={data.demographics}/><Chart title="Document demand" rows={data.services}/></Box></>}
  </Box>;
}
