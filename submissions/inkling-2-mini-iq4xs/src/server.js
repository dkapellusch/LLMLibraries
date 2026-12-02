const http = require('node:http');
const { createApp } = require('./app');
const { openDb } = require('./db');

const port = Number(process.env.PORT || 3210);
const host = process.env.HOST || '127.0.0.1';

function main() {
  const db = openDb();
  const handler = createApp(db);
  const server = http.createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch((err) => {
      console.error(err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<h1>Server error</h1>');
      }
    });
  });
  server.listen(port, host, () => {
    console.log(`The Athenaeum is running at http://${host}:${port}`);
  });
  const shutdown = () => { server.close(() => process.exit(0)); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (require.main === module) main();
