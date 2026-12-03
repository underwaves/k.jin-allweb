/**
 * ============================================================================
 * sweetiecherry 🍒 - Back-Office Admin Controller
 * ============================================================================
 */
(function () {
  'use strict';

  const SESSION_TOKEN_KEY = 'sweetiecherry_admin_token';
  const LOCAL_STORAGE_KEY = 'sweetiecherry_allweb_draft_v1';
  const QUICK_STICKERS = [
    { val: 'assets/dec/cat-earmuffs.png', title: 'แมวที่ครอบหู' },
    { val: 'assets/dec/pretzel-cat.png', title: 'แมวเพรทเซล' },
    { val: 'assets/dec/bread-cat.png', title: 'แมวขนมปัง' },
    { val: 'assets/dec/cookie-house.png', title: 'บ้านบิสกิต' },
    { val: 'assets/dec/cookie-tin-cat.png', title: 'แมวกล่องคุกกี้' },
    { val: 'assets/dec/cocoa-mug-cat.png', title: 'แมวแก้วโกโก้' },
    { val: 'assets/dec/cherry-candle.png', title: 'เทียนเชอร์รี่' },
    { val: 'assets/dec/kawaii-charms.png', title: 'ชาร์มน่ารัก' },
    { val: 'assets/dec/cookie-tin.png', title: 'กล่องคุกกี้' }
  ];
  const QUICK_EMOJIS = ['🍒', '⭐', '💳', '🎀', '💌', '💬', '📸'];

  function isImageIcon(val) {
    return typeof val === 'string' && /^(assets\/|\/assets\/|https?:\/\/|data:image\/)/i.test(val.trim());
  }

  const DEFAULT_DATA = {
    profile: {
      bannerPrefix: 'cutie',
      bannerTitle: 'SWEETIECHERRY',
      handle: '@sweetiecherry',
      shopTag: 'ร้านคุณจิน ♡ By nongjinjin',
      bio: 'ยินดีต้อนรับสู่ร้าน sweetiecherry 🍒 รวมทุกเว็บของร้านคุณจิน ดูเรทราคา คลังเครดิตรีวิว และช่องทางชำระเงิน กดเลือกด้านล่างได้เลยค้าบ~',
      avatar: 'assets/avatar.png'
    },
    primaryLinks: [
      {
        id: 'main-shop',
        icon: 'assets/dec/cat-earmuffs.png',
        label: 'หน้าร้านหลัก & ดูเรทราคา',
        sublabel: 'Cute Commission Shop · บริการทั้งหมด',
        url: 'https://sweetiecherry.wo-nad.workers.dev/',
        theme: 'berry'
      },
      {
        id: 'credit-reviews',
        icon: 'assets/dec/pretzel-cat.png',
        label: 'คลังเครดิต & รีวิวลูกค้า',
        sublabel: 'รวมรีวิวจริงจากลูกค้าร้านคุณจิน 100%',
        url: 'https://sweetiecherrycredit.wo-nad.workers.dev/',
        theme: 'cream'
      },
      {
        id: 'payment-hub',
        icon: 'assets/dec/bread-cat.png',
        label: 'ชำระเงิน (How 2 Pay)',
        sublabel: 'QR PromptPay · K Plus · Wallet',
        url: 'https://sweetiecherry-payment.wo-nad.workers.dev/',
        theme: 'rose'
      }
    ]
  };

  let state = structuredClone(DEFAULT_DATA);
  let authToken = sessionStorage.getItem(SESSION_TOKEN_KEY) || '';
  let backendMode = 'checking'; // 'local-file' | 'cloudflare-kv' | 'static-local'
  let isDirty = false;
  let toastTimer = null;

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function markDirty(flag = true) {
    isDirty = flag;
    const dot = $('dirty-indicator');
    if (dot) dot.hidden = !flag;
  }

  function setModeBadge(mode) {
    backendMode = mode;
    const badge = $('save-mode-badge');
    if (!badge) return;
    if (mode === 'local-file') {
      badge.textContent = 'บันทึกลง links.json อัตโนมัติ';
    } else if (mode === 'cloudflare-kv') {
      badge.textContent = 'เชื่อมต่อ Cloudflare KV';
    } else {
      badge.textContent = 'โหมดเบราว์เซอร์ (ส่งออก JSON ได้)';
    }
  }

  function showLoginView() {
    $('login-screen').hidden = false;
    $('admin-app').hidden = true;
    const pwdInput = $('admin-password-input');
    if (pwdInput) pwdInput.focus();
  }

  function showDashboardView() {
    $('login-screen').hidden = true;
    $('admin-app').hidden = false;
  }

  // ==========================================================================
  // AUTHENTICATION
  // ==========================================================================
  async function checkExistingSession() {
    if (!authToken) {
      showLoginView();
      return;
    }

    if (authToken === 'static-local-session') {
      setModeBadge('static-local');
      showDashboardView();
      await loadCurrentData();
      return;
    }

    try {
      const res = await fetch('/api/auth/check', {
        headers: { Authorization: `Bearer ${authToken}` },
        cache: 'no-store'
      });
      if (res.ok) {
        const info = await res.json();
        setModeBadge(info.mode || 'local-file');
        showDashboardView();
        await loadCurrentData();
        return;
      }
    } catch {
      // ignore
    }

    sessionStorage.removeItem(SESSION_TOKEN_KEY);
    authToken = '';
    showLoginView();
  }

  async function handleLoginSubmit(event) {
    event.preventDefault();
    const pwdInput = $('admin-password-input');
    const errorEl = $('login-error');
    const submitBtn = $('login-submit-btn');
    const password = (pwdInput.value || '').trim();

    errorEl.hidden = true;
    submitBtn.disabled = true;

    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });

      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await res.json();
        if (res.ok && data.ok && data.token) {
          authToken = data.token;
          sessionStorage.setItem(SESSION_TOKEN_KEY, authToken);
          setModeBadge(data.mode || 'local-file');
          pwdInput.value = '';
          showDashboardView();
          await loadCurrentData();
          showToast('ยินดีต้อนรับเข้าสู่หลังบ้านค้าบ 🍒');
          return;
        }
        errorEl.textContent = data.error || 'รหัสผ่านไม่ถูกต้องนะคะ';
        errorEl.hidden = false;
        return;
      }
      throw new Error('NO_API');
    } catch {
      errorEl.textContent = 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ยืนยันตัวตนได้ กรุณาใช้งานผ่าน Backend API';
      errorEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  }

  // ==========================================================================
  // LOAD & SAVE DATA
  // ==========================================================================
  async function loadCurrentData() {
    let loaded = null;

    try {
      const apiRes = await fetch('/api/links', { cache: 'no-store' });
      if (apiRes.ok && (apiRes.headers.get('content-type') || '').includes('application/json')) {
        loaded = await apiRes.json();
      }
    } catch {
      // ignore
    }

    if (!loaded) {
      try {
        const savedLocal = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (savedLocal) loaded = JSON.parse(savedLocal);
      } catch {
        // ignore
      }
    }

    if (!loaded) {
      try {
        const fileRes = await fetch('links.json', { cache: 'no-store' });
        if (fileRes.ok) loaded = await fileRes.json();
      } catch {
        // ignore
      }
    }

    if (loaded && loaded.profile && Array.isArray(loaded.primaryLinks)) {
      state = {
        profile: { ...DEFAULT_DATA.profile, ...loaded.profile },
        primaryLinks: loaded.primaryLinks.map((item, idx) => ({
          id: item.id || `link-${idx + 1}`,
          icon: item.icon || '🍒',
          label: item.label || '',
          sublabel: item.sublabel || '',
          url: item.url || '',
          theme: ['berry', 'cream', 'rose'].includes(item.theme) ? item.theme : 'rose'
        }))
      };
    } else {
      state = structuredClone(DEFAULT_DATA);
    }

    syncFormFromState();
    renderLinksEditor();
    renderLivePreview();
    markDirty(false);
  }

  async function saveAllData() {
    const saveBtn = $('save-all-btn');
    saveBtn.disabled = true;

    const payload = {
      profile: { ...state.profile },
      primaryLinks: state.primaryLinks.map((item, idx) => ({
        id: item.id || `link-${idx + 1}`,
        icon: item.icon.trim() || '🍒',
        label: item.label.trim() || 'ลิงก์ใหม่',
        sublabel: item.sublabel.trim(),
        url: item.url.trim() || '#',
        theme: ['berry', 'cream', 'rose'].includes(item.theme) ? item.theme : 'rose'
      }))
    };

    // Attempt backend save first
    if (authToken && authToken !== 'static-local-session') {
      try {
        const res = await fetch('/api/links', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`
          },
          body: JSON.stringify(payload)
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.ok) {
          localStorage.removeItem(LOCAL_STORAGE_KEY);
          markDirty(false);
          showToast('บันทึกข้อมูลลงเว็บจริงเรียบร้อยแล้วค้าบ 🍒✨');
          saveBtn.disabled = false;
          return;
        }
        if (res.status === 401) {
          sessionStorage.removeItem(SESSION_TOKEN_KEY);
          authToken = '';
          showLoginView();
          showToast('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่นะคะ');
          saveBtn.disabled = false;
          return;
        }
        showToast(data.error || 'บันทึกไม่สำเร็จ ลองใหม่อีกครั้งนะคะ');
        saveBtn.disabled = false;
        return;
      } catch {
        // Fallback to localStorage below
      }
    }

    // Fallback: save to localStorage
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(payload));
      markDirty(false);
      showToast('บันทึกในเบราว์เซอร์แล้ว! (กด "ดาวน์โหลด links.json" เพื่ออัปขึ้นโฮสต์ได้ค่ะ)');
    } catch {
      showToast('รูปภาพมีขนาดใหญ่เกินไปสำหรับเบราว์เซอร์ กรุณาเลือกรูปที่เล็กลงค่ะ');
    } finally {
      saveBtn.disabled = false;
    }
  }

  // ==========================================================================
  // FORM SYNC & LINKS EDITOR
  // ==========================================================================
  function syncFormFromState() {
    $('input-banner-prefix').value = state.profile.bannerPrefix || '';
    $('input-banner-title').value = state.profile.bannerTitle || '';
    $('input-handle').value = state.profile.handle || '';
    $('input-shop-tag').value = state.profile.shopTag || '';
    $('input-bio').value = state.profile.bio || '';
    $('input-avatar-url').value = state.profile.avatar || '';
    $('editor-avatar-preview').src = state.profile.avatar || 'assets/avatar.png';
  }

  function renderLinksEditor() {
    const list = $('links-editor-list');
    list.replaceChildren();

    if (state.primaryLinks.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-links-note';
      empty.textContent = 'ยังไม่มีปุ่มลิงก์ กดปุ่ม "+ เพิ่มปุ่มเว็บใหม่" ด้านบนได้เลยค่ะ 🍒';
      list.appendChild(empty);
      return;
    }

    state.primaryLinks.forEach((item, index) => {
      const card = document.createElement('div');
      card.className = 'link-item-card';

      // Top bar: index badge + move up/down + delete
      const top = document.createElement('div');
      top.className = 'link-item-top';

      const numBadge = document.createElement('span');
      numBadge.className = 'link-item-num';
      numBadge.textContent = `ปุ่มที่ ${index + 1}`;

      const controls = document.createElement('div');
      controls.className = 'link-item-controls';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'icon-action-btn';
      upBtn.textContent = '↑';
      upBtn.title = 'เลื่อนขึ้น';
      upBtn.disabled = index === 0;
      upBtn.addEventListener('click', () => moveLink(index, -1));

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'icon-action-btn';
      downBtn.textContent = '↓';
      downBtn.title = 'เลื่อนลง';
      downBtn.disabled = index === state.primaryLinks.length - 1;
      downBtn.addEventListener('click', () => moveLink(index, 1));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'icon-action-btn btn-danger';
      delBtn.textContent = '✕';
      delBtn.title = 'ลบปุ่มนี้';
      delBtn.addEventListener('click', () => deleteLink(index));

      controls.append(upBtn, downBtn, delBtn);
      top.append(numBadge, controls);

      // Row 1: Icon + Label + Theme Select
      const row1 = document.createElement('div');
      row1.className = 'link-fields-row';

      const iconWrap = document.createElement('div');
      const iconLabel = document.createElement('label');
      iconLabel.className = 'field-label';
      iconLabel.textContent = 'ไอคอน';
      const iconInput = document.createElement('input');
      iconInput.type = 'text';
      iconInput.className = 'text-input input-sm emoji-input';
      iconInput.value = item.icon || '🍒';
      iconInput.maxLength = 200;
      iconInput.title = 'ใส่อีโมจิ หรือเลือกสติกเกอร์ด้านล่าง';
      iconInput.addEventListener('input', (e) => {
        state.primaryLinks[index].icon = e.target.value;
        markDirty();
        renderLivePreview();
      });
      iconWrap.append(iconLabel, iconInput);

      const labelWrap = document.createElement('div');
      const labelLbl = document.createElement('label');
      labelLbl.className = 'field-label';
      labelLbl.textContent = 'ชื่อปุ่ม';
      const labelInput = document.createElement('input');
      labelInput.type = 'text';
      labelInput.className = 'text-input input-sm';
      labelInput.placeholder = 'เช่น หน้าร้านหลัก & ดูเรทราคา';
      labelInput.value = item.label || '';
      labelInput.addEventListener('input', (e) => {
        state.primaryLinks[index].label = e.target.value;
        markDirty();
        renderLivePreview();
      });
      labelWrap.append(labelLbl, labelInput);

      const themeWrap = document.createElement('div');
      const themeLbl = document.createElement('label');
      themeLbl.className = 'field-label';
      themeLbl.textContent = 'สีปุ่ม';
      const themeSelect = document.createElement('select');
      themeSelect.className = 'text-input input-sm';
      [
        { val: 'berry', text: '🍒 แดงเชอร์รี่' },
        { val: 'cream', text: '🥛 ชมพูนมครีม' },
        { val: 'rose', text: '🌸 ชมพูสตรอว์เบอร์รี' }
      ].forEach((opt) => {
        const o = document.createElement('option');
        o.value = opt.val;
        o.textContent = opt.text;
        if (item.theme === opt.val) o.selected = true;
        themeSelect.appendChild(o);
      });
      themeSelect.addEventListener('change', (e) => {
        state.primaryLinks[index].theme = e.target.value;
        markDirty();
        renderLivePreview();
      });
      themeWrap.append(themeLbl, themeSelect);

      row1.append(iconWrap, labelWrap, themeWrap);

      // Quick sticker + emoji bar
      const emojiBar = document.createElement('div');
      emojiBar.className = 'emoji-quick-bar';
      const emojiHint = document.createElement('span');
      emojiHint.textContent = 'เลือกไอคอน:';
      emojiBar.appendChild(emojiHint);

      QUICK_STICKERS.forEach((st) => {
        const sb = document.createElement('button');
        sb.type = 'button';
        sb.className = 'emoji-chip sticker-chip';
        sb.title = st.title;
        const simg = document.createElement('img');
        simg.src = st.val;
        simg.alt = st.title;
        sb.appendChild(simg);
        sb.addEventListener('click', () => {
          state.primaryLinks[index].icon = st.val;
          iconInput.value = st.val;
          markDirty();
          renderLivePreview();
        });
        emojiBar.appendChild(sb);
      });

      QUICK_EMOJIS.forEach((em) => {
        const eb = document.createElement('button');
        eb.type = 'button';
        eb.className = 'emoji-chip';
        eb.textContent = em;
        eb.addEventListener('click', () => {
          state.primaryLinks[index].icon = em;
          iconInput.value = em;
          markDirty();
          renderLivePreview();
        });
        emojiBar.appendChild(eb);
      });

      // Row 2: Sublabel & URL
      const row2 = document.createElement('div');
      row2.className = 'field-grid-2';
      row2.style.marginBottom = '0';

      const subWrap = document.createElement('div');
      const subLbl = document.createElement('label');
      subLbl.className = 'field-label';
      subLbl.textContent = 'คำอธิบายย่อยใต้ปุ่ม';
      const subInput = document.createElement('input');
      subInput.type = 'text';
      subInput.className = 'text-input input-sm';
      subInput.placeholder = 'คำอธิบายสั้นๆ (ไม่ใส่ก็ได้)';
      subInput.value = item.sublabel || '';
      subInput.addEventListener('input', (e) => {
        state.primaryLinks[index].sublabel = e.target.value;
        markDirty();
        renderLivePreview();
      });
      subWrap.append(subLbl, subInput);

      const urlWrap = document.createElement('div');
      const urlLbl = document.createElement('label');
      urlLbl.className = 'field-label';
      urlLbl.textContent = 'ลิงก์ปลายทาง (URL)';
      const urlInput = document.createElement('input');
      urlInput.type = 'url';
      urlInput.className = 'text-input input-sm';
      urlInput.placeholder = 'https://...';
      urlInput.value = item.url || '';
      urlInput.addEventListener('input', (e) => {
        state.primaryLinks[index].url = e.target.value;
        markDirty();
      });
      urlWrap.append(urlLbl, urlInput);

      row2.append(subWrap, urlWrap);

      card.append(top, row1, emojiBar, row2);
      list.appendChild(card);
    });
  }

  function moveLink(index, direction) {
    const target = index + direction;
    if (target < 0 || target >= state.primaryLinks.length) return;
    const temp = state.primaryLinks[index];
    state.primaryLinks[index] = state.primaryLinks[target];
    state.primaryLinks[target] = temp;
    markDirty();
    renderLinksEditor();
    renderLivePreview();
  }

  function deleteLink(index) {
    state.primaryLinks.splice(index, 1);
    markDirty();
    renderLinksEditor();
    renderLivePreview();
  }

  function addNewLink() {
    const themes = ['berry', 'cream', 'rose'];
    const nextTheme = themes[state.primaryLinks.length % themes.length];
    state.primaryLinks.push({
      id: `link-${Date.now()}`,
      icon: '🎀',
      label: 'ชื่อเว็บหรือช่องทางใหม่',
      sublabel: 'คำอธิบายสั้นๆ',
      url: 'https://',
      theme: nextTheme
    });
    markDirty();
    renderLinksEditor();
    renderLivePreview();
    showToast('เพิ่มปุ่มลิงก์ใหม่แล้ว แก้ข้อความแล้วกดบันทึกได้เลยค่ะ 🎀');
  }

  // ==========================================================================
  // LIVE PREVIEW
  // ==========================================================================
  function renderLivePreview() {
    $('pv-prefix').textContent = state.profile.bannerPrefix || 'cutie';
    $('pv-title').textContent = state.profile.bannerTitle || 'SWEETIECHERRY';
    $('pv-handle').textContent = `${state.profile.handle || '@sweetiecherry'} 🍒`;
    $('pv-tag').textContent = state.profile.shopTag || '';
    $('pv-bio').textContent = state.profile.bio || '';
    $('pv-avatar').src = state.profile.avatar || 'assets/avatar.png';

    const linksWrap = $('pv-links');
    linksWrap.replaceChildren();

    state.primaryLinks.forEach((item) => {
      const pill = document.createElement('div');
      const theme = ['berry', 'cream', 'rose'].includes(item.theme) ? item.theme : 'rose';
      pill.className = `pv-pill pill-${theme}`;

      const ic = document.createElement('span');
      ic.className = 'pv-pill-icon';
      const iconVal = (item.icon || '🍒').trim();
      if (isImageIcon(iconVal)) {
        const img = document.createElement('img');
        img.src = iconVal;
        img.alt = '';
        ic.appendChild(img);
      } else {
        ic.textContent = iconVal;
      }

      const txt = document.createElement('span');
      txt.className = 'pv-pill-text';

      const lbl = document.createElement('span');
      lbl.className = 'pv-pill-label';
      lbl.textContent = item.label || 'ลิงก์ใหม่';
      txt.appendChild(lbl);

      if (item.sublabel) {
        const sub = document.createElement('span');
        sub.className = 'pv-pill-sub';
        sub.textContent = item.sublabel;
        txt.appendChild(sub);
      }

      pill.append(ic, txt);
      linksWrap.appendChild(pill);
    });
  }

  // ==========================================================================
  // AVATAR FILE UPLOAD (Auto-resize to square 320x320)
  // ==========================================================================
  function handleAvatarUpload(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 320;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
        state.profile.avatar = dataUrl;
        $('input-avatar-url').value = dataUrl;
        $('editor-avatar-preview').src = dataUrl;
        markDirty();
        renderLivePreview();
        showToast('เปลี่ยนรูปโปรไฟล์แล้ว อย่าลืมกด "บันทึกทั้งหมด" นะคะ 📷');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  // ==========================================================================
  // EXPORT / IMPORT / PASSWORD CHANGE
  // ==========================================================================
  function exportJson() {
    const data = {
      _guide: 'จัดการข้อมูลผ่านหน้าหลังบ้าน sweetiecherry (admin.html)',
      profile: state.profile,
      primaryLinks: state.primaryLinks
    };
    const blob = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'links.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('ดาวน์โหลดไฟล์ links.json เรียบร้อยแล้วค้าบ ⬇️');
  }

  function importJsonFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        if (!parsed.profile || !Array.isArray(parsed.primaryLinks)) {
          throw new Error('INVALID');
        }
        state = {
          profile: { ...DEFAULT_DATA.profile, ...parsed.profile },
          primaryLinks: parsed.primaryLinks
        };
        syncFormFromState();
        renderLinksEditor();
        renderLivePreview();
        markDirty();
        showToast('นำเข้าไฟล์ JSON แล้ว กด "บันทึกทั้งหมด" เพื่อใช้งานได้เลยค่ะ ✨');
      } catch {
        showToast('ไฟล์ JSON ไม่ถูกต้อง กรุณาตรวจสอบอีกครั้งนะคะ');
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  async function handleChangePassword(event) {
    event.preventDefault();
    const cur = $('current-pwd-input').value.trim();
    const next = $('new-pwd-input').value.trim();
    if (!cur || next.length < 4) {
      showToast('กรุณากรอกรหัสผ่านเดิม และรหัสผ่านใหม่อย่างน้อย 4 ตัวอักษรค่ะ');
      return;
    }

    if (authToken === 'static-local-session') {
      showToast('การเปลี่ยนรหัสผ่านต้องใช้งานผ่านเซิร์ฟเวอร์ (server.js หรือ Cloudflare Workers)');
      return;
    }

    try {
      const res = await fetch('/api/auth/password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`
        },
        body: JSON.stringify({ currentPassword: cur, newPassword: next })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        $('current-pwd-input').value = '';
        $('new-pwd-input').value = '';
        showToast('เปลี่ยนรหัสผ่านหลังบ้านเรียบร้อยแล้วค้าบ 🔐');
      } else {
        showToast(data.error || 'เปลี่ยนรหัสผ่านไม่สำเร็จ');
      }
    } catch {
      showToast('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
    }
  }

  // ==========================================================================
  // BIND EVENTS
  // ==========================================================================
  function bindEvents() {
    $('login-form').addEventListener('submit', handleLoginSubmit);

    $('toggle-pwd-btn').addEventListener('click', () => {
      const input = $('admin-password-input');
      input.type = input.type === 'password' ? 'text' : 'password';
    });

    $('logout-btn').addEventListener('click', () => {
      sessionStorage.removeItem(SESSION_TOKEN_KEY);
      authToken = '';
      showLoginView();
      showToast('ออกจากระบบหลังบ้านแล้วค่ะ');
    });

    $('save-all-btn').addEventListener('click', saveAllData);
    $('add-link-btn').addEventListener('click', addNewLink);
    $('export-json-btn').addEventListener('click', exportJson);

    $('import-json-input').addEventListener('change', (e) => {
      importJsonFile(e.target.files[0]);
      e.target.value = '';
    });

    $('reset-default-btn').addEventListener('click', () => {
      if (!window.confirm('ต้องการรีเซ็ตข้อมูลทั้งหมดกลับเป็นค่าเริ่มต้นใช่ไหมคะ?')) return;
      state = structuredClone(DEFAULT_DATA);
      syncFormFromState();
      renderLinksEditor();
      renderLivePreview();
      markDirty();
      showToast('รีเซ็ตเป็นค่าเริ่มต้นแล้ว อย่าลืมกด "บันทึกทั้งหมด" นะคะ');
    });

    $('avatar-file-input').addEventListener('change', (e) => {
      handleAvatarUpload(e.target.files[0]);
      e.target.value = '';
    });

    $('reset-avatar-btn').addEventListener('click', () => {
      state.profile.avatar = 'assets/avatar.png';
      $('input-avatar-url').value = 'assets/avatar.png';
      $('editor-avatar-preview').src = 'assets/avatar.png';
      markDirty();
      renderLivePreview();
    });

    const profileInputs = [
      ['input-banner-prefix', 'bannerPrefix'],
      ['input-banner-title', 'bannerTitle'],
      ['input-handle', 'handle'],
      ['input-shop-tag', 'shopTag'],
      ['input-bio', 'bio'],
      ['input-avatar-url', 'avatar']
    ];

    profileInputs.forEach(([inputId, key]) => {
      $(inputId).addEventListener('input', (e) => {
        state.profile[key] = e.target.value;
        if (key === 'avatar') {
          $('editor-avatar-preview').src = e.target.value || 'assets/avatar.png';
        }
        markDirty();
        renderLivePreview();
      });
    });

    $('pwd-change-form').addEventListener('submit', handleChangePassword);

    window.addEventListener('beforeunload', (e) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    checkExistingSession();
  });
})();
