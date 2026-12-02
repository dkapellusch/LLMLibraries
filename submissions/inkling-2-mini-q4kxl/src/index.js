#!/usr/bin/env node
// The Athenaeum — server entry point.
import { openDatabase } from './db.js';
import { createServer } from './app.js';

const dbPath = process.env.ATHENAEUM_DB || 'data/catalog.db';
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';

const db = openDatabase(dbPath);
const { server } = createServer({ db });

server.listen(port, host, () => {
  const url = `http://${host}:${port}`;
  console.log(`The Athenaeum — ${url}`);
  console.log(`Database: ${dbPath}`);
});

function shutdown(signal) {
  console.log(`\n${signal} received — shutting down.`);
  server.close(() => {
    try { db.close(); } catch { /* already closed */ }
    process.exit(0);
  });
  // Hard stop if connections linger.
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
