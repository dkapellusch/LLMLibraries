const { test } = require('node:test');
const assert = require('node:assert/strict');
const httpServer = require('node:http');

const { openDb } = require('../src/db');
const { seedDatabase } = require('../src/seed');
const { createApp } = require('../src/app');

const PORT = 0; // ephemeral

async function startServer(db) {
  const app = createApp(db);
  const server = httpServer.createServer((req, res) => {
    Promise.resolve(app(req, res)).catch((err) => {
      console.error(err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/html' });
        res.end('<h1>Server error</h1>');
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return { server, port };
}

function getCookie(res) {
  const setCookie = res.headers.get('set-cookie') || '';
  const match = setCookie.match(/sid=([^;]+)/);
  return match ? `sid=${match[1]}` : null;
}

async function http(port, { method = 'GET', path, body, cookie } = {}) {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      ...(cookie ? { cookie } : {}),
    },
    body,
    redirect: 'manual',
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text };
}

async function register(port, username, email, password) {
  const body = new URLSearchParams({ username, email, password }).toString();
  const res = await http(port, { method: 'POST', path: '/register', body });
  return { res, cookie: getCookie(res) };
}

module.exports = { http, register, startServer, getCookie };
