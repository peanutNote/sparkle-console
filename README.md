# Sparkle Hub

在桌面浏览器里管理多个 macOS 应用。开发 Mac 上的 Agent 接收 `.app` 和更新说明，或从工程构建。远程 Mac 负责检查证书、按需公证、签署更新包并托管 Appcast。上传完成后需确认才会发布。

## 远程 Mac 一键部署

在远程 Mac 的项目根目录，以持有证书的普通用户执行。首次安装前准备固定的服务地址和 Apple 签名环境。可信内网可直接输入 `http://192.168.1.154:5174`，无需域名或反向代理。公网需使用 HTTPS。详细步骤见 [远程部署、开机自启、更新与回退](docs/deployment.md)。

```sh
./deploy.sh           # 首次部署，默认开机启动
./deploy.sh status    # 查看状态
```

后续在 Git 仓库执行 `./deploy.sh update` 拉取 main 并部署。手动回退使用 `./deploy.sh rollback`。托管数据存放在 `~/Library/Application Support/SparkleHub/.hub`，与源代码分离。

系统级启动可以在用户登录前提供网页和下载，登录钥匙串不一定可用。若需要登录会话中的签名授权，首次部署改用 `./deploy.sh install --agent`，登录桌面后自动启动。

## 手动启动与停止

使用 macOS、Node.js 24.2+、npm、Xcode 命令行工具、Python 3 和已解锁的登录钥匙串。以拥有证书的普通用户在仓库根目录执行。不要以 root 运行。

```sh
npm ci
npm run setup:sparkle
npm run build
npm start
```

安装脚本优先复用 SwiftPM 的 Sparkle 2.11.0 缓存，未命中时下载官方压缩包，校验 SHA-256 后仅提取两个命令行工具到 `.hub/bin`。已有受信任工具时可跳过安装并把 `SPARKLE_BIN` 指向含 `generate_keys` 和 `sign_update` 的目录。

| 用途 | 地址 | 启动 | 停止 |
| --- | --- | --- | --- |
| 发布工作区 | [5174](http://127.0.0.1:5174/) | `npm start` | `npm stop` |
| 前端演示，含模拟数据 | [5173](http://127.0.0.1:5173/) | `npm run dev` | `npm run stop:demo` |
| 构建预览，含模拟数据 | [4173](http://127.0.0.1:4173/) | `npm run preview` | `npm run stop:preview` |

`npm run status` 查看进程，也可在启动终端用 Ctrl+C 停止。关闭浏览器不会停止服务。演示模式保留手填发布预览，不会操作钥匙串。发布模式使用独立数据库，不读取旧发布 JSON。前端改动需重新构建，服务端改动需重启。

## 下载平台与管理入口

- 站点首页 `/` 按当前浏览器会话分流。未登录访客进入下载平台，会话有效时直接进入管理平台。管理员会话有效期 8 小时，主动退出或服务重启后失效。
- `/downloads` 始终打开下载平台。每个应用默认展示未撤回的最高 Build，包含标记为 Beta 的版本。「仅稳定版」按应用选取最高稳定 Build。点击「更新说明」查看发布内容，点击「下载」直接获取 ZIP，沿用现有下载统计。分阶段发布只控制自动更新，手动下载不等待分阶段进度。
- `/admin` 是管理入口，需要登录。管理页顶栏可以返回下载平台。演示站只展示内置示例，不提供实际安装包。
- 对外开放下载平台时，需允许访问 `/`、`/downloads`、`/assets/`、`/api/downloads`、`/api/downloads/stable` 和 `/feeds/`。首页还会检查 `/api/session`，访客应收到 401。反向代理请保留这些路径，禁止缓存登录状态、页面和版本列表。公开版本的更新说明请勿包含敏感信息。

## 手动运行时的远程 Mac 配置

1. 在运行服务的账户导入 **Developer ID Application** 及配套私钥，用 `security find-identity -v -p codesigning` 检查。保持钥匙串可解锁，首次使用可能需要在 Mac 上批准访问。确保可以访问 Apple 的证书状态、时间戳服务。
2. **可选**。仅启用 Apple 公证时需要公证工具和凭据。运行 `xcrun notarytool store-credentials sparkle-hub` 按提示保存公证凭据。用 `xcrun notarytool history --keychain-profile sparkle-hub` 验证。可以通过 `HUB_NOTARY_PROFILE` 改默认名称，也可在每个应用中指定不同名称。平台只存名称。
3. **创建第一个应用之前**，选择开发 Mac 和客户端都能访问的固定根地址。可信内网可用私有 IPv4 地址直连 5174，设置 `HUB_PUBLIC_URL=http://192.168.1.154:5174`。如果使用 HTTPS，请在发布机配置反向代理，将整个站点转到 `127.0.0.1:5174`，保留原始 Host、Origin 和 Authorization，允许至少 512 MiB 请求体，关闭更新源和安装包缓存。建议通过防火墙仅允许代理访问 5174，限制管理端和 Agent 接口的来源，公网只开放所需的下载平台路径。请勿将演示服务暴露到公网。
4. 在 zsh 中设置环境变量再启动，以下域名需替换。服务不会自动加载 .env 文件。长期运行时给启动服务的同一用户配置这些变量。

```zsh
export HUB_PUBLIC_URL=https://updates.example.com
read -rs 'HUB_ADMIN_PASSWORD?设置管理员密码：'
export HUB_ADMIN_PASSWORD
npm start
```

服务监听 `0.0.0.0`。发布工作区用户名为 `admin`。未配置密码时默认 `techwolf` 仅允许回环地址管理，默认更新源是本机地址，适合本机试用。配置远程地址必须同时设置独立密码。只填根地址，不带页面路径，后续更改会导致已有客户端配置不匹配。单个数据目录只运行一个发布进程。

## 新建应用和下载 Skill

1. 进入「应用管理 → 添加应用」，填写名称与 Bundle ID。选择发布 Mac 钥匙串中的签名身份。没有候选证书时无法提交。保存时检查证书链、吊销状态和试签。默认采用服务端签名、稳定版、全量发布。
2. 在「应用详情」复制 `SUFeedURL` 与 `SUPublicEDKey`，写入应用构建配置或 Info.plist。集成 Sparkle 2 后重新构建。已签名的 .app 请从源码修改再构建。首次安装另行分发。每个应用使用独立的发布机钥匙串账户，默认自动生成 Sparkle 私钥，也可在创建时导入已有私钥。
3. 选择「下载 Skill」，核对应用、开发设备名、项目目录。已有产物时沿用默认值即可。支持自动识别、Xcode、Tauri、Electron、自定义构建命令，可填写 Scheme、架构和产物路径。选择自定义命令或指定说明文件后必须补齐相应内容。不要在命令中加入凭据。
4. 将 ZIP 解压到本机 `~/.codex/skills/` 或 `~/.claude/skills/`，保持 `sparkle-release-…/SKILL.md` 这一层。也可用 CC Switch 导入技能目录并启用。重新加载 Agent。开发机需有 Node.js 24+ 和 Swift 命令行工具。
5. 告诉 Agent「用这个应用的发布技能上传 /路径/产品.app 和 /路径/更新说明.md，先不要发布」。首次配对在「平台设置 → 设备授权」核对应用、设备与授权码后批准。10 分钟内有效，成功后令牌存入开发机钥匙串。平台可撤销。更换设备时独立配对，勿共享令牌。

## 从已有应用导入 Sparkle 私钥

1. 使用配置了 `HUB_PUBLIC_URL` 的 HTTPS 管理地址，或在发布机访问 `http://127.0.0.1:5174/admin`。远程代理应保留 Host、Origin，不记录或缓存请求正文。仅使用可信的浏览器和发布机。
2. 在「应用管理 → 添加应用」选择有效的 Developer ID Application。将「Sparkle 更新签名密钥」切换为「导入已有私钥」，从浏览器所在的电脑选择一个 Ed25519 PKCS#8 PEM 文件（不超过 8 KiB）。加密 PEM 需要输入密码。此处不接受开发者证书、P12、OpenSSH 或 Sparkle 导出的纯 Base64 文件。
3. 建议把旧版应用 Info.plist 中的 `SUPublicEDKey` 填入可选公钥栏。可运行 `plutil -extract SUPublicEDKey raw "/路径/产品.app/Contents/Info.plist"` 读取。若不匹配，平台拒绝创建。省略此项时只能验证导入前后公钥一致。
4. 提交后发布服务在内存中解析 PEM，通过标准输入交给 Sparkle 工具，写入发布机当前用户的钥匙串并回读公钥。平台不将 PEM 和密码保存到 SQLite、日志或 Skill。首次签名时 macOS 可能要求允许 sign_update 访问钥匙串。请在应用详情核对密钥来源、公钥与更新源。

仅在创建时支持导入，已有应用没有直接替换入口。保留旧更新地址的访问路径，使用旧客户端验证一次完整更新后再切换服务。请独立保管原始私钥备份，删除应用会移除导入到该应用专属账户的钥匙串副本。

## 发布流程

开发机可以直接使用解压后技能目录里的命令。每条命令都在该目录执行。上传返回任务 ID，将下面的 TASK_ID 替换为实际值。

```sh
node scripts/release.mjs pair
node scripts/release.mjs info
node scripts/release.mjs upload "/路径/产品.app" "/路径/更新说明.md"
node scripts/release.mjs status TASK_ID
# 核对版本、摘要、说明和渠道，明确同意后执行
node scripts/release.mjs publish TASK_ID --confirm
```

- 平台校验上传 ZIP（最多 512 MiB，解压最多 2 GiB）中单个顶层应用的 Bundle ID、更新源、公钥、Sparkle 2 框架、主程序、版本、架构与最低系统。需要点分数字版本，Build 必须高于该应用全部历史 Build，包括 Beta 和撤回版本。当前不支持要求全量 Appcast 签名的客户端。
- 默认服务端签名时，开发机无需安装 Developer ID Application 证书。普通未签名、临时签名和开发签名应用由发布机签名。已通过绑定证书验签的应用保留签名，开启公证后才检查并复用有效票据，缺少有效票据则提交公证并装订。其他发行证书或损坏的发行签名会被拒绝。含描述文件、插件、扩展或独立 Entitlements 的应用需预先用绑定证书签名。「客户端签名」模式只接受已用绑定证书签名的应用。所有模式均检查发布机证书、代码签名和最终 Sparkle 更新包签名。公证失败可根据任务中公证 ID 执行 `xcrun notarytool log 公证ID --keychain-profile sparkle-hub`。
- **Apple 公证默认关闭**。已有应用升级后也默认关闭，原凭据名称保留。在「应用管理 → 发布配置」按应用开启。关闭时跳过公证、装订和发布机 Gatekeeper 评估，不改变用户 Mac 的安全策略。未公证应用首次打开时可能被拦截。开启后如有未公证的待发布任务，需要重新上传。在发布任务或版本详情查看实际状态。
- 发布机完成打包、EdDSA 签名及验签后进入「待发布」。在「发布任务」展开记录确认，或通过 Agent 确认。发布前重新验签、核对摘要和证书。Agent 会回读更新源，若回读失败请先核对网站与代理。处理中重启服务会中断任务，需要重新上传。
- 可用 `--beta` 或 `--stable` 覆盖渠道。Beta 客户端要明确允许 beta 渠道。用 `--full`、`--phased` 或 `--critical` 选择全量、按 86400 秒阶段间隔或关键更新。客户端根据 Sparkle 配置执行。Git 说明模式用 `--commit=完整哈希` 记录基线。
- 平台启动及每 24 小时检查身份，临期 30 天和 7 天提示。证书删除、失效、吊销检查失败或私钥不可用时无法完成新发布。在「应用详情 → 发布配置」重新绑定后重新上传。已发布版本仍可下载。
- 下载统计按 UTC 汇总近 30 天从首字节开始的 GET 请求，含重试。「版本详情 → 撤回版本」从更新源移除该版本并停止其下载，保留记录和文件。已安装客户端不会自动降级。

## 删除应用和数据边界

进入「应用管理 → 应用详情 → 删除应用」，输入完整且大小写一致的 Bundle ID，确认永久删除。正在处理的应用需等任务完成。确认后立即停用更新源与 Agent 接口，移除该应用的专属钥匙串密钥和整个产物目录，再级联删除配置、版本、任务、日志、配对、授权和计数。清理中断时应用保持停用，解锁钥匙串或修复文件权限后再次删除。

**删除不可恢复。** 重建同名应用时默认生成新密钥，如需沿用原密钥应在创建时导入原始 PEM。其他应用、共享 Developer ID 证书和公证凭据不受影响。平台无法擦除已分发的 Skill、客户端安装包、开发机本地文件、Apple 公证记录及外部备份。旧令牌已失效，可在原技能目录执行 `node scripts/release.mjs forget` 清除本机凭据。

数据库在 `.hub/hub.sqlite`，所有上传、解包、公证和成品文件位于 `.hub/artifacts/<应用 UUID>/`，保留至删除应用。请监控容量。停服后加密备份数据目录并独立保护钥匙串。仅恢复 SQLite 无法恢复签名能力。不要把 .hub 放入版本管理或静态站点。

## 验证与开发

执行 `npm run build` 后运行 `npm test`。测试使用隔离临时目录、回环端口 5194 和 5195、Chrome、临时密钥与模拟的发布机接口。覆盖登录、演示流程、证书失效、配对、签名错误、更新源、统计、撤回、删除隔离和重试。真实证书、公证、代理和客户端升级仍需在目标环境联调。

参考 [Sparkle 发布文档](https://sparkle-project.org/documentation/publishing/)、[Sparkle 工具版本清单](https://github.com/sparkle-project/Sparkle/blob/2.11.0/Package.swift) 和 [Apple 公证工作流](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow)。
