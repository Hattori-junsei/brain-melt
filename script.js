(() => {
  const SAVE_KEY = 'brain_melt_save_v1';

  // === STATE ===
  const defaultState = () => ({
    score: 0,
    bestScore: 0,
    bestRush: 0,
    rushCount: 0,
    inRush: false,
    overdriveLeft: 0,
    freezeBonusMult: 1,
    soundOn: true,
    vibeOn: true,
    upg: {
      cont: 0,    // 継続率UP: 55% -> 96%
      mult: 0,    // ベース倍率UP
      hot: 0,     // 先バレ / OVERDRIVE / フリーズ率UP
      revive: 0   // 逆転復活率UP
    }
  });

  let state = loadState();
  let isBusy = false;

  // === UPGRADE DEFINITIONS ===
  const UPG_CFG = {
    cont: {
      maxLv: 20,
      cost: (lv) => Math.floor(45 * Math.pow(2.45, lv)),
      value: (lv) => Math.min(96, 55 + lv * 2.05),
      format: (v) => `${v.toFixed(1)}%`
    },
    mult: {
      maxLv: 40,
      cost: (lv) => Math.floor(55 * Math.pow(2.85, lv)),
      value: (lv) => Math.pow(2.15, lv),
      format: (v) => `x${fmtNum(v)}`
    },
    hot: {
      maxLv: 15,
      cost: (lv) => Math.floor(110 * Math.pow(2.7, lv)),
      value: (lv) => Math.min(36, 6 + lv * 2),
      format: (v) => `${v.toFixed(0)}%`
    },
    revive: {
      maxLv: 15,
      cost: (lv) => Math.floor(140 * Math.pow(2.6, lv)),
      value: (lv) => Math.min(65, 5 + lv * 4),
      format: (v) => `${v.toFixed(0)}%`
    }
  };

  // === NUMBER FORMATTER (K/M/B/T/.../Scientific) ===
  const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
  function fmtNum(n) {
    if (!Number.isFinite(n)) return '∞';
    if (n < 1000) return n >= 100 || Number.isInteger(n) ? Math.floor(n).toString() : n.toFixed(1);
    const tier = Math.floor(Math.log10(Math.abs(n)) / 3);
    if (tier < SUFFIXES.length) {
      const scaled = n / Math.pow(1000, tier);
      return (scaled >= 100 ? scaled.toFixed(0) : scaled >= 10 ? scaled.toFixed(1) : scaled.toFixed(2)) + SUFFIXES[tier];
    }
    return n.toExponential(2).replace('+', '');
  }

  // === SAVE / LOAD ===
  function loadState() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      const base = defaultState();
      return {
        ...base,
        ...parsed,
        upg: { ...base.upg, ...(parsed.upg || {}) }
      };
    } catch (_) {
      return defaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  // === WEB AUDIO API SYNTHESIZER ===
  const AudioFX = (() => {
    let ctx = null;

    function getCtx() {
      if (!state.soundOn) return null;
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) ctx = new AC();
      }
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    }

    function tone(freq, dur, type = 'sine', gain = 0.14, delay = 0, endFreq = null) {
      const c = getCtx();
      if (!c) return;
      const t0 = c.currentTime + delay;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
      }
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(gain, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    }

    function noiseBurst(dur, gainVal = 0.18, delay = 0) {
      const c = getCtx();
      if (!c) return;
      const bufferSize = Math.floor(c.sampleRate * dur);
      const buffer = c.createBuffer(1, bufferSize, c.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, 1.5);
      const src = c.createBufferSource();
      src.buffer = buffer;
      const filter = c.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 1800;
      const g = c.createGain();
      g.gain.value = gainVal;
      src.connect(filter);
      filter.connect(g);
      g.connect(c.destination);
      src.start(c.currentTime + delay);
    }

    // レバーオン音
    function leverOn() {
      tone(190, 0.06, 'triangle', 0.15, 0, 95);
      tone(520, 0.04, 'square', 0.06, 0.01, 780);
    }

    // 先バレ「キュイン！」
    function kyuin() {
      tone(740, 0.14, 'sawtooth', 0.14, 0, 2600);
      tone(1480, 0.18, 'sine', 0.18, 0.03, 3520);
      tone(2637, 0.28, 'triangle', 0.16, 0.11, 3136);
      tone(3520, 0.32, 'sine', 0.14, 0.15, 4186);
    }

    // プチュン！（暗転重低音）
    function puchun() {
      tone(130, 0.35, 'sawtooth', 0.26, 0, 28);
      tone(75, 0.55, 'sine', 0.3, 0, 24);
      noiseBurst(0.09, 0.2, 0);
    }

    // フリーズ爆発レインボーファンファーレ
    function freezeExplosion() {
      tone(92, 0.7, 'sawtooth', 0.22, 0, 46);
      const chord = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98, 2093];
      chord.forEach((f, i) => {
        tone(f, 0.55, 'triangle', 0.14, i * 0.055);
        tone(f * 2, 0.4, 'sine', 0.07, i * 0.055 + 0.02);
      });
    }

    // 連チャン高音チャイム（連チャン数でピッチ上昇！）
    function rushHit(combo, isOverdrive = false) {
      const semitones = Math.min(20, combo);
      const root = 523.25 * Math.pow(2, semitones / 12);
      tone(root, 0.16, 'triangle', 0.16, 0);
      tone(root * 1.25, 0.18, 'sine', 0.15, 0.045);
      tone(root * 1.5, 0.26, 'triangle', 0.14, 0.09);
      if (isOverdrive || combo >= 5) {
        tone(root * 2, 0.3, 'sine', 0.11, 0.12);
      }
    }

    // ハズレ音
    function miss() {
      tone(180, 0.18, 'sawtooth', 0.11, 0, 82);
      tone(110, 0.22, 'triangle', 0.1, 0.06, 65);
    }

    // 逆転復活（ガラス割れ＋神聖チャイム）
    function reborn() {
      noiseBurst(0.28, 0.26, 0);
      tone(320, 0.14, 'sawtooth', 0.15, 0, 1200);
      const notes = [587.33, 739.99, 880, 1174.66, 1760];
      notes.forEach((f, i) => {
        tone(f, 0.45, 'triangle', 0.15, 0.08 + i * 0.055);
      });
    }

    // 強化音
    function upgrade() {
      tone(660, 0.08, 'triangle', 0.12, 0, 990);
      tone(1320, 0.16, 'sine', 0.12, 0.05);
    }

    return { leverOn, kyuin, puchun, freezeExplosion, rushHit, miss, reborn, upgrade };
  })();

  // === HAPTIC FEEDBACK ===
  function vibe(pattern) {
    if (!state.vibeOn) return;
    if (navigator.vibrate) {
      try { navigator.vibrate(pattern); } catch (_) {}
    }
  }

  // === PARTICLE CANVAS ENGINE ===
  const Particles = (() => {
    const canvas = document.getElementById('fx-canvas');
    const ctx = canvas.getContext('2d');
    let list = [];
    let rings = [];

    function resize() {
      const rect = canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    window.addEventListener('resize', resize);
    resize();

    function burst(count, palette, speedScale = 1, originYRatio = 0.42) {
      const rect = canvas.parentElement.getBoundingClientRect();
      const cx = rect.width / 2;
      const cy = rect.height * originYRatio;

      rings.push({
        x: cx,
        y: cy,
        r: 12,
        maxR: Math.max(rect.width, 260) * (0.45 + speedScale * 0.25),
        alpha: 0.9,
        color: palette[0]
      });

      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (2.5 + Math.random() * 8.5) * speedScale;
        list.push({
          x: cx + (Math.random() - 0.5) * 30,
          y: cy + (Math.random() - 0.5) * 20,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 1.5,
          size: 2.5 + Math.random() * 4.5,
          color: palette[Math.floor(Math.random() * palette.length)],
          life: 1,
          decay: 0.015 + Math.random() * 0.022
        });
      }
    }

    function loop() {
      const rect = canvas.parentElement.getBoundingClientRect();
      ctx.clearRect(0, 0, rect.width, rect.height);

      for (let i = rings.length - 1; i >= 0; i--) {
        const rg = rings[i];
        rg.r += (rg.maxR - rg.r) * 0.14;
        rg.alpha -= 0.045;
        if (rg.alpha <= 0) { rings.splice(i, 1); continue; }
        ctx.save();
        ctx.globalAlpha = rg.alpha;
        ctx.strokeStyle = rg.color;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.14; // gravity
        p.vx *= 0.985;
        p.life -= p.decay;
        if (p.life <= 0) { list.splice(i, 1); continue; }
        ctx.save();
        ctx.globalAlpha = p.life;
        ctx.fillStyle = p.color;
        ctx.shadowBlur = 10;
        ctx.shadowColor = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);

    return { burst };
  })();

  // === VISUAL FX HELPERS ===
  const appEl = document.getElementById('app');
  const flashEl = document.getElementById('flash-overlay');
  const shatterEl = document.getElementById('shatter-overlay');
  const blackoutEl = document.getElementById('blackout-overlay');
  const blackoutTextEl = document.getElementById('blackout-text');
  const totalScoreEl = document.getElementById('total-score');
  const subCalloutEl = document.getElementById('sub-callout');
  const mainCalloutEl = document.getElementById('main-callout');
  const gainCalloutEl = document.getElementById('gain-callout');
  const floatingLayerEl = document.getElementById('floating-layer');

  function sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
  }

  function flash(color, opacity = 0.65) {
    flashEl.style.transition = 'none';
    flashEl.style.background = color;
    flashEl.style.opacity = String(opacity);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        flashEl.style.transition = 'opacity 0.38s ease-out';
        flashEl.style.opacity = '0';
      });
    });
  }

  function shake(level = 'sm') {
    appEl.classList.remove('shake-sm', 'shake-md', 'shake-lg');
    void appEl.offsetWidth;
    appEl.classList.add(`shake-${level}`);
  }

  function spawnFloatText(text, color = '#fde047') {
    const el = document.createElement('div');
    el.className = 'float-num';
    el.textContent = text;
    el.style.color = color;
    el.style.left = `${44 + Math.random() * 12}%`;
    floatingLayerEl.appendChild(el);
    setTimeout(() => el.remove(), 800);
  }

  function popScore() {
    totalScoreEl.classList.remove('pop');
    void totalScoreEl.offsetWidth;
    totalScoreEl.classList.add('pop');
    setTimeout(() => totalScoreEl.classList.remove('pop'), 150);
  }

  // === CORE MATH ===
  function getContRate() {
    return UPG_CFG.cont.value(state.upg.cont);
  }

  function getBaseMult() {
    return UPG_CFG.mult.value(state.upg.mult);
  }

  function getHotRate() {
    return UPG_CFG.hot.value(state.upg.hot);
  }

  function getReviveRate() {
    return UPG_CFG.revive.value(state.upg.revive);
  }

  function getCurrentMultiplier(nextCombo = state.rushCount) {
    const base = getBaseMult();
    // Exponential rush scaling: every chain multiplies payout dramatically!
    const chainGrowth = Math.pow(1.62, Math.max(0, nextCombo - 1));
    const odMult = state.overdriveLeft > 0 ? 5 : 1;
    return base * chainGrowth * odMult * state.freezeBonusMult;
  }

  // === MAIN SPIN / LOTTERY LOOP ===
  async function handleSpin() {
    if (isBusy) return;
    isBusy = true;
    document.getElementById('btn-spin').disabled = true;

    AudioFX.leverOn();
    vibe(14);

    // Pre-determine outcome
    const contRate = getContRate() / 100;
    const hotRate = getHotRate() / 100;
    const reviveRate = getReviveRate() / 100;

    // In OVERDRIVE, hits are guaranteed! Otherwise roll continuation/hit rate
    const isOverdriveTurn = state.overdriveLeft > 0;
    const rawWin = isOverdriveTurn ? true : (Math.random() < contRate);

    // Special events on WIN
    const freezeChance = 0.018 + (state.upg.hot * 0.0045); // ~1.8% -> 8.5%
    const triggerFreeze = rawWin && Math.random() < freezeChance;
    const triggerOverdrive = rawWin && !triggerFreeze && !isOverdriveTurn && Math.random() < (hotRate * 0.55);
    const triggerSakibare = rawWin && (triggerFreeze || triggerOverdrive || Math.random() < hotRate);

    // Special event on MISS: REBORN!! (only when in RUSH or occasionally on normal miss)
    const triggerReborn = !rawWin && state.inRush && Math.random() < reviveRate;

    // 1. 先バレ演出（押した瞬間にキュイン＆赤フラッシュ！）
    if (triggerSakibare && !triggerFreeze) {
      AudioFX.kyuin();
      vibe([35, 25, 35, 25, 65]);
      flash('radial-gradient(circle, rgba(255,0,64,0.85), rgba(255,0,0,0.45))', 0.8);
      shake('md');
      subCalloutEl.textContent = '⚡ 先バレ発生!! 確定!? ⚡';
      subCalloutEl.className = 'sub-callout sakibare';
      mainCalloutEl.textContent = '激熱!!';
      mainCalloutEl.className = 'main-callout rainbow-text';
      Particles.burst(28, ['#ff0040', '#fde047', '#ffffff'], 1.15);
      await sleep(360);
    } else if (triggerFreeze) {
      // 2. プチュン（ブラックアウト・フリーズ）
      AudioFX.puchun();
      vibe([130]);
      blackoutTextEl.textContent = '';
      blackoutEl.classList.add('active');
      await sleep(1200); // 1.2秒の完全な静寂...

      // 大爆発レインボー!!
      const freezeBoost = 25 + Math.floor(Math.random() * 76); // 25x ~ 100x!!
      state.freezeBonusMult = Math.min(1e9, state.freezeBonusMult * freezeBoost);
      state.overdriveLeft = Math.max(state.overdriveLeft, 4);

      AudioFX.freezeExplosion();
      vibe([80, 30, 80, 30, 150, 40, 220]);
      blackoutTextEl.innerHTML = `<span class="main-callout rainbow-text" style="font-size:44px">BRAIN MELT!!</span><div style="font-size:24px;color:#fde047;margin-top:8px">倍率 ×${freezeBoost} (+${freezeBoost * 100}%)</div>`;
      await sleep(780);
      blackoutEl.classList.remove('active');
      flash('linear-gradient(135deg, #ff0080, #fde047, #00ffaa, #38bdf8)', 0.88);
      shake('lg');
      Particles.burst(95, ['#ff0080', '#fde047', '#00ffaa', '#38bdf8', '#c084fc', '#ffffff'], 1.75);
    } else {
      // 通常サクサク抽選（0.22秒）
      subCalloutEl.textContent = state.inRush ? 'RUSH 継続抽選中...' : '抽選中...';
      subCalloutEl.className = 'sub-callout';
      mainCalloutEl.textContent = '•••';
      mainCalloutEl.className = 'main-callout spinning';
      await sleep(220);
    }

    // 3. 結果反映
    if (rawWin) {
      applyWin({ triggerFreeze, triggerOverdrive, isOverdriveTurn });
    } else {
      // ハズレ表示
      AudioFX.miss();
      vibe(30);
      subCalloutEl.textContent = state.inRush ? `${state.rushCount}連で終了...` : 'ハズレ';
      subCalloutEl.className = 'sub-callout';
      mainCalloutEl.textContent = state.inRush ? 'END...' : 'MISS';
      mainCalloutEl.className = 'main-callout miss';
      gainCalloutEl.textContent = '\u00A0';

      if (triggerReborn) {
        // 4. 逆転復活演出（0.8秒後に画面割れ＋REBORN!!）
        await sleep(800);
        AudioFX.reborn();
        vibe([55, 35, 130, 30, 170]);
        shatterEl.classList.add('active');
        flash('rgba(255, 255, 255, 0.9)', 0.9);
        shake('lg');
        Particles.burst(75, ['#38bdf8', '#ff0080', '#fde047', '#ffffff'], 1.55);

        subCalloutEl.textContent = '💥 逆転復活!! RUSH継続!! 💥';
        subCalloutEl.className = 'sub-callout sakibare';
        mainCalloutEl.textContent = 'REBORN!!';
        mainCalloutEl.className = 'main-callout rainbow-text hit-pop';

        // 復活時はボーナス倍率付きでWIN扱い
        state.freezeBonusMult = Math.min(1e9, state.freezeBonusMult * 2.5);
        applyWin({ triggerFreeze: false, triggerOverdrive: false, isOverdriveTurn: false, isReborn: true });

        setTimeout(() => shatterEl.classList.remove('active'), 420);
      } else {
        // RUSH終了リセット
        state.inRush = false;
        state.rushCount = 0;
        state.overdriveLeft = 0;
        state.freezeBonusMult = 1;
        // 0点救済（初回でも少し貯まる）
        if (state.score < 10) {
          state.score += 5;
          gainCalloutEl.textContent = '+5 (救済ボーナス)';
        }
      }
    }

    if (state.score > state.bestScore) state.bestScore = state.score;
    if (state.rushCount > state.bestRush) state.bestRush = state.rushCount;

    saveState();
    render();
    isBusy = false;
    document.getElementById('btn-spin').disabled = false;
  }

  function applyWin({ triggerFreeze, triggerOverdrive, isOverdriveTurn, isReborn = false }) {
    state.inRush = true;
    state.rushCount += 1;

    if (triggerOverdrive) {
      state.overdriveLeft = 4;
    }

    const mult = getCurrentMultiplier(state.rushCount);
    const gain = Math.max(10, Math.floor(25 * mult));
    state.score += gain;

    if (isOverdriveTurn && !triggerFreeze && !triggerOverdrive) {
      state.overdriveLeft = Math.max(0, state.overdriveLeft - 1);
    }

    // Audio & Visual intensity scales with combo & zone
    if (!triggerFreeze && !isReborn) {
      AudioFX.rushHit(state.rushCount, state.overdriveLeft > 0);
      if (state.overdriveLeft > 0 || state.rushCount >= 8) {
        vibe([25, 20, 45]);
        shake('md');
        flash('rgba(253, 224, 71, 0.45)', 0.45);
        Particles.burst(42, ['#fde047', '#ff0080', '#38bdf8', '#ffffff'], 1.25);
      } else if (state.rushCount >= 3) {
        vibe([22, 18, 22]);
        shake('sm');
        Particles.burst(24, ['#fbbf24', '#ef4444', '#ffffff'], 0.95);
      } else {
        vibe(18);
        Particles.burst(14, ['#38bdf8', '#a855f7', '#ffffff'], 0.8);
      }
    }

    // Text callouts
    if (triggerFreeze) {
      subCalloutEl.textContent = '🌈 GOD FREEZE 降臨 🌈';
      mainCalloutEl.textContent = `${state.rushCount}連 RUSH!!`;
      mainCalloutEl.className = 'main-callout rainbow-text hit-pop';
    } else if (triggerOverdrive) {
      subCalloutEl.textContent = '🔥 上乗せ特化ゾーン突入!! 🔥';
      mainCalloutEl.textContent = 'OVERDRIVE!!';
      mainCalloutEl.className = 'main-callout rainbow-text hit-pop';
    } else if (isReborn) {
      // keep REBORN!! headline
    } else if (state.overdriveLeft > 0) {
      subCalloutEl.textContent = '⚡ OVERDRIVE 爆乗せ中!! ⚡';
      mainCalloutEl.textContent = `${state.rushCount}連!!`;
      mainCalloutEl.className = 'main-callout rainbow-text hit-pop';
    } else {
      subCalloutEl.textContent = state.rushCount === 1 ? 'RUSH 突入!!' : 'RUSH 継続!!';
      subCalloutEl.className = 'sub-callout';
      mainCalloutEl.textContent = `${state.rushCount}連 HIT!`;
      mainCalloutEl.className = state.rushCount >= 10 ? 'main-callout rainbow-text hit-pop' : 'main-callout hit-pop';
    }

    gainCalloutEl.textContent = `+${fmtNum(gain)}`;
    spawnFloatText(`+${fmtNum(gain)}`, state.overdriveLeft > 0 || triggerFreeze ? '#ff79c6' : '#fde047');
    popScore();
  }

  // === UPGRADE PURCHASE ===
  function buyUpgrade(key) {
    const cfg = UPG_CFG[key];
    const lv = state.upg[key];
    if (lv >= cfg.maxLv) return;
    const cost = cfg.cost(lv);
    if (state.score < cost) return;

    state.score -= cost;
    state.upg[key] += 1;
    AudioFX.upgrade();
    vibe(18);
    Particles.burst(16, ['#22d3ee', '#fde047', '#ffffff'], 0.85, 0.72);
    saveState();
    render();
  }

  // === RENDER UI ===
  function render() {
    // Theme mode
    appEl.classList.remove('mode-normal', 'mode-rush', 'mode-rainbow');
    if (state.overdriveLeft > 0 || state.freezeBonusMult > 1 || state.rushCount >= 10) {
      appEl.classList.add('mode-rainbow');
    } else if (state.inRush) {
      appEl.classList.add('mode-rush');
    } else {
      appEl.classList.add('mode-normal');
    }

    // Header
    totalScoreEl.textContent = fmtNum(state.score);
    document.getElementById('best-score').textContent = fmtNum(state.bestScore);
    document.getElementById('best-rush').textContent = state.bestRush;

    const btnSound = document.getElementById('btn-sound');
    btnSound.textContent = state.soundOn ? '🔊' : '🔇';
    btnSound.classList.toggle('off', !state.soundOn);

    const btnVibe = document.getElementById('btn-vibe');
    btnVibe.classList.toggle('off', !state.vibeOn);

    // Stage stats
    document.getElementById('stat-rate').textContent = `${getContRate().toFixed(1)}%`;
    document.getElementById('stat-rush').textContent = `${state.rushCount}連`;
    document.getElementById('stat-mult').textContent = `x${fmtNum(getCurrentMultiplier(Math.max(1, state.rushCount)))}`;

    const zoneEl = document.getElementById('zone-banner');
    if (state.overdriveLeft > 0) {
      zoneEl.textContent = `⚡ OVERDRIVE 確定上乗せ 残り ${state.overdriveLeft}回 ⚡`;
      zoneEl.classList.remove('hidden');
    } else if (state.freezeBonusMult > 1) {
      zoneEl.textContent = `🌈 FREEZE倍率 ×${fmtNum(state.freezeBonusMult)} 発動中 🌈`;
      zoneEl.classList.remove('hidden');
    } else {
      zoneEl.classList.add('hidden');
    }

    // Upgrades
    ['cont', 'mult', 'hot', 'revive'].forEach(key => {
      const cfg = UPG_CFG[key];
      const lv = state.upg[key];
      const isMax = lv >= cfg.maxLv;
      const curVal = cfg.value(lv);
      const nextVal = isMax ? curVal : cfg.value(lv + 1);
      const cost = isMax ? 0 : cfg.cost(lv);
      const canBuy = !isMax && state.score >= cost;

      document.getElementById(`lv-${key}`).textContent = isMax ? 'MAX' : `Lv.${lv}`;
      document.getElementById(`val-${key}`).textContent = isMax
        ? `${cfg.format(curVal)} (極)`
        : `${cfg.format(curVal)} → ${cfg.format(nextVal)}`;
      document.getElementById(`cost-${key}`).textContent = isMax ? 'MAX' : fmtNum(cost);

      const btn = document.querySelector(`.upg-btn[data-upg="${key}"]`);
      btn.disabled = !canBuy;
      btn.classList.toggle('affordable', canBuy);
      btn.classList.toggle('maxed', isMax);
    });

    // Spin button label
    const spinLabel = document.getElementById('spin-label');
    const spinSub = document.getElementById('spin-sub');
    if (state.overdriveLeft > 0) {
      spinLabel.textContent = 'OVERDRIVE!!';
      spinSub.textContent = '確定×5倍 上乗せループ連打!!';
    } else if (state.inRush) {
      spinLabel.textContent = 'CONTINUE!!';
      spinSub.textContent = `継続率 ${getContRate().toFixed(1)}% — 次の倍率へぶっ飛ばせ`;
    } else {
      spinLabel.textContent = 'PULL / SPIN';
      spinSub.textContent = '1タップで抽選＆脳汁ループ';
    }
  }

  // === EVENTS ===
  document.getElementById('btn-spin').addEventListener('click', handleSpin);

  document.getElementById('upgrades-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('.upg-btn');
    if (btn && !btn.disabled) buyUpgrade(btn.dataset.upg);
  });

  document.getElementById('btn-sound').addEventListener('click', () => {
    state.soundOn = !state.soundOn;
    saveState();
    render();
  });

  document.getElementById('btn-vibe').addEventListener('click', () => {
    state.vibeOn = !state.vibeOn;
    if (state.vibeOn) vibe(25);
    saveState();
    render();
  });

  document.getElementById('btn-reset').addEventListener('click', () => {
    if (!confirm('セーブデータ（BESTスコア・強化）をすべて初期化しますか？')) return;
    localStorage.removeItem(SAVE_KEY);
    state = defaultState();
    subCalloutEl.textContent = 'TAP TO MELT';
    subCalloutEl.className = 'sub-callout';
    mainCalloutEl.textContent = 'READY';
    mainCalloutEl.className = 'main-callout';
    gainCalloutEl.textContent = '\u00A0';
    render();
  });

  // Prevent iOS double-tap zoom & pinch zoom
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
  let lastTouchEnd = 0;
  document.addEventListener('touchend', (e) => {
    const now = Date.now();
    if (now - lastTouchEnd <= 280) e.preventDefault();
    lastTouchEnd = now;
  }, { passive: false });

  render();
})();
