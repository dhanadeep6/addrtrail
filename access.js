export function reader(req,config){
  if(config.clientCA){
    if(!req.socket.authorized)return ''
    const fingerprint=req.socket.getPeerCertificate()?.fingerprint256
    return fingerprint&&Object.hasOwn(config.readers,fingerprint)?config.readers[fingerprint]:''
  }
  const auth=req.headers.authorization
  if(config.monitor&&auth==='Bearer '+config.monitor)return 'monitor'
  return config.viewer&&auth==='Bearer '+config.viewer?'viewer':''
}

export function validateReaders(config){
  if(config.siteReaders!==undefined){
    if(config.clientCA||!Array.isArray(config.siteReaders))throw Error('Use siteReaders only with bearer authentication')
    for(const {sites} of config.siteReaders){
      if(!Array.isArray(sites)||!sites.length||sites.some(site=>typeof site!=='string'||!site.trim()))throw Error('Specify allowed sites')
    }
  }
  if(config.requireClientCertificate!==undefined&&(typeof config.requireClientCertificate!=='boolean'||!config.clientCA))throw Error('Client certificate policy requires clientCA and a boolean')
  if(!config.clientCA)return
  if(!config.cert||!config.key||!config.readers||!Object.values(config.readers).includes('viewer'))throw Error('Certificate mode requires TLS and at least one viewer')
  for(const [fingerprint,role] of Object.entries(config.readers)){
    if(!/^([A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(fingerprint)||!['viewer','monitor'].includes(role))throw Error('Invalid certificate fingerprint or role')
  }
}

export function restrict(data,sites){
  if(!sites)return data
  const result={time:data.time,demo:data.demo,replay:data.replay,certificate:false,range:data.range,
    retentionDays:data.retentionDays,baseline:data.baseline,ai:false,restricted:true}
  for(const field of ['rows','health','events','transitions','scopes','activity','cases','deviations']){
    result[field]=(data[field]||[]).filter(item=>sites.has(item.site))
  }
  return result
}
