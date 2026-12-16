/** Shape of public/game/manifest.json (written by `npm run art`). */
export interface AtlasFrame {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Anchor inside the frame. */
  ax: number;
  ay: number;
}

export interface GameManifest {
  version: string;
  world: { w: number; h: number };
  files: Record<string, { w: number; h: number; hash: string }>;
  atlases: {
    buildings: { file: string; lights: string; frames: Record<string, AtlasFrame> };
    ships: { file: string; frames: Record<string, AtlasFrame>; tops: Record<string, { x: number; y: number }[]>; headings: number };
    misc: { file: string; frames: Record<string, AtlasFrame> };
  };
  sheets: { foam: { file: string; frames: number; w: number; h: number }; waves: { file: string; frames: number; w: number; h: number } };
  icons: { file: string; size: number; names: string[] };
  decor: { frame: string; x: number; y: number }[];
}

export const gameAsset = (m: GameManifest, file: string) => `/game/${file}?v=${m.files[file]?.hash ?? m.version}`;

export async function loadManifest(signal?: AbortSignal): Promise<GameManifest> {
  // revalidate every load: asset URLs carry content hashes from the manifest, so a stale manifest means stale art
  const res = await fetch("/game/manifest.json", { signal, cache: "no-cache" });
  if (!res.ok) throw new Error(`manifest ${res.status}`);
  return (await res.json()) as GameManifest;
}
