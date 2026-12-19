import {isIP} from 'node:net'

export function canonical(ip){
  if(!ip)return ''
  if(!isIP(ip)||ip.includes('%'))throw Error('Invalid unscoped IP')
  return isIP(ip)===6?new URL('http://['+ip+']/').hostname.slice(1,-1):ip
}

export function context(r,str){
  const vlan=r.vlan==null?'':String(r.vlan).trim()
  if(vlan&&(!/^[1-9]\d{0,3}$/.test(vlan)||Number(vlan)>4094))throw Error('Invalid VLAN')
  return {vlan,vrf:str(r.vrf),router:str(r.router),switchName:str(r.switchName),ap:str(r.ap),
    description:str(r.description),adapterId:str(r.adapterId),category:str(r.category),platform:str(r.platform)}
}

const vendors=[
  [/meraki/i,'Cisco Meraki','Meraki client profile'],
  [/cisco|nx-os|ios xe/i,'Cisco','BRIDGE-MIB or controller export'],
  [/aruba|aos-cx/i,'Aruba','Controller export or BRIDGE-MIB'],
  [/juniper|junos/i,'Juniper','BRIDGE-MIB or JSON export'],
  [/fortinet|fortigate|fortiswitch/i,'Fortinet','JSON export'],
  [/unifi|ubiquiti/i,'Ubiquiti','Wireless client export'],
  [/ruckus/i,'Ruckus','Wireless client export'],
  [/huawei|cloudengine/i,'Huawei','BRIDGE-MIB or JSON export'],
  [/dell networking|powerconnect/i,'Dell','BRIDGE-MIB'],
  [/extreme networks|extremexos/i,'Extreme','BRIDGE-MIB']
]
export function vendorHint(text){
  const match=vendors.find(([pattern])=>pattern.test(text))
  return match?{vendor:match[1],suggestion:match[2]}:{vendor:'Unknown',suggestion:'Map a trusted CSV or JSON feed'}
}

export function classify(row){
  const label=row.category||''
  if(['Printer','IoT','Virtual','VPN','USB Ethernet','Workstation','Server'].includes(label))return label
  const info=[row.host,row.description,row.link].join(' ')
  if(/\b(printer|laserjet|officejet|printserver|xerox|mfp)\b/i.test(info))return 'Possible printer'
  if(/\b(camera|sensor|thermostat|doorbell|iot|ipcam)\b/i.test(info))return 'Possible IoT'
  if(/vmware|hyper-v|virtualbox|virtual ethernet|vethernet|virtio/i.test(info))return 'Virtual adapter'
  if(/wireguard|openvpn|anyconnect|globalprotect|\bvpn\b/i.test(info))return 'Possible VPN'
  if(/\b(usb|dock|thunderbolt)\b/i.test(info))return 'Possible USB Ethernet'
  return row.owner?'Managed device':'Unknown'
}

export function forecast(points,current){
  if(!current.fresh)return {outlook:'Stale'}
  if(!current.free&&!current.used)return {outlook:'Unknown'}
  if(current.free===0&&current.used>0)return {outlook:'Full',hours:0}
  const samples=[]
  for(const p of points){
    if(p.used+p.free!==current.used+current.free){samples.length=0;continue}
    if(samples.length&&p.at-samples.at(-1).at>1800)samples.length=0
    samples.push(p)
  }
  if(samples.length<6||samples.at(-1).at-samples[0].at<1800)return {outlook:'Learning'}
  const xs=samples.map(p=>(p.at-samples[0].at)/3600)
  const avg=values=>values.reduce((a,b)=>a+b,0)/values.length
  const x=avg(xs),y=avg(samples.map(p=>p.used))
  const rate=samples.reduce((sum,p,i)=>sum+(xs[i]-x)*(p.used-y),0)/xs.reduce((sum,t)=>sum+(t-x)**2,0)
  const variance=samples.reduce((sum,p)=>sum+(p.used-y)**2,0)
  const error=samples.reduce((sum,p,i)=>sum+(p.used-y-rate*(xs[i]-x))**2,0)
  const fit=variance?1-error/variance:0
  const stats={rate:Number(rate.toFixed(2)),samples:samples.length,fit:Number(fit.toFixed(2))}
  if(rate<=0)return {...stats,outlook:'No growth'}
  if(fit<0.7)return {...stats,outlook:'Variable'}
  const hours=Number((current.free/rate).toFixed(6))
  return {...stats,outlook:hours>168?'Over 7 days':hours<1?'Under 1 hour':Math.ceil(hours)+(Math.ceil(hours)===1?' hour':' hours'),hours:Math.ceil(hours)}
}

export function changesInUsage(points,scope){
  if(!scope.fresh||points.length<12)return {}
  const total=scope.used+scope.free
  const rates=[]
  for(let i=points.length-1;i>0;i--){
    const current=points[i],previous=points[i-1],dt=current.at-previous.at
    if(dt<60||dt>900||previous.used+previous.free!==total||current.used+current.free!==total)break
    rates.push((current.used-previous.used)*60/dt)
  }
  if(rates.length<11)return {}
  const latest=rates.shift()
  const median=values=>{
    values.sort((a,b)=>a-b)
    const i=Math.floor(values.length/2)
    return (values[i]+values[values.length-1-i])/2
  }
  const typical=median(rates)
  const mad=median(rates.map(n=>Math.abs(n-typical)))
  const unusual=Math.abs(latest-typical)>=Math.max(3,total*0.01,6*mad)
  return {typicalPerMinute:typical,lastPerMinute:latest,anomaly:unusual?(latest>typical?'Above trend':'Below trend'):''}
}

export function trends(db){
  db.exec('CREATE TABLE IF NOT EXISTS usage(site TEXT,source TEXT,scope TEXT,at INTEGER,used INTEGER,free INTEGER,PRIMARY KEY(site,source,scope,at))')
  const record=db.prepare('INSERT OR REPLACE INTO usage VALUES (?,?,?,?,?,?)')
  const history=db.prepare('SELECT at,used,free FROM usage WHERE site=? AND source=? AND scope=? AND at BETWEEN ? AND ? ORDER BY at')
  const cleanup=db.prepare('DELETE FROM usage WHERE at<?')
  return {
    save(site,name,snapshot){
      if(!snapshot.scopes?.length)return
      for(const s of snapshot.scopes)record.run(site,name,s.id,Math.floor(snapshot.at/60)*60,s.used,s.free)
      cleanup.run(snapshot.at-86400)
    },
    predict(scope,time){
      const points=history.all(scope.site,scope.source,scope.id,time-21600,time)
      return {...forecast(points,scope),...changesInUsage(points,scope)}
    }
  }
}

export function changes(db){
  db.exec('CREATE TABLE IF NOT EXISTS bindings(site TEXT,kind TEXT,id TEXT,value TEXT,owner TEXT,at INTEGER,PRIMARY KEY(site,kind,id)); CREATE INDEX IF NOT EXISTS bindingTime ON bindings(at); CREATE TABLE IF NOT EXISTS changes(at INTEGER,payload TEXT)')
  const prev=db.prepare('SELECT * FROM bindings WHERE site=? AND kind=? AND id=?')
  const update=db.prepare('INSERT OR REPLACE INTO bindings VALUES(?,?,?,?,?,?)')
  const save=db.prepare('INSERT INTO changes VALUES(?,?)')
  const prune=db.prepare('DELETE FROM changes WHERE rowid <= (SELECT max(rowid) FROM changes)-10000')
  const recent=db.prepare('SELECT payload FROM changes WHERE at<=? ORDER BY rowid DESC LIMIT 500')
  return {
    track(site,owner,snapshot){
      if(snapshot.kind!=='agent')return
      const at=snapshot.at
      let added=false
      function bind(kind,id,value){
        const prior=prev.get(site,kind,id)
        if(prior&&prior.value!==value){
          save.run(at,JSON.stringify({at,site,owner,kind,from:prior.value,to:value,previous:prior.at}))
          added=true
        }
        update.run(site,kind,id,value,owner,at)
      }
      for(const r of snapshot.rows){
        if(!r.up||!r.mac||at-r.seen>90)continue
        if(r.category==='USB Ethernet')bind('USB adapter moved',r.mac,owner)
        if(r.adapterId&&r.link==='Wi-Fi')bind('Wi-Fi MAC changed',JSON.stringify([owner,r.adapterId]),r.mac)
      }
      if(added)prune.run()
      db.prepare('DELETE FROM bindings WHERE at<?').run(at-30*86400)
    },
    list(at){return recent.all(at).map(r=>JSON.parse(r.payload))}
  }
}
