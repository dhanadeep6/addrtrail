import test from 'node:test'
import assert from 'node:assert/strict'
import {fleetMetrics} from '../scripts/fleet-metrics.js'
import {validateDeployment} from '../scripts/deploy.js'
import {ttl} from '../status.js'
test('fleet text output includes unreachable members, aggregates unhealthy feeds and omits site data',()=>{
  const results=[{name:'one',reachable:true,sites:[{site:'hidden',total:4,healthy:2}]},{name:'two',reachable:false}]
  const metrics=fleetMetrics(results,9000)
  assert.match(metrics,/last_run_seconds 9\n/)
  assert.ok(metrics.includes('addrtrail_fleet_unhealthy{member="one"} 2'))
  assert.ok(metrics.includes('addrtrail_fleet_up{member="two"} 0'))
  assert.ok(!metrics.includes('hidden'))
  assert.throws(()=>fleetMetrics([...results,...results]))
})
test('live deployment rejects duplicate tokens and mismatched mounts',()=>{
  const c={bind:'0.0.0.0',cert:'private/server.crt',key:'private/server.key',viewer:'a'.repeat(32),monitor:'b'.repeat(32),
    sources:{test:{kind:Object.keys(ttl)[0],token:'c'.repeat(32)}}}
  validateDeployment(c)
  assert.throws(()=>validateDeployment({...c,monitor:c.viewer}))
  assert.throws(()=>validateDeployment({...c,key:'unmounted'}))
})
