import {normalize} from './status.js'
export function sample(t,before=false){
  const hosts=['Fin-014','Fin-014','Eng-023','Ops-008','Camera-06','Sales-18','Printer-03','Eng-041','Ops-021']
  const rows=hosts.map((host,i)=>({host,ip:'10.20.4.'+(101+i),mac:'02000000000'+i,vlan:20,vrf:'Office'}))
  const feed=(kind,rows,age,extra={})=>normalize(kind,{rows,...extra},t-age)
  return {
    'HQ DHCP':feed('dhcp',rows,18,{scopes:[{id:'10.20.4.0',used:9,free:21,leaseHours:24},{id:'10.20.5.0',used:91,free:9,leaseHours:48}]}),
    'Floor 2 switch':feed('switch',(before?[3,6]:[1,3,6]).map(i=>({...rows[i],router:'HQ-R1',switchName:'SW-02',platform:'Cisco IOS XE',floor:'Floor 2',x:12+i*8,y:73,rxBps:1480000*i,txBps:350000*i,location:'Port '+(i+10)})),12,{neighbors:[{localPort:'48',remote:'HQ-R1',remotePort:'Gi0/1'},{localPort:'12',remote:'AP-01',remotePort:'eth0'}]}),
    'Campus wireless':feed('wifi',(before?[0,2,4,5]:[2,4,5]).map(i=>({...rows[i],router:'HQ-R1',switchName:'SW-02',ap:'AP-0'+i,platform:'Aruba',floor:'Floor 2',x:10+i*14,y:28,rxBps:2700000*(i+1),txBps:160000*(i+1),location:'Staff'})),23),
    'Fin-014':feed('agent',before?[{...rows[0],up:true,preferred:true,link:'Wi-Fi'},{...rows[1],ip:'',up:false,link:'Ethernet'}]:[{...rows[0],ip:'',up:false,link:'Wi-Fi'},{...rows[1],category:'USB Ethernet',up:true,preferred:true,link:'Ethernet'}],4,{host:'Fin-014',user:'Rahul',target:'10.20.0.10'}),
    'Eng-023':feed('agent',[{...rows[2],up:true,preferred:true,link:'Wi-Fi'},
      {...rows[2],ip:'2001:db8:20::103',up:true,link:'Wi-Fi'},
      {adapterId:'vpn-corp',category:'VPN',link:'VPN',up:true,ip:'10.88.1.5',vrf:'Remote'},
      {adapterId:'lab',mac:'0200000000FF',category:'Virtual',link:'Hyper-V',up:true,ip:'172.21.1.2',vrf:'Lab'}],8,{host:'Eng-023',user:'Priya',target:'10.20.0.10'})
  }
}
