import assert from 'node:assert/strict';
import {detectScanFrame} from '../scan-frame.js';
import {validCorners} from '../scanner-core.js';
const w=320,h=427,data=new Uint8ClampedArray(w*h*4);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){const left=12-y*.025,right=294+y*.06,top=10-x*.025,paper=x>=left&&x<=right&&y>=top,k=(y*w+x)*4,v=paper?Math.max(95,240-65*(y/h)**2-50*(1-x/w)*(y/h)):45;data[k]=paper?v:90;data[k+1]=paper?v:65;data[k+2]=paper?v:40;data[k+3]=255;}
// Printed lower signature line must not be interpreted as the bottom edge.
for(let x=35;x<150;x++)for(let y=315;y<317;y++){const k=(y*w+x)*4;data[k]=data[k+1]=data[k+2]=25;}
const r=detectScanFrame({data,width:w,height:h});assert(r.detected);assert(validCorners(r.points,w,h));assert(r.points[0].x<30);assert(r.points[1].x>280);assert(r.points[3].x<25,'a shadow cannot move the bottom-left corner into the text');assert(r.points[2].y>h*.95);assert(r.points[3].y>h*.95,'signature line cannot cut off the lower page');
for(const gray of [20,150,255]){const flat=new Uint8ClampedArray(w*h*4).fill(gray);for(let i=3;i<flat.length;i+=4)flat[i]=255;const f=detectScanFrame({data:flat,width:w,height:h});assert(!f.detected);assert.deepEqual(f.points,[{x:0,y:0},{x:w,y:0},{x:w,y:h},{x:0,y:h}]);}
console.log('PASS shaded sheet keeps complete left edge, dates and lower signature area; no internal line crop; uncertain edges retain full photo');
