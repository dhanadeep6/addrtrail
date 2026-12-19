import {destinations,deliver} from './delivery.js'
import {readFileSync} from 'node:fs'
import {pull} from '../plugins/adapter.js'
import {setTimeout as wait} from 'node:timers/promises'
const read=path=>JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))
const cfg=read(process.argv[2])
const once=process.argv.includes('--once')
const ids=new Set()
const jobs=cfg.jobs.map(job=>{
  const targets=destinations(cfg,job,process.env,ids),api=job.apiEnv?process.env[job.apiEnv]:undefined
  if(job.apiEnv&&!api||!Number.isInteger(job.interval)||job.interval<10||job.interval>150)throw Error('Check token variables and job interval (10–150 s)')
  return {...job,targets,api,plugin:read(job.plugin)}
})
async function poll(job){
  do{
    try{
      const snapshot=await pull(job.plugin,job.url,job.api)
      const results=await deliver(job.targets,snapshot)
      for(const [i,ok] of results.entries()){
        console.log(new Date().toISOString(),job.name,i?'secondary':'primary',ok?'accepted':'failed')
        if(!ok&&once)process.exitCode=1
      }
    }catch{
      console.error(new Date().toISOString(),job.name,'failed. No cached snapshot will be retried.')
      if(once)process.exitCode=1
    }
    if(!once)await wait(job.interval*1000)
  }while(!once)
}
await Promise.all(jobs.map(poll))
