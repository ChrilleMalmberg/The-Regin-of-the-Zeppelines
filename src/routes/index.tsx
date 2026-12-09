import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { Game, W, H } from "../game/engine";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Starlance — Retro Shoot 'em Up" },
      { name: "description", content: "A retro side-scrolling arcade shoot 'em up." },
      { property: "og:title", content: "Starlance — Retro Shoot 'em Up" },
      { property: "og:description", content: "A retro side-scrolling arcade shoot 'em up." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const g = new Game(ref.current);
    g.start();
    (window as unknown as { __game?: Game }).__game = g;
    return () => g.stop();
  }, []);
  return (
    <main className="flex h-screen w-screen items-center justify-center overflow-hidden bg-black">
      <canvas
        ref={ref}
        width={W}
        height={H}
        data-testid="game"
        className="max-h-full max-w-full"
        style={{ imageRendering: "pixelated", width: "min(100vw, calc(100vh * 16 / 9))", aspectRatio: "16 / 9" }}
      />
    </main>
  );
}
