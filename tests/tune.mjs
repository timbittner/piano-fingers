import { fingerHand, WEIGHTS } from '../src/fingering.js'
import { scales, passages } from './reference.mjs'
import { score } from './bench.mjs'
let seed=7; const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648
const train=scales.filter((_,i)=>i%2===0), test=scales.filter((_,i)=>i%2)
const ptrain=passages.filter((_,i)=>i%2===0), ptest=passages.filter((_,i)=>i%2)
const keys=Object.keys(WEIGHTS).filter(k=>!['pattern','figure','chord','octave'].includes(k)), base={...WEIGHTS}
const val=(W,a,b)=>{const o={weights:{...W,pattern:0}};return score(a,o).pct*.6+score(b,o).pct*.4}
const reg=W=>keys.reduce((q,k)=>q+Math.abs(Math.log((W[k]+.1)/(base[k]+.1))),0)*.12
let best={...base},bv=val(best,train,ptrain)
const N=+process.argv[2]||2500
for(let i=0;i<N;i++){
  const W={...best}, n=1+Math.floor(rnd()*3)
  for(let j=0;j<n;j++){const k=keys[Math.floor(rnd()*keys.length)];W[k]=Math.max(0,+((W[k]+.05)*Math.exp((rnd()-.5)*1.6)-.05).toFixed(2))}
  const v=val(W,train,ptrain)-reg(W)
  if(v>bv){bv=v;best=W}
}
console.log(JSON.stringify(best)); const o={weights:{...best,pattern:0}}
console.log('Abstimmung',score(train,o),score(ptrain,o),'Test',score(test,o,true),score(ptest,o,true))
