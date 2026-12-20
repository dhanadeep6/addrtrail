import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {pull} from '../plugins/adapter.js'
import {normalize,build} from '../status.js'
import {verifyHandoffs,handoffSummary} from '../public/ops.js'

const read=name=>JSON.parse(readFileSync(new URL('../plugins/'+name+'.json',import.meta.url)))
const mac1='02:00:00:00:00:01',mac2='02:00:00:00:00:02'
const time=Math.floor(Date.now()/1000)
async function frame(before,variant=''){
  const at=before?time-60:time
  const wifi={ip:'192.0.2.21',mac:mac1,vlan:20,link:'Wi-Fi'}
  const wired={ip:'192.0.2.22',mac:mac2,vlan:20,link:'Ethernet'}
  const feeds=[]
  function collect(kind,name,data){
    feeds.push({...normalize(kind,data,at),name})
  }
  const wireless=[{...wifi,status:before||variant==='conflict'?'Online':'Offline',recentDeviceConnection:'Wireless',
    recentDeviceName:'Trial AP',lastSeen:variant==='expired'?at-600:at}]
  const ports={data:before?[]:[{is_wired:true,mac:mac2,ip:variant==='mac-only'?undefined:wired.ip,sw_mac:'02:00:00:00:01:00',sw_port:7,last_seen:at}]}
  // Simulate both HTTPS response bodies in memory. No device credentials or traffic.
  const request=async url=>Response.json(url.hostname==='wifi.example'?wireless:ports)
  collect('wifi','Cisco-format',await pull(read('meraki-wireless'),'https://wifi.example/clients',null,request))
  const sw=await pull(read('unifi-wired'),'https://switch.example/clients',null,request)
  for(const row of sw.rows)row.vlan=variant==='overlap'?'30':'20'
  collect('switch','UniFi-format',sw)
  collect('dhcp','Windows',{rows:[wifi,wired]})
  collect('agent','Laptop',{host:'Laptop',target:'192.0.2.1',user:'lab',rows:[
    {...wifi,ip:before?wifi.ip:'',up:before,preferred:before},
    {...wired,ip:before?'':wired.ip,up:!before,preferred:!before}
  ]})
  return {time:at,rows:build(feeds,at).map(r=>({...r,site:'Trial'}))}
}
for(const [variant,expected] of [['normal','Handoff corroborated'],['mac-only','Route changed'],['overlap','Route changed'],['expired','Route changed'],['conflict','Conflicting evidence']]){
  const checks=verifyHandoffs(await frame(true,variant),await frame(false,variant))
  assert.equal(checks.length,1)
  assert.equal(checks[0].verdict,expected)
  assert.equal(checks[0].previous.user,'')
  assert.equal(handoffSummary(checks,true).corroborated,Number(variant==='normal'))
  console.log('PASS',variant,expected)
}
