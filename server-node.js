import express from 'express';
import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import workerHandler, { schema } from './server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// ۱. ساخت دیتابیس محلی سبک SQLite
const sqlite = new Database('./database.sqlite');
sqlite.pragma('journal_mode = WAL');

// اجرای ساخت جدول‌های دیتابیس
if (schema) {
  try {
    sqlite.exec(schema);
  } catch (err) {
    console.error('Schema init:', err.message);
  }
}

// ۲. شبیه‌ساز کامل D1 برای اجرای بدون تغییر کدهای پروژه شما
class D1PreparedStatement {
  constructor(db, query, bindings = []) {
    this.db = db;
    this.query = query;
    this.bindings = bindings;
  }
  bind(...args) {
    return new D1PreparedStatement(this.db, this.query, args);
  }
  async first(col) {
    const stmt = this.db.prepare(this.query);
    const row = stmt.get(...this.bindings);
    if (!row) return null;
    return col ? row[col] : row;
  }
  async all() {
    const stmt = this.db.prepare(this.query);
    const results = stmt.all(...this.bindings);
    return { results, success: true };
  }
  async run() {
    const stmt = this.db.prepare(this.query);
    const info = stmt.run(...this.bindings);
    return { success: true, meta: { changes: info.changes } };
  }
}

const env = {
  DB: {
    prepare(query) {
      return new D1PreparedStatement(sqlite, query);
    },
    async batch(statements) {
      const results = [];
      const trx = sqlite.transaction((stmts) => {
        for (const s of stmts) {
          const stmt = sqlite.prepare(s.query);
          results.push(stmt.run(...(s.bindings || [])));
        }
      });
      trx(statements);
      return results;
    }
  }
};

// ۳. سرو فایل‌های استاتیک پروژه
app.use(express.static(__dirname));
app.use(express.raw({ type: '*/*', limit: '20mb' }));

// ۴. اتصال درخواست‌ها به موتور پردازش server.js
app.all('*', async (req, res) => {
  try {
    const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
    }

    const init = {
      method: req.method,
      headers: headers
    };

    if (req.method !== 'GET' && req.method !== 'HEAD' && req.body) {
      init.body = req.body;
    }

    const webReq = new Request(fullUrl, init);
    const webRes = await workerHandler.fetch(webReq, env);

    if (webRes) {
      res.status(webRes.status);
      webRes.headers.forEach((val, key) => res.setHeader(key, val));
      const buffer = Buffer.from(await webRes.arrayBuffer());
      return res.send(buffer);
    }
  } catch (e) {
    console.error(e);
  }

  // در صورت نبودن API، فایل index.html باز شود
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Application is ready on port ${PORT}`);
});
