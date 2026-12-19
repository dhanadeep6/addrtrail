import {catalog} from '../catalog.js'
import {mkdirSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const [action='list',query='']=process.argv.slice(2)
const entries=catalog()
if(action==='list'){
  for(const e of entries.filter(e=>[e.name,e.description,e.manifest.kind,e.file].join(' ').toLowerCase().includes(query.toLowerCase())))
    console.log(e.file,e.manifest.kind,e.name,'-',e.description)
}else if(action==='install'){
  const e=entries.find(e=>e.file===query)
  if(!e)throw Error('Select an exact catalog filename')
  const text=JSON.stringify(e.manifest,null,2)+'\n'
  const path='private/plugins/'+e.file
  mkdirSync('private/plugins',{recursive:true,mode:0o700})
  writeFileSync(path,text,{flag:'wx',mode:0o600})
  console.log('Installed for local review',path,'SHA256',createHash('sha256').update(text).digest('hex'))
}else throw Error('Use list [search] or install FILE')
