const $=q=>document.querySelector(q)
const tabs=[...document.querySelectorAll('nav button')]
let view=0,page=0,data,token='',busy=false,selected=''
const labels={radius:'RADIUS',old:'Stale DHCP',agent:'Agent',dhcp:'DHCP',wifi:'Wi-Fi',switch:'Switch'}
const escapeText=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const date=t=>t?new Date(t*1000).toLocaleString():'—'
const cell=(v,sub)=>escapeText(v||'—')+(sub?'<small>'+escapeText(sub)+'</small>':'')
const pill=v=>'<span class="pill '+escapeText(v)+'">'+escapeText(v)+'</span>'
function render(){
  if(!data)return
  const {demo,time,monitor}=data
  if(monitor)view=2
  tabs.forEach((t,i)=>t.hidden=monitor&&i!==2)
  const site=$('#site')
  const sites=[...new Set([...data.health,...data.events,...data.transitions].map(r=>r.site||'Default'))]
  if(site.dataset.options!==JSON.stringify(sites)){
    const old=site.value
    site.replaceChildren(new Option('All sites',''),...sites.map(s=>new Option(s,s)))
    site.dataset.options=JSON.stringify(sites)
    if(sites.includes(old))site.value=old
  }
  const inSite=r=>!site.value||site.value===(r.site||'Default')
  const [rows,events,health,transitions]=[data.rows,data.events,data.health,data.transitions].map(list=>list.filter(inSite))
  const warnings=[]
  if(rows.some(r=>r.state==='Conflict'))warnings.push('Conflicting evidence. Filter by Conflict to investigate.')
  const late=health.filter(s=>!s.healthy)
  if(late.length)warnings.push(late.length+' late or missing collectors. Check Sources.')
  $('#alerts').textContent=warnings.join(' ')
  $('#metrics').hidden=!!monitor
  tabs.forEach((t,i)=>t.classList.toggle('active',i===view))
  $('#logout').hidden=demo
  $('#mode').textContent=demo?'Sample data':'IPv4 monitor'
  $('#sync').textContent='Updated '+date(time)
  $('h1').textContent=['IP addresses','Recent changes','Collector health','Route handoffs','Connection map'][view]
  const metrics=[['Observed IPs',rows.filter(r=>r.state==='Observed').length],['Preferred routes',rows.filter(r=>r.preferred).length],['Conflicts',rows.filter(r=>r.state==='Conflict').length],['Fresh sources',health.filter(r=>r.healthy).length+' / '+health.length]]
  $('#metrics').innerHTML=metrics.map(([label,n])=>'<div class="metric">'+label+'<b>'+n+'</b></div>').join('')
  const sources=view===2,moves=view===3,map=view===4,latest=transitions[0]
  $('#focus').innerHTML=view===0&&latest?'<button class="banner">Latest handoff &nbsp; <b>'+escapeText(latest.owner)+'</b> &nbsp; '+pathText(latest)+' &nbsp; · &nbsp; '+date(latest.at)+' &nbsp; →</button>':''
  if($('#focus button'))$('#focus button').onclick=()=>tabs[3].click()
  if($('dialog').open)showDevice()
  $('#status').hidden=sources||moves
  $('#search').placeholder=moves?'Search device, adapter or IP':sources?'Search sources':'Search IP, user, hostname or MAC'
  const query=$('#search').value.trim().toLowerCase()
  const connected=map?rows.filter(r=>r.location).sort((a,b)=>a.site.localeCompare(b.site)||a.location.localeCompare(b.location)):[]
  const list=[rows,events,health,transitions,connected][view].filter(r=>(sources||moves||!$('#status').value||r.state===$('#status').value)&&
    (!query||JSON.stringify(Object.values(r)).toLowerCase().includes(query)||(r.mac&&r.mac.toLowerCase().includes(query.replace(/[:-]/g,'')))))
  page=Math.max(0,Math.min(page,Math.ceil(list.length/50)-1))
  $('#total').textContent=list.length+' results'
  $('#page').textContent='Page '+(page+1)+' of '+Math.max(1,Math.ceil(list.length/50))
  $('#next').disabled=(page+1)*50>=list.length
  $('#back').disabled=!page
  const cols=map?['Site','Switch port or access point','Device / MAC','IP address','Status']:moves?['Device','Previous route','New route','Destination','Reported']:sources?['Collector','Type','Reporting','Rows','Last snapshot']:['IP address','Device / MAC','Reported user','Status','Interface','Evidence',view?'Changed':'Last evidence']
  $('thead').innerHTML='<tr>'+cols.map(c=>'<th>'+c+'</th>').join('')+'</tr>'
  $('tbody').innerHTML=list.slice(page*50,page*50+50).map(r=>{
    const address='<button class="inspect" data-key="'+encodeURIComponent(r.site)+'/'+r.mac+'/'+r.ip+'">'+r.ip+'</button>'
    const values=map?[cell(r.site),cell(r.location),cell(r.host,r.mac),address,pill(r.state)]:moves?[cell(r.owner),cell(r.from.ip,r.from.link),cell(r.to.ip,r.to.link),cell(r.target),date(r.at)]:
      sources?[cell(r.name,r.site),labels[r.kind],pill(r.healthy?'Fresh':'Late / missing'),r.count,date(r.at)]:
      [view===0?address+(r.preferred?'<small>Preferred route</small>':''):cell(r.ip,r.preferred?'Preferred route':''),
      cell(r.host,(r.site||'Default')+' · '+r.mac.match(/../g).join(':')),cell(r.user),pill(r.state),cell(r.link,r.location),r.sources.map(k=>labels[k]).join(' + '),date(view?r.at:r.seen)]
    return '<tr>'+values.map(c=>'<td>'+c+'</td>').join('')+'</tr>'
  }).join('')||'<tr><td colspan="7">No matching records</td></tr>'
  $('#help').textContent=['Select an IP to see the device and evidence. Preferred applies to the configured destination. MAC only cannot confirm IP use.','Latest 500 changes, including status and user changes. Removed means the record left the current view.','Fresh means a snapshot arrived within 90 seconds for agents, 180 for network sources or 300 for DHCP.','Preferred adapter changes for the same destination between consecutive agent reports, at most 90 seconds apart. Times reflect server receipt.','Select a linked IP to inspect the connection. Only rows with a reported location appear here.'][view]
}
async function refresh(){
  if(busy)return
  busy=true
  try{
    const res=await fetch('/api/status',{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(10000)})
    if(res.status===401){$('dialog').close();$('form').hidden=false;$('section').hidden=true;$('#notice').textContent=token?'Invalid viewer token':'';data=null;return}
    if(!res.ok)throw Error()
    data=await res.json()
    $('form').hidden=true;$('section').hidden=false;$('#notice').textContent=''
    render()
  }catch{$('dialog').close();$('#notice').textContent='Current status unavailable. Retrying shortly.';$('section').hidden=true}
  finally{busy=false}
}
$('form').onsubmit=e=>{e.preventDefault();token=$('form input').value;$('form input').value='';refresh()}
$('#logout').onclick=()=>location.reload()
tabs.forEach((t,i)=>t.onclick=()=>{view=i;page=0;$('#search').value=$('#status').value='';render()})
$('#refresh').onclick=refresh
$('#site').onchange=$('#search').oninput=$('#status').onchange=()=>{page=0;render()}
$('#back').onclick=()=>{page--;render()}
$('#next').onclick=()=>{page++;render()}
refresh()
setInterval(()=>{if($('form').hidden)refresh()},10000)
function pathText(r){
  return escapeText(r.from.link+' '+r.from.ip+' → '+r.to.link+' '+r.to.ip)
}
function showDevice(){
  const item=data.rows.find(r=>encodeURIComponent(r.site)+'/'+r.mac+'/'+r.ip===selected)
  if(!item){$('#details').textContent='This address has left the current view. See History.';return}
  const rows=item.owner?data.rows.filter(r=>r.owner===item.owner&&r.site===item.site):[item]
  const changes=data.transitions.filter(t=>t.owner===item.owner).slice(0,5)
  $('#details').innerHTML='<h2>'+escapeText(item.owner||item.host||item.ip)+'</h2><p>'+
    (item.owner?'Grouped by enrolled Windows agent · '+rows.length+' address records':'No unique Windows agent. Showing this address only.')+'</p>'+
    rows.map(r=>'<div class="adapter">'+(r.location?'<p>'+escapeText((r.site||'Default')+' → '+r.location+' → '+(r.host||r.mac))+'</p>':'')+pill(r.state)+' <b>'+escapeText(r.link||'Unknown interface')+' · '+r.ip+'</b><small>'+escapeText(r.mac.match(/../g).join(':')+(r.user?' · '+r.user:''))+'</small><p>'+escapeText(r.reason)+'</p>'+
      r.reports.map(e=>'<div class="report"><b>'+escapeText(e.source||labels[e.kind])+'</b><span>'+escapeText(e.detail)+'</span><span>'+Math.max(0,data.time-e.seen)+'s ago</span></div>').join('')+'</div>').join('')+
    (changes.length?'<h3>Recent route changes</h3>'+changes.map(m=>'<p>'+pathText(m)+'<small>'+date(m.at)+'</small></p>').join(''):'')
}
$('tbody').onclick=e=>{
  if(!e.target.dataset.key)return
  selected=e.target.dataset.key
  showDevice()
  $('dialog').showModal()
}
$('#close').onclick=()=>$('dialog').close()
