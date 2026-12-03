/**
 * ============================================================================
 * sweetiecherry 🍒 - Cloudflare Workers Entrypoint (Static Assets + Admin API)
 * ============================================================================
 * Bindings configured in wrangler.jsonc:
 *  - ASSETS         : Static assets (index.html, admin.html, assets/, ...)
 *  - LINKS_KV       : KV Namespace สำหรับเก็บข้อมูลที่แก้ไขจากหน้าหลังบ้าน (แนะนำให้ผูก)
 *  - ADMIN_PASSWORD : Secret รหัสผ่านหลังบ้าน (`npx wrangler secret put ADMIN_PASSWORD`)
 *  - SESSION_SECRET : Secret สำหรับเซ็นโทเค็น (Optional, ถ้าไม่ตั้งจะ derive จาก ADMIN_PASSWORD)
 * ============================================================================
 */

const KV_LINKS_KEY = 'sweetiecherry:links';
const KV_PWD_KEY = 'sweetiecherry:admin_password';
const MAX_LINKS_BODY_BYTES = 1.5 * 1024 * 1024; // 1.5 MB limit (safe for avatar data URL)
const MAX_AUTH_BODY_BYTES = 16 * 1024;
const MAX_LINKS_COUNT = 50;

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

function toBase64Url(bytes) {
  let str = '';
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Constant-time string comparison via SHA-256 + crypto.subtle.timingSafeEqual
 * Prevents timing side-channel leaks on passwords and HMAC signatures.
 */
async function timingSafeStringEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b))
  ]);
  return crypto.subtle.timingSafeEqual(hashA, hashB);
}

async function hmacSign(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return toBase64Url(new Uint8Array(sig));
}

async function getAdminPassword(env) {
  if (env.LINKS_KV) {
    const stored = await env.LINKS_KV.get(KV_PWD_KEY);
    if (stored) return stored;
  }
  if (typeof env.ADMIN_PASSWORD === 'string' && env.ADMIN_PASSWORD.length > 0) {
    return env.ADMIN_PASSWORD;
  }
  return null;
}

async function getSessionSecret(env, adminPassword) {
  if (typeof env.SESSION_SECRET === 'string' && env.SESSION_SECRET.length >= 16) {
    return env.SESSION_SECRET;
  }
  return `sweetiecherry-session-key::${adminPassword}`;
}

async function createToken(env, adminPassword) {
  const nonceBytes = new Uint8Array(12);
  crypto.getRandomValues(nonceBytes);
  const payload = toBase64Url(
    new TextEncoder().encode(
      JSON.stringify({
        role: 'admin',
        jti: toBase64Url(nonceBytes),
        exp: Date.now() + 1000 * 60 * 60 * 24
      })
    )
  );
  const secret = await getSessionSecret(env, adminPassword);
  const sig = await hmacSign(secret, payload);
  return `${payload}.${sig}`;
}

async function verifyToken(request, env) {
  const adminPassword = await getAdminPassword(env);
  if (!adminPassword) return false;

  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return false;
  const parts = auth.slice(7).trim().split('.');
  if (parts.length !== 2) return false;

  const [payload, sig] = parts;
  const secret = await getSessionSecret(env, adminPassword);
  const expected = await hmacSign(secret, payload);
  const sigMatches = await timingSafeStringEqual(sig, expected);
  if (!sigMatches) return false;

  try {
    const padded = payload.replace(/-/g, '+').replace(/_/g, '/');
    const data = JSON.parse(atob(padded));
    return data && data.role === 'admin' && typeof data.exp === 'number' && data.exp > Date.now();
  } catch {
    return false;
  }
}

async function readBoundedJson(request, maxBytes) {
  const contentLength = Number(request.headers.get('content-length') || '0');
  if (contentLength > maxBytes) {
    throw new Error('PAYLOAD_TOO_LARGE');
  }

  const rawText = await request.text();
  if (new TextEncoder().encode(rawText).byteLength > maxBytes) {
    throw new Error('PAYLOAD_TOO_LARGE');
  }

  try {
    return rawText ? JSON.parse(rawText) : {};
  } catch {
    throw new Error('INVALID_JSON');
  }
}

function sanitizeUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return '#';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '#';
  if (/^(https?:|mailto:|tel:|\/|\.\/)/i.test(trimmed)) return trimmed;
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed)) return `https://${trimmed}`;
  return '#';
}

function sanitizeAvatar(rawAvatar) {
  if (typeof rawAvatar !== 'string') return 'assets/avatar.png';
  const trimmed = rawAvatar.trim();
  if (!trimmed) return 'assets/avatar.png';
  if (/^(https?:\/\/|assets\/|\/assets\/|data:image\/(png|jpeg|jpg|webp|gif);base64,)/i.test(trimmed)) {
    return trimmed;
  }
  return 'assets/avatar.png';
}

function sanitizeIcon(rawIcon) {
  if (typeof rawIcon !== 'string') return '🍒';
  const trimmed = rawIcon.trim();
  if (!trimmed) return '🍒';
  if (/^(assets\/|\/assets\/|https?:\/\/)/i.test(trimmed)) {
    return trimmed.slice(0, 240);
  }
  return trimmed.slice(0, 12);
}

function sanitizeLinksPayload(body) {
  if (!body || typeof body !== 'object') return null;
  if (!body.profile || typeof body.profile !== 'object') return null;
  if (!Array.isArray(body.primaryLinks)) return null;

  const p = body.profile;
  const profile = {
    bannerPrefix: String(p.bannerPrefix || '').slice(0, 40),
    bannerTitle: String(p.bannerTitle || '').slice(0, 60),
    handle: String(p.handle || '').slice(0, 60),
    shopTag: String(p.shopTag || '').slice(0, 100),
    bio: String(p.bio || '').slice(0, 400),
    avatar: sanitizeAvatar(p.avatar)
  };

  const primaryLinks = body.primaryLinks.slice(0, MAX_LINKS_COUNT).map((item, idx) => ({
    id: String(item?.id || `link-${idx + 1}`).slice(0, 64),
    icon: sanitizeIcon(item?.icon),
    label: String(item?.label || 'ลิงก์ใหม่').slice(0, 120),
    sublabel: String(item?.sublabel || '').slice(0, 160),
    url: sanitizeUrl(item?.url),
    theme: ['berry', 'cream', 'rose'].includes(item?.theme) ? item.theme : 'rose'
  }));

  return {
    _guide: 'จัดการข้อมูลผ่านหน้าหลังบ้าน sweetiecherry (admin.html)',
    profile,
    primaryLinks
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    try {
      // POST /api/auth - Admin Login
      if (pathname === '/api/auth' && request.method === 'POST') {
        const configuredPwd = await getAdminPassword(env);
        if (!configuredPwd) {
          console.error(JSON.stringify({ message: 'ADMIN_PASSWORD secret is not configured', path: pathname }));
          return jsonResponse(
            {
              ok: false,
              error: 'ยังไม่ได้ตั้งค่ารหัสผ่านหลังบ้านบน Cloudflare (กรุณารัน wrangler secret put ADMIN_PASSWORD)'
            },
            503
          );
        }

        const body = await readBoundedJson(request, MAX_AUTH_BODY_BYTES);
        const inputPwd = typeof body.password === 'string' ? body.password : '';
        const matched = await timingSafeStringEqual(inputPwd, configuredPwd);

        if (matched) {
          const token = await createToken(env, configuredPwd);
          return jsonResponse({
            ok: true,
            token,
            mode: env.LINKS_KV ? 'cloudflare-kv' : 'cloudflare-readonly'
          });
        }
        return jsonResponse({ ok: false, error: 'รหัสผ่านไม่ถูกต้องนะคะ ลองใหม่อีกครั้ง 🍒' }, 401);
      }

      // GET /api/auth/check - Verify Session Token
      if (pathname === '/api/auth/check' && request.method === 'GET') {
        const valid = await verifyToken(request, env);
        return jsonResponse(
          { ok: valid, mode: env.LINKS_KV ? 'cloudflare-kv' : 'cloudflare-readonly' },
          valid ? 200 : 401
        );
      }

      // POST /api/auth/password - Change Admin Password (requires KV)
      if (pathname === '/api/auth/password' && request.method === 'POST') {
        if (!(await verifyToken(request, env))) {
          return jsonResponse({ ok: false, error: 'กรุณาเข้าสู่ระบบใหม่นะคะ' }, 401);
        }
        if (!env.LINKS_KV) {
          return jsonResponse(
            { ok: false, error: 'กรุณาผูก KV Namespace (LINKS_KV) หรือเปลี่ยนผ่าน wrangler secret put ADMIN_PASSWORD' },
            400
          );
        }

        const body = await readBoundedJson(request, MAX_AUTH_BODY_BYTES);
        const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
        const newPassword = typeof body.newPassword === 'string' ? body.newPassword.trim() : '';
        const configuredPwd = await getAdminPassword(env);

        if (!configuredPwd || !(await timingSafeStringEqual(currentPassword, configuredPwd))) {
          return jsonResponse({ ok: false, error: 'รหัสผ่านเดิมไม่ถูกต้อง' }, 400);
        }
        if (newPassword.length < 4) {
          return jsonResponse({ ok: false, error: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 4 ตัวอักษร' }, 400);
        }

        await env.LINKS_KV.put(KV_PWD_KEY, newPassword);
        console.log(JSON.stringify({ message: 'admin password updated via KV' }));
        return jsonResponse({ ok: true });
      }

      // GET /api/links - Read Live Links Config
      if (pathname === '/api/links' && request.method === 'GET') {
        if (env.LINKS_KV) {
          const stored = await env.LINKS_KV.get(KV_LINKS_KEY);
          if (stored) {
            return new Response(stored, {
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff'
              }
            });
          }
        }
        const fallbackUrl = new URL('/links.json', url.origin);
        return env.ASSETS.fetch(new Request(fallbackUrl));
      }

      // POST /api/links - Save Links Config to KV
      if (pathname === '/api/links' && request.method === 'POST') {
        if (!(await verifyToken(request, env))) {
          return jsonResponse({ ok: false, error: 'กรุณาเข้าสู่ระบบหลังบ้านก่อนนะคะ' }, 401);
        }
        if (!env.LINKS_KV) {
          return jsonResponse(
            { ok: false, error: 'ยังไม่ได้ผูก KV Namespace (LINKS_KV) กรุณากดดาวน์โหลด links.json แทนค่ะ' },
            400
          );
        }

        const body = await readBoundedJson(request, MAX_LINKS_BODY_BYTES);
        const sanitized = sanitizeLinksPayload(body);
        if (!sanitized) {
          return jsonResponse({ ok: false, error: 'โครงสร้างข้อมูลไม่ถูกต้อง' }, 400);
        }

        await env.LINKS_KV.put(KV_LINKS_KEY, JSON.stringify(sanitized, null, 2));
        console.log(
          JSON.stringify({
            message: 'links updated',
            linksCount: sanitized.primaryLinks.length
          })
        );
        return jsonResponse({ ok: true, savedAt: new Date().toISOString() });
      }

      // Fallback to Static Assets
      return env.ASSETS.fetch(request);
    } catch (err) {
      const code = err instanceof Error ? err.message : String(err);
      if (code === 'PAYLOAD_TOO_LARGE') {
        return jsonResponse({ ok: false, error: 'ขนาดข้อมูลหรือรูปภาพใหญ่เกินไป (สูงสุด 1.5 MB)' }, 413);
      }
      if (code === 'INVALID_JSON') {
        return jsonResponse({ ok: false, error: 'รูปแบบข้อมูล JSON ไม่ถูกต้อง' }, 400);
      }
      console.error(JSON.stringify({ message: 'unhandled worker error', path: pathname, error: code }));
      return jsonResponse({ ok: false, error: 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์ กรุณาลองใหม่ค่ะ' }, 500);
    }
  }
};
