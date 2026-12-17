// Plane helpers shared by the chroma and unmix keyers. Each plane is one float per pixel.
export const clip = (v,l=0,h=1)=>Math.max(l,Math.min(h,v));

/** Grey-scale dilation (grow) or erosion of a 0..1 plane by a square of the given radius. */
export function morphPlane(data,w,h,radius,grow) {
  if(!radius)return data;
  const transit=new Float32Array(data.length), out=new Float32Array(data.length);
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    let best=grow?0:1;
    for(let dx=-radius;dx<=radius;dx++){
      const xx=x+dx;
      const v=xx<0||xx>=w?0:data[y*w+xx];
      best=grow?Math.max(best,v):Math.min(best,v);
    }
    transit[y*w+x]=best;
  }
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    let best=grow?0:1;
    for(let dy=-radius;dy<=radius;dy++){
      const yy=y+dy;
      const v=yy<0||yy>=h?0:transit[yy*w+x];
      best=grow?Math.max(best,v):Math.min(best,v);
    }
    out[y*w+x]=best;
  }
  return out;
}
/** Box blur with zero padding and a fixed divisor; callers that need a mean divide two blurs. */
export function softenPlane(alpha,w,h,r) {
  if(!r)return alpha;
  const a=new Float32Array(alpha.length),b=new Float32Array(alpha.length),n=2*r+1;
  for(let y=0;y<h;y++){
    const off=y*w;
    let v=0;
    for(let x=0;x<Math.min(w,r+1);x++)v+=alpha[off+x];
    for(let x=0;x<w;x++){
      a[off+x]=v/n;
      if(x-r>=0)v-=alpha[off+x-r];
      if(x+r+1<w)v+=alpha[off+x+r+1];
    }
  }
  for(let x=0;x<w;x++){
    let v=0;
    for(let y=0;y<Math.min(h,r+1);y++)v+=a[y*w+x];
    for(let y=0;y<h;y++){
      b[y*w+x]=v/n;
      if(y-r>=0)v-=a[(y-r)*w+x];
      if(y+r+1<h)v+=a[(y+r+1)*w+x];
    }
  }
  return b;
}
