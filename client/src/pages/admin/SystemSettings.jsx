import { useState, useEffect } from 'react';
import { Box, Paper, Typography, TextField, CircularProgress, Alert, Stack, Switch, FormControlLabel } from '@mui/material';
import api from '../../utils/axios';
import DataTransfer from './DataTransfer';

export default function SystemSettings() {
  const [settings, setSettings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    api.get('/admin/settings').then(res => {
      setSettings(res.data.data);
      setLoading(false);
    }).catch(()=>{setLoading(false);setMsg({type:'error',text:'Unable to load settings.'});});
  }, []);

  const handleUpdate = async (key, value) => {
    try {
      await api.put(`/admin/settings/${key}`, { setting_value: value });
      setSettings(prev=>prev.map(s=>s.setting_key===key?{...s,setting_value:value}:s));
      setMsg({ type: 'success', text: `Setting ${key} updated.` });
    } catch { setMsg({ type: 'error', text: 'Update failed.' }); }
  };

  if (loading) return <CircularProgress sx={{ m: 5 }} />;

  return (
    <Box sx={{ p:{xs:0,sm:2},minWidth:0,maxWidth:800 }}>
      <Typography variant="h4" fontWeight="bold" gutterBottom>System Settings</Typography>
      {msg && <Alert severity={msg.type} sx={{ mb: 3 }}>{msg.text}</Alert>}
      <Paper sx={{ p: 3, borderRadius: 3 }}>
        <Stack spacing={4}>
          {settings.map(s => (
            <Box key={s.setting_id}>
              <Typography variant="subtitle2" fontWeight="bold">{s.setting_key.replace(/_/g, ' ').toUpperCase()}</Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>{s.description}</Typography>
              <Stack direction="row" spacing={2}>
                {s.data_type === 'Boolean' ? <FormControlLabel control={<Switch checked={['true','1','on'].includes(String(s.setting_value).toLowerCase())} onChange={e=>handleUpdate(s.setting_key,String(e.target.checked))}/>} label="Enabled"/> : <TextField fullWidth size="small" variant="filled" defaultValue={s.setting_value} onBlur={e=>handleUpdate(s.setting_key,e.target.value)}/>}
              </Stack>
            </Box>
          ))}
        </Stack>
      </Paper>
      <DataTransfer />
    </Box>
  );
}
