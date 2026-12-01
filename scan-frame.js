import {validCorners} from './scanner-core.js?v=35';
// Fit the outer sheet perimeter. Shadows and printed/signature lines inside the
// page must never become page corners; invisible edges stay at the photo boundary.
export function detectScanFrame({data,width:w,height:h}){
 const gray=new Float32Array(w*h);for(let i=0;i<gray.length;i++)gray[i]=Math.min(data[i*4],data[i*4+1],data[i*4+2]);
 const value=(x,y)=>gray[Math.max(0,Math.min(h-1,Math.round(y)))*w+Math.max(0,Math.min(w-1,Math.round(x)))];
 function fit(vertical,sign,min,max){let best=null;const length=vertical?h:w;
  for(let a=-.12;a<=.12001;a+=.005)for(let b=min;b<=max;b+=.7){let sum=0,support=0,n=0;for(let t=length*.08;t<length*.94;t+=2){const p=a*t+b,x=vertical?p:t,y=vertical?t:p;if(x<2||y<2||x>w-3||y>h-3)continue;if(vertical&&(sign===1?x>w*.16:x<w*.8)||!vertical&&(sign===1?y>h*.16:y<h*.88))continue;const inside=value(x+(vertical?sign*3:0),y+(vertical?0:sign*3)),outside=value(x-(vertical?sign*3:0),y-(vertical?0:sign*3)),delta=inside-outside;if(inside<85)continue;sum+=Math.max(0,Math.min(45,delta));if(delta>6)support++;n++;}const cover=n/(length*.86/2),ratio=support/Math.max(1,n),score=sum/Math.max(1,n)*ratio*Math.min(1,cover);if(cover>.6&&ratio>.55&&score>3&&(!best||score>best.score))best={a,b,score};}
  return best;
 }
 const left=fit(true,1,-w*.03,w*.1),right=fit(true,-1,w*.86,w*1.03),top=fit(false,1,-h*.03,h*.1),bottom=fit(false,-1,h*.92,h*1.03);
 const l=left||{a:0,b:0},r=right||{a:0,b:w},t=top||{a:0,b:0},b=bottom||{a:0,b:h};
 const cross=(v,z)=>{const y=(z.a*v.b+z.b)/(1-z.a*v.a);return {x:Math.max(0,Math.min(w,v.a*y+v.b)),y:Math.max(0,Math.min(h,y))};};
 let points=[cross(l,t),cross(r,t),cross(r,b),cross(l,b)],area=0;for(let i=0;i<4;i++)area+=points[i].x*points[(i+1)%4].y-points[(i+1)%4].x*points[i].y;
 const detected=[left,right,top,bottom].filter(Boolean).length>=2&&validCorners(points,w,h)&&area/2>w*h*.72;
 if(!detected)points=[{x:0,y:0},{x:w,y:0},{x:w,y:h},{x:0,y:h}];
 return {points,detected,edges:{left:!!left,right:!!right,top:!!top,bottom:!!bottom}};
}
