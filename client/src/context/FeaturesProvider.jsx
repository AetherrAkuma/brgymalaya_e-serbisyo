import {useEffect,useState} from 'react';
import api from '../utils/axios';
import {pollPublic} from '../utils/pollPublic';
import {FeaturesContext} from './features';
export function FeaturesProvider({children}){
    const [settings,setSettings]=useState(null);
    useEffect(()=>{
        let active=true;
        const refresh=()=>api.get('/public/settings').then(r=>{if(active)setSettings(r.data.data||{});}).catch(()=>{if(active)setSettings(prev=>prev||{resident_registration_enabled:'false',document_requests_enabled:'false'});throw new Error('Settings temporarily unavailable');});
        const stop=pollPublic(refresh);return()=>{active=false;stop();};
    },[]);
    const isEnabled=key=>settings!==null&&!['false','off','0','disabled'].includes(String(settings[key]??true).toLowerCase());
    return <FeaturesContext.Provider value={{loaded:settings!==null,isEnabled,settings:settings||{}}}>{children}</FeaturesContext.Provider>;
}
