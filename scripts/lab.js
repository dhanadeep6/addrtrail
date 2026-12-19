import {mapPage} from '../plugins/adapter.js'
import {readPrivate} from '../assurance.js'
import {build} from '../status.js'
import assert from 'node:assert/strict'
const now=1700000000
const suite=readPrivate(process.argv[2]||'plugins/lab.json')
if(!suite?.length)throw Error('No test cases')
for(const {manifest,fixture,expected,error} of suite){
  const plugin=readPrivate(manifest),page=readPrivate(fixture)
  if(!plugin||!page)throw Error('Missing lab files')
  const run=()=>mapPage(plugin,page,now)
  if(error)assert.throws(run,e=>e.message===error)
  else{
    const feed={...run(),name:'lab',kind:plugin.kind,at:now}
    assert.deepEqual(build([feed],now).map(r=>[r.ip,r.mac,r.state]),expected)
  }
  console.log('PASS',manifest,fixture)
}
