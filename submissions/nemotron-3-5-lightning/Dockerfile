FROM node:18-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm install

COPY . .

# Build the SvelteKit application
RUN npx sv build

FROM node:18-alpine AS runtime

WORKDIR /app

COPY --from=builder /app/.svelteKit/app ./public
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules

EXPOSE 5173

CMD ["node", "-e", "
const { createApp } = require('./node_modules/@sveltejs/kit/');
const app = createApp();
app.listen(5173, () => {
  console.log('Server running on http://localhost:5173');
});
""]
