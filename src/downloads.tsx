import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Download,
  Monitor,
  PackageOpen,
  RefreshCw,
  FileText,
  LayoutDashboard,
} from "lucide-react";
import { Logo } from "./brand";
import { Button } from "./components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "./components/ui/dialog";
import { message, request } from "./session";
import type { catalog } from "./data";
import { Box } from "lucide-react";

type Item = ReturnType<typeof catalog>[number] & { image?: string };
function architecture(value?: string) {
  if (!value) return "";
  if (value.includes("arm64") && value.includes("x86_64")) return "通用版";
  return value.includes("arm64")
    ? "Apple 芯片"
    : value.includes("x86_64")
      ? "Intel"
      : value;
}
function DownloadRow({
  app: a,
  live,
  index,
}: {
  app: Item;
  live: boolean;
  index: number;
}) {
  const date = new Date(a.date);
  const system = ["macOS " + a.min + "+", architecture(a.arch)]
    .filter(Boolean)
    .join(" · ");
  const size =
    a.size < 1024
      ? a.size + " B"
      : a.size < 1048576
        ? (a.size / 1024).toFixed(1) + " KB"
        : (a.size / 1048576).toFixed(1) + " MB";
  return (
    <li>
      <div className="product">
        {a.image ? (
          <img alt="" width="52" height="52" src={a.image} />
        ) : (
          <span className={"appicon c" + (index % 8)}>
            <Box size={28} />
          </span>
        )}
        <div className="min-w-0">
          <h2>{a.name}</h2>
          <div>
            v{a.v} {a.beta && <span className="beta-tag">Beta</span>}
          </div>
        </div>
      </div>
      <div>
        {system}
        <small>{size} · ZIP</small>
      </div>
      <time dateTime={date.toISOString()}>
        {date.toLocaleDateString("zh-CN", {
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        })}
      </time>
      <Dialog>
        <DialogTrigger asChild>
          <Button variant="ghost" aria-label={a.name + " 更新说明"}>
            <FileText />
            更新说明
          </Button>
        </DialogTrigger>
        <DialogContent className="modal">
          <DialogTitle>
            {a.name} · v{a.v}
          </DialogTitle>
          <DialogDescription>
            Build {a.b} · {system} · {size}
          </DialogDescription>
          <p className="whitespace-pre-wrap">{a.notes}</p>
        </DialogContent>
      </Dialog>
      {live ? (
        <Button asChild>
          <a href={a.url} download aria-label={"下载 " + a.name + " v" + a.v}>
            <Download />
            下载
          </a>
        </Button>
      ) : (
        <Button disabled>演示版本</Button>
      )}
    </li>
  );
}
export function Downloads() {
  const [stable, setStable] = useState(false),
    [data, set] = useState<{ live: boolean; items: Item[] }>(),
    [error, fail] = useState(""),
    [refresh, retry] = useState(0);
  useEffect(() => {
    let active = true;
    const title = document.title;
    document.title = "Sparkle Hub · 应用下载";
    set(undefined);
    fail("");
    request(stable ? "downloads/stable" : "downloads")
      .then((r) => {
        if (active) set(r);
      })
      .catch((e) => {
        if (active) fail(message(e));
      });
    const reload = () => {
      if (!document.hidden) retry((n) => n + 1);
    };
    document.addEventListener("visibilitychange", reload);
    window.addEventListener("pageshow", reload);
    return () => {
      active = false;
      document.title = title;
      document.removeEventListener("visibilitychange", reload);
      window.removeEventListener("pageshow", reload);
    };
  }, [stable, refresh]);
  return (
    <div className="downloads">
      <div className="download-bar">
        <div className="head">
          <Logo />
          <Button variant="outline" asChild>
            <a href="/admin">
              <LayoutDashboard />
              管理平台
              <ArrowUpRight />
            </a>
          </Button>
        </div>
      </div>
      <main>
        <div className="catalog-heading head">
          <div>
            <h1>Mac 应用下载</h1>
            <p>
              {data && !data.live
                ? "演示环境，示例应用不提供安装包。"
                : "选择适用于你的 Mac 的版本，下载后解压即可安装。"}
            </p>
          </div>
          <div className="channels" role="group" aria-label="版本筛选">
            {["最新版本", "仅稳定版"].map((label, i) => (
              <Button
                key={label}
                variant="ghost"
                aria-pressed={stable === !!i}
                onClick={() => setStable(!!i)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
        <section
          className="catalog"
          aria-label="应用列表"
          aria-busy={!data && !error}
        >
          {data?.items.length ? (
            <>
              <div className="columns" aria-hidden="true">
                <span>应用 · {data.items.length}</span>
                <span>系统要求 / 文件大小</span>
                <span>发布日期</span>
              </div>
              <ul>
                {data.items.map((a, i) => (
                  <DownloadRow key={a.id} app={a} index={i} live={data.live} />
                ))}
              </ul>
            </>
          ) : (
            <div className="catalog-empty" role={error ? "alert" : "status"}>
              <div className="empty-art">
                <PackageOpen size={42} strokeWidth={1.6} />
              </div>
              <h2>
                {error
                  ? "无法加载应用"
                  : !data
                    ? "正在获取版本…"
                    : stable
                      ? "暂无稳定版"
                      : "暂无可下载的应用"}
              </h2>
              {(data || error) && (
                <>
                  <p>
                    {error ||
                      (stable
                        ? "可切换到最新版本，查看包含 Beta 在内的更新。"
                        : "应用发布后，最新版本会显示在这里。")}
                  </p>
                  <Button variant="outline" onClick={() => retry((n) => n + 1)}>
                    <RefreshCw />
                    刷新列表
                  </Button>
                </>
              )}
            </div>
          )}
        </section>
        {!!data?.items.length && (
          <p className="flex items-center gap-2 text-sm">
            <Monitor size={16} />在 Mac 的「关于本机」中查看芯片型号和系统版本。
          </p>
        )}
      </main>
    </div>
  );
}
