import {canonical,context,classify,vendorHint} from './insights.js'
import {isIPv4} from 'node:net'

export const ttl = {dhcp:300, switch:180, wifi:180, radius:180, agent:90}
export function normalize(kind, body, now) {
  if (!Array.isArray(body.rows) || body.rows.length>50000) throw Error('Expected rows array')
  const str = s => {
    if (s == null) return ''
    if (typeof s !== 'string' || s.length>255) throw Error('Invalid field')
    return s.trim()
  }
  const host=str(body.host), user=str(body.user)
  if (kind==='agent' && !host) throw Error('Missing host')
  const perAdapter=new Map()
  const rows=body.rows.map(r=>{
    const mac=str(r.mac).replace(/[-:.]/g,'').toUpperCase()
    const ip=canonical(str(r.ip))
    const meta=context(r,str)
    if ((!/^[A-F0-9]{12}$/.test(mac) && !(kind==='agent'&&!mac&&meta.adapterId)) || (!ip && kind==='dhcp')) throw Error('Invalid MAC or IP')
    const adapter=JSON.stringify([mac||meta.adapterId,meta.vrf,meta.vlan])
    const count=(perAdapter.get(adapter)||0)+1
    if(count>128)throw Error('Too many addresses on a single adapter')
    perAdapter.set(adapter,count)
    const seen=r.seen ?? now
    if (!Number.isSafeInteger(seen) || seen>now+15 || seen<0) throw Error('Invalid timestamp')
    if(kind==='agent' && (typeof r.up!=='boolean'||(r.up&&!ip))) throw Error('Invalid adapter state')
    const reading=(v,max=1e15)=>{
      if(v==null||v==='')return null
      if(!['number','string'].includes(typeof v)||!Number.isFinite(Number(v))||Number(v)<0||Number(v)>max)throw Error('Invalid measurement')
      return Number(v)
    }
    const rxBps=reading(r.rxBps),txBps=reading(r.txBps)
    const floor=str(r.floor),x=reading(r.x,100),y=reading(r.y,100)
    return {...meta,floor,x,y,rxBps,txBps,mac,ip,seen,host:kind==='agent'?host:str(r.host),user:kind==='agent'?user:str(r.user),
      link:kind==='agent'?str(r.link):kind==='wifi'?'Wi-Fi':kind==='switch'?'Ethernet':str(r.link),
      location:str(r.location),up:kind!=='agent'||r.up,preferred:kind==='agent'&&r.up&&r.preferred===true}
  })
  const target=kind==='agent'?canonical(str(body.target)):''
  if(rows.filter(r=>r.preferred).length>1) throw Error('Multiple preferred routes')
  const scopes=[]
  if(kind==='dhcp'&&body.scopes!=null){
    if(!Array.isArray(body.scopes)||body.scopes.length>4096)throw Error('Invalid scope statistics')
    for(const {id,used,free,leaseHours} of body.scopes){
      if(!isIPv4(id)||![used,free].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('Invalid scope')
      scopes.push({id,used,free,leaseHours:Number.isFinite(leaseHours)&&leaseHours>0?leaseHours:null})
    }
  }
  const edges=kind==='switch'?body.neighbors??[]:[]
  if(!Array.isArray(edges)||edges.length>4096)throw Error('Invalid adjacency list')
  const neighbors=edges.map(n=>{
    const localPort=str(n.localPort),remote=str(n.remote),remotePort=str(n.remotePort)
    if(!localPort||!remote)throw Error('Missing neighbor identity')
    return {localPort,remote,remotePort}
  })
  return {kind,at:now,neighbors,rows,target,scopes,platform:str(body.platform),agentVersion:kind==='agent'?str(body.agentVersion):''}
}

export function build(sources,now) {
  const segments=new Map()
  for(const s of sources)for(const row of s.rows){
    const segment=JSON.stringify([row.vrf||'',row.vlan||''])
    if(!segments.has(segment))segments.set(segment,new Map())
    const group=segments.get(segment)
    if(!group.has(s))group.set(s,{...s,rows:[]})
    group.get(s).rows.push(row)
  }
  const result=[]
  for(const group of segments.values())for(const row of correlate(group.values(),now))result.push(row)
  return result.sort((a,b)=>Number(b.preferred)-Number(a.preferred)||b.seen-a.seen)
}

function correlate(sources,now){
  const keyOf=r=>r.mac||JSON.stringify([r.host,r.adapterId])
  const leases=[], evidence=new Map(), pairs=new Map()
  for(const s of sources) for(const r of s.rows) {
    if(s.kind==='dhcp') leases.push({...r,source:s.name,stale:now-s.at>ttl.dhcp})
    else if(now-s.at<=ttl[s.kind] && now-r.seen<=ttl[s.kind]){
      if(!evidence.has(keyOf(r))) evidence.set(keyOf(r),[])
      evidence.get(keyOf(r)).push({...r,platform:r.platform||s.platform,kind:s.kind,source:s.name,target:s.target})
    }
  }
  const add=(r,leased)=>{
    const key=JSON.stringify([keyOf(r),r.ip])
    if(!pairs.has(key)) pairs.set(key,{...r,leased})
  }
  leases.forEach(r=>add(r,true))
  for(const group of evidence.values()) for(const r of group)
    if(r.up && r.ip) add(r,false)
  const byIP=new Map()
  const result=Array.from(pairs.values(),r=>{
    const all=evidence.get(keyOf(r))||[]
    const exact=all.filter(e=>e.up&&e.ip===r.ip)
    const down=all.find(e=>!e.up)
    const port=all.find(e=>!e.ip&&e.up)
    const agent=exact.find(e=>e.kind==='agent')
    const network=exact.find(e=>e.kind!=='agent')
    const match=agent||network
    const identities=new Set(exact.map(e=>e.user.toLowerCase()).filter(Boolean))
    const owners=new Set(all.filter(e=>e.kind==='agent').map(e=>e.source||e.host))
    const otherIP=!agent&&all.find(e=>e.kind==='agent'&&e.up&&e.ip!==r.ip&&e.ip.includes(':')===r.ip.includes(':'))
    const state=owners.size>1||match&&otherIP?'Conflict':match?(down||identities.size>1?'Conflict':'Observed'):down?'Disconnected':port?'MAC only':'Unconfirmed'
    const owner=owners.size===1?[...owners][0]:''
    const reports=[...(r.leased?[{kind:'dhcp',source:r.source,seen:r.seen,detail:r.stale?'Old lease snapshot':'Lease recorded'}]:[]),
      ...all.filter(e=>!e.ip||e.ip===r.ip||e.kind==='agent').map(e=>({source:e.source,kind:e.kind,seen:e.seen,exact:!!(e.up&&e.ip===r.ip),
        detail:!e.up?'Adapter down':!e.ip?'MAC only':e.ip+(e.preferred?' preferred':'')+(e.location?' · '+e.location:'')}))]
    const corroborated=new Set(exact.map(e=>e.kind)).size>=2
    const attached=exact.find(e=>e.location||e.ap||e.switchName||e.router)||port
    const metadata=agent||network||down||r
    const platform=attached?.platform||network?.platform||''
    const rate=exact.find(e=>e.kind==='agent'&&e.rxBps!=null&&e.txBps!=null)||exact.find(e=>e.rxBps!=null&&e.txBps!=null)
    const pin=exact.find(e=>e.floor&&e.x!=null&&e.y!=null)
    const row={floor:pin?.floor||'',x:pin?.x??null,y:pin?.y??null,rxBps:rate?.rxBps??null,txBps:rate?.txBps??null,
      vlan:r.vlan||'',vrf:r.vrf||'',family:r.ip.includes(':')?'IPv6':'IPv4',
      path:[attached?.router,attached?.switchName,attached?.ap,attached?.location].filter(Boolean),
      adapterId:metadata.adapterId||'',category:metadata.category||network?.category||r.category||'',
      description:metadata.description||network?.description||'',...vendorHint(platform),corroborated,owner,reports,target:agent?.target||'',ip:r.ip,mac:r.mac,host:agent?.host||r.host||network?.host||down?.host||'',
      user:state==='Observed'?(agent?.user||exact.find(e=>e.user)?.user||''):'',state,leased:r.leased,
      link:match?.link||down?.link||port?.link||'',location:attached?.location||attached?.ap||attached?.switchName||attached?.router||'',
      preferred:!!agent?.preferred && state==='Observed',seen:Math.max(0,...exact.map(e=>e.seen),down?.seen||0,port?.seen||0),
      sources:[...new Set([...(r.leased?[r.stale?'old':'dhcp']:[]),...exact.map(e=>e.kind),...(otherIP?['agent']:[]),...(down?['agent']:[]),...(port?[port.kind]:[])])]}
    if(match){
      if(!byIP.has(r.ip)) byIP.set(r.ip,[])
      byIP.get(r.ip).push(row)
    }
    return row
  })
  for(const rows of byIP.values()) if(rows.length>1) for(const r of rows) Object.assign(r,{state:'Conflict',user:'',preferred:false})
  for(const r of result){
    r.deviceType=classify(r)
    r.confidence=r.state==='Conflict'?'Disputed':r.state!=='Observed'?'Unverified':r.corroborated?'Corroborated':'Single feed'
    r.reason=r.state==='Conflict'?'Reports disagree about IP, adapter state, device or identity. User and route attribution withheld.':
      r.preferred?'Windows selected this source IP'+(r.target?' for '+r.target:' for the monitored destination')+'.':
      r.state==='Disconnected'?'The endpoint reported this adapter down. Its lease can remain valid.':
      r.state==='MAC only'?'The network saw this MAC address without confirming the IP.':
      r.state==='Unconfirmed'?'No recent evidence confirms this IP and MAC together.':
      r.sources.includes('agent')?'Windows reported the IP on an active adapter.':'A network feed reported this IP and MAC together.'
  }
  return result
}


export function handoff(before,after){
  if(!before||after.kind!=='agent'||after.at-before.at>ttl.agent||before.target!==after.target)return null
  const from=before.rows.find(r=>r.preferred), to=after.rows.find(r=>r.preferred)
  if(!from||!to||(from.adapterId||from.mac)===(to.adapterId||to.mac))return null
  const point=r=>({link:r.link,ip:r.ip,mac:r.mac})
  return {at:after.at,from:point(from),to:point(to),target:after.target}
}
