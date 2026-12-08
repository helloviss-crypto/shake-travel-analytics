# 摇一摇去旅行 · 访问统计

零依赖 Node 服务：接收主站埋点，聚合成看板。不接第三方统计，不存原始 IP。

## 运行

```sh
PORT=3000 DASH_KEY=你的密钥 node server.js
```

看板：`http://localhost:3000/dashboard.html?k=你的密钥`

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/hit` | 接收 `{t,p,l,d,r}`，`t` 为 `view` / `roll` |
| GET | `/api/stats?k=KEY` | 聚合结果（14 天趋势、目的地 Top、来源、语言） |

## 数据

追加写入 `data/hits.jsonl`，一行一个事件。访客去重靠 `sha256(IP + UA + 盐)` 截断后的哈希。

数据落在容器本地，**重新部署会重置**。要长期留存请定期导出该文件。
