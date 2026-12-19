import {readFileSync} from 'node:fs'
import {pull} from '../plugins/adapter.js'
import {setTimeout as wait} from 'node:timers/promises'
const read=path=>JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))
const cfg=read(process.argv[2])
const url=new URL('/api/snapshot',cfg.server)
if(url.protocol!=='https:')throw Error('Branch forwarding requires HTTPS')
const once=process.argv.includes('--once')
const ids=new Set()
const jobs=cfg.jobs.map(job=>{
  const secret=process.env[job.sourceEnv],api=job.apiEnv?process.env[job.apiEnv]:undefined
  if(!secret||ids.has(secret)||job.apiEnv&&!api||!Number.isInteger(job.interval)||job.interval<10||job.interval>150)throw Error('Check token variables and job interval (10–150 s)')
  ids.add(secret)
  return {...job,secret,api,plugin:read(job.plugin)}
})
async function poll(job){
  do{
    try{
      const snapshot=await pull(job.plugin,job.url,job.api)
      const res=await fetch(url,{method:'POST',headers:{authorization:'Bearer '+job.secret,'content-type':'application/json'},redirect:'error',signal:AbortSignal.timeout(20000),body:JSON.stringify(snapshot)})
      if(!res.ok)throw Error()
      console.log(new Date().toISOString(),job.name,snapshot.rows.length,'rows accepted')
    }catch{
      console.error(new Date().toISOString(),job.name,'failed. No cached snapshot will be retried.')
      if(once)process.exitCode=1
    }
    if(!once)await wait(job.interval*1000)
  }while(!once)
}
await Promise.all(jobs.map(poll))
