import { invoke } from "@tauri-apps/api/core";

type GiftIcons = Record<number, string>;

let catalog: Promise<GiftIcons> | undefined;
let retryAfter = 0;

export async function lookupGiftIcon(id: number): Promise<string | undefined> {
  if (Date.now() < retryAfter) return;
  try {
    catalog ??= invoke<GiftIcons>("get_gift_icons");
    return (await catalog)[id];
  } catch {
    catalog = undefined;
    retryAfter = Date.now() + 60_000;
  }
}
