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
import { motion } from "motion/react";
import { fmt, series } from "./data";
export function Icon({ i }: { i: number }) {
  const I =
    [Layers, Send, Aperture, AudioLines, Sun, Terminal, Cloud, Timer][i] || Box;
  return (
    <span className={"appicon c" + i}>
      <I size={22} strokeWidth={2.3} />
    </span>
  );
}
function smooth(values: number[], w: number, h: number, max: number) {
  const d = w / (values.length - 1),
    y = (i: number) => h - (values[i] * h) / max;
  return values.reduce(
    (s, _, i) =>
      i
        ? s +
          ` C${(i - 0.55) * d} ${y(i - 1)},${(i - 0.45) * d} ${y(i)},${i * d} ${y(i)}`
        : "M0 " + y(0),
    "",
  );
}
export function Line({ color, i }: { color: string; i: number }) {
  const path = smooth(
    [
      [2, 5, 4, 10, 7, 9, 6, 14, 12, 18],
      [3, 7, 6, 11, 8, 12, 10, 17, 14, 19],
      [3, 6, 5, 10, 9, 15, 11, 13, 12, 19],
      [4, 9, 7, 12, 8, 13, 11, 17, 14, 18],
    ][i],
    86,
    32,
    21,
  );
  return (
    <svg className="spark" viewBox="0 0 86 32">
      <defs>
        <linearGradient id={"s" + i} x2="0" y2="1">
          <stop stopColor={color} stopOpacity=".24" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={path + "V32H0Z"} fill={"url(#s" + i + ")"} />
      <path d={path} fill="none" stroke={color} strokeWidth="2" />
    </svg>
  );
}
import {
  Select as Root,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "./components/ui/select";
import { Card } from "./components/ui/card";
export function Select({
  value,
  change,
  options,
  label,
}: {
  value: string;
  change: (value: string) => void;
  options: string[];
  label: string;
}) {
  return (
    <Root value={value} onValueChange={change}>
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" sideOffset={4}>
        {options.map((o) => (
          <SelectItem value={o} key={o}>
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Root>
  );
}
export function Chart({
  icon = -1,
  counts,
}: {
  icon?: number;
  counts?: import("./data").Counts;
}) {
  const [days, set] = useState(30),
    [idx, hover] = useState<number | null>(null);
  const data = series(icon, days, counts),
    max = Math.max(
      4,
      Math.ceil(
        Math.max(...data.map((p) => Math.max(p.stable, p.beta))) /
          (counts ? 4 : 400),
      ) * (counts ? 4 : 400),
    );
  const row = idx === null ? null : data[idx],
    x = ((idx || 0) * 100) / (days - 1);
  return (
    <Card className="chart">
      <div className="head">
        <h2>{counts ? "下载请求趋势" : "下载趋势"}</h2>
        <Select
          label="趋势周期"
          value={"近 " + days + " 天"}
          options={["近 7 天", "近 14 天", "近 30 天"]}
          change={(v) => {
            hover(null);
            set(+v.split(" ")[1]);
          }}
        />
      </div>
      <div className="legend">
        <b />
        稳定版
        <b />
        Beta 版
      </div>
      <div
        className="plot"
        tabIndex={0}
        role="group"
        aria-label="每日下载量，使用方向键查看"
        onKeyDown={(e) => {
          if (["ArrowLeft", "ArrowRight"].includes(e.key))
            hover(
              Math.max(
                0,
                Math.min(
                  days - 1,
                  (idx ?? -1) + (e.key === "ArrowRight" ? 1 : -1),
                ),
              ),
            );
        }}
        onBlur={() => hover(null)}
        onPointerLeave={() => hover(null)}
        onPointerMove={(e) => {
          const a = e.currentTarget.getBoundingClientRect();
          hover(
            Math.max(
              0,
              Math.min(
                days - 1,
                Math.round(((e.clientX - a.left) / a.width) * (days - 1)),
              ),
            ),
          );
        }}
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="gridline" style={{ top: i * 25 + "%" }}>
            <span>{fmt((max * (4 - i)) / 4)}</span>
          </div>
        ))}
        <svg
          width="100%"
          height="100%"
          viewBox="0 0 600 150"
          preserveAspectRatio="none"
        >
          {["var(--action)", "var(--teal)"].map((c, i) => {
            const p = smooth(
              data.map((v) => (i ? v.beta : v.stable)),
              600,
              150,
              max,
            );
            return (
              <g key={c}>
                <defs>
                  <linearGradient id={"fill" + i} x2="0" y2="1">
                    <stop stopColor={c} stopOpacity=".2" />
                    <stop offset="1" stopColor={c} stopOpacity=".01" />
                  </linearGradient>
                </defs>
                <path d={p + "V150H0Z"} fill={"url(#fill" + i + ")"} />
                <motion.path
                  key={days + ":" + icon}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  d={p}
                  fill="none"
                  stroke={c}
                  strokeWidth="2.4"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            );
          })}
        </svg>
        {data.map(
          (p, i) =>
            ((i % (days === 30 ? 5 : days === 14 ? 3 : 1) === 0 &&
              i < days - 2) ||
              i === days - 1) && (
              <span
                className="tick"
                key={i}
                style={{ left: (i * 100) / (days - 1) + "%" }}
              >
                {p.date}
              </span>
            ),
        )}
        {row && (
          <div className="cursor" style={{ left: x + "%" }}>
            <div role="status" style={x > 50 ? { right: 5 } : { left: 5 }}>
              {row.date}
              <br />
              稳定版　{fmt(row.stable)}
              <br />
              Beta 版　{fmt(row.beta)}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
