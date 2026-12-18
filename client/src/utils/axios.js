import axios from 'axios';
const api = axios.create({ baseURL: import.meta.env.VITE_API_BASE_URL || '/api/v1', timeout: 15000 });
api.interceptors.request.use(config => {
    const token = localStorage.getItem('token');
    if (token) config.headers.Authorization = 'Bearer ' + token;
    return config;
});
api.interceptors.response.use(res=>res,error=>{
    if(error.response?.status===401 && !error.config?.url?.includes('/auth/login')){
        ['token','role','first_name'].forEach(key=>localStorage.removeItem(key));
        if(location.pathname.startsWith('/admin') || location.pathname.startsWith('/resident')) location.assign('/login');
    }
    return Promise.reject(error);
});
export function resolveAssetUrl(value) {
    if (!value || /^https?:\/\//i.test(value)) return value;
    const base = (api.defaults.baseURL || '/api/v1').replace(/\/api\/v1\/?$/,'');
    return base + value;
}
export default api;
