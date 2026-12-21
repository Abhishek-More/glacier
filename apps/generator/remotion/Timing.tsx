import type { ReactNode } from 'react';
import { ease } from './Barrier';
import { PuppyHead } from './Vanity';

const ink = '#492d25';
const fur = '#fffefa';
const peach = '#ffd9c4';
const rose = '#ffc6b3';
const pink = '#ff9fbf';
const mint = '#bfe6cf';
const lilac = '#dbcbf8';
const grape = '#b9a4dd';
const teal = '#a1e1ef';
const oil = '#ffbc53';
const sky = '#cfe4f6';
const lake = '#8dbbe2';
const coffee = '#b98252';
const red = '#e8776a';
const drop = 'M0 -20C-3 -14 -15 -4 -15 5A15 14 0 0 0 15 5C15 -4 3 -14 0 -20Z';
const sparkle = 'M0 -35Q5 -4 27 0Q4 4 0 35Q-5 4 -27 0Q-4 -5 0 -35Z';
const zed = 'M-12 -12H12L-12 12H12';
const spots = [[232, 690], [330, 522], [486, 698]];
const ghosts = [[410, 505], [200, 615], [522, 612], [285, 560]];
const pores = [170, 360, 550];
const four = [0, 1, 2, 3];
type Mood = 'worried' | 'happy' | 'curious' | 'surprised';
type Beat = { step: number; time: number; p: number };

function Pup({ time, mood, tilt = 0, s = 1, shirt = fur, damp = 0, patch, paws = true, body, face, children }: {
  time: number; mood: Mood; tilt?: number; s?: number; shirt?: string; damp?: number; patch?: number; paws?: boolean;
  body?: ReactNode; face?: ReactNode; children?: ReactNode;
}) {
  return <g transform={`translate(357 956) scale(${s}) translate(-357 -956)`} fill={fur}>
    <ellipse cx="357" cy="956" rx="234" ry="26" fill="#f4e5d0" stroke="none"/>
    <path transform={`rotate(${Math.sin(time*10)*8} 489 894)`} d="M468 847Q523 802 551 843Q585 886 497 913"/>
    <path d="M234 721C184 780 183 898 251 922Q353 955 467 918C525 898 533 777 478 722" fill={shirt}/>
    {body}
    <g transform={`translate(0 ${Math.sin(time*4)*4})`}>
      <PuppyHead time={time} tilt={tilt} mood={mood} damp={damp} patch={patch}/>
      <g transform={`rotate(${tilt} 357 709)`}>{face}</g>
    </g>
    {paws && <>
      <path d="M196 837Q169 829 179 863Q193 937 227 950Q277 969 285 919Q291 881 248 854"/>
      <path d="M469 849Q532 816 539 855C546 890 499 962 461 955Q412 943 436 889"/>
    </>}
    {children}
  </g>;
}

// Outlined tube arm; the open shoulder end hides inside the body.
function Arm({ x, y, to }: { x: number; y: number; to: string }) {
  const d = `M${x} ${y}${to}`;
  return <g fill="none">
    <path d={d} stroke={ink} strokeWidth="60"/>
    <path d={d} stroke={fur} strokeWidth="46"/>
    <circle cx={x} cy={y} r="31" fill={fur} stroke="none"/>
  </g>;
}

function Stick({ anti = false }: { anti?: boolean }) {
  return <g>
    <path d="M-26 -58V-74Q0 -94 26 -74V-58" fill={fur}/>
    <rect x="-32" y="-60" width="64" height="120" rx="16" fill={anti ? mint : '#ffd3e2'}/>
    {anti ? <path d={drop} transform="translate(0 6) scale(1.2)" fill={teal} strokeWidth="4.5"/>
      : <g transform="translate(0 4)" strokeWidth="4.5"><circle r="17" fill={pink}/><circle r="6" fill="#ffca60"/></g>}
  </g>;
}

// Right arm up, left paw rubs a stick into the right armpit.
function Swipe({ time, anti }: { time: number; anti?: boolean }) {
  const sw = Math.sin(time*12);
  const hx = 438 + 14*sw;
  const hy = 792 + 8*sw;
  return <>
    <Arm x={465} y={790} to="Q610 720 606 590"/>
    <g transform={`translate(${hx} ${hy}) rotate(${40+8*sw}) translate(0 -46)`}><Stick anti={anti}/></g>
    <Arm x={250} y={808} to={`Q330 880 ${hx} ${hy}`}/>
  </>;
}

function Zit({ x, y, k, dot = 0 }: { x: number; y: number; k: number; dot?: number }) {
  return k > 0 ? <g transform={`translate(${x} ${y}) scale(${k})`} strokeWidth="4.5">
    <circle r="14" fill={rose}/>
    <circle cx="-5" cy="-5" r="3.5" fill={fur} stroke="none"/>
    {dot > 0 && <circle cx="2" cy="2" r={9*dot} fill={fur}/>}
  </g> : null;
}

// Acne cream tube with its nozzle at the origin.
function Cream({ x, y, r = 35 }: { x: number; y: number; r?: number }) {
  return <g transform={`translate(${x} ${y}) rotate(${r}) translate(0 -56)`}>
    <path d="M-32 -94H32L22 26H-22Z" fill={lilac}/>
    <rect x="-12" y="26" width="24" height="30" rx="6" fill={grape}/>
    <path d="M-16 -58H16M-14 -36H8" stroke={grape} strokeWidth="5"/>
  </g>;
}

function Check({ x, y, k }: { x: number; y: number; k: number }) {
  return k > 0 ? <g transform={`translate(${x} ${y}) scale(${k})`}>
    <circle r="22" fill={mint} strokeWidth="5"/>
    <path d="M-10 0L-3 8L11 -8" strokeWidth="5.5"/>
  </g> : null;
}

function Stars({ time, k, at }: { time: number; k: number; at: number[][] }) {
  return k > 0 ? <>{at.map(([x, y], i) => <use key={i} href="#star" transform={`translate(${x} ${y}) scale(${.6*k*(1+.15*Math.sin(time*6+i))})`}/>)}</> : null;
}

function BedtimeSweat({ step, time, p, lunch }: Beat & { lunch: boolean }) {
  if (step === 1) {
    const swipe = !lunch && p < .42;
    const wet = ease((p-.45)*3);
    const drip = ease((p-.62)*4);
    const turn = (7 + (lunch ? 5 : 2)*ease((p-.4)*2))/6*Math.PI;
    return <g>
      <g transform={`translate(590 400) scale(${ease((p-.38)*6)})`}>
        <circle r="54" fill={fur}/>
        {four.map(i => <path key={i} transform={`rotate(${i*90})`} d="M0 -42V-36" strokeWidth="5"/>)}
        <path d={`M0 0L${26*Math.sin(turn)} ${-26*Math.cos(turn)}`} strokeWidth="7"/>
        <path d={`M0 0L${38*Math.sin(turn*12)} ${-38*Math.cos(turn*12)}`} strokeWidth="5"/>
        <circle r="5" fill={ink} stroke="none"/>
      </g>
      <Pup time={time} shirt={sky} paws={!swipe} mood={swipe ? 'happy' : p < .6 ? 'surprised' : 'worried'} tilt={swipe ? -4 : 3*Math.sin(time*3)}
        body={wet > 0 && <g fill={lake} stroke="none">{[248, 466].map(x => <ellipse key={x} cx={x} cy="812" rx={34*wet} ry={42*wet}/>)}</g>}>
        {swipe && <Swipe time={time}/>}
      </Pup>
      {drip > 0 && four.map(i => {
        const k = (time*1.1 + i/4) % 1;
        const side = i % 2 ? 1 : -1;
        return <path key={i} d={drop} fill={teal} transform={`translate(${357+side*(160+70*k)} ${780-70*Math.sin(k*Math.PI)+60*k}) rotate(${side*25}) scale(${drip*Math.sin(k*Math.PI)})`}/>;
      })}
    </g>;
  }

  if (step === 2) {
    const puff = ease((p-.08)*5)*(1-.6*ease((p-.5)*5));
    const plug = ease((p-.55)*4);
    return <g>
      <g opacity={1-.55*plug} transform={`translate(170 420) rotate(-8) scale(${.8+.08*Math.sin(time*6)*(1-plug)})`}><Stick/></g>
      <g opacity={.45+.55*plug} transform={`translate(550 420) rotate(8) scale(${.8+.08*Math.sin(time*6)*plug})`}><Stick anti/></g>
      <rect x="40" y="640" width="640" height="350" fill={peach} stroke="none"/>
      <path d="M40 966Q360 940 680 966" stroke="#f3b9a0" strokeWidth="5"/>
      <path d="M344 652V850M376 652V850"/>
      <path d="M344 850Q298 858 308 900Q320 942 360 932Q402 942 412 900Q422 858 376 850" fill="#ffe7da"/>
      <path d="M326 896Q343 874 360 896Q377 918 394 896" strokeWidth="5"/>
      <path d="M40 640H332Q344 640 344 652M376 652Q376 640 388 640H680"/>
      {[0, 1, 2].map(i => <path key={i} transform={`translate(${190+45*i} ${590-12*Math.sin(time*3+i)})`} d="M0 30Q-14 15 0 0Q14 -15 0 -30" stroke="#9cc58a" opacity={1-ease((p-.12)*5)}/>)}
      <g transform={`translate(230 570) scale(${puff})`} fill="#ffd3e2" strokeWidth="5">
        <circle cx="-42" cy="8" r="34"/><circle cx="40" cy="8" r="34"/><circle cy="-14" r="44"/>
        <circle cy="-8" r="14" fill={pink}/>
      </g>
      {four.map(i => {
        const k = (time*.7 + i/4) % 1;
        const y = (880 - 320*k)*(1-plug) + (722 + 40*i + 3*Math.sin(time*7+i))*plug;
        const s = (k > .85 ? (1-k)/.15 : 1)*(1-plug) + plug;
        return <path key={i} d={drop} fill={teal} transform={`translate(360 ${y}) scale(${.8*s})`}/>;
      })}
      <g opacity={plug} transform={`translate(0 ${-70*(1-plug)})`}>
        <path d="M341 640H379V692Q360 708 341 692Z" fill={lilac}/>
        <path d="M312 641Q360 614 408 641Z" fill={lilac}/>
      </g>
      <Stars time={time} k={ease((p-.82)*6)} at={[[470, 570]]}/>
    </g>;
  }

  if (step === 3) {
    const swipe = p < .42;
    return <g>
      <defs><clipPath id="timing-window"><rect x="70" y="345" width="150" height="120" rx="12"/></clipPath></defs>
      <rect x="70" y="345" width="150" height="120" rx="12" fill="#ffeccc"/>
      <g clipPath="url(#timing-window)">
        <circle cx="145" cy={480-70*ease(p*1.5)} r="36" fill="#ffca60"/>
        {[0, 1, 2, 3, 4, 5].map(i => <path key={i} transform={`translate(145 ${480-70*ease(p*1.5)}) rotate(${i*60+time*30})`} d="M0 -48V-60" stroke="#f3a44a"/>)}
      </g>
      <rect x="70" y="345" width="150" height="120" rx="12"/>
      <path d="M145 345V465M70 405H220" strokeWidth="5"/>
      <Pup time={time} shirt={sky} damp={1-ease((p-.3)*3)*.4} paws={!swipe} mood={swipe ? 'curious' : 'worried'} tilt={swipe ? -4 : -3*Math.sin(time*4)}
        body={<path opacity={1-ease((p-.5)*3)} d="M440 770Q470 790 496 820" stroke={fur} strokeWidth="16"/>}>
        {swipe && <Swipe time={time} anti/>}
      </Pup>
      {[[548, 800], [604, 720], [168, 800], [116, 720]].map(([x, y], i) => <use key={i} href="#buddy"
        transform={`translate(${x+8*Math.sin(time*9+i)} ${y-30*Math.abs(Math.sin(time*7+i))}) rotate(${12*Math.sin(time*9+i)}) scale(${ease((p-.38-i*.08)*5)})`}/>)}
    </g>;
  }

  if (step === 4) {
    const swipe = p < .4;
    const tuck = ease((p-.42)*3);
    const settle = ease((p-.5)*2.5);
    return <g>
      <path d="M150 350A44 44 0 1 0 196 420A36 36 0 1 1 150 350Z" fill="#ffe7a3"/>
      <Stars time={time} k={1} at={[[262, 360], [452, 352]]}/>
      <Pup time={time} shirt={lilac} paws={!swipe} mood={swipe ? 'curious' : 'happy'} tilt={swipe ? -4 : 6*tuck}
        body={<g fill={grape} stroke="none">{[[290, 820], [420, 800], [360, 880], [460, 880]].map(([x, y]) => <circle key={x+y} cx={x} cy={y} r="9"/>)}</g>}>
        {swipe && <Swipe time={time} anti/>}
      </Pup>
      {tuck > 0 && <g transform={`translate(0 990) scale(1 ${tuck}) translate(0 -990)`}>
        <path d="M100 990V880Q360 836 620 880V990Z" fill="#b9cdf2"/>
        <path d="M120 900Q360 860 600 900" stroke={fur} strokeWidth="5" strokeDasharray="14 16"/>
      </g>}
      {[0, 1, 2].map(i => {
        const k = (time*.45 + i/3) % 1;
        return <path key={i} d={zed} strokeWidth="5" opacity={tuck*Math.sin(k*Math.PI)} transform={`translate(${470+40*k} ${520-110*k}) scale(${.8+.6*k})`}/>;
      })}
      <g transform={`translate(585 415) scale(${ease((p-.4)*5)})`}>
        <defs><clipPath id="timing-inset"><circle r="68"/></clipPath></defs>
        <circle r="68" fill={peach}/>
        <g clipPath="url(#timing-inset)">
          <rect x="-70" y="-70" width="140" height="44" fill="#4b4a7a" stroke="none"/>
          <path d="M-70 -26H-14V40M14 40V-26H70"/>
          <path d="M-12 -26H12V16Q0 26 -12 16Z" fill={lilac} transform={`translate(0 ${-48*(1-settle)})`}/>
          <g transform={`translate(0 ${38+3*Math.sin(time*2)}) scale(.5)`}><use href="#water"/><path d="M-20 12Q-14 18 -8 12M8 12Q14 18 20 12" strokeWidth="4"/></g>
        </g>
        <circle r="68"/>
      </g>
    </g>;
  }

  if (step === 5) {
    const pat = Math.sin(time*10);
    const dry = ease(p*3);
    const cards = [
      <g key="dry"><path d={drop} transform="scale(1.3)" fill={teal} strokeWidth="5"/><path d="M-26 26L26 -26" stroke={red} strokeWidth="8"/></g>,
      <g key="skin"><path d="M-24 -6L-10 8L4 -8L18 6" stroke={red} strokeWidth="6"/><path d="M-30 -30L30 30" stroke={red} strokeWidth="8"/></g>,
      <g key="wait" strokeWidth="5"><path d="M-18 -26H18L-18 26H18Z" fill={fur}/><path d="M-10 18H10L0 6Z" fill={grape} stroke="none" opacity={ease((p-.7)*3)}/></g>,
      <g key="label" strokeWidth="5"><rect x="-20" y="-26" width="40" height="52" rx="6" fill={fur}/><path d="M-10 -10H10M-10 2H10M-10 14H4" stroke={grape}/></g>,
    ];
    return <g>
      {cards.map((card, i) => {
        const k = ease((p-.28-i*.15)*6);
        return k > 0 ? <g key={i} transform={`translate(${120+160*i} 385) scale(${k})`}>
          <circle r="48" fill={i === 3 ? mint : fur}/>{card}
        </g> : null;
      })}
      <Check x={636} y={348} k={ease((p-.86)*6)}/>
      <Pup time={time} s={.86} shirt={sky} paws={false} mood={p > .3 ? 'happy' : 'curious'}>
        {four.map(i => <path key={i} d={drop} fill={teal} opacity={1-dry} transform={`translate(${520+28*i} ${740+40*dry+22*(i%2)}) scale(.7)`}/>)}
        <Arm x={465} y={790} to="Q610 720 606 590"/>
        <g transform={`translate(${470+6*pat} ${780+14*pat}) rotate(-30)`}>
          <rect x="-46" y="-34" width="92" height="68" rx="14" fill={mint}/>
          <path d="M-46 -8H46M-46 12H46" stroke="#8ab475" strokeWidth="5"/>
        </g>
        <Arm x={250} y={808} to={`Q330 880 ${440+6*pat} ${800+14*pat}`}/>
      </Pup>
    </g>;
  }

  const wave = Math.sin(time*6);
  const tip = ease((p-.5)*4);
  const fall = ease((p-.6)*5);
  const splash = ease((p-.72)*6);
  return <g>
    <Pup time={time} shirt={sky} paws={false} mood={splash > .3 ? 'surprised' : 'happy'} tilt={3*Math.sin(time*3)}
      body={splash > 0 && <path transform={`translate(440 872) scale(${splash})`} d="M-30 -10Q-34 -30 -10 -26Q4 -40 18 -24Q38 -28 32 -6Q42 14 18 18Q2 32 -14 18Q-38 18 -30 -10Z" fill={coffee} stroke="none"/>}>
      <Arm x={250} y={800} to={`Q150 720 ${152+6*wave} 590`}/>
      <Arm x={465} y={800} to={`Q570 720 ${566-6*wave} 590`}/>
      <g transform={`translate(${574-6*wave} 548) rotate(${-80*tip})`}>
        <path d="M-36 -44H36V14Q36 40 0 40Q-36 40 -36 14Z" fill="#ffb4a2"/>
        <path d="M36 -26Q62 -26 58 -4Q55 12 36 10" fill="none"/>
        <ellipse cy="-44" rx="36" ry="9" fill={coffee}/>
      </g>
    </Pup>
    {fall > 0 && fall < 1 && [0, 1].map(i => <path key={i} d={drop} fill={coffee} transform={`translate(${520-80*fall+14*i} ${520+340*fall*fall-30*i}) scale(.9)`}/>)}
    <Stars time={time} k={1-splash} at={[[170, 720], [548, 720], [360, 400]]}/>
  </g>;
}

function SpotTreatment({ step, time, p }: Beat) {
  if (step === 1) {
    const t = Math.min(2.99, Math.max(0, (p-.08)/.24));
    const i = Math.floor(t);
    const f = t - i;
    const j = Math.min(2, i + 1);
    const move = ease((f-.6)*2.5);
    const lift = 22*(1 - Math.sin(Math.min(1, f/.6)*Math.PI));
    const tx = spots[i][0] + (spots[j][0]-spots[i][0])*move;
    const ty = spots[i][1] + (spots[j][1]-spots[i][1])*move - lift;
    const done = ease((p-.82)*5);
    return <g>
      <Pup time={time} mood={done > .5 ? 'happy' : 'curious'} face={spots.map(([x, y], n) => <Zit key={n} x={x} y={y} k={1} dot={ease((t-n-.3)*6)}/>)}>
        <g transform={`translate(${60*done} ${120*done})`}>
          <Cream x={tx} y={ty}/>
          <Arm x={465} y={800} to={`Q640 760 ${tx+52} ${ty-72}`}/>
        </g>
      </Pup>
      <Stars time={time} k={done} at={[[140, 450], [590, 440]]}/>
    </g>;
  }

  if (step === 2) {
    const flip = ease(p*3);
    const pop = ease((p-.45)*5);
    const k = pop*(1 + .35*Math.sin(Math.min(1, Math.max(0, (p-.45)*3))*Math.PI));
    return <g>
      <g transform="translate(585 405)">
        <rect x="-62" y="-52" width="124" height="112" rx="12" fill={fur}/>
        <rect x="-62" y="-52" width="124" height="30" rx="12" fill={rose}/>
        {[-24, 0, 24].map(y => <path key={y} d={`M-38 ${y+14}H38`} stroke={grape} strokeWidth="5" strokeDasharray="2 14"/>)}
        <circle cx="12" cy="14" r="14" stroke={red} strokeWidth="5" opacity={flip}/>
        {flip < 1 && <g transform={`translate(0 -22) scale(1 ${Math.cos(flip*Math.PI/2)}) translate(0 22)`}>
          <rect x="-62" y="-22" width="124" height="82" rx="10" fill="#fff4e8"/>
        </g>}
        <path d="M-30 -62V-42M30 -62V-42" strokeWidth="8"/>
      </g>
      <Pup time={time} mood={pop > .3 ? 'surprised' : 'curious'} tilt={pop > .3 ? 4 : 0} face={<>
        {spots.map(([x, y], n) => <Zit key={n} x={x} y={y} k={1} dot={1}/>)}
        <Zit x={432} y={548} k={k}/>
        <g opacity={pop*(1-ease((p-.8)*5))} strokeWidth="5">
          {[0, 1, 2, 3].map(n => <path key={n} transform={`translate(432 548) rotate(${n*90+45})`} d={`M0 -${24+8*pop}V-${36+8*pop}`}/>)}
        </g>
      </>}/>
    </g>;
  }

  if (step === 3) {
    const grow = ease((p-.1)*2);
    const lx = 120 + 240*ease(p*1.6);
    const ly = 730;
    const top = 'M40 640' + pores.map(x => `H${x-40}Q${x-16} 640 ${x-16} 680V760Q${x} 782 ${x+16} 760V680Q${x+16} 640 ${x+40} 640`).join('') + 'H680';
    const clog = <g>
      <path d={`M344 ${762-90*grow}H376V760Q360 778 344 760Z`} fill={oil} stroke="none"/>
      <circle cx="360" cy="742" r={8+10*grow} fill="#ffe08f" stroke="none" opacity=".8"/>
    </g>;
    return <g>
      <Cream x={360} y={500} r={180}/>
      <path d="M326 470Q240 450 186 548M394 470Q480 450 534 548" strokeWidth="5" strokeDasharray="4 16"/>
      <path d={`${top}V990H40Z`} fill={peach} stroke="none"/>
      <path d="M40 966Q360 940 680 966" stroke="#f3b9a0" strokeWidth="5"/>
      {[170, 550].map(x => <g key={x}>
        <path d={`M${x-16} 690V760Q${x} 778 ${x+16} 760V690Z`} fill={oil} stroke="none"/>
        <path d={`M${x-46} 641Q${x} 560 ${x+46} 641Z`} fill={rose}/>
        <circle cx={x} cy={604} r={13+1.5*Math.sin(time*4)} fill={fur} strokeWidth="5"/>
      </g>)}
      <g opacity=".22">{clog}</g>
      <defs><clipPath id="timing-lens"><circle cx={lx} cy={ly} r="92"/></clipPath></defs>
      <g clipPath="url(#timing-lens)">
        <circle cx={lx} cy={ly} r="92" fill="#ffe9dd" stroke="none"/>
        <path d={top}/>
        {clog}
        <path d="M344 680V760Q360 778 376 760V680"/>
      </g>
      <path d={top}/>
      <circle cx="360" cy="730" r={44+4*Math.sin(time*6)} stroke={red} strokeWidth="5" strokeDasharray="10 12" opacity={ease((p-.65)*5)}/>
      <path d={`M${lx+66} ${ly+66}L${lx+118} ${ly+118}`} stroke={grape} strokeWidth="22"/>
      <circle cx={lx} cy={ly} r="92" strokeWidth="9"/>
    </g>;
  }

  if (step === 4) {
    const wash = ease((p-.2)*2.5);
    const hide = ease((p-.72)*4);
    return <g>
      <Pup time={time} mood={hide > .5 ? 'happy' : 'curious'} face={<>
        {spots.map(([x, y], n) => <Zit key={n} x={x} y={y} k={1} dot={1}/>)}
        {ghosts.map(([x, y], n) => <circle key={n} cx={x} cy={y} r={16*(1-hide)*(1+.15*Math.sin(time*6+n))} stroke={grape} strokeWidth="5" strokeDasharray="6 8" opacity={ease(p*5)}/>)}
        {wash > 0 && <ellipse cx="357" cy="612" rx={212*wash} ry={160*wash} fill={lilac} opacity=".4" stroke={grape} strokeWidth="5" strokeDasharray="14 12"/>}
      </>}>
        <Cream x={300} y={916} r={-75}/>
      </Pup>
      <Stars time={time} k={hide} at={[[120, 470], [600, 460]]}/>
    </g>;
  }

  if (step === 5) {
    const blob = 1 - ease((p-.32)*6);
    const sweep = ease((p-.38)*2.2);
    const layer = 40 + 640*sweep;
    const px = Math.min(layer, 600);
    const top = 'M40 760' + pores.map(x => `H${x-30}Q${x-12} 760 ${x-12} 790V850Q${x} 866 ${x+12} 850V790Q${x+12} 760 ${x+30} 760`).join('') + 'H680';
    return <g>
      <path d={`${top}V990H40Z`} fill={peach} stroke="none"/>
      <path d="M40 966Q360 944 680 966" stroke="#f3b9a0" strokeWidth="5"/>
      {pores.map(x => <path key={x} d={`M${x-12} 822V850Q${x} 866 ${x+12} 850V822Z`} fill={oil} stroke="none"/>)}
      <path d={top}/>
      {sweep > 0 && <rect x="40" y="746" width={layer-40} height="14" fill={lilac} stroke="none"/>}
      {sweep > 0 && <path d={`M40 746H${layer}`} stroke={grape} strokeWidth="5"/>}
      {pores.map((x, i) => <use key={x} href="#star" transform={`translate(${x} 712) scale(${.5*ease((layer-x)/50)*(1-ease((p-.85-i*.03)*6))})`}/>)}
      {blob > 0 && <g opacity={blob}>
        <path transform={`translate(210 760) scale(${1+.05*Math.sin(time*8)} ${1-.05*Math.sin(time*8)})`} d="M-120 0Q-110 -130 0 -130Q110 -130 120 0Z" fill={lilac}/>
        <path transform="translate(210 680)" d="M-60 -60L60 60M60 -60L-60 60" stroke={red} strokeWidth="14" opacity={ease((p-.12)*6)}/>
      </g>}
      {sweep > 0 && sweep < 1 && <g transform={`translate(${px} ${710+4*Math.sin(time*12)}) rotate(-15)`}>
        <path d="M30 -20L90 -150" stroke={ink} strokeWidth="60"/>
        <path d="M30 -20L90 -150" stroke={fur} strokeWidth="46"/>
        <ellipse rx="52" ry="38" fill={fur}/>
        <g fill={rose} stroke="none"><circle cx="-24" cy="20" r="9"/><circle cx="0" cy="26" r="9"/><circle cx="24" cy="20" r="9"/></g>
      </g>}
      <g transform="translate(560 430)">
        <rect x="-80" y="-64" width="160" height="128" rx="14" fill={fur}/>
        <path d="M-52 -30H52M-52 0H52M-52 30H20" stroke={grape} strokeWidth="6"/>
      </g>
      <Check x={630} y={372} k={ease((p-.84)*6)}/>
    </g>;
  }

  const glide = 130 + 460*ease((p-.1)*1.6);
  const unroll = ease((p-.35)*3);
  const w = 320*unroll;
  return <g>
    <g transform={`translate(130 ${410+6*Math.sin(time*4)})`}>
      <rect x="-62" y="-60" width="124" height="120" rx="14" fill={lilac}/>
      {[[-28, -26], [28, -26], [-28, 26], [28, 26]].map(([x, y]) => <path key={x+y} transform={`translate(${x} ${y}) scale(.6)`} d={sparkle} fill={pink} strokeWidth="6"/>)}
    </g>
    <g transform={`translate(590 ${410+6*Math.cos(time*4)})`}>
      <path d="M-44 -66H44L32 50H-32Z" fill={mint}/>
      <rect x="-14" y="50" width="28" height="20" rx="5" fill="#8ab475"/>
      <ellipse cy="-8" rx="26" ry="32" fill={fur} strokeWidth="5"/>
      <ellipse cy="-8" rx="18" ry="22" fill={lilac} stroke="none" opacity=".7"/>
    </g>
    <Check x={186} y={356} k={ease((glide-180)/40)}/>
    <Check x={646} y={356} k={ease((glide-570)/20)}/>
    <g opacity={1-ease((p-.75)*5)}>
      <circle cx={glide} cy="410" r="58" fill="#e9f7fb" fillOpacity=".5" strokeWidth="8"/>
      <path d={`M${glide+42} 452L${glide+80} 490`} stroke={grape} strokeWidth="18"/>
    </g>
    <Pup time={time} mood="happy" tilt={3*Math.sin(time*3)} patch={ease((p-.05)*5)} body={unroll > 0 && <g>
      <rect x={357-w/2} y="820" width={w} height="130" fill="#fff1cf"/>
      <g transform={`translate(357 885) scale(${unroll} 1)`}>
        <ellipse rx="110" ry="50" fill={lilac} opacity=".5" stroke={grape} strokeWidth="5" strokeDasharray="12 10"/>
        <path d="M-50 -65V65M50 -65V65" stroke="#f0d9a8" strokeWidth="4"/>
        <path transform="translate(40 -10) scale(.45)" d={sparkle} fill="#ffca60" strokeWidth="9"/>
      </g>
      <rect x={357-w/2-14} y="812" width="28" height="146" rx="12" fill="#f5dcae"/>
      <rect x={357+w/2-14} y="812" width="28" height="146" rx="12" fill="#f5dcae"/>
    </g>}/>
  </g>;
}

export function Timing({ camera, step, time, p }: { camera: string; step: number; time: number; p: number }) {
  return <g fill="none" stroke={ink} strokeWidth="6.8" strokeLinecap="round" strokeLinejoin="round">
      {camera === 'spot-treatment' ? <SpotTreatment step={step} time={time} p={p}/> :
        <BedtimeSweat step={step} time={time} p={p} lunch={camera === 'antiperspirant-timing'}/>}
  </g>;
}
