/**
 * RustSketch — Collaborative Whiteboard Client
 * High-performance vector drawing, multi-room WebSocket synchronization, and multiplayer cursors.
 */

(function () {
  'use strict';

  // 1. App State & User Configuration
  const ANIMAL_NAMES = ['Fox', 'Panda', 'Falcon', 'Otter', 'Lynx', 'Koala', 'Hawk', 'Wolf', 'Badger', 'Tiger'];
  const USER_COLORS = ['#ef4444', '#f97316', '#eab308', '#10b981', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899'];
  
  const myName = `${ANIMAL_NAMES[Math.floor(Math.random() * ANIMAL_NAMES.length)]} #${Math.floor(Math.random() * 90 + 10)}`;
  const myColor = USER_COLORS[Math.floor(Math.random() * USER_COLORS.length)];
  let myId = null;

  // Active room ID from URL hash (#room=...)
  function getRoomIdFromUrl() {
    const hash = window.location.hash.slice(1);
    const params = new URLSearchParams(hash);
    let room = params.get('room');
    if (!room) {
      room = 'sketch-' + Math.random().toString(36).substring(2, 7);
      window.location.hash = `room=${room}`;
    }
    return room;
  }

  let currentRoomId = getRoomIdFromUrl();

  // Whiteboard Canvas State
  let elements = []; // All finalized DrawElements
  let currentTool = 'pen';
  let currentColor = '#e2e8f0';
  let currentWidth = 4;
  let currentFill = 'none';

  // Camera & Infinite Canvas Viewport State
  const camera = {
    x: 0,        // Pan offset X (in screen px)
    y: 0,        // Pan offset Y (in screen px)
    zoom: 1.0,   // Zoom scale factor (0.1 to 5.0)
  };
  let isPanning = false;
  let panStartPoint = { x: 0, y: 0 };
  let isSpacePressed = false;

  let isDrawing = false;
  let startPoint = { x: 0, y: 0 };
  let currentStrokePoints = [];

  // Remote cursors state map: id -> { el, x, y, name, color }
  const remoteCursors = new Map();

  // 2. DOM Elements
  const canvasContainer = document.getElementById('canvasContainer');
  const mainCanvas = document.getElementById('mainCanvas');
  const previewCanvas = document.getElementById('previewCanvas');
  const mainCtx = mainCanvas.getContext('2d');
  const previewCtx = previewCanvas.getContext('2d');
  const cursorsLayer = document.getElementById('cursorsLayer');
  const reactionsLayer = document.getElementById('reactionsLayer');
  const reactionToggleBtn = document.getElementById('reactionToggleBtn');
  const emojiReactionBar = document.getElementById('emojiReactionBar');
  const emojiReactionBtns = document.querySelectorAll('.emoji-reaction-btn');

  const undoBtn = document.getElementById('undoBtn');
  const redoBtn = document.getElementById('redoBtn');
  const zoomControls = document.getElementById('zoomControls');
  const zoomResetBtn = document.getElementById('zoomResetBtn');
  const zoomInBtn = document.getElementById('zoomInBtn');
  const zoomOutBtn = document.getElementById('zoomOutBtn');
  const roomNameDisplay = document.getElementById('roomNameDisplay');
  const statusDot = document.getElementById('statusDot');
  const shareBtn = document.getElementById('shareBtn');
  const copyRoomBtn = document.getElementById('copyRoomBtn');
  const exportBtn = document.getElementById('exportBtn');
  const exportMenu = document.getElementById('exportMenu');
  const exportJsonBtn = document.getElementById('exportJsonBtn');
  const exportPngBtn = document.getElementById('exportPngBtn');
  const importFileInput = document.getElementById('importFileInput');
  const clearBtn = document.getElementById('clearBtn');
  const customColorPicker = document.getElementById('customColorPicker');

  const myColorDot = document.getElementById('myColorDot');
  const myNameLabel = document.getElementById('myNameLabel');
  const toastContainer = document.getElementById('toastContainer');

  // Set user badge
  myColorDot.style.backgroundColor = myColor;
  myNameLabel.textContent = `${myName} (You)`;
  roomNameDisplay.textContent = currentRoomId;

  // 3. Canvas Resizing with Retina (DPI) Scaling
  function resizeCanvases() {
    const dpr = window.devicePixelRatio || 1;
    const width = window.innerWidth;
    const height = window.innerHeight;

    mainCanvas.width = width * dpr;
    mainCanvas.height = height * dpr;
    mainCanvas.style.width = `${width}px`;
    mainCanvas.style.height = `${height}px`;

    previewCanvas.width = width * dpr;
    previewCanvas.height = height * dpr;
    previewCanvas.style.width = `${width}px`;
    previewCanvas.style.height = `${height}px`;

    mainCtx.scale(dpr, dpr);
    previewCtx.scale(dpr, dpr);

    renderMainCanvas();
  }

  window.addEventListener('resize', resizeCanvases);

  // 4. WebSocket Client & Reconnection
  let ws = null;
  let reconnectAttempts = 0;

  function connectWebSocket() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/${encodeURIComponent(currentRoomId)}`;

    ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      statusDot.className = 'status-dot connected';
      statusDot.title = 'Connected';
      reconnectAttempts = 0;
      showToast(`Connected to room ${currentRoomId}`);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        handleServerMessage(msg);
      } catch (err) {
        console.error('Error handling WS message:', err);
      }
    };

    ws.onclose = () => {
      statusDot.className = 'status-dot disconnected';
      statusDot.title = 'Disconnected';
      const timeout = Math.min(1000 * Math.pow(2, reconnectAttempts), 10000);
      reconnectAttempts++;
      setTimeout(connectWebSocket, timeout);
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  function sendWS(data) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(data));
    }
  }

  // Handle incoming server messages
  function handleServerMessage(msg) {
    switch (msg.type) {
      case 'room_sync':
        myId = msg.your_id;
        elements = msg.elements || [];
        renderMainCanvas();
        break;

      case 'element_added':
        // Avoid duplicate if already exists locally
        if (!elements.some(e => e.id === msg.element.id)) {
          elements.push(msg.element);
          renderMainCanvas();
        }
        break;

      case 'element_deleted':
        elements = elements.filter(e => e.id !== msg.id);
        renderMainCanvas();
        break;

      case 'room_cleared':
        elements = [];
        renderMainCanvas();
        showToast('Canvas cleared by peer');
        break;

      case 'elements_replaced':
        elements = msg.elements || [];
        renderMainCanvas();
        showToast('Whiteboard imported from file');
        break;

      case 'peer_cursor':
        if (msg.id !== myId) {
          updatePeerCursor(msg.id, msg.name, msg.color, msg.x, msg.y);
        }
        break;

      case 'peer_disconnected':
        removePeerCursor(msg.id);
        break;

      case 'peer_emoji_reaction': {
        const peer = remoteCursors.get(msg.id);
        const name = peer ? peer.name : 'Collaborator';
        const color = peer ? peer.color : '#6366f1';
        const screenPos = worldToScreen(msg.x, msg.y);
        spawnFloatingEmoji(msg.emoji, screenPos.x, screenPos.y, name, color);
        break;
      }
    }
  }

  // 5. Remote Cursors Management with World Coordinates
  function updatePeerCursor(id, name, color, worldX, worldY) {
    let cursor = remoteCursors.get(id);
    if (!cursor) {
      const el = document.createElement('div');
      el.className = 'peer-cursor';
      el.innerHTML = `
        <svg width="20" height="20" viewBox="0 0 24 24" fill="${color}" stroke="#ffffff" stroke-width="1.5">
          <polygon points="3 3 10 21 13 14 20 11 3 3"/>
        </svg>
        <span class="peer-cursor-label" style="background-color: ${color};">${name}</span>
      `;
      cursorsLayer.appendChild(el);
      cursor = { el, worldX, worldY, name, color };
      remoteCursors.set(id, cursor);
    }
    cursor.worldX = worldX;
    cursor.worldY = worldY;
    const screenPos = worldToScreen(worldX, worldY);
    cursor.el.style.transform = `translate(${screenPos.x}px, ${screenPos.y}px)`;
  }

  function updateRemoteCursorsScreenPositions() {
    remoteCursors.forEach(cursor => {
      const screenPos = worldToScreen(cursor.worldX, cursor.worldY);
      cursor.el.style.transform = `translate(${screenPos.x}px, ${screenPos.y}px)`;
    });
  }

  function removePeerCursor(id) {
    const cursor = remoteCursors.get(id);
    if (cursor) {
      cursor.el.remove();
      remoteCursors.delete(id);
    }
  }

  // Track mouse coordinates for live cursor & emoji bursts
  let currentMouseX = window.innerWidth / 2;
  let currentMouseY = window.innerHeight / 2;
  let lastCursorSend = 0;

  window.addEventListener('mousemove', (e) => {
    currentMouseX = e.clientX;
    currentMouseY = e.clientY;

    const now = performance.now();
    if (now - lastCursorSend > 35) {
      const world = screenToWorld(e.clientX, e.clientY);
      sendWS({
        type: 'cursor_move',
        x: world.x,
        y: world.y,
        name: myName,
        color: myColor,
      });
      lastCursorSend = now;
    }
  });

  // 6. Vector Element Rendering Engine
  function drawSingleElement(ctx, el) {
    ctx.save();
    ctx.strokeStyle = el.color;
    ctx.fillStyle = el.color;
    ctx.lineWidth = el.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const points = el.points;
    if (!points || points.length === 0) {
      ctx.restore();
      return;
    }

    switch (el.tool) {
      case 'pen':
        if (points.length === 1) {
          ctx.beginPath();
          ctx.arc(points[0].x, points[0].y, el.width / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(points[0].x, points[0].y);
          for (let i = 1; i < points.length; i++) {
            ctx.lineTo(points[i].x, points[i].y);
          }
          ctx.stroke();
        }
        break;

      case 'line':
        if (points.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(points[0].x, points[0].y);
          ctx.lineTo(points[1].x, points[1].y);
          ctx.stroke();
        }
        break;

      case 'arrow':
        if (points.length >= 2) {
          const from = points[0];
          const to = points[1];
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(to.x, to.y);
          ctx.stroke();

          // Arrowhead
          const angle = Math.atan2(to.y - from.y, to.x - from.x);
          const headLen = Math.max(12, el.width * 3);
          ctx.beginPath();
          ctx.moveTo(to.x, to.y);
          ctx.lineTo(to.x - headLen * Math.cos(angle - Math.PI / 6), to.y - headLen * Math.sin(angle - Math.PI / 6));
          ctx.moveTo(to.x, to.y);
          ctx.lineTo(to.x - headLen * Math.cos(angle + Math.PI / 6), to.y - headLen * Math.sin(angle + Math.PI / 6));
          ctx.stroke();
        }
        break;

      case 'rectangle':
        if (points.length >= 2) {
          const x = Math.min(points[0].x, points[1].x);
          const y = Math.min(points[0].y, points[1].y);
          const w = Math.abs(points[1].x - points[0].x);
          const h = Math.abs(points[1].y - points[0].y);

          if (el.fill === 'solid') {
            ctx.fillRect(x, y, w, h);
          } else if (el.fill === 'semi') {
            ctx.save();
            ctx.globalAlpha = 0.2;
            ctx.fillRect(x, y, w, h);
            ctx.restore();
          }
          ctx.strokeRect(x, y, w, h);
        }
        break;

      case 'ellipse':
        if (points.length >= 2) {
          const cx = (points[0].x + points[1].x) / 2;
          const cy = (points[0].y + points[1].y) / 2;
          const rx = Math.abs(points[1].x - points[0].x) / 2;
          const ry = Math.abs(points[1].y - points[0].y) / 2;

          ctx.beginPath();
          ctx.ellipse(cx, cy, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, Math.PI * 2);
          if (el.fill === 'solid') {
            ctx.fill();
          } else if (el.fill === 'semi') {
            ctx.save();
            ctx.globalAlpha = 0.2;
            ctx.fill();
            ctx.restore();
          }
          ctx.stroke();
        }
        break;

      case 'text':
        if (points.length >= 1 && el.text) {
          const fontSize = Math.max(16, el.width * 5);
          ctx.font = `bold ${fontSize}px 'Inter', sans-serif`;
          ctx.textBaseline = 'top';
          const lines = el.text.split('\n');
          const lineHeight = fontSize * 1.25;
          for (let i = 0; i < lines.length; i++) {
            ctx.fillText(lines[i], points[0].x, points[0].y + i * lineHeight);
          }
        }
        break;

      case 'diamond':
        if (points.length >= 2) {
          const x = Math.min(points[0].x, points[1].x);
          const y = Math.min(points[0].y, points[1].y);
          const w = Math.abs(points[1].x - points[0].x);
          const h = Math.abs(points[1].y - points[0].y);
          ctx.beginPath();
          ctx.moveTo(x + w / 2, y);
          ctx.lineTo(x + w, y + h / 2);
          ctx.lineTo(x + w / 2, y + h);
          ctx.lineTo(x, y + h / 2);
          ctx.closePath();
          if (el.fill === 'solid') {
            ctx.fill();
          } else if (el.fill === 'semi') {
            ctx.save();
            ctx.globalAlpha = 0.2;
            ctx.fill();
            ctx.restore();
          }
          ctx.stroke();
        }
        break;

      case 'database':
        if (points.length >= 2) {
          const x = Math.min(points[0].x, points[1].x);
          const y = Math.min(points[0].y, points[1].y);
          const w = Math.abs(points[1].x - points[0].x);
          const h = Math.abs(points[1].y - points[0].y);
          const ry = Math.min(18, Math.max(4, h * 0.18));
          const cx = x + w / 2;

          ctx.beginPath();
          ctx.moveTo(x, y + ry);
          ctx.lineTo(x, y + h - ry);
          ctx.ellipse(cx, y + h - ry, Math.max(0.1, w / 2), ry, 0, 0, Math.PI);
          ctx.lineTo(x + w, y + ry);
          ctx.ellipse(cx, y + ry, Math.max(0.1, w / 2), ry, 0, 0, Math.PI, true);
          ctx.closePath();
          if (el.fill === 'solid') {
            ctx.fill();
          } else if (el.fill === 'semi') {
            ctx.save();
            ctx.globalAlpha = 0.2;
            ctx.fill();
            ctx.restore();
          }
          ctx.stroke();

          // Top cylinder cap
          ctx.beginPath();
          ctx.ellipse(cx, y + ry, Math.max(0.1, w / 2), ry, 0, 0, Math.PI * 2);
          ctx.stroke();

          // Mid divider ring for database look
          if (h > ry * 3) {
            ctx.beginPath();
            ctx.ellipse(cx, y + h * 0.5, Math.max(0.1, w / 2), ry, 0, 0, Math.PI);
            ctx.stroke();
          }
        }
        break;

      case 'cloud':
        if (points.length >= 2) {
          const x = Math.min(points[0].x, points[1].x);
          const y = Math.min(points[0].y, points[1].y);
          const w = Math.abs(points[1].x - points[0].x);
          const h = Math.abs(points[1].y - points[0].y);

          ctx.beginPath();
          ctx.moveTo(x + w * 0.25, y + h * 0.75);
          ctx.bezierCurveTo(x - w * 0.05, y + h * 0.75, x - w * 0.05, y + h * 0.45, x + w * 0.15, y + h * 0.4);
          ctx.bezierCurveTo(x + w * 0.1, y + h * 0.1, x + w * 0.45, y + h * 0.05, x + w * 0.5, y + h * 0.3);
          ctx.bezierCurveTo(x + w * 0.65, y + h * 0.08, x + w * 0.95, y + h * 0.2, x + w * 0.88, y + h * 0.45);
          ctx.bezierCurveTo(x + w * 1.05, y + h * 0.5, x + w * 1.05, y + h * 0.8, x + w * 0.75, y + h * 0.78);
          ctx.closePath();

          if (el.fill === 'solid') {
            ctx.fill();
          } else if (el.fill === 'semi') {
            ctx.save();
            ctx.globalAlpha = 0.2;
            ctx.fill();
            ctx.restore();
          }
          ctx.stroke();
        }
        break;

      case 'card':
        if (points.length >= 2) {
          const x = Math.min(points[0].x, points[1].x);
          const y = Math.min(points[0].y, points[1].y);
          const w = Math.abs(points[1].x - points[0].x);
          const h = Math.abs(points[1].y - points[0].y);
          const headerH = Math.min(26, Math.max(12, h * 0.22));

          ctx.beginPath();
          if (ctx.roundRect) {
            ctx.roundRect(x, y, w, h, 8);
          } else {
            ctx.rect(x, y, w, h);
          }
          if (el.fill === 'solid') {
            ctx.fill();
          } else if (el.fill === 'semi') {
            ctx.save();
            ctx.globalAlpha = 0.2;
            ctx.fill();
            ctx.restore();
          }
          ctx.stroke();

          // Header separator line
          ctx.beginPath();
          ctx.moveTo(x, y + headerH);
          ctx.lineTo(x + w, y + headerH);
          ctx.stroke();

          // 3 window/card dots
          const dotRadius = Math.min(3.5, headerH * 0.22);
          const dotY = y + headerH / 2;
          ctx.save();
          ctx.fillStyle = '#ef4444';
          ctx.beginPath(); ctx.arc(x + 14, dotY, dotRadius, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#eab308';
          ctx.beginPath(); ctx.arc(x + 24, dotY, dotRadius, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#10b981';
          ctx.beginPath(); ctx.arc(x + 34, dotY, dotRadius, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
        break;

      case 'sticky':
        if (points.length >= 2) {
          const x = Math.min(points[0].x, points[1].x);
          const y = Math.min(points[0].y, points[1].y);
          const w = Math.abs(points[1].x - points[0].x);
          const h = Math.abs(points[1].y - points[0].y);
          const fold = Math.min(22, w * 0.2, h * 0.2);

          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + w, y);
          ctx.lineTo(x + w, y + h - fold);
          ctx.lineTo(x + w - fold, y + h);
          ctx.lineTo(x, y + h);
          ctx.closePath();

          ctx.save();
          ctx.fillStyle = el.fill === 'solid' ? el.color : 'rgba(254, 240, 138, 0.25)';
          ctx.fill();
          ctx.restore();
          ctx.stroke();

          // Fold corner flap
          ctx.beginPath();
          ctx.moveTo(x + w - fold, y + h);
          ctx.lineTo(x + w - fold, y + h - fold);
          ctx.lineTo(x + w, y + h - fold);
          ctx.closePath();
          ctx.save();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.15)';
          ctx.fill();
          ctx.restore();
          ctx.stroke();
        }
        break;

      case 'speech_bubble':
        if (points.length >= 2) {
          const x = Math.min(points[0].x, points[1].x);
          const y = Math.min(points[0].y, points[1].y);
          const w = Math.abs(points[1].x - points[0].x);
          const h = Math.abs(points[1].y - points[0].y);
          const tailH = Math.min(20, Math.max(8, h * 0.22));
          const bubbleH = h - tailH;

          ctx.beginPath();
          if (ctx.roundRect) {
            ctx.roundRect(x, y, w, bubbleH, 8);
          } else {
            ctx.rect(x, y, w, bubbleH);
          }
          // Pointer tail
          ctx.moveTo(x + w * 0.2, y + bubbleH);
          ctx.lineTo(x + w * 0.08, y + h);
          ctx.lineTo(x + w * 0.35, y + bubbleH);

          if (el.fill === 'solid') {
            ctx.fill();
          } else if (el.fill === 'semi') {
            ctx.save();
            ctx.globalAlpha = 0.2;
            ctx.fill();
            ctx.restore();
          }
          ctx.stroke();
        }
        break;

      case 'star':
        if (points.length >= 2) {
          const x = Math.min(points[0].x, points[1].x);
          const y = Math.min(points[0].y, points[1].y);
          const w = Math.abs(points[1].x - points[0].x);
          const h = Math.abs(points[1].y - points[0].y);
          const cx = x + w / 2;
          const cy = y + h / 2;
          const R = Math.min(w, h) / 2;
          const r = R * 0.45;
          const spikes = 5;

          ctx.beginPath();
          let rot = (Math.PI / 2) * 3;
          const step = Math.PI / spikes;
          ctx.moveTo(cx, cy - R);
          for (let i = 0; i < spikes; i++) {
            let sx = cx + Math.cos(rot) * R;
            let sy = cy + Math.sin(rot) * R;
            ctx.lineTo(sx, sy);
            rot += step;
            sx = cx + Math.cos(rot) * r;
            sy = cy + Math.sin(rot) * r;
            ctx.lineTo(sx, sy);
            rot += step;
          }
          ctx.lineTo(cx, cy - R);
          ctx.closePath();

          if (el.fill === 'solid') {
            ctx.fill();
          } else if (el.fill === 'semi') {
            ctx.save();
            ctx.globalAlpha = 0.2;
            ctx.fill();
            ctx.restore();
          }
          ctx.stroke();
        }
        break;
    }

    ctx.restore();
  }

  function updateGridStyle() {
    if (!canvasContainer) return;
    const baseGrid = 24;
    const currentGrid = baseGrid * camera.zoom;
    canvasContainer.style.backgroundPosition = `${camera.x}px ${camera.y}px`;
    canvasContainer.style.backgroundSize = `${currentGrid}px ${currentGrid}px`;
  }

  function updateZoomUI() {
    if (zoomResetBtn) {
      zoomResetBtn.textContent = `${Math.round(camera.zoom * 100)}%`;
    }
  }

  function renderMainCanvas() {
    const dpr = window.devicePixelRatio || 1;
    mainCtx.save();
    mainCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    mainCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    // Apply Camera Transform
    mainCtx.translate(camera.x, camera.y);
    mainCtx.scale(camera.zoom, camera.zoom);

    for (const el of elements) {
      drawSingleElement(mainCtx, el);
    }
    mainCtx.restore();

    updateGridStyle();
    updateZoomUI();
    updateRemoteCursorsScreenPositions();
  }

  // 7. Coordinate Transformations & Viewport Navigation
  function screenToWorld(screenX, screenY) {
    return {
      x: (screenX - camera.x) / camera.zoom,
      y: (screenY - camera.y) / camera.zoom,
    };
  }

  function worldToScreen(worldX, worldY) {
    return {
      x: worldX * camera.zoom + camera.x,
      y: worldY * camera.zoom + camera.y,
    };
  }

  function getCanvasCoords(e) {
    const rect = mainCanvas.getBoundingClientRect();
    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;
    return screenToWorld(screenX, screenY);
  }

  // In-Canvas Floating Text Editor state & functions
  let activeTextEditor = null;

  function spawnInlineTextEditor(x, y) {
    if (activeTextEditor) {
      commitInlineText();
    }

    const textarea = document.createElement('textarea');
    textarea.className = 'canvas-inline-editor';
    const fontSize = Math.max(16, currentWidth * 5);
    const screenPos = worldToScreen(x, y);

    textarea.style.left = `${screenPos.x}px`;
    textarea.style.top = `${screenPos.y}px`;
    textarea.style.color = currentColor;
    textarea.style.fontSize = `${fontSize * camera.zoom}px`;
    textarea.style.lineHeight = '1.25';
    textarea.style.fontFamily = "'Inter', sans-serif";
    textarea.style.fontWeight = 'bold';
    textarea.placeholder = 'Type text here... (Enter to finish)';

    canvasContainer.appendChild(textarea);
    activeTextEditor = { textarea, x, y, color: currentColor, width: currentWidth };

    function autoResize() {
      textarea.style.height = 'auto';
      textarea.style.width = 'auto';
      textarea.style.height = `${Math.max(fontSize * 1.5, textarea.scrollHeight)}px`;
      textarea.style.width = `${Math.max(140, textarea.scrollWidth + 14)}px`;
    }

    textarea.addEventListener('input', autoResize);

    // Stop canvas pointer events from firing while clicking/typing inside textarea
    textarea.addEventListener('pointerdown', (e) => e.stopPropagation());
    textarea.addEventListener('mousedown', (e) => e.stopPropagation());

    textarea.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        discardInlineText();
        return;
      }
      // Enter without Shift commits the text
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        commitInlineText();
      }
    });

    textarea.addEventListener('blur', () => {
      setTimeout(commitInlineText, 120);
    });

    setTimeout(() => {
      textarea.focus();
      autoResize();
    }, 20);
  }

  function commitInlineText() {
    if (!activeTextEditor) return;
    const { textarea, x, y, color, width } = activeTextEditor;
    const textVal = textarea.value.trim();
    textarea.remove();
    activeTextEditor = null;

    if (textVal) {
      const newEl = {
        id: crypto.randomUUID(),
        tool: 'text',
        points: [{ x, y }],
        color: color,
        width: width,
        fill: null,
        text: textVal,
      };
      elements.push(newEl);
      renderMainCanvas();
      sendWS({ type: 'add_element', element: newEl });
      pushUndoAction({ type: 'add', element: newEl });
    }
  }

  function discardInlineText() {
    if (!activeTextEditor) return;
    activeTextEditor.textarea.remove();
    activeTextEditor = null;
  }

  function handlePointerDown(e) {
    // Panning mode if Space key is held or middle mouse button is pressed
    if (isSpacePressed || e.button === 1) {
      isPanning = true;
      panStartPoint = { x: e.clientX, y: e.clientY };
      document.body.classList.add('panning-active');
      e.preventDefault();
      return;
    }

    if (e.button !== 0) return; // Only left click for drawing
    isDrawing = true;
    startPoint = getCanvasCoords(e);
    currentStrokePoints = [{ x: startPoint.x, y: startPoint.y }];

    if (activeTextEditor) {
      commitInlineText();
    }

    if (currentTool === 'text') {
      isDrawing = false;
      spawnInlineTextEditor(startPoint.x, startPoint.y);
      return;
    }

    if (currentTool === 'eraser') {
      eraseElementAt(startPoint.x, startPoint.y);
    }
  }

  function handlePointerMove(e) {
    if (isPanning) {
      const dx = e.clientX - panStartPoint.x;
      const dy = e.clientY - panStartPoint.y;
      camera.x += dx;
      camera.y += dy;
      panStartPoint = { x: e.clientX, y: e.clientY };
      renderMainCanvas();
      return;
    }

    if (!isDrawing) return;
    const pt = getCanvasCoords(e);

    if (currentTool === 'eraser') {
      eraseElementAt(pt.x, pt.y);
      return;
    }

    // Clear & transform transient preview canvas
    const dpr = window.devicePixelRatio || 1;
    previewCtx.save();
    previewCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    previewCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    previewCtx.translate(camera.x, camera.y);
    previewCtx.scale(camera.zoom, camera.zoom);

    if (currentTool === 'pen') {
      currentStrokePoints.push(pt);
      const tempElement = {
        id: 'preview',
        tool: 'pen',
        points: currentStrokePoints,
        color: currentColor,
        width: currentWidth,
        fill: null,
      };
      drawSingleElement(previewCtx, tempElement);
    } else {
      // Shape tools: line, arrow, rectangle, ellipse, stencils
      const tempElement = {
        id: 'preview',
        tool: currentTool,
        points: [startPoint, pt],
        color: currentColor,
        width: currentWidth,
        fill: currentFill,
      };
      drawSingleElement(previewCtx, tempElement);
    }
    previewCtx.restore();
  }

  function handlePointerUp(e) {
    if (isPanning) {
      isPanning = false;
      document.body.classList.remove('panning-active');
      return;
    }

    if (!isDrawing) return;
    isDrawing = false;
    const dpr = window.devicePixelRatio || 1;
    previewCtx.save();
    previewCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    previewCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    previewCtx.restore();

    if (currentTool === 'eraser') return;

    const endPoint = getCanvasCoords(e);
    let pts = [];

    if (currentTool === 'pen') {
      if (currentStrokePoints.length === 0) return;
      pts = currentStrokePoints;
    } else {
      // Avoid creating zero-size elements
      const dist = Math.hypot(endPoint.x - startPoint.x, endPoint.y - startPoint.y);
      if (dist < 2) return;
      pts = [startPoint, endPoint];
    }

    const newElement = {
      id: crypto.randomUUID(),
      tool: currentTool,
      points: pts,
      color: currentColor,
      width: currentWidth,
      fill: currentFill === 'none' ? null : currentFill,
      text: null,
    };

    // Add to local state & render
    elements.push(newElement);
    renderMainCanvas();

    // Broadcast element to room peers
    sendWS({
      type: 'add_element',
      element: newElement,
    });
    pushUndoAction({ type: 'add', element: newElement });
  }

  // Eraser collision check
  function eraseElementAt(x, y) {
    const threshold = 14;
    const toDelete = [];

    for (let i = elements.length - 1; i >= 0; i--) {
      const el = elements[i];
      let hit = false;

      for (const p of el.points) {
        if (Math.hypot(p.x - x, p.y - y) <= threshold) {
          hit = true;
          break;
        }
      }

      if (!hit && el.tool === 'text' && el.points[0]) {
        const p = el.points[0];
        const fontSize = Math.max(16, el.width * 5);
        if (x >= p.x - 8 && x <= p.x + 280 && y >= p.y - 8 && y <= p.y + fontSize * 2.5) {
          hit = true;
        }
      }

      if (hit) {
        toDelete.push(el);
        break; // Delete top element first
      }
    }

    if (toDelete.length > 0) {
      for (const el of toDelete) {
        pushUndoAction({ type: 'delete', element: el });
        elements = elements.filter(e => e.id !== el.id);
        sendWS({ type: 'delete_element', id: el.id });
      }
      renderMainCanvas();
    }
  }

  // --- 7. Undo & Redo History System ---
  let undoStack = [];
  let redoStack = [];
  const MAX_HISTORY = 100;

  function updateHistoryButtons() {
    if (undoBtn) undoBtn.disabled = undoStack.length === 0;
    if (redoBtn) redoBtn.disabled = redoStack.length === 0;
  }

  function pushUndoAction(action) {
    undoStack.push(action);
    if (undoStack.length > MAX_HISTORY) {
      undoStack.shift();
    }
    redoStack = []; // Reset redo stack on new modification
    updateHistoryButtons();
  }

  function undo() {
    if (undoStack.length === 0) return;
    const action = undoStack.pop();

    if (action.type === 'add') {
      const el = action.element;
      elements = elements.filter(e => e.id !== el.id);
      renderMainCanvas();
      sendWS({ type: 'delete_element', id: el.id });
      redoStack.push(action);
      showToast('Undo: removed element');
    } else if (action.type === 'delete') {
      const el = action.element;
      if (!elements.some(e => e.id === el.id)) {
        elements.push(el);
      }
      renderMainCanvas();
      sendWS({ type: 'add_element', element: el });
      redoStack.push(action);
      showToast('Undo: restored element');
    } else if (action.type === 'clear') {
      elements = action.elements.slice();
      renderMainCanvas();
      sendWS({ type: 'import_elements', elements });
      redoStack.push(action);
      showToast('Undo: restored canvas');
    }

    updateHistoryButtons();
  }

  function redo() {
    if (redoStack.length === 0) return;
    const action = redoStack.pop();

    if (action.type === 'add') {
      const el = action.element;
      if (!elements.some(e => e.id === el.id)) {
        elements.push(el);
      }
      renderMainCanvas();
      sendWS({ type: 'add_element', element: el });
      undoStack.push(action);
      showToast('Redo: re-added element');
    } else if (action.type === 'delete') {
      const el = action.element;
      elements = elements.filter(e => e.id !== el.id);
      renderMainCanvas();
      sendWS({ type: 'delete_element', id: el.id });
      undoStack.push(action);
      showToast('Redo: removed element');
    } else if (action.type === 'clear') {
      const prev = elements.slice();
      elements = [];
      renderMainCanvas();
      sendWS({ type: 'clear_room' });
      undoStack.push({ type: 'clear', elements: prev });
      showToast('Redo: cleared canvas');
    }

    updateHistoryButtons();
  }

  if (undoBtn) undoBtn.addEventListener('click', undo);
  if (redoBtn) redoBtn.addEventListener('click', redo);

  // Attach pointer listeners to mainCanvas
  mainCanvas.addEventListener('pointerdown', handlePointerDown);
  window.addEventListener('pointermove', handlePointerMove);
  window.addEventListener('pointerup', handlePointerUp);

  // 8. Toolbar & Shape Stencil UI Handlers
  const toolBtns = document.querySelectorAll('.tool-btn');
  const shapeBtns = document.querySelectorAll('.shape-btn');

  function setActiveTool(toolName, sourceBtn) {
    currentTool = toolName;
    toolBtns.forEach(b => b.classList.remove('active'));
    shapeBtns.forEach(b => b.classList.remove('active'));
    if (sourceBtn) {
      sourceBtn.classList.add('active');
    } else {
      const match = document.querySelector(`.tool-btn[data-tool="${toolName}"], .shape-btn[data-tool="${toolName}"]`);
      if (match) match.classList.add('active');
    }
  }

  toolBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      setActiveTool(btn.dataset.tool, btn);
    });
  });

  shapeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      setActiveTool(btn.dataset.tool, btn);
      const name = btn.querySelector('.shape-name')?.textContent || btn.dataset.tool;
      showToast(`Selected ${name} stencil — drag on canvas to draw`);
    });
  });

  // Color Swatches
  const swatches = document.querySelectorAll('.color-swatch');
  swatches.forEach(swatch => {
    swatch.addEventListener('click', () => {
      swatches.forEach(s => s.classList.remove('active'));
      swatch.classList.add('active');
      currentColor = swatch.dataset.color;
      customColorPicker.value = currentColor;
    });
  });

  customColorPicker.addEventListener('input', (e) => {
    currentColor = e.target.value;
    swatches.forEach(s => s.classList.remove('active'));
  });

  // Stroke Width
  const widthBtns = document.querySelectorAll('.width-btn');
  widthBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      widthBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentWidth = parseFloat(btn.dataset.width);
    });
  });

  // Fill Style
  const fillBtns = document.querySelectorAll('.fill-btn');
  fillBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      fillBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentFill = btn.dataset.fill;
    });
  });

  // Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    const key = e.key.toLowerCase();
    const toolMap = {
      p: 'pen',
      r: 'rectangle',
      o: 'ellipse',
      l: 'line',
      a: 'arrow',
      t: 'text',
      e: 'eraser',
      d: 'diamond',
      s: 'sticky'
    };
    if (toolMap[key]) {
      setActiveTool(toolMap[key]);
    }
  });

  // 9. Share, Import & Export Actions
  function copyRoomLink() {
    navigator.clipboard.writeText(window.location.href).then(() => {
      showToast('📋 Collaboration link copied to clipboard!');
    }).catch(() => {
      showToast('Could not copy link');
    });
  }

  shareBtn.addEventListener('click', copyRoomLink);
  copyRoomBtn.addEventListener('click', copyRoomLink);

  // Dropdown toggle
  exportBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    exportMenu.classList.toggle('show');
  });

  window.addEventListener('click', () => {
    exportMenu.classList.remove('show');
  });

  // Export JSON (.oxidraw)
  exportJsonBtn.addEventListener('click', () => {
    const payload = {
      app: 'Oxidraw',
      version: 1,
      roomId: currentRoomId,
      exportedAt: new Date().toISOString(),
      elements: elements,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentRoomId}-${Date.now()}.oxidraw`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Saved whiteboard as .oxidraw JSON file');
  });

  // Export PNG Screenshot
  exportPngBtn.addEventListener('click', () => {
    const offscreen = document.createElement('canvas');
    offscreen.width = mainCanvas.width;
    offscreen.height = mainCanvas.height;
    const offCtx = offscreen.getContext('2d');

    // Solid dark canvas background for export
    offCtx.fillStyle = '#121316';
    offCtx.fillRect(0, 0, offscreen.width, offscreen.height);

    const dpr = window.devicePixelRatio || 1;
    offCtx.scale(dpr, dpr);
    for (const el of elements) {
      drawSingleElement(offCtx, el);
    }

    const a = document.createElement('a');
    a.href = offscreen.toDataURL('image/png');
    a.download = `${currentRoomId}-${Date.now()}.png`;
    a.click();
    showToast('Exported whiteboard as PNG image');
  });

  // Import JSON File
  importFileInput.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = JSON.parse(event.target.result);
        if (Array.isArray(data.elements)) {
          elements = data.elements;
          renderMainCanvas();
          sendWS({ type: 'import_elements', elements: data.elements });
          showToast(`Imported ${elements.length} elements successfully!`);
        } else {
          showToast('Invalid file format: missing elements array');
        }
      } catch (err) {
        showToast('Error reading import file: ' + err.message);
      }
    };
    reader.readAsText(file);
    importFileInput.value = '';
  });

  // Clear Canvas
  clearBtn.addEventListener('click', () => {
    if (confirm('Are you sure you want to clear the canvas for everyone in this room?')) {
      const prev = elements.slice();
      elements = [];
      renderMainCanvas();
      sendWS({ type: 'clear_room' });
      pushUndoAction({ type: 'clear', elements: prev });
      showToast('Canvas cleared');
    }
  });

  // Toast Notification Helper
  function showToast(message) {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 2800);
  }

  // 9. Floating Emoji Reactions System
  const REACTION_EMOJIS = ['❤️', '🔥', '👍', '🎉', '🚀', '😂', '💡', '💩'];

  function spawnFloatingEmoji(emoji, x, y, senderName = null, senderColor = null) {
    if (!reactionsLayer) return;

    const el = document.createElement('div');
    el.className = 'floating-emoji';

    // Random natural trajectory drift and rotation
    const randX = (Math.random() * 80 - 40) + 'px';
    const randRot = (Math.random() * 36 - 18) + 'deg';
    el.style.setProperty('--rand-x', randX);
    el.style.setProperty('--rand-rot', randRot);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;

    let html = `<span class="emoji-symbol">${emoji}</span>`;
    if (senderName) {
      html += `<span class="emoji-sender" style="background-color: ${senderColor || '#6366f1'}">${senderName}</span>`;
    }
    el.innerHTML = html;

    reactionsLayer.appendChild(el);

    // Auto cleanup DOM node after animation finishes (2000ms)
    setTimeout(() => {
      el.remove();
    }, 2000);
  }

  function triggerEmojiReaction(emoji) {
    // 1. Instant local burst for the user at current screen coordinates
    spawnFloatingEmoji(emoji, currentMouseX, currentMouseY);

    // 2. Broadcast in world coordinates to room collaborators
    const world = screenToWorld(currentMouseX, currentMouseY);
    sendWS({
      type: 'emoji_reaction',
      emoji: emoji,
      x: world.x,
      y: world.y,
    });
  }

  // Click listeners for reaction dock buttons
  if (emojiReactionBtns) {
    emojiReactionBtns.forEach((btn, index) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const emoji = btn.dataset.emoji || REACTION_EMOJIS[index];
        triggerEmojiReaction(emoji);
      });
    });
  }

  // Toggle reaction dock visibility
  if (reactionToggleBtn && emojiReactionBar) {
    reactionToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      emojiReactionBar.classList.toggle('hidden');
    });
  }

  // Zoom Controls Widget button listeners
  if (zoomInBtn) {
    zoomInBtn.addEventListener('click', () => {
      const cx = window.innerWidth / 2;
      const cy = window.innerHeight / 2;
      const newZoom = Math.min(camera.zoom * 1.25, 5.0);
      const wx = (cx - camera.x) / camera.zoom;
      const wy = (cy - camera.y) / camera.zoom;
      camera.x = cx - wx * newZoom;
      camera.y = cy - wy * newZoom;
      camera.zoom = newZoom;
      renderMainCanvas();
    });
  }

  if (zoomOutBtn) {
    zoomOutBtn.addEventListener('click', () => {
      const cx = window.innerWidth / 2;
      const cy = window.innerHeight / 2;
      const newZoom = Math.max(camera.zoom * 0.8, 0.1);
      const wx = (cx - camera.x) / camera.zoom;
      const wy = (cy - camera.y) / camera.zoom;
      camera.x = cx - wx * newZoom;
      camera.y = cy - wy * newZoom;
      camera.zoom = newZoom;
      renderMainCanvas();
    });
  }

  if (zoomResetBtn) {
    zoomResetBtn.addEventListener('click', () => {
      camera.x = 0;
      camera.y = 0;
      camera.zoom = 1.0;
      renderMainCanvas();
    });
  }

  // Mouse Wheel Zoom centered on cursor
  window.addEventListener('wheel', (e) => {
    e.preventDefault();

    const zoomFactor = e.deltaY < 0 ? 1.12 : 0.89;
    const newZoom = Math.min(Math.max(camera.zoom * zoomFactor, 0.1), 5.0);

    if (newZoom === camera.zoom) return;

    const mouseScreenX = e.clientX;
    const mouseScreenY = e.clientY;
    const mouseWorldX = (mouseScreenX - camera.x) / camera.zoom;
    const mouseWorldY = (mouseScreenY - camera.y) / camera.zoom;

    camera.x = mouseScreenX - mouseWorldX * newZoom;
    camera.y = mouseScreenY - mouseWorldY * newZoom;
    camera.zoom = newZoom;

    renderMainCanvas();
  }, { passive: false });

  // Keyboard Shortcuts for Undo, Redo, Space Panning, Emoji Reactions & Toggle
  window.addEventListener('keydown', (e) => {
    // Avoid triggering shortcuts while typing inside text inputs, textareas, or canvas inline editor
    if (
      document.activeElement &&
      (document.activeElement.tagName === 'INPUT' ||
        document.activeElement.tagName === 'TEXTAREA' ||
        document.activeElement.isContentEditable ||
        document.activeElement.classList.contains('canvas-inline-editor'))
    ) {
      return;
    }

    // Space key: activate panning cursor mode
    if (e.code === 'Space' && !isSpacePressed) {
      isSpacePressed = true;
      document.body.classList.add('panning');
      e.preventDefault();
      return;
    }

    // Undo: Ctrl+Z or Cmd+Z (without Shift)
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
      e.preventDefault();
      undo();
      return;
    }

    // Redo: Ctrl+Y, Cmd+Y, or Ctrl+Shift+Z, Cmd+Shift+Z
    if (
      ((e.ctrlKey || e.metaKey) && (e.key === 'y' || e.key === 'Y')) ||
      ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z') && e.shiftKey)
    ) {
      e.preventDefault();
      redo();
      return;
    }

    // Number keys 1-8 trigger corresponding emoji reaction
    const num = parseInt(e.key, 10);
    if (num >= 1 && num <= 8) {
      const emoji = REACTION_EMOJIS[num - 1];
      if (emoji) {
        triggerEmojiReaction(emoji);
      }
      return;
    }

    // Key 'R' toggles the reaction bar
    if (e.key === 'r' || e.key === 'R') {
      if (emojiReactionBar) {
        emojiReactionBar.classList.toggle('hidden');
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      isSpacePressed = false;
      isPanning = false;
      document.body.classList.remove('panning', 'panning-active');
    }
  });

  // 10. Initialization
  resizeCanvases();
  connectWebSocket();

})();
