import {cloneElement,useLayoutEffect,useRef,useState} from 'react';
import {Box} from '@mui/material';

// Recharts must not mount with its default -1 size while a drawer or route is laying out.
export default function MeasuredChart({children,height='100%'}){
  const ref=useRef(null);
  const [size,setSize]=useState({width:0,height:0});
  useLayoutEffect(()=>{
    const element=ref.current;
    const measure=()=>{
      const next={width:Math.floor(element.clientWidth),height:Math.floor(element.clientHeight)};
      setSize(prev=>prev.width===next.width&&prev.height===next.height?prev:next);
    };
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(element);
    return()=>observer.disconnect();
  },[]);
  return <Box ref={ref} sx={{width:'100%',height,minWidth:0,minHeight:120,overflow:'hidden'}}>
    {size.width>0&&size.height>0?cloneElement(children,{width:size.width,height:size.height}):null}
  </Box>;
}
