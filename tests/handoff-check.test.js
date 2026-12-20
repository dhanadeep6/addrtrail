import test from 'node:test'
import assert from 'node:assert/strict'
import {sample} from '../sample.js'
import {build} from '../status.js'
import {verifyHandoffs,handoffSummary} from '../public/ops.js'

function frame(before,change=()=>{}){
  const time=before?1000:1100
  const inputs=sample(time,before)
  change(inputs)
  const rows=build(Object.entries(inputs).map(([name,value])=>({...value,name})),time).map(r=>({...r,site:'Demo'}))
  return {rows,time}
}
const before=frame(true)
test('the handoff check requires both IP observations and exports only aggregate counts',()=>{
  const checks=verifyHandoffs(before,frame(false))
  assert.equal(checks.length,1)
  assert.equal(checks[0].verdict,'Handoff corroborated')
  const summary=handoffSummary(checks,true)
  assert.equal(summary.corroborated,1)
  assert.equal(summary.retainedDown,1)
  assert.doesNotMatch(JSON.stringify(summary),/Fin-014|10\.20|Rahul|Demo/)
})
test('different targets, missing devices and reused identities cannot establish the route',()=>{
  for(const mutate of [r=>r.target='192.0.2.1',r=>r.site='Elsewhere',r=>r.owner='Another']){
    const after=frame(false)
    after.rows.forEach(mutate)
    assert.equal(verifyHandoffs(before,after)[0].checks.route,false)
  }
})
test('MAC-only switch, stale DHCP and a second active adapter stay distinct',()=>{
  const weak=frame(false,s=>{s['Floor 2 switch'].rows[0].ip=''})
  assert.equal(verifyHandoffs(before,weak)[0].verdict,'Route changed')
  const stale=frame(false,s=>{s['HQ DHCP'].at=1})
  assert.equal(verifyHandoffs(before,stale)[0].checks.lease,false)
  const both=frame(false,s=>{Object.assign(s['Fin-014'].rows[0],{ip:'10.20.4.101',up:true})})
  assert.equal(verifyHandoffs(before,both)[0].verdict,'Both links observed')
})
