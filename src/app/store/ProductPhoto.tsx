/**
 * OWNER: issue #6. The product photo, with the drawn illustration as a fallback
 * when the catalog's image cannot be loaded (the seeded image is served by the
 * demo store on another port, which is not always running).
 */
"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export function ProductPhoto({ src, alt, fallback }: { src: string; alt: string; fallback: ReactNode }) {
  const [failed, setFailed] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  // The error can fire before React attaches onError: check once after mount.
  useEffect(() => {
    const el = img.current;
    if (el && el.complete && el.naturalWidth === 0) setFailed(true);
  }, []);
  if (failed) return <>{fallback}</>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={img} src={src} alt={alt} onError={() => setFailed(true)} />;
}
