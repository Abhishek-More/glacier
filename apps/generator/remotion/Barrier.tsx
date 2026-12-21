import type { Script } from '../src/script';

export type BeautyShot = Extract<Script, { niche: 'beauty' }>['beats'][number]['visual'];

export function ease(x: number) {
  const p = Math.min(1, Math.max(0, x));
  return p*p*(3-2*p);
}

const pool = [0, 1, 2, 3, 4];
const bricks = [-2, -1, 0, 1];
const rows = [0, 1, 2];

export function Barrier({ time, camera, p }: { time: number; camera: BeautyShot['camera']; p: number }) {
  const rising = camera === 'city';
  const cells = camera === 'cells';
  const lipids = camera === 'lipids';
  const damage = camera === 'escape';
  const repair = camera === 'repair';
  const seal = camera === 'seal';
  const open = damage ? ease((p-.21)*3) : repair ? 1-ease((p-.06)*1.45) : 0;
  const gold = lipids ? ease((p-.14)*1.8) : cells || rising ? 0 : 1;
  const shine = lipids ? ease((p-.36)*2) : repair ? 1-open : 0;
  const point = cells ? ease(p*4)*(1-ease((p-.78)*5)) : 0;
  return <g strokeWidth="5.5">
    <ellipse cx="360" cy="985" rx="261" ry="17" stroke="none" fill="#f5e9d6"/>
    {pool.map(i => <use href="#buddy" key={i} transform={`translate(${147+i*106+7*Math.sin(time*2+i)} ${928+Math.sin(time*3+i*2)*11}) scale(${.72+.16*Math.cos(i*3)+.09*Math.sin(time*4+i)})`}/>)}
    {[-1,1].map(side => <g key={side} transform={`translate(${side*open*56} 0)`}>
      <path d={side===-1 ? 'M382 623H118Q93 623 93 648V839Q93 865 118 865H382V783H334V704H382Z' : 'M382 623H602Q627 623 627 648V839Q627 865 602 865H382V783H334V704H382Z'} fill="#ffbc53" opacity={gold} stroke="none"/>
      {rows.map(row => bricks.filter(col => (col<0?-1:1) === side).map(col => {
        const start = 360+col*132;
        const shift = row===1 ? -26 : 22;
        const x = start+6+(col===-2 ? 0 : shift);
        const width = 120+(col===-2 ? shift : col===1 ? -shift : 0);
        const focus = row===0 && col===-2;
        const drop = rising ? 1-ease((p-.11*(2-row)-.06*(col+2))*3.5) : 0;
        const lift = focus ? 27*point : 0;
        const wiggle = damage ? Math.sin(p*55)*3*Math.sin(open*Math.PI) : 0;
        return <g key={`${row}:${col}`} opacity={1-drop} transform={`translate(${x+wiggle} ${630+79*row-136*drop-lift}) rotate(${side*open*(1-row)*5} ${width/2} 36)`}>
          <rect width={width} height="68" rx="18" fill={focus && cells ? '#ffa563' : (col+row)%2 ? '#ffcab4' : '#ffdcc4'}/>
          <path d="M14 24Q14 14 27 14" stroke="#fff1db" fill="none" strokeWidth="6"/>
          {(focus || (row===1 && col===1) || (row===2 && col===-2)) && <g transform={`translate(${width/2} 37)`} fill="#492d25" strokeWidth="4">
            <circle cx="-19" r="2.4"/><circle cx="19" r="2.4"/>
            {open>.35 ? <ellipse cy="5" rx="3" ry="5"/> : <path d="M-7 3Q0 13 7 3" fill="none"/>}
          </g>}
        </g>;
      }))}
    </g>)}
    {point>0 && <g transform={`translate(156 ${576-8*Math.sin(time*7)}) scale(${point})`} stroke="#d66a31" fill="none" strokeWidth="7">
      <path d="M-36 -10L-51 -31M-3 -18L-4 -48M31 -12L48 -37"/>
    </g>}
    {shine>0 && rows.map(i => <use key={i} href="#star" transform={`translate(${160+i*100+shine*190} ${704+79*i}) scale(${(.65+.27*Math.sin(time*6+i))*shine})`}/>)}
    {open>0 && pool.map(i => {
      const f = (time*.45 + i*.2)%1;
      const y = 905-578*f;
      const x = 382-48*ease((y-680)/50)+48*ease((y-765)/45)+Math.max(0,f-.53)*215*Math.sin(i*5);
      const appear = damage ? ease((p-.33)*5-f*1.75) : 1-ease(p*2-f*.76);
      return <use href="#buddy" key={i} transform={`translate(${x} ${y}) rotate(${15*Math.sin(time*5+i)}) scale(${.62*appear*ease((1-f)*7)})`}/>;
    })}
    {seal && <g>
      <path d="M89 613Q164 582 234 601T380 599T510 601T631 599" strokeWidth="46" fill="none" pathLength="1" strokeDasharray={`${ease(p*1.45)} 1`}/>
      <path d="M89 613Q164 582 234 601T380 599T510 601T631 599" stroke="#fffefa" strokeWidth="35" fill="none" pathLength="1" strokeDasharray={`${ease(p*1.45)} 1`}/>
      <use href="#star" transform={`translate(${89+542*ease(p*1.45)} 573) scale(${1+.25*Math.sin(12*time)})`}/>
    </g>}
  </g>;
}
