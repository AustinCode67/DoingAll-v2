import { useEffect, useRef } from 'react';

/**
 * Pauses the hero's CSS animations while the hero is scrolled out of view, so nothing keeps
 * animating (and using the GPU or battery) behind the content the visitor is reading.
 * It sets the CSS variable `--hero-play` ("running" or "paused") on the element, and the
 * animations read it through `animation-play-state`. No React re-render happens.
 */
export function useHeroPlayState<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => {
      element.style.setProperty('--hero-play', entry?.isIntersecting ? 'running' : 'paused');
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return ref;
}
