'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

/**
 * All scroll motion, driven by data attributes. Content stays visible without JS or with reduced motion.
 *   data-reveal            tilts up into place once
 *   data-parallax="80"     drifts by that many pixels while on screen
 *   data-hero-stage        starts tilted back and flattens as the page scrolls
 *   data-scrub-words       lights up [data-word] children one by one
 *   data-marquee="-1"      slides sideways with the scroll, in that direction
 *   data-draw              grows from left to right
 *   data-stack             a sticky card that shrinks as the next one covers it
 *   data-gallery           vertical scroll moves its [data-track] sideways (desktop)
 */
export function Reveal({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const mm = gsap.matchMedia(root);
    const all = (selector: string) => gsap.utils.toArray<HTMLElement>(selector);
    const through = (trigger: Element) => ({
      trigger,
      start: 'top bottom',
      end: 'bottom top',
      scrub: true,
    });

    mm.add('(prefers-reduced-motion: no-preference)', () => {
      all('[data-reveal]').forEach((el) => {
        gsap.from(el, {
          opacity: 0,
          y: 60,
          rotateX: -14,
          transformPerspective: 1000,
          duration: 0.8,
          ease: 'power3.out',
          clearProps: 'all',
          scrollTrigger: { trigger: el, start: 'top 88%', once: true },
        });
      });
      all('[data-parallax]').forEach((el) => {
        gsap.to(el, {
          y: Number(el.dataset.parallax),
          ease: 'none',
          scrollTrigger: through(el.parentElement!),
        });
      });
      all('[data-marquee]').forEach((el) => {
        const left = Number(el.dataset.marquee) < 0;
        gsap.fromTo(
          el,
          { xPercent: left ? 0 : -25 },
          { xPercent: left ? -25 : 0, ease: 'none', scrollTrigger: through(el) },
        );
      });
      all('[data-scrub-words]').forEach((el) => {
        gsap.fromTo(
          el.querySelectorAll('[data-word]'),
          { opacity: 0.12 },
          {
            opacity: 1,
            stagger: 0.1,
            ease: 'none',
            scrollTrigger: { trigger: el, start: 'top 80%', end: 'bottom 45%', scrub: true },
          },
        );
      });
      all('[data-draw]').forEach((el) => {
        gsap.from(el, {
          scaleX: 0,
          transformOrigin: 'left',
          ease: 'none',
          scrollTrigger: { trigger: el, start: 'top 85%', end: 'top 35%', scrub: true },
        });
      });
    });

    mm.add('(min-width: 1024px) and (prefers-reduced-motion: no-preference)', () => {
      all('[data-hero-stage]').forEach((el) => {
        gsap.fromTo(
          el,
          { rotateX: 18, scale: 0.92, transformPerspective: 1400, transformOrigin: '50% 0' },
          { rotateX: 0, scale: 1, ease: 'none', scrollTrigger: { start: 0, end: 450, scrub: 0.4 } },
        );
      });
    });

    mm.add(
      '(min-width: 1024px) and (min-height: 760px) and (prefers-reduced-motion: no-preference)',
      () => {
        const cards = all('[data-stack]');
        cards.slice(0, -1).forEach((card, i) => {
          gsap.fromTo(
            card.firstElementChild,
            { filter: 'brightness(1)' },
            {
              scale: 0.92,
              filter: 'brightness(0.7)',
              transformOrigin: '50% 0',
              ease: 'none',
              scrollTrigger: {
                trigger: cards[i + 1],
                start: 'top bottom',
                end: 'top 20%',
                scrub: true,
              },
            },
          );
        });
      },
    );

    mm.add(
      '(min-width: 1024px) and (min-height: 560px) and (prefers-reduced-motion: no-preference)',
      () => {
        const cleanups = all('[data-gallery]').map((section) => {
          const pin = section.querySelector<HTMLElement>('[data-pin]')!;
          const track = section.querySelector<HTMLElement>('[data-track]')!;
          // Layout offsets ignore the slide itself, so this stays right when measured mid-scroll.
          const distance = () => {
            const first = track.firstElementChild as HTMLElement,
              last = track.lastElementChild as HTMLElement;
            return Math.max(
              0,
              last.offsetLeft + last.offsetWidth - first.offsetLeft - track.clientWidth,
            );
          };
          section.dataset.pinned = '';
          const size = () => {
            section.style.height = `${pin.offsetHeight + distance()}px`;
          };
          size();
          ScrollTrigger.addEventListener('refreshInit', size);
          gsap.to(track.children, {
            x: () => -distance(),
            ease: 'none',
            scrollTrigger: {
              trigger: section,
              start: 'top 96px',
              end: () => `+=${distance()}`,
              scrub: true,
              invalidateOnRefresh: true,
            },
          });
          return () => {
            ScrollTrigger.removeEventListener('refreshInit', size);
            delete section.dataset.pinned;
            section.style.height = '';
          };
        });
        return () => cleanups.forEach((fn) => fn());
      },
    );

    // Pinned heights and late fonts move trigger points.
    ScrollTrigger.refresh();
    void document.fonts.ready.then(() => ScrollTrigger.refresh());
    return () => mm.revert();
  }, []);
  return <div ref={root}>{children}</div>;
}
