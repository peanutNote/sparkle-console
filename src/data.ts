export type Certificate = {
  hash: string;
  name: string;
  team: string;
  expires: number;
};
export type AppInfo = {
  uid?: string;
  cert?: Certificate;
  account?: string;
  key?: string;
  keySource?: "generate" | "pem";
  profile?: string;
  notarize?: boolean;
  feed?: string;
  channel?: string;
  mode?: string;
  signing?: string;
  deleting?: boolean;
  busy?: boolean;
  warning?: string;
  image?: string;
  name: string;
  id: string;
  icon: number;
};
export type Release = {
  id: string;
  v: string;
  b: number | string;
  beta: boolean;
  date: number;
  mode: string;
  notes: string;
  url: string;
  size: number;
  sig: string;
  min: string;
  off?: boolean;
  notaryStatus?: string;
  arch?: string;
};
export type State = {
  apps: AppInfo[];
  items: Release[];
  logs: string[];
  host: string;
};
export const day = 86400000;
export const modes = ["全量发布", "分阶段发布", "关键更新"];
const apps = [
  "Orbit",
  "FlowNote",
  "PixelCraft",
  "WaveBox",
  "Luma",
  "DevKit",
  "Nimbus",
  "Focus",
].map((name, icon) => ({ name, id: "com.studio." + name.toLowerCase(), icon }));
const newest = [
  "3.2.0",
  "2.5.0-beta.2",
  "1.8.4",
  "4.0.1",
  "2.1.3",
  "1.4.0",
  "2.3.5",
  "1.0.0",
].map((v, i) => ({
  id: apps[i].id,
  v,
  b: [320, 252, 184, 401, 213, 140, 235, 100][i],
  beta: i === 1 || i === 6,
  date: Date.now() - [0.5, 2, 5, 8, 29, 60, 99, 150][i] * 3600000,
  mode: modes[i === 2 ? 1 : 0],
  notes: "优化启动速度，修复已知问题。",
  url: "https://downloads.example.com/" + apps[i].name + "-" + v + ".zip",
  size: 35482000,
  sig: "DEMO_SIGNATURE",
  min: "12.0",
}));
const items = [
  ...newest,
  ...newest.map((r, i) => ({
    ...r,
    b: r.b - 1,
    v: r.v.split(".")[0] + ".0.0-beta.1",
    beta: true,
    date: r.date - 10 * day,
    url: r.url.replace(r.v, "previous"),
  })),
];
export const initial: State = {
  apps,
  items,
  logs: items.map(
    (r, i) =>
      new Date(r.date).toLocaleString() +
      " · 发布 " +
      apps[i % apps.length].name +
      " " +
      r.v,
  ),
  host: "https://updates.example.com",
};
export const fmt = (n: number) => n.toLocaleString("en-US");
export const stamp = (t: number) =>
  new Date(t).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export function ago(t: number) {
  const m = Math.floor((Date.now() - t) / 60000);
  return m < 1
    ? "刚刚"
    : m < 60
      ? m + " 分钟前"
      : m < 1440
        ? Math.floor(m / 60) + " 小时前"
        : Math.floor(m / 1440) + " 天前";
}
const values = [
  950, 1450, 1320, 1210, 1800, 1720, 1280, 1690, 2120, 1850, 1670, 2210, 2470,
  2190, 1580, 1820, 2450, 2210, 1970, 2560, 2770, 2260, 2050, 2480, 3100, 2810,
  2470, 2700, 3360, 3090,
];
export type Counts = Record<string, number>;
export function compareBuild(a: number | string, b: number | string) {
  const x = String(a).split("."),
    y = String(b).split(".");
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const left = BigInt(x[i] || 0),
      right = BigInt(y[i] || 0);
    if (left !== right) return left < right ? -1 : 1;
  }
  return 0;
}
export function incrementBuild(b: number | string) {
  const parts = String(b).split(".");
  parts.push(String(BigInt(parts.pop()!) + 1n));
  return parts.join(".");
}
export function series(icon: number, range: number, counts?: Counts) {
  const weight = icon < 0 ? 100 : ([32, 21, 15, 12, 8, 6, 4, 2][icon] ?? 0);
  return values.slice(-range).map((v, i) => {
    const k = 30 - range + i;
    if (counts) {
      const d = new Date(Date.now() - (29 - k) * day);
      const key = d.toISOString().slice(0, 10) + "/" + icon + "/";
      return {
        date: key.slice(5, 10).replace("-", "/"),
        stable: counts[key + "stable"] ?? 0,
        beta: counts[key + "beta"] ?? 0,
      };
    }
    return {
      date: new Date(Date.now() - (29 - k) * day).toLocaleDateString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
      }),
      stable: Math.round((v * weight) / 100),
      beta: Math.round(((v * 0.28 + 130 * Math.sin(k * 1.46)) * weight) / 100),
    };
  });
}
export const total = (icon: number, n: number, counts?: Counts) =>
  series(icon, n, counts).reduce((s, r) => s + r.stable + r.beta, 0);
const escapeXML = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export function feed(app: AppInfo, items: Release[], base?: string) {
  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
<channel>
<title>${escapeXML(app.name)}</title>
${items
  .filter((r) => r.id === app.id && !r.off)
  .map(
    (r) => `<item>
  <title>${escapeXML(r.v)}</title>
  <pubDate>${new Date(r.date).toUTCString()}</pubDate>
  <sparkle:version>${escapeXML(String(r.b))}</sparkle:version>
  <sparkle:shortVersionString>${escapeXML(r.v)}</sparkle:shortVersionString>
  <sparkle:minimumSystemVersion>${escapeXML(r.min)}</sparkle:minimumSystemVersion>
  ${r.beta ? "<sparkle:channel>beta</sparkle:channel>" : ""}
  ${r.mode === modes[1] ? "<sparkle:phasedRolloutInterval>86400</sparkle:phasedRolloutInterval>" : r.mode === modes[2] ? "<sparkle:criticalUpdate/>" : ""}
  <description sparkle:format="plain-text">${escapeXML(r.notes)}</description>
  <enclosure url="${escapeXML(base ? base + "/" + app.id + "/download/" + r.b : r.url)}" length="${r.size}" type="application/octet-stream" sparkle:edSignature="${escapeXML(r.sig)}"/>
</item>`,
  )
  .join("\n")}
</channel></rss>`.replace(/\n +\n/g, "\n");
}

// 只挑选已发布且未撤回的最高 Build，公开字段逐一列出。
export function catalog(apps: AppInfo[], items: Release[], stable: boolean) {
  const latest = new Map<string, Release>();
  for (const r of items) {
    if (r.off || (stable && r.beta)) continue;
    const prev = latest.get(r.id);
    if (!prev || compareBuild(r.b, prev.b) > 0) latest.set(r.id, r);
  }
  return apps
    .flatMap((a) => {
      const r = latest.get(a.id);
      if (!r || a.deleting) return [];
      return [
        {
          name: a.name,
          id: a.id,
          v: r.v,
          b: r.b,
          date: r.date,
          beta: r.beta,
          min: r.min,
          arch: r.arch,
          size: r.size,
          notes: r.notes,
          url: "/feeds/" + a.id + "/download/" + r.b,
        },
      ];
    })
    .sort((a, b) => b.date - a.date);
}
