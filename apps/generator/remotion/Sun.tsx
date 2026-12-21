import type { ReactNode } from 'react';
import { ease } from './Barrier';
import { PuppyHead } from './Vanity';

const ink = '#492d25';
const fur = '#fffefa';
type Mood = 'worried' | 'happy' | 'curious' | 'surprised';

const HEAD = 'M353 440C480 433 553 512 564 599C598 696 513 764 370 773C240 781 114 733 153 615C161 502 241 451 353 440Z';
const ARM = 'M251 761Q201 778 226 817Q245 849 307 819Q336 795 306 783';
const RUB = 'M497 819Q553 760 523 704Q496 660 460 683Q431 701 459 737L449 765';
const REACH = 'M497 812Q590 778 614 668Q628 600 592 584Q556 572 548 612Q546 640 560 664';
// Same shapes and wag pivots as PuppyHead's ears, so sunburn and cream can sit on them.
const EARS = [
  { d: 'M213 500C177 486 135 529 101 596C68 663 113 701 196 636', sign: 1, pivot: '196 531', streak: 'M178 528Q125 556 110 642' },
  { d: 'M501 500C548 472 610 523 631 580C650 633 581 663 514 612', sign: -1, pivot: '527 522', streak: 'M530 512Q590 535 612 610' },
];
// Top, fold, back and lobe of Apricot's right ear.
const SPOTS = [[560, 512], [600, 548], [618, 588], [586, 620]];
// Screen positions of the left and right ears with Apricot placed at PUP.
const TARGETS = [[178, 662], [551, 637]];
const RAYS = [0, 1, 2, 3, 4, 5, 6, 7];
const DROPS = [0, 1, 2, 3, 4, 5];
const BLOBS = [0, 1, 2, 3, 4];
const SPECKS = [[200, 845], [300, 866], [405, 866], [505, 848], [357, 882]];
const PUP = 'translate(360 962) scale(.82) translate(-357 -956)';
const RING_BACK = 'M145 875A215 52 0 0 1 575 875';
const RING_FRONT = 'M145 875A215 52 0 0 0 575 875';
const DIAL = 'M470 512A88 88 0 1 1 469.99 512';
const DAB = 'M-22 6Q-24 -14 -4 -16Q4 -30 16 -14Q30 -6 22 8Q0 20 -22 6Z';
const tint = (t: number) => `rgb(255,${254-58*t},${250-72*t})`;

function Head({ time, tilt, mood, skin = 0, ears = 0, streak = 0, cream = 0 }: {
  time: number; tilt: number; mood: Mood; skin?: number; ears?: number; streak?: number; cream?: number;
}) {
  const happy = mood === 'happy';
  const wag = (happy ? 12 : 4)*Math.sin(time*(happy ? 9 : 5));
  return <>
    <PuppyHead time={time} tilt={tilt} mood={mood} cream={cream}/>
    <g transform={`rotate(${tilt} 357 709)`}>
      {skin>0 && <path d={HEAD} fill="#ffbfa8" stroke="none" opacity={skin} style={{ mixBlendMode: 'multiply' }}/>}
      {(ears>0 || streak>0) && <g mask="url(#sun-ear-mask)">
        {EARS.map(ear => <g key={ear.pivot} transform={`rotate(${ear.sign*wag} ${ear.pivot})`}>
          <path d={ear.d} fill={`rgb(${208+32*ears},${153-25*ears},${101+20*ears})`}/>
          {streak>0 && <path d={ear.streak} stroke={fur} strokeWidth="17" fill="none" pathLength="1" strokeDasharray={`${streak} 1`}/>}
        </g>)}
      </g>}
    </g>
  </>;
}

// Sitting Apricot in PuppyHead's native space. Children follow the head.
function Pup({ time, mood, tilt = 0, skin = 0, ears = 0, streak = 0, cream = 0, arm, arms = true, belly, children }: {
  time: number; mood: Mood; tilt?: number; skin?: number; ears?: number; streak?: number; cream?: number;
  arm?: [string, string]; arms?: boolean; belly?: ReactNode; children?: ReactNode;
}) {
  const bob = Math.sin(time*4)*4;
  return <g fill={tint(skin)}>
    <ellipse cx="357" cy="956" rx="234" ry="26" fill="#f4e5d0" stroke="none"/>
    <path transform={`rotate(${Math.sin(time*10)*(mood === 'happy' ? 24 : 8)} 489 894)`} d="M468 847Q523 802 551 843Q585 886 497 913"/>
    <path d="M234 721C184 780 183 898 251 922Q353 955 467 918C525 898 533 777 478 722"/>
    {belly}
    <g transform={`translate(0 ${bob})`}>
      <Head time={time} tilt={tilt} mood={mood} skin={skin} ears={ears} streak={streak} cream={cream}/>
    </g>
    <path d="M196 837Q169 829 179 863Q193 937 227 950Q277 969 285 919Q291 881 248 854"/>
    <path d="M469 849Q532 816 539 855C546 890 499 962 461 955Q412 943 436 889"/>
    {arms && <>
      <path d={ARM}/>
      {arm ? <path d={arm[0]} transform={arm[1]}/> : <path d={ARM} transform="translate(714 0) scale(-1 1)"/>}
    </>}
    {children && <g transform={`translate(0 ${bob}) rotate(${tilt} 357 709)`}>{children}</g>}
  </g>;
}

function SunBall({ x, y, s, time }: { x: number; y: number; s: number; time: number }) {
  return <g transform={`translate(${x} ${y}) scale(${s})`}>
    <g transform={`rotate(${time*25})`} stroke="#f7a43a" strokeWidth="9">
      {RAYS.map(i => <path key={i} transform={`rotate(${i*45})`} d="M0 -62V-80"/>)}
    </g>
    <circle r="46" fill="#ffca60"/>
    <path d="M-30 -12Q-30 -30 -12 -32" stroke="#fff5c5" strokeWidth="8"/>
    <circle cx="-15" cy="2" r="4" fill={ink} stroke="none"/><circle cx="15" cy="2" r="4" fill={ink} stroke="none"/>
    <path d="M-8 12Q0 20 8 12" strokeWidth="5"/>
  </g>;
}

function Watch({ x, y, s, min, hr }: { x: number; y: number; s: number; min: number; hr: number }) {
  return <g transform={`translate(${x} ${y}) scale(${s})`}>
    <rect x="-13" y="-84" width="26" height="22" rx="6" fill="#ffb174"/>
    <circle r="64" fill="#ffb174"/><circle r="50" fill={fur}/>
    <path d="M0 -40V-34M0 40V34M-40 0H-34M40 0H34"/>
    <path d="M0 0V-34" transform={`rotate(${min})`}/>
    <path d="M0 0V-22" transform={`rotate(${hr})`}/>
    <circle r="5" fill={ink}/>
  </g>;
}

function Tube() {
  return <g>
    <path d="M-46 -96H46L32 62Q0 72 -32 62Z" fill="#ffbc53"/>
    <path d="M-46 -80H46" strokeWidth="5"/>
    <rect x="-18" y="62" width="36" height="30" rx="8" fill="#ff9e7a"/>
    <circle cy="-14" r="20" fill="#fff5c5" strokeWidth="5"/>
  </g>;
}

function Bottle({ oh }: { oh: boolean }) {
  return <g>
    <rect x="-28" y="-128" width="56" height="40" rx="10" fill="#ff9e7a"/>
    <rect x="-62" y="-95" width="124" height="190" rx="38" fill="#ffbc53"/>
    <path d="M-40 -58Q-40 -74 -24 -74" stroke="#fff5c5" strokeWidth="10" fill="none"/>
    <circle cx="-22" cy="-30" r="4.5" fill={ink} stroke="none"/><circle cx="22" cy="-30" r="4.5" fill={ink} stroke="none"/>
    {oh ? <ellipse cy="-10" rx="7" ry="9" fill="#ffb18d" strokeWidth="5"/> : <path d="M-10 -18Q0 -8 10 -18" strokeWidth="5" fill="none"/>}
    <use href="#water" transform="translate(0 46) scale(.48)"/>
  </g>;
}

function Water({ time }: { time: number }) {
  return <g>
    <rect x="50" y="818" width="620" height="167" rx="42" fill="#bfeef5"/>
    {[[112, 905], [608, 905], [360, 970]].map(([x, y], i) => <path key={i} d="M-30 0Q-15 -10 0 0T30 0" stroke={fur} strokeWidth="6" transform={`translate(${x+10*Math.sin(time*2+i*2)} ${y})`}/>)}
  </g>;
}

function Ring({ d }: { d: string }) {
  return <g>
    <path d={d} strokeWidth="58"/>
    <path d={d} stroke="#ffac91" strokeWidth="45"/>
    <path d={d} stroke={fur} strokeWidth="45" strokeDasharray="34 64" strokeLinecap="butt"/>
  </g>;
}

// Apricot bobbing in a pool float, shoulders and paws on the ring.
function Float({ time, mood, skin }: { time: number; mood: Mood; skin: number }) {
  return <g transform={`translate(0 ${Math.sin(time*2.5)*8})`}>
    <Ring d={RING_BACK}/>
    <g transform="translate(360 866) scale(.78) translate(-357 -773)" fill={tint(skin)}>
      <path d="M234 721C204 760 204 800 214 840H500C512 800 512 760 478 722"/>
      <Head time={time} tilt={2*Math.sin(time*2)} mood={mood} skin={skin}/>
    </g>
    <Ring d={RING_FRONT}/>
    {[262, 458].map(x => <g key={x} transform={`translate(${x} 902)`} fill={tint(skin)}>
      <path d="M-40 12Q-46 -22 -8 -27Q32 -31 40 0Q42 24 0 26Q-34 28 -40 12Z"/>
      <path d="M-8 8V20M12 8V20" strokeWidth="5"/>
    </g>)}
  </g>;
}

function Stars({ at, s, time }: { at: number[][]; s: (i: number) => number; time: number }) {
  return <>{at.map(([x, y], i) => <use key={i} href="#star" transform={`translate(${x} ${y}) scale(${s(i)*(1+.15*Math.sin(time*6+i))})`}/>)}</>;
}

function MissedEars({ step, time, p }: { step: number; time: number; p: number }) {
  const sway = 1.8*Math.sin(time*3);
  if (step === 1) {
    const ears = ease((p-.45)*3);
    const rub = Math.sin(time*10)*9*(1-ease((p-.45)*4));
    return <>
      <SunBall x={585} y={470-50*ease(p*2)} s={.9*ease(p*4)} time={time}/>
      <g transform={PUP}>
        <Pup time={time} tilt={sway} mood={ears>.5 ? 'worried' : 'happy'} cream={1} ears={ears} arm={[RUB, `translate(${rub} ${rub*.55})`]}>
          {ears>0 && [[60, 560, 1], [654, 548, -1]].map(([x, y, k]) => <path key={x} fill="none" stroke="#f38a48" strokeWidth="10"
            transform={`translate(${x} ${y+4*Math.sin(time*8)}) scale(${k*ears} ${ears})`} d="M0 0L-22 -20M-4 26L-34 24"/>)}
        </Pup>
      </g>
    </>;
  }
  if (step === 2) {
    const sx = 130+460*p;
    const sy = 420-50*Math.sin(Math.PI*p);
    return <>
      {TARGETS.map(([x, y]) => <path key={x} d={`M${sx} ${sy}L${x} ${y}`} stroke="#ffca60" strokeWidth="10" strokeDasharray="18 22" strokeDashoffset={-time*90}/>)}
      <SunBall x={sx} y={sy} s={.9} time={time}/>
      <g transform={PUP}><Pup time={time} tilt={(p-.5)*12} mood="surprised" cream={1} ears={.45+.55*ease(p*2)}/></g>
    </>;
  }
  if (step === 3) {
    return <>
      <Watch x={125} y={425} s={ease(p*5)} min={time*720} hr={time*60}/>
      <g transform={PUP}>
        <Pup time={time} tilt={sway} mood={p>.55 ? 'surprised' : 'curious'} cream={1} ears={ease((p-.5)*4)*(.75+.25*Math.sin(time*6))}
          arm={[RUB, `translate(${-30+Math.cos(time*13)*35} ${-10+Math.sin(time*13)*22})`]}>
          <path d="M182 640A175 118 0 1 1 532 640A175 118 0 1 1 182 640" stroke="#ffb47d" strokeWidth="8" fill="none" pathLength="1" strokeDasharray={`${ease(p*2)} 1`}/>
        </Pup>
      </g>
    </>;
  }
  if (step === 4) {
    const squeeze = Math.max(Math.sin(Math.PI*ease((p-.1)*5)), Math.sin(Math.PI*ease((p-.4)*5)));
    const landed = ease((p-.7)*5);
    return <>
      <g transform={PUP}><Pup time={time} tilt={sway-5*(1-landed)} mood={landed>.5 ? 'happy' : 'curious'} cream={1} ears={.85}/></g>
      <g transform={`translate(132 428) rotate(-45) scale(${.8+.06*squeeze} ${.8-.08*squeeze})`}><Tube/></g>
      {TARGETS.map(([x, y], i) => {
        const t = ease((p-.15-.3*i)*3.5);
        return t>0 && <path key={x} d={DAB} fill={fur}
          transform={`translate(${184+(x-184)*t} ${480+(y-480)*t-(i ? 200 : 70)*Math.sin(Math.PI*t)}) rotate(${-30*(1-t)}) scale(${.6+.5*t})`}/>;
      })}
    </>;
  }
  if (step === 5) {
    const rub = Math.sin(time*11)*10;
    return <g transform={PUP}>
      <Pup time={time} tilt={6} mood={p>.7 ? 'happy' : 'curious'} cream={1} ears={.85*(1-ease((p-.2)*1.8))} streak={ease((p-.08)*1.5)}
        arm={[REACH, `translate(${rub*.5} ${rub})`]}>
        <Stars at={SPOTS} s={i => .42*ease((p-.2-i*.14)*6)} time={time}/>
      </Pup>
    </g>;
  }
  const raise = Math.sin(Math.PI*ease((p-.42)*2.2));
  return <>
    <Watch x={125} y={425} s={ease(p*6)} min={720*ease(p*1.6)} hr={60*ease(p*1.6)}/>
    <SunBall x={590} y={420} s={.85} time={time}/>
    <g transform={PUP}>
      <Pup time={time} tilt={sway} mood="happy" cream={1} streak={ease((p-.45)*3)}
        arm={[REACH, `rotate(${(1-raise)*(30+6*Math.sin(time*8))} 497 812)`]}>
        <Stars at={SPOTS} s={() => .45*raise} time={time}/>
      </Pup>
    </g>
  </>;
}

function PoolSpf({ step, time, p }: { step: number; time: number; p: number }) {
  if (step === 1) {
    const skin = ease((p-.35)*2.4);
    return <>
      <SunBall x={160+400*p} y={430-60*Math.sin(Math.PI*p)} s={.9} time={time}/>
      <Water time={time}/>
      <Float time={time} mood={skin>.5 ? 'worried' : 'happy'} skin={skin}/>
    </>;
  }
  if (step === 2) {
    const dive = ease((p-.05)*2.6);
    const splash = ease((p-.36)*3);
    return <>
      <Water time={time}/>
      <g transform={`translate(360 ${475+380*dive}) rotate(${12*(1-dive)*Math.sin(time*5)})`}><Bottle oh={dive>.9}/></g>
      <rect x="53" y="846" width="614" height="136" rx="38" fill="#bfeef5" opacity=".82" stroke="none"/>
      <path d={`M80 846q30 -12 60 0${'t60 0'.repeat(8)}`} stroke={fur} strokeWidth="6" transform={`translate(${8*Math.sin(time*2)} 0)`}/>
      {BLOBS.map(i => {
        const g = ease((p-.5-i*.06)*2.2);
        return g>0 && <path key={i} d={DAB} fill={fur}
          transform={`translate(${360+(i-2)*(30+90*g)} ${846-40*Math.sin(Math.PI*g)-10*(i%2)}) scale(${.75*ease(g*4)})`}/>;
      })}
      {splash>0 && splash<1 && DROPS.map(i => <use key={i} href="#water"
        transform={`translate(${360+(i-2.5)*(30+70*splash)} ${835-180*Math.sin(Math.PI*splash)*(1-.15*Math.abs(i-2.5))}) scale(.45)`}/>)}
    </>;
  }
  if (step === 3) {
    const sweep = ease((p-.12)*1.5);
    const alarm = ease((p-.82)*6);
    return <>
      <Water time={time}/>
      <g transform={`translate(0 ${Math.sin(time*2.5)*8})`}><Ring d={RING_BACK}/><Ring d={RING_FRONT}/></g>
      <g transform={`translate(160 ${600+6*Math.sin(time*3)}) scale(.9)`}><Bottle oh={false}/></g>
      <path d="M222 600H335" stroke="#c2876d" strokeDasharray="4 16" opacity={ease(p*4)}/>
      <g transform={`rotate(${Math.sin(time*40)*5*alarm} 470 600)`}>
        <rect x="452" y="452" width="36" height="34" rx="9" fill="#ffb174"/>
        <circle cx="470" cy="600" r="122" fill="#ffb174"/>
        <circle cx="470" cy="600" r="100" fill={fur}/>
        <path d={DIAL} stroke="#d2bdf5" strokeWidth="22" strokeLinecap="butt" pathLength="1" strokeDasharray={`${sweep} 1`}/>
        <path d={DIAL} stroke="#a1e1ef" strokeWidth="22" strokeLinecap="butt" pathLength="1" strokeDasharray={`${Math.min(sweep, .5)} 1`}/>
        <path d="M470 498V526M470 674V702"/>
        <path d="M470 600V528" transform={`rotate(${360*sweep} 470 600)`}/>
        <circle cx="470" cy="600" r="7" fill={ink}/>
      </g>
      {alarm>0 && <path d="M372 470L352 448M568 470L588 448" stroke="#f38a48" strokeWidth="9" opacity={alarm}/>}
    </>;
  }
  if (step === 4) {
    const rub = Math.sin(time*7)*40;
    const skin = .75*ease((p-.25)*2);
    return <>
      <ellipse cx="360" cy="966" rx="272" ry="19" fill="#bfeef5"/>
      <g transform={PUP}>
        <Pup time={time} tilt={1.8*Math.sin(time*3)} mood={p>.45 ? 'surprised' : 'curious'} skin={skin} arms={false}/>
        {[-1, 1].map(k => <g key={k} fill="none">
          <path d={`M${357+k*100} 792Q${357+k*175} 800 ${357+k*197+rub} 838`} strokeWidth="50"/>
          <path d={`M${357+k*100} 792Q${357+k*175} 800 ${357+k*197+rub} 838`} stroke={tint(skin)} strokeWidth="37"/>
        </g>)}
        <g transform={`translate(${rub} 0)`}>
          <path d="M150 805Q357 860 564 805L572 872Q357 930 142 872Z" fill="#ffbc53"/>
          <path d="M248 836V884M357 846V892M466 836V884" stroke={fur} strokeWidth="14"/>
          {SPECKS.map(([x, y], i) => <path key={i} d={DAB} fill={fur} transform={`translate(${x} ${y}) scale(${.5*ease((p-.25-i*.1)*5)})`}/>)}
        </g>
        {[-1, 1].map(k => <ellipse key={k} cx={357+k*197+rub} cy="838" rx="30" ry="26" fill={tint(skin)}/>)}
        {[[110, 690], [602, 662]].map(([x, y], i) => {
          const f = (time*1.1+i*.45)%1;
          return <use key={i} href="#water" transform={`translate(${x} ${y+140*f}) scale(${.3*Math.sin(Math.PI*f)})`}/>;
        })}
      </g>
    </>;
  }
  if (step === 5) {
    const coat = ease((p-.12)*2);
    const rub = Math.sin(time*10)*9;
    return <>
      <g transform="translate(108 950) rotate(-6)">
        <rect x="-55" y="-26" width="110" height="52" rx="14" fill="#ffbc53"/>
        <path d="M-20 -18V18M20 -18V18" stroke={fur} strokeWidth="12"/>
      </g>
      <g transform={PUP}>
        <Pup time={time} tilt={1.8*Math.sin(time*3)} mood={p>.6 ? 'happy' : 'curious'} skin={.75*(1-ease((p-.18)*2))} cream={coat}
          arm={[RUB, `translate(${rub} ${rub*.55})`]}
          belly={<>
            {coat>0 && <>
              <path d="M232 818Q357 872 486 818" stroke="#dec4ae" strokeWidth="28" fill="none" pathLength="1" strokeDasharray={`${coat} 1`}/>
              <path d="M232 818Q357 872 486 818" stroke={fur} strokeWidth="18" fill="none" pathLength="1" strokeDasharray={`${coat} 1`}/>
            </>}
            <g transform="translate(320 872) scale(.62)"><Bottle oh={false}/></g>
          </>}/>
      </g>
      <Stars at={[[112, 760], [612, 760]]} s={i => .55*ease((p-.6-i*.08)*5)} time={time}/>
    </>;
  }
  // Bottle hops onto the towel, then waits there for the next swim.
  const hop = ease((p-.1)*2.5);
  return <>
    <SunBall x={585} y={415} s={.85} time={time}/>
    <path d="M58 976L96 924H238L216 976Z" fill="#ffbc53"/>
    <path d="M130 932L118 968M184 932L176 968" stroke={fur} strokeWidth="12"/>
    <g transform={`translate(${105+50*hop} ${885-210*Math.sin(Math.PI*hop)}) rotate(${-20*(1-hop)}) scale(.6)`}><Bottle oh={false}/></g>
    <g transform="translate(420 962) scale(.74) translate(-357 -956)">
      <Pup time={time} tilt={-4+1.8*Math.sin(time*3)} mood="happy" arm={[REACH, `rotate(${15+6*Math.sin(time*8)} 497 812)`]}/>
    </g>
    <Stars at={[[80, 800], [232, 808], [150, 720]]} s={i => .5*ease((p-.45-i*.1)*5)} time={time}/>
  </>;
}

export function Sun({ camera, step, time, p }: { camera: string; step: number; time: number; p: number }) {
  return <>
    <defs>
      <mask id="sun-ear-mask">
        <rect width="720" height="1280" fill="#fff" stroke="none"/>
        <path d={HEAD} fill="#000" stroke="#000" strokeWidth="8"/>
      </mask>
    </defs>
    {camera === 'pool-spf' ? <PoolSpf step={step} time={time} p={p}/> : <MissedEars step={step} time={time} p={p}/>}
  </>;
}
