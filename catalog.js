import {readFileSync} from 'node:fs'
import {mapPage} from './plugins/adapter.js'
const read=file=>JSON.parse(readFileSync(new URL('./plugins/'+file,import.meta.url),'utf8'))
export function catalog(){
  const fixture=read('example.json')
  const entries=read('catalog.json')
  const names=new Set()
  return entries.map(({name,file,description})=>{
    if(!/^[a-z0-9-]+\.json$/.test(file)||names.has(file)||!name||!description)throw Error('Invalid catalog entry')
    names.add(file)
    const manifest=read(file)
    const result=mapPage(manifest,fixture,2000000000)
    if(!result.rows.length)throw Error('Add a matching synthetic fixture for '+file)
    return {name,file,description,manifest,example:result.rows[0]}
  })
}
