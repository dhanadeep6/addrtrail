export function destinations(config,job,env,ids){
  const targets=[{server:config.server,variable:job.sourceEnv}]
  if(config.secondary)targets.push({server:config.secondary,variable:job.secondaryEnv})
  const origins=new Set()
  return targets.map(({server,variable})=>{
    const url=new URL('/api/snapshot',server),secret=env[variable]
    if(url.protocol!=='https:'||url.username||url.password||origins.has(url.origin)||!secret||ids.has(secret))throw Error('Use distinct HTTPS destinations and source credentials')
    origins.add(url.origin)
    ids.add(secret)
    return {url,secret}
  })
}

export async function deliver(targets,snapshot,request=fetch){
  const body=JSON.stringify(snapshot)
  return Promise.all(targets.map(async ({url,secret})=>{
    try{
      const res=await request(url,{method:'POST',headers:{authorization:'Bearer '+secret,'content-type':'application/json'},redirect:'error',signal:AbortSignal.timeout(20000),body})
      return res.ok&&(await res.json()).accepted===snapshot.rows.length
    }catch{return false}
  }))
}
