import { useEffect, useState } from "react";
import { Gift } from "lucide-react";
import { lookupGiftIcon } from "../utils/giftIcons";

export function GiftImage({ id }: { id: number }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let active = true;
    void lookupGiftIcon(id).then(url => { if (active) setSrc(url); });
    return () => { active = false; };
  }, [id]);
  return src ? <img alt="" referrerPolicy="no-referrer" draggable={false} src={src} onError={() => setSrc(undefined)} />
    : <Gift size={22} aria-hidden />;
}
