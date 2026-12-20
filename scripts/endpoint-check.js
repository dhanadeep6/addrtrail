import {execFileSync} from 'node:child_process'
import {isIP} from 'node:net'
import {normalize,build} from '../status.js'

const target=process.argv[2]||'192.0.2.1'
if(process.platform!=='win32'||!isIP(target)||target.includes('%'))throw Error('Use Windows with a valid unscoped IP destination')
try{
  // Preview only. Keep names, addresses, adapter IDs and usernames out of console and disk reports.
  const raw=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
    "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $WarningPreference='SilentlyContinue'; & ./collectors/Collect.ps1 -Mode Agent -Preview -Server https://localhost -Target "+target],
    {encoding:'utf8',windowsHide:true,timeout:60000,stdio:['ignore','pipe','pipe']})
  const now=Math.floor(Date.now()/1000)
  const snapshot=normalize('agent',JSON.parse(raw.trim()),now)
  const rows=build([{...snapshot,name:'local'}],now)
  const preferred=rows.filter(r=>r.preferred).length
  const summary={preview:true,uploaded:false,version:snapshot.agentVersion,interfaces:new Set(snapshot.rows.map(r=>r.adapterId)).size,
    down:snapshot.rows.filter(r=>!r.up).length,ipv4:rows.filter(r=>r.family==='IPv4').length,
    ipv6:rows.filter(r=>r.family==='IPv6').length,preferred,conflicts:rows.filter(r=>r.state==='Conflict').length}
  console.log(JSON.stringify(summary))
  if(preferred!==1||summary.conflicts>0)process.exitCode=1
}catch{
  console.error('Endpoint preview failed. Check Windows networking permissions and collector compatibility locally.')
  process.exitCode=1
}
