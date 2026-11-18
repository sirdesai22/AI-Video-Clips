import type { AssetRequest } from "../contract";

type Kind = AssetRequest["kind"];
type Provider = "icons" | "procedural" | "logo-cascade" | "heygen-search" | "heygen-generate";

/** Ordered providers that can serve each asset kind. Characters come from the kit, not this ladder. */
export const LADDER: Record<Kind, readonly Provider[]> = {
  prop: ["heygen-search", "heygen-generate"],
  background: ["procedural", "heygen-search", "heygen-generate"],
  icon: ["icons", "heygen-search"],
  logo: ["logo-cascade"],
};

export const canServe = (kind: Kind, provider: Provider) => LADDER[kind].includes(provider);

export const KIND_DIR: Record<Kind, string> = {
  prop: "props",
  background: "backgrounds",
  icon: "icons",
  logo: "logos",
};
