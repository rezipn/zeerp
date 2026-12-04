import { Injectable, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs/operators';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { animate as motionAnimate, stagger as motionStagger } from 'motion';

/**
 * Lapisan animasi global zeerp:
 * - Lenis: smooth scrolling (window), digerakkan ticker GSAP.
 * - GSAP + ScrollTrigger: panel/kartu halaman muncul bertahap saat scroll.
 * - Motion: animasi mikro (item navigasi sidebar).
 * Diinisialisasi sekali dari Shell.
 */
@Injectable({ providedIn: 'root' })
export class AnimationService {
  private router = inject(Router);
  private lenis: Lenis | null = null;
  private started = false;

  init() {
    if (this.started) return;
    this.started = true;

    gsap.registerPlugin(ScrollTrigger);

    this.lenis = new Lenis({ lerp: 0.12, smoothWheel: true });
    this.lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add((time) => this.lenis?.raf(time * 1000));
    gsap.ticker.lagSmoothing(0);

    this.router.events
  .pipe(filter((e) => e instanceof NavigationEnd))
  .subscribe(() => {
    // Sinkronkan Lenis dengan halaman baru
    this.lenis?.scrollTo(0, { immediate: true });
    this.lenis?.resize();
    // Tunggu Angular selesai render halaman baru, lalu animasikan panelnya
    requestAnimationFrame(() => this.animatePageIn());
  });

    // Halaman pertama yang sedang terbuka
    requestAnimationFrame(() => this.animatePageIn());
  }

  /** Panel & kartu halaman muncul bertahap (GSAP + ScrollTrigger). */
  animatePageIn() {
    const panels = gsap.utils.toArray<HTMLElement>('.main .panel');
    if (panels.length === 0) return;
    gsap.set(panels, { opacity: 0, y: 18 });
    ScrollTrigger.batch(panels, {
      start: 'top 94%',
      once: true,
      onEnter: (els) =>
        gsap.to(els, {
          opacity: 1,
          y: 0,
          duration: 0.45,
          ease: 'power2.out',
          stagger: 0.06,
          overwrite: true,
        }),
    });
    ScrollTrigger.refresh();
  }

  /** Item navigasi sidebar muncul bertahap (Motion). */
  /** Item navigasi sidebar muncul bertahap (Motion). */
animateNavItems() {
  const items = document.querySelectorAll('.nav-item');
  if (items.length === 0) return;
  motionAnimate(
    items,
    { opacity: [0, 1], transform: ['translateY(10px)', 'translateY(0px)'] },
    { duration: 0.42, delay: motionStagger(0.045), ease: 'easeOut' },
  );
}
  destroy() {
    this.lenis?.destroy();
    this.lenis = null;
    ScrollTrigger.getAll().forEach((t) => t.kill());
    this.started = false;
  }
}
