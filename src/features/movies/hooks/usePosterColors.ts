import { useState, useEffect } from 'react';

interface PosterColors {
  topLeft: string;
  topRight: string;
  bottomLeft: string;
  bottomRight: string;
}

function rgbToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map(x => Math.round(x).toString(16).padStart(2, '0')).join('');
}

/** Brightness scale applied to sampled colors (0-1). Lower = more muted/dark. */
const COLOR_BRIGHTNESS = 0.3;

/** Average all pixels in a rectangular region, darkened to produce subtle background tones */
function sampleRegion(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
): string {
  const imageData = ctx.getImageData(x, y, w, h);
  const data = imageData.data;
  let r = 0, g = 0, b = 0;
  const pixels = w * h;
  for (let i = 0; i < data.length; i += 4) {
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
  }
  return rgbToHex(
    (r / pixels) * COLOR_BRIGHTNESS,
    (g / pixels) * COLOR_BRIGHTNESS,
    (b / pixels) * COLOR_BRIGHTNESS
  );
}

/** Rewrite TMDB URLs to w185 for CORS compatibility (w1280 doesn't support CORS) */
function toSmallTmdbUrl(path: string): string {
  if (!path.startsWith('http')) {
    return `https://image.tmdb.org/t/p/w185${path}`;
  }
  // Rewrite TMDB URLs from any size to w185
  const tmdbMatch = path.match(/^https?:\/\/image\.tmdb\.org\/t\/p\/\w+(\/.+)$/);
  if (tmdbMatch) {
    return `https://image.tmdb.org/t/p/w185${tmdbMatch[1]}`;
  }
  return path;
}

/**
 * Loads an image into an off-screen canvas and extracts
 * averaged colors from each corner quadrant.
 * Uses a small TMDB image size (w185) for fast download and CORS compatibility.
 */
export function usePosterColors(imagePath: string | null | undefined): PosterColors | null {
  const [colors, setColors] = useState<PosterColors | null>(null);

  useEffect(() => {
    if (!imagePath) {
      setColors(null);
      return;
    }

    const url = toSmallTmdbUrl(imagePath);

    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;

        ctx.drawImage(img, 0, 0);

        // Sample ~20% of each dimension from each corner
        const sw = Math.max(8, Math.floor(img.width * 0.2));
        const sh = Math.max(8, Math.floor(img.height * 0.2));

        const topLeft = sampleRegion(ctx, 0, 0, sw, sh);
        const topRight = sampleRegion(ctx, img.width - sw, 0, sw, sh);
        const bottomLeft = sampleRegion(ctx, 0, img.height - sh, sw, sh);
        const bottomRight = sampleRegion(ctx, img.width - sw, img.height - sh, sw, sh);

        setColors({ topLeft, topRight, bottomLeft, bottomRight });
      } catch {
        setColors(null);
      }
    };

    img.onerror = () => {
      setColors(null);
    };

    img.src = url;

    return () => {
      img.onload = null;
      img.onerror = null;
    };
  }, [imagePath]);

  return colors;
}
