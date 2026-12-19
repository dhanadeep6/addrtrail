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
  return Array.from(groupBy(rows,r=>JSON.stringify([r.site,r.owner?'agent':'mac',r.owner||[r.vrf,r.vlan,r.mac||r.adapterId]])).values(),items=>{
    const first=items.find(r=>r.preferred)||items.find(r=>r.state==='Observed')||items[0]
    return {...first,items,adapters:new Set(items.map(r=>r.adapterId||r.mac)).size,
      users:[...new Set(items.map(r=>r.user).filter(Boolean))].join(', '),
      summary:items.some(r=>r.state==='Conflict')?'Conflict':first.state}
  })
}

function rowKey(r){
  return encodeURIComponent(JSON.stringify([r.site,r.vrf,r.vlan,r.mac||[r.owner,r.adapterId],r.ip]))
}
function addressButton(r){
  return '<button class="inspect" data-key="'+rowKey(r)+'">'+escapeText(r.ip)+'</button>'
}
function segment(r){
  return [r.site,r.vrf&&'VRF '+r.vrf,r.vlan&&'VLAN '+r.vlan].filter(Boolean).join(' · ')
}
function macText(r){return r.mac?r.mac.match(/../g).join(':'):'No MAC'}
function drawTree(list){
  const tree=$('#tree')
  const closed=new Set([...tree.querySelectorAll('details:not([open])')].map(d=>d.dataset.id))
  tree.innerHTML=''
  const nodes=new Map()
  for(const r of list){
    const names=[segment(r),...(r.path?.length?r.path:[r.location])]
    let parent=tree
    for(let i=0;i<names.length;i++){
      const id=JSON.stringify(names.slice(0,i+1))
      if(!nodes.has(id)){
        const group=document.createElement(i?'details':'div')
        if(!i)group.className='branch'
        group.dataset.id=id
        group.open=!closed.has(id)
        const name=document.createElement(i?'summary':'h3')
        name.textContent=names[i]
        group.append(name)
        parent.append(group)
        nodes.set(id,group)
      }
      parent=nodes.get(id)
    }
    const node=document.createElement('div')
    node.className='endpoint'
    node.innerHTML=addressButton(r)+'<span>'+escapeText(r.host||r.mac)+'</span>'+pill(r.state)+'<span>'+escapeText(r.deviceType)+'</span>'
    parent.append(node)
  }
  if(!list.length)tree.textContent='No reported attachment points for these filters.'
}
function downloadCSV(list,view){
  const fields=[
    ['site','vrf','vlan','family','deviceType','ip','mac','host','user','state','confidence','link','location','preferred','seen'],
    ['site','at','ip','mac','host','user','state','location'],
    ['site','name','kind','healthy','count','at'],
    ['site','owner','at','from.ip','from.link','to.ip','to.link','target'],
    ['site','location','host','mac','ip','state'],
    ['site','owner','host','adapters','users','summary','addresses'],
    ['site','source','id','used','free','fresh','rate','outlook'],
    ['site','at','owner','kind','from','to','previous']
  ][view]
  function quote(value){
    let s=String(value??'')
    if(/^[\s\u0000-\u001f]*[=+@-]/.test(s))s="'"+s
    return '"'+s.replaceAll('"','""')+'"'
  }
  const aliases=new Map()
  const mask=$('#mask').checked
  const safe=new Set(['family','state','confidence','preferred','healthy','count','kind','used','free','fresh','adapters','summary','rate','outlook'])
  const lines=list.map(row=>fields.map(field=>{
    let value=field==='addresses'?row.items.map(r=>r.ip).join(' '):field.split('.').reduce((obj,k)=>obj?.[k],row)
    if(mask&&value!=null&&value!==''&&!safe.has(field)){
      const group=field.includes('ip')?'ip':field==='owner'?'host':field
      const key=JSON.stringify([group,value])
      if(!aliases.has(key))aliases.set(key,group+'-'+(aliases.size+1))
      value=aliases.get(key)
    }else if((field==='at'||field==='seen'||field==='previous')&&value)value=new Date(value*1000).toISOString()
    return quote(value)
  }).join(','))
  const url=URL.createObjectURL(new Blob(['\ufeff'+[fields.join(','),...lines].join('\r\n')],{type:'text/csv;charset=utf-8'}))
  const a=document.createElement('a')
  a.download=(mask?'leasewatch-masked-':'leasewatch-')+data.time+'.csv'
  a.href=url
  a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}

function scopeCells(s){
  const total=s.used+s.free,percent=total?Math.round(s.used*100/total):null
  const status=!s.fresh?'Stale':!total?'Unknown':s.used/total>=.90?'High':'Normal'
  return [cell(s.id,s.site),cell(s.source),s.used,s.free,
    percent==null?'—':'<progress max="100" value="'+percent+'"></progress> '+percent+'%',pill(status),cell(s.outlook,s.rate==null?'':s.rate+' addresses/h · '+s.samples+' samples')]
}

function localTime(seconds){
  const d=new Date(seconds*1000)
  return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,19)
}
