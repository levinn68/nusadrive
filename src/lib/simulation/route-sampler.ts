import type { Position, Route } from "./types";
const R = 6371008.8;
const toRad = (v: number) => (v * Math.PI) / 180;
function distance(a: Position, b: Position): number { const lat1=toRad(a.latitude),lat2=toRad(b.latitude),dLat=lat2-lat1,dLon=toRad(b.longitude-a.longitude);const h=Math.sin(dLat/2)**2+Math.cos(lat1)*Math.cos(lat2)*Math.sin(dLon/2)**2;return 2*R*Math.asin(Math.sqrt(h)); }
/** Samples a route by traveled distance so uneven point spacing does not change playback speed. */
export function sampleRoute(route: Route, progress01: number): Position | null { const p=route.coordinates;if(!p.length)return null;if(p.length===1)return p[0];const lengths:number[]=[0];for(let i=1;i<p.length;i++)lengths.push(lengths[i-1]+distance(p[i-1],p[i]));const total=lengths[lengths.length-1];if(total===0)return p[0];const target=total*Math.min(1,Math.max(0,progress01));let i=lengths.findIndex((d,j)=>j>0&&d>=target);if(i<1)i=p.length-1;const a=p[i-1],b=p[i],span=lengths[i]-lengths[i-1],t=span===0?0:(target-lengths[i-1])/span;return{longitude:a.longitude+(b.longitude-a.longitude)*t,latitude:a.latitude+(b.latitude-a.latitude)*t,height:(a.height??0)+((b.height??0)-(a.height??0))*t}; }
