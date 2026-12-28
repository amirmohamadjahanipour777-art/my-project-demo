import express from 'express';
import initSqlJs from 'sql.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import workerHandler, { schema } from './server.js';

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
  if (schema) {
    try {
      db.run(schema);
      const data = db.export();
      fs.writeFileSync(DB_FILE, Buffer.from(data));
    } catch (e) {
      console.error('Schema init error:', e.message);
    }
  }
}

function saveDb() {
  try {
    const data = db.export();
    fs.writeFileSync(DB_FILE, Buffer.from(data));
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
    return new D1PreparedStatement(this.database, this.query, args);
  }
  async first(col) {
    const stmt = this.database.prepare(this.query);
    stmt.bind(this.bindings);
    if (stmt.step()) {
      const row = stmt.getAsObject();
      stmt.free();
      return col ? row[col] : row;
    }
    stmt.free();
    return null;
  }
  async all() {
    const results = [];
    const stmt = this.database.prepare(this.query);
    stmt.bind(this.bindings);
    while (stmt.step()) {
      results.push(stmt.getAsObject());
    }
    stmt.free();
    return { results, success: true };
  }
  async run() {
    this.database.run(this.query, this.bindings);
    saveDb();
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
        db.run(s.query, s.bindings || []);
        results.push({ success: true });
      }
      saveDb();
      return results;
    }
  }
};

app.use(express.static(__dirname));
app.use(express.raw({ type: '*/*', limit: '20mb' }));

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
    console.error('Request error:', e);
  }

  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Ready on port ${PORT}`);
});
