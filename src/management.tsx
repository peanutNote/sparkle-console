import { useEffect, useState } from "react";
import { Download, ShieldCheck, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "./components/ui/button";
import { Switch } from "./components/ui/switch";
import { Input } from "./components/ui/input";
import { Label } from "./components/ui/label";
import { Card } from "./components/ui/card";
import { Badge } from "./components/ui/badge";
import { Select } from "./visual";
import { modes, stamp, day, type AppInfo, type Certificate } from "./data";
import { request, message, type Workspace } from "./session";

type Action = (
  path: string,
  data: Record<string, unknown>,
  success: string,
) => Promise<void>;
type Props = { app: AppInfo; ws: Workspace; run: Action; pending: boolean };
export function risk(a: AppInfo) {
  if (a.deleting) return a.busy ? "正在处理" : "清理未完成";
  if (a.warning) return "证书不可用";
  if (!a.cert) return "";
  const days = Math.ceil((a.cert.expires - Date.now()) / day);
  return days <= 0
    ? "证书已过期"
    : days <= 30
      ? (days <= 7 ? "紧急 · " : "") + days + " 天后证书到期"
      : "";
}
function Field({
  name,
  label,
  required = false,
  value = "",
  placeholder = "",
}: {
  name: string;
  label: string;
  required?: boolean;
  value?: string;
  placeholder?: string;
}) {
  return (
    <Label>
      {label}
      <Input
        name={name}
        required={required}
        defaultValue={value}
        placeholder={placeholder}
        maxLength={500}
      />
    </Label>
  );
}
function Choice({
  label,
  options,
  value,
  change,
}: {
  label: string;
  options: string[];
  value: string;
  change: (s: string) => void;
}) {
  return (
    <Label>
      {label}
      <Select {...{ label, options, value, change }} />
    </Label>
  );
}
export function ConfigForm({
  app: a,
  ws,
  run,
  pending,
  create,
}: Omit<Props, "app"> & { app?: AppInfo; create: boolean }) {
  const [source, setSource] = useState("自动生成密钥");
  const [fileError, invalid] = useState("");
  const [encrypted, requirePassword] = useState(false);
  const [fileReady, ready] = useState(false);
  const importing = create && source === "导入已有私钥";
  const trusted =
    location.protocol === "https:" ||
    ["127.0.0.1", "localhost"].includes(location.hostname);
  const [certs, set] = useState<Certificate[]>([]),
    [error, fail] = useState(""),
    [loading, load] = useState(true),
    [hash, pick] = useState("");
  const [notarize, setNotarize] = useState(a?.notarize === true);
  const [signing, sign] = useState(
      a?.signing === "client" ? "客户端签名" : "服务端签名",
    ),
    [channel, select] = useState(a?.channel === "beta" ? "Beta 版" : "稳定版"),
    [mode, choose] = useState(a?.mode || modes[0]);
  useEffect(() => {
    if (!loading) return;
    let ignore = false;
    request("certificates", {})
      .then(({ certs }) => {
        if (ignore) return;
        set(certs);
        pick(
          certs.find((c: Certificate) => c.hash === a?.cert?.hash)?.hash ||
            certs[0]?.hash ||
            "",
        );
        fail("");
      })
      .catch((e) => {
        if (!ignore) {
          fail(message(e));
          set([]);
          pick("");
        }
      })
      .finally(() => {
        if (!ignore) load(false);
      });
    return () => {
      ignore = true;
    };
  }, [loading, a?.cert?.hash]);
  const labels = certs.map(
    (c) =>
      c.name.replace("Developer ID Application: ", "") +
      " · " +
      c.hash.slice(-8),
  );
  const index = certs.findIndex((c) => c.hash === hash);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const fields = new FormData(e.currentTarget);
        const file = fields.get("pemFile");
        fields.delete("pemFile");
        let pem: string | undefined;
        if (importing) {
          if (
            !trusted ||
            !fileReady ||
            !(file instanceof File) ||
            file.size > 8192
          )
            return;
          try {
            pem = await file.text();
          } catch {
            invalid("无法读取私钥文件，请重新选择");
            return;
          }
        }
        await run(
          create ? "create" : "configure",
          {
            ...Object.fromEntries(fields),
            ...(create
              ? { keySource: importing ? "pem" : "generate", pem }
              : {}),
            uid: a?.uid,
            hash,
            notarize,
            signing: signing === "客户端签名" ? "client" : "server",
            channel: channel === "稳定版" ? "stable" : "beta",
            mode,
          },
          create ? "应用已创建" : "配置已更新",
        );
      }}
    >
      {create ? (
        <>
          <Field label="应用名称" name="name" required />
          <Field
            label="Bundle ID"
            name="id"
            placeholder="com.example.app"
            required
          />
        </>
      ) : (
        <strong>
          {a?.name} · {a?.id}
        </strong>
      )}
      <div className="head">
        <strong>Developer ID Application</strong>
        <Button
          type="button"
          variant="ghost"
          disabled={loading}
          onClick={() => load(true)}
        >
          <RefreshCw />
          重新检测
        </Button>
      </div>
      {loading ? (
        <p>正在读取发布机钥匙串…</p>
      ) : index < 0 ? (
        <p role="alert">
          {error ||
            "未找到带私钥的有效证书。请在发布 Mac 导入 Developer ID Application 并解锁钥匙串。"}
        </p>
      ) : (
        <>
          <Select
            label="签名证书"
            options={labels}
            value={labels[index]}
            change={(s) => pick(certs[labels.indexOf(s)].hash)}
          />
          <small>
            有效期至 {new Date(certs[index].expires).toLocaleDateString()} ·
            保存时验证私钥与吊销状态
          </small>
        </>
      )}
      {create && !ws.tools && (
        <p role="alert">
          发布机缺少 Sparkle 工具，请运行 npm run setup:sparkle 后重启。
        </p>
      )}
      {create && ws.local?.startsWith("http://127.0.0.1:") && (
        <p>当前地址仅供本机使用。远程部署请先配置 HUB_PUBLIC_URL。</p>
      )}
      {create && (
        <Choice
          label="Sparkle 更新签名密钥"
          options={["自动生成密钥", "导入已有私钥"]}
          value={source}
          change={(v) => {
            setSource(v);
            invalid("");
            ready(false);
            requirePassword(false);
          }}
        />
      )}
      {importing &&
        (!trusted ? (
          <p role="alert">
            请在发布 Mac 上打开 http://127.0.0.1:5174/admin 导入私钥，或通过
            HTTPS 访问。
          </p>
        ) : (
          <>
            <Label>
              Ed25519 私钥（PKCS#8 PEM）
              <Input
                type="file"
                name="pemFile"
                accept=".pem"
                required
                disabled={pending}
                onChange={async (e) => {
                  const target = e.currentTarget;
                  const f = target.files?.[0];
                  invalid("");
                  ready(false);
                  requirePassword(false);
                  if (!f) return;
                  if (!f.size || f.size > 8192) {
                    invalid("请使用不超过 8 KB 的非空 PEM 文件");
                    return;
                  }
                  try {
                    const content = (await f.text()).trim();
                    if (!target.isConnected || target.files?.[0] !== f) return;
                    if (
                      !/^-----BEGIN (ENCRYPTED )?PRIVATE KEY-----/.test(content)
                    ) {
                      invalid("请选择 PKCS#8 私钥，不能使用公钥或证书");
                      return;
                    }
                    requirePassword(content.startsWith("-----BEGIN ENCRYPTED"));
                    ready(true);
                  } catch {
                    invalid("无法读取私钥文件，请重新选择");
                  }
                }}
              />
            </Label>
            {fileError && <div role="alert">{fileError}</div>}
            {encrypted && (
              <Label>
                PEM 私钥密码
                <Input
                  name="passphrase"
                  type="password"
                  autoComplete="off"
                  required
                  maxLength={1024}
                />
              </Label>
            )}
            <Field
              name="expectedKey"
              label="原应用 SUPublicEDKey（可选）"
              placeholder="填写后将核对公钥是否一致"
            />
            <small>
              提交时导入发布 Mac
              的钥匙串。请保留原文件备份，删除应用会移除这个钥匙串副本。
            </small>
          </>
        ))}
      <details open={!create}>
        <summary className="cursor-pointer">
          发布默认值 · {signing} · {notarize ? "开启公证" : "关闭公证"} ·{" "}
          {channel} · {mode}
        </summary>
        <div className="grid gap-3 mt-3">
          <Choice
            label="签名方式"
            value={signing}
            options={["服务端签名", "客户端签名"]}
            change={sign}
          />
          <small>
            {signing === "客户端签名"
              ? "仅接受已用绑定证书签名的应用，平台不会重签。"
              : "普通应用由平台补签，已有有效绑定签名会保留。含扩展、插件、描述文件或独立权限的应用需先签名。"}
          </small>
          <div className="flex items-center justify-between">
            <Label htmlFor="apple-notarize">Apple 公证</Label>
            <Switch
              id="apple-notarize"
              checked={notarize}
              onCheckedChange={setNotarize}
              aria-describedby="notary-help"
            />
          </div>
          <small id="notary-help">
            {notarize
              ? "复用有效票据，或提交 Apple 公证并装订。发布前执行 Gatekeeper 检查。"
              : "保留代码签名和更新包签名。未公证的应用首次打开时可能被 macOS 拦截。"}
          </small>
          {notarize && (
            <Field
              label="公证凭据名称"
              name="profile"
              value={a?.profile || ws.profile}
              required
            />
          )}
          <div className="grid grid-cols-2 gap-3">
            <Choice
              label="渠道"
              value={channel}
              options={["稳定版", "Beta 版"]}
              change={select}
            />
            <Choice
              label="发布策略"
              value={mode}
              options={modes}
              change={choose}
            />
          </div>
        </div>
      </details>
      <Button
        disabled={
          pending ||
          loading ||
          !hash ||
          (create && !ws.tools) ||
          (importing && (!trusted || !fileReady))
        }
      >
        {pending ? "验证中…" : create ? "添加应用" : "保存配置"}
      </Button>
    </form>
  );
}
export function Details({
  app: a,
  launch,
}: {
  app: AppInfo;
  launch: (s: string) => void;
}) {
  return (
    <div className="grid gap-2 my-3 break-all">
      {risk(a) && (
        <strong className="text-destructive">
          {risk(a)} {a.warning}
        </strong>
      )}
      {a.cert && (
        <>
          <strong>{a.cert.name}</strong>
          <small>
            {a.cert.hash} · {new Date(a.cert.expires).toLocaleDateString()} 到期
          </small>
        </>
      )}
      {a.key && (
        <>
          <small>SUFeedURL</small>
          <code>{a.feed}</code>
          <small>SUPublicEDKey</small>
          {a.keySource === "pem" && <small>密钥来源 · 导入已有私钥</small>}
          <code>{a.key}</code>
        </>
      )}
      <div className="flex gap-2">
        {a.uid && !a.deleting && (
          <Button variant="outline" onClick={() => launch("发布配置")}>
            发布配置
          </Button>
        )}
        <Button
          variant="ghost"
          className="text-destructive"
          onClick={() => launch("删除应用")}
        >
          <Trash2 />
          删除应用
        </Button>
      </div>
    </div>
  );
}
export function DeleteForm({ app: a, run, pending, ws }: Props) {
  const [confirm, type] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (confirm === a.id)
          run("delete", { uid: a.uid, confirm }, "应用已删除");
      }}
    >
      <strong>
        {a.name} · {ws.state?.items.filter((r) => r.id === a.id).length ?? 0}{" "}
        个版本
      </strong>
      <p>
        确认后立即停用更新源，永久清除该应用的版本、文件、任务、日志、下载统计、设备授权及专属
        Sparkle 私钥。此操作无法撤销。
      </p>
      <p>共享的 Developer ID 证书、公证凭据及已下载到其他设备的副本会保留。</p>
      {a.busy && <p role="alert">任务处理中，请稍后重试。</p>}
      <Label>
        输入 {a.id} 确认删除
        <Input
          autoComplete="off"
          name="confirm"
          value={confirm}
          onChange={(e) => type(e.target.value)}
        />
      </Label>
      <Button
        variant="destructive"
        disabled={pending || a.busy || confirm !== a.id}
      >
        {pending ? "正在清理…" : "永久删除"}
      </Button>
    </form>
  );
}
export function SkillForm({
  app: a,
  ws,
  run,
  pending,
  pick,
}: Props & { pick: (s: string) => void }) {
  const [type, set] = useState("自动识别"),
    [method, build] = useState("自动分析"),
    [source, notes] = useState("发布时提供");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(
          "skill",
          {
            ...Object.fromEntries(new FormData(e.currentTarget)),
            uid: a.uid,
            type,
            method,
            source,
          },
          "Skill 已生成，首次使用请在平台设置中批准设备",
        );
      }}
    >
      <Choice
        label="目标应用"
        options={ws.state!.apps.map((x) => x.id)}
        value={a.id}
        change={pick}
      />
      <p>
        本机 Agent 可直接使用 .app 和更新说明。首次执行 pair
        后，在「平台设置」核对授权码。压缩包不含密钥或令牌。
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="设备名称" name="device" value="开发 Mac" required />
        <Field label="项目目录" name="root" value="." required />
        <Choice
          label="项目类型"
          value={type}
          options={["自动识别", "Xcode", "Tauri", "Electron", "其他"]}
          change={set}
        />
        <Choice
          label="构建方式"
          value={method}
          options={["自动分析", "自定义命令"]}
          change={build}
        />
      </div>
      {method === "自定义命令" && (
        <Field label="构建命令" name="command" required />
      )}
      {type === "Xcode" && <Field label="Scheme（可选）" name="scheme" />}
      <Choice
        label="更新说明"
        value={source}
        options={["发布时提供", "指定文件", "Git 提交"]}
        change={notes}
      />
      {source === "指定文件" && (
        <Field label="更新说明路径" name="notes" required />
      )}
      <details>
        <summary className="cursor-pointer">可选构建参数</summary>
        <Field label="产物路径" name="artifact" />
        <Field label="架构" name="arch" placeholder="项目默认" />
      </details>
      <Button disabled={pending || a.deleting}>
        <Download />
        下载 Skill
      </Button>
    </form>
  );
}
export function Operations({
  ws,
  run,
  pending,
  tasks,
}: {
  ws: Workspace;
  run: Action;
  pending: boolean;
  tasks: boolean;
}) {
  const [filter, set] = useState("全部状态"),
    [target, pick] = useState("全部应用"),
    [confirm, ask] = useState("");
  const apps = ws.state!.apps,
    app = (uid: string) => apps.find((x) => x.uid === uid)!;
  const list = ws.jobs!.filter(
    (j) =>
      (filter === "全部状态" || filter === j.status) &&
      (target === "全部应用" || app(j.uid).id === target),
  );
  if (tasks)
    return (
      <Card className="pad">
        <div className="head">
          <h2>任务记录 · {list.length}</h2>
          <div className="flex gap-2">
            <Select
              label="筛选应用"
              options={["全部应用", ...apps.map((x) => x.id)]}
              value={target}
              change={pick}
            />
            <Select
              label="筛选状态"
              options={["全部状态", ...new Set(ws.jobs!.map((j) => j.status))]}
              value={filter}
              change={set}
            />
          </div>
        </div>
        {!list.length && (
          <p>暂无匹配任务。使用应用专属 Skill 上传后可在这里跟踪进度。</p>
        )}
        {list.map((j) => (
          <details key={j.id} className="task">
            <summary>
              <strong>
                {app(j.uid).name}{" "}
                {j.meta && " · v" + j.meta.v + " (" + j.meta.b + ")"}
              </strong>
              　{j.channel} · {j.mode}　
              <Badge variant="secondary">{j.status}</Badge>
              <time className="float-right">{stamp(j.created)}</time>
            </summary>
            <p>
              {j.id} ·{" "}
              {j.meta &&
                "macOS " +
                  j.meta.min +
                  "+ · " +
                  j.meta.arch +
                  " · Sparkle " +
                  j.meta.sparkle}
            </p>
            <p className="whitespace-pre-wrap">{j.notes}</p>
            <p className="whitespace-pre-line">{j.events.join("\n")}</p>
            <p>
              Apple 公证 ·{" "}
              {j.notaryStatus ??
                (j.ticketReused
                  ? "已复用票据"
                  : j.notaryId && j.proof
                    ? "已公证并装订"
                    : j.proof
                      ? "历史记录未标注"
                      : "暂无结果")}
            </p>
            {j.notaryId && <p>公证 ID　{j.notaryId}</p>}
            {j.proof && (
              <p>
                SHA-256　{j.proof.sha256} · {j.proof.size} 字节
              </p>
            )}
            {j.error && <p role="alert">{j.error}</p>}
            {j.status === "待发布" &&
              (confirm === j.id ? (
                <div className="flex gap-3 items-center">
                  确认更新客户端可见的 Appcast？
                  <Button
                    disabled={pending}
                    onClick={() =>
                      run(
                        "publish",
                        { uid: j.uid, job: j.id, confirm: true },
                        "已发布",
                      )
                    }
                  >
                    确认发布
                  </Button>
                  <Button variant="outline" onClick={() => ask("")}>
                    取消
                  </Button>
                </div>
              ) : (
                <Button onClick={() => ask(j.id)}>发布此版本</Button>
              ))}
          </details>
        ))}
      </Card>
    );
  return (
    <>
      <Card className="pad">
        <h2>
          <ShieldCheck />
          设备授权
        </h2>
        <p>
          仅批准与你的 Agent 显示的应用、设备和授权码完全一致的请求。配对码 10
          分钟有效。
        </p>
        {!ws.devices?.length && <p>暂无设备</p>}
        {ws.devices?.map((d) => (
          <div className="entry" key={d.id}>
            <strong>
              {app(d.uid).id} · {d.name}
            </strong>
            <code>{d.code}</code>
            <span>{d.status}</span>
            {d.status === "待批准" && (
              <Button
                disabled={pending}
                onClick={() =>
                  run(
                    "approve",
                    { uid: d.uid, device: d.id, code: d.code },
                    "已批准设备",
                  )
                }
              >
                批准
              </Button>
            )}
            <Button
              variant="outline"
              disabled={pending}
              onClick={() =>
                run("revoke", { uid: d.uid, device: d.id }, "授权已移除")
              }
            >
              {d.status === "待批准" ? "拒绝" : "撤销授权"}
            </Button>
          </div>
        ))}
      </Card>
      <Card className="pad">
        <h2>发布机</h2>
        <p>更新源　{ws.local}</p>
        <p>
          Sparkle 工具　
          {ws.tools ? "已找到" : "缺失，请运行 npm run setup:sparkle"}
        </p>
        <p>存储目录　.hub/artifacts</p>
        {apps.map((a) => (
          <div key={a.id} className="entry">
            {a.name} · {a.cert?.team}　
            {a.notarize ? "公证凭据 · " + a.profile : "公证已关闭"}
            <span>
              {risk(a) ||
                "证书有效至 " + new Date(a.cert!.expires).toLocaleDateString()}
            </span>
          </div>
        ))}
      </Card>
    </>
  );
}
