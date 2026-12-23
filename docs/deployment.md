# 在远程 Mac 部署和更新 Sparkle Hub

以下命令都在**远程发布 Mac** 上执行。使用持有 Developer ID 证书的普通用户。默认安装系统级 LaunchDaemon，Mac 启动后运行，服务进程使用该普通用户的身份。不要执行 `sudo ./deploy.sh`，脚本只在安装和控制系统任务时请求 sudo。

## 1. 首次准备

- 准备 macOS、Git、已完成首次启动配置的 Xcode 和系统 Python 3。运行 `xcrun --find lipo` 检查架构检测工具。
- 使用 Node.js 24.2 或更高版本及 npm。首次安装时，如果版本不足且已有 Homebrew，脚本会尝试安装 `node@24`。没有 Homebrew 时请先安装 Node.js。推荐固定的 Homebrew 路径，避免使用依赖交互式 shell 初始化的版本管理器。
- 选定发布账户。将 Developer ID Application 证书和配套私钥导入该用户的钥匙串。
- 确定固定的服务根地址，确保发布机、开发机和客户端都能访问。可信内网可直连私有 IPv4 的 HTTP 地址。公网需要 HTTPS，域名、TLS 证书和反向代理由管理员准备。

```sh
security find-identity -v -p codesigning
```

**可选的 Apple 公证**。新应用和升级前已存在的应用默认关闭，无需配置公证凭据。若要开启，在发布机上以服务账户执行以下命令，然后进入「应用管理 → 发布配置」打开 Apple 公证并填写对应凭据名称。首次部署前可用 `HUB_NOTARY_PROFILE` 设置默认名称，仅设置名称不会打开公证。

```sh
xcrun --find notarytool
xcrun --find stapler
xcrun notarytool store-credentials sparkle-hub
xcrun notarytool history --keychain-profile sparkle-hub
```

如果凭据已保存，可跳过 `store-credentials`。命令行能读到钥匙串只说明当前会话可用，后台服务的权限还需另行验证。

## 2. 一键部署

在包含部署脚本的版本上使用以下命令。建议放在家目录的普通子目录，避免使用桌面、文稿、下载目录或 iCloud 同步目录。使用 SSH 克隆需有 GitHub 仓库读取权限。

```sh
git clone git@github.com:peanutNote/sparkle-console.git "$HOME/sparkle-console"
cd "$HOME/sparkle-console"
./deploy.sh
```

已有仓库时直接进入目录。若使用源码压缩包，解压后在项目根目录执行 `chmod +x deploy.sh` 和 `./deploy.sh`。可先运行 `./deploy.sh check` 验证工具链和 plist 生成，它不会安装服务。

首次执行按提示输入服务根地址，例如 `http://192.168.1.154:5174` 或 `https://updates.example.com`，以及至少 6 个字符的 admin 密码。密码输入不回显。sudo 提示要求的是当前 Mac 账户的密码。首次安装也可从环境变量 `HUB_PUBLIC_URL` 和 `HUB_ADMIN_PASSWORD` 读取配置，请避免将密码写进命令历史。重复部署复用原配置。密码以 scrypt 摘要存储，launchd 的 plist 不含密码。

脚本会安装锁文件指定的依赖，校验并准备 Sparkle 工具，编译前端，检查服务入口，注册 launchd，启动服务并检查首页、会话接口和监听进程。关闭 SSH 或终端不影响后台服务。

### 选择启动方式

首次安装只选一种。两种方式都由 launchd 在进程异常退出后重新拉起。脚本会阻止两种模式同时占用 5174。

| 命令 | 启动时机 | 适合场景 |
| --- | --- | --- |
| `./deploy.sh` | 系统启动，使用 LaunchDaemon | 优先保证无人登录时也能提供网页、Appcast 和下载。安装及运维需 sudo |
| `./deploy.sh install --agent` | 指定用户登录 macOS 桌面后，使用 LaunchAgent | 发布依赖登录钥匙串或需要交互授权。需该用户已登录桌面，退出账户后服务停止 |

**开机运行和签名能力要分别验证。** 启用 FileVault 的机器冷启动时可能需要先解锁磁盘。Mac 睡眠期间网络服务也可能不可用。系统任务即使指定了相同用户名，也可能无法读取用户登录钥匙串或显示授权弹窗。若日常发布依赖登录钥匙串，建议首次部署就选 `--agent`，保持发布用户登录。不要将钥匙串密码写入脚本、plist 或配置文件。

### 已部署站点切换启动模式

如果终端能列出有效 Developer ID Application，而系统服务的添加应用页面看不到证书，请先用同一用户登录发布 Mac 桌面。确认没有正在进行的发布，若曾在前台手动启动服务，请先在该终端按 Ctrl+C 释放 5174。不要再次运行首次安装命令。

在包含切换工具的源码目录执行：

```sh
./deploy.sh switch-agent
./deploy.sh status
```

也可单独复制 `scripts/switch-mode.sh` 到远程 Mac，再运行 `zsh ~/Downloads/switch-mode.sh agent`。工具使用已部署目录中的 Node 和脚本。它会提示输入 sudo 密码，先停服并备份旧 plist，再安装另一种启动配置，复用原管理员密码摘要、服务地址、应用文件和数据库。启动或健康检查失败时尝试恢复旧模式。不会迁移或导出证书。切换成功后重新登录管理平台，检查证书列表并验证实际签名授权。

用户级服务关闭终端后继续运行，退出桌面账户后会停止，重启后需要先登录。恢复系统启动使用 `./deploy.sh switch-daemon` 或 `zsh ~/Downloads/switch-mode.sh daemon`。切回后可能再次遇到登录钥匙串访问限制。

### 从旧的手动运行方式迁移

全新机器无须迁移。若以前通过 `npm start` 在这台 Mac 上运行，先确认没有正在进行的发布，再停止旧服务、备份数据。部署脚本发现仓库内有旧库且持久目录为空时会暂停，避免误建新站。

在旧仓库中执行以下命令，仅在目标数据目录完全不存在时复制。旧目录会保留，请勿同时运行两份服务。

```sh
npm stop
base="$HOME/Library/Application Support/SparkleHub"
mkdir -p -m 700 "$base"
test -f .hub/hub.sqlite && test ! -e "$base/.hub" && /usr/bin/ditto .hub "$base/.hub"
test -f "$base/.hub/hub.sqlite" && echo "请核对迁移后的数据库及 artifacts 目录"
```

确认副本和备份完整后执行 `./deploy.sh`。沿用原来的服务根地址。跨机器迁移还需要独立迁移钥匙串中的签名身份、对应 Sparkle 密钥账户及公证凭据。只复制数据库不能恢复签名能力。

## 3. 网络配置与验收

### 可信内网直接访问

若发布机的固定局域网 IP 是 192.168.1.154，部署时直接填 `http://192.168.1.154:5174`。也可在项目目录执行以下命令，随后按提示设置密码。

```sh
HUB_PUBLIC_URL=http://192.168.1.154:5174 ./deploy.sh
```

如果上一次首次部署报「请使用 HTTPS 根地址」，该次校验失败发生在保存配置之前，使用新版脚本重新执行首次安装即可。已成功安装的站点继续读取 config.json，更新不覆盖原地址。

- 无需域名、TLS 证书或反向代理。固定发布机地址或为它设置 DHCP 地址保留。直接访问请包含端口 5174，不要填写 0.0.0.0 或 /admin 等路径。HTTP 仅允许 10.0.0.0/8、172.16.0.0/12、192.168.0.0/16 的规范 IPv4 地址。
- 仅对可信设备放行 TCP 5174，不要映射到公网。HTTP 不加密登录密码、会话、设备令牌或传输内容，管理员及 Agent 操作建议通过可信的加密网络进行。导入 PEM 请在发布 Mac 上打开 `http://127.0.0.1:5174/admin`，生成的更新源仍使用配置的局域网地址。
- 其他电脑可访问 `http://192.168.1.154:5174/downloads` 和 `http://192.168.1.154:5174/admin`。使用新版下载的 Skill。应用的 SUFeedURL 应使用应用详情中的地址，并在目标 Mac 上实际验证客户端的网络策略允许该 HTTP 更新源。

### 公网 HTTPS 反向代理

服务维持现有的 `0.0.0.0:5174` 监听。建议用防火墙阻止外部直接访问 5174，只让受信任的反向代理访问。代理需转发完整路径、原始 Host、Origin 和 Authorization，支持 512 MiB 请求体。不要缓存接口或更新源，不记录请求正文。限制管理接口和 Agent 的来源。代理本身也应配置自启动。

如已使用 Caddy，可在现有配置中增加以下站点并替换域名。此例假设代理在发布机上，域名和证书签发条件已经具备。访问控制按实际网络配置。

```caddyfile
updates.example.com {
    reverse_proxy 127.0.0.1:5174
}
```

### 验收

在仓库目录执行以下检查，第二个 curl 换成实际的服务地址，建议从另一台电脑执行。

```sh
./deploy.sh status
curl -fsS http://127.0.0.1:5174/api/downloads
curl -fsS http://192.168.1.154:5174/api/downloads
```

1. 访问 `/downloads`，新站应显示空列表。访问 `/admin`，用 admin 和首次设置的密码登录。
2. 打开「添加应用」，确认能列出预期的 Developer ID 身份，平台设置中 Sparkle 工具应显示已找到。首次签名、公证及读取钥匙串时可能需要在 Mac 上批准。
3. 用测试应用执行一次上传，检查签名和验签能否到达「待发布」，确认任务中的公证状态符合应用设置。不需要对外发布即可完成这项检查。
4. 在维护窗口重启远程 Mac，磁盘解锁后先检查外部下载网址，再复查后台的签名能力。只有两项都通过才算完成目标机验收。

## 4. 后续更新

本次更新不需要迁移应用数据。之前因缺少公证凭据而失败的上传可以在更新后重新提交，失败任务不会自动重试。

确认没有设备正在上传、签名或公证，选择低流量时段。先备份重要数据并暂停新发布。Git 部署只需执行以下命令。

```sh
cd "$HOME/sparkle-console"
./deploy.sh update
./deploy.sh status
```

- 脚本要求工作区干净且在 main 分支，从 origin 拉取 main，仅允许快进。遇到本地改动、独立提交或网络错误时会停止。不要强行覆盖本地修改。
- 新版本在独立目录安装依赖并构建，此时旧进程继续提供服务。构建失败可修复后重新执行。切换前脚本检查运行中的发布任务，停服后备份 SQLite，再切换 current 并启动。切换有短暂停机，已有管理会话失效。服务恢复后检查原应用、版本、下载和证书。
- 使用源码包时，将新版解压到新的源码目录，以**同一用户**在新版目录执行 `./deploy.sh`。源码包没有 Git 历史，不适用 `update`。手动检出指定版本后也用 `./deploy.sh` 部署当前代码。
- 如果本次切换后健康检查失败且已有旧版本，脚本尝试恢复旧代码。发现业务异常时也可手动回退。回退不会改变源码仓库的 Git 位置，不会撤回已经发布的应用版本，也不会自动覆盖数据库。若新版改变了数据库结构，请先确认兼容性。

```sh
./deploy.sh rollback
./deploy.sh status
```

## 5. 日常管理和备份

| 操作 | 命令 |
| --- | --- |
| 查看服务状态、当前版本和日志位置 | `./deploy.sh status` |
| 临时停止或重新启动 | `./deploy.sh stop`、`./deploy.sh start` |
| 立即重启 | `./deploy.sh restart` |
| 修改管理员密码并重启 | `./deploy.sh password` |
| 查看日志 | `tail -n 100 -f "$HOME/Library/Application Support/SparkleHub/service.log"` |

`stop` 仅卸载当前运行任务，配置文件仍在，下次系统启动或用户登录会再次加载。托管服务使用以上命令控制。原来的 `npm start`、`npm stop` 用于手动运行的工作区。

持久目录为 `~/Library/Application Support/SparkleHub/`，其中：

- `config.json` 保存固定根地址、公证凭据名称、启动模式和密码摘要，权限为 600。部署时不自动更改地址。已发布客户端依赖原地址。
- `.hub/hub.sqlite` 和 `.hub/artifacts/` 保存数据库及应用文件。停服后一起加密备份，另行保护钥匙串。更新时的 `backups/` 只包含 SQLite 相关文件，不包含安装包、签名私钥或配置。
- `releases/` 保存各次构建和各自的工具，`current`、`previous` 指向当前和上一个版本。旧版本、备份和日志不会自动清理，请监控磁盘空间。
- 系统任务文件为 `/Library/LaunchDaemons/com.peanutnote.sparkle-hub.plist`，用户任务文件为 `~/Library/LaunchAgents/com.peanutnote.sparkle-hub.plist`。

若 5174 已被占用，使用 `lsof -nP -iTCP:5174 -sTCP:LISTEN` 确认归属，脚本不会终止无关进程。若 Homebrew 或版本管理器移除了原 Node 路径，安装可用的 Node 后重新执行 `./deploy.sh`。若网页正常但发布失败，优先核对运行账户、登录钥匙串、证书、签名授权和公证凭据。

参考 [Apple 的 launchd 启动机制](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html) 和 [macOS 钥匙串执行环境](https://developer.apple.com/documentation/technotes/tn3137-on-mac-keychains)。
