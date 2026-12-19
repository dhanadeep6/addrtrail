import {readFileSync} from 'node:fs'
const report=JSON.parse(readFileSync(process.argv[2],'utf8'))
if(report.format!=='leasewatch-case-1'||!Array.isArray(report.events)||report.events.length>1500)throw Error('Expected a masked Leasewatch case')
const allowed=new Set(['Observed','Unconfirmed','Conflict','MAC only','Disconnected','Removed','Route change','Wi-Fi MAC changed','USB adapter moved','Other'])
const events=report.events.map(({device,minutesAgo,kind})=>{
  if(!Number.isSafeInteger(device)||device<1||!Number.isSafeInteger(minutesAgo)||minutesAgo<0||!allowed.has(kind))throw Error('Invalid event')
  return {device,minutesAgo,kind}
})
console.log('Masked incident timeline · oldest first')
console.table(events.sort((a,b)=>b.minutesAgo-a.minutesAgo))
