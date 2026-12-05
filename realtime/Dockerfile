# Realtime co-editing server (ADR 0003 increment 3). Build from the repo root:
#   docker build -f realtime/Dockerfile -t vyris-realtime .
FROM node:20-slim
WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
# Keep only what the server needs (not Next.js, React, Prisma...). Versions come from package.json.
RUN node -e "const p=require('./package.json');const keep=['@hocuspocus/server','@hocuspocus/extension-database','@hocuspocus/extension-logger','@hocuspocus/transformer','@tiptap/starter-kit','@tiptap/extension-link','@tiptap/pm','yjs','y-prosemirror','pg','tsx'];const all={...p.dependencies,...p.devDependencies};p.dependencies=Object.fromEntries(keep.map(k=>[k,all[k]]));delete p.devDependencies;delete p.scripts;require('fs').writeFileSync('package.json',JSON.stringify(p))" \
 && rm -f package-lock.json \
 && npm install --omit=dev --ignore-scripts --no-audit --no-fund

COPY realtime ./realtime
COPY src/lib/realtime-token.ts ./src/lib/realtime-token.ts

EXPOSE 1234
CMD ["npx", "tsx", "realtime/server.ts"]
