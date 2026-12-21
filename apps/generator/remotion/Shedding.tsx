import { ease } from './Barrier';
import { PuppyHead } from './Vanity';

const ink = '#492d25';
const fur = '#fffefa';
const mint = '#aee2c8';
const hair = '#b9794e';
const towel = '#fda8ba';
const ids = [0, 1, 2, 3, 4];
const body = 'M216 714Q127 777 151 847L203 857L205 932Q351 970 509 932L513 857L564 847Q600 777 503 714Z';
const tiles = ids.concat(5, 6, 7).map(k => `M${115+k*75} 322V960M40 ${390+k*75}H665`).join('');
type Mood = 'worried' | 'happy' | 'curious' | 'surprised';
type Face = 'calm' | 'scared' | 'grumpy' | 'happy';

function Apricot({ x, y, s, time, tilt, mood, robe, damp = 0 }: {
  x: number; y: number; s: number; time: number; tilt: number; mood: Mood; robe: string; damp?: number;
}) {
  return <g transform={`translate(${x} ${y}) scale(${s}) translate(-357 -820)`} strokeWidth={6.8/s} fill={fur}>
    <path d={body} fill={robe}/>
    <PuppyHead time={time} tilt={tilt} mood={mood} damp={damp}/>
  </g>;
}

function Bottle({ face, peel }: { face: Face; peel?: number }) {
  const big = face === 'scared' ? 7 : 5;
  return <g fill={fur}>
    <path d="M-6 -100V-124H32V-116" strokeWidth="9"/>
    <rect x="-24" y="-108" width="48" height="26" rx="8" fill="#6cae97"/>
    <rect x="-54" y="-86" width="108" height="182" rx="32" fill={mint}/>
    <rect x="-38" y="-46" width="76" height="96" rx="16"/>
    <g strokeWidth="4.5">
      {face === 'happy' ? <path d="M-22 -8Q-15 -18 -8 -8M8 -8Q15 -18 22 -8"/> :
        <g fill={ink} stroke="none"><circle cx="-15" cy="-8" r={big}/><circle cx="15" cy="-8" r={big}/></g>}
      {face === 'grumpy' && <path d="M-25 -25L-8 -19M25 -25L8 -19"/>}
      {face === 'scared' ? <ellipse cy="20" rx="8" ry="11" fill="#ffb18d"/> :
        <path d={face === 'grumpy' ? 'M-10 24Q0 15 10 24' : 'M-11 16Q0 27 11 16'}/>}
    </g>
    {peel !== undefined && <g transform={`translate(${40*peel} ${360*peel}) rotate(${150*peel} 0 -116)`} opacity={1-ease((peel-.6)*2.5)} fill="#ffe17a" strokeWidth="5">
      <path d="M-4 -116Q-42 -116 -52 -68Q-30 -88 -10 -102Z"/><path d="M4 -116Q42 -116 52 -68Q30 -88 10 -102Z"/>
      <path d="M-5 -116Q-8 -86 0 -70Q9 -88 5 -116Z"/><path d="M0 -116V-132"/>
    </g>}
  </g>;
}

function Bin({ front }: { front: boolean }) {
  return front ? <g fill="#c7d3dd">
    <path d="M-94 0A94 18 0 0 0 94 0L72 175H-72Z"/>
    <path d="M-40 44L-34 146M0 44V146M40 44L34 146" stroke="#9db0bf"/>
  </g> : <ellipse rx="94" ry="18" fill="#6a5550"/>;
}

function Shower({ time, p }: { time: number; p: number }) {
  const c = ease(p*3.5);
  const size = .42 + .5*c + .03*c*Math.sin(time*9);
  const cy = 900 - 200*c;
  return <g>
    <path d={tiles} stroke="#d5ecf2" strokeWidth="3"/>
    <path d="M40 962H665"/>
    {Array.from({ length: 10 }, (_, i) => {
      const f = (time*1.3 + i*.1) % 1;
      return <use key={i} href="#water" transform={`translate(${138+(i*33-48)*f} ${425+535*f}) scale(.22)`}/>;
    })}
    <path d="M40 352H118Q138 352 138 372V382"/>
    <path d="M100 382H176L196 420H80Z" fill="#cfd8dc"/>
    <Apricot x={245} y={830} s={.75} time={time} tilt={3*Math.sin(time*3) + 5*c*Math.sin(time*22)*(1-ease((p-.5)*3))} mood="surprised" robe={fur} damp={1}/>
    <ellipse cx="160" cy="738" rx="32" ry="36" fill={fur}/>
    <g transform={`translate(530 ${cy}) rotate(${6*Math.sin(time*4)}) scale(${size})`} strokeWidth={6.8/size}>
      <path d="M-96 6C-118 -56 -54 -108 4 -98C66 -112 120 -56 102 4C122 64 58 110 0 98C-62 112 -120 62 -96 6Z" fill={hair}/>
      <path d="M-64 -40c14 -22 34 -22 40 0s30 22 42 0s30 -20 40 2M-74 8c14 -22 34 -22 40 0s30 22 42 0s30 -22 42 0s24 -14 30 0M-52 54c14 -20 34 -20 40 0s30 20 42 0s28 -16 36 2" stroke="#7a4a2e" strokeWidth={4.5/size}/>
      <path d="M100 -20c24 -14 40 0 36 22M-96 -18c-30 -6 -44 24 -30 44M20 -98c4 -30 30 -40 48 -26M-30 96c-6 28 -34 34 -46 20"/>
      {[-140, -110, -70, -40].map(a => <path key={a} opacity={c} transform={`rotate(${a})`} d={`M${125+6*Math.sin(time*12)} 0H${150+6*Math.sin(time*12)}`}/>)}
    </g>
    <ellipse cx="524" cy={cy+92*size} rx="36" ry="30" fill={fur}/>
  </g>;
}

function Trash({ step, time, p }: { step: number; time: number; p: number }) {
  if (step === 2) {
    const t = Math.min(1, Math.max(0, (p-.42)/.32));
    const u = 1-t;
    const held = p <= .42;
    const bx = held ? 470 : u*u*470 + 2*u*t*530 + t*t*565;
    const by = held ? 560 + 6*Math.sin(time*4) : u*u*560 + 2*u*t*300 + t*t*900;
    const land = p-.74;
    const wob = land > 0 ? 9*Math.sin(land*55)*Math.exp(-land*12) : 0;
    const star = Math.sin(Math.min(1, Math.max(0, land*7))*Math.PI);
    const swing = ease((p-.42)*8), rest = ease((p-.62)*5);
    const fury = 1-ease((p-.42)*8);
    const bottle = <g transform={`translate(${bx} ${by}) rotate(${held ? 5*Math.sin(time*18)*ease(p*5) : 420*t}) scale(.8)`} strokeWidth="8.5">
      <Bottle face={p < .12 ? 'calm' : 'scared'}/>
    </g>;
    return <g>
      <ellipse cx="240" cy="948" rx="170" ry="20" fill="#f4e5d0" stroke="none"/>
      <ellipse cx="565" cy="975" rx="104" ry="12" fill="#f4e5d0" stroke="none"/>
      <Apricot x={240} y={830} s={.72} time={time} robe={towel} mood={p < .8 ? 'worried' : 'happy'}
        tilt={7*ease(p*5) - 16*swing*(1-rest) + 2*Math.sin(time*3)}/>
      <ellipse cx={130} cy={845 + (p > .8 ? 6*Math.sin(time*12) : 0)} rx="32" ry="30" fill={fur}/>
      {fury > 0 && <path opacity={fury} transform={`translate(418 505) scale(${1+.15*Math.sin(time*12)})`} stroke="#e2574c" strokeWidth="7"
        d="M-18 -6Q-6 -6 -6 -18M6 -18Q6 -6 18 -6M18 6Q6 6 6 18M-6 18Q-6 6 -18 6"/>}
      <g transform={`rotate(${wob} 565 975)`}>
        <g transform="translate(565 800)"><Bin front={false}/></g>
        {t < 1 && bottle}
        <g transform="translate(565 800)"><Bin front/></g>
      </g>
      <ellipse cx={held ? bx-4 : 466 + 30*swing - 90*rest} cy={held ? by+70 : 630 - 110*swing + 230*rest} rx="34" ry="30" fill={fur}/>
      {[495, 628].map((x, i) => <use key={x} href="#star" transform={`translate(${x} ${770-i*8}) scale(${star*.75})`}/>)}
    </g>;
  }
  const dig = 1-ease((p-.15)*8);
  const rise = ease((p-.15)/.27);
  const bring = ease((p-.45)/.2);
  const sorry = ease((p-.6)*6);
  const forgive = ease((p-.82)*6);
  const out = p > .42;
  const bx = 565 - 145*bring, by = 900 - 250*rise + 180*bring;
  const bottle = <g transform={`translate(${bx} ${by}) rotate(${(1-bring)*6*Math.sin(time*5)}) scale(.85)`} strokeWidth="8">
    <Bottle face={forgive > .5 ? 'happy' : 'grumpy'} peel={ease((p-.42)*5)}/>
  </g>;
  // ponytail: floating mitten hands like HairCare, no arms
  const right = <ellipse cx={p < .15 ? 565 + 14*Math.sin(time*20) : bx + 46} cy={p < .15 ? 790 + 6*Math.cos(time*20) : by} rx="32" ry="30" fill={fur}/>;
  return <g>
    <ellipse cx="290" cy="948" rx="170" ry="20" fill="#f4e5d0" stroke="none"/>
    <ellipse cx="565" cy="975" rx="104" ry="12" fill="#f4e5d0" stroke="none"/>
    <Apricot x={290} y={830} s={.72} time={time} robe={towel} mood={forgive > .5 ? 'happy' : 'worried'}
      tilt={8*dig - 4 - 8*sorry + 2*Math.sin(time*3)}/>
    {forgive < 1 && <use href="#water" opacity={1-forgive} transform={`translate(448 ${560+5*Math.sin(time*4)}) scale(.3)`}/>}
    <g transform={`rotate(${3*Math.sin(time*25)*dig} 565 975)`}>
      <g transform="translate(565 800)"><Bin front={false}/></g>
      {!out && bottle}
      {!out && right}
      <g transform="translate(565 800)"><Bin front/></g>
    </g>
    {out && bottle}
    <ellipse cx={180 + (bx-46-180)*bring} cy={845 + (by-845)*bring} rx="32" ry="30" fill={fur}/>
    {out && right}
    <g transform={`translate(175 395) scale(${sorry})`}>
      <path d="M-84 -48H84Q110 -48 110 -14V4Q110 38 84 38H66L62 72L36 38H-84Q-110 38 -110 4V-14Q-110 -48 -84 -48Z" fill={fur}/>
      <text y="12" fontSize="44" fill={ink} stroke="none">Sorry!</text>
    </g>
    <path transform={`translate(500 ${690-30*forgive}) scale(${forgive*1.2})`} fill="#ff8fb7" strokeWidth="5"
      d="M0 18C-30 -4 -26 -30 -10 -30C-2 -30 0 -22 0 -18C0 -22 2 -30 10 -30C26 -30 30 -4 0 18Z"/>
  </g>;
}

function Page({ n }: { n: number }) {
  return <g>
    <path d="M-150 -100H150V134Q150 160 124 160H-124Q-150 160 -150 134Z" fill={fur}/>
    <g fill={ink} stroke="none">
      {n ? <><text y="56" fontSize="150">{n}</text><text y="128" fontSize="34">{n === 1 ? 'month ago' : 'months ago'}</text></> :
        <text y="56" fontSize="72">Today</text>}
    </g>
  </g>;
}

function Rewind({ time, p }: { time: number; p: number }) {
  const f = Math.min(3, p/.36*3);
  const n = Math.min(3, Math.floor(f));
  const mv = ease((p-.36)*13);
  const s = 1-.58*mv;
  const e = p < .54 ? 0 : p < .70 ? 1 : 2;
  const pop = ease((p-.38-.16*e)*25);
  const hop = 14*Math.sin(pop*Math.PI);
  return <g>
    {mv < 1 && <g opacity={1-mv} transform={`translate(360 560) rotate(${-time*160})`} stroke="#fa9350" strokeWidth="9">
      {[0, 180].map(r => <path key={r} transform={`rotate(${r})`} d="M0 -220A220 220 0 0 0 -220 0M-238 -18L-220 2L-202 -18"/>)}
    </g>}
    <g transform={`translate(${360-220*mv} ${560-140*mv}) scale(${s})`} strokeWidth={6.8/s}>
      <Page n={n}/>
      {n < 3 && <g transform={`translate(0 -100) scale(1 ${ease((f-n)*2)}) translate(0 100)`}><Page n={n+1}/></g>}
      <path d="M-150 -94V-134Q-150 -160 -124 -160H124Q150 -160 150 -134V-94Z" fill="#ff8f7a"/>
      <path d="M-90 -180V-140M90 -180V-140" strokeWidth={12/s}/>
    </g>
    {p > .36 && <g opacity={mv}>
      <g transform={`translate(380 ${700-hop}) scale(.58) translate(-357 -620)`} strokeWidth="11.7" fill={fur}>
        <path d={body} fill={towel}/>
        {e === 1 && <g>
          <path d="M660 300V940M620 300H700"/>
          <path d="M630 310H690V400Q690 424 660 424Q630 424 630 400Z" fill="#d5f3fa"/>
          <rect x="646" y="440" width="28" height="44" rx="8"/>
          <use href="#water" transform={`translate(660 ${448+30*((time*1.5)%1)}) scale(.16)`}/>
          <path d="M660 424V440M660 484Q660 640 560 720Q500 780 520 850" strokeWidth="7"/>
        </g>}
        {e === 2 && <g transform={`translate(357 ${190-60*(1-pop)})`}>
          <path d="M90 40L62 96H86L72 146L120 78H94L108 40Z" fill="#ffca60" strokeWidth="9" opacity={.7+.3*Math.sin(time*10)}/>
          <path d="M-120 40C-160 40 -160 -20 -110 -20C-110 -70 -30 -80 -10 -40C10 -90 100 -80 100 -20C150 -24 160 40 110 40Z" fill="#c9c3d6"/>
        </g>}
        <PuppyHead time={time} tilt={e === 2 ? 5*Math.sin(time*25) : 3*Math.sin(time*3)} mood={(['worried', 'curious', 'surprised'] as const)[e]}/>
        {e === 0 && <g>
          <g stroke="none" fill="#ff8a80" opacity={.7*pop}><ellipse cx="254" cy="671" rx="40" ry="25"/><ellipse cx="470" cy="657" rx="40" ry="25"/></g>
          <g transform={`translate(372 664) rotate(-28) scale(${pop})`}>
            <rect x="-6" y="-14" width="170" height="28" rx="14" fill={fur}/>
            <path d={`M0 0H${30+110*ease(pop*1.2)}`} stroke="#ff6b5b" strokeWidth="12"/>
            <circle r="19" fill="#ff6b5b"/>
            <path d="M70 -14V-4M100 -14V-4M130 -14V-4" strokeWidth="6"/>
          </g>
          {[[190, 470], [548, 455]].map(([x, y], i) => <path key={x} stroke="#ff6b5b" opacity={pop}
            transform={`translate(${x} ${y - 20*((time*1.4+i*.5) % 1)})`} d="M0 0Q14 -16 0 -32T0 -64"/>)}
          <use href="#water" transform={`translate(565 ${560+8*Math.sin(time*4)}) scale(${.5*pop})`}/>
        </g>}
        {e === 1 && <g transform={`translate(460 525) scale(${pop})`} fill="#ffd6a8">
          <rect x="-56" y="-16" width="112" height="32" rx="13" transform="rotate(38)"/>
          <rect x="-56" y="-16" width="112" height="32" rx="13" transform="rotate(-38)"/>
        </g>}
        {e === 2 && <path transform={`translate(590 520) rotate(${time*90}) scale(${pop})`} d="M0 0C30 -30 50 10 20 20S-20 -10 -10 -40S50 -20 30 10S-30 10 -20 -20"/>}
      </g>
      <text x="380" y="962" fontSize="52" fill={ink} stroke="none" transform={`translate(380 945) scale(${pop}) translate(-380 -945)`}>
        {['Fever', 'Surgery', 'Stress'][e]}
      </text>
    </g>}
  </g>;
}

const strand = (b: number, t: number, bend: number) =>
  `M-11 ${b}Q-11 ${(b+t)/2} ${bend-6} ${t+12}Q${bend} ${t-4} ${bend+6} ${t+12}Q11 ${(b+t)/2} 11 ${b}Z`;

function Scalp({ step, time, p }: { step: number; time: number; p: number }) {
  const grow = step === 4 ? ease(p/.3) : 1;
  const rest = step === 4 ? ease((p-.35)*4) : 1;
  const wake = step === 6 ? ease((p-.05)*5) : step === 7 ? 1 : 0;
  const sleep = step === 4 ? ease((p-.5)*6) : 1-wake;
  const shrink = step === 7 ? ease((p-.55)*5) : 0;
  const arrows = step === 4 ? 1-ease((p-.3)*6) : step === 7 ? 1-shrink : 0;
  const b = 216 - 120*rest;
  const sky = (p*3) % 1;
  const old = (i: number) => {
    const release = step === 6 ? ease((p-.32-i*.09)*3.5) : 0;
    const lift = ease(release*2), fall = ease(release*2-1);
    return <g key={i}>
      <g opacity={1-fall} transform={`translate(0 ${40*fall-100*lift}) rotate(${(i % 2 ? 12 : -12)*fall} 0 ${b})`}>
        <path d={strand(b-12, -40-90*grow, 9*Math.sin(time*2+i*1.3)*(1-lift))} fill={hair}/>
        <ellipse cy={b} rx={30-10*rest} ry={26-6*rest} fill={rest > .5 ? '#f3dcc0' : '#c8834f'}/>
      </g>
      {release > 0 && <use href="#star" transform={`translate(0 -20) scale(${.8*Math.sin(lift*Math.PI)})`}/>}
    </g>;
  };
  return <g>
    {step === 5 && <g transform={`translate(${110+500*sky} 380)`} opacity={Math.sin(sky*Math.PI)**.5}>
      {Math.floor(p*3) % 2 ? <path d="M8 -30A30 30 0 1 0 28 14A24 24 0 1 1 8 -30Z" fill="#f3e9c6"/> : <g fill="#ffca60">
        <path transform={`rotate(${time*60})`} d="M0 -48V-38M0 38V48M-48 0H-38M38 0H48M-34 -34L-27 -27M27 27L34 34M-34 34L-27 27M27 -27L34 -34"/>
        <circle r="28"/>
      </g>}
    </g>}
    <g transform={`translate(360 930) scale(${1-.15*shrink}) translate(-360 -930)`}>
      <rect x="48" y="600" width="616" height="330" rx="36" fill="#ffd7ba"/>
      <path d="M50 652Q110 630 170 652T290 652T410 652T530 652T662 652V894Q662 928 628 928H84Q50 928 50 894Z" fill="#f6ac99" stroke="none"/>
      {ids.concat(5, 6, 7, 8).map(k => <circle key={k} cx={92+k*66} cy="898" r="24" fill="#ffe9b0" strokeWidth="4"/>)}
      {ids.map(i => {
        const fresh = step === 6 ? ease((p-.12-i*.06)*2.5) : step === 7 ? 1 : 0;
        const tall = step === 7 ? ease((p-i*.05)/.5)*(.85+.15*(i % 2)) : 0;
        const tip = 196 - 236*fresh - 110*tall;
        return <g key={i} transform={`translate(${120+i*120} 600)`}>
          <path d="M-26 0L-32 190C-62 270 62 270 32 190L26 0" fill="#ffebda"/>
          {step < 6 && old(i)}
          {fresh > 0 && <g>
            {tip < 190 && <path d={strand(196, tip, 6*Math.sin(time*2+i)*tall)} fill={hair}/>}
            <ellipse cy="212" rx={28*fresh} ry={24*fresh} fill="#c8834f"/>
          </g>}
          <ellipse cy="232" rx="28" ry="21" fill="#ff9f8a" strokeWidth="5"/>
          {sleep > .5 ? <path d="M-17 228Q-11 234 -5 228M5 228Q11 234 17 228" strokeWidth="4"/> : <g>
            <g fill={ink} stroke="none"><circle cx="-10" cy="228" r="4"/><circle cx="10" cy="228" r="4"/></g>
            <path d="M-6 238Q0 243 6 238" strokeWidth="3.5"/>
          </g>}
          {sleep > 0 && [0, 1, 2].map(k => {
            const ph = (time*.7 + k/3 + i*.17) % 1;
            return <text key={k} x={30+24*ph} y={206-80*ph} fontSize={26+18*ph} opacity={sleep*Math.min(1, 2*Math.sin(ph*Math.PI))} fill={ink} stroke="none">z</text>;
          })}
          {arrows > 0 && <path opacity={arrows} transform={`translate(44 ${-30-12*((time*1.5+i*.3) % 1)})`} stroke="#6cae97" d="M0 0V-40M-12 -28L0 -40L12 -28"/>}
        </g>;
      })}
      {step === 6 && ids.map(i => <g key={i} transform={`translate(${120+i*120} 600)`}>{old(i)}</g>)}
    </g>
    <g fill={ink} stroke="none" fontSize="42">
      {step === 4 && <><text x="360" y="970" opacity={1-rest}>Growing</text><text x="360" y="970" opacity={rest}>Resting</text></>}
      {step === 5 && <text x="360" y="970">Week {Math.min(12, 1+Math.floor(p*12))}</text>}
    </g>
    {step === 7 && <g opacity={shrink} transform={`translate(360 ${420-40*(1-shrink)})`}>
      <rect x="-290" y="-62" width="580" height="124" rx="30" fill={fur}/>
      <circle cx="-220" r="40" fill="#ff8f7a"/>
      <path d="M-220 -20V20M-240 0H-200" stroke={fur} strokeWidth="12"/>
      <g fill={ink} stroke="none"><text x="40" y="-12" fontSize="30">Still shedding?</text><text x="40" y="34" fontSize="38">See a dermatologist</text></g>
    </g>}
  </g>;
}

export function Shedding({ step, time, p }: { step: number; time: number; p: number }) {
  if (step === 1) return <Shower time={time} p={p}/>;
  if (step === 3) return <Rewind time={time} p={p}/>;
  if (step >= 4 && step <= 7) return <Scalp step={step} time={time} p={p}/>;
  return <Trash step={step} time={time} p={p}/>;
}
