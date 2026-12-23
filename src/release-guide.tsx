import { BookText } from "lucide-react";
import { Tabs } from "radix-ui";
import { Button } from "./components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "./components/ui/dialog";

const sections = [
  {
    title: "接入应用",
    steps: [
      [
        "在发布工作区添加应用",
        <>
          进入「应用管理 → 添加应用」，填写名称和与构建产物一致的 Bundle
          ID。选择发布 Mac 上带私钥的 Developer ID Application
          证书。新应用默认生成 Sparkle
          密钥；迁移已有客户端时，导入与旧版公钥配对的私钥。
        </>,
      ],
      [
        "把更新地址和公钥写入工程",
        <>
          打开「应用详情」，将 <code>SUFeedURL</code> 和{" "}
          <code>SUPublicEDKey</code> 的值分别写入应用的 Info.plist
          或生成配置，类型均为字符串。确认所有用户的 Mac
          都能访问该地址。私钥留在发布机。
        </>,
      ],
      [
        "接入 Sparkle 2 并启动更新器",
        <>
          在 Xcode 的 Add Packages 中添加{" "}
          <a
            className="text-primary underline"
            href="https://github.com/sparkle-project/Sparkle"
            target="_blank"
            rel="noreferrer"
          >
            Sparkle
          </a>
          ，将框架嵌入应用。启动时创建并持有{" "}
          <code>SPUStandardUpdaterController</code>，将「检查更新」菜单连接到{" "}
          <code>checkForUpdates:</code>。参考
          <a
            className="text-primary underline"
            href="https://sparkle-project.org/documentation/"
            target="_blank"
            rel="noreferrer"
          >
            官方接入文档
          </a>
          完成项目配置。
        </>,
      ],
      [
        "构建 Release 版 .app",
        <>
          设置版本号、Build 和最低 macOS 版本，例如
          1.0.0、100、12.0。修改更新配置后重新构建，直接编辑已签名的包会破坏签名。保存一份旧版，供下一次测试升级。
        </>,
      ],
    ],
  },
  {
    title: "首次发布",
    steps: [
      [
        "安装应用专属 Skill",
        <>
          开发 Mac 需有 Node.js 24+ 和 Xcode 命令行工具。在「应用详情 → 下载
          Skill」填写设备名称和工程目录。解压后把包含 SKILL.md 的目录放入{" "}
          <code>~/.codex/skills/</code> 或 <code>~/.claude/skills/</code>
          ，也可用 CC Switch 导入。重新加载 Agent。
        </>,
      ],
      [
        "把 .app 和更新说明交给 Agent",
        <>
          准备非空的 Markdown 或 TXT 文件。替换示例中的路径，发送给开发机上的
          Agent。
          <span className="mt-2 block select-all rounded-md bg-accent px-3 py-2 text-accent-foreground">
            请使用本应用的发布
            Skill，上传「/项目/out/示例.app」和「/项目/更新说明.md」，到待发布时停下，告诉我任务
            ID。
          </span>
        </>,
      ],
      [
        "首次使用时批准设备",
        <>
          Agent 发起配对后，在「平台设置 →
          设备授权」核对应用、设备名和授权码，10
          分钟内点击「批准」。令牌保存在开发机钥匙串。Agent
          会打包并上传，平台按发布配置签名和验签。
        </>,
      ],
      [
        "确认发布并分发首版",
        <>
          展开「发布任务」中的对应任务，核对版本、Build、渠道和说明。状态为「待发布」时点击「发布此版本
          →
          确认发布」。从「下载平台」下载并解压首版，将应用放入「应用程序」。首次安装需要手动完成。
        </>,
      ],
    ],
  },
  {
    title: "后续更新",
    steps: [
      [
        "递增 Build，保留原有更新配置",
        <>
          例如从版本 1.0.0（Build 100）升级到 1.0.1（Build 101）。
          <code>CFBundleVersion</code> 必须高于全部历史 Build，包括 Beta
          和已撤回版本。沿用原 Bundle ID、更新地址和公钥。
        </>,
      ],
      [
        "选择渠道与发布策略",
        <>
          在「应用详情 → 发布配置」设置默认值。一般选稳定版和全量发布。Beta
          版只供允许 beta
          渠道的客户端使用。分阶段发布按天逐步推送，关键更新用于重要修复。Apple
          公证默认关闭。
        </>,
      ],
      [
        "上传新版并确认发布",
        <>
          重新构建 .app，更新说明中写清本次变化。沿用已授权的
          Skill，按「首次发布」中的示例上传。通常无需重新配对。核对任务 ID
          和内容后，在「发布任务」确认发布。只上传不会更新 Appcast。
        </>,
      ],
      [
        "从旧版验证升级",
        <>
          在「Appcast 源」打开更新地址，核对新 Build 和下载链接。在测试 Mac
          启动已安装的旧版，点击「检查更新」，完成安装并重启应用，确认版本已变化。另在「下载平台」验证全新安装。
        </>,
      ],
    ],
  },
  {
    title: "常见问题",
    steps: [
      [
        "没有可用证书，或签名失败",
        <>
          检查发布 Mac
          服务账户的登录钥匙串和证书私钥。服务端签名支持普通未签名、Ad Hoc
          和开发签名包。含扩展、插件、描述文件或独立权限的应用，以及客户端签名模式，需预先使用绑定证书签名。
        </>,
      ],
      [
        "提示找不到公证凭据",
        <>
          在「发布配置」核对 Apple 公证开关。开启时需在发布 Mac
          的服务账户下配置同名 notarytool
          凭据。修正后重新上传。关闭时仍会验签，但未公证的应用首次打开可能被
          macOS 拦截。
        </>,
      ],
      [
        "上传失败或看不到新版",
        <>
          先按任务 ID 查看错误，超时后先查状态再决定是否重传。核对产物的 Bundle
          ID、更新地址、公钥和
          Build。确认任务已发布、渠道匹配，且客户端能读取更新源。内网 HTTP
          还需核对应用的网络访问策略。
        </>,
      ],
      [
        "已发布的版本有问题",
        <>
          在「版本管理」打开版本详情，点击「撤回版本」并确认。撤回会从更新源移除该版本，已安装的客户端不会自动降级。修复后使用更高的
          Build 重新发布。
        </>,
      ],
    ],
  },
] as const;

export function ReleaseGuide({ live }: { live: boolean }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" className="guide-trigger">
          <BookText />
          使用说明
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-3xl">
        <DialogTitle>使用说明</DialogTitle>
        <DialogDescription className="mb-4">
          {live
            ? "首次发布从接入应用开始。已有用户安装了首版，可直接查看后续更新。"
            : "当前为演示工作区。以下步骤适用于部署在 Mac 上的发布工作区。"}
        </DialogDescription>
        <Tabs.Root defaultValue={sections[0].title}>
          <Tabs.List
            aria-label="使用说明章节"
            className="grid grid-cols-4 rounded-lg bg-muted p-1"
          >
            {sections.map(({ title }) => (
              <Tabs.Trigger
                key={title}
                value={title}
                className="cursor-pointer rounded-md py-2 text-sm font-semibold text-secondary-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-xs"
              >
                {title}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          {sections.map(({ title, steps }) => (
            <Tabs.Content
              key={title}
              value={title}
              className="mt-4 h-[min(90vh-190px,510px)] overflow-y-auto pr-3 focus-visible:outline-primary"
            >
              <ol className="grid gap-4">
                {steps.map(([heading, body], index) => (
                  <li className="flex gap-3" key={heading}>
                    <span
                      aria-hidden
                      className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-accent-foreground"
                    >
                      {index + 1}
                    </span>
                    <div>
                      <h3 className="text-sm leading-6 font-bold">{heading}</h3>
                      <p className="mt-1 mb-0 text-sm leading-6 text-secondary-foreground">
                        {body}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </Tabs.Content>
          ))}
        </Tabs.Root>
      </DialogContent>
    </Dialog>
  );
}
