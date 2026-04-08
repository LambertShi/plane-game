# 部署指南 — 多人打飞机游戏

项目已经打包为**一个 Node.js 服务**（前后端合并），可以部署到任何支持 Node.js + WebSocket 的平台。

---

## 方案：Render.com（推荐，免费）

### 第一步：把代码上传到 GitHub

1. 在 GitHub 创建一个新仓库（比如 `plane-game`）
2. 在 `game-app` 目录下执行：

```bash
git init
git add .
git commit -m "plane game - ready to deploy"
git remote add origin https://github.com/你的用户名/plane-game.git
git push -u origin main
```

### 第二步：在 Render.com 部署

1. 打开 https://render.com 并注册/登录（可以用 GitHub 账号登录）
2. 点击 **New** → **Web Service**
3. 连接你的 GitHub 仓库 `plane-game`
4. 填写配置：
   - **Name**: `plane-game`（随便取）
   - **Runtime**: `Node`
   - **Build Command**: `npm install && npm run build`
   - **Start Command**: `npm start`
   - **Instance Type**: `Free`
5. 点击 **Deploy Web Service**

### 第三步：等待部署完成

- 部署大约需要 1-3 分钟
- 完成后会得到一个公网地址，类似：`https://plane-game.onrender.com`
- 把这个地址发给朋友就能一起玩了！

### 注意事项

- Render 免费版会在 15 分钟无访问后休眠，第一次访问需要等 30 秒左右启动
- 如果需要更稳定的体验，可以升级到 $7/月的方案

---

## 项目结构说明

```
game-app/
├── server/
│   └── index.mjs      # 后端：Socket.io 游戏服务器 + 静态文件服务
├── src/
│   └── App.tsx         # 前端：React 游戏界面
├── dist/               # 构建产物（npm run build 生成）
├── package.json        # 依赖和脚本
├── render.yaml         # Render.com 部署配置
└── vite.config.ts      # Vite 构建配置
```

### 关键命令

| 命令 | 说明 |
|------|------|
| `npm run dev` | 启动前端开发服务器 (localhost:5173) |
| `npm run server` | 启动后端服务器 (localhost:3001) |
| `npm run build` | 构建前端生产版本到 dist/ |
| `npm start` | 启动生产服务（前后端合一，单端口）|

### 本地开发 vs 生产

- **本地开发**：前端 5173 端口 + 后端 3001 端口，分开运行
- **生产部署**：`npm run build` 后 `npm start`，一个端口搞定一切
