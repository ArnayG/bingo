import {neon} from '@neondatabase/serverless'
export default async function expire(req,res){
  if(!process.env.CRON_SECRET || req.headers.authorization!=='Bearer '+process.env.CRON_SECRET)return res.status(403).end()
  await neon(process.env.DATABASE_URL)`DELETE FROM bingo_rooms WHERE expires<=now()`
  res.status(204).end()
}
