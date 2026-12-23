'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';
import { RadioGroup, RadioGroupPill } from './ui/radio-group';

const OPTIONS = [['light', 'Light', Sun], ['dark', 'Dark', Moon], ['system', 'System', Monitor]] as const;
const CHANGED = 'glacier-theme';

// Same key and rule as the inline script in app/layout.tsx, which sets the first paint.
const saved = () => localStorage.getItem('theme') ?? 'system';
function apply() {
  const theme = saved();
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}

function subscribe(notify: () => void) {
  // `storage` covers other tabs, CHANGED covers this one.
  addEventListener('storage', notify);
  addEventListener(CHANGED, notify);
  return () => {
    removeEventListener('storage', notify);
    removeEventListener(CHANGED, notify);
  };
}

export function ThemeSync() {
  const theme = useSyncExternalStore(subscribe, saved, () => 'system');
  useEffect(() => {
    apply();
    const system = matchMedia('(prefers-color-scheme: dark)');
    system.addEventListener('change', apply);
    return () => system.removeEventListener('change', apply);
  }, [theme]);
  return null;
}

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, saved, () => 'system');
  return <RadioGroup variant="pills" aria-label="Theme" value={theme} onValueChange={next => {
    localStorage.setItem('theme', String(next));
    dispatchEvent(new Event(CHANGED));
  }}>
    {OPTIONS.map(([value, label, Icon]) => <RadioGroupPill key={value} value={value} aria-label={label} title={label} className="min-h-7 px-2">
      <Icon aria-hidden />
    </RadioGroupPill>)}
  </RadioGroup>;
}
