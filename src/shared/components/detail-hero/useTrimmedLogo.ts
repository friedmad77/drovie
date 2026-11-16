import { useEffect, useState } from 'react';

/**
 * Clear logos often ship with transparent padding, which makes them look
 * indented and smaller than they are. This crops a logo to its visible pixels.
 *
 * The image is read through a canvas, which needs CORS. When the host doesn't
 * allow it (or anything else fails) the original URL is used unchanged, so the
 * worst case is the untrimmed logo, never a missing one.
 */

const ALPHA_THRESHOLD = 8; // ignore near-invisible anti-aliasing haze
const cache = new Map<string, string>();
const pending = new Map<string, Promise<string>>();

/** Bounding box of the pixels whose alpha exceeds the threshold, or null when there are none. */
export function findOpaqueBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  threshold = ALPHA_THRESHOLD
): { left: number; top: number; right: number; bottom: number } | null {
  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (data[row + x * 4 + 3] > threshold) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  return right < 0 ? null : { left, top, right, bottom };
}

function trim(url: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try {
        const { naturalWidth: w, naturalHeight: h } = img;
        if (!w || !h) return resolve(url);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return resolve(url);
        ctx.drawImage(img, 0, 0);
        const bounds = findOpaqueBounds(ctx.getImageData(0, 0, w, h).data, w, h);
        if (!bounds) return resolve(url);
        const cw = bounds.right - bounds.left + 1;
        const ch = bounds.bottom - bounds.top + 1;
        // Already tight (within 2%): keep the original, it's cacheable by the browser.
        if (cw >= w * 0.98 && ch >= h * 0.98) return resolve(url);
        const out = document.createElement('canvas');
        out.width = cw;
        out.height = ch;
        out.getContext('2d')?.drawImage(canvas, bounds.left, bounds.top, cw, ch, 0, 0, cw, ch);
        resolve(out.toDataURL('image/png'));
      } catch {
        // Tainted canvas or decode trouble.
        resolve(url);
      }
    };
    img.onerror = () => resolve(url);
    img.src = url;
  });
}

export function useTrimmedLogo(url: string | null | undefined): string | null {
  const [trimmed, setTrimmed] = useState<string | null>(() => (url ? cache.get(url) ?? null : null));

  useEffect(() => {
    if (!url) {
      setTrimmed(null);
      return;
    }
    const hit = cache.get(url);
    if (hit) {
      setTrimmed(hit);
      return;
    }
    setTrimmed(null);
    let cancelled = false;
    let job = pending.get(url);
    if (!job) {
      job = trim(url).then((result) => {
        cache.set(url, result);
        pending.delete(url);
        return result;
      });
      pending.set(url, job);
    }
    job.then((result) => {
      if (!cancelled) setTrimmed(result);
    });
    return () => {
      cancelled = true;
    };
  }, [url]);

  return trimmed;
}
