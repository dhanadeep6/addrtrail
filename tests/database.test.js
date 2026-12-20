import {database} from '../integrations/database.js'
import {test} from 'node:test'
import assert from 'node:assert/strict'

test('writable route selection skips read-only nodes and never retries an uncertain write',async t=>{
  process.env.TEST_DB_SAMPLE='fake'
  t.after(()=>delete process.env.TEST_DB_SAMPLE)
  const writes=[],states={a:true,b:false,c:true}
  class Pool{
    constructor({host,ssl}){this.host=host;assert.equal(ssl.rejectUnauthorized,true)}
    on(){}
    end(){}
    async query(sql){
      if(sql.startsWith('SELECT NOT'))return {rows:[{writable:states[this.host]}]}
      writes.push(this.host)
      throw Error('Lost connection')
    }
  }
  const db=await database({host:'a',user:'test',database:'sample',passwordEnv:'TEST_DB_SAMPLE',alternates:[{host:'b'},{host:'c'}]},Pool)
  await assert.rejects(db.query('INSERT'))
  assert.deepEqual(writes,['a'])
  states.a=false
  await db.select()
  assert.deepEqual(db.status(),{endpoint:3,failovers:1})
  states.c=false
  await assert.rejects(db.select())
  await assert.rejects(db.query('INSERT'))
  assert.deepEqual(writes,['a'])
  states.b=true
  await db.select()
  assert.equal(db.status().endpoint,2)
  await db.close()
})
