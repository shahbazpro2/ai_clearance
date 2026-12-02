import { useEffect, useRef } from "react";

/**
 * Runs an effect once on initial component mount (safe against React Strict Mode
 * double-invocation) — ideal for initial API calls.
 */
export function useInitialEffect(effect: () => void | (() => void)) {
  const hasRunRef = useRef(false);

  useEffect(() => {
    if (hasRunRef.current) {
      return;
    }
    hasRunRef.current = true;
    return effect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
