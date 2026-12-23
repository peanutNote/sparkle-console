import { ReleaseGuide } from "./release-guide";
import { copyText } from "./clipboard";
import {
  ConfigForm,
  Details,
  DeleteForm,
  SkillForm,
  Operations,
  risk,
} from "./management";
import { useState, useRef, useEffect } from "react";

import { toast } from "sonner";
import { Logo } from "./brand";
import { request, message, type Workspace } from "./session";
import { Input } from "./components/ui/input";
import { Label } from "./components/ui/label";
import { Textarea } from "./components/ui/textarea";
import { Card } from "./components/ui/card";
import { Separator } from "./components/ui/separator";
import { Avatar, AvatarFallback } from "./components/ui/avatar";
import { Badge as Chip } from "./components/ui/badge";
import { Dialog, DialogTitle, DialogContent } from "./components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
} from "./components/ui/dropdown-menu";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "./components/ui/popover";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "./components/ui/table";
import { MotionConfig, motion } from "motion/react";
import {
  LayoutDashboard,
  Boxes,
  Package,
  ChartNoAxesCombined,
  Rss,
  History,
  Settings,
  BookOpen,
  ArrowUpRight,
  PanelLeft,
  ChevronRight,
  LogOut,
  Bell,
  Plus,
  Download,
  Ellipsis,
  Copy,
  ArrowRight,
  ChevronsUpDown,
} from "lucide-react";
import { Button } from "./components/ui/button";
import { Chart, Icon, Line, Select } from "./visual";
import {
  type State,
  type Release,
  type AppInfo,
  initial,
  compareBuild,
  incrementBuild,
  ago,
  stamp,
  total,
  fmt,
  feed,
  modes,
} from "./data";

const pages = [
  "总览",
  "应用管理",
  "版本管理",
  "下载统计",
  "Appcast 源",
  "操作日志",
  "平台设置",
  "发布任务",
];
const icons = [
  LayoutDashboard,
  Boxes,
  Package,
  ChartNoAxesCombined,
  Rss,
  History,
  Settings,
  History,
];
const storage = "sparkle-hub-1";
const channels = ["全部渠道", "稳定版", "Beta 版"];
const channel = (r: Release) => channels[r.beta ? 2 : 1];
function Badge({ r }: { r: Release }) {
  return (
    <Chip className={"badge " + (r.beta ? "beta" : "")}>{channel(r)}</Chip>
  );
}
export default function Hub({
  workspace,
  logout,
}: {
  workspace: Workspace;
  logout: () => void;
}) {
  const [ws, setWs] = useState(workspace);
  const { live, counts } = ws;
  const [pending, wait] = useState(false);
  const seq = useRef(0);
  const [db, save] = useState<State>(workspace.state ?? initial);
  const [revision, revise] = useState(workspace.revision);
  const saving = useRef(false);
  const manualField = useRef<HTMLTextAreaElement>(null);
  const copyTrigger = useRef<HTMLButtonElement | null>(null);
  const [legacy, offer] = useState(() => {
    try {
      return !workspace.state && !!localStorage.getItem(storage);
    } catch {
      return false;
    }
  });
  const { apps, items, logs, host } = db;
  const [page, setPage] = useState(0),
    [side, toggle] = useState(false),
    [modal, open] = useState(""),
    [manualCopy, setManualCopy] = useState(""),
    [id, pick] = useState(apps[0]?.id ?? ""),
    [selected, show] = useState(items[0]),
    [filter, setFilter] = useState(channels[0]),
    [query, search] = useState(""),
    [read, seen] = useState(false),
    [error, setError] = useState("");
  async function reload() {
    const n = ++seq.current;
    const fresh: Workspace = await request("workspace");
    if (n !== seq.current || !fresh.state) return;
    setWs(fresh);
    save(fresh.state);
  }
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => {
      if (!document.hidden && !saving.current) reload().catch(() => {});
    }, 4000);
    return () => clearInterval(timer);
  }, [live]);
  useEffect(() => {
    if (id && !apps.some((a) => a.id === id)) {
      open("");
      pick(apps[0]?.id ?? "");
    }
  }, [apps, id]);
  async function run(
    path: string,
    data: Record<string, unknown>,
    success: string,
  ) {
    if (saving.current) return;
    if (!live && path === "delete") {
      const rest = apps.filter((x) => x.id !== id);
      if (
        await update(
          {
            apps: rest,
            items: items.filter((x) => x.id !== id),
            logs: logs.filter((l) => {
              const action = l.slice(l.indexOf(" · ") + 3);
              return (
                action !== "已添加 " + current.name &&
                !["已发布 ", "发布 ", "已撤回 "].some(
                  (prefix) =>
                    action.startsWith(prefix + current.name + " ") &&
                    items.some(
                      (r) =>
                        r.id === id &&
                        action === prefix + current.name + " " + r.v,
                    ),
                )
              );
            }),
          },
          success,
        )
      )
        pick(rest[0]?.id ?? "");
      return;
    }
    saving.current = true;
    wait(true);
    fail("");
    let created = false;
    try {
      const result = await request(path, data);
      if (path === "skill") {
        const link = document.createElement("a");
        link.download = result.filename;
        link.href = URL.createObjectURL(
          new Blob(
            [Uint8Array.from(atob(result.data), (c) => c.charCodeAt(0))],
            { type: "application/zip" },
          ),
        );
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      }
      open("");
      toast.success(success);
      created = path === "create";
    } catch (e) {
      fail(message(e));
    } finally {
      try {
        await reload();
        if (created) {
          pick(String(data.id));
          open("应用详情");
        }
      } catch {
        toast.warning("请刷新以获取最新状态");
      }
      saving.current = false;
      wait(false);
    }
  }
  function fail(text: string) {
    setError(text);
    if (text) toast.error(text);
  }
  const app = (key: string) => apps.find((a) => a.id === key)!;
  const current = app(id) ?? apps[0],
    url = (a: AppInfo) => a.feed ?? host + "/" + a.id + "/appcast.xml";
  const active = items.filter((r) => !r.off),
    latest = (a: AppInfo) => active.find((r) => r.id === a.id);
  const match = (a: AppInfo) =>
    [a.name, a.id].join(" ").toLowerCase().includes(query.trim().toLowerCase());
  const visible = apps.filter(
    (a) =>
      match(a) &&
      (filter === channels[0] || (latest(a) && channel(latest(a)!) === filter)),
  );
  function go(n: number) {
    setPage(n);
    search("");
    setFilter(channels[0]);
    open("");
  }
  function launch(m: string, key = id, r?: Release) {
    pick(key);
    if (r) show(r);
    fail("");
    if (m === "撤回版本") toast.warning("撤回不会让已安装的客户端降级");
    open(live && m === "发布新版本" ? "下载 Skill" : m);
  }
  async function update(change: Partial<State>, action: string) {
    if (saving.current) return false;
    saving.current = true;
    const next = {
      ...db,
      ...change,
      logs: [
        new Date().toLocaleString() + " · " + action,
        ...(change.logs ?? db.logs),
      ],
    };
    try {
      const result = await request("workspace", { revision, state: next });
      revise(result.revision);
      save(result.state ?? next);
      open("");
      toast.success(action);
      seen(false);
      offer(false);
      return true;
    } catch (e) {
      fail(message(e));
      return false;
    } finally {
      saving.current = false;
    }
  }
  async function copy(text: string, trigger: HTMLButtonElement) {
    if (await copyText(text, trigger)) toast.success("已复制到剪贴板");
    else {
      copyTrigger.current = trigger;
      setManualCopy(text);
    }
  }
  async function restore() {
    try {
      const old = JSON.parse(localStorage.getItem(storage) ?? "null");
      if (!old?.apps?.length || !old?.items?.length)
        throw Error("没有可导入的应用记录");
      if (await update(old, "已导入浏览器中的演示记录")) {
        pick(old.apps[0].id);
        show(old.items[0]);
      }
    } catch {
      toast.error("无法读取浏览器记录");
    }
  }
  const metrics = [
    ["应用总数", apps.length, Boxes, "var(--action)"],
    ["已发布版本", active.length, Package, "var(--violet)"],
    [
      live ? "近 30 天下载请求" : "近 30 天下载量",
      total(-1, 30, counts),
      Download,
      "var(--teal)",
    ],
    [
      live ? "今日下载请求" : "今日下载量",
      total(-1, 1, counts),
      ChartNoAxesCombined,
      "var(--orange)",
    ],
  ] as const;
  const add = (
    <Button variant="outline" onClick={() => launch("添加应用")}>
      <Plus />
      添加应用
    </Button>
  );
  const toolbar = (
    <div className="tools">
      {page !== 0 && (
        <Input
          aria-label="搜索应用"
          placeholder="搜索应用..."
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      )}
      <Select
        label="筛选渠道"
        value={filter}
        options={channels}
        change={setFilter}
      />
    </div>
  );
  function identity(a: AppInfo) {
    return (
      <Button
        variant="ghost"
        className="identity"
        onClick={() => launch("应用详情", a.id)}
      >
        {a.image ? (
          <img width="36" alt="" src={a.image} />
        ) : (
          <Icon i={a.icon} />
        )}
        <span>
          <strong>{a.name}</strong>
          <small>
            {a.id}
            {risk(a) && <span className="text-destructive"> · {risk(a)}</span>}
          </small>
        </span>
      </Button>
    );
  }
  function releases(list: Release[]) {
    return (
      <div className="releases">
        {list.length === 0 && <p>暂无版本</p>}
        {list.map((r) => (
          <Button
            variant="ghost"
            key={r.id + r.b}
            onClick={() => launch("版本详情", r.id, r)}
          >
            <Icon i={app(r.id).icon} />
            <span>
              <strong>{app(r.id).name}</strong>
              <small>v{r.v}</small>
            </span>
            {r.off ? <small>已撤回</small> : <Badge r={r} />}
            <time title={stamp(r.date)}>{ago(r.date)}</time>
          </Button>
        ))}
      </div>
    );
  }
  const xml = current
    ? feed(
        current,
        items,
        live ? current.feed?.split("/" + current.id + "/")[0] : undefined,
      )
    : "";

  const [scope, scopeSet] = useState("全部应用");
  const scoped = apps.find((a) => a.name === scope)?.icon ?? -1;
  return (
    <MotionConfig reducedMotion="user">
      <div
        className={side ? "shell switched" : "shell"}
        onInvalidCapture={(event) => {
          const field = event.target;
          if (
            field instanceof HTMLInputElement ||
            field instanceof HTMLTextAreaElement
          ) {
            const label = field.labels
              ?.item(0)
              ?.firstChild?.textContent?.trim();
            toast.warning(
              (label ? label + " · " : "") + field.validationMessage,
              { id: "validation" },
            );
          }
        }}
      >
        <aside>
          <Logo />
          <nav>
            {pages.slice(0, live ? 8 : 7).map((p, i) => {
              const I = icons[i];
              return (
                <div key={p}>
                  {(i === 0 || i === 4) && (
                    <small>{i === 0 ? "工作空间" : "管理"}</small>
                  )}
                  <Button
                    variant="ghost"
                    className={page === i ? "active" : ""}
                    aria-current={page === i ? "page" : undefined}
                    onClick={() => go(i)}
                  >
                    <I />
                    {p}
                  </Button>
                </div>
              );
            })}
          </nav>
          <ReleaseGuide live={!!live} />
          <a
            href="https://sparkle-project.org/documentation/"
            target="_blank"
            rel="noreferrer"
          >
            <BookOpen />
            Sparkle 文档
            <ArrowUpRight className="ml-auto" />
          </a>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="profile">
                <Avatar>
                  <AvatarFallback>A</AvatarFallback>
                </Avatar>
                <span>
                  admin<small>管理员</small>
                </span>
                <ChevronsUpDown className="ml-auto" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" className="w-44">
              <DropdownMenuItem onSelect={logout}>
                <LogOut />
                退出登录
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </aside>
        <main>
          <header>
            <Button
              variant="ghost"
              size="icon"
              aria-label="切换导航"
              onClick={() => toggle(!side)}
            >
              <PanelLeft />
            </Button>
            <Separator orientation="vertical" />
            <span>工作台</span>
            <ChevronRight size={15} />
            <strong>{pages[page]}</strong>
            <Button className="ml-auto" variant="ghost" asChild>
              <a href="/downloads">
                <Download />
                下载平台
              </a>
            </Button>
            <Chip variant="secondary">{live ? "发布工作区" : "演示环境"}</Chip>
            <Popover onOpenChange={(v) => v && seen(true)}>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="通知"
                  className="bell"
                >
                  <Bell />
                  {!read && <b />}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-88">
                <h2>通知</h2>
                {logs.slice(0, 6).map((l, i) => (
                  <div key={i} className="entry">
                    {l}
                  </div>
                ))}
              </PopoverContent>
            </Popover>
          </header>
          {legacy && (
            <div className="legacy">
              检测到旧版本的本地记录。首次保存前可导入，浏览器原记录将保留。
              <Button variant="outline" onClick={restore}>
                导入记录
              </Button>
              <Button variant="ghost" onClick={() => offer(false)}>
                暂不导入
              </Button>
            </div>
          )}
          <motion.div
            className="content"
            key={page}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
          >
            <div className="title head">
              <h1>{page === 0 ? "工作台总览" : pages[page]}</h1>
              {page === 1 ||
              (!apps.length && (page === 0 || page === 2 || page === 4)) ? (
                add
              ) : page <= 2 ? (
                <Button onClick={() => launch("发布新版本", apps[0].id)}>
                  <Plus />
                  发布新版本
                </Button>
              ) : page === 3 ? (
                <Select
                  label="统计应用"
                  value={scope}
                  options={["全部应用", ...apps.map((a) => a.name)]}
                  change={scopeSet}
                />
              ) : null}
            </div>
            {live && page === 0 && apps.some(risk) && (
              <Card className="pad">
                {apps.filter(risk).map((a) => (
                  <div className="head" key={a.id}>
                    {a.name} · {risk(a)}
                    <Button
                      variant="outline"
                      onClick={() => launch("应用详情", a.id)}
                    >
                      查看应用
                    </Button>
                  </div>
                ))}
              </Card>
            )}
            {page === 0 && (
              <>
                <div className="metrics">
                  {metrics.map(([title, n, I, c], i) => (
                    <Card key={title}>
                      <div>
                        <span
                          style={{
                            background: `color-mix(in srgb, ${c} 10%, white)`,
                            color: c,
                          }}
                        >
                          <I size={19} />
                        </span>
                        {title}
                      </div>
                      <strong>{fmt(n)}</strong>
                      {!live && <Line color={c} i={i} />}
                    </Card>
                  ))}
                </div>
                <div className="middle">
                  <Chart counts={counts} />
                  <Card className="recent">
                    <div className="head">
                      <h2>最近发布</h2>
                      <Button
                        variant="ghost"
                        className="link"
                        onClick={() => go(2)}
                      >
                        查看全部
                        <ChevronRight size={15} />
                      </Button>
                    </div>
                    {releases(active.slice(0, 4))}
                  </Card>
                </div>
              </>
            )}
            {page === 3 && (
              <>
                <Chart icon={scoped} counts={counts} />
                <Card className="pad">
                  <h2>
                    {live ? "近 30 天下载请求" : "近 30 天下载量"} ·{" "}
                    {fmt(total(scoped, 30, counts))}
                  </h2>
                  {live && (
                    <p>
                      按 UTC
                      统计下载请求，含重试。刷新页面更新数据，不代表安装成功。
                    </p>
                  )}
                  {apps
                    .filter((a) => scoped < 0 || a.icon === scoped)
                    .map((a) => (
                      <div key={a.id} className="entry">
                        {identity(a)}
                        <strong>{fmt(total(a.icon, 30, counts))}</strong>
                      </div>
                    ))}
                </Card>
              </>
            )}
            {(page === 0 || page === 1 || page === 4) && (
              <Card className="list">
                <div className="head">
                  <h2>
                    {page === 4 ? "更新源" : "应用列表"}
                    <em>{page === 4 ? apps.length : visible.length}</em>
                  </h2>
                  {page !== 4 && (
                    <div className="tools">
                      {toolbar}
                      {page === 0 && apps.length > 0 && add}
                    </div>
                  )}
                </div>
                <div className="scroll">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {(page === 4
                          ? ["应用名称", "SUFeedURL", "操作"]
                          : [
                              "应用名称",
                              "最新版本",
                              "发布渠道",
                              "发布状态",
                              live ? "近 30 天下载请求" : "近 30 天下载量",
                              "最后发布",
                              "操作",
                            ]
                        ).map((t) => (
                          <TableHead key={t}>{t}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(page === 4 ? apps : visible).map((a) => {
                        const r = latest(a);
                        return (
                          <TableRow key={a.id}>
                            <TableCell>{identity(a)}</TableCell>
                            {page === 4 ? (
                              <>
                                <TableCell>
                                  <Button
                                    variant="ghost"
                                    className="link"
                                    onClick={() => launch("Appcast 预览", a.id)}
                                  >
                                    {url(a)}
                                  </Button>
                                </TableCell>
                                <TableCell>
                                  <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label="复制地址"
                                    onClick={(e) =>
                                      copy(url(a), e.currentTarget)
                                    }
                                  >
                                    <Copy size={17} />
                                  </Button>
                                </TableCell>
                              </>
                            ) : (
                              <>
                                <TableCell>{r ? "v" + r.v : "—"}</TableCell>
                                <TableCell>
                                  {r ? <Badge r={r} /> : "—"}
                                </TableCell>
                                <TableCell>
                                  <span
                                    className={
                                      "status " +
                                      (!r
                                        ? "idle"
                                        : r.mode === modes[1]
                                          ? "phase"
                                          : "")
                                    }
                                  >
                                    {!r
                                      ? "未发布"
                                      : r.mode === modes[1]
                                        ? "分阶段发布"
                                        : "已发布"}
                                  </span>
                                </TableCell>
                                <TableCell>
                                  {fmt(total(a.icon, 30, counts))}
                                </TableCell>
                                <TableCell>{r ? stamp(r.date) : "—"}</TableCell>
                                <TableCell>
                                  <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                      <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label={a.name + " 操作"}
                                      >
                                        <Ellipsis size={19} />
                                      </Button>
                                    </DropdownMenuTrigger>

                                    <DropdownMenuContent
                                      align="end"
                                      className="menu"
                                    >
                                      {[
                                        "应用详情",
                                        "发布新版本",
                                        "Appcast 预览",
                                        ...(live ? ["发布配置"] : []),
                                        "删除应用",
                                      ].map((m) => (
                                        <DropdownMenuItem
                                          key={m}
                                          onSelect={() => launch(m, a.id)}
                                        >
                                          {m}
                                        </DropdownMenuItem>
                                      ))}
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                </TableCell>
                              </>
                            )}
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
                {!visible.length && (page !== 4 || !apps.length) && (
                  <p className="pad">
                    {apps.length
                      ? "没有匹配的应用"
                      : live
                        ? "添加应用前，请在发布 Mac 配置 Developer ID Application 证书和 Sparkle 工具。"
                        : "点击「添加应用」，填写名称和 Bundle ID 即可生成首个更新源。"}
                  </p>
                )}
              </Card>
            )}
            {page === 2 && (
              <Card className="pad">
                {toolbar}
                {releases(
                  items.filter(
                    (r) =>
                      match(app(r.id)) &&
                      (filter === channels[0] || channel(r) === filter),
                  ),
                )}
              </Card>
            )}
            {page === 5 && (
              <Card className="pad">
                {logs.map((l, i) => (
                  <div key={i} className="entry">
                    {l}
                  </div>
                ))}
              </Card>
            )}
            {live && (page === 6 || page === 7) && (
              <Operations
                key={page}
                ws={ws}
                run={run}
                pending={pending}
                tasks={page === 7}
              />
            )}
            {!live && page === 6 && (
              <Card className="pad">
                <h2>更新源配置</h2>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    update(
                      {
                        host: String(
                          new FormData(e.currentTarget).get("host"),
                        ).replace(/\/+$/, ""),
                      },
                      "已更新预览域名",
                    );
                  }}
                >
                  <Label>
                    Appcast 基础地址
                    <Input
                      name="host"
                      type="url"
                      required
                      pattern="https://[^?#]+"
                      defaultValue={host}
                    />
                  </Label>
                  <p>
                    本地演示模式。地址仅用于预览，不会部署文件或修改客户端配置。所有下载统计和趋势均为模拟数据。
                  </p>
                  <Button>保存设置</Button>
                </form>
              </Card>
            )}
          </motion.div>
        </main>
        <Dialog
          open={!!modal && (modal === "添加应用" || !!app(id))}
          onOpenChange={(v) => !v && !pending && open("")}
        >
          <DialogContent aria-describedby={undefined} className="modal">
            <DialogTitle>{modal || "操作"}</DialogTitle>
            {live && (modal === "添加应用" || modal === "发布配置") && (
              <ConfigForm
                create={modal === "添加应用"}
                app={modal === "添加应用" ? undefined : current}
                ws={ws}
                run={run}
                pending={pending}
              />
            )}
            {modal === "删除应用" && current && (
              <DeleteForm
                app={current}
                ws={{ ...ws, state: db }}
                run={run}
                pending={pending}
              />
            )}
            {modal === "下载 Skill" && current && (
              <SkillForm
                app={current}
                ws={ws}
                run={run}
                pending={pending}
                pick={pick}
              />
            )}
            {!live && modal === "添加应用" && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget),
                    name = String(f.get("name")).trim(),
                    key = String(f.get("id")).trim();
                  if (
                    !name ||
                    name === "全部应用" ||
                    apps.some(
                      (a) =>
                        a.id.toLowerCase() === key.toLowerCase() ||
                        a.name.toLowerCase() === name.toLowerCase(),
                    )
                  )
                    return fail("请使用有效且唯一的名称和 Bundle ID");
                  if (
                    await update(
                      {
                        apps: [
                          {
                            name,
                            id: key,
                            icon: Math.max(-1, ...apps.map((a) => a.icon)) + 1,
                          },
                          ...apps,
                        ],
                      },
                      "已添加 " + name,
                    )
                  ) {
                    go(1);
                    pick(key);
                  }
                }}
              >
                <Label>
                  应用名称
                  <Input
                    required
                    name="name"
                    maxLength={40}
                    placeholder="My App"
                  />
                </Label>
                <Label>
                  Bundle ID
                  <Input
                    name="id"
                    required
                    pattern="[A-Za-z0-9\-]+(\.[A-Za-z0-9\-]+)+"
                    placeholder="com.example.myapp"
                  />
                </Label>
                <Button>添加应用</Button>
              </form>
            )}
            {current && modal === "应用详情" && (
              <>
                <div className="entry">
                  {identity(current)}
                  <Button
                    disabled={current.deleting}
                    onClick={() => launch("发布新版本")}
                  >
                    <Plus />
                    {live ? "下载 Skill" : "发布新版本"}
                  </Button>
                </div>
                <Button
                  variant="ghost"
                  className="link my-4"
                  onClick={() => launch("Appcast 预览")}
                >
                  查看 Appcast 源<ArrowRight size={16} />
                </Button>
                <Details app={current} launch={launch} />
                <h3>版本历史</h3>
                {releases(items.filter((r) => r.id === id))}
              </>
            )}
            {current && modal === "Appcast 预览" && (
              <>
                <p>{url(current)}</p>
                <pre>{xml}</pre>
                <div className="tools mt-4">
                  <Button
                    variant="outline"
                    onClick={(e) => copy(url(current), e.currentTarget)}
                  >
                    复制地址
                  </Button>
                  <Button onClick={(e) => copy(xml, e.currentTarget)}>
                    复制 XML
                  </Button>
                </div>
              </>
            )}
            {current && modal === "版本详情" && (
              <>
                <div className="entry">
                  {identity(current)}
                  <Badge r={selected} />
                </div>
                <p>
                  v{selected.v} ({selected.b}) · macOS {selected.min}+ ·{" "}
                  {selected.mode}
                  <br />
                  {stamp(selected.date)} · {selected.off ? "已撤回" : "已发布"}
                </p>
                {live && (
                  <p>
                    Apple 公证 · {selected.notaryStatus ?? "历史记录未标注"}
                  </p>
                )}
                <p className="whitespace-pre-wrap">{selected.notes}</p>
                <p>{selected.url}</p>
                <div className="head">
                  <Button
                    variant="outline"
                    onClick={() => launch("Appcast 预览")}
                  >
                    Appcast 预览
                  </Button>
                  {!selected.off && (
                    <Button
                      variant="destructive"
                      onClick={() => launch("撤回版本")}
                    >
                      撤回版本
                    </Button>
                  )}
                </div>
              </>
            )}
            {current && modal === "撤回版本" && (
              <>
                <p>
                  确认从 {current.name} 的 Appcast 移除 v{selected.v}
                  ？已安装的客户端不会自动降级。
                </p>
                <Button
                  variant="destructive"
                  disabled={pending}
                  onClick={() =>
                    live
                      ? run(
                          "withdraw",
                          { uid: current.uid, build: selected.b },
                          "已撤回版本",
                        )
                      : update(
                          {
                            items: items.map((r) =>
                              r === selected ? { ...r, off: true } : r,
                            ),
                          },
                          "已撤回 " + current.name + " " + selected.v,
                        )
                  }
                >
                  确认撤回
                </Button>
              </>
            )}
            {!live && modal === "发布新版本" && (
              <Publish
                db={db}
                id={id}
                pick={pick}
                done={(r) =>
                  update(
                    { items: [r, ...items] },
                    "已发布 " + current.name + " " + r.v,
                  )
                }
              />
            )}
            {error && <p role="alert">{error}</p>}
          </DialogContent>
        </Dialog>
        <Dialog
          open={!!manualCopy}
          onOpenChange={(v) => {
            if (!v) setManualCopy("");
          }}
        >
          <DialogContent
            className="modal"
            aria-describedby="copy-instructions"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              copyTrigger.current?.focus({ preventScroll: true });
              copyTrigger.current = null;
            }}
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              const field = manualField.current;
              field?.focus();
              field?.select();
            }}
          >
            <DialogTitle>手动复制</DialogTitle>
            <p id="copy-instructions">
              浏览器未能自动复制。请按 ⌘C 或 Ctrl+C 复制下方内容。
            </p>
            <Textarea
              ref={manualField}
              aria-label="待复制内容"
              readOnly
              value={manualCopy}
              className="max-h-72 font-mono"
              onFocus={(e) => e.currentTarget.select()}
            />
          </DialogContent>
        </Dialog>
      </div>
    </MotionConfig>
  );
}
function Publish({
  db,
  id,
  pick,
  done,
}: {
  db: State;
  id: string;
  pick: (s: string) => void;
  done: (r: Release) => void;
}) {
  const [draft, set] = useState<Release | null>(null),
    [selectedChannel, setChannel] = useState(channels[1]),
    [mode, strategy] = useState(modes[0]);
  const max = db.items
    .filter((r) => r.id === id)
    .reduce<string | number>(
      (highest, r) => (compareBuild(r.b, highest) > 0 ? r.b : highest),
      0,
    );
  const [issue, setIssue] = useState("");
  const a = db.apps.find((a) => a.id === id)!;
  return (
    <>
      <form
        hidden={!!draft}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget),
            get = (key: string) => String(f.get(key)).trim();
          if (compareBuild(get("build"), max) <= 0) {
            const reason = "Build 号必须大于 " + max;
            setIssue(reason);
            toast.warning(reason);
            return;
          }
          setIssue("");
          set({
            id,
            v: get("version"),
            b: get("build"),
            url: get("url"),
            beta: selectedChannel === channels[2],
            mode,
            min: get("min"),
            size: +get("size"),
            sig: get("sig"),
            notes: get("notes"),
            date: Date.now(),
          });
        }}
      >
        <Label>
          目标应用
          <Select
            label="目标应用"
            value={a.name + " · " + a.id}
            options={db.apps.map((app) => app.name + " · " + app.id)}
            change={(name) => {
              pick(
                db.apps.find((app) => app.name + " · " + app.id === name)!.id,
              );
              strategy(modes[0]);
              setIssue("");
              setChannel(channels[1]);
            }}
          />
        </Label>
        <div key={id} className="fields">
          <Label>
            版本号
            <Input
              required
              pattern="[0-9]+(\.[0-9]+)*(\-[a-zA-Z0-9.]+)?"
              name="version"
              placeholder="1.0.0"
            />
          </Label>
          <Label>
            Build 号（大于 {max}）
            <Input
              required
              pattern="[0-9]+(\.[0-9]+)*"
              maxLength={64}
              name="build"
              defaultValue={incrementBuild(max)}
            />
          </Label>
          <Label>
            发布渠道
            <Select
              label="发布渠道"
              value={selectedChannel}
              options={channels.slice(1)}
              change={setChannel}
            />
          </Label>
          <Label>
            发布策略
            <Select
              label="发布策略"
              value={mode}
              options={modes}
              change={strategy}
            />
          </Label>
          {mode !== modes[0] && (
            <small className="col-span-2">
              {mode === modes[1]
                ? "自动检查分 7 组，每组间隔 24 小时。手动检查可直接获得更新。"
                : "关键更新跳过分组，客户端仍需满足系统和渠道条件。"}
            </small>
          )}
          <Label>
            最低 macOS 版本
            <Input
              name="min"
              required
              pattern="[0-9]+(\.[0-9]+)*"
              defaultValue="12.0"
            />
          </Label>
          <Label>
            文件大小（字节）
            <Input type="number" name="size" min="1" required />
          </Label>
          <Label className="col-span-2">
            安装包 HTTPS 地址
            <Input
              required
              type="url"
              pattern="https://.+"
              name="url"
              placeholder="https://example.com/App.zip"
            />
          </Label>
          <Label className="col-span-2">
            EdDSA 签名
            <Input
              required
              name="sig"
              pattern=".*\S.*"
              placeholder="粘贴 sign_update 输出的 edSignature"
            />
          </Label>
          <Label className="col-span-2">
            更新说明
            <Textarea name="notes" required rows={3} />
          </Label>
        </div>
        {issue && <div role="alert">{issue}</div>}
        <Button>
          预览发布
          <ArrowRight />
        </Button>
      </form>
      {draft && (
        <>
          <h3>
            {a.name} · v{draft.v} ({draft.b})
          </h3>
          <p>
            {a.id} · {channel(draft)} · {draft.mode}
          </p>
          <pre>{feed(a, [draft])}</pre>
          <p>仅在本地演示发布，不会校验签名或向客户端推送更新。</p>
          <div className="head">
            <Button variant="outline" onClick={() => set(null)}>
              返回修改
            </Button>
            <Button onClick={() => done({ ...draft, date: Date.now() })}>
              确认发布
            </Button>
          </div>
        </>
      )}
    </>
  );
}
