import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { RENDER_SCALE } from "../game/visuals";
import { Game, W, H } from "../game/engine";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "The Reign of the Zeppelines — v3.1 Claude Edition" },
      { name: "description", content: "A 16-bit WW2 arcade shooter with four campaigns, pilot radio chatter, destructible fortifications and homing missiles." },
      { property: "og:title", content: "The Reign of the Zeppelines — v3.1 Claude Edition" },
      { property: "og:description", content: "Take Britain, America or Germany into four dieselpunk battles with minibosses and pilot radio chatter." },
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
    <main className="flex h-screen w-screen items-center justify-center overflow-hidden bg-game-void">
      <canvas
        ref={ref}
        width={W * RENDER_SCALE}
        height={H * RENDER_SCALE}
        data-testid="game"
        aria-label="The Reign of the Zeppelines arcade game"
        className="max-h-full max-w-full"
        style={{ imageRendering: "pixelated", width: "min(100vw, calc(100vh * 16 / 9))", aspectRatio: "16 / 9" }}
      />
    </main>
  );
}
