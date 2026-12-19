const $=s=>document.querySelector(s)
const key=location.hash.slice(1)
history.replaceState(null,'','/')
const specs=()=>Array.from($('#entries').children,r=>[r.querySelector('select').value,r.querySelector('input').value.trim(),$('#site').value.trim()].join(':'))
function review(){
  $('#summary').textContent=specs().join(' · ')||'Add a collector to continue.'
  $('button[type=submit]').disabled=!specs().length
}
function add(){
  const row=document.createElement('div')
  row.className='tools'
  row.innerHTML='<select aria-label="Type"><option value="dhcp">Windows DHCP</option><option value="agent">Windows agent</option><option value="switch">Switch</option><option value="wifi">Wi-Fi</option><option value="radius">RADIUS</option></select><input aria-label="Source name" required maxlength="100" pattern="[^:]+" placeholder="Unique name"><button type="button">Remove</button>'
  row.querySelector('button').onclick=()=>{row.remove();review()}
  $('#entries').append(row)
  review()
}
$('#add').onclick=add
$('#wizard').oninput=review
$('#wizard').onsubmit=async e=>{
  e.preventDefault()
  try{
    const res=await fetch('/save',{method:'POST',headers:{Authorization:'Bearer '+key},body:JSON.stringify(specs())})
    $('#result').textContent=(await res.text())||'Session expired. Run npm run wizard again.'
    if(res.ok)for(const control of $('#wizard').elements)control.disabled=true
  }catch{$('#result').textContent='Setup unavailable. Check config.json before starting a new session.'}
}
add()
