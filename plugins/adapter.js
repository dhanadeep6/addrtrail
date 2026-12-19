import {normalize} from '../status.js'
const allowed=['mac','ip','user','host','location','seen','link','vlan','vrf','router','switchName','ap','platform','category','description','floor','x','y','rxBps','txBps']

function lookup(item,path){
  for(const segment of path.split('.')){
    if(!item||!Object.hasOwn(item,segment))return undefined
    item=item[segment]
  }
  return item
}

export function mapPage(plugin,json,now){
  const {kind,fields,filters={},path,next,version}=plugin
  if(version!==1||!['switch','wifi','radius'].includes(kind)||!fields?.mac||
    Object.keys(fields).some(k=>!allowed.includes(k)))throw Error('Invalid plugin manifest')
  const list=path?lookup(json,path):json
  if(!Array.isArray(list))throw Error('Expected client list')
  const rows=[]
  for(const item of list){
    if(!Object.entries(filters).every(([key,v])=>{
      const value=lookup(item,key)
      if(value===undefined)throw Error('Missing filter field '+key)
      return value===v
    }))continue
    const row={}
    for(const [field,key] of Object.entries(fields)){
      const value=lookup(item,key)
      if(field==='seen'){
        if(value==null||value==='')throw Error('Missing timestamp')
        row.seen=Number(value)
      }else if(value!=null)row[field]=String(value)
    }
    rows.push(row)
  }
  const cursor=next?lookup(json,next):null
  if(next&&cursor===undefined)throw Error('Missing next URL field. Expected null on last page.')
  return {rows:normalize(kind,{rows},now).rows,next:cursor}
}

export async function pull(plugin,url,token,request=fetch){
  const base=new URL(url)
  if(base.protocol!=='https:'||base.username||base.password)throw Error('Use an HTTPS API origin without embedded secrets')
  const visited=new Set(), rows=[]
  let page=base
  while(page){
    if(page.origin!==base.origin||visited.has(page.href)||visited.size>=100)throw Error('Unsafe or repeated next page')
    visited.add(page.href)
    const response=await request(page,{headers:token?{Authorization:'Bearer '+token}:{},redirect:'error',signal:AbortSignal.timeout(20000)})
    if(!response.ok)throw Error('Controller returned '+response.status)
    const result=mapPage(plugin,await response.json(),Math.floor(Date.now()/1000))
    for(const r of result.rows)rows.push(r)
    if(rows.length>50000)throw Error('Too many records for a snapshot')
    page=result.next?new URL(result.next,page):null
  }
  return {rows}
}
