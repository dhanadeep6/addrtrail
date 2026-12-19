import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {relay,format} from '../alerts.js'

const env={HOOK:'https://receiver.example/events',AUTH:'Bearer private'}
const route={name:'ops',type:'json',urlEnv:'HOOK',authEnv:'AUTH',sites:['HQ']}
test('destination validation and format contracts',()=>{
  const db=new DatabaseSync(':memory:')
  assert.throws(()=>relay(db,[route],{...env,HOOK:'http://example.org'}))
  assert.throws(()=>relay(db,[route],{}))
  assert.throws(()=>relay(db,[route,route],env))
  const event={kind:'Disputed address',id:'reference',at:1}
  assert.equal(format({type:'jira',project:'NW',issueType:'4'},event).fields.project.key,'NW')
  assert.equal(format({type:'teams'},event).attachments[0].content.type,'AdaptiveCard')
  assert.equal(format({type:'servicenow'},event).correlation_id,'reference')
  db.close()
})
test('outbox respects rollback, site boundaries, restart, redaction and backoff',async()=>{
  const db=new DatabaseSync(':memory:')
  const calls=[]
  const request=async(url,options)=>{
    calls.push(options)
    return new Response('',{status:calls.length===1?503:200})
  }
  const q=relay(db,[route],env,request)
  db.exec('BEGIN')
  q.enqueue('Feed unavailable',1,'HQ')
  db.exec('ROLLBACK')
  q.enqueue('Feed unavailable',1,'Branch')
  assert.equal(q.stats().queued,0)
  const id=q.enqueue('Feed unavailable',1,'HQ')
  await q.drain(1)
  const restarted=relay(db,[route],env,request)
  await restarted.drain(10)
  assert.equal(calls.length,1)
  await restarted.drain(31)
  assert.equal(calls.length,2)
  assert.equal(calls[0].headers.authorization,env.AUTH)
  assert.equal(calls[0].redirect,'error')
  assert.equal(calls[1].headers['idempotency-key'],id)
  assert.deepEqual(JSON.parse(calls[1].body),{source:'addrtrail',id,kind:'Feed unavailable',at:1})
  assert.equal(restarted.stats().queued,0)
  restarted.enqueue('Disputed address',40,'HQ')
  assert.equal(relay(db,[route],{...env,HOOK:'https://other.example'},request).stats().queued,0)
  db.close()
})
test('failed deliveries stop at eight attempts and expire after a day',async()=>{
  const db=new DatabaseSync(':memory:')
  const q=relay(db,[route],env,async()=>{throw Error()})
  q.enqueue('Disputed address',1,'HQ')
  for(let i=1;i<40000;i+=4000)await q.drain(i)
  assert.equal(q.stats().failed,1)
  await q.drain(86402)
  assert.equal(q.stats().queued,0)
  db.close()
})
