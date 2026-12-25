import { useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';

/**
 * For a screen that stays alive while others are shown over or beside it (a tab): each time
 * it is come back to, whatever it shows that has gone stale is asked for again. Opening a
 * screen does this by itself; coming back to one that never closed does not.
 * `kinds` are the first parts of the query names the screen shows, e.g. 'dashboard'.
 */
export function useRefreshOnFocus(kinds: readonly string[]) {
  const queryClient = useQueryClient();
  const seen = useRef(false);
  const wanted = useRef(kinds);
  useEffect(() => {
    wanted.current = kinds;
  });

  useFocusEffect(
    useCallback(() => {
      // The first time is the screen opening, which fetches what it needs anyway.
      if (!seen.current) {
        seen.current = true;
        return;
      }
      queryClient.refetchQueries({
        type: 'active',
        stale: true,
        predicate: query => wanted.current.includes(String(query.queryKey[0])),
      });
    }, [queryClient]),
  );
}
