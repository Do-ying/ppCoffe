# ppCoffe · 后端部署方案

> 面向运维/部署。接口契约见 [接口契约](../../docs/02-接口契约.md)。
> 技术栈：**Flask 3 + SQLAlchemy 2 + MySQL 8 + Redis 7 + MinIO**。

---

## 0. 总体架构

```
                  ┌──────────────────────────┐
   微信小程序 ───▶│  Nginx / APISIX (HTTPS)   │
   （小程序端）    │  - TLS 终止               │
                  │  - /api  → gunicorn       │
                  │  - /cdn  → MinIO(可选)    │
                  └──────────┬───────────────┘
                             │  Authorization: Bearer <JWT>
                  ┌──────────▼───────────────┐
                  │   ppCoffe API (Flask)    │
                  │  gunicorn + 2~4 workers  │
                  │                          │
                  │  ├─ SQLAlchemy ──▶ MySQL 8      主数据（豆/冲煮/烘焙/曲线）
                  │  ├─ Cache      ──▶ Redis 7     元数据缓存 + 统计快照
                  │  └─ Storage    ──▶ MinIO      图片 + .alog 原文件
                  └──────────────────────────┘

  小程序端直传路径（图片流量不经过 API）：
   pickImages → POST /uploads/presign → PUT <presigned> → MinIO
```

**为什么这么切**

| 关注点 | 归属 | 理由 |
|---|---|---|
| 业务数据 | MySQL 8 | 事务、唯一约束、外键级联删除；JSON 列存曲线点 |
| 热点只读 | Redis 7 | `/methods`、`/flavor-wheel` 强缓存；`/stats/summary` 快照 |
| 大文件 | MinIO | 图片与 .alog 原文件；预签名直传，应用服务器不做中转 |
| 曲线计算 | API 进程 | 前后端同口径实现，前端即时预览、后端权威入库 |

---

## 1. 数据库（MySQL 8）

### 1.1 建库

```sql
CREATE DATABASE ppcoffe
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_0900_ai_ci;

CREATE USER 'ppcoffe'@'%' IDENTIFIED BY '你的强密码';
GRANT ALL PRIVILEGES ON ppcoffe.* TO 'ppcoffe'@'%';
FLUSH PRIVILEGES;
```

> **必须 utf8mb4**：风味描述里会出现「🍊」「🫘」等 emoji，utf8（3 字节）会直接报错。

### 1.2 表结构要点

| 表 | 说明 | 关键设计 |
|---|---|---|
| `users` | 用户 | `openid` 唯一索引 |
| `beans` | 豆子 | `roast_date` 建索引（养豆期查询）；`origin`/`tags` 用 JSON 列 |
| `brews` | 冲煮记录 | `brew_date` + `bean_id` + `method` 建索引；`params`/`steps`/`flavor`/`images` 用 JSON 列 |
| `brew_curves` | 冲煮曲线 | **独立表**，`points` 用 JSON 列；`brew_id` 唯一。一条曲线点可达上千，不能塞进主表 text |
| `roasts` | 烘焙批次 | `events`/`phase_ratio` 用 JSON 列 |
| `roast_curves` | 烘焙曲线 | `points`（BT/ET/RoR 三通道）用 JSON 列 |
| `equipment` | 器具 | `type` 建索引 |
| `recipes` | 配方模板 | — |
| `uploads` | 对象存储文件登记 | `object_key` 建索引，便于按记录清理 |

曲线点独立成表的收益：

* 主表行窄 → 列表接口（`GET /brews`）只读摘要，不碰 JSON 大字段
* 曲线可独立分页/预加载
* 后续要做曲线聚合分析（RoR 统计、批次对比）时可直接下推 SQL

### 1.3 迁移

当前用 `db.create_all()` 建表（`python manage.py init-db`），适合首版。
后续迭代建议引入 **Alembic**（Flask-Migrate）做版本化迁移：

```bash
pip install Flask-Migrate alembic
flask --app wsgi db init
flask --app wsgi db migrate -m "init"
flask --app wsgi db upgrade
```

### 1.4 备份

```bash
# 每日全量 + binlog 增量
mysqldump --single-transaction --routines --triggers \
  -u ppcoffe -p ppcoffe ppcoffe | gzip > ppcoffe-$(date +%F).sql.gz
```

建议：每日全量 + binlog 保留 7 天，异地对象存储留一份。

---

## 2. Redis（可选）

Redis 在本项目里是**纯加速层，不是必需品**：

* `REDIS_URL` 未配置或连不上 → 服务自动降级为「实时计算」，接口行为不变，只是 `GET /methods` 每次现算（11 条数据，毫秒级）
* 用途：`/methods`、`/flavor-wheel` 强缓存（TTL 1h）；`/stats/summary` 快照（TTL 60s，写入后主动失效）

```bash
docker run -d --name ppcoffe-redis -p 6379:6379 \
  -v redis-data:/data redis:7-alpine \
  redis-server --appendonly yes --maxmemory 256mb --maxmemory-policy allkeys-lru
```

生产建议开 AOF 持久化 + `maxmemory-policy allkeys-lru`（缓存可丢）。

---

## 3. MinIO 部署方案 ★

### 3.1 为什么需要 MinIO

冲煮记录的附图（粉层状态、杯测液面）和烘焙 `.alog` 原文件属于**二进制大文件**：

* 不适合进 MySQL（会让表膨胀、备份变慢、binlog 暴涨）
* 前端不应绑定具体存储实现（契约第 5.5.3 节明确「MinIO / S3 / OSS 均可」）

MinIO 提供 S3 兼容 API，本地/私有云都能跑，将来换 OSS/S3 只改配置。

### 3.2 分桶策略

| 桶 | 用途 | 生命周期 | 访问策略 |
|---|---|---|---|
| `ppcoffe-brew` | 冲煮图片 | 永久（随记录） | 私有桶 + 预签名 GET |
| `ppcoffe-roast` | `.alog` 原文件、烘焙导出 | 永久 | 私有桶 + 预签名 GET |
| `ppcoffe-tmp` | 预签名直传的临时中转 | 30 天自动清理 | 私有 |

对象键规范（后端已按此生成）：

```
{用途}/{用户ID}/{uuid}.{ext}
例：brew/us_01M84.../a0c4c9f4....jpg
```

按「用途/用户」分段，好处是：

1. 按用户批量清理（换账号 / 注销）
2. 按记录清理（删除冲煮记录时同步删对象，代码已实现）
3. 便于用 IAM Policy 限制前缀

### 3.3 访问策略选型

| 方案 | 做法 | 优点 | 缺点 |
|---|---|---|---|
| **A. 私有桶 + 预签名 GET**（默认） | `MINIO_PUBLIC_BASE_URL` 留空，后端下发带签名的 GET URL（默认 7 天有效） | 安全，对象不公开暴露 | URL 过期后需重新签名（前端刷新时重新取即可） |
| B. 公开读 + CDN | 桶策略 `AllowPublicRead`，配 CDN 域名 | 前端展示最简单，CDN 缓存加速 | 知道 URL 就能访问（图片本身不算敏感） |
| C. 应用层图片代理 | `/api/v1/images/<key>` 由后端鉴权后回源 | 权限最严、可随时撤销 | 图片流量全部经过应用服务器，成本高 |

**建议**：图片用方案 B（公开读 + CDN，隐私风险低、体验好）；`.alog` 原文件用方案 A（私有 + 预签名）。

实现方式——方案 B 只需配：

```env
MINIO_PUBLIC_BASE_URL=https://cdn.ppcoffe.com
```

后端会拼出 `https://cdn.ppcoffe.com/ppcoffe-brew/brew/xxx.jpg`。

### 3.4 部署步骤（单机 Docker）

> **本项目实际采用的架构：S3 API 不走独立端口，而是由 nginx 在 80 端口反代。**
>
> ```
> 前端 ──► nginx:80 ──┬─ /api/*        ─► api:8000    （业务接口）
>                     └─ /*  (其余路径) ─► minio:9000  （S3 兼容 API，path-style 直通）
> ```
>
> 为什么这么设计：
>
> 1. **小程序「合法域名」只认标准端口**（80/443），自定义端口过不了审核；
> 2. 少开一个公网端口 = 少一个攻击面（9000/9001 不必在安全组放行）；
> 3. 后续接 HTTPS 只需在 nginx 这一层加证书，S3 与业务接口共用域名。
>
> **关键约束：路径与 Host 头都不能改写。** SigV4 把 `host` 和 canonical URI 一起算进签名，
> nginx 必须原样透传（`proxy_set_header Host $http_host;` + `proxy_pass ...$request_uri;`），
> 任何改写都会导致 `SignatureDoesNotMatch`。
>
> 预签名端点因此配置为 `MINIO_PUBLIC_ENDPOINT=storage.example.com:80`
> （SDK 会把默认端口从 URL 里去掉，签名用的 host 与浏览器发出的 `Host:` 头恰好一致）。

```bash
docker run -d --name ppcoffe-minio --restart unless-stopped \
  -p 9000:9000 -p 9001:9001 \
  -v /data/minio:/data \
  -e MINIO_ROOT_USER=minioadmin \
  -e MINIO_ROOT_PASSWORD='<强密码>' \
  minio/minio:latest server /data --console-address ":9001"
```

控制台：`http://<host>:9001`（账号 `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`）
若 9001 不在安全组放行范围内，可用 SSH 隧道访问：

```bash
ssh -L 9001:127.0.0.1:9001 user@server.example.com
```

建桶（用 `mc` 客户端）：

```bash
docker run --rm --network host --entrypoint /bin/sh minio/mc -c "
  mc alias set local http://127.0.0.1:9000 minioadmin '<强密码>' &&
  mc mb local/ppcoffe-brew &&
  mc mb local/ppcoffe-roast &&
  mc mb local/ppcoffe-tmp &&
  mc ilm rule add --expire-days 30 local/ppcoffe-tmp &&
  mc anonymous set download local/ppcoffe-brew   # 仅当采用方案 B
"
```

后端配置：

```env
STORAGE_DRIVER=minio
MINIO_ENDPOINT=minio:9000        # API 容器内读写走这个
MINIO_PUBLIC_ENDPOINT=storage.example.com:80   # 预签名专用，必须是前端可达的 host:port
MINIO_REGION=us-east-1           # 显式指定，避免 SDK 联网查 GetBucketLocation
MINIO_ACCESS_KEY=ppcoffe         # 应用专用受限账号，不要用 root
MINIO_SECRET_KEY=<强密码>
MINIO_SECURE=false               # 前面有 Nginx 终结 TLS 时，后端仍走内网 HTTP
MINIO_PUBLIC_BASE_URL=            # 方案 A 留空 / 方案 B 填 CDN 域名
MINIO_BUCKET_BREW=ppcoffe-brew
MINIO_BUCKET_ROAST=ppcoffe-roast
MINIO_BUCKET_TEMP=ppcoffe-tmp
```

> `MINIO_SECURE=false` 表示后端与 MinIO 之间用内网 HTTP。**外网访问一律走 Nginx**，
> 不要把 9000 端口直接暴露到公网。
> `MINIO_PUBLIC_ENDPOINT` 与 `MINIO_ENDPOINT` 分开的原因：SigV4 签名把 Host 算进去，
> 读写用内网名、签名用外网地址，两者必须是两套客户端。

### 3.5 预签名直传流程

```
小程序                          API                           MinIO
  │  1. POST /uploads/presign      │                            │
  │  {filename, contentType}      │                            │
  │ ─────────────────────────────▶ │                            │
  │                               │ 生成 objectKey              │
  │                               │ 预签名 PUT (expire 1h)      │
  │  2. {objectKey, uploadUrl,     │ ◀────────────────────────── │
  │     publicUrl, headers}        │                            │
  │ ◀───────────────────────────── │                            │
  │                                                            │
  │  3. PUT uploadUrl (直传图片)                                  │
  │ ───────────────────────────────────────────────────────────▶ │
  │                                                            │
  │  4. PATCH /brews/{id}  {images:[{objectKey, url}]}           │
  │ ─────────────────────────────▶ │                            │
  │                               │ 只存 objectKey + url         │
```

要点：

* 图片流量 **不经过 API**，API 只做签名与登记
* 预签名有效期 1 小时（`PRESIGN_TTL`），直传完成后 API 侧只登记对象键
* 删除冲煮记录时后端同步删除对象（`DELETE /brews/{id}` 已实现）

### 3.6 高可用与生产加固

单机 MinIO 是单点，按数据重要度三档选：

| 档位 | 方案 | 适用 |
|---|---|---|
| 轻量 | 单机 Docker + 本地卷 + 定期 `mc mirror` 到异地 | 个人/小团队（**当前推荐**） |
| 标准 | MinIO 纠删码集群（4 节点起）+ 外部 etcd | 生产环境，多实例 API |
| 托管 | 阿里云 OSS / 腾讯 COS / AWS S3 | 不想自己运维；改 `STORAGE_DRIVER` 即可迁移 |

生产加固清单：

- [ ] MinIO 不直接暴露公网，统一走 Nginx + TLS，或使用内网地址 + 安全组
- [ ] `MINIO_ROOT_PASSWORD` 使用强密码；业务侧单独建 Access Key 并按前缀授权
- [ ] 开启版本控制 `mc version enable local/ppcoffe-brew`（误删可回滚）
- [ ] 定期 `mc mirror` 到异地桶或对象存储
- [ ] 磁盘挂载独立卷并纳入容量监控（见 3.7）

### 3.7 容量估算

| 项 | 单条大小 | 估算 |
|---|---|---|
| 冲煮图片（压缩后） | 200–500 KB | 每天 20 杯 → ~7 MB/天 → ~2.5 GB/年 |
| `.alog` 原文件 | 50–200 KB | 每炉 ~150 KB → ~55 MB/年 |
| 烘焙曲线点（DB） | ~2 KB/炉 | 每天 2 炉 → ~1.5 MB/年 |

一年下来对象存储增量 **< 5 GB**，MySQL 数据（含曲线 JSON）**< 200 MB**。
单机 100 GB 磁盘绰绰有余，且对象存储可随时冷备。

### 3.8 本地无 MinIO 时的兜底

后端内置 `STORAGE_DRIVER=local`：把对象写到 `backend/var/uploads/`，并暴露

```
PUT /api/v1/uploads/local/<objectKey>?signature=...
GET /api/v1/uploads/local/<objectKey>
```

让「预签名直传」的完整链路在没有 MinIO 时也能跑通（便于前后端联调与自动化测试）。
生产务必切回 `STORAGE_DRIVER=minio`。

---

## 4. API 服务部署

### 4.1 Docker Compose（推荐，一键起齐）

```bash
cd backend
cp .env.example .env       # 至少改 SECRET_KEY / MYSQL_PASSWORD / MINIO_ROOT_PASSWORD
docker compose up -d --build
docker compose exec api python manage.py init-db
docker compose exec api python manage.py seed      # 可选：演示数据
```

健康检查：

```bash
curl http://127.0.0.1:8000/api/v1/health
# {"ok":true,"data":{"status":"ok","database":"ok","redis":"ok","storage":"minio",...}}
```

### 4.2 裸机部署

```bash
sudo apt install python3.12 python3.12-venv mysql-server redis-server
cd /opt/ppcoffe/backend
python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env && vim .env

.venv/bin/gunicorn -c gunicorn.conf.py wsgi:app
```

systemd 单元：

```ini
[Unit]
Description=ppCoffe API
After=network.target mysql.service redis-server.service

[Service]
User=ppcoffe
WorkingDirectory=/opt/ppcoffe/backend
Environment="PATH=/opt/ppcoffe/backend/.venv/bin"
ExecStart=/opt/ppcoffe/backend/.venv/bin/gunicorn -c gunicorn.conf.py wsgi:app
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

### 4.3 Nginx 反代

```nginx
server {
    listen 443 ssl http2;
    server_name api.ppcoffe.com;

    ssl_certificate     /etc/letsencrypt/live/api.ppcoffe.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/api.ppcoffe.com/privkey.pem;

    # 曲线点与图片可能较大
    client_max_body_size 25m;

    location /api/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }

    # 方案 B：CDN 直出 MinIO
    location /cdn/ {
        proxy_pass http://127.0.0.1:9000/;
        proxy_set_header Host $host;
    }
}
```

小程序端要求 HTTPS 且域名已在微信后台配置为合法域名。

### 4.4 鉴权模式

| `AUTH_MODE` | 说明 | 适用 |
|---|---|---|
| `wechat` | `wx.login` code → 换 openid → 签发 JWT | **生产默认** |
| `dev` | code 直接当 openid | 本地联调 |
| `none` | 不校验 token | 个人单机 / 内网自用 |

生产环境：

```env
AUTH_MODE=wechat
WECHAT_APPID=wx...
WECHAT_SECRET=...
```

令牌：access 7 天、refresh 30 天；前端在 `src/services/http.ts` 的 `TOKEN_KEY` 存 token。

---

## 5. 前后端联调

前端只需改两个环境变量：

```env
# .env.development
TARO_APP_API_MODE=real
TARO_APP_API_BASE_URL=http://127.0.0.1:8000/api/v1
```

契约对齐情况：

| 项 | 状态 |
|---|---|
| 统一响应包络 `{ok, data, meta}` / `{ok, error, meta}` | ✅ 一致 |
| 错误码 INVALID_PARAM / VALIDATION_FAILED / UNAUTHORIZED / FORBIDDEN / NOT_FOUND / CONFLICT / RATE_LIMITED / INTERNAL | ✅ 一致 |
| 游标分页 `meta.pagination.{nextCursor,hasMore,limit}` | ✅ 一致 |
| 排序 `?sort=-brewDate,createdAt` | ✅ 一致 |
| 元数据 `/methods`、`/flavor-wheel` | ✅ 一致（后端下发，前端不再写死） |
| 曲线/诊断算法数值 | ✅ 与前端 TS **逐值一致**（`backend/tests/test_domain_parity.py` 守护） |
| OpenAPI 3.1 | ✅ `/api/v1/openapi.json`，前端可用 `openapi-typescript` 生成类型 |

### 5.1 用户隔离与「公共数据」语义 ★

多用户下所有业务表都带 `user_id`，两个关键函数负责隔离：

| 函数 | 位置 | 作用 |
|---|---|---|
| `scope(query, model)` | `app/api/helpers.py` | **列表**查询按当前用户过滤 |
| `ensure_owner(record, user)` | `app/security.py` | **单条**读取/修改/删除时校验归属 |

两者的 `user_id IS NULL` 语义必须一致：

* `ensure_owner`：`owner_id is not None and owner_id != user.id` 才拒绝
  → `user_id = NULL` 的记录**允许任何人访问**
* `scope`：**必须**同样把 `NULL` 视为公共数据，否则会出现
  「单条能打开、列表里却查不到」的前后端不一致

```python
# app/api/helpers.py
return query.filter(
    or_(model.user_id == user.id, model.user_id.is_(None))
)
```

**为什么需要「公共数据」这个概念**

`seed` 灌入的演示数据、以及通过导入接口写入的初始数据都没有归属用户
（`user_id = NULL`）。若列表用严格等值过滤，这些数据对所有用户都不可见，
表现为「刚 seed 完，豆仓却是空的」。

> 该行为由 `backend/tests/test_api.py` 的三个用例守护：
> `test_owner_scoped_records_visible_to_owner_only` /
> `test_unowned_records_are_visible_to_everyone` /
> `test_delete_bean_removes_it`。

**影响面**：`scope()` 被 21 处调用，覆盖 beans / brews / roasts /
equipment / recipes / stats / data-export 全部列表与统计接口 —— 这是
刻意的统一语义，改动会同时作用于这些接口。

---

## 6. 运维手册

### 6.1 常用命令

```bash
# 健康检查
curl -s http://127.0.0.1:8000/api/v1/health | jq .

# 建表 / 演示数据
python manage.py init-db
python manage.py seed

# 导出 OpenAPI
python manage.py export-openapi

# 查看路由
flask --app wsgi routes | head -50
```

### 6.2 监控要点

| 指标 | 阈值建议 |
|---|---|
| API 5xx 比例 | > 1% 告警 |
| `/brews` P95 延迟 | < 300 ms |
| MySQL 连接数 | < 70% `max_connections` |
| MinIO 磁盘使用率 | > 75% 告警 |
| Redis 内存 | > 80% 触发淘汰检查 |

### 6.3 常见问题

| 现象 | 排查 |
|---|---|
| 启动报 `Either 'SQLALCHEMY_DATABASE_URI' or 'SQLALCHEMY_BINDS' must be set` | `DATABASE_URL` 未注入，检查 `.env` |
| MySQL 建表报 emoji 存不下 | 库/表字符集不是 `utf8mb4` |
| 图片上传 403 | 预签名过期或 `MINIO_ACCESS_KEY/SECRET_KEY` 不匹配 |
| `GET /methods` 很慢 | Redis 没连上（看 `/health` 的 `redis` 字段），接口会降级为实时计算 |
| 前端收不到 `X-Request-Id` | Nginx 透传头被吞，检查 `proxy_set_header` |
