import { useState } from "react";
import {
  Layers,
  Send,
  Aperture,
  AudioLines,
  Sun,
  Terminal,
  Cloud,
  Timer,
  Box,
} from "lucide-react";

const placeholders = [
  Layers,
  Send,
  Aperture,
  AudioLines,
  Sun,
  Terminal,
  Cloud,
  Timer,
];

export function AppIcon({
  app,
  size = 36,
  index = 0,
}: {
  app: { image?: string; icon?: number };
  size?: 36 | 52;
  index?: number;
}) {
  const [failed, setFailed] = useState<string>();
  const { image, icon } = app;
  // 旁边已有应用名称，图标无需重复朗读。
  if (image && image !== failed)
    return (
      <img
        className="shrink-0 object-contain"
        width={size}
        height={size}
        alt=""
        src={image}
        onError={() => setFailed(image)}
      />
    );
  const Glyph = icon === undefined ? Box : (placeholders[icon] ?? Box);
  return (
    <span aria-hidden="true" className={"appicon c" + ((icon ?? index) % 8)}>
      <Glyph size={size === 52 ? 28 : 22} strokeWidth={2.3} />
    </span>
  );
}
