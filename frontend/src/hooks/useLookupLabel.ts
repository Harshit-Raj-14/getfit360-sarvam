import { useEffect, useState } from 'react';

/** A lookup still running after this long is no longer in our list: the server is searching the web. */
const WEB_SEARCH_AFTER_MS = 4000;

/** What to say while a barcode is looked up: quick at first, then that the web is being searched. */
export function useLookupLabel(pending: boolean) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setSlow(true), WEB_SEARCH_AFTER_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [pending]);
  return pending && slow ?'Not in our list yet. Searching the web for it…' : 'Looking up the product…';
}
