import {writeFileSync,renameSync} from 'node:fs'
import {fleetMetrics} from './fleet-metrics.js'
import {readPrivate} from '../assurance.js'
const fleet=readPrivate(process.argv[2]||'private/fleet.json')
if(!Array.isArray(fleet)||!fleet.length||fleet.length>100)throw Error('Configure 1–100 fleet members')
async function inspect({name,url,tokenEnv}){
  try{
    const address=new URL('/api/status',url),token=process.env[tokenEnv]
    if(!token||address.protocol!=='https:')throw Error()
    const res=await fetch(address,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(10000)})
    if(!res.ok)throw Error()
    const value=await res.json()
    if(!value.monitor||!Array.isArray(value.health))throw Error()
    const sites=Map.groupBy(value.health,h=>h.site)
    return {name,reachable:true,time:value.time,sites:Array.from(sites,([site,feeds])=>({site,total:feeds.length,healthy:feeds.filter(h=>h.healthy).length}))}
  }catch{return {name,reachable:false}}
}
const results=[]
for(let i=0;i<fleet.length;i+=5)results.push(...await Promise.all(fleet.slice(i,i+5).map(inspect)))
const output=process.argv[3]
if(output){
  if(!output.endsWith('.prom'))throw Error('Expected .prom output')
  const temp=output+'.'+process.pid+'.tmp'
  writeFileSync(temp,fleetMetrics(results),{flag:'wx',mode:0o644})
  renameSync(temp,output)
}else console.log(JSON.stringify(results,null,2))
if(results.some(r=>!r.reachable||!r.sites.length||r.sites.some(s=>s.total!==s.healthy)))process.exitCode=1
