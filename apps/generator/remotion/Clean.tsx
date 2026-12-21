import type { ReactNode } from 'react';
import { ease } from './Barrier';
import { PuppyHead } from './Vanity';

const ink = '#492d25';
const fur = '#fffefa';
const red = '#ff8f86';
const orange = '#fa9350';
const water = '#a1e1ef';
// Apricot's arms from Vanity: resting paw on the belly, raised paw at the right cheek.
const rest = 'M251 761Q201 778 226 817Q245 849 307 819Q336 795 306 783';
const raise = 'M497 819Q553 760 523 704Q496 660 460 683Q431 701 459 737L449 765';
const mirror = 'translate(724 0) scale(-1 1)';
const drop = 'M0 -57C-7 -40 -42 -10 -42 13A42 39 0 0 0 42 13C42 -10 7 -40 0 -57Z';
const dome = 'M-38 94Q-50 40 -18 8Q0 -6 18 8Q50 40 38 94Z';

type Mood = 'worried' | 'happy' | 'curious' | 'surprised';
type Beat = { step: number; time: number; p: number };
const pulse = (p: number, start: number, length: number) => Math.sin(Math.min(1, Math.max(0, (p-start)/length))*Math.PI);

// Seated Apricot. `face` draws in the head frame, `children` (arms, props) in the body frame.
function Pup({ time, mood, s = .9, x = 0, tilt = 0, face, children }: {
  time: number; mood: Mood; s?: number; x?: number; tilt?: number; face?: ReactNode; children?: ReactNode;
}) {
  const turn = tilt + 1.8*Math.sin(time*3);
  return <g transform={`translate(${360+x} 960) scale(${s}) translate(-360 -960)`} fill={fur}>
    <ellipse cx="357" cy="956" rx="234" ry="26" fill="#f4e5d0" stroke="none"/>
    <path transform={`rotate(${Math.sin(time*10)*(mood==='happy' ? 24 : 8)} 489 894)`} d="M468 847Q523 802 551 843Q585 886 497 913"/>
    <path d="M234 721C184 780 183 898 251 922Q353 955 467 918C525 898 533 777 478 722"/>
    <g transform={`translate(0 ${Math.sin(time*4)*4})`}>
      <PuppyHead time={time} tilt={turn} mood={mood}/>
      <g transform={`rotate(${turn} 357 709)`}>{face}</g>
    </g>
    <path d="M196 837Q169 829 179 863Q193 937 227 950Q277 969 285 919Q291 881 248 854"/>
    <path d="M469 849Q532 816 539 855C546 890 499 962 461 955Q412 943 436 889"/>
    {children}
  </g>;
}

// Close-up inset; arms entering from its edge are clipped there instead of floating.
function Panel({ id, tint = '#fffdf7', children }: { id: string; tint?: string; children: ReactNode }) {
  const box = <rect x="70" y="360" width="580" height="600" rx="48"/>;
  return <g>
    <clipPath id={id}>{box}</clipPath>
    <rect x="70" y="360" width="580" height="600" rx="48" fill={tint} stroke="none"/>
    <g clipPath={`url(#${id})`}>{children}</g>
    {box}
  </g>;
}

// Paw at the origin, forearm running along +x.
function Arm({ length = 320 }: { length?: number }) {
  return <g fill={fur}>
    <path d={`M${length} -38H0Q-42 -38 -42 0Q-42 38 0 38H${length}`}/>
    <path d="M-26 -14H-8M-26 14H-8" strokeWidth="5"/>
  </g>;
}

// Open paw, fingertips up, forearm running down.
function Palm() {
  return <g fill={fur}>
    <path d="M-62 220V0Q-62 -64 0 -66Q62 -64 62 0V220"/>
    <ellipse cy="16" rx="30" ry="22" fill="#ffc2b0" strokeWidth="4.5"/>
    {[[-38,-26],[-13,-40],[13,-40],[38,-26]].map(([x,y]) => <ellipse key={x} cx={x} cy={y} rx="10" ry="12" fill="#ffc2b0" strokeWidth="4.5"/>)}
  </g>;
}

// Spout outlet at the origin, pipe entering from the left.
function Faucet({ time, flow }: { time: number; flow: number }) {
  return <g>
    <rect x="-12" width="24" height={flow} fill={water} stroke="none"/>
    <path d={`M-2 8V${flow-6}`} stroke={fur} strokeWidth="5" strokeDasharray="16 28" strokeDashoffset={-time*260}/>
    <path d="M-240 -74H-10Q24 -74 24 -40V0H-24V-30H-240Z" fill="#dfe7ef"/>
    <rect x="-150" y="-102" width="44" height="28" rx="10" fill="#ffbc53"/>
  </g>;
}

// Tip at the origin, handle running along +y.
function Brush({ dirt = 0, wet = 0 }: { dirt?: number; wet?: number }) {
  return <g>
    <path d="M-24 132L-15 322Q0 336 15 322L24 132Z" fill="#f7a6a0"/>
    <rect x="-31" y="92" width="62" height="42" rx="9" fill="#e6dcd4"/>
    <path d="M-16 106H16" stroke={fur} strokeWidth="6"/>
    <g transform={`scale(${1-.3*wet} 1)`}>
      <path d={dome} fill="#fff1e0" stroke="none"/>
      <g opacity={dirt} stroke="none">
        <path d="M-30 46Q-27 20 -10 11Q0 7 10 11Q27 20 30 46Q0 58 -30 46Z" fill="#d9a77f"/>
        {[[-12,26],[9,20],[19,38],[-20,46],[2,42]].map(([x,y]) => <circle key={x} cx={x} cy={y} r="4" fill="#8f8078"/>)}
      </g>
      <path d="M-15 62Q-13 80 -11 90M0 52V90M15 62Q13 80 11 90" strokeWidth="4"/>
      <path d={dome}/>
    </g>
  </g>;
}

function Cloth() {
  return <g>
    <rect x="-56" y="-38" width="112" height="76" rx="14" fill="#a9dcc7" stroke="none"/>
    <path d="M-28 -32V32M0 -32V32M28 -32V32" stroke={fur} strokeWidth="9"/>
    <rect x="-56" y="-38" width="112" height="76" rx="14"/>
    <path d="M-44 38v12M-22 38v12M0 38v12M22 38v12M44 38v12" strokeWidth="5"/>
  </g>;
}

function Pan() {
  return <g>
    <rect x="-178" y="-12" width="72" height="24" rx="12" fill="#b98a6a"/>
    <path d="M-118 0Q-112 74 0 78Q112 74 118 0" fill="#b5c3d3"/>
    <ellipse rx="118" ry="34" fill="#dfe7ef"/>
    <ellipse rx="96" ry="22" fill="#c7d3e0" stroke="none"/>
  </g>;
}

// Wall calendar: a spring tulip page, or two weeks with a bath drop on day seven.
function Card({ open, week, bath }: { open: number; week: boolean; bath: number }) {
  return <g transform={`translate(150 440) scale(1 ${open})`}>
    <rect x="-80" y="-75" width="160" height="150" rx="18" fill={fur}/>
    <path d="M-80 -39V-57Q-80 -75 -62 -75H62Q80 -75 80 -57V-39Z" fill="#ffbc53"/>
    <path d="M-40 -88V-62M40 -88V-62" strokeWidth="9"/>
    {week ? [2,46].map(y => <g key={y}>
      {[0,1,2,3,4,5,6].map(d => <circle key={d} cx={-60+d*20} cy={y} r="6" fill="#ffdcc4" strokeWidth="4"/>)}
      <use href="#water" transform={`translate(60 ${y-4}) scale(${.3*bath})`}/>
    </g>) : <>
      <path d="M0 62V6"/>
      <path d="M0 46Q-30 42 -34 18Q-6 20 0 42" fill="#8ab475"/>
      <path d="M-22 -16Q-24 14 0 18Q24 14 22 -16L11 -4L0 -20L-11 -4Z" fill="#ffad92"/>
    </>}
  </g>;
}

function FaceWash({ step, time, p }: Beat) {
  if (step === 1) {
    const think = ease(p*4);
    return <>
      <g transform={`translate(160 430) scale(${think})`}>
        <ellipse rx="104" ry="78" fill={fur}/>
        <g transform="translate(14 8) scale(.55)">
          <Pan/>
          <g transform={`translate(${56*Math.sin(time*13)} -16)`}>
            <rect x="-36" y="-22" width="72" height="44" rx="10" fill="#ffd66b"/>
            <path d="M-30 -10H30" stroke="#9fd38b" strokeWidth="10"/>
          </g>
        </g>
      </g>
      {[[246,522,10],[264,548,6]].map(([x,y,r]) => <circle key={x} cx={x} cy={y} r={r*think} fill={fur}/>)}
      <Pup time={time} mood="worried" s={.84} x={50} tilt={-3}
        face={<ellipse cx="470" cy="657" rx="44" ry="27" fill={red} stroke="none" opacity={.6*ease((p-.45)*3)}/>}>
        <path d={rest}/>
        <g transform={`translate(${20*Math.sin(time*13)} ${9*Math.sin(time*26)})`}>
          <g transform="translate(482 672) rotate(-12)"><Cloth/></g>
          <path d={raise}/>
        </g>
        <path transform={`translate(604 700) scale(${.9+.2*Math.sin(time*8)})`} d="M0 -34L22 -44M6 0H32M0 34L22 44" stroke="#f38a48" strokeWidth="8"/>
      </Pup>
    </>;
  }

  if (step === 2) {
    const flush = ease(p*3), tight = ease((p-.25)*4), zing = ease((p-.35)*4), fall = ease(p*2.5);
    const pinch = 3*Math.sin(time*8);
    const k = zing*(1+.15*Math.sin(time*9));
    return <Pup time={time} mood={p<.35 ? 'surprised' : 'worried'} tilt={4*Math.sin(time*22)*(1-ease((p-.1)*4))}
      face={<>
        {[[254,671],[470,657]].map(([x,y]) => <ellipse key={x} cx={x} cy={y} rx="48" ry="29" fill={red} stroke="none" opacity={.75*flush}/>)}
        <g opacity={tight} strokeWidth="6">
          <path transform={`translate(${pinch} 0)`} d="M190 646l-18 -8M186 670h-20M190 694l-18 8"/>
          <path transform={`translate(${-pinch} 0)`} d="M534 632l18 -8M538 656h20M534 680l18 8"/>
        </g>
      </>}>
      <path d={rest}/><path d={rest} transform="translate(714 0) scale(-1 1)"/>
      <g transform={`translate(${482+128*fall} ${672+250*fall}) rotate(${-12+100*fall})`}><Cloth/></g>
      {[1,-1].map(side => <path key={side} transform={`translate(${362+228*side} 722) scale(${side*k} ${k})`} d="M0 0L16 -19M22 21L48 11" stroke="#f38a48" strokeWidth="9"/>)}
    </Pup>;
  }

  if (step === 3) {
    const irr = ease((p-.1)*2);
    const x = 360+130*Math.sin(time*6);
    return <>
      <path d="M548 840L636 944" strokeWidth="44"/>
      <path d="M548 840L636 944" stroke="#ffbc53" strokeWidth="30"/>
      <clipPath id="clean-lens"><circle cx="360" cy="640" r="260"/></clipPath>
      <g clipPath="url(#clean-lens)">
        <rect x="90" y="370" width="540" height="540" fill="#fff3e4" stroke="none"/>
        <rect x="90" y="612" width="540" height="300" fill="#ffd9c4"/>
        {[0,1,2].map(row => [0,1,2,3,4].map(col => {
          const top = row===0;
          const wob = top ? irr*(5*Math.sin(col*2.3+1) + 2*Math.sin(time*20+col)) : 0;
          const lift = top ? 7*irr*Math.abs(Math.sin(col*1.7)) : 0;
          return <g key={`${row}:${col}`} transform={`translate(${90+col*140-(row%2)*70} ${632+row*82-lift}) rotate(${wob} 65 34)`}>
            <rect width="130" height="68" rx="18" fill={(row+col)%2 ? '#ffcab4' : '#ffdcc4'} stroke="none"/>
            <rect width="130" height="68" rx="18" fill={red} stroke="none" opacity={irr*(top ? .7 : .3)}/>
            <rect width="130" height="68" rx="18"/>
          </g>;
        }))}
        <g transform={`translate(${x} 560) scale(1.6)`}><Cloth/></g>
        {[-1,1].map(side => <path key={side} transform={`translate(${x+side*100} 640) scale(${side} 1)`} opacity={irr*(.6+.4*Math.sin(time*14+side))} d="M0 0L22 -18M8 10L34 6" stroke="#f38a48" strokeWidth="7"/>)}
      </g>
      <circle cx="360" cy="640" r="260" strokeWidth="12"/>
    </>;
  }

  if (step === 4) {
    const press = pulse(p, .28, .16);
    const fall = ease((p-.4)*5);
    const foam = ease((p-.72)*5);
    return <Panel id="clean-sink" tint="#eef8fb">
      <g transform="translate(230 470)"><Faucet time={time} flow={420}/></g>
      <g transform="translate(230 900)">
        <path d="M-140 0Q-130 90 0 92Q130 90 140 0" fill="#dfe7ef"/>
        <ellipse rx="140" ry="34" fill={water}/>
      </g>
      {/* Temperature dial: the needle leaves hot (red) and settles on lukewarm (gold). */}
      <g transform="translate(140 600)">
        <circle r="56" fill={fur}/>
        <path d="M-42 0A42 42 0 0 1 -11 -41" stroke="#7cc7e8" strokeWidth="12"/>
        <path d="M-11 -41A42 42 0 0 1 11 -41" stroke="#ffca60" strokeWidth="12"/>
        <path d="M11 -41A42 42 0 0 1 42 0" stroke={red} strokeWidth="12"/>
        <path d="M0 0V-34" transform={`rotate(${70*(1-ease(p*2.5))})`}/>
        <circle r="7" fill={ink} stroke="none"/>
      </g>
      <g transform="translate(495 820)"><Palm/></g>
      <g transform="translate(585 0)">
        <rect x="-45" y="520" width="90" height="140" rx="22" fill="#cdeccf"/>
        <path d="M0 566C-12 582 -14 602 0 608C14 602 12 582 0 566Z" fill={fur} strokeWidth="4.5"/>
        <g transform={`translate(0 ${18*press})`}>
          <rect x="-8" y="458" width="16" height="50" fill={fur}/>
          <path d="M14 446H-70Q-84 446 -84 460V472H-70V462H14Z" fill="#9fd38b"/>
        </g>
        <rect x="-18" y="500" width="36" height="24" rx="6" fill="#9fd38b"/>
      </g>
      <ellipse cx="508" cy={484+278*fall} rx={11+5*foam} ry={13-4*foam} fill="#efe6ff" opacity={ease((p-.38)*12)}/>
      {[0,1,2,3].map(i => <circle key={i} cx={470+i*17} cy={746-8*Math.abs(Math.sin(time*4+i))-(i%2)*10} r={(6+(i%2)*3)*foam} fill={fur} strokeWidth="4"/>)}
    </Panel>;
  }

  if (step === 5) {
    const circ = 1-ease((p-.42)*7);
    const rinse = ease((p-.44)*8)*(1-ease((p-.7)*8));
    const pat = ease((p-.7)*6);
    const out = 22*pat*(1-Math.abs(Math.sin(time*6)));
    const a = time*5;
    return <Pup time={time} mood={pat>.5 ? 'happy' : 'curious'}
      face={[[254,671],[470,657]].map(([x,y]) => <ellipse key={x} cx={x} cy={y} rx="48" ry="29" fill={red} stroke="none" opacity={.45*(1-ease(p*2))}/>)}>
      {/* Right side, mirrored for the left: towel, circling paw, then the circle guide on top. */}
      {[1,-1].map(side => <g key={side} transform={side<0 ? mirror : undefined}>
        {side>0 && <g transform={`translate(${500+out} 668)`} opacity={pat}>
          <rect x="-38" y="-50" width="76" height="100" rx="20" fill="#ffc9d6"/>
          <path d="M-22 -34V34" stroke={fur} strokeWidth="7" strokeDasharray="10 14"/>
        </g>}
        <path d={raise} transform={`translate(${14*circ*Math.cos(a) + (side>0 ? out : 0)} ${14*circ*Math.sin(a)})`}/>
        <path opacity={circ*ease(p*5)} d="M463 711A50 50 0 1 1 513 711M523 692L513 711L535 712" stroke={orange} strokeWidth="7"/>
      </g>)}
      <path transform="translate(600 668)" opacity={pat} d="M-22 0H22M-12 -10L-22 0L-12 10M12 -10L22 0L12 10" stroke={orange} strokeWidth="7"/>
      {[0,1,2,3,4].map(i => {
        const f = (time*1.4 + i*.23)%1;
        return <use key={i} href="#water" transform={`translate(${250+i*55} ${430+260*f}) scale(${.32*rinse*(1-.4*f)})`}/>;
      })}
    </Pup>;
  }

  const love = ease((p-.3)*4);
  return <>
    <ellipse cx="200" cy="912" rx="130" ry="16" fill="#f4e5d0" stroke="none"/>
    <g transform="translate(200 840) scale(.85)">
      <Pan/>
      <g transform={`translate(${46*Math.sin(time*12)} -20) rotate(${8*Math.sin(time*24)}) scale(.7)`}><Cloth/></g>
    </g>
    {[0,1,2].map(i => {
      const f = (time*.8+i/3)%1;
      return <circle key={i} cx={150+i*50+10*Math.sin(time*3+i)} cy={800-200*f} r={10+10*f} fill={fur} strokeWidth="4.5" opacity={1-f}/>;
    })}
    <use href="#star" transform={`translate(292 770) scale(${.6*ease((p-.45)*4)*(1+.15*Math.sin(time*7))})`}/>
    <Pup time={time} mood="happy" s={.66} x={135}>
      <path d={rest}/>
      <path d={raise} transform={`translate(${5*Math.sin(time*3)} ${3*Math.cos(time*3)})`}/>
      {[-1,1].map(side => <path key={side} transform={`translate(${360+210*side} ${430+12*Math.sin(time*5+side)}) rotate(${side*15}) scale(${love})`} d="M0 20C-78 -24 -17 -57 0 -30C17 -57 78 -24 0 20" fill="#ffad92" strokeWidth="5"/>)}
    </Pup>
  </>;
}

// Brush held in the raised right paw, pivoting around the grip.
const held = (angle: number) => `translate(488 688) rotate(${angle}) translate(0 -200) scale(.8)`;

function BrushDay({ step, time, p }: Beat) {
  if (step === 1) {
    const achoo = ease((p-.55)*5);
    const burst = achoo*(1-ease((p-.8)*5));
    return <>
      <Card open={ease(p*4)} week={false} bath={0}/>
      <Pup time={time} mood={achoo>.5 ? 'surprised' : 'curious'} s={.86} x={40} tilt={-5*achoo}>
        <path d={rest}/>
        <g transform={held(14)}><Brush dirt={1}/></g>
        <path d={raise}/>
        {[0,1,2].map(i => {
          const f = (time*.6+i/3)%1;
          return <circle key={i} cx={536+18*Math.sin(time*2+i*2)} cy={490-140*f} r={8+14*f} fill="#e4dbd3" strokeWidth="4.5" opacity={(1-f)*ease(p*3)}/>;
        })}
        <g transform={`translate(536 470) scale(${burst})`} fill="#e4dbd3" strokeWidth="4.5">
          <circle cx="-40" cy="-20" r="22"/><circle cy="-50" r="28"/><circle cx="40" cy="-18" r="20"/>
        </g>
      </Pup>
    </>;
  }

  if (step === 2) {
    const tx = 452+38*Math.sin(time*3), ty = 636+6*Math.cos(time*6);
    const specks = [[430,690,0],[468,702,1],[506,676,0],[452,646,1],[500,640,0],[526,702,1],[410,664,0],[392,566,1],[440,584,0]];
    return <Pup time={time} mood="worried" face={specks.map(([x,y,oil],i) => {
      const k = ease(p*5-i*.45);
      return oil ? <path key={i} transform={`translate(${x} ${y}) scale(${k})`} d="M0 -13C-4 -6 -9 0 -9 4A9 9 0 0 0 9 4C9 0 4 -6 0 -13Z" fill="#ffd66b" strokeWidth="4"/> :
        <circle key={i} cx={x} cy={y} r={7*k} fill="#d9a77f" strokeWidth="4"/>;
    })}>
      <path d={rest}/>
      <g transform={`translate(${tx} ${ty}) rotate(-30) scale(.6)`}><Brush dirt={1}/></g>
      <path d={raise} transform={`translate(${tx-442} ${ty-607})`}/>
    </Pup>;
  }

  if (step === 3) {
    const wet = ease(p*3);
    const squeeze = pulse(p, .5, .15);
    const fall = ease((p-.6)*6);
    const pool = ease((p-.76)*8);
    return <Panel id="clean-rinse" tint="#eef8fb">
      <g transform="translate(250 470)"><Faucet time={time} flow={165}/></g>
      {[0,1].map(i => {
        const f = (time*.7+i*.5)%1;
        return <path key={i} transform={`translate(${286+i*22} ${560-90*f})`} opacity={(1-f)*.8} d="M0 0Q-8 -10 0 -20Q8 -30 0 -40" stroke={orange} strokeWidth="5"/>;
      })}
      {[0,1,2].map(i => <use key={i} href="#water" transform={`translate(256 ${680+250*((time*1.2+i/3)%1)}) scale(${.22*wet})`}/>)}
      {/* Tip down under the stream so water never runs into the glued ferrule. */}
      <g transform="translate(255 655) rotate(-133) scale(.8)"><Brush dirt={1-.6*wet} wet={wet}/></g>
      <g transform="translate(401 519) rotate(-8)"><Arm/></g>
      <g transform={`translate(565 615) scale(${1-.14*squeeze} 1)`}>
        <rect x="-45" y="-55" width="90" height="110" rx="26" fill="#ffc9d6"/>
        <path d="M0 -14C-10 -26 -28 -12 0 12C28 -12 10 -26 0 -14Z" fill={fur} strokeWidth="4.5"/>
      </g>
      <path d="M543 670H587L575 700H555Z" fill="#ffad92"/>
      <g transform="translate(565 880)"><Palm/></g>
      <ellipse cx="565" cy={708+182*fall} rx={11+8*pool} ry={13-5*pool} fill="#ffd3e0" opacity={ease((p-.56)*12)}/>
    </Panel>;
  }

  if (step === 4) {
    const a = time*5;
    const lean = 8*Math.cos(a);
    const tx = 300+38*Math.cos(a), ty = 818+10*Math.sin(a);
    const rad = lean*Math.PI/180;
    const murk = 1-ease((p-.2)*1.6);
    return <Panel id="clean-swirl">
      <g transform="translate(300 830)"><Palm/></g>
      <path d="M216 822A84 26 0 1 1 300 848M314 838L300 848L314 858" stroke={orange} strokeWidth="7"/>
      {[-60,-30,0,30,60].map((x,i) => {
        const y = 806-12*Math.abs(Math.sin(time*4+i));
        const r = 9+4*(i%2);
        return <g key={x}>
          <circle cx={300+x} cy={y} r={r} fill={fur} strokeWidth="4"/>
          <circle cx={300+x} cy={y} r={r} fill="#e2c4aa" stroke="none" opacity={murk}/>
        </g>;
      })}
      <g transform={`translate(${tx} ${ty}) rotate(${180+lean}) scale(.85)`}><Brush dirt={.8*murk} wet={1}/></g>
      <g transform={`translate(${tx+212*Math.sin(rad)} ${ty-212*Math.cos(rad)}) rotate(${lean-90})`}><Arm/></g>
      {/* Rinse rounds: each drop runs clearer until the last one is clean. */}
      {[.85,.4,0].map((m,i) => <g key={i} transform={`translate(545 ${500+130*i}) scale(${.8*ease((p-.12-i*.25)*6)})`}>
        <use href="#water"/>
        <path d={drop} fill="#a8825f" stroke="none" opacity={m}/>
        <path d={drop}/>
      </g>)}
      <use href="#star" transform={`translate(604 740) scale(${.7*ease((p-.75)*5)})`}/>
    </Panel>;
  }

  if (step === 5) {
    const squeeze = Math.abs(Math.sin(time*7))*(1-ease((p-.2)*8));
    const lift = ease((p-.24)*5);
    const lay = ease((p-.32)*3.5);
    const night = ease((p-.62)*4);
    const tx = 520+43*lay, ty = 600+92*lay;
    return <Panel id="clean-dry">
      <rect x="70" y="360" width="580" height="600" fill="#5a6aa8" stroke="none" opacity={.12*night}/>
      <path d="M40 740H470Q484 740 484 754V990H40Z" fill="#f2dcc8"/>
      <rect x="150" y="716" width="320" height="26" rx="10" fill="#bfe3f0"/>
      <path d="M170 729H450" stroke={fur} strokeWidth="5" strokeDasharray="14 12"/>
      {[0,1].map(i => <use key={i} href="#water" transform={`translate(${tx-30+i*16} ${740+220*((time*.5+i/2)%1)}) scale(${.18*lay*(1-.7*night)})`}/>)}
      {/* Flat with the tip past the counter edge. */}
      <g transform={`translate(${tx} ${ty}) rotate(90) scale(.9)`}><Brush wet={.5+.5*squeeze}/></g>
      <g transform={`translate(0 ${-320*lift})`}>
        <path transform={`translate(${tx-41} ${ty})`} d="M-62 -40H52Q62 -40 60 -30L56 40Q54 48 44 48H-58Q-68 48 -66 38Z" fill="#ffffff" opacity={1-lift}/>
        <path transform={`translate(${tx-41} ${ty})`} d="M-44 -22h4M-14 -22h4M16 -22h4M-30 0h4M0 0h4M30 0h4M-44 22h4M-14 22h4M16 22h4" stroke="#dfd3c8" strokeWidth="5" opacity={1-lift}/>
        <g transform={`translate(${tx-41} ${ty-44+10*squeeze}) rotate(-90)`}><Arm/></g>
      </g>
      {/* Not upright: water would run down into the glue. */}
      <g opacity={ease((p-.5)*5)}>
        <g transform="translate(130 575) scale(.5)"><Brush/></g>
        <path d="M98 600L162 664M162 600L98 664" stroke={red} strokeWidth="10"/>
      </g>
      <path transform={`translate(560 470) scale(${night})`} d="M12 -46A48 48 0 1 0 46 14A36 36 0 1 1 12 -46Z" fill="#ffca60"/>
      {[[450,430],[610,580]].map(([x,y],i) => <use key={x} href="#star" transform={`translate(${x} ${y}) scale(${.45*night*(1+.2*Math.sin(time*5+i*2))})`}/>)}
    </Panel>;
  }

  const flip = p<.25 ? 1-ease(p*4) : ease((p-.25)*4);
  return <>
    <Card open={flip} week={p>=.25} bath={ease((p-.55)*5)}/>
    <Pup time={time} mood="happy" s={.86} x={40}>
      <path d={rest}/>
      <g transform={held(14+6*Math.sin(time*3))}><Brush/></g>
      <path d={raise}/>
      {[0,1,2].map(i => <use key={i} href="#star" transform={`translate(${536+56*Math.cos(time*2+i*2.1)} ${480+40*Math.sin(time*2+i*2.1)}) scale(${.4+.1*Math.sin(time*6+i)})`}/>)}
    </Pup>
  </>;
}

export function Clean({ camera, step, time, p }: { camera: string; step: number; time: number; p: number }) {
  return camera === 'brush-day' ? <BrushDay step={step} time={time} p={p}/> : <FaceWash step={step} time={time} p={p}/>;
}
