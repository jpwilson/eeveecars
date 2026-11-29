import { useEffect, useState } from "react";

export type HeroTone = "light" | "dark";

/**
 * Is the part of the hero photo under the headline light or dark? Samples the top-left
 * of the image (where the headline sits on desktop) on a tiny canvas and returns "dark"
 * when its mean luminance is low, so the headline can switch to white on a dark wash.
 * Returns "light" until it knows, and stays "light" if the image cannot be read.
 */
export function useHeroTone(url: string | null | undefined): HeroTone {
  const [tone, setTone] = useState<HeroTone>("light");
  useEffect(() => {
    setTone("light");
    if (!url || typeof window === "undefined") return;
    let cancelled = false;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (cancelled) return;
      try {
        const W = 64;
        const H = Math.max(1, Math.round((W * img.naturalHeight) / img.naturalWidth));
        const canvas = document.createElement("canvas");
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, W, H);
        // the headline block: left 62 %, top 50 % of the frame
        const data = ctx.getImageData(0, 0, Math.round(W * 0.62), Math.round(H * 0.5)).data;
        let sum = 0;
        let n = 0;
        for (let i = 0; i < data.length; i += 4) {
          sum += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
          n++;
        }
        if (n) setTone(sum / n < 0.42 ? "dark" : "light");
      } catch {
        // unreadable (cross-origin): keep the light wash
      }
    };
    img.src = url;
    return () => {
      cancelled = true;
    };
  }, [url]);
  return tone;
}
