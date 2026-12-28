export const schema = "CREATE TABLE IF NOT EXISTS staff_users (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, password_salt TEXT NOT NULL, password_hash TEXT NOT NULL, categories_json TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS staff_sessions (token_hash TEXT PRIMARY KEY, staff_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS staff_sessions_expiry ON staff_sessions (expires_at); CREATE TABLE IF NOT EXISTS login_throttle (username TEXT PRIMARY KEY, attempts INTEGER NOT NULL DEFAULT 0, window_start INTEGER NOT NULL DEFAULT 0, blocked_until INTEGER NOT NULL DEFAULT 0); CREATE TABLE IF NOT EXISTS shipping_lists (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, staff_id TEXT NOT NULL, category TEXT NOT NULL, status TEXT NOT NULL, operator_name TEXT NOT NULL, receiver_name TEXT NOT NULL DEFAULT '', driver_name TEXT NOT NULL DEFAULT '', list_date TEXT NOT NULL DEFAULT '', rows_json TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, finalized_at INTEGER, edit_count INTEGER NOT NULL DEFAULT 0, last_editor_staff_id TEXT NOT NULL); CREATE INDEX IF NOT EXISTS shipping_lists_staff_category_status ON shipping_lists (staff_id, category, status, updated_at); CREATE INDEX IF NOT EXISTS shipping_lists_calendar ON shipping_lists (staff_id, category, status, list_date); CREATE TABLE IF NOT EXISTS shipping_list_audit (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, list_id TEXT NOT NULL, staff_id TEXT NOT NULL, action TEXT NOT NULL, occurred_at INTEGER NOT NULL, snapshot_json TEXT NOT NULL); CREATE INDEX IF NOT EXISTS shipping_audit_list_time ON shipping_list_audit (list_id, occurred_at); CREATE TABLE IF NOT EXISTS shipping_handoff_meta (list_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, handoff_time TEXT NOT NULL); CREATE INDEX IF NOT EXISTS shipping_handoff_user ON shipping_handoff_meta (user_id, list_id); CREATE INDEX IF NOT EXISTS shipping_lists_manager_updates ON shipping_lists (status, updated_at, staff_id); CREATE TABLE IF NOT EXISTS invoice_messages (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, sender_staff_id TEXT NOT NULL, sender_username TEXT NOT NULL, recipient TEXT NOT NULL, message TEXT NOT NULL, created_at INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS invoice_messages_sender_time ON invoice_messages (sender_staff_id, created_at DESC); CREATE INDEX IF NOT EXISTS invoice_messages_recipient_time ON invoice_messages (recipient, created_at DESC); CREATE TABLE IF NOT EXISTS invoice_message_reads (message_id TEXT NOT NULL, recipient TEXT NOT NULL, user_id TEXT NOT NULL, read_at INTEGER NOT NULL, PRIMARY KEY (message_id, recipient)); CREATE INDEX IF NOT EXISTS invoice_message_reads_user ON invoice_message_reads (user_id, read_at DESC);";
const encoder = new TextEncoder();
const hex = (bytes) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (value) => new Uint8Array((value.match(/.{2}/g) || []).map((byte) => parseInt(byte, 16)));
const digest = async (value) => hex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: fromHex(salt), iterations: 100000, hash: "SHA-256" }, key, 256);
  return hex(bits);
}
function constantEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function randomHex(size = 16) { return hex(crypto.getRandomValues(new Uint8Array(size))); }
function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const STAFF = {
  "a.samadi": { displayName: "علی اصغر صمدی", categories: ["شهرستان / باربری‌ها", "ترمینال", "تحویل درب انبار", "ارسال از انبار"] },
  "a.hoseinpour": { displayName: "احمد حسین پور", categories: ["تهران", "کرج", "چاپار", "تیپاکس", "تحویل حضوری", "ارسال از انبار"] },
};
async function readBody(request) { try { return await request.json(); } catch { return null; } }
function safeArray(value) { try { const parsed = JSON.parse(value || '[]'); return Array.isArray(parsed) ? parsed : []; } catch { return []; } }
function safeObject(value) { try { const parsed = JSON.parse(value || '{}'); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}; } catch { return {}; } }
async function publicSession(request, env) {
  const token = request.headers.get("x-app-token");
  if (!token || token.length > 200) return null;
  const tokenHash = await digest(token);
  const row = await env.DB.prepare("SELECT u.id, u.username, u.display_name, u.categories_json FROM staff_sessions s JOIN staff_users u ON u.id = s.staff_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1").bind(tokenHash, Date.now()).first();
  if (!row) return null;
  return { id: row.id, username: row.username, displayName: row.display_name, categories: safeArray(row.categories_json) };
}
function signedPlatformUser(request) {
  const userId = request.headers.get("x-websim-user-id");
  if (!userId || request.headers.get("x-websim-user-is-anonymous") === "true") return null;
  return userId;
}
async function requireAppUser(request, env) {
  const platformUserId = signedPlatformUser(request);
  if (!platformUserId) return null;
  const staff = await publicSession(request, env);
  return staff ? { ...staff, platformUserId } : null;
}
async function requireAdmin(request, env) {
  const user = await requireAppUser(request, env);
  return user?.username === "admin" ? user : null;
}
async function requireRoyalAdmin(request, env) {
  const user = await requireAppUser(request, env);
  return user?.username === "royaljeans" ? user : null;
}
const clean = (value, limit) => String(value ?? "").trim().slice(0, limit);
function cleanRows(value) {
  if (!Array.isArray(value) || value.length > 250) return null;
  return value.map((row) => ({
    code: clean(row?.code, 50), name: clean(row?.name, 120), invoiceCode: clean(row?.invoiceCode, 100), invoice: clean(row?.invoice, 1000),
    address: clean(row?.address, 200), city: clean(row?.city ?? row?.address, 120), region: clean(row?.region, 60), count: clean(row?.count ?? row?.quantity, 20), quantity: clean(row?.quantity ?? row?.count, 20), unit: clean(row?.unit, 20),
    fee: clean(row?.fee ?? row?.cityFee, 30), value: clean(row?.value, 30), packages: clean(row?.packages, 20), bags: clean(row?.bags, 20), shippingFee: clean(row?.shippingFee, 30), freeShipping: row?.freeShipping === true || row?.freeShipping === 1 || String(row?.freeShipping).toLowerCase() === "true", packagingChanged: row?.packagingChanged === true || row?.packagingChanged === 1 || String(row?.packagingChanged).toLowerCase() === "true",
  }));
}
function categoryKey(value) { return String(value || '').normalize('NFKC').replace(/[\u200c\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim(); }
function allowedCategory(user, category) { const categories = Array.isArray(user?.categories) ? user.categories : []; return categories.some((allowed) => categoryKey(allowed) === categoryKey(category)) || (STAFF[user?.username] && categoryKey(category) === categoryKey("ارسال از انبار")); }
function validListDate(value) { if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const date = new Date(value + 'T00:00:00Z'); return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value; }
function validHandoffTime(value) { return /^([01]?[0-9]|2[0-3]):[0-5][0-9]$/.test(String(value || '')); }
function countValue(value) { const digits=String(value??'').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٠-٩]/g,d=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[^0-9]/g,''); return Math.min(100000000,Number(digits)||0); }
function applyPhysicalRates(rows,user,category) { if(String(user?.username||'').toLowerCase()!=='a.hoseinpour'||!['تهران','کرج'].includes(categoryKey(category)))return rows; return rows.map(row=>{let packages=countValue(row.packages),bags=countValue(row.bags);if(packages+bags===0&&countValue(row.count)>0){if(row.unit==='بسته')packages=countValue(row.count);else if(row.unit==='کیسه')bags=countValue(row.count)}const shippingFee=row.freeShipping?0:packages*3000000+bags*4000000;return {...row,packages:String(packages),bags:String(bags),count:String(packages+bags),quantity:String(packages+bags),shippingFee:String(shippingFee),fee:String(shippingFee),cityFee:String(shippingFee)}}); }
function handoffStatement(env,userId,listId,time) { return env.DB.prepare('INSERT INTO shipping_handoff_meta (list_id,user_id,handoff_time) VALUES (?,?,?) ON CONFLICT(list_id) DO UPDATE SET user_id=excluded.user_id,handoff_time=excluded.handoff_time').bind(listId,userId,time); }
function safeList(row) {
  return { id: row.id, category: row.category, status: row.status, operatorName: row.operator_name, receiverName: row.receiver_name, driverName: row.driver_name || '', listDate: row.list_date || '', rows: safeArray(row.rows_json), createdAt: row.created_at, updatedAt: row.updated_at, finalizedAt: row.finalized_at, editCount: row.edit_count };
}
async function auditStatement(env, platformUserId, staffId, listId, action, now, snapshot) {
  return env.DB.prepare("INSERT INTO shipping_list_audit (id, user_id, list_id, staff_id, action, occurred_at, snapshot_json) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(crypto.randomUUID(), platformUserId, listId, staffId, action, now, JSON.stringify(snapshot));
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== "POST" && request.method !== "GET") return json({ error: "Method not allowed" }, 405);
    if (url.pathname === "/api/admin/initialize-users" && request.method === "POST") {
      const userId = request.headers.get("x-websim-user-id");
      const ownerId = request.headers.get("x-websim-project-owner-id");
      const anonymous = request.headers.get("x-websim-user-is-anonymous") === "true";
      const adminSession = await publicSession(request, env);
      if ((!userId || userId !== ownerId || anonymous) && adminSession?.username !== "admin") return json({ error: "Admin access required" }, 403);
      const existing = await env.DB.prepare("SELECT COUNT(*) AS count FROM staff_users WHERE username IN (?, ?)").bind("a.samadi", "a.hoseinpour").first("count");
      if (Number(existing) > 0) return json({ error: "Staff accounts already initialized" }, 409);
      const body = await readBody(request);
      if (!Array.isArray(body?.users) || body.users.length !== 2) return json({ error: "Two initial accounts are required" }, 400);
      const submitted = new Map(body.users.map((item) => [String(item.username || "").trim().toLowerCase(), String(item.password || "")]));
      if (submitted.size !== 2 || !submitted.has("a.samadi") || !submitted.has("a.hoseinpour")) return json({ error: "Initial usernames are invalid" }, 400);
      const now = Date.now(); const statements = [];
      for (const username of Object.keys(STAFF)) {
        const password = submitted.get(username);
        if (password.length < 6 || password.length > 128) return json({ error: "Passwords must contain at least six characters" }, 400);
        const salt = randomHex(16); const hash = await passwordHash(password, salt); const details = STAFF[username];
        statements.push(env.DB.prepare("INSERT INTO staff_users (id, username, display_name, password_salt, password_hash, categories_json, active, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)").bind(crypto.randomUUID(), username, details.displayName, salt, hash, JSON.stringify(details.categories), now));
      }
      await env.DB.batch(statements);
      return json({ ok: true, created: 2 });
    }
    if (url.pathname === "/api/login" && request.method === "POST") {
      const body = await readBody(request);
      const username = String(body?.username || "").trim().toLowerCase().slice(0, 80);
      const password = String(body?.password || "").slice(0, 128);
      if (!username || !password) return json({ error: "نام کاربری یا رمز عبور اشتباه است." }, 400);
      const now = Date.now();
      const throttle = await env.DB.prepare("SELECT attempts, window_start, blocked_until FROM login_throttle WHERE username = ?").bind(username).first();
      if (throttle && Number(throttle.blocked_until) > now) return json({ error: "تلاش‌های ورود زیاد بوده؛ چند دقیقه دیگر دوباره امتحان کنید." }, 429);
      if (username === "royaljeans") {
        const existingRoyalAdmin = await env.DB.prepare("SELECT id FROM staff_users WHERE username = ?").bind("royaljeans").first();
        if (!existingRoyalAdmin) {
          const salt = randomHex(16);
          const hash = await passwordHash("12345678", salt);
          await env.DB.prepare("INSERT OR IGNORE INTO staff_users (id, username, display_name, password_salt, password_hash, categories_json, active, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)").bind(crypto.randomUUID(), "royaljeans", "مدیریت ROYAL JEANS", salt, hash, "[]", now).run();
        }
      }
      if (username === "admin") {
        await env.DB.prepare("INSERT OR IGNORE INTO staff_users (id, username, display_name, password_salt, password_hash, categories_json, active, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)").bind("royal-jeans-admin", "admin", "مدیر سامانه", "88828844243dd7744a88a413110a24dd", "15cb9a2d6328e34440f8071d9b273763a0d09b0ac10e6538c540c57a14d549a9", "[]", now).run();
      }
      const defaults = {
        manager: { id: "royal-jeans-manager", name: "مدیر تحلیل و نظارت", salt: "1234567890abcdef1234567890abcdef", hash: "d7cfa038813f4edb004f32639da7207a07ed3890cdd0839f5a3aad6c39b9cd78", categories: [] },
        "a.samadi": { id: "royal-jeans-a-samadi", name: "علی اصغر صمدی", salt: "abcdef1234567890abcdef1234567890", hash: "f5098204927be766f6f7c5506a314d5b7b38ecb44557932468aa76ceb6b711f5", categories: STAFF["a.samadi"].categories },
        "a.hoseinpour": { id: "royal-jeans-a-hoseinpour", name: "احمد حسین پور", salt: "fedcba0987654321fedcba0987654321", hash: "b6760b3e54959bb46685566ee1703ecd437d05748b829e00e4603ee2dc625405", categories: STAFF["a.hoseinpour"].categories },
        "m.aeini": { id: "royal-jeans-m-aeini", name: "مسئول چاپ و پیگیری فاکتورها", salt: "dd753afe643b5fd8cc2c075d36a448d9", hash: "fd6db53e908d4a6c0995b7545741cee8135ce27a55f313b9d6e3a1f42ba62902", categories: [] },
      };
      const defaultAccount = defaults[username];
      if (defaultAccount) await env.DB.prepare("INSERT OR IGNORE INTO staff_users (id, username, display_name, password_salt, password_hash, categories_json, active, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)").bind(defaultAccount.id, username, defaultAccount.name, defaultAccount.salt, defaultAccount.hash, JSON.stringify(defaultAccount.categories), now).run();
      const account = await env.DB.prepare("SELECT id, username, display_name, password_salt, password_hash, categories_json FROM staff_users WHERE username = ? AND active = 1").bind(username).first();
      const salt = account?.password_salt || "21f531f5e5a744be8222a2c35309ad2b";
      const check = await passwordHash(password, salt);
      if (!account || !constantEqual(check, account.password_hash)) {
        await env.DB.prepare("INSERT INTO login_throttle (username, attempts, window_start, blocked_until) VALUES (?, 1, ?, 0) ON CONFLICT(username) DO UPDATE SET attempts = CASE WHEN login_throttle.window_start < ? THEN 1 ELSE login_throttle.attempts + 1 END, window_start = CASE WHEN login_throttle.window_start < ? THEN ? ELSE login_throttle.window_start END, blocked_until = CASE WHEN login_throttle.window_start < ? THEN 0 WHEN login_throttle.attempts + 1 >= 6 THEN ? ELSE login_throttle.blocked_until END").bind(username, now, now - 300000, now - 300000, now, now - 300000, now + 300000).run();
        return json({ error: "نام کاربری یا رمز عبور اشتباه است." }, 401);
      }
      await env.DB.prepare("DELETE FROM login_throttle WHERE username = ?").bind(username).run();
      const token = randomToken(); const expiresAt = now + 12 * 60 * 60 * 1000;
      await env.DB.prepare("INSERT INTO staff_sessions (token_hash, staff_id, expires_at, created_at) VALUES (?, ?, ?, ?)").bind(await digest(token), account.id, expiresAt, now).run();
      return json({ token, expiresAt, user: { username: account.username, displayName: account.display_name, categories: safeArray(account.categories_json), isAdmin: account.username === "admin", isRoyalAdmin: account.username === "royaljeans" } });
    }
    if (url.pathname === "/api/session" && request.method === "GET") {
      const user = await publicSession(request, env);
      return user ? json({ user: { ...user, isAdmin: user.username === "admin", isRoyalAdmin: user.username === "royaljeans" } }) : json({ error: "Session expired" }, 401);
    }
    if (url.pathname === "/api/royal-admin/change-password" && request.method === "POST") {
      const user = await requireRoyalAdmin(request, env);
      if (!user) return json({ error: "دسترسی حساب مدیریتی لازم است." }, 403);
      const body = await readBody(request);
      const currentPassword = String(body?.currentPassword || "").slice(0, 128);
      const newPassword = String(body?.newPassword || "").slice(0, 128);
      if (newPassword.length < 8) return json({ error: "رمز جدید باید دست‌کم ۸ نویسه باشد." }, 400);
      const account = await env.DB.prepare("SELECT id, password_salt, password_hash FROM staff_users WHERE username = ? AND active = 1").bind("royaljeans").first();
      if (!account || !constantEqual(await passwordHash(currentPassword, account.password_salt), account.password_hash)) return json({ error: "رمز فعلی نادرست است." }, 401);
      if (currentPassword === newPassword) return json({ error: "رمز جدید باید با رمز فعلی متفاوت باشد." }, 400);
      const salt = randomHex(16);
      const hash = await passwordHash(newPassword, salt);
      const updated = await env.DB.prepare("UPDATE staff_users SET password_salt = ?, password_hash = ? WHERE id = ? AND password_hash = ?").bind(salt, hash, account.id, account.password_hash).run();
      if (Number(updated.meta?.changes || 0) !== 1) return json({ error: "رمز هم‌زمان تغییر کرده است؛ دوباره تلاش کنید." }, 409);
      const tokenHash = await digest(request.headers.get("x-app-token") || "");
      await env.DB.prepare("DELETE FROM staff_sessions WHERE staff_id = ? AND token_hash != ?").bind(account.id, tokenHash).run();
      return json({ ok: true });
    }
    if (url.pathname === "/api/admin/data" && request.method === "GET") {
      const admin = await requireAdmin(request, env);
      if (!admin) return json({ error: "دسترسی مدیر لازم است." }, 403);
      const { results: rows } = await env.DB.prepare("SELECT l.id, l.category, l.status, l.operator_name, l.receiver_name, l.driver_name, l.list_date, l.rows_json, l.created_at, l.updated_at, l.finalized_at, l.edit_count, u.username AS creator_username, e.username AS editor_username FROM shipping_lists l JOIN staff_users u ON u.id = l.staff_id LEFT JOIN staff_users e ON e.id = l.last_editor_staff_id ORDER BY l.updated_at DESC LIMIT 5000").all();
      const { results: events } = await env.DB.prepare("SELECT a.id, a.list_id, a.action, a.occurred_at, a.snapshot_json, u.username, u.display_name FROM shipping_list_audit a JOIN staff_users u ON u.id = a.staff_id ORDER BY a.occurred_at DESC LIMIT 100").all();
      const staffCount = await env.DB.prepare("SELECT COUNT(*) AS count FROM staff_users WHERE username IN (?, ?)").bind("a.samadi", "a.hoseinpour").first("count");
      const lists = rows.map((row) => ({ id: row.id, category: row.category, status: row.status, operatorName: row.operator_name, receiverName: row.receiver_name, driverName: row.driver_name || "", listDate: row.list_date || "", rows: safeArray(row.rows_json), createdAt: row.created_at, updatedAt: row.updated_at, finalizedAt: row.finalized_at, editCount: row.edit_count, creatorUsername: row.creator_username, editorUsername: row.editor_username || row.creator_username }));
      const audit = events.map((event) => ({ id: event.id, listId: event.list_id, action: event.action, occurredAt: event.occurred_at, snapshot: safeObject(event.snapshot_json), username: event.username, displayName: event.display_name }));
      return json({ lists, audit, staffConfigured: Number(staffCount?.count || 0) === 2 });
    }
    if (url.pathname === "/api/manager/bi" && request.method === "GET") {
      const manager = await requireAppUser(request, env);
      if (!manager || manager.username !== "royaljeans") return json({ error: "دسترسی پنل Manager لازم است." }, 403);
      const { results } = await env.DB.prepare("SELECT l.id, l.category, l.status, l.list_date, l.rows_json, l.created_at, l.updated_at, l.finalized_at, l.receiver_name, l.driver_name, u.username, u.display_name, h.handoff_time FROM shipping_lists l JOIN staff_users u ON u.id = l.staff_id LEFT JOIN shipping_handoff_meta h ON h.list_id = l.id AND h.user_id = l.user_id WHERE l.status IN ('final','draft') AND u.username IN (?, ?) ORDER BY l.updated_at DESC LIMIT 2500").bind("a.samadi", "a.hoseinpour").all();
      const lists = results.map((row) => {
        let entries = []; try { entries = JSON.parse(row.rows_json || "[]"); } catch {} if (!Array.isArray(entries)) entries = []; let valueTotal = 0, feeTotal = 0, freeCount = 0, bags = 0, packages = 0, packagingChanges = 0, invoiceCount = 0;
        for (const item of entries) {
          valueTotal += countValue(item.value); feeTotal += countValue(item.shippingFee || item.fee || item.cityFee);
          if (item.freeShipping) freeCount++;
          bags += countValue(item.bags); packages += countValue(item.packages);
          if (item.packagingChanged) packagingChanges++;
          invoiceCount += String(item.invoice || "").split(/[+،,]/).filter((part) => part.trim()).length;
        }
        const createdAt = Number(row.created_at) || 0, finalizedAt = Number(row.finalized_at) || 0;
        return { id: row.id, username: row.username, displayName: row.display_name, category: row.category, status: row.status, listDate: row.list_date || "", createdAt, updatedAt: Number(row.updated_at) || 0, finalizedAt, handoffTime: row.handoff_time || "", rowCount: entries.length, invoiceCount, valueTotal, feeTotal, freeCount, bags, packages, packagingChanges, cycleSeconds: finalizedAt && createdAt ? Math.max(0, Math.round((finalizedAt - createdAt) / 1000)) : 0 };
      });
      return json({ generatedAt: Date.now(), lists });
    }
    if (url.pathname === "/api/manager/shipping-lists" && request.method === "GET") {
      const manager = await requireAppUser(request, env);
      if (!manager || manager.username !== "manager") return json({ error: "دسترسی حساب Manager لازم است." }, 403);
      const offsetValue = url.searchParams.get("offset") || "0";
      if (!/^\d+$/.test(offsetValue) || Number(offsetValue) > 100000) return json({ error: "شماره صفحه معتبر نیست." }, 400);
      const offset = Number(offsetValue);
      const { results } = await env.DB.prepare("SELECT l.id, l.category, l.status, l.operator_name, l.receiver_name, l.driver_name, l.list_date, l.rows_json, l.created_at, l.updated_at, l.finalized_at, u.username, u.display_name FROM shipping_lists l JOIN staff_users u ON u.id = l.staff_id WHERE l.status IN ('final','draft') AND u.username IN (?, ?) ORDER BY l.updated_at DESC LIMIT 500 OFFSET ?").bind("a.samadi", "a.hoseinpour", offset).all();
      const lists = results.map((row) => ({ id: row.id, username: row.username, displayName: row.display_name, category: row.category, status: row.status, operatorName: row.operator_name, receiverName: row.receiver_name, driverName: row.driver_name || "", listDate: row.list_date || "", rows: safeArray(row.rows_json), createdAt: row.created_at, updatedAt: row.updated_at, finalizedAt: row.finalized_at }));
      return json({ lists, hasMore: results.length === 500 });
    }
    if (url.pathname === "/api/manager/reports" && request.method === "GET") {
      const manager = await requireAppUser(request, env);
      if (!manager || manager.username !== "royaljeans") return json({ error: "دسترسی پنل Manager لازم است." }, 403);
      const sinceValue = url.searchParams.get("since");
      const incremental = sinceValue !== null && /^\d+$/.test(sinceValue);
      if (sinceValue !== null && !incremental) return json({ error: "بازه همگام‌سازی معتبر نیست." }, 400);
      const offsetValue = url.searchParams.get("offset") || "0";
      if (!/^\d+$/.test(offsetValue) || Number(offsetValue) > 100000) return json({ error: "شماره صفحه معتبر نیست." }, 400);
      const offset = Number(offsetValue);
      const sql = incremental
        ? "SELECT l.id, l.category, l.list_date, l.rows_json, l.updated_at, u.username, u.display_name FROM shipping_lists l JOIN staff_users u ON u.id = l.staff_id WHERE l.status = 'final' AND l.updated_at >= ? AND u.username IN (?, ?) ORDER BY l.updated_at ASC LIMIT 500 OFFSET ?"
        : "SELECT l.id, l.category, l.list_date, l.rows_json, l.updated_at, u.username, u.display_name FROM shipping_lists l JOIN staff_users u ON u.id = l.staff_id WHERE l.status = 'final' AND u.username IN (?, ?) ORDER BY l.updated_at DESC LIMIT 500 OFFSET ?";
      const statement = incremental ? env.DB.prepare(sql).bind(Number(sinceValue), "a.samadi", "a.hoseinpour", offset) : env.DB.prepare(sql).bind("a.samadi", "a.hoseinpour", offset);
      const { results } = await statement.all();
      const lists = results.map((row) => ({ id: row.id, category: row.category, date: row.list_date, rows: safeArray(row.rows_json), updatedAt: row.updated_at, username: row.username, displayName: row.display_name }));
      return json({ lists, hasMore: results.length === 500 });
    }
    if (url.pathname === "/api/invoice-messages" && request.method === "GET") {
      const user = await requireAppUser(request, env);
      if (!user) return json({ error: "برای مشاهده پیام‌ها وارد حساب شوید." }, 401);
      const box = url.searchParams.get("box") || "inbox";
      if (box === "sent") {
        if (user.username !== "m.aeini") return json({ error: "دسترسی مشاهده پیام‌های ارسالی ندارید." }, 403);
        const { results } = await env.DB.prepare("SELECT id, recipient, message, created_at FROM invoice_messages WHERE sender_staff_id = ? ORDER BY created_at DESC LIMIT 100").bind(user.id).all();
        return json({ messages: results.map(row => ({ id: row.id, recipient: row.recipient, message: row.message, createdAt: row.created_at })) });
      }
      if (box !== "inbox" || !["a.samadi", "a.hoseinpour"].includes(user.username)) return json({ error: "دسترسی مشاهده پیام‌ها ندارید." }, 403);
      const { results } = await env.DB.prepare("SELECT m.id, m.sender_username, m.message, m.created_at, r.read_at FROM invoice_messages m LEFT JOIN invoice_message_reads r ON r.message_id = m.id AND r.recipient = ? WHERE (m.recipient = ? OR m.recipient = 'both') ORDER BY m.created_at DESC LIMIT 100").bind(user.username, user.username).all();
      const unreadCount = await env.DB.prepare("SELECT COUNT(*) AS count FROM invoice_messages m LEFT JOIN invoice_message_reads r ON r.message_id = m.id AND r.recipient = ? WHERE (m.recipient = ? OR m.recipient = 'both') AND r.message_id IS NULL").bind(user.username, user.username).first("count");
      return json({ messages: results.map(row => ({ id: row.id, senderUsername: row.sender_username, message: row.message, createdAt: row.created_at, readAt: row.read_at === null ? null : Number(row.read_at) })), unreadCount: Number(unreadCount || 0) });
    }
    if (url.pathname === "/api/invoice-messages/read" && request.method === "POST") {
      const user = await requireAppUser(request, env);
      if (!user) return json({ error: "برای ثبت وضعیت پیام وارد حساب شوید." }, 401);
      if (!["a.samadi", "a.hoseinpour"].includes(user.username)) return json({ error: "دسترسی ثبت وضعیت پیام ندارید." }, 403);
      const body = await readBody(request);
      const id = clean(body?.id, 80);
      const message = await env.DB.prepare("SELECT id FROM invoice_messages WHERE id = ? AND (recipient = ? OR recipient = 'both')").bind(id, user.username).first();
      if (!message) return json({ error: "پیام برای این حساب پیدا نشد." }, 404);
      const readAt = Date.now();
      await env.DB.prepare("INSERT OR IGNORE INTO invoice_message_reads (message_id, recipient, user_id, read_at) VALUES (?, ?, ?, ?)").bind(id, user.username, user.platformUserId, readAt).run();
      return json({ ok: true });
    }
    if (url.pathname === "/api/invoice-messages" && request.method === "POST") {
      const user = await requireAppUser(request, env);
      if (!user || user.username !== "m.aeini") return json({ error: "فقط مسئول چاپ فاکتورها می‌تواند پیام ارسال کند." }, 403);
      const body = await readBody(request);
      const recipient = String(body?.recipient || "");
      const message = clean(body?.message, 2000);
      if (!["a.samadi", "a.hoseinpour", "both"].includes(recipient)) return json({ error: "گیرنده معتبر نیست." }, 400);
      if (!message) return json({ error: "متن پیام را وارد کنید." }, 400);
      const id = crypto.randomUUID(), createdAt = Date.now();
      await env.DB.prepare("INSERT INTO invoice_messages (id, user_id, sender_staff_id, sender_username, recipient, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(id, user.platformUserId, user.id, user.username, recipient, message, createdAt).run();
      return json({ ok: true, message: { id, recipient, message, createdAt } });
    }
    if (url.pathname === "/api/logout" && request.method === "POST") {
      const token = request.headers.get("x-app-token");
      if (token) await env.DB.prepare("DELETE FROM staff_sessions WHERE token_hash = ?").bind(await digest(token)).run();
      return json({ ok: true });
    }
    if (url.pathname === "/api/lists/range" && request.method === "GET") {
      const user = await requireAppUser(request, env);
      if (!user) return json({ error: "برای مشاهده لیست‌ها، ورود به حساب سامانه لازم است." }, 401);
      const category = clean(url.searchParams.get("category"), 100);
      const from = clean(url.searchParams.get("from"), 10);
      const to = clean(url.searchParams.get("to"), 10);
      if (!allowedCategory(user, category)) return json({ error: "دسترسی به این نوع ارسال ندارید." }, 403);
      if (!validListDate(from) || !validListDate(to) || from >= to) return json({ error: "بازه تاریخ معتبر نیست." }, 400);
      const { results } = await env.DB.prepare("SELECT id, category, status, operator_name, driver_name, receiver_name, rows_json, list_date, created_at, finalized_at FROM shipping_lists WHERE staff_id = ? AND category = ? AND status = 'final' AND list_date >= ? AND list_date < ? ORDER BY list_date ASC, finalized_at ASC LIMIT 500").bind(user.id, category, from, to).all();
      const lists = results.map((row) => ({ id: row.id, category: row.category, operatorName: row.operator_name, driverName: row.driver_name || '', receiverName: row.receiver_name, listDate: row.list_date, createdAt: row.created_at, finalizedAt: row.finalized_at, rowCount: safeArray(row.rows_json).length }));
      return json({ lists });
    }
    if (url.pathname === "/api/lists/sync" && request.method === "POST") {
      const user = await requireAppUser(request, env);
      if (!user || !["a.samadi", "a.hoseinpour"].includes(user.username)) return json({ error: "دسترسی ثبت لیست لازم است." }, 403);
      const body = await readBody(request);
      if (!Array.isArray(body?.lists) || body.lists.length > 40) return json({ error: "حداکثر ۴۰ لیست در هر همگام‌سازی مجاز است." }, 400);
      const now = Date.now(); const statements = [];
      for (const item of body.lists) {
        const category = clean(item?.category, 100); const listDate = clean(item?.listDate, 10); let rows = cleanRows(item?.rows);
        if (!allowedCategory(user, category)) return json({ error: "دسترسی به این نوع ارسال ندارید." }, 403);
        if (!validListDate(listDate) || !rows || rows.length === 0) return json({ error: "اطلاعات لیست نهایی معتبر نیست." }, 400);
        rows = applyPhysicalRates(rows, user, category);
        const id = clean(item?.id, 80) || crypto.randomUUID();
        const receiver = clean(item?.receiverName, 120); const driver = clean(item?.driverName, 120); const handoffTime = clean(item?.handoffTime, 5);
        if (handoffTime && !validHandoffTime(handoffTime)) return json({ error: "ساعت تحویل معتبر نیست." }, 400);
        const existing = await env.DB.prepare("SELECT staff_id, category FROM shipping_lists WHERE id = ?").bind(id).first();
        if (existing && (existing.staff_id !== user.id || categoryKey(existing.category) !== categoryKey(category))) return json({ error: "شناسهٔ لیست با کاربر یا روش ارسال همخوانی ندارد." }, 409);
        const snapshot = { category, rowCount: rows.length, receiverName: receiver, driverName: driver, handoffTime, listDate };
        const audit = await auditStatement(env, user.platformUserId, user.id, id, existing ? "final_updated" : "final_synced", now, snapshot);
        statements.push(env.DB.prepare("INSERT INTO shipping_lists (id, user_id, staff_id, category, status, operator_name, receiver_name, driver_name, list_date, rows_json, created_at, updated_at, finalized_at, edit_count, last_editor_staff_id) VALUES (?, ?, ?, ?, 'final', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?) ON CONFLICT(id) DO UPDATE SET status = 'final', operator_name = excluded.operator_name, receiver_name = excluded.receiver_name, driver_name = excluded.driver_name, list_date = excluded.list_date, rows_json = excluded.rows_json, updated_at = excluded.updated_at, finalized_at = excluded.finalized_at, edit_count = shipping_lists.edit_count + 1, last_editor_staff_id = excluded.last_editor_staff_id WHERE shipping_lists.staff_id = excluded.staff_id AND shipping_lists.category = excluded.category")
          .bind(id, user.platformUserId, user.id, category, user.displayName, receiver, driver, listDate, JSON.stringify(rows), existing ? now : now, now, now, user.id), audit);
        if (handoffTime) statements.push(handoffStatement(env, user.platformUserId, id, handoffTime));
      }
      if (statements.length) await env.DB.batch(statements);
      return json({ ok: true, synced: body.lists.length, updatedAt: now });
    }
    if (url.pathname === "/api/list/draft" && request.method === "GET") {
      const user = await requireAppUser(request, env);
      if (!user) return json({ error: "برای ذخیره و مشاهده، ورود به حساب سامانه لازم است." }, 401);
      const category = clean(url.searchParams.get("category"), 100);
      if (!allowedCategory(user, category)) return json({ error: "دسترسی به این نوع ارسال ندارید." }, 403);
      const row = await env.DB.prepare("SELECT * FROM shipping_lists WHERE staff_id = ? AND category = ? AND status = 'draft' ORDER BY updated_at DESC LIMIT 1").bind(user.id, category).first();
      const handoff = row ? await env.DB.prepare("SELECT handoff_time FROM shipping_handoff_meta WHERE list_id = ? AND user_id = ?").bind(row.id, user.platformUserId).first() : null;
      return json({ draft: row ? { ...safeList(row), handoffTime: handoff?.handoff_time || "" } : null });
    }
    if (url.pathname === "/api/list/draft" && request.method === "POST") {
      const user = await requireAppUser(request, env);
      if (!user) return json({ error: "برای ذخیره، ورود به حساب سامانه لازم است." }, 401);
      const body = await readBody(request); const category = clean(body?.category, 100); let rows = cleanRows(body?.rows);
      if (!allowedCategory(user, category)) return json({ error: "دسترسی به این نوع ارسال ندارید." }, 403);
      if (!rows) return json({ error: "اطلاعات ردیف‌ها معتبر نیست." }, 400);
      rows = applyPhysicalRates(rows, user, category);
      const receiver = clean(body?.receiverName, 120); const driver = clean(body?.driverName, 120); const handoffTime = clean(body?.handoffTime, 5); const listDate = clean(body?.listDate, 10);
      if (handoffTime && !validHandoffTime(handoffTime)) return json({ error: 'ساعت تحویل معتبر نیست.' }, 400);
      if (!validListDate(listDate)) return json({ error: 'تاریخ لیست معتبر نیست.' }, 400);
      const now = Date.now();
      let existing = null;
      if (body?.id) existing = await env.DB.prepare("SELECT * FROM shipping_lists WHERE id = ? AND staff_id = ? AND category = ? AND status = 'draft'").bind(clean(body.id, 80), user.id, category).first();
      if (!existing) existing = await env.DB.prepare("SELECT * FROM shipping_lists WHERE staff_id = ? AND category = ? AND status = 'draft' ORDER BY updated_at DESC LIMIT 1").bind(user.id, category).first();
      const id = existing?.id || crypto.randomUUID();
      const snapshot = { category, rowCount: rows.length, receiverName: receiver, driverName: driver, handoffTime, listDate };
      const audit = await auditStatement(env, user.platformUserId, user.id, id, "draft_saved", now, snapshot);
      if (existing) {
        await env.DB.batch([
          env.DB.prepare("UPDATE shipping_lists SET receiver_name = ?, driver_name = ?, list_date = ?, rows_json = ?, updated_at = ?, edit_count = edit_count + 1, last_editor_staff_id = ? WHERE id = ? AND status = 'draft'").bind(receiver, driver, listDate, JSON.stringify(rows), now, user.id, id), audit,
          ...(handoffTime ? [handoffStatement(env, user.platformUserId, id, handoffTime)] : []),
        ]);
      } else {
        await env.DB.batch([
          env.DB.prepare("INSERT INTO shipping_lists (id, user_id, staff_id, category, status, operator_name, receiver_name, driver_name, list_date, rows_json, created_at, updated_at, edit_count, last_editor_staff_id) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, 0, ?)").bind(id, user.platformUserId, user.id, category, user.displayName, receiver, driver, listDate, JSON.stringify(rows), now, now, user.id), audit,
          ...(handoffTime ? [handoffStatement(env, user.platformUserId, id, handoffTime)] : []),
        ]);
      }
      return json({ ok: true, id, updatedAt: now, rowCount: rows.length });
    }
    if (url.pathname === "/api/list/finalize" && request.method === "POST") {
      const user = await requireAppUser(request, env);
      if (!user) return json({ error: "برای ثبت نهایی، ورود به حساب سامانه لازم است." }, 401);
      const body = await readBody(request); const category = clean(body?.category, 100); let rows = cleanRows(body?.rows);
      if (!allowedCategory(user, category)) return json({ error: "دسترسی به این نوع ارسال ندارید." }, 403);
      if (!rows || rows.length === 0) return json({ error: "برای ثبت نهایی، دست‌کم یک ردیف وارد کنید." }, 400);
      rows = applyPhysicalRates(rows, user, category);
      const receiver = clean(body?.receiverName, 120); const driver = clean(body?.driverName, 120); const handoffTime = clean(body?.handoffTime, 5); const listDate = clean(body?.listDate, 10);
      if (!driver || !validHandoffTime(handoffTime)) return json({ error: 'نام راننده و ساعت تحویل را وارد کنید.' }, 400);
      if (!validListDate(listDate)) return json({ error: 'تاریخ لیست معتبر نیست.' }, 400);
      const now = Date.now();
      let existing = null;
      if (body?.id) existing = await env.DB.prepare("SELECT * FROM shipping_lists WHERE id = ? AND staff_id = ? AND category = ? AND status = 'draft'").bind(clean(body.id, 80), user.id, category).first();
      if (!existing) existing = await env.DB.prepare("SELECT * FROM shipping_lists WHERE staff_id = ? AND category = ? AND status = 'draft' ORDER BY updated_at DESC LIMIT 1").bind(user.id, category).first();
      const id = existing?.id || crypto.randomUUID();
      const snapshot = { category, rowCount: rows.length, receiverName: receiver, driverName: driver, handoffTime, listDate };
      const audit = await auditStatement(env, user.platformUserId, user.id, id, existing ? "finalized" : "created_final", now, snapshot);
      if (existing) {
        await env.DB.batch([
          env.DB.prepare("UPDATE shipping_lists SET status = 'final', receiver_name = ?, driver_name = ?, list_date = ?, rows_json = ?, updated_at = ?, finalized_at = ?, edit_count = edit_count + 1, last_editor_staff_id = ? WHERE id = ? AND status = 'draft'").bind(receiver, driver, listDate, JSON.stringify(rows), now, now, user.id, id), audit, handoffStatement(env, user.platformUserId, id, handoffTime),
        ]);
      } else {
        await env.DB.batch([
          env.DB.prepare("INSERT INTO shipping_lists (id, user_id, staff_id, category, status, operator_name, receiver_name, driver_name, list_date, rows_json, created_at, updated_at, finalized_at, edit_count, last_editor_staff_id) VALUES (?, ?, ?, ?, 'final', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)").bind(id, user.platformUserId, user.id, category, user.displayName, receiver, driver, listDate, JSON.stringify(rows), now, now, now, user.id), audit, handoffStatement(env, user.platformUserId, id, handoffTime),
        ]);
      }
      return json({ ok: true, id });
    }
    if (url.pathname === "/api/list/print" && request.method === "GET") {
      const user = await requireAppUser(request, env);
      if (!user) return json({ error: "برای مشاهده فرم چاپی، ورود به حساب سامانه لازم است." }, 401);
      const id = clean(url.searchParams.get("id"), 80);
      const row = await env.DB.prepare("SELECT * FROM shipping_lists WHERE id = ? AND staff_id = ? AND status = 'final'").bind(id, user.id).first();
      if (!row || !allowedCategory(user, row.category)) return json({ error: "فرم چاپی پیدا نشد." }, 404);
      const handoff = await env.DB.prepare("SELECT handoff_time FROM shipping_handoff_meta WHERE list_id = ? AND user_id = ?").bind(row.id, user.platformUserId).first();
      return json({ list: { ...safeList(row), username: user.username, handoffTime: handoff?.handoff_time || "" } });
    }
    return json({ error: "Not found" }, 404);
  },
};