import {relay} from './alerts.js'
import {directory,drift,operations,readPrivate} from './assurance.js'
import {changes,trends,forecast,vendorHint,canonical} from './insights.js'
import {metricText} from './public/ops.js'
import {catalog} from './catalog.js'
import {reader,validateReaders,restrict} from './access.js'
import {explain} from './assistant.js'
import {archive} from './archive.js'
import {gzip} from 'node:zlib'
import http from 'node:http'
import https from 'node:https'
import {readFileSync,mkdirSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {normalize,build,ttl,handoff} from './status.js'
import {sample} from './sample.js'

const demo=process.argv.includes('--demo')
const config=demo?{}:JSON.parse(readFileSync('config.json','utf8').replace(/^\uFEFF/,''))
validateReaders(config)
if(config.audit!==undefined&&typeof config.audit!=='boolean')throw Error('audit must be boolean')
if(config.omitUsers!==undefined&&typeof config.omitUsers!=='boolean')throw Error('omitUsers must be boolean')
const tls=config.cert&&config.key
if(config.oidc&&(!tls||config.clientCA))throw Error('OIDC requires TLS and no reader certificate mode')
const sso=config.oidc?await (await import('./integrations/login.js')).login(config.oidc):null
const host=demo&&process.argv.includes('--container')?'0.0.0.0':config.bind||'127.0.0.1', port=config.port?? (demo?Number(process.argv[3]||8787):8443)
const sources=config.sources||{}
for(const source of Object.values(sources)){
  if(source.vlan!=null&&(!/^[1-9]\d{0,3}$/.test(String(source.vlan))||Number(source.vlan)>4094))throw Error('Invalid source VLAN')
  for(const key of ['vrf','platform','router','switchName','ap','site']){
    if(source[key]!=null&&typeof source[key]!=='string')throw Error('Invalid source metadata')
  }
}
if(!demo){
  if(!tls && host!=='127.0.0.1') throw Error('TLS required for LAN access')
  const keys=[config.viewer,...(config.siteReaders||[]).map(r=>r.token),...(config.monitor!==undefined?[config.monitor]:[]),...Object.values(sources).map(s=>s.token)]
  if(keys.some(k=>typeof k!=='string'||k.length<32)||new Set(keys).size!==keys.length ||
    Object.values(sources).some(s=>!Object.hasOwn(ttl,s.kind))) throw Error('Use unique long tokens and valid source types')
  mkdirSync('data',{recursive:true})
}
const db=new DatabaseSync(demo?':memory:':'data/watch.db')
db.exec('CREATE TABLE IF NOT EXISTS snapshots(id TEXT PRIMARY KEY, payload TEXT); CREATE TABLE IF NOT EXISTS events(at INTEGER, payload TEXT)')
db.exec('CREATE TABLE IF NOT EXISTS transitions(id TEXT, payload TEXT)')
const bindings=changes(db),usage=trends(db)
const frames=archive(db,config.frameLimit)
const enrich=directory(readPrivate(config.directoryFile))
const expected=readPrivate(config.baselineFile)
const deviations=drift(expected,sources)
const alerts=relay(db,config.incidentRoutes)
const ops=operations(db,config.retentionDays,alerts)
const now=()=>Math.floor(Date.now()/1000)
const cache=new Map(db.prepare('SELECT * FROM snapshots').all().filter(s=>Object.hasOwn(sources,s.id)).map(s=>[s.id,JSON.parse(s.payload)]).filter(([id,s])=>sources[id].kind===s.kind))
const collectors=new Map(Object.entries(sources).map(e=>['Bearer '+e[1].token,e]))
let previous=new Map(),asking=false
if(!demo){
  ops.purge(now(),cache,previous)
  if(config.omitUsers)for(const s of cache.values())for(const row of s.rows)row.user=''
}
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS move_reference ON transitions(json_extract(payload,'$.reference'))")
function saveSnapshot(id,s,snapshot,sharedMoves){
  if(config.omitUsers)for(const row of snapshot.rows)row.user=''
  const move=sharedMoves?null:handoff(cache.get(id),snapshot)
  if(move)move.site=s.site||'Default'
  db.exec('BEGIN')
  try{
    db.prepare('INSERT OR REPLACE INTO snapshots VALUES (?,?)').run(id,JSON.stringify(snapshot))
    const site=s.site||'Default'
    bindings.track(site,id,snapshot)
    usage.save(site,id,snapshot)
    const moves=sharedMoves??(move?[move]:[])
    if(moves.length){
      const insert=db.prepare('INSERT OR IGNORE INTO transitions VALUES (?,?)')
      for(const entry of moves)insert.run(id,JSON.stringify(entry))
      db.exec('DELETE FROM transitions WHERE rowid <= (SELECT max(rowid) FROM transitions)-10000')
    }
    db.exec('COMMIT')
  }catch(err){db.exec('ROLLBACK');throw err}
  cache.set(id,snapshot)
}
if(config.postgres)cache.clear()
const cluster=config.postgres?await (await import('./integrations/shared.js')).shared(config.postgres,sources,saveSnapshot,config.retentionDays):null
const demoSwitch=now()-60
function report(time=now(),replay=false,without=''){
  if(!demo)ops.purge(time,cache,previous)
  const before=time<demoSwitch
  const current=demo?sample(time,before):Object.fromEntries(cache)
  const groups=new Map()
  for(const [name,s] of Object.entries(current)){
    const site=sources[name]?.site||'Default'
    if(!groups.has(site))groups.set(site,[])
    const settings=sources[name]||{}
    const rows=s.rows.map(r=>({...r,vlan:r.vlan||String(settings.vlan??''),vrf:r.vrf||settings.vrf||'',
      router:r.router||settings.router||'',switchName:r.switchName||settings.switchName||'',ap:r.ap||settings.ap||''}))
    groups.get(site).push({...s,name,rows,platform:s.platform||settings.platform})
  }
  const rows=[]
  for(const [site,feeds] of groups)for(const row of build(feeds,time))rows.push({...row,site})
  for(const row of rows)enrich(row)
  if(without){
    const affected=[]
    const key=r=>JSON.stringify([r.site,r.vrf,r.vlan,r.mac||[r.owner,r.adapterId],r.ip])
    const baseline=new Map(rows.map(r=>[key(r),r]))
    for(const [site,feeds] of groups){
      const reduced=build(feeds.filter(s=>s.kind!==without),time)
      for(const r of reduced){
        const id=key({...r,site}),old=baseline.get(id)
        if(!old)continue
        baseline.delete(id)
        if(['state','confidence','user','preferred','location'].some(f=>old[f]!==r[f])){
          affected.push({site,ip:r.ip,vlan:r.vlan,vrf:r.vrf,was:old.state,after:r.state,
            lostUser:!!old.user&&!r.user,lostRoute:old.preferred&&!r.preferred,
            lostLocation:!!old.location&&!r.location,confidence:r.confidence})
        }
      }
    }
    for(const r of baseline.values())affected.push({site:r.site,ip:r.ip,vlan:r.vlan,vrf:r.vrf,was:r.state,after:'Absent',lostUser:!!r.user,lostRoute:r.preferred,lostLocation:!!r.location})
    return {without,affected,total:rows.length,time}
  }
  const health=Object.entries(demo?current:sources).map(([name,{kind}])=>{
    const s=current[name]
    return {name,kind,neighbors:s&&time-s.at<=ttl[kind]?s.neighbors:[],agentVersion:s?.agentVersion,...vendorHint(s?.platform||sources[name]?.platform||s?.rows.find(r=>r.platform)?.platform||''),site:sources[name]?.site||'Default',at:s?.at,count:s?.rows.length||0,healthy:!!s&&time-s.at<=ttl[kind]}
  })
  const scopes=Object.entries(current).flatMap(([source,s])=>(s.scopes||[]).map(scope=>({...scope,source,site:sources[source]?.site||'Default',fresh:time-s.at<=ttl.dhcp})))
  for(const scope of scopes){
    const points=demo?Array.from({length:7},(_,i)=>({at:time-(6-i)*600,used:scope.used-(scope.free===9?6-i:0),free:scope.free+(scope.free===9?6-i:0)})):null
    Object.assign(scope,demo?forecast(points,scope):usage.predict(scope,time))
  }
  if(!demo){
    const next=new Map(rows.map(r=>[JSON.stringify([r.site,r.vrf,r.vlan,r.mac||[r.owner,r.adapterId],r.ip]),r]))
    const record=db.prepare('INSERT INTO events VALUES(?,?)')
    db.exec('BEGIN')
    try{
      for(const [k,r] of next){
        const old=previous.get(k)
        if(!old||['state','preferred','user','location','host','leased','confidence','owner','link'].some(f=>old[f]!==r[f])) record.run(time,JSON.stringify(r))
      }
      for(const [k,r] of previous) if(!next.has(k)) record.run(time,JSON.stringify({...r,state:'Removed',user:'',directoryId:undefined,preferred:false}))
      db.exec('DELETE FROM events WHERE rowid <= (SELECT max(rowid) FROM events)-10000; COMMIT')
      previous=next
    }catch(e){db.exec('ROLLBACK');throw e}
  }
  const cases=replay?[]:ops.capture({rows,health,scopes,time})
  if(!demo&&cache.size)frames.save({time,rows,health,scopes})
  const events=demo?rows.map(r=>({...r,at:r.seen||time-200})):db.prepare('SELECT * FROM events ORDER BY rowid DESC LIMIT 500').all().map(e=>({...JSON.parse(e.payload),at:e.at}))
  const transitions=demo?before?[]:[{owner:'Fin-014',at:demoSwitch,from:{link:'Wi-Fi',ip:'10.20.4.101'},to:{link:'Ethernet',ip:'10.20.4.102'},target:'10.20.0.10'}]:
    db.prepare('SELECT * FROM transitions ORDER BY rowid DESC LIMIT 500').all().map(e=>({...JSON.parse(e.payload),owner:e.id}))
  const range=demo?{oldest:now()-3600,newest:now(),count:61}:frames.range()
  const activity=demo?[{at:time-90,site:'Default',owner:'Eng-023',kind:'Wi-Fi MAC changed',from:'02000000FF03',to:'020000000002',previous:time-110},
    {at:time-160,site:'Default',owner:'Fin-014',kind:'USB adapter moved',from:'Lab-012',to:'Fin-014',previous:time-400}]:bindings.list(time)
  return {demo,time,database:cluster?.status(),cases,deviations,baseline:!!expected,retentionDays:config.retentionDays,health,rows,events,transitions,scopes,range,replay,activity,ai:!!config.model,certificate:!!config.clientCA}
}
if(config.incidentRoutes?.length)setInterval(()=>alerts.drain(now()).catch(()=>console.error('Incident queue unavailable')),5000).unref()
if(!demo)setInterval(()=>{if(cluster&&!cluster.healthy())return;try{report()}catch{console.error('Snapshot processing failed. Check database availability.')}},15000).unref()
async function handle(req,res){
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'")
  function send(status,data){
    const body=JSON.stringify(data)
    res.setHeader('Content-Type','application/json')
    res.setHeader('Vary','Accept-Encoding')
    if(body.length>4096&&req.headers['accept-encoding']?.split(',').some(v=>v.trim()==='gzip')){
      gzip(body,{level:1},(err,bytes)=>{
        if(!err)res.setHeader('Content-Encoding','gzip')
        res.writeHead(status);res.end(err?body:bytes)
      })
    }else{res.writeHead(status);res.end(body)}
  }
  if(req.method==='GET'&&['/ops.js','/workspace.js','/workspace.css'].includes(req.url)){
    res.setHeader('Content-Type',req.url.endsWith('.css')?'text/css':'text/javascript')
    return res.end(readFileSync(new URL('./public'+req.url,import.meta.url)))
  }
  const file={'/':'index.html','/explore.js':'explore.js','/app.js':'app.js','/style.css':'style.css'}
  if(req.method==='GET'&&Object.hasOwn(file,req.url)){
    res.setHeader('Content-Type',{'/':'text/html','/explore.js':'text/javascript','/app.js':'text/javascript','/style.css':'text/css'}[req.url]+'; charset=utf-8')
    return res.end(readFileSync('public/'+file[req.url]))
  }
  if(req.url==='/healthz'&&req.method==='GET'){
    const ok=!cluster||cluster.healthy()
    return send(ok?200:503,{ok})
  }
  if(cluster&&!cluster.healthy()&&(req.url.startsWith('/api/')||req.url==='/metrics'))return send(503,'Shared store unavailable')
  if(sso&&req.url.startsWith('/auth/'))return sso.handle(req,res)
  if(req.url==='/api/login')return send(200,{enabled:!!sso})
  const auth=req.headers.authorization
  const account=sso?.account(req)
  const limited=account?(account.sites?account:null):config.siteReaders?.find(entry=>auth==='Bearer '+entry.token)
  const sites=limited?new Set(limited.sites):null
  const role=demo||limited?'viewer':account?.role||reader(req,config)
  if(config.audit){
    const path=req.url.split('?')[0]
    const route=['/metrics','/api/ready','/api/catalog','/api/status','/api/replay','/api/history','/api/trace','/api/impact','/api/ask','/api/snapshot'].includes(path)?path:'other'
    const principal=limited?'site-viewer':role||((route==='/api/snapshot'&&collectors.has(auth))?'collector':'unknown')
    const started=performance.now()
    res.on('finish',()=>console.log(JSON.stringify({at:now(),route,principal,status:res.statusCode,ms:Math.round(performance.now()-started)})))
  }
  if(sites&&(req.method!=='GET'||!['/api/status','/api/replay','/api/trace','/api/history','/api/catalog'].includes(req.url.split('?')[0])))return send(403,'Site reader restricted')
  if(req.method==='GET'&&req.url==='/api/ready'){
    if(!role)return send(401,'Reader required')
    const time=now()
    const feeds=Object.entries(sources)
    const fresh=feeds.filter(([name,s])=>time-cache.get(name)?.at<=ttl[s.kind]).length
    const ready=demo||feeds.length>0&&fresh===feeds.length
    return send(ready?200:503,{ready,demo,time,fresh,total:feeds.length})
  }
  if(config.clientCA&&req.url.startsWith('/api/')&&req.url!=='/api/snapshot'&&!role)return send(403,'A trusted reader certificate is required')
  if(req.method==='GET'&&req.url==='/api/catalog'){
    if(role!=='viewer')return send(401,'Viewer required')
    return send(200,catalog())
  }
  if(req.method==='GET'&&req.url==='/metrics'){
    if(role!=='viewer')return send(401,'Viewer required')
    res.setHeader('Content-Type','text/plain; version=0.0.4; charset=utf-8')
    const metrics=metricText(report()),{queued,failed}=alerts.stats()
    const pg=cluster?.status()
    const backend=pg?'addrtrail_database_endpoint '+pg.endpoint+'\naddrtrail_database_failovers_total '+pg.failovers+'\n':''
    return res.end(metrics+backend+'leasewatch_notifications_queued '+queued+'\nleasewatch_notifications_failed '+failed+'\n')
  }
  if(!demo&&req.method==='POST'&&req.url==='/api/ask'){
    if(role!=='viewer'||!config.model||req.headers['x-leasewatch']!=='ask')return send(403,'Disabled')
    if(account&&req.headers.origin!==config.oidc.origin)return send(403,'Origin required')
    if(asking)return send(429,'Busy')
    asking=true
    try{
      let prompt=''
      req.setEncoding('utf8')
      for await(const part of req){prompt+=part;if(prompt.length>500)return send(413,'Limit is 500 characters')}
      return send(200,{answer:await explain(config.model,prompt,report())})
    }catch{return send(503,'Check local Ollama availability and model size (up to 30B).')}
    finally{asking=false}
  }
  if(req.method==='GET'&&req.url.startsWith('/api/impact?')){
    if(role!=='viewer')return send(401,'Viewer required')
    const kind=new URLSearchParams(req.url.split('?')[1]).get('without')
    if(!Object.hasOwn(ttl,kind))return send(400,'Unknown source type')
    return send(200,report(now(),false,kind))
  }
  if(req.method==='GET'&&req.url==='/api/status'){
    if(role==='monitor'){
      const health=Object.entries(sources).map(([name,s])=>{
        const snap=cache.get(name)
        return {name,kind:s.kind,site:s.site||'Default',at:snap?.at,count:snap?.rows.length||0,healthy:!!snap&&now()-snap.at<=ttl[s.kind]}
      })
      return send(200,{monitor:true,certificate:!!config.clientCA,time:now(),rows:[],events:[],transitions:[],health})
    }
    if(role!=='viewer') return send(401,'Viewer token required')
    return send(200,restrict(report(),sites))
  }
  if(req.method==='GET'&&req.url.startsWith('/api/trace?')){
    if(role!=='viewer')return send(401,'Viewer required')
    const p=new URLSearchParams(req.url.split('?')[1]),at=Number(p.get('at'))
    let ip
    try{ip=canonical(p.get('ip'))}catch{return send(400,'Invalid IP')}
    if(!ip||!Number.isSafeInteger(at)||at<=0||at>now())return send(400,'Specify IP and past Unix time')
    const frame=demo&&at>=now()-3600?report(at,true):frames.read(at)
    if(!frame)return send(200,{at,ip,gap:true,rows:[]})
    const rows=frame.rows.filter(r=>(!sites||sites.has(r.site))&&r.ip===ip&&['site','vrf','vlan'].every(k=>!p.has(k)||String(r[k]??'')===p.get(k)))
    return send(200,{at,ip,gap:false,sampled:frame.time,rows})
  }
  if(req.method==='GET'&&req.url.startsWith('/api/replay?')){
    if(role!=='viewer')return send(401,'Viewer required')
    const at=Number(new URLSearchParams(req.url.split('?')[1]).get('at'))
    if(!Number.isSafeInteger(at)||at<=0||at>now())return send(400,'Invalid time')
    if(demo&&at>=now()-3600)return send(200,report(at,true))
    const frame=frames.read(at)
    if(!frame)return send(404,'No sample within 90 seconds before the selected time.')
    const events=db.prepare('SELECT * FROM events WHERE at<=? ORDER BY rowid DESC LIMIT 500').all(frame.time).map(e=>({...JSON.parse(e.payload),at:e.at}))
    const transitions=db.prepare("SELECT * FROM transitions WHERE json_extract(payload,'$.at')<=? ORDER BY rowid DESC LIMIT 500").all(frame.time).map(e=>({...JSON.parse(e.payload),owner:e.id}))
    return send(200,restrict({...frame,replay:true,certificate:!!config.clientCA,activity:bindings.list(frame.time),events,transitions,range:frames.range()},sites))
  }
  if(!demo&&req.method==='GET'&&req.url.startsWith('/api/history?')){
    if(role!=='viewer')return send(401,'Viewer required')
    const params=new URLSearchParams(req.url.slice(req.url.indexOf('?')+1))
    let ip
    try{ip=canonical(params.get('ip'))}catch{return send(400,'Invalid IP')}
    const site=params.get('site')||'Default', at=Number(params.get('at'))
    if(!ip||!Number.isSafeInteger(at)||at<=0||at>now())return send(400,'Specify ip, site and past Unix time')
    if(sites&&!sites.has(site))return send(403,'Site reader restricted')
    const records=db.prepare("SELECT at, payload FROM events WHERE at<=? AND json_extract(payload,'$.ip')=? AND coalesce(json_extract(payload,'$.site'),'Default')=? ORDER BY rowid DESC LIMIT 25").all(at,ip,site)
    return send(200,{ip,site,at,changes:records.map(e=>({...JSON.parse(e.payload),at:e.at}))})
  }
  if(!demo&&req.method==='POST'&&req.url==='/api/snapshot'){
    const entry=collectors.get(auth)
    if(!entry) return send(401,'Unknown collector')
    const [id,s]=entry
    try{
      let size=0,parts=[]
      for await(const part of req){
        if((size+=part.length)>8388608) return send(413,'Too large')
        parts.push(part)
      }
      const body=JSON.parse(Buffer.concat(parts).toString().replace(/^\uFEFF/,''))
      if(s.kind==='agent'&&body.host?.toLowerCase()!==id.toLowerCase()) return send(403,'Agent hostname mismatch')
      const snapshot=normalize(s.kind,body,now())
      if(config.omitUsers)for(const row of snapshot.rows)row.user=''
      if(cluster){
        try{await cluster.publish(id,snapshot)}catch{return send(503,'Shared snapshot unavailable')}
      }else saveSnapshot(id,s,snapshot)
      return send(200,{accepted:snapshot.rows.length})
    }catch{return send(400,'Could not save snapshot. Check fields, timestamps and storage.')}
  }
  send(404,'Unknown route')
}
function serve(req,res){
  handle(req,res).catch(()=>{
    if(!res.headersSent)res.writeHead(500)
    res.end()
  })
}
const certs=config.clientCA?{ca:readFileSync(config.clientCA),requestCert:true,rejectUnauthorized:config.requireClientCertificate===true}:{}
const server=tls?https.createServer({key:readFileSync(config.key),cert:readFileSync(config.cert),...certs},serve):http.createServer(serve)
server.requestTimeout=30000
server.headersTimeout=10000
server.listen(port,host,()=>console.log('AddrTrail '+(demo?'demo ':'')+(tls?'https':'http')+'://'+host+':'+server.address().port))
