export function fleetMetrics(results,now=Date.now()){
  const lines=['addrtrail_fleet_last_run_seconds '+Math.floor(now/1000)]
  const names=new Set()
  for(const {name,reachable,sites=[]} of results){
    if(typeof name!=='string'||!name.trim()||names.has(name)||/[\x00-\x1f]/.test(name))throw Error('Specify unique printable fleet names')
    names.add(name)
    const labels='{member='+JSON.stringify(name)+'}'
    lines.push('addrtrail_fleet_up'+labels+' '+Number(reachable))
    if(reachable){
      lines.push('addrtrail_fleet_feeds'+labels+' '+sites.reduce((n,s)=>n+s.total,0))
      lines.push('addrtrail_fleet_unhealthy'+labels+' '+sites.reduce((n,s)=>n+s.total-s.healthy,0))
    }
  }
  return lines.join('\n')+'\n'
}
