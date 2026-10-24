/* ============================================================
 * 像素机甲对战 - Pixel Mech Battle
 * 核心游戏逻辑：渲染 / 物理 / 输入 / 战斗 / 动画
 * ============================================================ */

(() => {
  'use strict';

  // ---------- 画布与常量 ----------
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const W = canvas.width;   // 960
  const H = canvas.height;  // 540
  const GROUND_Y = 470;     // 地面 y 坐标（机甲脚底）
  const GRAVITY = 0.8;
  const MOVE_SPEED = 3.4;
  const JUMP_VELOCITY = -14;
  const P = 3;              // 像素放大倍数

  const MAX_HP = 100;
  const ATTACK_DAMAGE = 12;
  const ATTACK_COOLDOWN = 36;     // 帧
  const ATTACK_DURATION = 14;     // 攻击动画时长
  const ATTACK_ACTIVE = 6;        // 攻击判定生效帧
  const DEFEND_REDUCTION = 0.75;  // 防御减伤
  const HURT_DURATION = 14;
  const KNOCKBACK = 6;

  // ---------- 游戏状态 ----------
  const STATE = { MENU: 0, PLAYING: 1, PAUSED: 2, OVER: 3 };
  let gameState = STATE.MENU;
  let shake = 0;
  let frame = 0;

  // ---------- 输入 ----------
  const keys = {};
  window.addEventListener('keydown', (e) => {
    keys[e.key.toLowerCase()] = true;
    // 防止方向键 / 空格滚动页面
    if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(e.key.toLowerCase())) {
      e.preventDefault();
    }
    if (e.key === ' ') togglePause();
    if (e.key.toLowerCase() === 'r') resetGame();
  });
  window.addEventListener('keyup', (e) => {
    keys[e.key.toLowerCase()] = false;
  });

  // ---------- 机甲类 ----------
  class Mech {
    constructor(opts) {
      this.id = opts.id;
      this.name = opts.name;
      this.x = opts.x;
      this.y = GROUND_Y;
      this.vx = 0;
      this.vy = 0;
      this.facing = opts.facing; // 1 右, -1 左
      this.hp = MAX_HP;
      this.onGround = true;
      this.state = 'idle';       // idle / walk / jump / attack / defend / hurt
      this.stateTimer = 0;
      this.attackCd = 0;
      this.hitThisSwing = false;
      this.animTime = 0;
      // 配色
      this.color = opts.color;       // 主色
      this.colorDark = opts.colorDark;
      this.colorLight = opts.colorLight;
      this.visor = opts.visor;
    }

    get width() { return 42; }
    get height() { return 66; }

    // 攻击判定盒（前方）
    getAttackBox() {
      const reach = 46;
      const w = reach;
      const h = 28;
      const x = this.facing === 1 ? this.x + 6 : this.x - 6 - w;
      const y = this.y - 44;
      return { x, y, w, h };
    }

    // 受击盒
    getHurtBox() {
      return {
        x: this.x - 18,
        y: this.y - this.height,
        w: 36,
        h: this.height,
      };
    }

    update(opponent) {
      this.animTime += 1;
      if (this.attackCd > 0) this.attackCd--;
      if (this.stateTimer > 0) {
        this.stateTimer--;
        if (this.stateTimer === 0 && (this.state === 'attack' || this.state === 'hurt')) {
          this.state = 'idle';
          this.hitThisSwing = false;
        }
      }

      const isHurt = this.state === 'hurt';
      const isAttacking = this.state === 'attack';
      const isDefending = this.state === 'defend';

      // ---- 输入（受伤时不可操作，攻击时不可移动）----
      let move = 0;
      if (!isHurt && !isAttacking) {
        if (this.id === 1) {
          if (keys['a']) move = -1;
          if (keys['d']) move = 1;
          if (keys['w'] && this.onGround) this.vy = JUMP_VELOCITY;
          if (keys['j'] && this.attackCd === 0) this.startAttack();
          if (keys['k'] && this.onGround) this.state = 'defend';
          else if (this.state === 'defend') this.state = 'idle';
        } else {
          if (keys['arrowleft']) move = -1;
          if (keys['arrowright']) move = 1;
          if (keys['arrowup'] && this.onGround) this.vy = JUMP_VELOCITY;
          if (keys['1'] && this.attackCd === 0) this.startAttack();
          if (keys['2'] && this.onGround) this.state = 'defend';
          else if (this.state === 'defend') this.state = 'idle';
        }
      }

      // ---- 移动 ----
      if (this.state === 'defend' || this.state === 'attack') {
        this.vx = 0;
      } else if (isHurt) {
        // 击退中保持 vx
      } else {
        this.vx = move * MOVE_SPEED;
        if (move !== 0) this.facing = move;
      }

      // 状态标记（攻击/受伤/防御时不覆盖）
      if (!isHurt && this.state !== 'attack' && this.state !== 'defend') {
        if (!this.onGround) this.state = 'jump';
        else if (move !== 0) this.state = 'walk';
        else this.state = 'idle';
      }

      // ---- 物理 ----
      this.x += this.vx;
      this.vy += GRAVITY;
      this.y += this.vy;

      // 地面
      if (this.y >= GROUND_Y) {
        this.y = GROUND_Y;
        this.vy = 0;
        this.onGround = true;
      } else {
        this.onGround = false;
      }

      // 边界
      this.x = Math.max(24, Math.min(W - 24, this.x));

      // 面向对手（非移动时朝向最近敌人）
      if (move === 0 && !isAttacking && !isHurt && this.onGround && this.state !== 'defend') {
        this.facing = opponent.x > this.x ? 1 : -1;
      }

      // ---- 攻击判定 ----
      if (isAttacking && this.stateTimer === ATTACK_DURATION - ATTACK_ACTIVE && !this.hitThisSwing) {
        const box = this.getAttackBox();
        const obox = opponent.getHurtBox();
        if (rectOverlap(box, obox)) {
          opponent.takeHit(this.facing);
          this.hitThisSwing = true;
        }
      }
    }

    startAttack() {
      this.state = 'attack';
      this.stateTimer = ATTACK_DURATION;
      this.attackCd = ATTACK_COOLDOWN;
      this.hitThisSwing = false;
    }

    takeHit(fromFacing) {
      const defending = this.state === 'defend';
      let dmg = ATTACK_DAMAGE;
      if (defending) dmg = Math.round(dmg * (1 - DEFEND_REDUCTION));
      this.hp = Math.max(0, this.hp - dmg);
      this.state = 'hurt';
      this.stateTimer = HURT_DURATION;
      this.vx = fromFacing * KNOCKBACK * (defending ? 0.4 : 1);
      this.vy = -3;
      shake = defending ? 4 : 10;
      spawnHitSpark(this.x - fromFacing * 14, this.y - 36, defending);
      if (defending) spawnShieldBlock(this.x, this.y - 36);
    }
  }

  // ---------- 特效 ----------
  const sparks = [];
  function spawnHitSpark(x, y, blocked) {
    const count = blocked ? 4 : 10;
    for (let i = 0; i < count; i++) {
      sparks.push({
        x, y,
        vx: (Math.random() - 0.5) * 6,
        vy: (Math.random() - 1) * 5,
        life: 16 + Math.random() * 8,
        color: blocked ? '#9be7ff' : (Math.random() < 0.5 ? '#ffce4a' : '#ff6b6b'),
        size: 2 + Math.floor(Math.random() * 2),
      });
    }
  }
  function spawnShieldBlock(x, y) {
    sparks.push({ x, y, vx: 0, vy: 0, life: 10, color: '#9be7ff', size: 0, shield: true });
  }
  function updateSparks() {
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.x += s.vx;
      s.y += s.vy;
      s.vy += 0.3;
      s.life--;
      if (s.life <= 0) sparks.splice(i, 1);
    }
  }

  // ---------- 工具 ----------
  function rectOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  // ---------- 玩家 ----------
  let p1, p2;
  function createPlayers() {
    p1 = new Mech({
      id: 1, name: 'RED', x: 260, facing: 1,
      color: '#e74c3c', colorDark: '#922b21', colorLight: '#ff7b6b', visor: '#ffe066',
    });
    p2 = new Mech({
      id: 2, name: 'BLUE', x: 700, facing: -1,
      color: '#3498db', colorDark: '#1f5f8b', colorLight: '#5dade2', visor: '#74e0ff',
    });
  }

  // ---------- 背景 ----------
  // 预生成像素星星与建筑
  const stars = Array.from({ length: 60 }, () => ({
    x: Math.random() * W, y: Math.random() * 260, s: Math.random() < 0.3 ? 2 : 1, t: Math.random() * 100,
  }));
  const buildings = [];
  {
    let bx = 0;
    while (bx < W) {
      const bw = 30 + Math.floor(Math.random() * 50);
      const bh = 60 + Math.floor(Math.random() * 120);
      buildings.push({ x: bx, w: bw, h: bh, color: Math.random() < 0.5 ? '#1b1b35' : '#222244' });
      bx += bw + 4;
    }
  }

  function drawBackground() {
    // 天空渐变
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0b0b1f');
    g.addColorStop(0.5, '#2a1a3e');
    g.addColorStop(1, '#3d2a4a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // 星星
    for (const s of stars) {
      const tw = 0.5 + 0.5 * Math.sin(frame * 0.05 + s.t);
      ctx.globalAlpha = tw;
      ctx.fillStyle = '#fff';
      ctx.fillRect(s.x, s.y, s.s, s.s);
    }
    ctx.globalAlpha = 1;

    // 月亮
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath();
    ctx.arc(820, 90, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3d2a4a';
    ctx.beginPath();
    ctx.arc(805, 82, 30, 0, Math.PI * 2);
    ctx.fill();

    // 远景建筑
    for (const b of buildings) {
      ctx.fillStyle = b.color;
      ctx.fillRect(b.x, GROUND_Y - b.h, b.w, b.h);
      // 窗户
      ctx.fillStyle = '#ffce4a';
      for (let wy = GROUND_Y - b.h + 8; wy < GROUND_Y - 8; wy += 12) {
        for (let wx = b.x + 6; wx < b.x + b.w - 6; wx += 10) {
          if ((wx + wy) % 3 === 0) ctx.fillRect(wx, wy, 3, 4);
        }
      }
    }

    // 地面
    ctx.fillStyle = '#2c2c3e';
    ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);
    // 地面高光条纹
    ctx.fillStyle = '#3d3d55';
    ctx.fillRect(0, GROUND_Y, W, 3);
    // 地面像素纹理
    ctx.fillStyle = '#1f1f2e';
    for (let gx = 0; gx < W; gx += 16) {
      ctx.fillRect(gx, GROUND_Y + 10, 8, 3);
      ctx.fillRect(gx + 4, GROUND_Y + 26, 6, 2);
    }
    // 地面警示线
    ctx.fillStyle = '#ffce4a';
    for (let gx = 0; gx < W; gx += 32) {
      ctx.fillRect(gx, GROUND_Y + 4, 16, 2);
    }
  }

  // ---------- 机甲绘制 ----------
  function px(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  function drawMech(m) {
    const c = m.color, cd = m.colorDark, cl = m.colorLight, vis = m.visor;
    const blink = m.state === 'hurt' && frame % 4 < 2;

    ctx.save();
    // 阴影
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(m.x, GROUND_Y + 2, 22, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(m.x, m.y);
    if (m.facing === -1) ctx.scale(-1, 1);

    if (blink) ctx.globalAlpha = 0.5;

    // 腿部动画（行走时摆动；跳跃时收起；受伤时倾斜）
    let legA = 0, legB = 0;
    if (m.state === 'walk') {
      const s = Math.sin(m.animTime * 0.4);
      legA = s * 4;
      legB = -s * 4;
    } else if (m.state === 'jump') {
      legA = 3; legB = -2;
    } else if (m.state === 'hurt') {
      legA = -2; legB = 2;
    }

    // ===== 腿 =====
    // 后腿
    px(-10, -22 + legB, 9, 22, cd);
    px(-10, -22 + legB, 9, 4, c);
    px(-12, -4 + legB, 13, 4, '#1a1a2a'); // 脚
    // 前腿
    px(1, -22 + legA, 9, 22, c);
    px(1, -22 + legA, 9, 4, cl);
    px(-2, -4 + legA, 13, 4, '#1a1a2a');  // 脚

    // ===== 躯干 =====
    // 主体
    px(-15, -50, 30, 30, c);
    // 顶部高光
    px(-15, -50, 30, 4, cl);
    // 底部阴影
    px(-15, -24, 30, 4, cd);
    // 侧阴影
    px(-15, -50, 4, 30, cd);
    px(11, -50, 4, 30, cd);
    // 胸甲中线
    px(-2, -46, 4, 22, cd);
    // 驾驶舱（玻璃）
    px(-8, -44, 16, 12, '#0a0a1a');
    px(-7, -43, 14, 10, vis);
    px(-6, -42, 12, 3, '#ffffff');
    // 胸口核心
    px(-3, -30, 6, 6, '#ffce4a');
    px(-2, -29, 4, 4, '#fff4c2');

    // ===== 肩甲 =====
    px(-18, -50, 6, 14, cd);
    px(12, -50, 6, 14, cd);
    px(-18, -50, 6, 3, cl);
    px(12, -50, 6, 3, cl);

    // ===== 头部 =====
    px(-9, -64, 18, 14, c);
    px(-9, -64, 18, 3, cl);
    px(-9, -54, 18, 4, cd);
    // 天线
    px(2, -70, 2, 6, cd);
    px(1, -72, 4, 3, '#ff6b6b');
    // 面甲 / 护目镜
    px(-7, -60, 14, 5, '#0a0a1a');
    px(-6, -59, 12, 3, vis);
    px(3, -59, 3, 3, '#fff');

    // ===== 手臂与武器 =====
    const atk = m.state === 'attack';
    const atkProg = atk ? 1 - m.stateTimer / ATTACK_DURATION : 0;
    const armExtend = atk ? Math.sin(atkProg * Math.PI) * 22 : 0;

    // 后臂
    px(-20, -46, 7, 16, cd);
    px(-20, -46, 7, 3, cl);

    // 前臂（持武器）
    const armX = 12;
    px(armX, -46, 7, 16, c);
    px(armX, -46, 7, 3, cl);

    // 武器（能量剑 / 拳刃）
    if (atk) {
      // 挥砍：武器前伸
      const wx = armX + 7 + armExtend;
      const wy = -44;
      // 剑柄
      px(wx, wy, 6, 10, '#555');
      // 剑刃
      px(wx + 6, wy - 2, 24, 6, '#b0e0ff');
      px(wx + 6, wy - 1, 24, 2, '#ffffff');
      px(wx + 28, wy - 4, 4, 10, '#e0f7ff');
      // 挥砍光弧
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = vis;
      ctx.fillRect(wx + 10, wy - 10, 20, 3);
      ctx.globalAlpha = blink ? 0.5 : 1;
    } else {
      // 静止武器（背在身侧）
      px(armX + 6, -48, 4, 20, '#555');
      px(armX + 5, -50, 6, 4, '#888');
    }

    // ===== 防御：能量护盾 =====
    if (m.state === 'defend') {
      ctx.globalAlpha = 0.6 + 0.2 * Math.sin(frame * 0.3);
      ctx.strokeStyle = '#9be7ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(8, -34, 30, 40, 0, -Math.PI / 2.2, Math.PI / 2.2);
      ctx.stroke();
      ctx.globalAlpha = 0.15;
      ctx.fillStyle = '#9be7ff';
      ctx.beginPath();
      ctx.ellipse(8, -34, 28, 38, 0, -Math.PI / 2.2, Math.PI / 2.2);
      ctx.fill();
      ctx.globalAlpha = blink ? 0.5 : 1;
    }

    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawSparks() {
    for (const s of sparks) {
      if (s.shield) {
        ctx.globalAlpha = s.life / 10;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 30 - s.life * 2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = s.color;
        ctx.fillRect(s.x, s.y, s.size * P * 0.5, s.size * P * 0.5);
      }
    }
  }

  // ---------- HUD 更新 ----------
  const hp1El = document.getElementById('hp1');
  const hp2El = document.getElementById('hp2');
  function updateHUD() {
    hp1El.style.width = (p1.hp / MAX_HP * 100) + '%';
    hp2El.style.width = (p2.hp / MAX_HP * 100) + '%';
  }

  // ---------- 胜负 ----------
  function checkWin() {
    if (p1.hp <= 0 || p2.hp <= 0) {
      gameState = STATE.OVER;
      const winner = p1.hp <= 0 ? 'P2 · BLUE MECH' : 'P1 · RED MECH';
      showOverlay(winner + ' 获胜！', '按 R 或点击按钮重新开始', '再战一局');
    }
  }

  // ---------- 主循环 ----------
  function loop() {
    frame++;

    // 屏幕震动
    let sx = 0, sy = 0;
    if (shake > 0) {
      sx = (Math.random() - 0.5) * shake;
      sy = (Math.random() - 0.5) * shake;
      shake *= 0.85;
      if (shake < 0.5) shake = 0;
    }

    ctx.save();
    ctx.translate(sx, sy);
    drawBackground();

    if (gameState === STATE.PLAYING || gameState === STATE.OVER) {
      if (gameState === STATE.PLAYING) {
        p1.update(p2);
        p2.update(p1);
        checkWin();
      }
      // 让靠后的机甲先画（简单的深度排序）
      const order = p1.x < p2.x ? [p1, p2] : [p2, p1];
      for (const m of order) drawMech(m);
      updateSparks();
      drawSparks();
      updateHUD();
    }

    ctx.restore();

    requestAnimationFrame(loop);
  }

  // ---------- 流程控制 ----------
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlayTitle');
  const overlaySub = document.getElementById('overlaySub');
  const startBtn = document.getElementById('startBtn');

  function showOverlay(title, sub, btnText) {
    overlayTitle.textContent = title;
    overlaySub.textContent = sub;
    startBtn.textContent = btnText;
    overlay.classList.remove('hidden');
  }
  function hideOverlay() { overlay.classList.add('hidden'); }

  function startGame() {
    createPlayers();
    sparks.length = 0;
    shake = 0;
    gameState = STATE.PLAYING;
    hideOverlay();
    updateHUD();
  }

  function resetGame() {
    if (gameState === STATE.MENU) return;
    startGame();
  }

  function togglePause() {
    if (gameState === STATE.MENU || gameState === STATE.OVER) {
      startGame();
    } else if (gameState === STATE.PLAYING) {
      gameState = STATE.PAUSED;
      showOverlay('已暂停', '按空格继续', '继续战斗');
    } else if (gameState === STATE.PAUSED) {
      gameState = STATE.PLAYING;
      hideOverlay();
    }
  }

  startBtn.addEventListener('click', () => {
    if (gameState === STATE.PAUSED) {
      gameState = STATE.PLAYING;
      hideOverlay();
    } else {
      startGame();
    }
  });

  // ---------- 启动 ----------
  createPlayers();
  updateHUD();
  loop();
})();
