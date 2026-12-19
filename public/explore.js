// Shared with app.js in the dashboard only.
function groupBy(list, key){
  const groups=new Map()
  for(const row of list){
    const id=key(row)
    if(!groups.has(id))groups.set(id,[])
    groups.get(id).push(row)
  }
  return groups
}

function inventory(rows){
  return Array.from(groupBy(rows,r=>JSON.stringify([r.site,r.owner?'agent':'mac',r.owner||r.mac])).values(),items=>{
    const first=items.find(r=>r.preferred)||items.find(r=>r.state==='Observed')||items[0]
    return {...first,items,adapters:new Set(items.map(r=>r.mac)).size,
      users:[...new Set(items.map(r=>r.user).filter(Boolean))].join(', '),
      summary:items.some(r=>r.state==='Conflict')?'Conflict':first.state}
  })
}

function addressButton(r){
  return '<button class="inspect" data-key="'+encodeURIComponent(r.site)+'/'+r.mac+'/'+r.ip+'">'+r.ip+'</button>'
}

function drawTree(list){
  const tree=$('#tree')
  const closed=new Set([...tree.querySelectorAll('details:not([open])')].map(d=>d.dataset.id))
  tree.innerHTML=''
  for(const [siteName,rows] of groupBy(list,r=>r.site)){
    const site=document.createElement('div')
    site.className='branch'
    const name=document.createElement('h3')
    name.textContent=siteName
    site.append(name)
    for(const [point,devices] of groupBy(rows,r=>r.location)){
      const group=document.createElement('details')
      group.dataset.id=JSON.stringify([siteName,point])
      group.open=!closed.has(group.dataset.id)
      const summary=document.createElement('summary')
      summary.textContent=point+' · '+devices.length
      group.append(summary)
      for(const r of devices){
        const node=document.createElement('div')
        node.className='endpoint'
        node.innerHTML=addressButton(r)+'<span>'+escapeText(r.host||r.mac)+'</span>'+pill(r.state)
        group.append(node)
      }
      site.append(group)
    }
    tree.append(site)
  }
  if(!list.length)tree.textContent='No reported attachment points for these filters.'
}

function downloadCSV(list,view){
  const fields=[
    ['site','ip','mac','host','user','state','confidence','link','location','preferred','seen'],
    ['site','at','ip','mac','host','user','state','location'],
    ['site','name','kind','healthy','count','at'],
    ['site','owner','at','from.ip','from.link','to.ip','to.link','target'],
    ['site','location','host','mac','ip','state'],
    ['site','owner','host','adapters','users','summary','addresses'],
    ['site','source','id','used','free','fresh']
  ][view]
  function quote(value){
    let s=String(value??'')
    if(/^[\s\u0000-\u001f]*[=+@-]/.test(s))s="'"+s
    return '"'+s.replaceAll('"','""')+'"'
  }
  const lines=list.map(row=>fields.map(field=>{
    let value=field==='addresses'?row.items.map(r=>r.ip).join(' '):field.split('.').reduce((obj,k)=>obj?.[k],row)
    if((field==='at'||field==='seen')&&value)value=new Date(value*1000).toISOString()
    return quote(value)
  }).join(','))
  const url=URL.createObjectURL(new Blob(['\ufeff'+[fields.join(','),...lines].join('\r\n')],{type:'text/csv;charset=utf-8'}))
  const a=document.createElement('a')
  a.download='leasewatch-'+data.time+'.csv'
  a.href=url
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}

function scopeCells(s){
  const total=s.used+s.free,percent=total?Math.round(s.used*100/total):null
  const status=!s.fresh?'Stale':!total?'Unknown':s.used/total>=.90?'High':'Normal'
  return [cell(s.id,s.site),cell(s.source),s.used,s.free,
    percent==null?'—':'<progress max="100" value="'+percent+'"></progress> '+percent+'%',pill(status)]
}

function localTime(seconds){
  const d=new Date(seconds*1000)
  return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,19)
}
