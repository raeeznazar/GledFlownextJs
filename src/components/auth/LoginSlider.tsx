"use client";

import { useEffect, useRef, useState } from "react";
import SimpleImageSlider from "react-simple-image-slider";

const SLIDE_URLS: readonly string[] = [
  "/login/slide-printer.jpg",
  "/login/slide-finishing.jpg",
  "/login/slide-print-shop.jpg",
  "/login/slide-print-collage.jpg",
];

const HEADLINE = "Run every print job from one screen";

const AUTOPLAY_DELAY_SECONDS = 5;
const SLIDE_DURATION_SECONDS = 0.8;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export function LoginSlider(): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [activeIndex, setActiveIndex] = useState(0);
  const [isMotionReduced, setIsMotionReduced] = useState(false);

  // The slider only accepts pixel dimensions, so mirror the container's size.
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width: Math.round(width), height: Math.round(height) });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const query = window.matchMedia(REDUCED_MOTION_QUERY);
    const sync = (): void => setIsMotionReduced(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  const handleStartSlide = (index: number): void => setActiveIndex(index - 1);

  const isReady = size.width > 0 && size.height > 0;

  return (
    <div
      ref={containerRef}
      role="region"
      aria-roledescription="carousel"
      aria-label="What GledFlow does for your print business"
      className="relative size-full overflow-hidden rounded-3xl bg-brand-ink-panel"
    >
      {isReady && (
        <div className="absolute inset-0">
          <SimpleImageSlider
            key={`${size.width}x${size.height}`}
            width={size.width}
            height={size.height}
            images={SLIDE_URLS.map(url => ({ url }))}
            showBullets={false}
            showNavs={false}
            autoPlay={!isMotionReduced}
            autoPlayDelay={AUTOPLAY_DELAY_SECONDS}
            slideDuration={SLIDE_DURATION_SECONDS}
            bgColor="transparent"
            onStartSlide={handleStartSlide}
          />
        </div>
      )}

      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-brand-ink-panel via-brand-ink-panel/40 to-transparent"
      />

      <span className="absolute left-8 top-8 inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-body-sm font-semibold text-white backdrop-blur-md">
        <span className="size-2 rounded-full bg-accent-red" aria-hidden />
        GledFlow
      </span>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-6 p-10">
        <h2 className="max-w-lg text-[28px] font-bold leading-9 tracking-tight text-white">
          {HEADLINE}
        </h2>
        <div className="flex gap-2" aria-hidden>
          {SLIDE_URLS.map((url, index) => (
            <span
              key={url}
              className={`h-1.5 rounded-full transition-all duration-500 ${
                index === activeIndex ? "w-10 bg-white" : "w-4 bg-white/35"
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
