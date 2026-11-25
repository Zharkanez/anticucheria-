FROM node:20-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV TZ=America/Lima
ENV PORT=5173

# Copiar archivos de dependencias
COPY package.json package-lock.json* ./

# Instalar solo dependencias de producción
RUN npm ci --omit=dev

# Copiar código fuente
COPY . .

# No correr como root dentro del contenedor
USER node

# Exponer el puerto de la aplicación
EXPOSE 5173

# Comando de arranque
CMD ["node", "server.mjs"]
