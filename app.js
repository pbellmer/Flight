const $=id=>document.getElementById(id);
const load=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}};
const store=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{say('Speichern nicht möglich.')}};
let flights=load('flights',[]);
const say=t=>$('msg').textContent=t;
const esc=s=>String(s??'–').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const ms=t=>t?.utc?Date.parse(t.utc.replace(' ','T')):null;
const clock=t=>t?.local?t.local.slice(11,16):'–';
const best=e=>e.runwayTime||e.revisedTime||e.predictedTime||e.scheduledTime;

async function api(path){
  const key=load('key','');
  if(!key)throw Error('Bitte zuerst unten den API-Schlüssel speichern.');
  const r=await fetch('https://aerodatabox.p.rapidapi.com'+path,{headers:{'X-RapidAPI-Key':key,'X-RapidAPI-Host':'aerodatabox.p.rapidapi.com'}});
  if(r.status===204)return[];
  if(!r.ok)throw Error(r.status===429?'Kontingent erreicht. Später erneut versuchen.':'Abfrage fehlgeschlagen ('+r.status+').');
  return r.json();
}
const lookup=(no,day)=>api(`/flights/number/${encodeURIComponent(no)}/${day}`);

async function inbound(f){
  const reg=f.data.aircraft?.reg;if(!reg)return;
  const dep=ms(f.data.departure.scheduledTime);
  const all=await api(`/flights/reg/${encodeURIComponent(reg)}/${f.day}`);
  f.inbound=all.filter(x=>x.arrival?.airport?.iata===f.data.departure.airport.iata&&ms(x.arrival.scheduledTime)<dep).pop()||null;
}

function watch(old,neu){
  const changes=[];
  if(old.status!==neu.status)changes.push('Status: '+neu.status);
  if(old.departure.gate!==neu.departure.gate)changes.push('Gate: '+(neu.departure.gate||'–'));
  if(ms(best(old.departure))!==ms(best(neu.departure)))changes.push('Abflug: '+clock(best(neu.departure)));
  if(changes.length&&window.Notification?.permission==='granted')
    navigator.serviceWorker?.ready.then(r=>r.showNotification(neu.number,{body:changes.join(', ')}));
}

async function refresh(){
  for(const f of flights){
    const arr=ms(f.data.arrival.scheduledTime);
    if(f.demo||Date.now()>arr+6*36e5||ms(f.data.departure.scheduledTime)-Date.now()>36*36e5)continue;
    try{
      const res=await lookup(f.no,f.day);
      const neu=res.find(x=>x.departure.airport.iata===f.data.departure.airport.iata);
      if(neu){watch(f.data,neu);f.data=neu;f.at=Date.now();await inbound(f)}
    }catch(e){say(e.message)}
  }
  store('flights',flights);render();
}

function time(e){
  const plan=e.scheduledTime,now=best(e),d=Math.round((ms(now)-ms(plan))/6e4);
  return d>4?`<s>${clock(plan)}</s> <span class="late">${clock(now)} (+${d} min)</span>`:`<span class="ok">${clock(now)}</span>`;
}
const span=m=>m<60?m+' min':Math.floor(m/60)+' h '+m%60+' min';

function card(f,i){
  const d=f.data,a=d.departure,b=d.arrival,start=ms(best(a)),end=ms(best(b)),now=Date.now();
  const p=Math.max(0,Math.min(1,(now-start)/(end-start)));
  const when=now<start?'Abflug in '+span(Math.round((start-now)/6e4)):now<end?'Landung in '+span(Math.round((end-now)/6e4)):'Ankunftszeit erreicht';
  const end_=(e,l)=>`<div><b>${esc(e.airport.iata)}</b>${esc(e.airport.municipalityName)}<br>${time(e)}<br><span class="mute">Terminal ${esc(e.terminal)}, ${l} ${esc(l==='Gate'?e.gate:e.baggageBelt)}</span></div>`;
  const inb=f.inbound?`<p>Zubringer ${esc(f.inbound.number)} aus ${esc(f.inbound.departure.airport.iata)}: ${esc(f.inbound.status)}, Ankunft ${time(f.inbound.arrival)}</p>`:'';
  return `<article><header><span>${esc(d.number)} ${esc(d.airline?.name)}</span><span>${esc(d.status)}</span></header><div class="in">
  <div class="route">${end_(a,'Gate')}${end_(b,'Band')}</div>
  <div class="bar"><i style="left:${p*100}%">✈︎</i></div>
  <strong>${when}</strong> <span class="mute">${esc(f.day)}, ${esc(d.aircraft?.model)} ${esc(d.aircraft?.reg)}</span>${inb}
  <div class="row"><button data-share="${i}">Teilen</button><button data-del="${i}">Entfernen</button></div></div></article>`;
}

function render(){
  $('list').innerHTML=flights.map(card).join('')||'<p>Noch kein Flug. Gib oben Flugnummer und Datum ein.</p>';
  const done=flights.filter(f=>!f.demo&&ms(best(f.data.arrival))<Date.now());
  const km=done.reduce((s,f)=>s+(f.data.greatCircleDistance?.km||0),0);
  const h=done.reduce((s,f)=>s+(ms(best(f.data.arrival))-ms(best(f.data.departure)))/36e5,0);
  $('stats').innerHTML=[[done.length,'Flüge'],[Math.round(km).toLocaleString('de'),'Kilometer'],[Math.round(h),'Stunden']].map(([v,l])=>`<div><b>${v}</b>${l}</div>`).join('');
}

$('add').onclick=async()=>{
  const no=$('no').value.replace(/\s/g,'').toUpperCase(),day=$('day').value;
  if(!no||!day)return say('Bitte Flugnummer und Datum eingeben.');
  say('Suche Flug …');
  try{
    const res=await lookup(no,day);
    if(!res.length)return say('Kein Flug gefunden. Prüfe Nummer und Datum.');
    const f={no,day,data:res[0]};flights.unshift(f);store('flights',flights);render();say('Flug hinzugefügt.');
    await inbound(f);store('flights',flights);render();
  }catch(e){say(e.message)}
};
$('list').onclick=async e=>{
  const {share,del}=e.target.dataset;
  if(del){flights.splice(del,1);store('flights',flights);render()}
  if(share){const d=flights[share].data,text=`${d.number} ${d.departure.airport.iata}–${d.arrival.airport.iata}, Ankunft ${clock(best(d.arrival))} Ortszeit`;
    try{if(navigator.share)await navigator.share({text});else{await navigator.clipboard.writeText(text);say('Kopiert.')}}catch{}}
};
$('save').onclick=()=>{store('key',$('key').value.trim());$('key').value='';say('Schlüssel gespeichert.')};
$('notify').onclick=async()=>say(window.Notification&&await Notification.requestPermission()==='granted'?'Hinweise sind an, solange die App läuft.':'Hinweise sind hier nicht verfügbar.');
$('demo').onclick=()=>{
  const t=m=>{const d=new Date(Date.now()+m*6e4),l=new Date(d-d.getTimezoneOffset()*6e4);return{utc:d.toISOString(),local:l.toISOString().replace('T',' ')}};
  flights.unshift({demo:true,day:'Beispiel',data:{number:'XX 123',status:'En route',airline:{name:'Demo Air'},aircraft:{model:'A320'},
    departure:{airport:{iata:'HAJ',municipalityName:'Hannover'},scheduledTime:t(-60),revisedTime:t(-42),terminal:'A',gate:'12'},
    arrival:{airport:{iata:'PMI',municipalityName:'Palma'},scheduledTime:t(80),revisedTime:t(92),terminal:'C',baggageBelt:'7'}}});
  store('flights',flights);render();
};
$('exp').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(flights)],{type:'application/json'}));a.download='flugbuch.json';a.click()};
render();refresh();setInterval(refresh,10*6e4);setInterval(render,6e4);
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js');
