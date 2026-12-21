import { ease } from './Barrier';
import { PuppyHead } from './Vanity';

const ink = '#492d25';
const fur = '#fffefa';
const coral = '#ff9e81';
const lilac = '#9455b8';
const spokes = [0,1,2,3,4,5,6,7];
const rays = [-2,-1,0,1,2];
type Beat = { step: number; time: number; p: number };

function Sunshine({ time }: { time: number }) {
  return <g transform={`rotate(${time*17})`} strokeWidth="5">
    {spokes.map(i => <path key={i} d="M0 59V75" transform={`rotate(${i*45})`} stroke="#e98931" strokeWidth="10"/>)}
    <circle r="42" fill="#ffce58"/>
  </g>;
}

function Lines({ p }: { p: number }) {
  return <g stroke="#b67854" strokeWidth="5" opacity={p} fill="none">
    <path d="M447 609l27 -14M452 620l31 -1M447 631l27 11M408 649q22 11 21 36M414 642q26 10 26 34"/>
  </g>;
}

function Car({ step, time, p }: Beat) {
  const driving = step===8;
  const years = step===6 ? ease(p*1.15) : 0;
  const tilt = 3*Math.sin(time*3);
  return <g transform={`translate(0 ${4*Math.sin(time*7)})`}>
    <ellipse cx="360" cy="954" rx="289" ry="23" fill="#f4e1ca" stroke="none"/>
    <rect x="95" y="810" width="97" height="142" rx="33" fill={ink}/>
    <rect x="528" y="810" width="97" height="142" rx="33" fill={ink}/>
    <path d="M76 785L119 535Q131 429 222 428H498Q591 429 602 535L644 785Z" fill={coral}/>
    <path d="M113 763L153 535Q161 462 229 462H491Q559 462 567 535L607 763Z" fill="#dff4f7"/>
    {step===2 && <g transform="translate(206 696) rotate(-7)">
      <path d="M-25 0l-9 -75q0 -37 30 -24L11 0" fill="#f9c16b"/>
      <path d="M-24 -77l10 -6m-7 28l12 -6"/>
      <circle cx="25" cy="-41" r="29" fill="#ec8573"/><path d="M25 -69q-6 -30 20 -26Q48 -73 25 -69" fill="#90ce8e"/>
      <path d="M-58 -43l20 12 19 -12 20 12 20 -12 20 12 17 -12 -6 116H-48Z" fill="#f1b47f"/>
    </g>}
    <g transform={`translate(${step===2 ? 418 : 366} 766) scale(.65) translate(-357 -815)`}>
      <path d="M199 828Q222 738 272 730H470Q507 742 531 828" fill="#95d8c6"/>
      <PuppyHead time={time} tilt={tilt} mood={years>.55 ? 'surprised' : 'happy'}/>
      <g transform={`rotate(${tilt} 357 709)`}>
        <Lines p={years}/>
        {driving && <g transform={`translate(0 ${-300*(1-ease(p*3))})`} opacity={ease(p*5)}>
          <path d="M181 583L344 591Q340 692 270 680Q205 680 197 600ZM528 577L367 589Q372 689 447 677Q508 675 511 594Z" fill="#493949"/>
          <path d="M344 604Q355 593 367 604" strokeWidth="12"/>
          <path d="M232 632l26 -26m-5 44l39 -39m116 13l22 -22m-2 41l38 -38" stroke="#dfb7ec" strokeWidth="10"/>
        </g>}
      </g>
      <path d="M222 863C222 704 487 704 487 863" stroke={ink} strokeWidth="35"/>
      <ellipse cx="237" cy="794" rx="44" ry="40" fill={fur}/><ellipse cx="475" cy="794" rx="44" ry="40" fill={fur}/>
    </g>
    <rect x="62" y="747" width="596" height="157" rx="61" fill={coral}/>
    {[148,572].map(x=><circle key={x} cx={x} cy="825" r="45" fill="#ffedac"/>)}
    <path d="M269 811H451M292 841H428" strokeWidth="14"/>
    {step===6 ? <g transform="translate(360 380)">
      <rect x="-164" y="-47" width="328" height="94" rx="35" fill="#ffdf9a"/>
      <text y="16" fill={ink} stroke="none" fontSize="44">Year {Math.round(years*30)}</text>
    </g> : <g transform="translate(591 397) scale(.85)"><Sunshine time={time}/></g>}
    {driving && <use href="#star" transform={`translate(547 555) scale(${ease((p-.32)*5)})`}/>}
  </g>;
}

function Glass({ step, time, p }: Beat) {
  const front = step===3;
  const percent = front ? 96 : 71;
  const reveal = ease((p-(front ? .45 : .25))*3);
  return <g>
    <g transform="translate(125 570)"><Sunshine time={time}/></g>
    <text x="125" y="699" fontSize="41" fill={lilac} stroke="none">UVA</text>
    <g transform="translate(504 591) scale(.59) translate(-357 -620)">
      <path d="M218 730Q175 770 188 868Q358 898 534 868Q537 778 499 730" fill="#aee2c8"/>
      <PuppyHead time={time} tilt={3*Math.sin(time*3)} mood={!front && p>.4 ? 'surprised' : 'curious'}/>
    </g>
    <g transform={`translate(299 566) rotate(${front ? 17 : 2})`}>
      <rect x="-23" y="-190" width="46" height="380" rx="17" fill="#a3ddee"/>
      <path d="M3 -142V-70M3 -50V-26" stroke={fur} strokeWidth="10"/>
    </g>
    {rays.map(i=>{
      const y = 570+i*34;
      const x = 277-i*(front ? 10 : 1);
      return <g key={i} stroke={lilac} strokeWidth="8">
        <path d={`M200 ${y}H${x}`} strokeDasharray="14 13" strokeDashoffset={-time*88}/>
        <path d={`M${x+47} ${y}H${454+i*7}`} opacity={(front ? .09 : .62)*reveal} strokeDasharray="14 13" strokeDashoffset={-time*88}/>
        <circle cx={x} cy={y} r={5+3*Math.cos(time*8+i)} fill="#fff4bd" strokeWidth="3"/>
      </g>;
    })}
    <rect x="99" y="812" width="522" height="44" rx="22" fill="#efdfed"/>
    <rect x="104" y="817" width={512*percent*.01*reveal} height="34" rx="17" fill="#68c7aa" stroke="none"/>
    <text x="360" y="937" fill={ink} fontSize="54" stroke="none">{front && p<.42 ? '29 cars tested' : `${percent}% blocked`}</text>
  </g>;
}

function Fibers({ time, p }: { time: number; p: number }) {
  const depth = ease(p*2.1);
  return <g>
    <rect x="70" y="516" width="580" height="413" rx="63" fill="#ffc0ab"/>
    <path d="M70 611V569Q70 514 133 514H587Q650 514 650 569V611Q602 651 554 611T458 611T362 611T266 611T170 611T70 611Z" fill="#ffdaae"/>
    {rays.map(i=>{
      const split = ease((p-.42-Math.abs(i)*.07)*4);
      return <g key={i} transform={`translate(359 ${758+i*45})`}>
        <path d={`M-239 0Q-180 -28 -119 0T0 0T119 0T239 0`} stroke={i%2 ? '#b76b58' : '#c77d7e'} strokeWidth="26" pathLength="1" strokeDasharray={`${.5-.14*split} ${.28*split} 1 0`}/>
        <path d={`M-239 0Q-180 -28 -119 0T0 0T119 0T239 0`} stroke="#ffedc0" strokeWidth="14" pathLength="1" strokeDasharray={`${.5-.14*split} ${.28*split} 1 0`}/>
      </g>;
    })}
    {[-1,0,1].map(i=><g key={i} transform={`translate(${360+i*45} 399)`} stroke={lilac} strokeWidth="11">
      <path d={`M0 0V${depth*338}`} strokeDasharray="20 16" strokeDashoffset={-time*103}/>
      <path d={`M-15 ${depth*338-18}l15 18 15 -18`}/>
    </g>)}
    <text x="360" y="405" stroke="none" fill={lilac} fontSize="44" transform="translate(0 -40)">UVA</text>
    <text x="360" y="981" fill={ink} stroke="none" fontSize="40">Collagen fibers</text>
  </g>;
}

export function DriverWindow({ step, time, p }: Beat) {
  if (step===3 || step===4) return <Glass step={step} time={time} p={p}/>;
  if (step===5) return <Fibers time={time} p={p}/>;
  if (step===6 || step===8 || (step===2 && p>.43)) return <Car step={step} time={time} p={p}/>;
  const mirror = step===1;
  const tilt = mirror ? 9*Math.sin(p*6) : 2*Math.sin(time*3);
  const reach = ease(p*(step===2 ? 5 : 2.3));
  const keys = step===7 ? ease((p-.6)*5) : 0;
  return <g>
    {mirror && <>
      <rect x="271" y="825" width="178" height="129" rx="42" fill="#d8ad8c"/>
      <rect x="141" y="916" width="438" height="54" rx="25" fill="#f3cfa9"/>
      <rect x="55" y="342" width="610" height="556" rx="145" fill="#f4bd8d"/>
      <rect x="79" y="365" width="562" height="510" rx="127" fill="#dcf3f3"/>
      <path d="M119 483l63 -67m-49 91l24 -24" stroke={fur} strokeWidth="16"/>
    </>}
    {step===2 && <>
      <path d="M65 846Q178 816 349 852T655 858V924H65Z" fill="#96d5eb"/>
      <ellipse cx="360" cy="937" rx="311" ry="45" fill="#f7d697"/>
      <g transform="translate(119 423)"><Sunshine time={time}/></g>
    </>}
    <g transform={mirror ? 'translate(360 639) scale(.9) translate(-357 -620)' : undefined}>
      <path d={mirror ? 'M205 870Q189 772 243 730H465Q526 761 508 870Z' : 'M228 722Q164 798 199 931Q347 979 519 931Q546 800 480 722Z'} fill="#aee2c8"/>
      <PuppyHead time={time} tilt={tilt} mood={mirror ? p>.45 ? 'surprised' : 'curious' : 'happy'} cream={mirror ? 0 : reach}/>
      {mirror ? <g transform={`rotate(${tilt} 357 709)`}>
        <Lines p={ease(p*4)}/>
        <circle cx="451" cy="636" r="73" stroke="#e47a52" strokeWidth="5" pathLength="1" strokeDasharray={`${ease((p-.24)*3)} 1`}/>
      </g> : <>
        <g transform="translate(254 819) rotate(-8)">
          <path d="M-86 -133H86L66 94H-66Z" fill="#ffdc81"/>
          <rect x="-66" y="94" width="132" height="40" rx="11" fill="#f7ae54"/>
          <text y="-44" fontSize="42" fill={ink} stroke="none">SPF</text>
          <text y="27" fontSize="56" fill={ink} stroke="none">30+</text>
          <ellipse cx="-85" cy="42" rx="43" ry="55" fill={fur}/>
        </g>
        <g transform={`translate(${446+51*reach+55*keys} ${846-184*reach+91*keys})`}>
          <path d="M-25 32Q-36 107 -106 117Q-128 178 -47 165Q57 119 36 20" fill={fur}/>
          <g transform={`rotate(${14*Math.sin(time*5)}) scale(${keys})`}>
            <circle cy="51" r="42" stroke="#876b54" strokeWidth="11"/>
            <path d="M-20 93H23V139H42V164H21V187H-20Z" fill="#f9c557"/>
          </g>
          <ellipse rx="45" ry="52" fill={fur}/>
        </g>
      </>}
    </g>
  </g>;
}
