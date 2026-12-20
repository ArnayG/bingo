import QRCode from 'qrcode'
import {label,range,win} from './rules.js'

const $=s=>document.querySelector(s)
const app=$('#app'), modal=$('dialog')
const base=(location.hostname.endsWith('.vercel.app')?'':'https://arnay-bingo.vercel.app')+'/api/game?room='
const params=new URLSearchParams(location.search)
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const icon=path=>`<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`
const arrow=icon('M4 12h16m-7-7 7 7-7 7')
const mic=icon('M9 5a3 3 0 1 1 6 0v7a3 3 0 1 1-6 0ZM5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8')
const qr=icon('M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h2v2h-2zM21 15v2m-6 4h2m4 0h.01')
let timer,room,key,host=false,state,player,roster=[],syncing=false,connected=false,pending=false,marks=new Set(),refreshTimer
const store=(k,v)=>localStorage.setItem('club:'+k,JSON.stringify(v))
const read=k=>JSON.parse(localStorage.getItem('club:'+k)||'null')
const button=(id,text,style='')=>`<button class="btn ${style}" id="${id}">${text}</button>`
function toast(message){
  clearTimeout(timer)
  $('#toast').textContent=message
  timer=setTimeout(()=>$('#toast').textContent='',3400)
}
function show(html){
  $('article').innerHTML=html
  if(!modal.open)modal.showModal()
}
$('#close').onclick=()=>modal.close()
modal.onclick=e=>{if(e.target===modal)modal.close()}
$('#help').onclick=()=>show(`<h2>How to play</h2>
<p><strong>Join</strong> with a six-digit code or scan the host’s QR. Pick a nickname to get your own 5 × 5 card. Stay in this browser to keep it.</p>
<p><strong>Mark your card.</strong> Tap the numbers as they’re called. The star is free. Turn on auto-mark to let the app fill them in.</p>
<p><strong>Get five in a row</strong> across, down or diagonally. The game checks all cards automatically, even if you missed a tap. Everyone who completes a line on the same call ties.</p>
<p><strong>Hosting?</strong> Invite everyone before the first call. Draw numbers or enter them yourself. Rooms expire after 24 hours.</p>`)
async function send(op,extra={}){
  const res=await fetch(base+room,{method:'POST',body:JSON.stringify({op,key,revision:state?.revision,after:roster.length,...extra}),signal:AbortSignal.timeout(12000)})
  if(!res.headers.get('content-type')?.includes('json'))throw Error('Can’t reach the game. Please retry.')
  const data=await res.json()
  if(!res.ok)throw Object.assign(Error(data.error),{status:res.status})
  return data
}
function landing(){
  const code=params.get('join')||''
  let previous
  try{previous=read('host')}catch{}
  app.innerHTML=`<div class="landing"><div class="art"><img src="hero.svg" alt=""><div class="word" aria-label="Bingo!">${[...'BINGO!'].map(l=>'<span>'+l+'</span>').join('')}</div></div>
  <section class="panel ticket"><form><h1>Join a game</h1>
  <label>Game code<input id="room" inputmode="numeric" pattern="[0-9]{6}" required maxlength="6" placeholder="Enter 6-digit code" autocomplete="off" value="${/^\d{6}$/.test(code)?code:''}"></label>
  <label>Nickname<input id="nickname" maxlength="24" placeholder="What should we call you?" autocomplete="nickname" required></label>
  <p class="error hide"></p>${button('join','Join game '+arrow)}</form>
  <div class="or">or</div>${button('host',mic+' Host a game','yellow')}
  ${previous && previous.expires>Date.now() && !code?`<div class="center"><a class="chip" style="display:inline-flex;align-items:center;margin-top:18px" href="?host=${previous.room}">Resume hosting ${previous.room}</a></div>`:''}</section></div>`
  $('#room').oninput=e=>e.target.value=e.target.value.replace(/\D/g,'')
  $('form').onsubmit=e=>{e.preventDefault();start(false,$('#room').value,$('#nickname').value.trim())}
  $('#host').onclick=()=>start(true,String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000),'',true)
}
async function start(asHost,code,name='',create=false){
  if(pending||!/^\d{6}$/.test(code))return
  pending=true;room=code;host=asHost
  const which=host?$('#host'):$('#join'), old=which.innerHTML
  which.textContent=host?'Opening game…':'Getting card…'
  $('#host').disabled=$('#join').disabled=true
  try{
    const saved=(host?'host:':'player:')+room
    key=read(saved)||crypto.randomUUID()
    if(host&&!create&&!read(saved))throw Error('To host this game, reopen it in the original browser.')
    if(!host&&!name&&!read(saved))throw Error('Please pick a nickname.')
    store(saved,key)
    const data=await send(host?(create?'create':'status'):'join',{name})
    if(create)store('host',{room,expires:Date.now()+86400000})
    history.replaceState(null,'',host?'?host='+room:'?join='+room)
    if(!host)player=data.player
    update(data)
    status(true)
    scheduleSync()
    if(host)navigator.wakeLock?.request('screen').catch(()=>{})
  }catch(e){
    $('.error').classList.remove('hide')
    $('.error').textContent=e.name==='SecurityError'?'Enable browser storage to save your game.':e.message
    which.innerHTML=old
    $('#host').disabled=$('#join').disabled=false
  }finally{pending=false}
}
function update(data){
  if(host&&data.roster)for(const p of data.roster)roster[p.id-1]=p
  if(state&&(data.revision<state.revision||data.count<state.count&&data.revision===state.revision))return
  if(host&&data.count>roster.length&&!refreshTimer){
    refreshTimer=setTimeout(async()=>{
      try{update(await send('status'))}catch{}finally{refreshTimer=null}
    },450)
  }
  const changed=state?.round!==data.round
  if(changed&&!host){
    marks=new Set(read('marks:'+room+':'+data.round)||[])
  }
  const previous=state
  state=data
  if(!previous||data.revision!==previous.revision||data.count!==previous.count){lastChange=Date.now();scheduleSync()}
  if(previous&&previous.revision===data.revision&&previous.count===data.count&&!data.roster?.length)return
  if(host)renderHost()
  else renderPlayer()
}
function status(on){
  connected=on
  const el=$('.live')
  if(el){el.classList.toggle('on',on);el.textContent=on?'Live':'Syncing…'}
}
let nextSync,lastChange=Date.now(),failures=0,expired=false,paused=false
function scheduleSync(){
  clearTimeout(nextSync)
  if(!state||document.hidden||expired)return
  // Once entry closes, host actions already return authoritative game state.
  if(host&&state.calls.length&&state.count===roster.length&&connected)return
  const idle=(Date.now()-lastChange)/1000
  if(idle>600||(host&&!state.count&&idle>120)){
    paused=true
    const el=$('.live')
    if(el){el.classList.remove('on');el.textContent='Tap to sync'}
    return
  }
  const delay=idle>120||state.ended?30:idle>45?12:!state.calls.length?6:4
  nextSync=setTimeout(sync,1000*Math.max(delay,Math.min(60,2**failures))+Math.random()*500)
}
async function sync(){
  if(!state||document.hidden||syncing||expired)return
  syncing=true
  try{
    const res=await fetch(base+room,{signal:AbortSignal.timeout(8500)})
    if(!res.ok){
      if(res.status===404){expired=true;toast('Room expired. Return home for a new game.')}
      throw Error()
    }
    update(await res.json())
    failures=0
    status(true)
  }catch{failures++;status(false)}
  finally{syncing=false;scheduleSync()}
}
function resumeSync(){
  if(document.hidden||!state||syncing||expired)return
  lastChange=Date.now()
  paused=false
  sync()
}
document.addEventListener('visibilitychange',resumeSync)
window.addEventListener('online',resumeSync)
document.addEventListener('click',e=>{if(paused||e.target.closest('.live'))resumeSync()})
const indicator=()=>`<button class="live ${connected&&!paused?'on':''}" aria-label="Refresh game">${paused?'Tap to sync':connected?'Live':'Syncing…'}</button>`
function historyRow(){
  return `<div class="history">${state.calls.slice(-4).reverse().map(n=>'<i>'+label(n)+'</i>').join('')||'Waiting for the first call'}</div>`
}
function numbers(pick=false){
  show(`<h2>${pick?'Call a number':'Called numbers'}</h2><p>${state.calls.length} of 75 called. Green numbers are already out.</p>
  <div class="numbers">${range(75).map(i=>`<button data-n="${i+1}" ${state.calls.includes(i+1)?'disabled':''}>${i+1}</button>`).join('')}</div>`)
  $('.numbers').onclick=e=>{
    if(!e.target.dataset.n)return
    if(pick){modal.close();action('draw',Number(e.target.dataset.n))}
  }
}
async function invite(){
  const url=location.origin+location.pathname+'?join='+room
  const img=await QRCode.toDataURL(url,{margin:2,width:600,color:{dark:'#221833'}})
  show(`<h2>Join game ${room}</h2><img src="${img}" alt="Scan to join game ${room}"><input readonly aria-label="Invite link" value="${escape(url)}">${button('copy','Copy invite link')}${navigator.share?button('share','Share','plain'):''}`)
  $('#copy').onclick=async()=>{
    try{await navigator.clipboard.writeText(url);$('#copy').textContent='Link copied!'}catch{$('article input').select();$('#copy').textContent='Select and copy above'}
  }
  if($('#share'))$('#share').onclick=()=>navigator.share({title:'Bingo Club',url}).catch(()=>{})
}
async function action(op,number){
  if(pending)return
  pending=true
  const btn=$('#draw')
  if(btn)btn.disabled=true
  try{update(await send(op,{number}))}
  catch(e){toast(e.message);sync()}
  finally{pending=false;if(btn&&state.count)btn.disabled=false}
}
function confirmRound(next){
  show(`<h2>${next?'New round?':'End this round?'}</h2><p>${next?'The same players and cards stay. Calls and winners will reset, and new players can join.':'Calling will stop. Winners stay visible until you start a new round.'}</p>${button('yes',next?'Start next round':'End round','yellow')}`)
  $('#yes').onclick=()=>{modal.close();action(next?'next':'end')}
}
function board(p,marked,interactive=false){
  const line=win(p.card,new Set(state.calls))
  return `<div class="board ${interactive?'':'mini'}">${[...'BINGO'].map(l=>'<b>'+l+'</b>').join('')}${p.card.map((n,i)=>{
    const hit=state.calls.includes(n)
    const isMarked=marked.has(n)
    return `<button aria-label="${n?label(n):'Free space'}" aria-pressed="${isMarked||!n}" data-cell="${n}" class="${line?.includes(i)?'line':!n?'free':isMarked?'mark':hit?'hit':''}" ${interactive&&n?'':'disabled'}>${n||'★'}</button>`
  }).join('')}</div>`
}
function entries(players){
  return players.map(p=>`<button class="entry" data-id="${p.id}"><span>#${p.id} · ${escape(p.name)}</span><small>${p.at?'Call '+p.at:'View card'} ›</small></button>`).join('')
}
function view(e){
  const p=roster[Number(e.target.closest('[data-id]')?.dataset.id)-1]
  if(p)show(`<h2>#${p.id} · ${escape(p.name)}</h2>${board(p,new Set(state.calls))}<small>All called numbers are marked.</small>`)
}
function renderHost(){
  const {count,calls,round,won,ended}=state
  const last=calls.at(-1)
  const wins=won.map(w=>({...w,name:roster[w.id-1]?.name||'Loading…'}))
  const done=ended||calls.length===75
  app.innerHTML=`<section class="host">
  <div class="bar"><div><small>Game code</small><div class="code">${room}</div></div>${indicator()}<button id="invite" class="chip yellow">${qr} Invite</button></div>
  <section class="panel stack center">
    <div class="row"><h3>Round ${round}</h3><button id="history">${calls.length} / 75 called ›</button></div>
    <div class="ball"><span>${last?label(last):'<img src="icon.svg" alt="">'}</span></div>
    ${last?`<div class="center">${done?'Round complete':calls.length>1?'Previous · '+calls.slice(-5,-1).reverse().map(label).join('  ·  '):'First call'}</div>`:'<p>Invite everyone before the first call.<br>Then entry closes for this round.</p>'}
    ${done?button('next','Start next round','yellow'):button('draw',!count?'Waiting for players…':last?'Draw next number':'Draw first number')}
    ${!done&&count?'<div class="actions"><button id="manual">Pick a number</button><button id="end">End round</button></div>':''}
  </section>
  <section class="panel stack">
    <div class="row"><h2>Winners (${wins.length})</h2></div>
    ${wins.length?`<div class="winner">★ Bingo on call ${wins.at(-1).at}!</div><div class="list">${entries(wins)}</div>`:'<p>Winning cards will appear here automatically, including ties.</p>'}
    <button class="chip" id="players">${count} player${count===1?'':'s'} joined ›</button>
    ${wins.length&&!done?'<button id="next">Start next round</button>':''}
  </section></section>`
  $('#invite').onclick=invite
  $('#history').onclick=()=>numbers()
  if($('#draw')){$('#draw').disabled=!count;$('#draw').onclick=()=>action('draw')}
  if($('#manual'))$('#manual').onclick=()=>numbers(true)
  if($('#next'))$('#next').onclick=()=>confirmRound(true)
  if($('#end'))$('#end').onclick=()=>confirmRound(false)
  if($('.list'))$('.list').onclick=view
  $('#players').onclick=async()=>{
    try{update(await send('status'))}catch{toast('Showing last synced roster')}
    show(`<h2>Players (${roster.length})</h2><div class="list">${entries(roster)||'Share the invite to get started.'}</div>`)
    $('article .list').onclick=view
  }
}
function renderPlayer(){
  const {calls,round,won,ended}=state
  const auto=!!read('auto')
  const wonAt=won.find(w=>w.id===player.id)?.at
  if(auto)marks=new Set(calls)
  store('marks:'+room+':'+round,[...marks])
  app.innerHTML=`<section class="play">
  <div class="bar"><strong>Game ${room} · Round ${round}</strong>${indicator()}</div>
  <div class="row">${historyRow()}<button id="history" class="chip">All (${calls.length})</button></div>
  ${wonAt?`<div class="winner" role="status"><h2>★ Bingo! ★</h2>You won on call ${wonAt}. Your host can see it.</div>`:ended?'<h3 class="center">Round complete</h3>':''}
  <div class="panel card">${board(player,marks,true)}</div>
  <div class="row"><strong>#${player.id} · ${escape(player.name)}</strong><button class="chip" id="auto" aria-pressed="${auto}">Auto-mark ${auto?'on':'off'}</button></div>
  <p class="center">${auto?'Called numbers are marked automatically.':'Tap purple numbers to mark them.'}<br>Every bingo goes straight to the host.</p>
  </section>`
  $('#auto').onclick=()=>{store('auto',!auto);renderPlayer()}
  $('#history').onclick=()=>numbers()
  $('.board').onclick=e=>{
    const n=Number(e.target.dataset.cell)
    if(!n)return
    if(!calls.includes(n))return toast(label(n)+' hasn’t been called yet.')
    if(auto)return toast('Turn off auto-mark to mark by hand.')
    if(marks.has(n))marks.delete(n);else marks.add(n)
    renderPlayer()
  }
}
landing()
if(params.has('host'))start(true,params.get('host'))
else if(params.has('join')){
  try{if(read('player:'+params.get('join')))start(false,params.get('join'))}catch{}
}
