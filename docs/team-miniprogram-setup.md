# 队友拉取、编译和联调

最新集成代码位于 `main`。小程序入口在仓库内的 `miniprogram/`，后端、语音服务和启动脚本在同一仓库。

## 更新现有仓库

先在自己的仓库根目录查看是否有未提交修改，保存或提交自己的工作后再切换：

```powershell
git status
git fetch origin
git switch main
git pull --ff-only origin main
```

首次下载使用：

```powershell
git clone https://github.com/yiming-feng196/yisheng-guardian.git
cd yisheng-guardian
```

不要只下载 `miniprogram` 页面文件；真实问答、语音转换与观察分析需要配套后台。已有 `feature/ios-ui` 或其他分支的队友，保存自己的修改后切到 `main` 更新。

## 启动本机后台

Windows 在仓库根目录运行 `start-local.cmd`。首次运行下载并校验 JDK、Maven、Redis，准备 Python 语音依赖和 Whisper 模型。语音服务由启动脚本一并运行。模型凭据按 `.env.example` 在本机 `.env` 配置，密钥不要提交。

更新 Java 后端后，运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\stop-local.ps1
.\start-local.cmd -Build
```

后端日志在 `.runtime/logs/`；健康检查 `http://127.0.0.1:8080/actuator/health` 应返回 `UP`。语音状态 `http://127.0.0.1:8080/assistant/voice/status` 应显示 `asrReady: true`。本机观察任务通过 H2 持久队列运行，报告生成依赖实际可用的模型配置。

## 编译微信小程序

微信开发者工具导入 **仓库目录下的 `miniprogram` 文件夹**，AppID 为 `wx23c148b666ca9b93`，选择小程序编译类型。前端使用原生 JavaScript、WXML、WXSS，无需构建 npm。微信账号需要具备该项目开发权限。

在“我的 → 服务连接”保存后台地址并执行连接测试。电脑模拟器可使用 `http://127.0.0.1:8080`；手机必须使用手机能访问的电脑局域网地址，不能填写手机自身的回环地址。启动脚本会打印本机手机连接地址，仓库模板没有固定任何队员的 Wi-Fi IP。

源码更新后重新编译，并重新生成手机预览码。后台运行电脑需保持服务开启，手机与电脑网络互通；正式部署按微信要求配置 HTTPS 合法服务域名。开发设置和每个人的登录凭证分别保存，不随仓库同步。

## 主要入口

陪伴页展开后可新建和恢复历史对话，语音转写先进入可编辑草稿。点击“叫我‘小忆小忆’”气泡并完成授权后，可开启前台分段联网唤醒；切页或锁屏后需重新手动开启。观察页登录并确认录音处理说明后，从三张系统任务图中选择一张，再录音、试听并上传。记录页可试听个人录音、发起观察分析，并进入报告页查看所选图片、进度、摘要、正文及 PDF；任务支持取消和失败重试。客户端显示版本为 1.0。

新账号需要自行注册，真实账号数据、个人音频、已生成报告和模型文件不属于源码包。完整说明见 [本机部署](local-native-development.md)、[多轮对话](miniprogram-conversations.md)、[观察报告](miniprogram-observation-delivery.md) 和 [手机录音兼容](mobile-audio-compatibility.md)。
