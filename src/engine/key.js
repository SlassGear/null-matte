// A CPU-only matte with separately adjustable coverage and RGB. Two ways to find the screen:
// "chroma" (an HSV window, hard-edged, good for pixel art and near-screen costumes) and
// "unmix" (colour difference plus screen unmixing, keeps veils, smoke and hair see-through).
import { clip, morphPlane, softenPlane } from './planes.js';
import { spreadColour, unmixPlanes } from './unmix.js';

export const fields = [
  { key:'hue', name:'色相容差', min:0,max:85,step:1, unit:'°', hint:'與幕布顏色色相可相差的角度，越寬越容易摳掉近色服裝。' },
  { key:'sat', name:'最低飽和度', min:0,max:100,step:1, unit:'%', hint:'降低時，接近中性的像素也可能被色鍵移除。' },
  { key:'value', name:'最低亮度', min:0,max:100,step:1, unit:'%', hint:'降低時會連較暗的近底色像素一起摳掉。紫色投影需要保留時不宜過低。' },
  { key:'soft', name:'過渡柔度', min:0,max:100,step:1, unit:'%', hint:'0 是硬色鍵。增加會在容差邊緣留下可重建的半透明。' },
  { key:'unmix', name:'幕布反混合', min:0,max:100,step:1, unit:'%', hint:'從半透明像素扣回幕布的混色。此項只改 RGB。' },
  { key:'spill', name:'補色抑制', min:0,max:100,step:1, unit:'%', hint:'只在輪廓附近抑制接近底色方向的色偏，不全圖去色。' },
];
export const alphaFields = [
  { key:'black', name:'Alpha 黑場', min:0,max:95,step:1, unit:'%', hint:'低於黑場的透明度映射到 0。' },
  { key:'white', name:'Alpha 白場', min:5,max:100,step:1, unit:'%', hint:'高於白場的透明度映射到 100%。' },
  { key:'gamma', name:'Alpha 伽馬', min:.3,max:3,step:.05, digits:2, hint:'提高伽馬可讓中間透明度更不透明。' },
  { key:'grow', name:'邊緣擴張', min:-5,max:5,step:1, unit:'px', hint:'負值收縮，正值擴張。使用原始畫布的像素尺寸。' },
  { key:'feather', name:'邊緣羽化', min:0,max:5,step:1, unit:'px', hint:'0 保持現有輪廓。正值對 Alpha 使用小範圍模糊。' },
];
export const unmixFields = [
  { key:'tolerance', name:'背景容差', min:0,max:20,step:.5, digits:1, unit:'%', hint:'離幕布多近就算全透明。' },
  { key:'solid', name:'實心閾值', min:0,max:30,step:1, unit:'%', hint:'接近不透明的像素直接算作不透明。' },
  { key:'balance', name:'溢色平衡', min:0,max:100,step:1, unit:'%', hint:'半透明像素裡殘留的幕布色壓成中性灰。' },
  { key:'screenRadius', name:'漸變幕布', min:0,max:64,step:1, unit:'px', hint:'按局部幕布色摳不均勻的背景；0 只用單一顏色。' },
  { key:'decolor', name:'邊緣去色', min:0,max:100,step:1, unit:'%', hint:'實心物體旁半透明邊緣的顏色壓成暗灰，放到任何背景都沒有色邊。' },
];
export const quick = {
  magenta: {color:'#e802bd',hue:24,sat:66,value:44},
  green: {color:'#04ed0d',hue:27,sat:60,value:41},
  yellow: {color:'#f4ef00',hue:27,sat:60,value:41},
};

const smooth = (a,b,x)=>{
  if (a===b) return Number(x>=b);
  const t=clip((x-a)/(b-a)); return t*t*(3-2*t);
};
const LUMA=[.2126,.7152,.0722];

export function parseHex(value) {
  const digits=String(value).trim().replace(/^#/,'');
  if (!/^[0-9a-f]{6}$/i.test(digits)) return null;
  return [0,2,4].map(i=>Number.parseInt(digits.slice(i,i+2),16));
}
export function asHex(rgb) {
  return '#'+rgb.map(v=>clip(Math.round(v),0,255).toString(16).padStart(2,'0')).join('');
}
function hsv(r,g,b) {
  const max=Math.max(r,g,b), min=Math.min(r,g,b);
  const d=max-min;
  let h=0;
  if(d) {
    h= max===r?(g-b)/d+(g<b?6:0):max===g?(b-r)/d+2:(r-g)/d+4;
  }
  return [h*60,max?d/max:0,max/255];
}
const hueGap=(a,b)=>{const d=Math.abs(a-b);return Math.min(d,360-d)};
export function defaults(screen) {
  let family='magenta';
  const rgb=parseHex(screen);
  if (rgb) {
    const h=hsv(...rgb)[0];
    if (h>=80&&h<175) family='green';
    else if(h>32&&h<80)family='yellow';
  }
  return {...quick[family],color:rgb?asHex(rgb):'#00aa3d', enabled:Boolean(rgb), mode:'chroma',
          soft:16,unmix:72,spill:66,black:0,white:100,gamma:1,grow:0,feather:0,
          tolerance:2.5,solid:0,balance:30,screenRadius:24,decolor:0};
}
export function estimateBorder(image) {
  const {width:w,height:h,data}=image;
  const samples=[[],[],[]];
  const sx=Math.max(1,Math.floor(w/100)),sy=Math.max(1,Math.floor(h/100));
  const push=(x,y)=>{const i=(y*w+x)*4;if(data[i+3]<247)return;
    for(let c=0;c<3;c++)samples[c].push(data[i+c]);};
  for(let x=0;x<w;x+=sx){push(x,0);push(x,h-1);}
  for(let y=0;y<h;y+=sy){push(0,y);push(w-1,y);}
  if(!samples[0].length)return null;
  return asHex(samples.map(a=>{a.sort((x,y)=>x-y);return a[Math.floor(a.length/2)];}));
}

function gamutAlpha(rgb,key,m) {
  let low=m;
  for(let c=0;c<3;c++){
    const d=rgb[c]-key[c],room=d>=0?255-key[c]:key[c];
    if(room)low=Math.max(low,Math.abs(d)/room);
  }
  return clip(low,.03,1);
}

/** Levels, then grow/erode, then feather: the coverage edits both keyers share. */
function shapeAlpha(alphas,w,h,p) {
  const size=w*h;
  const afterLevels=new Float32Array(size);
  const lo=p.black/100, hi=Math.max(lo+.005,p.white/100), power=1/p.gamma;
  for(let i=0;i<size;i++) {
    const a=clip((alphas[i]-lo)/(hi-lo));
    afterLevels[i]=power===1?a:Math.pow(a,power);
  }
  return softenPlane(morphPlane(afterLevels,w,h,Math.abs(p.grow),p.grow>0),w,h,p.feather);
}

export function keyFrame(image, p) {
  const key=parseHex(p.color)||[0,170,61];
  if (p.enabled && p.mode==='unmix') return unmixFrame(image,p,key);
  return chromaFrame(image,p,key);
}

function unmixFrame(image,p,key) {
  const {width:w,height:h}=image;
  const size=w*h;
  const {alpha,fg}=unmixPlanes(image,p,key);
  const post=shapeAlpha(alpha,w,h,p);
  // Growing or feathering reveals pixels that had no foreground; they take the colour around them.
  const around=p.grow>0||p.feather>0?spreadColour(fg,alpha,w,h):fg;
  const out=new Uint8ClampedArray(size*4);
  let transparent=0, partial=0;
  for(let i=0,j=0;i<size;i++,j+=4) {
    const a=post[i];
    if(a<=1/510){transparent++;continue;}
    if(a<509/510)partial++;
    const rgb=alpha[i]>0?fg:around;
    out[j]=rgb[i*3]*255;out[j+1]=rgb[i*3+1]*255;out[j+2]=rgb[i*3+2]*255;out[j+3]=a*255;
  }
  return {data:out,transparent,partial,pixels:size};
}

function chromaFrame(image,p,key) {
  const {width:w,height:h,data}=image;
  const size=w*h;
  const enabled=Boolean(p.enabled);
  const [kh,ks]=hsv(...key);
  const soft=p.soft/100, widen=soft*20, sat=p.sat/100, value=p.value/100;
  const alphas=new Float32Array(size);
  const keyOnly=new Float32Array(size);
  const hdist=new Float32Array(size);
  for(let i=0,j=0;i<size;i++,j+=4){
    let a=1, d=180;
    if(enabled && data[j+3]){
      const [hh,ss,vv]=hsv(data[j],data[j+1],data[j+2]);
      d=hueGap(hh,kh);
      const matchH=widen===0?Number(d<=p.hue):1-smooth(p.hue,p.hue+widen,d);
      const matchS=smooth(sat-soft*.31,sat,ss);
      const matchV=smooth(value-soft*.28,value,vv);
      a=1-matchH*matchS*matchV;
      // Preserve the pure matte subtract even for a dark custom key.
      const r=data[j]-key[0],g=data[j+1]-key[1],b=data[j+2]-key[2];
      if(r*r+g*g+b*b <= 81)a=0;
    }
    keyOnly[i]=a;
    hdist[i]=d;
    alphas[i]=a*data[j+3]/255;
  }
  const post=shapeAlpha(alphas,w,h,p);
  let fringe=null;
  if(enabled && p.spill>0 && ks>.12)fringe=morphPlane(alphas,w,h,3,false);
  const keyLum=key[0]*LUMA[0]+key[1]*LUMA[1]+key[2]*LUMA[2];
  const vector=key.map(n=>n-keyLum), norm=Math.hypot(...vector)||1;
  const axis=vector.map(n=>n/norm);
  const out=new Uint8ClampedArray(data.length);
  let transparent=0, partial=0;
  for(let i=0,j=0;i<size;i++,j+=4) {
    const a=post[i], rawA=keyOnly[i];
    if(a<=1/510){transparent++;continue;}
    if(a<509/510)partial++;
    let r=data[j], g=data[j+1], b=data[j+2];
    if(enabled && p.unmix && rawA>.018 && rawA<.998){
      const denom=gamutAlpha([r,g,b],key,rawA);
      const mix=p.unmix/100 * smooth(.02,.16,rawA);
      r+=mix*((r-(1-denom)*key[0])/denom-r);
      g+=mix*((g-(1-denom)*key[1])/denom-g);
      b+=mix*((b-(1-denom)*key[2])/denom-b);
    }
    if(fringe && fringe[i]<.60 && hdist[i] <= Math.min(49,p.hue+14) && rawA>.02) {
      const l=r*LUMA[0]+g*LUMA[1]+b*LUMA[2];
      const cast=(r-l)*axis[0]+(g-l)*axis[1]+(b-l)*axis[2];
      const near=1-smooth(.11,.60,fringe[i]);
      const explain=1-smooth(p.hue*.60,Math.min(51,p.hue+17),hdist[i]);
      let loss=clip(cast-15,0,52)*near*explain*(p.spill/100);
      for(let c=0;c<3;c++){
        const v=c===0?r:c===1?g:b, k=axis[c];
        if(k>0)loss=Math.min(loss,v/k);
        if(k<0)loss=Math.min(loss,(255-v)/(-k));
      }
      r-=loss*axis[0];g-=loss*axis[1];b-=loss*axis[2];
    }
    out[j]=r;out[j+1]=g;out[j+2]=b;out[j+3]=a*255;
  }
  return {data:out,transparent,partial,pixels:size};
}
