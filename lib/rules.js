export const range = n => Array.from({length:n},(_,i)=>i)
export const label = n => 'BINGO'[Math.floor((n-1)/15)] + n
export const lines = [
  ...range(5).map(i=>range(5).map(j=>5*i+j)),
  ...range(5).map(i=>range(5).map(j=>5*j+i)),
  [0,6,12,18,24],[4,8,12,16,20]
]
export function makeCard(){
  const card = []
  for(let i=0;i<5;i++){
    const pool=range(15).map(j=>i*15+j+1)
    for(let j=0;j<5;j++) card[j*5+i]=pool.splice(Math.floor(Math.random()*pool.length),1)[0]
  }
  card[12]=0
  return card
}
export function win(card,called){
  return lines.find(line=>line.every(i=>!card[i] || called.has(card[i])))
}
export function draw(calls,requested){
  const left=range(75).map(i=>i+1).filter(n=>!calls.includes(n))
  const number=requested??left[Math.floor(Math.random()*left.length)]
  if(!left.includes(number)) throw Error('Pick an uncalled number.')
  return number
}
export function winners(players,calls){
  const called=new Set(calls)
  return players.filter(p=>win(p.card,called)).map(p=>p.id)
}
