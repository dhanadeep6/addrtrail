// Pure functions shared by the dashboard, local reports and tests.
export const networkKey=r=>JSON.stringify([r.site,r.vrf||'',r.vlan||''])
export const deviceKey=r=>r.owner?JSON.stringify([r.site,'agent',r.owner]):JSON.stringify([networkKey(r),'adapter',r.mac||r.adapterId])
export const rowId=r=>JSON.stringify([networkKey(r),r.mac||[r.owner,r.adapterId],r.ip])

export function group(rows,key){
  const result=new Map()
  for(const r of rows){
    const id=key(r)
    if(!result.has(id))result.set(id,[])
    result.get(id).push(r)
  }
  return result
}

export function coverage(rows){
  const total=rows.length
  const observed=rows.filter(r=>r.state==='Observed').length
  const conflicts=rows.filter(r=>r.state==='Conflict').length
  const strong=rows.filter(r=>r.confidence==='Corroborated'&&r.state==='Observed').length
  return {total,observed,conflicts,strong,percent:total?Math.round(100*observed/total):null}
}

export function health(data){
  const facts=coverage(data.rows)
  const fresh=data.health.filter(s=>s.healthy).length
  const samples=[
    ['Fresh collectors',fresh,data.health.length],
    ['Confirmed address records',facts.observed,data.rows.length],
    ['Records without conflicts',facts.total-facts.conflicts,facts.total],
    ['Fresh pools below 90%',data.scopes.filter(s=>s.fresh&&s.used+s.free>0&&s.used/(s.used+s.free)<.9).length,data.scopes.length]
  ].filter(([,n,d])=>d>0)
  return {samples,score:samples.length?Math.round(100*samples.reduce((sum,[,n,d])=>sum+n/d,0)/samples.length):null}
}

export function compare(a,b){
  const left=new Map(a.rows.map(r=>[rowId(r),r]))
  const changes=[]
  for(const r of b.rows){
    const id=rowId(r),old=left.get(id)
    left.delete(id)
    const fields=old?['state','confidence','user','preferred','owner','location','link','host','path','sources'].filter(f=>JSON.stringify(old[f])!==JSON.stringify(r[f])):['Added']
    if(fields.length)changes.push({before:old,after:r,fields})
  }
  for(const r of left.values())changes.push({before:r,fields:['Removed']})
  return changes
}

export function timeline(data){
  const events=data.events.map(r=>({at:r.at,site:r.site,owner:r.owner,device:deviceKey(r),name:r.owner||r.host||r.mac,kind:r.state,detail:[r.ip,r.link,r.location,r.preferred?'Preferred':''].filter(Boolean).join(' · ')}))
  for(const [list,move] of [[data.transitions,true],[data.activity||[],false]])for(const r of list){
    const site=r.site||'Default'
    events.push({site,owner:r.owner,name:r.owner,device:deviceKey({...r,site}),at:r.at,kind:move?'Route change':r.kind,
      detail:move?[r.from.link,r.from.ip,'→',r.to.link,r.to.ip].join(' '):r.from+' → '+r.to})
  }
  return events.sort((a,b)=>b.at-a.at)
}

export function traffic(rows){
  const unique=new Map()
  for(const r of rows){
    if(r.state!=='Observed'||!Number.isFinite(r.rxBps)||!Number.isFinite(r.txBps))continue
    const id=JSON.stringify([deviceKey(r),r.adapterId||r.mac])
    const last=unique.get(id)
    if(!last||r.preferred||!last.preferred&&r.seen>last.seen)unique.set(id,r)
  }
  return [...unique.values()].sort((a,b)=>b.rxBps+b.txBps-a.rxBps-a.txBps)
}

export function dependencies(rows){
  const items=new Map()
  for(const r of rows){
    if(r.state!=='Observed')continue
    const path=[]
    for(const node of r.path||[]){
      path.push(node)
      const key=JSON.stringify([networkKey(r),path])
      if(!items.has(key))items.set(key,{key,site:r.site,path:[...path],rows:[]})
      items.get(key).rows.push(r)
    }
  }
  return [...items.values()].sort((a,b)=>b.rows.length-a.rows.length)
}

export function scenario(data,keys){
  const impacted=new Map()
  for(const node of dependencies(data.rows))if(keys.includes(node.key)){
    for(const row of node.rows)impacted.set(rowId(row),row)
  }
  const remaining=new Set(data.rows.filter(r=>r.state==='Observed'&&r.path?.length&&!impacted.has(rowId(r))).map(deviceKey))
  const devices=new Set([...impacted.values()].map(deviceKey))
  return {rows:[...impacted.values()],devices:devices.size,alternate:[...devices].filter(d=>remaining.has(d)).length}
}

export function leaseAdvice(scope){
  if(!scope.fresh||!scope.leaseHours||!scope.samples||scope.samples<6)return 'Collect duration and at least six stable usage samples'
  if(scope.free===0)return 'Pool full. Verify capacity and exclusions before changing duration.'
  if(scope.used/(scope.used+scope.free)<.85)return 'Keep current duration and monitor peaks'
  if(scope.fit<.7||scope.rate<=0)return 'Review recurring peaks and unused reservations'
  if(scope.leaseHours<=4)return 'Review pool capacity. Current lease is already short.'
  return 'Pilot '+Math.max(4,Math.floor(scope.leaseHours/2))+' h on a transient client pool only. Check renewal load.'
}

export function findings(data){
  const result=[]
  const late=data.health.filter(s=>!s.healthy).length
  const conflicts=data.rows.filter(r=>r.state==='Conflict').length
  const down=data.rows.filter(r=>r.state==='Disconnected'&&r.leased).length
  const pressure=data.scopes.filter(s=>s.fresh&&s.hours!=null&&s.hours<=24).length
  const repeats=[...group(data.transitions,r=>JSON.stringify([r.site,r.owner,r.target])).values()]
    .filter(moves=>moves.filter(m=>data.time-m.at<=600&&data.time>=m.at).length>=3).length
  const add=(code,count,title,action)=>{if(count)result.push({code,count,title,action})}
  add('stale',late,'Late collectors','Check collector connectivity before interpreting missing sessions.')
  add('conflict',conflicts,'Conflicting address records','Compare the agent, network timestamp, VLAN and VRF before attributing an IP.')
  add('change',data.scopes.filter(s=>s.fresh&&s.anomaly).length,'Unusual DHCP usage changes','Compare recent joins and releases against scheduled maintenance and DHCP server counters.')
  add('pressure',pressure,'Scopes at risk within a day','Check the usage trend and pool exclusions with the DHCP server.')
  add('flap',repeats,'Devices with frequent handoffs','Review the last ten minutes for repeated route changes and inspect the dock or wireless link.')
  add('retained',down,'Disconnected adapters with leases','The interface went down while DHCP retained its lease. Check the preferred route and allow normal expiry.')
  return result
}

// An allowlist avoids exporting arbitrary host, location, source and user strings.
export function privateCase(data){
  const ids=new Map()
  const events=timeline(data).map(event=>{
    if(!ids.has(event.device))ids.set(event.device,ids.size+1)
    const allowed=['Observed','Unconfirmed','Conflict','MAC only','Disconnected','Removed','Route change','Wi-Fi MAC changed','USB adapter moved']
    return {device:ids.get(event.device),minutesAgo:Math.max(0,Math.floor((data.time-event.at)/60)),kind:allowed.includes(event.kind)?event.kind:'Other'}
  })
  return {format:'leasewatch-case-1',coverage:coverage(data.rows),score:health(data).score,findings:findings(data).map(({code,count})=>({code,count})),events}
}

export function metricText(data){
  const stats=coverage(data.rows)
  return Object.entries({leasewatch_address_records:stats.total,leasewatch_observed:stats.observed,leasewatch_conflicts:stats.conflicts,
    leasewatch_corroborated:stats.strong,leasewatch_late_collectors:data.health.filter(s=>!s.healthy).length,
    leasewatch_scopes_at_risk:data.scopes.filter(s=>s.fresh&&s.hours!=null&&s.hours<=24).length})
    .map(([name,count])=>'# TYPE '+name+' gauge\n'+name+' '+count+'\n').join('')
}

// Compare enrolled identities only. A shared hostname, port or MAC is insufficient.
export function verifyHandoffs(before,after){
  if(!(before.time<after.time))throw Error('Choose two different samples in chronological order.')
  const old=group(before.rows.filter(r=>r.owner&&r.preferred&&r.state==='Observed'),deviceKey)
  const current=group(after.rows.filter(r=>r.owner),deviceKey)
  const results=[]
  for(const [key,prior] of old){
    if(prior.length!==1||!/^wi[- ]?fi$|^wireless$/i.test(prior[0].link))continue
    const wifi=prior[0],rows=current.get(key)||[]
    const preferred=rows.filter(r=>r.preferred&&r.state==='Observed')
    const wired=preferred.length===1?preferred[0]:null
    const previous=rows.find(r=>rowId(r)===rowId(wifi))
    if(wired&&rowId(wired)===rowId(wifi))continue
    const route=!!(wired&&wifi.target&&wifi.target===wired.target&&wifi.mac&&wired.mac&&wifi.mac!==wired.mac&&
      /^ethernet$|^wired$/i.test(wired.link)&&wifi.sources.includes('agent')&&wired.sources.includes('agent'))
    const paired=(row,kind)=>!!row?.reports?.some(e=>e.kind===kind&&e.exact===true)
    const checks={
      route,
      controller:paired(wifi,'wifi'),
      switchPort:paired(wired,'switch'),
      lease:!!previous?.sources.includes('dhcp')&&!!previous.leased,
      disconnected:previous?.state==='Disconnected'&&!previous.user&&!previous.preferred&&previous.sources.includes('agent')
    }
    const verdict=previous?.state==='Conflict'?'Conflicting evidence':!route?'Route unverified':
      previous?.state==='Observed'?'Both links observed':Object.values(checks).every(Boolean)?'Handoff corroborated':'Route changed'
    results.push({wifi,wired,previous,checks,verdict})
  }
  return results
}

export function handoffSummary(results,demo){
  const count=check=>results.filter(check).length
  return {format:'addrtrail-handoffs-1',demo:!!demo,candidates:results.length,
    routes:count(r=>r.checks.route),corroborated:count(r=>r.verdict==='Handoff corroborated'),
    disputed:count(r=>r.verdict==='Conflicting evidence'),bothObserved:count(r=>r.verdict==='Both links observed'),
    retainedDown:count(r=>r.checks.lease&&r.checks.disconnected),
    wirelessEvidence:count(r=>r.checks.controller),wiredEvidence:count(r=>r.checks.switchPort)}
}
