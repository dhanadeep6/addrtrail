// Optional Ollama integration. The model receives aggregate counts, never raw feed values.
import {findings} from './public/ops.js'
export async function explain(model,question,report,request=fetch){
  if(!model||/cloud|:remote/i.test(model))throw Error('Local model required')
  async function post(path,body){
    const response=await request('http://127.0.0.1:11434/api/'+path,{
      method:'POST',headers:{'content-type':'application/json'},redirect:'error',
      signal:AbortSignal.timeout(90000),body:JSON.stringify(body)})
    if(!response.ok)throw Error('Model unavailable')
    return response.json()
  }
  const info=await post('show',{model})
  const size=info.model_info?.['general.parameter_count']
  if(info.remote_host||info.remote_model||!Number.isSafeInteger(size)||size<=0||size>30_000_000_000)throw Error('Unverified model size')
  const {rows,health,scopes,transitions}=report
  const facts={signals:findings({...report,activity:[]}).map(({code,count})=>({code,count})),addresses:rows.length,lateSources:health.filter(s=>!s.healthy).length,
    conflicts:rows.filter(r=>r.state==='Conflict').length,unconfirmed:rows.filter(r=>r.state==='Unconfirmed').length,
    ipv6:rows.filter(r=>r.family==='IPv6').length,vpn:rows.filter(r=>r.deviceType==='VPN').length,
    atRiskScopes:scopes.filter(s=>s.fresh&&s.hours<=24).length,handoffs:transitions.length}
  const answer=await post('chat',{model,stream:false,...(info.capabilities?.includes('thinking')?{think:false}:{}),options:{num_predict:200,num_ctx:2048,temperature:0},messages:[
    {role:'system',content:'Explain these totals and rank possible causes against the signals. For each hypothesis say what to verify. Never claim certainty. Retained means an agent reported an adapter down with a DHCP lease. Flap means at least three route changes in ten minutes. No person or IP evidence is available. Say when you cannot answer. '+JSON.stringify(facts)},
    {role:'user',content:question}]})
  if(typeof answer.message?.content!=='string'||!answer.message.content.trim())throw Error('Missing answer')
  return answer.message.content
}
