'use client';

import { useEffect, useState } from 'react';

// False on the server and on the first client render, so both renders match; the real
// answer follows a moment later.
export function useMedia(query: string) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const m = matchMedia(query);
    const update = () => setOn(m.matches);
    update();
    m.addEventListener('change', update);
    return () => m.removeEventListener('change', update);
  }, [query]);
  return on;
}

export const PHONE = '(max-width: 767px)';
