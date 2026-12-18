import { useState, useEffect } from 'react';
import { 
  Box, Grid, Typography, CircularProgress, Alert,
  Stack, Card, CardContent, Button
} from '@mui/material';

// Icons
import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import AssessmentIcon from '@mui/icons-material/Assessment';
import HistoryIcon from '@mui/icons-material/History';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import AdminPanelSettingsIcon from '@mui/icons-material/AdminPanelSettings';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';

// IMPORT THE UTILITY - No more hardcoded axios
import api from '../../utils/axios';

export default function SuperAdminDashboard() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error,setError]=useState('');
  const userRole = localStorage.getItem('role') || 'Captain';

  const fetchData = async () => {
    setLoading(true);setError('');
    try {
      // Connects to Endpoint 24.3 in server.js
      const res = await api.get('/admin/dashboard-stats');
      setStats(res.data.data);
    } catch (err) { 
      setError(err.response?.data?.error||'Dashboard unavailable. Check the server connection and retry.');
    } finally { 
      setLoading(false); 
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  if (loading) return (
    <Box sx={{ display: 'flex', justifyContent: 'center', mt: 10 }}><CircularProgress /></Box>
  );

  // Mapping to your server.js fields
  const statCards = [
    { 
      title: 'Total Collections', 
      value: stats==null?"—":Number(stats.totalCollections??0).toLocaleString("en-PH",{style:"currency",currency:"PHP"}),
      subtitle: 'Barangay Funds Accounted',
      icon: <AccountBalanceIcon color="success" />,
      bg: '#ecfdf5'
    },
    { 
      title: 'Total Requests', 
      value: stats?.totalRequests ?? "—",
      subtitle: 'All-time volume',
      icon: <AssessmentIcon color="primary" />,
      bg: '#eff6ff'
    },
    { 
      title: 'Pending Verify', 
      value: stats?.pending ?? "—",
      subtitle: 'Awaiting initial check',
      icon: <WarningAmberIcon color="warning" />,
      bg: '#fff7ed'
    },
    { 
      title: 'Processing', 
      value: stats?.processing ?? "—",
      subtitle: 'Currently being printed',
      icon: <TrendingUpIcon color="info" />,
      bg: '#f0f9ff'
    }
  ];

  return (
    <Box sx={{ p:{xs:0,sm:2}, width:'100%',minWidth:0,maxWidth:1400,mx:'auto' }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ xs: 'flex-start', sm: 'center' }} spacing={2} sx={{ mb: 4 }}>
        <Box>
          <Typography variant="h4" fontWeight="900" sx={{ display: 'flex', alignItems: 'center', gap:1.5,fontSize:{xs:'1.65rem',sm:'2.125rem'} }}>
            <AdminPanelSettingsIcon fontSize="large" color="primary" /> Command Center
          </Typography>
          <Typography color="text.secondary">Welcome, <strong>{userRole}</strong>.</Typography>
        </Box>
        <Button variant="outlined" startIcon={<HistoryIcon />} onClick={fetchData} sx={{alignSelf:{xs:"stretch",sm:"auto"}}}>Refresh Data</Button>
      </Stack>

      {error&&<Alert severity="error" sx={{mb:2}}>{error}</Alert>}
      <Grid container spacing={{xs:1.5,sm:3}}>
        {statCards.map((card, index) => (
          <Grid size={{xs:12,sm:6,lg:3}} key={index} sx={{minWidth:0}}>
            <Card elevation={0} sx={{ borderRadius: 3, border: '1px solid #e2e8f0', bgcolor: card.bg }}>
              <CardContent>
                <Stack direction="row" spacing={2} alignItems="center">
                  {card.icon}
                  <Box>
                    <Typography variant="h5" fontWeight="900" sx={{overflowWrap:"anywhere"}}>{card.value}</Typography>
                    <Typography variant="caption" fontWeight="bold" color="text.secondary">{card.title}</Typography>
                  </Box>
                </Stack>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>
    </Box>
  );
}
