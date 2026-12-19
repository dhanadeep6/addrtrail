import {randomUUID,createHash} from 'node:crypto'

export function format(route,event){
  const {kind,at,id,site}=event
  const title='AddrTrail · '+kind+(site?' · '+site:'')
  const detail=new Date(at*1000).toISOString()+' · '+id
  switch(route.type){
    case 'jira':return {fields:{project:{key:route.project},issuetype:{id:route.issueType},summary:title+' · '+id}}
    case 'servicenow':return {short_description:title,description:detail,correlation_id:id}
    case 'teams':return {type:'message',attachments:[{contentType:'application/vnd.microsoft.card.adaptive',contentUrl:null,
      content:{$schema:'http://adaptivecards.io/schemas/adaptive-card.json',type:'AdaptiveCard',version:'1.2',
        body:[{type:'TextBlock',text:title,wrap:true},{type:'TextBlock',text:detail,wrap:true}]}}]}
    case 'json':return {source:'addrtrail',...event}
    default:throw Error('Unknown alert format')
  }
}

export function relay(db,config=[],env=process.env,request=fetch){
  const routes=new Map()
  if(!Array.isArray(config)||config.length>16)throw Error('Invalid incident routes')
  for(const r of config){
    if(typeof r.name!=='string'||!/^[\w-]{1,48}$/.test(r.name)||Array.from(routes.values()).some(other=>other.name===r.name)||
      !['teams','jira','servicenow','json'].includes(r.type)||
      (r.type==='jira'&&(!r.project||!r.issueType))||
      (r.sites!==undefined&&(!Array.isArray(r.sites)||!r.sites.length||r.sites.some(s=>typeof s!=='string'||!s))))throw Error('Invalid incident route')
    const address=env[r.urlEnv],auth=r.authEnv?env[r.authEnv]:undefined
    if(!URL.canParse(address)||r.authEnv&&!auth)throw Error('Missing incident endpoint or credentials')
    const url=new URL(address)
    if(url.protocol!=='https:'||url.username||url.password||url.hash)throw Error('Use an HTTPS endpoint without embedded credentials')
    const key=createHash('sha256').update(JSON.stringify([r,url.href])).digest('hex')
    routes.set(key,{...r,key,url,auth})
  }
  db.exec('CREATE TABLE IF NOT EXISTS deliveries(id TEXT,route TEXT,at INTEGER,body TEXT,due INTEGER,attempts INTEGER,PRIMARY KEY(id,route)); CREATE INDEX IF NOT EXISTS delivery_due ON deliveries(due)')
  const insert=db.prepare('INSERT INTO deliveries VALUES(?,?,?,?,?,0)')
  const remove=db.prepare('DELETE FROM deliveries WHERE id=? AND route=?')
  for(const {route} of db.prepare('SELECT DISTINCT route FROM deliveries').all()){
    if(!routes.has(route))db.prepare('DELETE FROM deliveries WHERE route=?').run(route)
  }
  const defer=db.prepare('UPDATE deliveries SET attempts=attempts+1,due=? WHERE id=? AND route=?')
  const due=db.prepare('SELECT * FROM deliveries WHERE due<=? AND attempts<8 ORDER BY due LIMIT 20')
  const expire=db.prepare('DELETE FROM deliveries WHERE at<?')
  const state=db.prepare('SELECT count(*) AS queued,count(*) FILTER(WHERE attempts>=8) AS failed FROM deliveries')
  let busy=false
  return {
    enqueue(kind,at,site){
      const id=randomUUID()
      for(const r of routes.values()){
        if(r.sites&&!r.sites.includes(site))continue
        const body=format(r,{id,kind,at,...(r.includeSite===true?{site}:{})})
        insert.run(id,r.key,at,JSON.stringify(body),at)
      }
      return id
    },
    stats:()=>state.get(),
    async drain(now){
      if(busy)return
      busy=true
      try{
        expire.run(now-86400)
        for(const item of due.all(now)){
          const {route,id,body,attempts}=item
          const target=routes.get(route)
          if(!target){remove.run(id,route);continue}
          let accepted=false
          try{
            const headers={'content-type':'application/json','idempotency-key':id}
            if(target.auth)headers.authorization=target.auth
            const res=await request(target.url,{method:'POST',headers,body,redirect:'error',signal:AbortSignal.timeout(8000)})
            accepted=res.ok
            await res.body?.cancel()
          }catch{}
          if(accepted)remove.run(id,route)
          else defer.run(now+Math.min(3600,30*2**attempts),id,route)
        }
      }finally{busy=false}
    }
  }
}
