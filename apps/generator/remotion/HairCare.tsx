import { ease } from './Barrier';
import { PuppyHead } from './Vanity';

const ink = '#492d25';
const fur = '#fffefa';
const mint = '#aee2c8';
const plum = '#cbb8f2';
const strands = [0, 1, 2, 3, 4];
const bubbles = [...strands, 5, 6, 7, 8];

function Foam({ x, y, time }: { x: number; y: number; time: number }) {
  return <g transform={`translate(${x} ${y})`} strokeWidth="4">
    {bubbles.map(i => <circle key={i} cx={i*20-80} cy={10*Math.sin(time*5+i)-i%2*19} r={22+i%3*5} fill={i%2 ? fur : '#d5f3fa'}/>)}
    <path d="M-97 4l6 -8m46 -17l9 -6m71 -4l7 -7m42 38l6 -6" stroke="white" strokeWidth="9"/>
  </g>;
}

function Scalp({ lather, time, p }: { lather: boolean; time: number; p: number }) {
  const part = lather ? ease(p*3) : 0;
  return <g>
    <rect x="46" y="689" width="628" height="242" rx="48" fill="#ffd7ba"/>
    <path d="M49 788Q109 759 170 785T299 785T428 785T557 785T670 785V874Q670 927 621 927H98Q50 927 50 875Z" fill="#f6ac99" stroke="none"/>
    {strands.map(i => {
      const x = 117+i*121;
      const bend = 26*Math.sin(time*2+i) + (i<2 ? -1 : 1)*part*50;
      return <g key={i} transform={`translate(${x} 693)`}>
        <path d="M-26 -2Q-29 39 -41 101C-52 192 51 192 39 116Q24 47 26 -2" fill="#ffebda"/>
        <path d={`M-13 106Q-6 -55 ${bend-14} -256Q${bend} -286 ${bend+14} -256Q20 -72 15 106C20 142 -20 142 -13 106Z`} fill="#b9794e"/>
        {!lather && <g transform={`translate(37 ${-8-150*((p*1.35+i*.23)%1)}) rotate(${time*41+i*68})`}>
          <path d="M-20 1L-9 -13L13 -9L20 5L-2 15Z" fill={fur} strokeWidth="4"/>
        </g>}
      </g>;
    })}
    {lather && <>
      {[0,1,2].map(i => <Foam key={i} x={170+i*194} y={461+195*ease((p-.15-i*.06)*3)} time={time+i}/>)}
      {[-1,1].map(sign => <g key={sign} transform={`translate(${360+sign*(65+115*part+16*Math.sin(11*time))} ${441+125*ease(p*3)}) rotate(${-sign*21})`}>
        <rect x="-64" y="-136" width="128" height="187" rx="59" fill={fur}/>
        <path d="M-22 42V18M22 42V18"/>
      </g>)}
    </>}
  </g>;
}

function Cuticle({ rubbing, p, time }: { rubbing: boolean; p: number; time: number }) {
  const x = rubbing ? 153*Math.cos(time*6) : 0;
  return <g transform={`rotate(-12 360 650) translate(0 ${rubbing ? 22 : 0})`}>
    <rect x="56" y="567" width="608" height="191" rx="95" fill="#b87047"/>
    {bubbles.map(i => {
      const lift = rubbing && i%2 ? 62*ease((p-i*.045)*2.7) : 0;
      return <g key={i} transform={`translate(${578-i*57} 573)`}>
        <path d={`M-27 8Q1 -6 46 ${-lift}Q-1 82 50 173Q1 192 -31 172Q-64 80 -27 8Z`} fill={i%2 ? '#e2a270' : '#f6bd86'} strokeWidth="5"/>
        <path d={`M-15 31L14 ${25-lift*.66}`} stroke="#ffe1b8" strokeWidth="11"/>
      </g>;
    })}
    {rubbing ? <g transform={`translate(${360+x} ${392+87*ease(p*4)})`}>
      <rect x="-151" y="-77" width="302" height="121" rx="34" fill={plum}/>
      {bubbles.map(i => <path key={i} transform={`translate(${i*31-123} 43)`} d="M-12 0V29Q-12 60 11 39V0" fill="#ecdcff" strokeWidth="5"/>)}
      <path d="M-100 -32H100M-80 -52L-100 -32L-80 -12M80 -52L100 -32L80 -12"/>
    </g> : <g transform={`translate(${535-302*ease(p)} 487)`}>
      <path d="M0 -24V56L-21 36M0 56L21 36" stroke="#ca653a" strokeWidth="10"/>
    </g>}
    <text x="360" y="880" fill={ink} stroke="none" fontSize="42">{rubbing ? 'Lifted edges' : 'Overlapping scales'}</text>
  </g>;
}

function Bottle({ time, p }: { time: number; p: number }) {
  const turn = ease((p-.12)*4);
  return <g transform={`translate(279 ${666+8*Math.sin(time*3)}) rotate(-7)`}>
    <rect x="-67" y="-248" width="134" height="72" rx="18" fill="#78bea3"/>
    <rect x="-139" y="-191" width="278" height="427" rx="68" fill={mint}/>
    <rect x="-115" y="-110" width="230" height="276" rx="23" fill={fur}/>
    <text y="-44" stroke="none" fill={ink} fontSize="33">Directions</text>
    {strands.map(i => <path key={i} d={`M-80 ${i*29-4}h${i===4 ? 79 : 160}`} stroke="#bb9e8b"/>)}
    <g transform={`translate(206 51) scale(${turn})`}>
      <rect x="-24" y="-147" width="48" height="40" rx="10" fill="#f6af54"/>
      <circle r="117" fill="#ffd681"/><circle r="94" fill={fur}/>
      {strands.concat(5).map(i => <path key={i} d="M0 -74V-64" transform={`rotate(${i*60})`}/>)}
      <path d="M0 0V-54" transform={`rotate(${p*360})`} strokeWidth="11"/><circle r="7" fill={ink}/>
    </g>
  </g>;
}

export function HairCare({ camera, step, time, p }: { camera: string; step: number; time: number; p: number }) {
  const shampoo = camera === 'scalp-shampoo';
  if (step===3 || step===4) return shampoo ? <Scalp lather={step===4} time={time} p={p}/> : <Cuticle rubbing={step===4} time={time} p={p}/>;
  if (shampoo && step===5) return <Bottle time={time} p={p}/>;
  const rub = !shampoo && step===2;
  const press = !shampoo && step===5;
  const tilt = rub ? 7*Math.sin(time*17) : 3*Math.sin(time*3);
  const squeeze = .5-.5*Math.cos(p*Math.PI*4);
  return <g fill={fur}>
    <ellipse cx="357" cy="958" rx="244" ry="25" fill="#f4e5d0" stroke="none"/>
    <path d="M216 714Q127 777 151 847L203 857L205 932Q351 970 509 932L513 857L564 847Q600 777 503 714Z" fill={shampoo && step===1 ? '#373443' : mint}/>
    <PuppyHead time={time} tilt={tilt} mood={step===6 || (!shampoo && step===1) ? 'happy' : step===2 ? 'surprised' : 'worried'} damp={step===2 ? 1 : 0}/>
    {shampoo && step===1 && Array.from({length:26},(_,i) => {
      const fall = Math.min(1, p*2.2 - (i%8)*.16);
      if (fall<0) return null;
      const x = 356+(i%2 ? 1 : -1)*(62+i*43%136);
      return <rect key={i} x="-8" y="-6" width="17" height="13" rx="4" stroke="#bdaba6" strokeWidth="2" transform={`translate(${x+17*Math.sin(fall*9+i)} ${478+fall*(320+i*31%120)}) rotate(${i*77+fall*260})`}/>;
    })}
    {(shampoo && step===2 || press) && <g>
      <path d="M164 548Q129 706 243 789Q287 841 206 928Q387 919 331 790Q194 654 229 509" fill="#cc915d"/>
      <path d="M184 596Q188 701 279 789Q326 853 257 906" fill="none" stroke="#f6c896"/>
      {press ? <g transform={`translate(273 814) scale(${1-.24*squeeze} 1)`}>
        <path d="M-136 -40L-69 -87Q0 -22 69 -87L136 -40L105 20L74 5V100H-74V5L-105 20Z" fill={fur}/>
        <path d="M-67 79H67" stroke={plum}/>
        {[-1,0,1].map(i=><use key={i} href="#water" transform={`translate(${i*39} ${107+73*squeeze}) scale(${.4*Math.sin(squeeze*3.14)})`}/>)}
      </g> : <Foam x={270} y={812+12*Math.sin(time*6)} time={time}/>}
      {[-1,1].map(i=><ellipse key={i} cx={273+i*(117-32*squeeze)} cy={818+9*Math.sin(time*6)} rx="43" ry="49"/>)}
    </g>}
    {!shampoo && step===1 && <g transform={`translate(345 ${823+9*Math.sin(time*5)})`}>
      <rect x="-130" y="-49" width="260" height="142" rx="36" fill="#fda8ba"/>
      <rect x="-137" y="-70" width="274" height="47" rx="16" fill="#ffdfdc"/>
      <text y="44" fill={ink} stroke="none" fontSize="39">Hair mask</text>
      <g transform={`translate(155 -39) rotate(${12+8*Math.sin(time*5)})`}><path d="M-74 0L-38 -46H84V46H-38Z" fill="#ffdf90"/><text x="15" y="16" fontSize="50" stroke="none" fill={ink}>$40</text></g>
    </g>}
    {rub && <g transform={`translate(${358+68*Math.sin(time*17)} ${466+16*Math.cos(time*17)}) rotate(${tilt})`}>
      <rect x="-233" y="-69" width="466" height="161" rx="55" fill={plum}/>
      {[-1,1].map(i=><g key={i} transform={`scale(${i} 1)`}><path d="M156 -61V85M182 -59V82" stroke={fur} strokeWidth="10"/><ellipse cx="225" cy="47" rx="42" ry="55"/><use href="#water" transform={`translate(256 ${131+140*((time*2)%1)}) scale(.45)`}/></g>)}
    </g>}
    {!shampoo && step===6 && <g transform={`rotate(${tilt} 357 709)`}>
      <path d="M133 588C75 329 529 262 590 483Q610 528 564 592Q521 521 366 483Q246 506 133 588Z" fill={plum}/>
      <path d="M133 588Q105 452 441 363C568 327 533 470 402 486Q235 524 133 588Z" fill="#e1d3ff"/>
      <path d="M194 510Q230 464 404 409" stroke={fur} strokeWidth="14" fill="none"/>
      {strands.map(i => <use key={i} href="#water" transform={`translate(${198+81*i} ${524-57*ease(p*3)}) scale(${.4*(1-ease(p*3))})`}/>)}
    </g>}
    {shampoo && step===6 && <>
      <g transform={`translate(357 ${830+6*Math.sin(time*3)})`}><rect x="-41" y="-92" width="82" height="36" rx="9" fill="#6cae97"/><rect x="-68" y="-64" width="136" height="169" rx="30" fill={mint}/><use href="#water" transform="translate(0 23) scale(.74)"/><ellipse cx="-72" cy="37" rx="40" ry="34"/><ellipse cx="72" cy="37" rx="40" ry="34"/></g>
      {bubbles.map(i=><use key={i} href="#water" transform={`translate(${135+54*i} ${341+ease(p*2)*526}) scale(${(.32+.12*(i%2))*(1-ease(p*2))})`}/>)}
    </>}
    {step===6 && [-1,1].map(i=><use key={i} href="#star" transform={`translate(${356+i*233} 735) scale(${.8+.22*Math.cos(time*6+i)})`}/>)}
  </g>;
}
