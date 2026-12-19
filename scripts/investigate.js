import {readFileSync} from 'node:fs'
import {isIPv4} from 'node:net'

const [action,arg,when,site='Default']=process.argv.slice(2)
const demo=process.argv.includes('--demo')
const origin=new URL(demo?'http://127.0.0.1:8787':process.env.LEASEWATCH_URL||'http://127.0.0.1:8443')
if(!['https:','http:'].includes(origin.protocol)||(origin.protocol==='http:'&&!['localhost','127.0.0.1'].includes(origin.hostname)))throw Error('Use HTTPS for remote servers')
const viewer=demo?'':process.env.LEASEWATCH_VIEWER||JSON.parse(readFileSync('config.json','utf8')).viewer
async function get(path){
  const res=await fetch(new URL(path,origin),{headers:{Authorization:'Bearer '+viewer},redirect:'error',signal:AbortSignal.timeout(20000)})
  if(!res.ok)throw Error('Dashboard returned '+res.status)
  return res.json()
}
if(action==='history'){
  if(demo||!isIPv4(arg)||!Number.isFinite(Date.parse(when)))throw Error('Expected live IP and ISO date')
  const params=new URLSearchParams({ip:arg,at:Math.floor(Date.parse(when)/1000),site})
  const {changes}=await get('/api/history?'+params)
  console.log('Recorded changes at or before the selected time, newest first. Gaps and expired evidence are possible.')
  console.table(changes.map(r=>({at:new Date(r.at*1000).toISOString(),state:r.state,host:r.host,user:r.user,mac:r.mac})))
}else if(action==='ask'){
  const model=process.env.OLLAMA_MODEL
  if(!model||!arg)throw Error('Set OLLAMA_MODEL and pass a question')
  const {rows,health,transitions}=await get('/api/status')
  const counts={addresses:rows.length,lateSources:health.filter(s=>!s.healthy).length,recentHandoffs:transitions.length}
  for(const row of rows)counts[row.state]=(counts[row.state]||0)+1
  const response=await fetch('http://127.0.0.1:11434/api/chat',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({model,stream:false,messages:[{role:'system',content:'Explain these network counts. No identity or individual IP data is available. Avoid guessing. '+JSON.stringify(counts)},{role:'user',content:arg}]}),signal:AbortSignal.timeout(120000)})
  if(!response.ok)throw Error('Local Ollama returned '+response.status)
  console.log((await response.json()).message.content)
}else throw Error('Use history or ask')
