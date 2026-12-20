import {DurableObject} from 'cloudflare:workers'
import {makeCard,draw,winners} from '../lib/rules.js'
const prod='https://arnayg.github.io'
const allowed = origin => origin===prod || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)
const reply = (data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}})
const fail = (message,status=400)=>reply({error:message},status)
const valid = key=>typeof key==='string' && /^[a-f0-9-]{36}$/.test(key)
const life=24*3600*1000

export default {
  async fetch(req,env){
    const origin=req.headers.get('Origin')
    if(origin && !allowed(origin))return fail('Origin rejected.',403)
    const path=new URL(req.url).pathname.slice(1)
    if(!path)return reply({service:'Bingo Club',version:1})
    if(!/^\d{6}$/.test(path))return fail('Enter a six-digit game code.')
    const stub=env.ROOM.get(env.ROOM.idFromName(path))
    const res=await stub.fetch(req)
    if(res.status===101)return res
    const out=new Response(res.body,res)
    out.headers.set('Access-Control-Allow-Origin',origin||prod)
    return out
  }
}
export class Room extends DurableObject {
  constructor(ctx,env){
    super(ctx,env)
    this.db=ctx.storage.kv
    this.game=this.db.get('game')
    this.players=new Map(ctx.storage.kv.list({prefix:'p:'}))
    this.deck=new Set([...this.players.values()].map(p=>p.card.join()))
  }
  alarm(){
    this.ctx.getWebSockets().forEach(ws=>ws.close(1000,'Game expired'))
    this.ctx.storage.deleteAll()
    this.game=undefined
    this.players.clear()
    this.deck.clear()
  }
  state(){
    const {calls,round,ended,won,revision}=this.game
    return {calls,round,ended,won,revision,count:this.players.size}
  }
  broadcast(joinOnly=false){
    const msg=JSON.stringify(this.state())
    for(const ws of this.ctx.getWebSockets(joinOnly?'host':undefined)){
      try{ws.send(msg)}catch{}
    }
  }
  async fetch(req){
    if(req.headers.get('Upgrade')==='websocket'){
      if(!this.game)return fail('Game not found.',404)
      const [client,ws]=Object.values(new WebSocketPair())
      const isHost=new URL(req.url).searchParams.has('watch')
      this.ctx.acceptWebSocket(ws,isHost?['host']:['player'])
      ws.send(JSON.stringify(this.state()))
      return new Response(null,{status:101,webSocket:client})
    }
    if(req.method!=='POST'||Number(req.headers.get('content-length'))>1024)return fail('Invalid request.')
    const body=await req.text()
    if(body.length>1024)return fail('Request too large.')
    let data
    try{data=JSON.parse(body)}catch{return fail('Invalid request.')}
    if(!valid(data?.key))return fail('Invalid session.')
    const {key,op}=data
    if(op==='create'&&!this.game){
      this.game={host:key,calls:[],won:[],ended:false,round:1,revision:0}
      this.db.put('game',this.game)
      this.ctx.storage.setAlarm(Date.now()+life)
    }
    const g=this.game
    if(!g)return fail('Game not found. Check the code with your host.',404)
    if(op==='join'){
      let p=this.players.get('p:'+key)
      if(!p){
        if(g.ended||g.calls.length)return fail('This round has started. Join before the next first call.')
        if(this.players.size>=750)return fail('This room is full.')
        const name=typeof data.name==='string'?data.name.trim().replace(/\s+/g,' ').slice(0,24):''
        if(!name)return fail('Choose a nickname.')
        let card
        do{card=makeCard()}while(this.deck.has(card.join()))
        this.deck.add(card.join())
        p={id:this.players.size+1,name,card}
        this.players.set('p:'+key,p)
        this.db.put('p:'+key,p)
        this.broadcast(true)
      }
      return reply({...this.state(),player:p})
    }
    if(g.host!==key)return fail('Only the host can do that.',403)
    if(['draw','next','end'].includes(op)){
      if(g.revision!==data.revision)return fail('Game changed. Try again.',409)
      if(op==='next'){
        g.calls=[];g.ended=false;g.won=[];g.round++
      }else if(op==='end'){
        g.ended=true
      }else{
        if(g.ended||!this.players.size)return fail('Wait for players to join.')
        let n
        try{n=draw(g.calls,data.number)}catch(e){return fail(e.message)}
        g.calls.push(n)
        const fresh=winners([...this.players.values()].filter(p=>!g.won.some(w=>w.id===p.id)),g.calls)
        for(const id of fresh)g.won.push({id,at:g.calls.length})
      }
      g.revision++
      this.db.put('game',g)
      this.broadcast()
    }
    return reply({...this.state(),roster:[...this.players.values()].filter(p=>p.id>(Number(data.after)||0)).sort((a,b)=>a.id-b.id)})
  }
  webSocketMessage(ws,msg){if(msg==='sync')ws.send(JSON.stringify(this.state()))}
  webSocketClose(ws,code){ws.close(code===1000?1000:1001)}
  webSocketError(ws){ws.close(1011)}
}
