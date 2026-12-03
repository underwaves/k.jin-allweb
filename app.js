/**
 * ============================================================================
 * sweetiecherry 🍒 - All Links Bio Hub Script
 * ============================================================================
 * อ่านข้อมูลจาก links.json อัตโนมัติเมื่อเปิดผ่านเว็บเซิร์ฟเวอร์ / Cloudflare Workers
 * และยังคงทำงานได้ครบถ้วนแม้เปิดไฟล์ index.html โดยตรง (file://)
 * ============================================================================
 */
(function () {
  'use strict';

  let toastTimer = null;

  function showToast(message) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove('show');
    }, 2400);
  }

  async function copyText(text, label) {
    if (!text) return;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const temp = document.createElement('textarea');
        temp.value = text;
        temp.style.position = 'fixed';
        temp.style.opacity = '0';
        document.body.appendChild(temp);
        temp.select();
        document.execCommand('copy');
        document.body.removeChild(temp);
      }
      showToast(label || `คัดลอก "${text}" แล้วค้าบ 🍒`);
    } catch {
      showToast('ไม่สามารถคัดลอกอัตโนมัติได้ กรุณาลองใหม่อีกครั้งนะคะ');
    }
  }

  const LOCAL_STORAGE_KEY = 'sweetiecherry_allweb_draft_v1';

  function sanitizeUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return '#';
    const trimmed = rawUrl.trim();
    if (!trimmed) return '#';
    if (/^(https?:|mailto:|tel:|\/|\.\/)/i.test(trimmed)) return trimmed;
    if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed)) return `https://${trimmed}`;
    return '#';
  }

  function themeClass(theme) {
    if (theme === 'berry' || theme === 'cream' || theme === 'rose') {
      return `pill-${theme}`;
    }
    return 'pill-rose';
  }

  function isImageIcon(val) {
    return typeof val === 'string' && /^(assets\/|\/assets\/|https?:\/\/|data:image\/)/i.test(val.trim());
  }

  function buildPrimaryPill(item) {
    const a = document.createElement('a');
    a.className = `bio-pill ${themeClass(item.theme)}`;
    a.href = sanitizeUrl(item.url);
    a.target = '_blank';
    a.rel = 'noopener noreferrer';

    const icon = document.createElement('span');
    icon.className = 'pill-icon';
    icon.setAttribute('aria-hidden', 'true');
    const iconVal = (item.icon || '🍒').trim();
    if (isImageIcon(iconVal)) {
      const img = document.createElement('img');
      img.className = 'pill-icon-img';
      img.src = iconVal;
      img.alt = '';
      icon.appendChild(img);
    } else {
      icon.textContent = iconVal;
    }

    const textWrap = document.createElement('span');
    textWrap.className = 'pill-text';

    const label = document.createElement('span');
    label.className = 'pill-label';
    label.textContent = item.label || '';
    textWrap.appendChild(label);

    if (item.sublabel) {
      const sub = document.createElement('span');
      sub.className = 'pill-sublabel';
      sub.textContent = item.sublabel;
      textWrap.appendChild(sub);
    }

    const arrow = document.createElement('span');
    arrow.className = 'pill-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '↗';

    a.append(icon, textWrap, arrow);
    return a;
  }

  function applyConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return;

    if (cfg.profile) {
      const p = cfg.profile;
      const setText = (id, val) => {
        const el = document.getElementById(id);
        if (el && val) el.textContent = val;
      };
      setText('banner-prefix', p.bannerPrefix);
      setText('banner-title', p.bannerTitle);
      setText('profile-shop-tag', p.shopTag);
      setText('profile-bio', p.bio);

      const handleEl = document.getElementById('profile-handle');
      if (handleEl && p.handle) {
        const span = handleEl.querySelector('span');
        if (span) span.textContent = p.handle;
      }

      const avatarImg = document.getElementById('profile-avatar');
      if (avatarImg && p.avatar) {
        avatarImg.src = p.avatar;
      }
    }

    if (Array.isArray(cfg.primaryLinks) && cfg.primaryLinks.length > 0) {
      const container = document.getElementById('primary-links-list');
      if (container) {
        container.replaceChildren(...cfg.primaryLinks.map(buildPrimaryPill));
      }
    }
  }

  async function loadConfig() {
    // 1. Try backend API (/api/links -> local server or Cloudflare KV)
    try {
      const apiRes = await fetch('/api/links', { cache: 'no-store' });
      if (apiRes.ok) {
        const ct = apiRes.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          const data = await apiRes.json();
          applyConfig(data);
          return;
        }
      }
    } catch {
      // ignore and fall back
    }

    // 2. Fallback to localStorage override (when hosted on static-only server)
    try {
      const savedLocal = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (savedLocal) {
        applyConfig(JSON.parse(savedLocal));
        return;
      }
    } catch {
      // ignore storage errors
    }

    // 3. Fallback to static links.json
    try {
      const res = await fetch('links.json', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      applyConfig(data);
    } catch {
      // Fallback gracefully when opened directly via file://
    }
  }

  function setupInteractions() {
    // Copy buttons (slip memo)
    document.addEventListener('click', (event) => {
      const copyBtn = event.target.closest('[data-copy]');
      if (!copyBtn) return;

      const value = copyBtn.dataset.copy;
      const toastMsg =
        value === 'ใช้บริการร้านคุณจิน'
          ? 'คัดลอกโน้ตสลิป "ใช้บริการร้านคุณจิน" แล้วค้าบ 📝'
          : `คัดลอก "${value}" แล้วค้าบ 🍒`;

      copyText(value, toastMsg);
    });

    // Share Hub Button
    const shareBtn = document.getElementById('share-hub-btn');
    if (shareBtn) {
      shareBtn.addEventListener('click', async () => {
        const shareData = {
          title: 'sweetiecherry 🍒 | รวมทุกลิงก์ร้านคุณจิน',
          text: 'รวมทุกลิงก์ร้าน sweetiecherry (ร้านคุณจิน) หน้าร้าน เครดิตรีวิว และช่องทางโอนเงิน 🍒',
          url: window.location.href
        };

        if (navigator.share) {
          try {
            await navigator.share(shareData);
            return;
          } catch {
            // User cancelled or share unavailable -> fallback to copy
          }
        }
        copyText(window.location.href, 'คัดลอกลิงก์หน้ารวมเว็บแล้วค้าบ 🔗');
      });
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    setupInteractions();
    loadConfig();
  });
})();
