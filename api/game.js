import {neon} from '@neondatabase/serverless'
import {createHash} from 'node:crypto'
import {makeCard,draw,winners} from '../lib/rules.js'

const pages='https://arnayg.github.io'
const fail=(res,error,status=400)=>res.status(status).json({error})
const state=({game,count,revision})=>({...game,count,revision})
const missing='Game not found. Check the code with your host.'

export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store')
  const origin=req.headers.origin
  if(origin && origin!==pages && origin!=='https://'+req.headers.host && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin))
    return fail(res,'Origin rejected.',403)
  res.setHeader('Access-Control-Allow-Origin',origin||pages)
  res.setHeader('Vary','Origin')
  const code=req.query.room
  if(typeof code!=='string'||!/^\d{6}$/.test(code))return fail(res,'Enter a six-digit game code.')
  try{
    const sql=neon(process.env.DATABASE_URL)
    if(req.method==='GET'){
      const [row]=await sql`SELECT game,count,revision FROM bingo_rooms WHERE code=${code} AND expires>now()`
      if(!row)return fail(res,missing,404)
      res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage=2')
      return res.json(state(row))
    }
    if(req.method!=='POST'||Number(req.headers['content-length'])>1024)return fail(res,'Invalid request.')
    let data
    try{data=typeof req.body==='string'?JSON.parse(req.body):req.body}catch{return fail(res,'Invalid request.')}
    if(typeof data?.key!=='string'||!/^[a-f0-9-]{36}$/.test(data.key))return fail(res,'Invalid session.')
    const {op,key}=data
    const token=createHash('sha256').update(key).digest('hex')
    if(op==='join'){
      const name=typeof data.name==='string'?data.name.trim().replace(/\s+/g,' ').slice(0,24):''
      const [{result}]=await sql`SELECT bingo_join(${code},${token},${name},${JSON.stringify(makeCard())}::jsonb) AS result`
      return result.error?fail(res,result.error,result.status):res.json(result)
    }
    if(op==='create'){
      await sql`INSERT INTO bingo_rooms(code,host) VALUES(${code},${token}) ON CONFLICT DO NOTHING`
    }
    let [row]=await sql`SELECT * FROM bingo_rooms WHERE code=${code} AND expires>now()`
    if(!row)return fail(res,missing,404)
    if(row.host!==token)return fail(res,'Only the host can do that.',403)
    const g=row.game
    const after=Number.isSafeInteger(data.after)?data.after:0
    const roster=await sql`SELECT id,name,card FROM bingo_cards WHERE code=${code} AND id>${op==='draw'?0:after} ORDER BY id`
    if(['draw','next','end'].includes(op)){
      if(row.revision!==data.revision)return fail(res,'Game changed. Try again.',409)
      if(op==='next'){
        g.calls=[];g.ended=false;g.won=[];g.round++
      }else if(op==='end'){
        g.ended=true
      }else{
        if(g.ended||!row.count)return fail(res,'Wait for players to join.')
        try{g.calls.push(draw(g.calls,data.number))}catch(e){return fail(res,e.message)}
        const already=new Set(g.won.map(w=>w.id))
        for(const id of winners(roster,g.calls))if(!already.has(id))g.won.push({id,at:g.calls.length})
      }
      const [saved]=await sql`UPDATE bingo_rooms SET revision=revision+1,game=${JSON.stringify(g)}::jsonb
        WHERE code=${code} AND host=${token} AND revision=${row.revision} AND count=${row.count} AND expires>now()
        RETURNING game,count,revision`
      if(!saved)return fail(res,'Players or calls changed. Try again.',409)
      row=saved
    }
    return res.json({...state(row),roster:roster.filter(p=>p.id>after)})
  }catch(e){
    console.error('Bingo request failed',e.code||e.name)
    return fail(res,'Can’t reach the game. Please retry.',503)
  }
}
