import type { ReactNode } from 'react';
import { ease } from './Barrier';
import { PuppyHead } from './Vanity';

type Mood = Parameters<typeof PuppyHead>[0]['mood'];

const fur = '#fffefa';
const peach = '#ffd3bd';
const blush = '#ff8f7d';
const sting = '#f0664f';
const lilac = '#dbcbf8';
const violet = '#b9a4dd';
const mint = '#bfe9d6';
const sea = '#8fd0b4';
const gold = '#ffca60';
const dusk = '#d6dcf7';
const drop = 'M0 -57C-7 -40 -42 -10 -42 13A42 39 0 0 0 42 13C42 -10 7 -40 0 -57Z';
const moon = 'M6 -23A20 20 0 1 0 6 15A22 22 0 0 1 6 -23Z';
const heart = 'M0 20C-78 -24 -17 -57 0 -30C17 -57 78 -24 0 20';
const dab = 'M-30 10Q-14 -17 15 -13Q28 -12 37 -22Q45 9 11 17Q-20 25 -30 10';
const itch = 'M-22 0Q-11 -12 0 0T22 0';
const zap = 'M-12 -34L8 -18L-8 -4L12 12L-4 26';
const nights = [0, 1, 2, 3, 4, 5, 6];
const stairs = ['#ffdcc4', '#ffcab4', lilac, dusk];

// Places a prop drawn around c at (x, y), keeping outlines as thick as the rest of the frame.
function At({ x, y, s, c = [0, 0], children }: { x: number; y: number; s: number; c?: [number, number]; children: ReactNode }) {
  return <g transform={`translate(${x-c[0]*s} ${y-c[1]*s}) scale(${s})`} strokeWidth={6.8/s}>{children}</g>;
}

// Apricot sitting, anchored by the top of the fruit. face draws on the tilted head; children sit in the lap.
function Pup({ at, s, time, mood, tilt = 0, rub = 0, cheek = false, face, children }: {
  at: [number, number]; s: number; time: number; mood: Mood; tilt?: number; rub?: number; cheek?: boolean; face?: ReactNode; children?: ReactNode;
}) {
  const bob = Math.sin(time*4)*4;
  const turn = tilt + 1.8*Math.sin(time*3);
  const r = rub*Math.sin(time*10);
  return <g transform={`translate(${at[0]-357*s} ${at[1]-330*s}) scale(${s})`} strokeWidth={6.8/s} fill={fur}>
    <ellipse cx="357" cy="956" rx="234" ry="26" fill="#f4e5d0" stroke="none"/>
    <path transform={`rotate(${Math.sin(time*9)*8} 489 894)`} d="M468 847Q523 802 551 843Q585 886 497 913"/>
    <path d="M234 721C184 780 183 898 251 922Q353 955 467 918C525 898 533 777 478 722"/>
    <g transform={`translate(0 ${bob})`}>
      <PuppyHead time={time} tilt={turn} mood={mood}/>
      <g transform={`rotate(${turn} 357 709)`}>{face}</g>
    </g>
    <path d="M196 837Q169 829 179 863Q193 937 227 950Q277 969 285 919Q291 881 248 854"/>
    <path d="M469 849Q532 816 539 855C546 890 499 962 461 955Q412 943 436 889"/>
    <path d="M251 761Q201 778 226 817Q245 849 307 819Q336 795 306 783"/>
    {children}
    {cheek ? <path transform={`translate(${r*9} ${bob+r*5})`} d="M497 819Q553 760 523 704Q496 660 460 683Q431 701 459 737L449 765"/> :
      <path d="M463 761Q513 778 488 817Q469 849 407 819Q378 795 408 783"/>}
  </g>;
}

function Tube() {
  return <g>
    <rect x="-46" y="-96" width="92" height="20" rx="6" fill={violet}/>
    <path d="M-42 -76H42L28 58H-28Z" fill={lilac}/>
    <rect x="-20" y="58" width="40" height="34" rx="9" fill={violet}/>
    <path d={moon} fill={fur} stroke="none" transform="translate(0 -14)"/>
  </g>;
}

// Native lap coordinates, like the pilot's cream jar.
function Jar() {
  return <g>
    <path d="M273 834Q273 809 302 806H405Q432 806 432 835V886Q432 909 356 911Q273 911 273 885Z" fill={mint}/>
    <path d="M283 817V799Q315 775 421 794V817Q416 836 350 835Q283 832 283 817Z" fill={sea}/>
    <use href="#star" transform="translate(353 864) scale(.55)"/>
  </g>;
}

function Bottle() {
  return <g>
    <rect x="-22" y="-92" width="44" height="34" rx="9" fill="#ffb174"/>
    <rect x="-50" y="-62" width="100" height="128" rx="28" fill="#ffe08a"/>
    <circle r="15" fill="#ffb174"/>
    <path d="M0 -24V-31M0 24V31M-24 0H-31M24 0H31"/>
  </g>;
}

function Night({ x, y, on = 0, rest = 0 }: { x: number; y: number; on?: number; rest?: number }) {
  return <g transform={`translate(${x} ${y})`}>
    <circle r="34" fill={dusk}/>
    {on>0 && <circle r="30" fill={lilac} stroke="none" opacity={on}/>}
    <path d={moon} fill={gold} strokeWidth="4.5" transform="translate(3 2) scale(.8)"/>
    {rest>0 && <path d="M16 -52H28L16 -40H28M34 -68H43L34 -59H43" strokeWidth="4.5" opacity={rest}/>}
  </g>;
}

// Close-up of the inside of a furry forearm, coming out of a sweater cuff.
function Arm({ time, children }: { time: number; children?: ReactNode }) {
  return <g transform={`translate(0 ${Math.sin(time*2)*4})`}>
    <path d="M118 628Q300 602 540 624Q648 634 652 700Q648 768 540 776Q300 798 118 774" fill={fur}/>
    <path d="M40 616H126Q138 700 126 786H40" fill="#ffcab4"/>
    <path d="M70 630V772M98 628V774" stroke="#f3a98c" strokeWidth="5"/>
    <ellipse cx="588" cy="700" rx="24" ry="30" fill={peach} stroke="none"/>
    {[672, 700, 728].map(y => <circle key={y} cx={y===700 ? 628 : 620} cy={y} r="8" fill={peach} stroke="none"/>)}
    {children}
  </g>;
}

function Spot({ s = 1, o = 1 }: { s?: number; o?: number }) {
  return <g transform={`translate(330 700) scale(${s})`} opacity={o}>
    <ellipse rx="46" ry="40" fill={mint} stroke={sea} strokeWidth="5"/>
    <path d="M-22 -14Q-14 -24 -2 -24" stroke={fur} strokeWidth="7"/>
  </g>;
}

function Zaps({ at, k, time }: { at: [number, number][]; k: number; time: number }) {
  return <>{k>0 && at.map(([x, y], i) => <path key={i} d={zap} stroke={sting} strokeWidth="7"
    transform={`translate(${x} ${y}) scale(${(i%2 ? 1 : -1)*k*(.9+.12*Math.sin(time*12))} ${k})`}/>)}</>;
}

function Itches({ at, k, time }: { at: [number, number][]; k: number; time: number }) {
  return <>{k>0 && at.map(([x, y], i) => <path key={i} d={itch} stroke={sting} strokeWidth="6" opacity={k}
    transform={`translate(${x} ${y+6*Math.sin(time*8+i*2)})`}/>)}</>;
}

function Retinol({ step, time, p }: { step: number; time: number; p: number }) {
  if (step === 1) {
    const squeeze = Math.max(0, Math.sin(time*6));
    return <>
      {nights.map(i => <Night key={i} x={105+i*85} y={392} on={ease((p-.1-.1*i)*8)}/>)}
      <Pup at={[360, 470]} s={.8} time={time} mood={p>.82 ? 'curious' : 'happy'} cheek rub={1}>
        <g transform={`translate(355 842) scale(${.82*(1-.08*squeeze)} .82)`}><Tube/></g>
      </Pup>
    </>;
  }

  if (step === 2) {
    const red = ease(p*2.5);
    const fall = ease((p-.3)*4.5);
    const hit = ease((p-.52)*4);
    return <>
      <Pup at={[360, 420]} s={.86} time={time} mood={hit>0 && hit<.8 ? 'surprised' : 'worried'}
        face={<g stroke="none" fill={blush} opacity={red}><ellipse cx="254" cy="671" rx="42" ry="26"/><ellipse cx="470" cy="657" rx="42" ry="26"/></g>}/>
      {[0, 1, 2, 3, 4, 5].map(i => {
        const f = (time*.5 + i*.37) % 1;
        const [x, y] = i%2 ? [457, 712] : [271, 724];
        return <path key={i} d="M-10 -3Q0 -11 10 -4Q3 7 -10 -3Z" fill="#ffe7da" strokeWidth="3.5" opacity={red*Math.sin(Math.PI*f)}
          transform={`translate(${x+34*Math.sin(i*2.1+f*5)} ${y+190*f}) rotate(${200*f+i*40})`}/>;
      })}
      {hit<1 && fall>0 && <use href="#water" transform={`translate(457 ${360+342*fall}) scale(${.5*(1-hit)})`}/>}
      {hit>0 && hit<1 && [-2.4, -1.57, -.7].map(a => <use key={a} href="#water"
        transform={`translate(${457+80*hit*Math.cos(a)} ${700+80*hit*Math.sin(a)}) scale(${.22*Math.sin(Math.PI*hit)})`}/>)}
      <Zaps at={[[105, 700], [615, 690]]} k={ease((p-.5)*6)} time={time}/>
    </>;
  }

  if (step === 3) {
    const flood = ease(p*1.5);
    const hurt = ease((p-.3)*2.5);
    return <>
      <g transform={`translate(360 432) scale(${.8*(1-.1*flood*Math.max(0, Math.sin(time*8)))} .8)`}><Tube/></g>
      <path d="M316 530V640M404 560V670" stroke="#c7b4ea" strokeWidth="6" strokeDasharray="22 26" strokeDashoffset={-time*260} opacity={flood}/>
      {[0, 1, 2, 3, 4, 5].map(i => {
        const f = (time*1.7 + i/6) % 1;
        return <path key={i} d={drop} fill={lilac} strokeWidth="18" opacity={flood*ease(f*8)*ease((1-f)*8)}
          transform={`translate(${360+10*Math.sin(i*2)} ${520+170*f}) scale(.22)`}/>;
      })}
      <g transform={`translate(${Math.sin(time*22)*3*hurt} 0)`}>
        <rect x="150" y="700" width="420" height="180" rx="44" fill={peach}/>
        <rect x="150" y="700" width="420" height="180" rx="44" fill={blush} opacity={.85*hurt}/>
        <path d="M184 740Q184 728 198 728" stroke="#fff1db" strokeWidth="7"/>
        <ellipse cx="360" cy="702" rx={40+130*flood} ry={10+22*flood} fill={lilac}/>
        <circle cx="300" cy="800" r="7" fill="#492d25" stroke="none"/><circle cx="420" cy="800" r="7" fill="#492d25" stroke="none"/>
        <path d={hurt<.5 ? 'M342 826Q360 846 378 826' : 'M336 838Q348 826 360 838T384 838'} strokeWidth="5.5"/>
      </g>
      <Zaps at={[[112, 770], [608, 770]]} k={hurt} time={time}/>
    </>;
  }

  if (step === 4) {
    const hop = [1, 2, 3].map(j => ease((p-.05-.22*j)*5));
    const x = 105 + 170*(hop[0]+hop[1]+hop[2]);
    const y = 422 - 60*hop.reduce((sum, h) => sum + Math.sin(Math.PI*h), 0);
    return <>
      {nights.map(i => <Night key={i} x={105+i*85} y={480}
        on={i%2 ? 0 : i ? ease((hop[i/2-1]-.85)*7) : ease(p*8)}
        rest={i%2 ? ease((hop[(i-1)/2]-.5)*4) : 0}/>)}
      <path d={drop} fill={lilac} strokeWidth="16" transform={`translate(${x} ${y}) scale(${.42*ease(p*8)})`}/>
      <Pup at={[360, 560]} s={.64} time={time} tilt={(x-360)/25} mood={p>.8 ? 'happy' : 'curious'}>
        <g transform="translate(355 842) scale(.82)"><Tube/></g>
      </Pup>
    </>;
  }

  if (step === 5) {
    const coat = ease((p-.08)*2.5);
    const away = ease((p-.5)*4);
    const lid = ease((p-.72)*5);
    const love = ease((p-.82)*6);
    return <>
      <g transform={`rotate(${time*20} 130 410)`} stroke="#f7a440" strokeWidth="7">
        {[0, 1, 2, 3, 4, 5, 6, 7].map(i => <path key={i} d="M130 360V344" transform={`rotate(${i*45} 130 410)`}/>)}
      </g>
      <circle cx="130" cy="410" r="36" fill={gold}/>
      <path d="M48 965A202 470 0 0 1 452 965" fill="#fff3c4" fillOpacity={.5*coat} stroke="#ffc54d" strokeWidth="8" pathLength={1} strokeDasharray={`${coat} 1`}/>
      <Pup at={[250, 580]} s={.62} time={time} mood={love>.5 ? 'happy' : 'curious'} cheek rub={1-away}>
        <g transform="translate(355 852)"><Bottle/></g>
      </Pup>
      <At x={565} y={730+136*away} s={.66}><Tube/></At>
      <rect x="490" y="800" width="150" height="130" rx="16" fill="#ffd9a8"/>
      <rect x="484" y="786" width="162" height="16" rx="8" fill="#ffc48a" transform={`rotate(${-105*(1-lid)} 488 794)`}/>
      <path d={heart} fill="#ffad92" strokeWidth="5" transform={`translate(565 ${700+6*Math.sin(time*4)}) scale(${1.1*love})`}/>
    </>;
  }

  const hop = [0, 1, 2].map(j => ease((p-.04-.22*j)*5));
  const k = hop[0] + hop[1] + hop[2];
  const arc = hop.reduce((sum, h) => sum + Math.sin(Math.PI*h), 0);
  const glow = ease((p-.7)*5);
  return <>
    {stairs.map((fill, i) => <g key={i}>
      <rect x={70+i*145} y={900-i*80} width="145" height={60+i*80} rx="18" fill={fill}/>
      <path d={moon} fill={gold} strokeWidth="4.5" transform={`translate(${145+i*145} ${930-i*80}) scale(.7)`}/>
    </g>)}
    <Pup at={[142+145*k, 686-80*k-60*arc]} s={.34} time={time} mood={p>.7 ? 'happy' : 'curious'}/>
    {glow>0 && [[430, 470], [480, 385], [365, 560]].map(([x, y], i) => <use key={i} href="#star"
      transform={`translate(${x} ${y}) scale(${glow*(.8+.2*Math.sin(time*5+i*2))})`}/>)}
  </>;
}

function Patch({ step, time, p }: { step: number; time: number; p: number }) {
  if (step === 1) {
    const spots: [number, number][] = [[355, 540], [254, 676], [358, 730], [470, 660]];
    return <>
      {[[150, 470], [575, 430]].map(([x, y], i) => <use key={i} href="#star" transform={`translate(${x} ${y}) scale(${.8+.25*Math.sin(time*5+i*2)})`}/>)}
      <Pup at={[360, 470]} s={.8} time={time} mood="happy" cheek rub={1}
        face={spots.map(([x, y], i) => <path key={i} d={dab} fill={fur} stroke="#dec4ae" strokeWidth="3.8"
          transform={`translate(${x} ${y}) scale(${ease((p-.1-.16*i)*6)})`}/>)}>
        <Jar/>
      </Pup>
    </>;
  }

  if (step === 2) {
    const bumps = [[236, 662], [262, 684], [278, 656], [454, 646], [480, 668], [496, 640]];
    const k = ease(p*3);
    return <>
      <At x={170} y={410+6*Math.sin(time*3)} s={.48} c={[352, 843]}><Jar/></At>
      <At x={360} y={410+6*Math.sin(time*3+2)} s={.46}><Tube/></At>
      <At x={550} y={418+6*Math.sin(time*3+4)} s={.6}><Bottle/></At>
      <circle cx={360+190*Math.sin(time*1.8)} cy="410" r="66" stroke="#f38a48" strokeWidth="6" strokeDasharray="12 14"/>
      <Pup at={[360, 520]} s={.7} time={time} mood="worried" cheek rub={1.4}
        face={<g stroke="none" fill={blush} opacity={k}>
          <ellipse cx="254" cy="671" rx="42" ry="26" opacity=".45"/><ellipse cx="470" cy="657" rx="42" ry="26" opacity=".45"/>
          {bumps.map(([x, y]) => <circle key={x} cx={x} cy={y} r="7" fill={sting}/>)}
        </g>}/>
      <Itches at={[[140, 690], [585, 680], [120, 760]]} k={k} time={time}/>
    </>;
  }

  if (step === 3) {
    const land = ease(p*3.5);
    const lift = ease((p-.42)*5);
    const fall = ease((p-.6)*8);
    const spread = ease((p-.72)*5);
    return <Arm time={time}>
      <circle cx="330" cy="700" r="50" stroke="#f38a48" strokeWidth="5" strokeDasharray="10 12" opacity={ease((p-.42)*6)}/>
      {spread>0 && <Spot s={spread}/>}
      {fall>0 && spread<1 && <path d={drop} fill={mint} strokeWidth="14" opacity={1-ease((p-.72)*10)}
        transform={`translate(330 ${450+230*fall}) scale(.5)`}/>}
      <g transform={`translate(330 ${700-280*(1-land)-240*lift})`} opacity={1-ease((p-.55)*8)}>
        <circle r="48" fill="#ffd36e"/><circle r="36" stroke="#e5a93f" strokeWidth="4"/>
        <use href="#star" transform="scale(.55)"/>
      </g>
    </Arm>;
  }

  if (step === 4) {
    const k = (p-.04)/.043;
    return <>
      {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => <g key={i} transform={`translate(${90+i*60} 420)`}>
        <circle r="22" fill={fur}/>
        <path d="M0 -18A18 18 0 0 0 0 18Z" fill={gold} stroke="none" opacity={ease((k-2*i)*3)}/>
        <path d="M0 -18A18 18 0 0 1 0 18Z" fill={violet} stroke="none" opacity={ease((k-2*i-1)*3)}/>
      </g>)}
      <path d="M450 392V378H630V392" stroke="#f38a48" strokeWidth="6" pathLength={1} strokeDasharray={`${ease((p-.55)*4)} 1`}/>
      <Arm time={time}>
        <Spot/>
        <use href="#star" transform={`translate(364 670) scale(${.6+.2*Math.sin(time*5)})`}/>
      </Arm>
    </>;
  }

  if (step === 5) {
    const red = ease(p*4)*(1-ease((p-.5)*4));
    const rinse = ease((p-.3)*6)*(1-ease((p-.66)*6));
    const no = ease((p-.62)*4);
    return <>
      <Arm time={time}>
        <Spot o={1-ease((p-.4)*3.5)}/>
        <circle cx="330" cy="700" r="58" fill={blush} stroke="none" opacity={.75*red}/>
        {[[306, 690], [340, 676], [352, 712], [318, 718]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="7" fill={sting} stroke="none" opacity={red}/>)}
      </Arm>
      <Itches at={[[240, 585], [420, 580]]} k={red} time={time}/>
      {rinse>0 && [0, 1, 2].map(i => {
        const f = (time*1.3 + i/3) % 1;
        return <use key={i} href="#buddy" transform={`translate(${330+14*Math.sin(i*3+time*4)} ${400+250*f}) scale(${.55*rinse*Math.sin(Math.PI*f)})`}/>;
      })}
      <At x={560} y={470} s={.5} c={[352, 843]}><Jar/></At>
      {no>0 && <g transform="translate(560 470)" stroke="#e8604c" strokeWidth="10">
        <circle r="74" pathLength={1} strokeDasharray={`${no} 1`}/>
        <path d="M-52 -52L52 52" pathLength={1} strokeDasharray={`${ease((p-.8)*6)} 1`}/>
      </g>}
    </>;
  }

  const joy = ease((p-.6)*4);
  return <>
    <g transform={`translate(578 424) scale(${ease((p-.25)*6)})`}>
      <circle r="44" fill="#d9f0c8"/>
      <path d="M-20 2L-6 16L20 -14" stroke="#5f9b4c" strokeWidth="9" pathLength={1} strokeDasharray={`${ease((p-.3)*4)} 1`}/>
    </g>
    <Pup at={[360, 470]} s={.8} time={time} mood="happy" cheek rub={1}
      face={<path d={dab} fill={fur} stroke="#dec4ae" strokeWidth="3.8" transform={`translate(470 662) scale(${ease((p-.15)*4)})`}/>}>
      <Jar/>
    </Pup>
    {joy>0 && [-1, 1].map(side => <path key={side} d={heart} fill="#ffad92" strokeWidth="5"
      transform={`translate(${360+250*side} ${600-50*joy+10*Math.sin(time*5+side)}) rotate(${side*15}) scale(${.8*joy})`}/>)}
  </>;
}

// retinol-pace and patch-test: six steps each.
export function Routine({ camera, step, time, p }: { camera: string; step: number; time: number; p: number }) {
  return camera === 'retinol-pace' ? <Retinol step={step} time={time} p={p}/> : <Patch step={step} time={time} p={p}/>;
}
