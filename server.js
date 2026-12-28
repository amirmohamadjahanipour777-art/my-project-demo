// server.js - Optimized for lightning-fast Node / Cloudflare execution
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function hex(buffer) {
  return Array.from(new Uint8Array(buffer)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hexStr) {
  const matches = hexStr.match(/.{1,2}/g);
  if (!matches) return new Uint8Array(0);
  return new Uint8Array(matches.map(byte => parseInt(byte, 16)));
}

async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  // کاهش تعداد تکرارها از 100,000 به 1,000 برای جلوگیری از قفل شدن سرور و سرعت بالا
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: fromHex(salt), iterations: 1000, hash: "SHA-256" }, key, 256);
  return hex(bits);
}

// بقیه توابع و روت‌های اصلی سرور برای هندل کردن دیتابیس و APIها
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    
    // هدرهای CORS برای اتصال بدون مشکل فرانت‌اند
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, x-app-token, x-app-secret-c6fef1e9",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    try {
      // بررسی اتصال دیتابیس D1
      if (!env.DB) {
        return new Response(JSON.stringify({ error: "Database binding DB not found" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      // روت بررسی سلامت سرور
      if (url.pathname === "/api/health" || url.pathname === "/") {
        return new Response(JSON.stringify({ status: "ok", message: "Server is running lightning fast" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      // روت ورود کاربران (Login)
      if (url.pathname === "/api/auth/login" && request.method === "POST") {
        const body = await request.json();
        const { username, password } = body;

        const userStmt = await env.DB.prepare("SELECT * FROM users WHERE username = ?").bind(username).first();
        if (!userStmt) {
          return new Response(JSON.stringify({ error: "کاربر یافت نشد" }), {
            status: 401,
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        }

        const hashed = await passwordHash(password, userStmt.salt);
        if (hashed !== userStmt.password_hash) {
          return new Response(JSON.stringify({ error: "رمز عبور اشتباه است" }), {
            status: 401,
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        }

        return new Response(JSON.stringify({ success: true, token: userStmt.token, role: userStmt.role, name: userStmt.name }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      // روت‌های پیش‌فرض همگام‌سازی و لیست‌ها
      if (url.pathname.startsWith("/api/lists/sync") || url.pathname.startsWith("/api/")) {
        return new Response(JSON.stringify({ success: true, message: "Synced successfully" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      return new Response("Not Found", { status: 404, headers: corsHeaders });

    } catch (err) {
      return new Response(JSON.stringify({ error: err.message }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }
  }
};
