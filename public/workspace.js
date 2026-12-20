import {verifyHandoffs,handoffSummary,health,coverage,group,deviceKey,networkKey,timeline,scenario,dependencies,traffic,findings,compare,privateCase,leaseAdvice} from './ops.js'

const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const date=t=>new Date(t*1000).toLocaleString()
const clock=t=>new Date((t-new Date(t*1000).getTimezoneOffset()*60)*1000).toISOString().slice(0,19)
const network=r=>[r.site,r.vrf&&'VRF '+r.vrf,r.vlan&&'VLAN '+r.vlan].filter(Boolean).join(' / ')
const who=r=>r.owner||r.host||r.mac||'Unknown'
const rate=n=>(n/1e6).toLocaleString(undefined,{maximumFractionDigits:3})+' Mbps'
const option=(text,n)=>'<option value="'+n+'">'+esc(text)+'</option>'
const empty=text=>'<p class="blank">'+esc(text)+'</p>'
const card=(title,text)=>'<div class="stat"><small>'+esc(title)+'</small><b>'+esc(text)+'</b></div>'
const heading=(title,caption)=>'<h2>'+esc(title)+'</h2><p>'+esc(caption)+'</p>'
const line=(a,b)=>'<div class="entry"><b>'+esc(a)+'</b><div>'+esc(b)+'</div></div>'
function table(headers,rows){
  if(!rows.length)return empty('No matching records in this snapshot.')
  return '<div class="sheet"><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+
    rows.slice(0,500).map(row=>'<tr>'+row.map(v=>'<td>'+esc(v??'—')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'+
    (rows.length>500?'<small>Showing the first 500 of '+rows.length+' rows.</small>':'')
}
function download(value,name){
  const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}))
  const a=document.createElement('a')
  a.href=url
  a.download=name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),2000)
}

export function openWorkspace(dialog,source,load,site){
  const select=list=>(list||[]).filter(r=>!site||site===(r.site||'Default'))
  const data={...source}
  for(const field of ['rows','events','transitions','activity','health','scopes','cases','deviations'])data[field]=select(data[field])
  const {rows,scopes}=data
  const events=timeline(data)
  const devices=group(rows,deviceKey)
  const q=s=>dialog.querySelector(s)
  const sections=['Overview','Compare','Device passports','Incident timeline','Digital twin','Floor plan','Traffic','Lease planning','Private export','Plugin catalog','IP investigation','Operational checks','LLDP neighbors']
  dialog.innerHTML='<div class="studioHead"><div><strong>Network operations</strong><small></small></div><button id="exitStudio">Close</button></div>'+
    '<div class="studioBody"><aside>'+sections.map((s,i)=>'<button data-page="'+i+'">'+s+'</button>').join('')+'</aside><div class="pane"></div></div>'
  q('.studioHead small').textContent=(site||'All sites')+' · '+(data.demo?'Demo · ':'')+'Snapshot '+date(data.time)
  const pane=q('.pane')
  const version=()=>q('aside .chosen')?.dataset.page
  let background=''
  function clean(){if(background)URL.revokeObjectURL(background);background=''}
  dialog.onclose=()=>{clean();dialog.replaceChildren()}
  q('#exitStudio').onclick=()=>dialog.close()
  function open(n){
    clean()
    for(const button of dialog.querySelectorAll('aside button'))button.classList.toggle('chosen',button.dataset.page===String(n))
    pane.scrollTop=0
    ;[overview,diff,passport,incidents,twin,floor,bandwidth,leases,privacy,plugins,trace,controls,neighbors][n]()
  }
  q('aside').onclick=e=>{if(e.target.dataset.page)open(Number(e.target.dataset.page))}
  function trace(){
    pane.innerHTML=heading('IP investigation','Find the latest sample in the 90 seconds before your selected time. Check the actual observation time and segment before attributing an address.')+
      '<form class="bar" id="traceForm"><label>IP address <input required id="address" value="'+esc(rows[0]?.ip)+'"></label><label>Local time <input required type="datetime-local" step="1" id="asOf" value="'+clock(data.time)+'"></label><button class="primary">Find evidence</button></form><div id="proof"></div>'
    q('#traceForm').onsubmit=async e=>{
      e.preventDefault()
      const target=q('#proof'),params=new URLSearchParams({ip:q('#address').value.trim(),at:Math.floor(new Date(q('#asOf').value)/1000)})
      if(site)params.set('site',site)
      const button=e.target.querySelector('button')
      button.disabled=true
      target.textContent='Checking archive…'
      try{
        const result=await load('/api/trace?'+params)
        if(result.gap){target.innerHTML=empty('Evidence gap. No recent sample was saved for this time.');return}
        target.innerHTML=line('Sample time',date(result.sampled)+' · '+(result.at-result.sampled)+' seconds before request')+
          (result.rows.length?result.rows.map(r=>'<h3>'+esc(network(r)+' · '+r.ip+' · '+who(r))+'</h3>'+
          line(r.state+' · '+r.confidence,r.reason)+line('Reported user',r.user||'Unavailable')+
          line('Directory reference',r.directoryId||'No match recorded')+
          table(['Source','Time','Evidence'],r.reports.map(v=>[v.source,date(v.seen),v.detail]))).join(''):empty('No matching address in this sample.'))
      }catch{target.textContent='Lookup failed. Check the address, time and server connection.'}
      finally{button.disabled=false}
    }
  }
  function neighbors(){
    const links=data.health.flatMap(feed=>(feed.neighbors||[]).map(n=>({...n,feed})))
    pane.innerHTML=heading('LLDP neighbors','Fresh advertisements from managed switches. Local numbers are LLDP port indices. A reported neighbor does not establish the traffic path.')+
      '<div class="bar"><input id="peerFilter" placeholder="Filter switch, site or port" aria-label="Filter links"></div><div id="peerResults"></div>'
    const draw=()=>{
      const term=q('#peerFilter').value.toLowerCase()
      const records=links.map(n=>[n.feed.site,n.feed.name,n.localPort,n.remote,n.remotePort,date(n.feed.at)])
      q('#peerResults').innerHTML=table(['Site','Switch source','Local index','Neighbor','Peer port','Received'],records.filter(r=>r.join(' ').toLowerCase().includes(term)))
    }
    q('#peerFilter').oninput=draw
    draw()
  }
  function controls(){
    pane.innerHTML=heading('Operational checks','First evidence is saved when a condition appears. Cleared conditions remain in the log. Times refer to server detection.')+
      (data.replay?empty('Return to live mode to check the current policy and log.'):
      (data.database?line('PostgreSQL','Endpoint '+data.database.endpoint+' · '+data.database.failovers+' route changes since startup'):'')+
      line('Retention',data.retentionDays?data.retentionDays+' days maximum for stored samples and events':'Count limits apply. No time limit configured for all records.')+
      '<h3>Collector configuration drift</h3>'+
      (!data.baseline?empty('Create a reviewed source baseline with npm run baseline and configure baselineFile.'):
      data.deviations.length?table(['Source','Site','Change','Fields'],data.deviations.map(d=>[d.name,d.site,d.change,d.fields.join(', ')])):empty('No differences against the source baseline.'))+
      '<h3>Captured incidents</h3>'+table(['First detected','Site','Condition','Subject','Evidence','Reference'],data.cases.map(c=>[date(c.at),c.site,c.kind,c.subject,c.evidence.join(' / '),c.reference])))
  }
  function overview(){
    const h=health(data),stats=coverage(rows),issues=findings(data)
    const areas=Array.from(group(rows,networkKey).values()).map(items=>({label:network(items[0]),...coverage(items)})).sort((a,b)=>a.percent-b.percent)
    pane.innerHTML=heading('Evidence and network health','This snapshot stays fixed while you investigate. Reopen Operations to refresh.')+
      '<div class="stats">'+card('Health score',h.score==null?'—':h.score+' / 100')+card('Devices',devices.size)+card('Corroborated IPs',stats.strong)+card('One source type',stats.observed-stats.strong)+'</div>'+
      '<details><summary>How the score is calculated</summary><p>Equal average of the available ratios. This measures monitoring coverage and pool pressure, not uptime.</p>'+h.samples.map(([s,n,d])=>line(s,n+' / '+d)).join('')+'</details>'+
      '<h3>Findings</h3>'+(issues.map(f=>line(f.count+' · '+f.title,f.action)).join('')||empty('No rules triggered. Check that collectors are reporting.'))+
      '<h3>Evidence coverage by segment</h3>'+areas.map(a=>'<div class="meter"><b>'+esc(a.label)+'</b><progress value="'+a.percent+'" max="100"></progress><span>'+a.percent+'% observed · '+a.strong+' corroborated · '+a.conflicts+' conflicts</span></div>').join('')+
      '<p>Observed records divided by all known address records in that segment. Unknown devices outside the feeds are excluded.</p>'
  }
  function diff(){
    const prior=data.demo?Math.max(source.range.oldest,(source.transitions[0]?.at||data.time)-120):Math.max(source.range.oldest||0,data.time-600)
    pane.innerHTML=heading('Compare snapshots','Compare two archived times, or leave the second time blank to use the snapshot shown above.')+
      '<div class="bar"><label>From <input id="fromTime" type="datetime-local" step="1" value="'+clock(prior)+'"></label><label>To <input id="toTime" type="datetime-local" step="1"></label><button class="primary" id="compareFrames">Show differences</button></div><div id="delta"></div>'
    const output=q('#delta')
    const read=async t=>{
      const at=Math.floor(Date.parse(t)/1000)
      if(!Number.isFinite(at))throw Error('Choose a valid time.')
      const result=await load('/api/replay?at='+at)
      return {time:result.time,rows:select(result.rows)}
    }
    q('#compareFrames').onclick=async e=>{
      e.target.disabled=true
      output.textContent='Reading snapshots…'
      try{
        const a=await read(q('#fromTime').value),b=q('#toTime').value?await read(q('#toTime').value):data
        if(b.time<=a.time)throw Error('Choose two different samples in chronological order.')
        const changes=compare(a,b),checks=verifyHandoffs(a,b)
        const panel=checks.length?heading('Wi-Fi to Ethernet verification','These checks compare the same enrolled device and route destination. A controller or switch must confirm the IP and MAC together.')+
          table(['Device','Before','Preferred now','Original Wi-Fi','Fresh lease','Controller','Switch','Result'],checks.map(c=>[
            network(c.wifi)+' / '+who(c.wifi),c.wifi.ip,c.wired?.ip,c.previous?.state||'Missing',c.checks.lease?'Yes':'Unknown',
            c.checks.controller?'IP confirmed':'Unconfirmed',c.checks.switchPort?'IP confirmed':'Unconfirmed',c.verdict]))+
          '<button id="saveHandoff">Save counts only</button>':''
        const status=r=>r?[r.state,r.user,r.link,r.location,r.confidence,r.preferred?'Preferred':''].filter(Boolean).join(' · '):'Absent'
        output.innerHTML=panel+heading(changes.length+' changed records',date(a.time)+' → '+date(b.time))+
          table(['Segment','Address','Before','After','Changed fields'],changes.map(c=>[network(c.after||c.before),(c.after||c.before).ip,status(c.before),status(c.after),c.fields.join(', ')]))
        if(checks.length)output.querySelector('#saveHandoff').onclick=()=>download(handoffSummary(checks,data.demo),'addrtrail-handoffs.json')
      }catch(err){output.textContent=err.message}
      finally{e.target.disabled=false}
    }
  }
  function passport(){
    const ids=Array.from(devices.keys())
    pane.innerHTML=heading('Device passports','Agent identity groups interfaces at one site. Unmanaged addresses stay grouped by segment and MAC.')+
      '<div class="bar"><input type="search" id="matchDevice" placeholder="Filter by name, user, MAC or IP" aria-label="Filter devices"><select id="identity" aria-label="Device"></select></div><div id="record"></div>'
    const pick=q('#identity'),output=q('#record')
    const render=()=>{
      if(pick.value===''){output.innerHTML=empty('No device found.');return}
      const key=ids[Number(pick.value)],list=devices.get(key)
      output.innerHTML=heading(who(list[0]),list[0].owner?'Enrolled Windows agent':'Unmanaged adapter')+
        table(['Segment','IP','Adapter','User','Status','Path'],list.map(r=>[network(r),r.ip,r.link,r.user,r.state,(r.path||[]).join(' → ')]))+
        '<h3>Evidence</h3>'+list.map(r=>line(r.ip,r.reason+' '+r.reports.map(e=>e.source+' ('+date(e.seen)+')').join(', '))).join('')+
        '<h3>Recent activity</h3>'+eventTable(events.filter(e=>e.device===key))
    }
    const filter=()=>{
      const query=q('#matchDevice').value.toLowerCase()
      pick.innerHTML=ids.map((key,i)=>{
        const items=devices.get(key)
        if(!items.some(r=>[r.owner,r.host,r.ip,r.mac,r.user].join(' ').toLowerCase().includes(query)))return ''
        return option(who(items[0])+' · '+items[0].ip+' · '+network(items[0]),i)
      }).join('')
      render()
    }
    pick.onchange=render;q('#matchDevice').oninput=filter;filter()
  }
  const eventTable=list=>table(['Reported','Site','Device','Event','Detail'],list.map(e=>[date(e.at),e.site,e.name,e.kind,e.detail]))
  function incidents(){
    pane.innerHTML=heading('Incident timeline','Newest first. Combines up to 500 recent events from each of address history, handoffs and adapter changes.')+
      '<div class="bar"><input id="searchEvents" type="search" aria-label="Filter timeline" placeholder="Device, address or event"><label><input id="alertsOnly" type="checkbox"> Changes and exceptions</label></div><div id="eventList"></div>'
    const draw=()=>{q('#eventList').innerHTML=eventTable(events.filter(e=>(!q('#alertsOnly').checked||e.kind!=='Observed')&&[e.name,e.kind,e.detail,e.site].join(' ').toLowerCase().includes(q('#searchEvents').value.toLowerCase())))}
    q('#searchEvents').oninput=q('#alertsOnly').onchange=draw;draw()
  }
  function twin(){
    const list=dependencies(rows)
    pane.innerHTML=heading('Digital twin','Simulate loss of one or more reported paths. This read-only model cannot guarantee routing, failover or physical connectivity.')+
      '<div class="choices">'+list.map((node,i)=>'<label><input type="checkbox" value="'+i+'"> '+esc(network(node.rows[0])+' · '+node.path.join(' → '))+' <b>'+node.rows.length+'</b></label>').join('')+'</div><div id="impactPreview"></div>'
    const run=()=>{
      const selected=Array.from(pane.querySelectorAll('input:checked'),e=>list[e.value].key)
      const result=scenario(data,selected)
      q('#impactPreview').innerHTML='<div class="stats">'+card('Affected addresses',result.rows.length)+card('Affected devices',result.devices)+card('Other paths observed',result.alternate)+card('No other path known',result.devices-result.alternate)+'</div>'+
        card('Reported users',new Set(result.rows.map(r=>r.user?.toLowerCase()).filter(Boolean)).size)+table(['Device','Reported user','IP','Link','Location'],result.rows.map(r=>[who(r),r.user,r.ip,r.link,r.location]))
    }
    if(!list.length){q('#impactPreview').innerHTML=empty('Supply location or path metadata to model dependencies.');return}
    q('.choices').onchange=run
    q('.choices input').checked=true;run()
  }
  function floor(){
    const floors=Array.from(group(rows.filter(r=>r.floor&&r.x!=null&&r.y!=null),r=>JSON.stringify([r.site,r.floor])).values())
    pane.innerHTML=heading('Floor plan','Pins mark reported attachment points. They do not locate people. An optional floor image stays in this browser.')+
      '<div class="bar"><select aria-label="Floor" id="chooseFloor">'+floors.map((list,i)=>option(list[0].site+' · '+list[0].floor,i)).join('')+'</select><label>Local background <input type="file" id="plan" accept="image/png,image/jpeg"></label></div><div id="planView"></div><div id="pinList"></div>'
    if(!floors.length){q('#planView').innerHTML=empty('Map floor, x and y percentages in the network feed to place pins.');return}
    const draw=()=>{
      const pins=Array.from(group(floors[q('#chooseFloor').value],r=>JSON.stringify([r.x,r.y])).values())
      const svg='<svg viewBox="0 0 800 400" role="group" aria-label="Attachment points">'+
        '<defs><pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0 H0 V40" stroke="#cadce1" fill="none"/></pattern></defs><rect width="800" height="400" fill="url(#grid)"/>'+
        (background?'<image width="800" height="400" preserveAspectRatio="none"/>':data.demo?'<path d="M10 10H790V390H10Z M10 175H210 M270 175H535 M590 175H790 M300 10V175 M550 230V390 M10 230H165 M225 230H650 M715 230H790" fill="none" stroke="#93aeb7" stroke-width="6"/>':'')+
        pins.map(([r],i)=>'<g role="button" tabindex="0" aria-label="Point '+(i+1)+'" data-pin="'+i+'" transform="translate('+Math.max(17,Math.min(783,r.x*8))+' '+Math.max(17,Math.min(383,r.y*4))+')"><circle r="16"/><text text-anchor="middle" dy="5">'+(i+1)+'</text></g>').join('')+'</svg>'
      const map=q('#planView');map.innerHTML=svg
      if(background.startsWith('blob:'))map.querySelector('image').href.baseVal=background
      const show=i=>{q('#pinList').innerHTML=table(['Point','Device','IP','Attachment','Status'],pins[i].map(r=>[Number(i)+1,who(r),r.ip,r.path.join(' → '),r.state]))}
      map.onclick=map.onkeydown=e=>{
        const pin=e.target.closest('[data-pin]')
        if(pin&&(!e.key||e.key==='Enter'||e.key===' '))show(pin.dataset.pin)
      }
      show(0)
    }
    q('#chooseFloor').onchange=()=>{clean();q('#plan').value='';draw()}
    q('#plan').onchange=e=>{
      clean()
      const file=e.target.files[0]
      if(file&&['image/png','image/jpeg'].includes(file.type))background=URL.createObjectURL(file)
      draw()
    }
    draw()
  }
  function bandwidth(){
    const adapters=traffic(rows)
    pane.innerHTML=heading('Interface traffic','Reported bits per second. Each interface appears once across its IPs. VPN and physical traffic can overlap. Shared-device traffic cannot establish individual usage.')+
      (adapters.length?table(['Device','Console / reported user','Representative IP','Interface','Receive','Send','Evidence'],adapters.map(r=>[who(r),r.user,r.ip,r.link,rate(r.rxBps),rate(r.txBps),date(r.seen)])):empty('Wait for two Windows samples or provide rxBps and txBps in a network feed.'))
  }
  function leases(){
    pane.innerHTML=heading('Lease planning','Advisory only. Duration trials are intended for high-turnover pools. Check churn and renewal load before applying changes. No DHCP settings are written.')+
      table(['Server','Pool','Duration','Used / free','Trend','Latest / typical per minute','Recommendation'],scopes.map(s=>[s.source,s.id,s.leaseHours?s.leaseHours+' h':'Unknown',s.used+' / '+s.free,s.outlook,s.lastPerMinute==null?'Learning':s.lastPerMinute.toFixed(1)+' / '+s.typicalPerMinute.toFixed(1)+' '+s.anomaly,leaseAdvice(s)]))
  }
  function privacy(){
    const report=privateCase(data)
    pane.innerHTML=heading('Private incident export','This separate JSON report uses temporary device numbers and relative minutes. It omits IPs, MACs, users, hostnames, sites and raw notes. Review timing and counts before sharing. CSV masking is controlled separately.')+
      '<button class="primary" id="caseDownload">Save masked case</button><h3>Preview</h3><pre>'+esc(JSON.stringify(report,null,2))+'</pre>'
    q('#caseDownload').onclick=()=>download(report,'leasewatch-case.json')
  }
  async function plugins(){
    pane.innerHTML=heading('Plugin catalog','Bundled community manifests run without executable plugin code. Download a mapping and test it on a fixture before configuring the collector.')+'<div class="bar"><input id="filterCatalog" aria-label="Filter integrations" placeholder="Search integration profiles"></div><div id="catalog">Loading…</div>'
    const target=q('#catalog')
    try{
      const list=await load('/api/catalog')
      if(version()!=='9')return
      target.innerHTML=list.map(({name,description,manifest,example},i)=>'<div class="plugin"><h3>'+esc(name)+'</h3><p>'+esc(description)+'</p><details><summary>Mapping and test output</summary><pre>'+esc(JSON.stringify({manifest,example},null,2))+'</pre></details><button data-index="'+i+'">Download JSON</button></div>').join('')
      q('#filterCatalog').oninput=e=>{
        const term=e.target.value.trim().toLowerCase()
        for(const [i,card] of Array.from(target.children).entries()){
          const item=list[i]
          card.hidden=![item.name,item.description,item.file,item.manifest.kind].join(' ').toLowerCase().includes(term)
        }
      }
      target.onclick=e=>{const item=list[e.target.dataset.index];if(item)download(item.manifest,item.file)}
    }catch{target.textContent='The catalog could not be loaded.'}
  }
  open(0)
  dialog.showModal()
}
