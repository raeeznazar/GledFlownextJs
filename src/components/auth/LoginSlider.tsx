"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { Pause, Play } from "lucide-react";
import { cn } from "@/lib/utils";

interface Slide {
  src: string;
  alt: string;
}

const SLIDES: readonly Slide[] = [
  { src: "/login/slide-printer.jpg", alt: "A wide-format printer producing a colour proof" },
  { src: "/login/slide-finishing.jpg", alt: "Print finishing equipment in a workshop" },
  { src: "/login/slide-print-shop.jpg", alt: "Stacks of printed work in a print shop" },
  { src: "/login/slide-print-collage.jpg", alt: "A collage of printed marketing material" },
];

const HEADLINE = "Run every print job from one screen";
const AUTOPLAY_DELAY_MS = 5000;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export function LoginSlider(): React.JSX.Element {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isMotionReduced, setIsMotionReduced] = useState(false);

  useEffect(() => {
    const query = window.matchMedia(REDUCED_MOTION_QUERY);
    const sync = (): void => setIsMotionReduced(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  const isPlaying = !isPaused && !isMotionReduced;

  // Restarting on activeIndex also resets the delay after a manual jump.
  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setTimeout(
      () => setActiveIndex(index => (index + 1) % SLIDES.length),
      AUTOPLAY_DELAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [isPlaying, activeIndex]);

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label="What Gled Flow does for your print business"
      className="relative size-full overflow-hidden rounded-[28px] bg-brand-ink-panel"
    >
      {SLIDES.map((slide, index) => (
        <Image
          key={slide.src}
          src={slide.src}
          alt={slide.alt}
          fill
          sizes="(min-width: 1024px) 48vw, 0px"
          aria-hidden={index !== activeIndex}
          className={cn(
            "object-cover transition-opacity duration-700 ease-out",
            index === activeIndex ? "opacity-100" : "opacity-0",
          )}
        />
      ))}

      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-brand-ink-panel/95 via-brand-ink-panel/25 to-transparent"
      />

      <span className="absolute left-8 top-8 inline-flex items-center gap-2 rounded-full bg-white/12 px-3.5 py-1.5 text-body-sm font-medium text-white ring-1 ring-white/20 backdrop-blur-md">
        <span className="size-2 rounded-full bg-accent-red" aria-hidden />
        Gled Flow
      </span>

      <div className="absolute inset-x-0 bottom-0 flex flex-col gap-6 p-10">
        <h2 className="max-w-lg text-[32px] font-semibold leading-10 tracking-[-0.03em] text-white">
          {HEADLINE}
        </h2>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            {SLIDES.map((slide, index) => (
              <button
                key={slide.src}
                type="button"
                onClick={() => setActiveIndex(index)}
                aria-label={`Show slide ${index + 1} of ${SLIDES.length}`}
                aria-current={index === activeIndex}
                className="group flex h-6 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <span
                  className={cn(
                    "h-1.5 rounded-full transition-all duration-500",
                    index === activeIndex ? "w-10 bg-white" : "w-4 bg-white/35 group-hover:bg-white/60",
                  )}
                />
              </button>
            ))}
          </div>
          {!isMotionReduced && (
            <button
              type="button"
              onClick={() => setIsPaused(paused => !paused)}
              aria-label={isPaused ? "Play slideshow" : "Pause slideshow"}
              className="flex size-8 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md transition-colors hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              {isPaused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
