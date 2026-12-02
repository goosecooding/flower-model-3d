"use client";

import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { createFlowerScene } from "@/lib/flower/scene";

const STAGES = {
  seed: {
    kicker: "For Maria",
    title: "Something quiet begins",
    text: "Just like the first moment I thought of you.",
  },
  grow: {
    kicker: "Every day",
    title: "Growing toward you",
    text: "Leaf by leaf, the way my love for you keeps growing.",
  },
  bloom: {
    kicker: "Just for you",
    title: "My heart, opening",
    text: "Every petal unfolds a little more of what I feel.",
  },
  done: {
    kicker: "Forever yours",
    title: "For you, Maria , Mi vida",
    text: "You make everything around you bloom.",
  },
};

export default function FlowerExperience() {
  const mountRef = useRef(null);
  const sceneRef = useRef(null);
  const captionRef = useRef(null);
  const replayRef = useRef(null);
  const [stage, setStage] = useState("seed");

  // Mount the three.js scene once
  useEffect(() => {
    // Dev-only: ?t=12 jumps the timeline to 12s (handy for tweaking a stage)
    const startAt =
      process.env.NODE_ENV !== "production"
        ? Number(new URLSearchParams(window.location.search).get("t")) || 0
        : 0;
    const flower = createFlowerScene(mountRef.current, { onStage: setStage, startAt });
    sceneRef.current = flower;
    return () => {
      flower.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Animate the caption every time the stage changes
  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.fromTo(
        "[data-line]",
        { y: 24, opacity: 0, filter: "blur(8px)" },
        { y: 0, opacity: 1, filter: "blur(0px)", duration: 1.2, stagger: 0.12, ease: "power3.out" }
      );
      gsap.to(replayRef.current, {
        autoAlpha: stage === "done" ? 1 : 0,
        y: stage === "done" ? 0 : 10,
        duration: 0.8,
        ease: "power2.out",
      });
    }, captionRef);
    return () => ctx.revert();
  }, [stage]);

  const current = STAGES[stage];

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-[#1c0e2a] text-white">
      <div ref={mountRef} className="absolute inset-0" aria-hidden="true" />

      {/* soft vignette */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(28,8,18,0.6)_100%)]" />

      <header className="pointer-events-none absolute left-0 right-0 top-0 flex items-center justify-between px-6 py-5 sm:px-10">
        <span className="font-display text-2xl italic tracking-wide text-white/90">Maria</span>
        <span className="hidden text-[11px] uppercase tracking-[0.35em] text-white/50 sm:inline">Made with love</span>
      </header>

      <div
        ref={captionRef}
        className="absolute bottom-0 left-0 right-0 flex flex-col items-start gap-4 px-6 pb-8 sm:flex-row sm:items-end sm:justify-between sm:px-10 sm:pb-10"
      >
        <div key={stage} className="max-w-md">
          <p data-line className="mb-2 text-[11px] uppercase tracking-[0.4em] text-rose-200/80">
            {current.kicker}
          </p>
          <h1 data-line className="font-display text-4xl leading-tight text-white sm:text-6xl">
            {current.title}
          </h1>
          <p data-line className="mt-2 text-sm text-white/60 sm:text-base">
            {current.text}
          </p>
        </div>

        <button
          ref={replayRef}
          type="button"
          onClick={() => {
            sceneRef.current?.replay();
          }}
          className="invisible rounded-full border border-white/25 bg-white/5 px-6 py-3 text-xs uppercase tracking-[0.3em] text-white/85 opacity-0 backdrop-blur-md transition-colors hover:border-rose-200/60 hover:bg-white/10"
        >
          Watch it bloom again
        </button>
      </div>
    </main>
  );
}
