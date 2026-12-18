import {createContext,useContext} from 'react';
export const FeaturesContext=createContext({loaded:false,isEnabled:()=>false});
export const useFeatures=()=>useContext(FeaturesContext);
