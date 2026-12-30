import { useEffect } from 'react';

let question: string | null = null;

/** Whether to go on to another page. Asks first while something here would be lost. For code that navigates; links ask by themselves. */
export const mayLeave = () => !question || window.confirm(question);

/** While `text` is set, leaving the page asks it first. Browsers use their own words when the tab is closed. */
export function useLeaveGuard(text: string | null) {
  useEffect(() => {
    if (!text) return;
    question = text;
    const close = (e: BeforeUnloadEvent) => e.preventDefault();
    const click = (e: MouseEvent) => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element).closest?.<HTMLAnchorElement>('a[href]');
      if (!link || link.target === '_blank' || link.hasAttribute('download') || mayLeave()) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('beforeunload', close);
    // Before Next's own handler on the link.
    document.addEventListener('click', click, true);
    return () => {
      question = null;
      window.removeEventListener('beforeunload', close);
      document.removeEventListener('click', click, true);
    };
  }, [text]);
}
