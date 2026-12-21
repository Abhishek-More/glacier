import { ease, type BeautyShot } from './Barrier';

const ink = '#492d25';
const fur = '#fffefa';
const orange = '#ffa141';

export function PuppyHead({ time, tilt, mood, cream = 0, damp = 0, patch = false }: {
  time: number; tilt: number; mood: 'worried' | 'happy' | 'curious' | 'surprised'; cream?: number; damp?: number; patch?: boolean | number;
}) {
  const happy = mood === 'happy';
  const blink = ease(Math.abs(((time + .59) % 2.61) - 1.3) * 12);
  const wag = (happy ? 12 : 4) * Math.sin(time * (happy ? 9 : 5));
  return <g transform={`rotate(${tilt} 357 709)`} fill={fur}>
    <path transform={`rotate(${wag} 196 531)`} d="M213 500C177 486 135 529 101 596C68 663 113 701 196 636" fill="#d09965"/>
    <path transform={`rotate(${-wag} 527 522)`} d="M501 500C548 472 610 523 631 580C650 633 581 663 514 612" fill="#d09965"/>
    <path d="M353 440C480 433 553 512 564 599C598 696 513 764 370 773C240 781 114 733 153 615C161 502 241 451 353 440Z"/>
    <g transform={`rotate(${-tilt*.55 + wag*.25} 352 439)`}>
      <path d="M332 446C289 432 287 371 337 357C391 337 425 370 415 413C410 434 387 446 332 446Z" fill={orange}/>
      <path d="M351 355Q342 332 307 330Q309 360 351 355" fill="#8ab475" strokeWidth="5.3" transform={`rotate(${wag} 351 355)`}/>
      <path d="M351 359L359 343" strokeWidth="5.5"/>
    </g>
    <g stroke="none" fill="#ffd3bd"><ellipse cx="254" cy="671" rx="37" ry="22"/><ellipse cx="470" cy="657" rx="37" ry="22"/></g>
    {mood === 'worried' && <path d="M267 592Q283 593 293 581M412 576Q425 587 438 583" fill="none"/>}
    {happy ? <path d="M271 631Q289 604 307 629M403 623Q420 597 437 621" fill="none" strokeWidth="9"/> :
      <g fill={ink} stroke="none" transform={`translate(0 ${mood === 'curious' ? 10 : 0})`}>
        <ellipse cx="290" cy="629" rx="10" ry={2+11*blink}/><ellipse cx="420" cy="620" rx="10" ry={2+11*blink}/>
      </g>}
    <path fill={ink} stroke="none" d="M342 634Q337 622 355 622Q375 621 370 633Q358 654 342 634"/>
    {happy && <path d="M339 658Q360 715 376 657" fill="#ff997f" strokeWidth="5"/>}
    {mood === 'surprised' ? <ellipse cx="358" cy="672" rx="10" ry="13" fill="#ffb18d" strokeWidth="5"/> :
      <path d="M356 641C352 660 340 662 332 655M356 641C360 658 372 660 380 651" fill="none" strokeWidth="5.8"/>}
    {damp > 0 && <g opacity={damp}>
      <use href="#water" transform="translate(236 668) scale(.49)"/><use href="#water" transform="translate(266 691) scale(.26)"/>
      <use href="#water" transform="translate(487 625) scale(.31)"/>
    </g>}
    {cream > 0 && <path transform={`translate(470 660) scale(${.6+.4*cream} 1) translate(-470 -660)`} opacity={cream} d="M440 672Q456 645 485 649Q498 650 507 640Q515 671 481 679Q450 687 440 672" stroke="#dec4ae" strokeWidth="3.8"/>}
    {!!patch && <g transform={`translate(432 698) rotate(14) scale(${Number(patch)*.5})`}>
      <path d="M-6 -32Q0 -44 6 -32L14 -16Q15 -14 18 -14L35 -11Q48 -9 38 1L25 13Q23 15 24 18L27 35Q29 47 18 41L3 33Q0 31 -3 33L-18 41Q-29 47 -27 35L-24 18Q-23 15 -25 13L-38 1Q-48 -9 -35 -11L-18 -14Q-15 -14 -14 -16Z" transform="translate(0 -3) scale(.9)" fill="#ff8fb7" stroke="#a03f62" strokeWidth="4.8"/>
      <path d="M-24 -8L-13 -10Q-9 -10 -7 -15L-3 -22" fill="none" stroke="#ffe1ec" strokeWidth="4.2"/>
    </g>}
  </g>;
}

function CreamJar() {
  return <g>
    <path d="M273 834Q273 809 302 806H405Q432 806 432 835V886Q432 909 356 911Q273 911 273 885Z" fill="#ffab73"/>
    <path d="M283 817V799Q315 775 421 794V817Q416 836 350 835Q283 832 283 817Z" fill="#ffc49d" strokeWidth="5.5"/>
    <path d="M283 800Q280 786 325 784Q368 780 380 760Q381 776 402 783Q434 792 414 802Q368 819 296 807Z" fill={fur} strokeWidth="5"/>
    <path d="M342 872Q333 854 353 863Q373 851 365 871Q361 879 354 882Q345 877 342 872" fill="#fff6df" stroke="none"/>
  </g>;
}

export function Vanity({ time, camera, p }: { time: number; camera: BeautyShot['camera']; p: number }) {
  const clock = camera === 'clock';
  const reapply = camera === 'reapply';
  const damp = camera === 'damp';
  const hug = camera === 'hold';
  const serum = camera === 'serum';
  const dive = camera === 'dive';
  const joy = hug ? ease((p-.54)*4) : damp ? ease((p-.84)*6) : 0;
  const bounce = Math.sin(time*4)*4 - joy*9*Math.abs(Math.sin(time*6));
  const tilt = 1.8*Math.sin(time*3) + (clock ? -8*ease(p*2) : reapply ? -8*(1-ease(p*3)) : hug ? 6*joy : 0);
  const mood = joy>.45 ? 'happy' : (clock && p>.37) || serum ? 'surprised' : damp || hug ? 'curious' : 'worried';
  const swipe = reapply ? Math.sin(p*Math.PI) : damp ? Math.sin(ease(p*1.9)*Math.PI) : 0;
  const rub = (damp || reapply || camera === 'vanity') ? Math.sin(time*10)*9 : 0;
  const cream = clock ? 1-ease(p*2) : reapply ? ease((p-.51)*5) : damp ? ease((p-.37)*6)*(1-ease((p-.6)*3)) : hug || serum ? 0 : 1;
  const zoom = dive ? ease(p*2.5) : 0;
  const price = ease((p-.13)*7)*(1-ease((p-.79)*5));
  return <g transform={`translate(360 659) scale(${1+2.6*zoom}) translate(${-360-114*zoom} -659)`} fill={fur}>
    <ellipse cx="357" cy="956" rx="234" ry="26" fill="#f4e5d0" stroke="none"/>
    <path transform={`rotate(${Math.sin(time*10)*(joy*28+8)} 489 894)`} d="M468 847Q523 802 551 843Q585 886 497 913"/>
    <path d="M234 721C184 780 183 898 251 922Q353 955 467 918C525 898 533 777 478 722"/>
    <g transform={`translate(0 ${bounce})`}>
      <PuppyHead time={time} tilt={tilt} mood={mood} cream={cream} damp={damp ? 1-ease((p-.76)*4) : 0}/>
    </g>
    <path d="M196 837Q169 829 179 863Q193 937 227 950Q277 969 285 919Q291 881 248 854"/>
    <path d="M469 849Q532 816 539 855C546 890 499 962 461 955Q412 943 436 889"/>
    {hug ? <g transform={`translate(355 ${836+Math.sin(time*4)*7-joy*29})`}>
      <use href="#buddy" transform={`scale(${1.7+.35*joy})`}/>
      {[-1,1].map(side => <path key={side} transform={`scale(${side} 1) translate(${-21*joy} 0)`} d="M137 -36Q92 -69 57 -31Q30 2 72 21Q104 37 139 15"/>)}
    </g> : <>
      <path d="M251 761Q201 778 226 817Q245 849 307 819Q336 795 306 783"/>
      {serum ? <g transform={`translate(355 ${847+bounce})`}>
        <rect x="-44" y="-118" width="88" height="47" rx="10" fill="#b9a4dd"/>
        <rect x="-77" y="-84" width="154" height="167" rx="32" fill="#dbcbf8"/>
        <use href="#water" transform="scale(.72)"/>
      </g> : <CreamJar/>}
      {serum ? <g transform={`translate(490 ${752-142*ease(p*2.7)}) rotate(23)`}>
        <path d="M-26 -19V9L-10 59Q0 75 10 59L26 9V-19Z" fill="#fffefa"/>
        <rect x="-27" y="-123" width="54" height="84" rx="27" fill="#b9a4dd"/>
        <rect x="-45" y="-76" width="90" height="58" rx="10" fill="#decdfa"/>
        <path d={`M${96-46*ease(p*2.7)} ${74+101*ease(p*2.7)}Q144 27 57 -55Q32 -85 7 -61Q-17 -37 16 -8Q79 50 ${36-42*ease(p*2.7)} ${88+84*ease(p*2.7)}`}/>
        <use href="#water" transform={`translate(${51*ease((p-.68)*4)} ${77+124*ease((p-.68)*4)}) scale(${.62*ease((p-.25)*3)*(1-ease((p-.885)*10))})`}/>
      </g> : <g transform={`translate(${rub-81*swipe} ${bounce+80*swipe+rub*.55}) rotate(${swipe*-26} 480 730)`}>
        <path d="M497 819Q553 760 523 704Q496 660 460 683Q431 701 459 737L449 765"/>
      </g>}
    </>}
    {clock && <g transform={`translate(133 468) scale(${ease(p*6)*(1-ease((p-.8)*5))})`}>
      <circle r="74" fill="#ffb174"/><circle r="60"/>
      <path d="M0 -48V-42M0 48V42M-48 0H-42M48 0H42M0 0L-24 -13"/>
      <path d="M0 0V-36" transform={`rotate(${120*ease(p*1.9)})`}/><circle r="4" fill={ink}/>
    </g>}
    {camera === 'vanity' && <g transform={`translate(512 864) rotate(-10) scale(${price})`} strokeWidth="5">
      <path d="M-86 0L-49 -41H74Q86 -41 86 -28V28Q86 41 74 41H-49Z" fill="#fff0bd"/>
      <circle cx="-58" r="5" fill={ink}/><text x="9" y="16" fontSize="48" fill={ink} stroke="none">$60</text>
    </g>}
    {!dive && !hug && !serum && <path transform={`translate(565 464) scale(${.9+.19*Math.sin(time*8)})`} d="M0 0L16 -19M22 21L48 11" stroke="#f38a48" strokeWidth="9"/>}
    {joy>0 && [-1,1].map(side => <g key={side} transform={`translate(${360+222*side} ${464-61*joy+12*Math.sin(time*5+side)}) rotate(${side*15}) scale(${joy})`}>
      <path d="M0 20C-78 -24 -17 -57 0 -30C17 -57 78 -24 0 20" fill="#ffad92" strokeWidth="5"/>
    </g>)}
  </g>;
}
