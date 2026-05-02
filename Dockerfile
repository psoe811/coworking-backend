# Basis-Image: Node.js 20 LTS auf Alpine Linux (minimale Größe)
FROM node:20-alpine

# Arbeitsverzeichnis im Container
WORKDIR /app

# Zuerst nur package*.json kopieren — Docker cached diesen Layer separat.
# npm install wird nur wiederholt wenn sich package.json ändert, nicht bei jedem Code-Edit.
COPY package*.json ./
RUN npm install

# Restlichen Quellcode kopieren (nach npm install für besseres Layer-Caching)
COPY . .

# Port dokumentieren (wird von docker-compose gemappt)
EXPOSE 3000

# Startet den Server mit Hot-Reload via ts-node-dev
CMD ["npm", "run", "dev"]
