import express from 'express';
import initSqlJs from 'sql.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import workerHandler from './server.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'database.sqlite');

const SQL = await initSqlJs();
let db;

if (fs.existsSync(DB_FILE)) {
  const filebuffer = fs.readFileSync(DB_FILE);
  db = new SQL.Database(filebuffer);
} else {
  db = new SQL.Database();
  if (workerHandler.schema) {
    try {
      db.run(workerHandler.schema);
      fs.writeFileSync(DB_FILE, Buffer.from(db.export()));
    } catch (e) {
      console.error('Schema init error:', e.message);
    }
  }
}

function saveDb() {
  try {
    fs.writeFileSync(DB_FILE, Buffer.from(db.export()));
  } catch (e) {
    console.error('Save DB error:', e.message);
  }
}

class D1PreparedStatement {
  constructor(database, query, bindings = []) {
    this.database = database;
    this.query = query;
    this.bindings = bindings;
  }
  bind(...args) {
    const flatArgs = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
    return new D1PreparedStatement(this.database, this.query, flatArgs);
  }
  async first(col) {
    try {
      const stmt = this.database.prepare(this.query);
      if (this.bindings && this.bindings.length) {
        stmt.bind(this.bindings);
      }
      if (stmt.step()) {
        const row = stmt.getAsObject();
        stmt.free();
        return col ? row[col] : row;
      }
      stmt.free();
    } catch (e) {
      console.error('SQL first error:', e.message, 'Query:', this.query);
    }
    return null;
  }
  async all() {
    const results = [];
    try {
      const stmt = this.database.prepare(this.query);
      if (this.bindings && this.bindings.length) {
        stmt.bind(this.bindings);
      }
      while (stmt.step()) {
        results.push(stmt.getAsObject());
      }
      stmt.free();
    } catch (e) {
      console.error('SQL all error:', e.message, 'Query:', this.query);
    }
    return { results, success: true };
  }
  async run() {
    try {
      this.database.run(this.query, this.bindings);
      saveDb();
    } catch (e) {
      console.error('SQL run error:', e.message, 'Query:', this.query);
      throw e;
    }
    return { success: true, meta: { changes: 1 } };
  }
}

const env = {
  DB: {
    prepare(query) {
      return new D1PreparedStatement(db, query);
    },
    async batch(statements) {
      const results = [];
      for (const s of statements) {
        const res = db.run(s.query, s.bindings || []);
        results.push({ success: true, meta: { changes: res ? 1 : 0 } });
      }
      saveDb();
      return results;
    }
  }
};

app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true, limit: '20mb' }));
app.use(express.static(__dirname));

app.all('/api/*', async (req, res) => {
  try {
    const fullUrl = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
    const headers = new Headers();

    for (const [key, value] of Object.entries(req.headers)) {
      if (value) {
        const valStr = Array.isArray(value) ? value.join(', ') : value;
        headers.set(key, valStr);
        // اگر توکن با پیشوند کلاینت ارسال شده باشد، به عنوان x-app-token نیز ست می‌شود
        if (key.toLowerCase().startsWith('x-app-secret-')) {
          headers.set('x-app-token', valStr);
        }
      }
    }

    const init = {
      method: req.method,
      headers: headers
    };

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      init.body = JSON.stringify(req.body);
      headers.set('content-type', 'application/json');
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
    console.error('API bridge error:', e);
  }
  res.status(500).json({ error: 'Internal Bridge Error' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Node Bridge Server ready on port ${PORT}`);
});
