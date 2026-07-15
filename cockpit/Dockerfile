FROM node:20-bookworm-slim

WORKDIR /app

# 先只拷依赖描述，利用层缓存
COPY package.json package-lock.json* ./

# 安装依赖（容器内 node_modules，避免宿主 Windows 平台不匹配）
RUN npm ci

# 拷源码（运行时 src/server 等会被 compose 卷覆盖以支持热更新，此处仅为镜像兜底）
COPY . .

EXPOSE 5174

# Vite dev：--host 让容器外可访问；compose 会挂载 src 实现 HMR
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--port", "5174"]
