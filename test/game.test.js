import test from 'node:test'
import assert from 'node:assert/strict'
import {range,win,makeCard,lines,draw,winners} from '../lib/rules.js'
import handler from '../api/game.js'
import {neon} from '@neondatabase/serverless'
import {createHash} from 'node:crypto'
test('75 unique calls, 12 winning lines and a free center',()=>{
  const calls=[]
  for(let i=0;i<75;i++)calls.push(draw(calls))
  assert.equal(new Set(calls).size,75)
  assert.throws(()=>draw(calls))
  const c=makeCard()
  for(const line of lines){
    const nums=line.map(i=>c[i]).filter(Boolean)
    assert(!win(c,new Set(nums.slice(1))))
    assert.deepEqual(win(c,new Set(nums)),line)
  }
})
test('500 cards and ties through all calls',()=>{
  const players=range(500).map(id=>({id,card:makeCard()}))
  const calls=range(75).map(i=>i+1)
  assert.equal(new Set(players.map(p=>p.card.join())).size,500)
  assert.equal(winners(players,calls).length,500)
  assert.deepEqual(winners(players,[]),[])
  const tied=[players[0],{...players[0],id:1}]
  assert.deepEqual(winners(tied,players[0].card.slice(0,5)),[0,1])
})
test('Neon room handles 500 players, ties, host controls and a new round',{skip:!process.env.BINGO_TEST_DB},async t=>{
  const room=String(Math.floor(100000+Math.random()*900000))
  const host=crypto.randomUUID()
  const sql=neon(process.env.DATABASE_URL)
  const hash=createHash('sha256').update(host).digest('hex')
  t.after(async()=>{await sql`DELETE FROM bingo_rooms WHERE code=${room} AND host=${hash}`})
  const post=async(op,key=host,extra={},status=200)=>{
    const req={method:'POST',headers:{},query:{room},body:{op,key,...extra}}
    const res={setHeader(){},code:200,status(n){this.code=n;return this},json(data){this.data=data}}
    await handler(req,res)
    assert.equal(res.code,status,res.data.error)
    return res.data
  }
  await post('create')
  const keys=range(500).map(()=>crypto.randomUUID())
  const players=[]
  for(let j=0;j<500;j+=50){
    const batch=await Promise.all(keys.slice(j,j+50).map((k,i)=>post('join',k,{name:'Test '+(j+i)})))
    for(const {player:p} of batch){
      assert.equal(p.card[12],0)
      assert.equal(new Set(p.card).size,25)
      p.card.forEach((n,i)=>assert(i===12||Math.floor((n-1)/15)===i%5))
      players.push(p)
    }
  }
  assert.equal(new Set(players.map(p=>p.card.join())).size,500)
  assert.equal((await post('status')).roster.length,500)
  assert.equal((await post('status',host,{after:450})).roster.length,50)
  await post('draw',keys[0],{revision:0},403)
  const first=await post('draw',host,{revision:0})
  assert.equal(first.calls.length,1)
  await post('draw',host,{revision:0},409)
  await post('draw',host,{revision:1,number:first.calls[0]},400)
  await post('join',crypto.randomUUID(),{name:'late'},400)
  assert.deepEqual((await post('join',keys[0])).player,players[0])
  let state=first
  for(let i=1;i<75;i++){
    state=await post('draw',host,{revision:i,after:500})
    assert.deepEqual(state.won.map(w=>w.id).sort(),winners(players,state.calls).sort())
  }
  assert.equal(state.won.length,500)
  assert.deepEqual((await post('next',host,{revision:75})).won,[])
  assert.equal((await post('join',crypto.randomUUID(),{name:'next'})).count,501)
})
