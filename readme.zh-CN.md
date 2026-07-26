# Afilmory Docker 部署

<p align="center">
  <a href="readme.md">English</a>
  ·
  <a href="readme.zh-CN.md">简体中文</a>
</p>

这是一个面向 [Afilmory](https://github.com/Afilmory/Afilmory) 的 Docker
部署包装。它会构建 Vite 画廊、持久化照片清单和缩略图，并通过一个精简的
Node.js 服务提供本地照片。

## 环境要求

- Docker 和 Docker Compose
- Afilmory 源码的本地检出
- 用于存放原始照片的目录

## 配置

### 1. 准备应用源码

Docker 构建要求兼容的 Afilmory fork 位于 `./afilmory`。该 fork 包含当前部署
所需的 base path、外置 manifest 和增量缓存修复：

```sh
git clone https://github.com/WAAutoMaton/afilmory-wa.git afilmory
git -C afilmory remote add upstream https://github.com/Afilmory/Afilmory.git
```

源码目录保留为独立 Git 仓库，并由当前部署仓库忽略。同步官方更新时应通过
配套 fork 合并，不要直接用未包含兼容补丁的官方工作树替换该目录。

### 2. 创建本地配置

将公开模板复制为不会提交的本地配置文件：

```sh
cp .env.example .env
cp config.example.json config.json
cp builder.config.example.ts builder.config.ts
```

根据实际部署修改这些本地文件，不要提交它们。

`.env` 中的主要配置如下：

```env
AFILMORY_PHOTOS_PATH=/path/to/your/photos
AFILMORY_DATA_PATH=./afilmory-data
AFILMORY_BIND_ADDRESS=127.0.0.1
AFILMORY_PORT=3000
BASE_PATH=
```

- `AFILMORY_PHOTOS_PATH` 会只读挂载到容器 `/photos`。
- `AFILMORY_DATA_PATH` 用于持久化 manifest 和缩略图。
- `BASE_PATH` 可以留空表示 `/`，也可以设置为 `/gallery` 之类的前缀。
- `ALPINE_MIRROR` 和 `PNPM_REGISTRY` 是可选的构建镜像配置。

`config.json` 控制画廊名称、作者和展示信息；`builder.config.ts` 控制存储
提供商和照片处理参数。

本地存储模板会为照片 ID 添加路径摘要，避免不同目录中的同名照片互相覆盖。

### 3. 构建并启动

```sh
docker compose up -d --build
```

公开模板默认监听 `127.0.0.1:3000`。需要更换监听地址或端口时，修改本地
`.env`。

检查服务：

```sh
docker compose ps
curl -I http://127.0.0.1:3000/
```

## 持久化数据

Compose 使用两个目录挂载：

| 用途 | 宿主机配置 | 容器路径 |
| --- | --- | --- |
| 原始照片 | `AFILMORY_PHOTOS_PATH` | `/photos:ro` |
| Manifest 和缩略图 | `AFILMORY_DATA_PATH` | `/data:rw` |

生成的缓存包括：

- `/data/photos-manifest.json`
- `/data/thumbnails/`

SPA 会先从 `${BASE_PATH}/manifest.json` 获取持久化 manifest，再加载依赖照片
数据的模块。容器启动或更新脚本执行后，会在 `/app/apps/web/dist/` 中生成仅供
运行时使用的 Brotli 和 gzip 版本；服务器会按客户端能力返回体积最小的版本，
不支持这两种编码时回退到原始 JSON。

## 更新照片

新增、修改或删除原始照片后执行：

```sh
docker compose exec afilmory /update-cache.sh
```

其他模式：

```sh
# 同时重建 RSS、sitemap 和 SPA
docker compose exec afilmory /update-cache.sh --rebuild-spa

# 重新处理全部元数据和缩略图
docker compose exec afilmory /update-cache.sh --force

# 为所有照片重新生成缩略图相关数据
docker compose exec afilmory /update-cache.sh --force-thumbnails
```

增量模式仍会扫描完整照片目录，但只处理新增文件、源指纹发生变化的文件以及
缺少缩略图的记录。源文件变化后会重新生成缩略图和派生元数据。从不含源指纹
的旧 manifest 升级时，首次更新可能会重新处理一次已有记录以写入指纹。

同一时间只允许一个缓存更新任务运行。脚本会在 `/data` 中加锁，并原子替换
运行时 manifest。普通更新不会重建 RSS 或 sitemap；需要更新这些产物时使用
`--rebuild-spa`。

## 反向代理

`nginx-afilmory.example.conf` 提供了使用 URL 前缀部署时的 Nginx 示例。
可以将它复制为被忽略的本地文件，或把对应 location 合并到宿主机现有配置。
代理路径必须与 `BASE_PATH` 保持一致。

生成的缩略图 URL 当前使用根路径 `/thumbnails/`，因此还需要代理该路径。

## 本地文件

以下文件和目录不会提交到 Git：

- `.env`
- `config.json`
- `builder.config.ts`
- `nginx-afilmory.conf`
- `docker-compose.override.yaml`
- `AGENTS.local.md`
- `afilmory/`
- 生成的照片、缓存、依赖和构建输出

公开仓库只提交相应的模板文件。

## 许可证

MIT License (c) 2025
