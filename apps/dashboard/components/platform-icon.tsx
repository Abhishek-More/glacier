import { RadioTower } from 'lucide-react';
import { platform } from '../lib/format';

export function PlatformIcon({ identifier, size = 24 }: { identifier: string; size?: number }) {
  const { key } = platform(identifier);
  return <svg width={size} height={size} viewBox="0 0 24 24" className="shrink-0" aria-hidden>
    {key === 'youtube' ? <><rect x="1" y="5" width="22" height="14" rx="4" fill="#E52323" /><path d="M10 9v6l5-3Z" fill="white" /></>
      : key === 'facebook' ? <><circle cx="12" cy="12" r="10.5" fill="#2366D9" /><path d="M13.6 23v-9h3l.5-3.5h-3.5V9c0-1.5.5-1.8 2-1.8h1.5V4.3c-5.5-.9-7.4.8-7.4 4.4v1.8H7V14h2.7v9Z" fill="white" /></>
      : key === 'instagram' ? <>
        <rect x="2" y="2" width="20" height="20" rx="6" fill="#CE3772" />
        <rect x="5.5" y="5.5" width="13" height="13" rx="4" fill="none" stroke="white" strokeWidth="1.5" />
        <circle cx="12" cy="12" r="3.2" fill="none" stroke="white" strokeWidth="1.5" /><circle cx="16" cy="8" r="1" fill="white" />
      </> : key === 'tiktok' ? <>
        <rect x="2" y="2" width="20" height="20" rx="6" fill="#111111" stroke="white" strokeOpacity=".25" />
        <path d="M12.7 5.5v9a2.3 2.3 0 1 1-2.3-2.3M12.7 5.5c.2 2.2 1.7 3.6 3.9 3.8" fill="none" stroke="white" strokeWidth="2" />
      </> : <RadioTower size={22} />}
  </svg>;
}
