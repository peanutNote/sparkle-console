# Sparkle Hub

在电脑浏览器中管理多个 macOS 应用的 Sparkle 2 更新。项目包含 React 管理界面、Node.js 登录服务、工作区存储和 Appcast XML 接口。发布模式从空工作区开始，安装包需提前签名并托管在外部 HTTPS 地址。

## 1. 先选运行模式

| 用途 | 地址 | 启动 | 在另一个终端停止 |
| --- | --- | --- | --- |
| 自己添加应用、提供真实 XML | [发布工作区](http://127.0.0.1:5174/) | `npm start` | `npm stop` |
| 看示例和修改前端 | [演示工作区](http://127.0.0.1:5173/) | `npm run dev` | `npm run stop:demo` |
| 检查构建后的演示界面 | [构建预览](http://127.0.0.1:4173/) | `npm run preview` | `npm run stop:preview` |

服务默认监听 `0.0.0.0`（全部 IPv4 网卡）。局域网中的其他电脑请将上表的 `127.0.0.1` 替换为服务器的局域网 IP，例如 `http://192.168.1.20:5174/`。不要把 `0.0.0.0` 当作访问地址。测试端口 5194 和 5195 仅监听本机。

请仅在可信网络使用并设置独立密码，HTTP 连接不加密。Vite 开发服务会提供前端源码，使用发布工作区时可关闭演示服务。

关闭网页或退出登录不会停止进程。在启动服务的终端按 **Ctrl+C** 可直接停止。若服务由 Codex 启动，打开 macOS 终端并执行以下命令。

```sh
cd sparkle-console
npm run status
npm run stop:demo
npm run status
```

只想关闭发布服务时把第三行换成 `npm stop`。状态与停止脚本通过 macOS 的 lsof 和 ps 检查端口、项目目录和启动命令。无法确认归属时不会发送停止信号。停止发布服务后客户端无法再从该地址查询更新或跳转下载。

## 2. 首次安装与启动

使用 Node.js 24 或更高版本及 npm。本机开发时已安装依赖，可直接从构建开始。首次在干净目录安装或依赖锁文件变更时执行 npm ci。

```sh
cd sparkle-console
node -v
npm ci
npm run build
npm start
```

打开 [发布工作区](http://127.0.0.1:5174/)，确认顶部显示「发布工作区」。用户名为 `admin`，首次使用建议按下方说明设置自己的启动密码。左下角账户菜单可退出。会话有效期为 8 小时，服务重启后需重新登录。日常只需执行 `npm start`。前端源码变更后重新构建并重启，服务端代码变更后重启。

可用环境变量 HUB_ADMIN_PASSWORD 设置启动密码，避免直接把密码写到 shell 历史。macOS 默认 zsh 可执行以下命令。

```zsh
read -rs 'HUB_ADMIN_PASSWORD?输入本次运行的管理员密码：'
echo
HUB_ADMIN_PASSWORD="$HUB_ADMIN_PASSWORD" npm start
```

该设置随进程生效，未传环境变量且无已导出的同名变量时会回到默认密码。请勿将默认账户、管理界面或开发服务器暴露到公网。独立复制 dist 只能得到页面，缺少登录和发布接口。

![登录页](login.png)

## 3. 从第一个应用到发布

1. 在「应用管理」点击「添加应用」，输入名称与真实 Bundle ID。例子使用 `com.example.reader`。成功后进入「Appcast 源」即可复制对应地址。尚无版本时 XML 内没有 item。
2. 发布服务启动时优先选择非隧道网卡的私有 IPv4 地址生成默认更新源，无匹配时回退本机地址。更换网络后请重启并核对「平台设置」。长期发布建议使用固定 HTTPS 域名。已发布客户端仍然会访问它原来的地址，请保留旧路径或为其设置代理。
3. 用可信构建环境生成最终 ZIP 或 DMG，完成代码签名、公证和 Sparkle 签名。将完全相同的文件放在长期有效的 HTTPS 地址。不要把签名私钥交给这个网站。
4. 在「应用管理」点击对应应用或行末菜单，选择「发布新版本」。核对目标应用、版本号、Build、渠道和策略，填写下表参数。点「预览发布」检查单条 XML。点「确认发布」后，该应用的完整更新源立即变化。
5. 在「Appcast 源」复制地址并从客户端所在网络回读。使用独立测试应用验证更新发现、下载安装、重启和版本回读。真实客户端还未验证前不要把演示产物用于实际用户。

| 表单字段 | 来源与约束 |
| --- | --- |
| 版本号 | CFBundleShortVersionString，例如 1.2.0 |
| Build 号 | CFBundleVersion，支持正整数和点分数字。按数字分段比较，1.10 大于 1.9，1 与 1.0 同序。当前平台要求同一应用跨渠道递增，已撤回的 Build 也不能复用 |
| 发布渠道 | 默认稳定版省略 channel。Beta 条目使用 beta，客户端需要允许该渠道。渠道不提供下载鉴权 |
| 发布策略 | 全量、分阶段或关键更新。分阶段按 7 组、每组间隔 24 小时。手动检查和关键更新跳过分组 |
| 最低系统 | 例如 12.0，按安装包实际要求填写 |
| 文件大小 | 最终安装包字节数，取自 sign_update 输出的 length |
| 安装包 HTTPS 地址 | 由外部文件服务托管，可直接下载，无需登录。不要填本平台的下载跳转地址 |
| EdDSA 签名 | 填写 sign_update 输出的 sparkle:edSignature 属性值，去掉引号。服务端检查 Base64 格式与长度，不验证远端文件内容 |
| 更新说明 | 纯文本，生成 XML 时自动转义 |

在已配置 Sparkle 签名密钥的 Mac 上，使用项目对应版本的命令行工具处理最终包。以下路径为示例。

```sh
/path/to/Sparkle/bin/sign_update /path/to/Reader.zip
```

客户端 Info.plist 的 SUFeedURL 指向此应用的完整 Appcast URL，SUPublicEDKey 对应构建环境所用密钥。详情见 [Sparkle 发布文档](https://sparkle-project.org/documentation/publishing/) 和 [客户端接入指南](https://sparkle-project.org/documentation/)。

## 4. 回读、统计及撤回

将示例 ID 和 Build 换成自己的值。下面两条命令都不需要登录。第二条使用 HEAD 检查跳转目标，不下载文件也不增加请求计数。

```sh
curl -fsS http://127.0.0.1:5174/feeds/com.example.reader/appcast.xml
curl -I http://127.0.0.1:5174/feeds/com.example.reader/download/1.0.1
```

- 第一个地址返回当前应用所有未撤回版本。未知应用返回 404。
- 第二个地址返回 302 和安装包的 Location。下载统计按 UTC 日期汇总最近 30 天 GET 跳转次数，包含重试。刷新工作台查看变化。跳转不等于下载成功、安装成功或独立设备。
- 在「版本管理」打开版本，点击「撤回版本」并确认。撤回后条目从 XML 消失，原跳转地址返回 404，历史与操作日志保留。外部文件、已缓存内容及已安装的应用不变。已升级的设备需要更高 Build 的修复版。
- 其他窗口先提交时会提示修订冲突。刷新后检查最新状态再提交。

## 5. 让其他 Mac 访问更新源

仅本机验证可跳过。本项目没有自动配置域名、TLS 或开机启动。要对其他设备提供更新，请将发布服务放在稳定运行的主机，并在同一主机配置 HTTPS 反向代理。建议仅公开 /feeds/。下例放到专用于更新的 Nginx HTTPS server 块内。

```nginx
location /feeds/ {
    proxy_pass http://127.0.0.1:5174;
    proxy_cache off;
}
location / {
    return 404;
}
```

在「平台设置」填入类似 `https://updates.example.com/feeds` 的基础地址。实际 URL 为 `https://updates.example.com/feeds/com.example.reader/appcast.xml`。该设置只改变生成的地址，不会搭建代理或更改客户端。对外开放前验证 HTTPS、DNS、重定向、签名及客户端许可。Beta 条目同样可被读取，不要放入私密包地址。

## 6. 数据、备份与边界

| 路径 | 内容 |
| --- | --- |
| `.hub/published.json` | 发布应用、版本、基础地址、日志、下载请求统计 |
| `.hub/state.json` | 演示模式与构建预览共用的示例工作区 |
| `dist/` | 前端构建产物，可重新生成 |

数据文件在首次保存后创建。备份前停止相应服务，复制整个 .hub 目录并妥善保存。恢复前保留当前数据的独立备份，停止服务后恢复文件再启动。更新包由外部存储单独备份。旧浏览器的 localStorage 记录仅支持在演示模式首次保存前导入。不要让演示和预览同时编辑同一文件。

本版适合本机或小规模单管理员使用，采用单进程 JSON 持久化。尚无安装包上传托管、远端文件验签、多人审批、CDN 刷新或安装结果回传。工作区变更请求上限为 200 万字符。有大量历史记录或高并发下载时应先迁移到数据库和独立统计服务。

## 7. 开发与测试

```sh
npm run build
npm test
```

测试使用已安装的 Chrome，自动启动 5194 和 5195 两个隔离服务，使用内存数据。覆盖登录、会话失效、桌面布局、局部筛选、发布、撤回、版本比较、更新源及跳转。测试签名仅用于格式校验。

- [工作台界面](src/hub.tsx) 与 [设计规范](design-system/sparkle-hub/MASTER.md)
- [登录与存储](server.mjs)、[发布规则](publish.mjs)、[独立服务](serve.mjs)
- [XML 与版本比较](src/data.ts)、[服务管理脚本](scripts/service.mjs)

下图来自演示环境，发布工作区没有预置应用或虚构统计。

![演示总览](overview.png)
