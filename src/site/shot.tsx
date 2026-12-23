// A real capture of the product (made by scripts/demo/shots.ts). Sizes come from shots.json, written with the images.
import sizes from "./shots.json";

type Name = keyof typeof sizes;
export function Shot({ name, alt, className = "", eager = false, width = "(min-width: 60rem) 58vw, 100vw" }: { name: Name; alt: string; className?: string; eager?: boolean; width?: string }) {
  const [w, h] = sizes[name];
  return (
    <figure className={`shot ${className}`}>
      <img src={`/site/img/${name}-900.webp`} srcSet={`/site/img/${name}-900.webp 900w, /site/img/${name}-1800.webp 1800w`} sizes={width} width={w} height={h} alt={alt} {...(eager ? { fetchPriority: "high" as const } : { loading: "lazy" as const, decoding: "async" as const })} />
    </figure>
  );
}
