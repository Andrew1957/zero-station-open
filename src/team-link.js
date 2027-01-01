/* Lobby, invitations and reconnect. No connection is made until the player
   explicitly joins or hosts. Native guests and browsers use the same protocol. */
window.createSquadLink = function createSquadLink(hooks) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const hide = (id, hidden) => $(id).classList.toggle('hidden', !!hidden);
  const bridge = window.webkit?.messageHandlers?.station;
  const publicURL = document.querySelector?.('meta[name="station-lobby"]')?.content || '';
  const native = (op, extras = {}) => bridge.postMessage({ op, ...extras });
  const say = (message = '') => {
    $('teamStatus').textContent = message;
  };
  const reasons = {
    missing: '找不到房间。请核对邀请链接，确认队长仍在大厅。',
    underway: '本局已经开始，等队长返回房间再加入。',
    full: '小队已满，最多 4 人。',
    expired: '重连超时，请让队长重新邀请。',
    closed: '队长已解散房间。',
    kicked: '你已被移出小队。',
    capacity: '暂时无法在此节点开房。',
    invalid: '联机数据异常，连接已关闭。',
    version: '版本不同。请重新打开队长的邀请链接。',
    notready: '需要至少两人，且所有队员准备完毕。',
    busy: '队员仍在线，请稍后重试。',
    slow: '请求较频繁，请稍等一分钟再试。',
    connect: '无法连接。请确认接入同一 Wi-Fi 或使用可达的联机服务器。',
  };
  const brief = {
    relay: '恢复三座塔，集合到 H 撤离。靠近倒地队友，长按互动救援。',
    night: '十九号平台 · 合力清除四轮敌人，集结到 H 撤离。每轮结束补给。',
  };
  const home = /^https?:$/.test(location.protocol) && location.href ? new URL('/', location.href) : null;
  const cloud = !!home && $('app').dataset.network === 'cloud';
  if (cloud) reasons.connect = '公网连接中断。请检查网络后重试。';
  const routes = {
    cloud: '公网房间',
    relay: '云端转发',
    direct: '队友直连',
    mixed: '直连与云端转发',
    retry: '正在恢复公网连接',
  };
  const fragment = new URLSearchParams((location.hash || '').slice(1));
  const clean = (text) =>
    String(text || '')
      .trim()
      .replace(/[\s-]/g, '')
      .toUpperCase();
  const valid = (code) => /^[A-HJ-NP-Z2-9]{8}$/.test(code);
  const inviteCode = clean(fragment.get('join'));
  const invited = home && valid(inviteCode);
  const defaults = ['海燕', '飞鱼', '北极星', '海獭', '小满', '信风', '远灯', '黑潮'];
  let nickname;
  try {
    nickname = localStorage.getItem('zero-callsign');
  } catch {}
  $('teamName').value =
    nickname ||
    defaults[Math.floor(Math.random() * defaults.length)] + Math.floor(Math.random() * 90 + 10);
  $('teamServer').value = '';
  $('teamCode').value = invited ? inviteCode : '';
  $('hostHint').textContent = cloud
    ? '用手机或电脑开房，把邀请链接发给异地好友。队长请保持游戏在前台。'
    : bridge
      ? '与队友连接同一 Wi-Fi，开房后让朋友扫码，无需安装。'
      : !publicURL
        ? home
          ? '在同一 Wi-Fi 下开房，好友可用邀请链接或扫码加入。'
          : '可填写自建服务器地址，或粘贴局域网邀请链接。'
        : home
          ? '本地开房适合同一 Wi-Fi。和异地好友组队，请进入公网大厅。'
          : '异地组队请进入公网大厅。也可填写自建服务器，或粘贴邀请链接。';
  hide('publicLobby', cloud || !publicURL);
  hide('serverToggle', cloud);
  hide('relayOption', !cloud);
  if (cloud) {
    $('teamTitle').textContent = '公网组队';
    $('download').href = './';
    try {
      $('relayOnly').checked = localStorage.getItem('zero-relay-only') !== '0';
    } catch {}
  }
  function publicLobby(invitation = '') {
    if (!publicURL) return;
    const link = publicURL + (valid(invitation) ? '#join=' + invitation : '#squad');
    if (bridge) native('cloud', { text: link }).catch(() => say('请在浏览器打开 ' + link));
    else location.assign(link);
  }
  $('publicLobby').onclick = () => publicLobby(clean($('teamCode').value));
  if (!home && !bridge) hide('teamServer', false);
  if (invited) {
    $('teamTitle').textContent = '收到小队邀请';
    $('hostHint').textContent = '已填好房间码。选一个呼号，点「加入房间」与队友会合。';
  }
  let room = null,
    identity = 0,
    key = '',
    code = '',
    socketURL = '',
    base = '',
    invite = '';
  let local = null,
    socket = null,
    timer,
    attempt = 0,
    round = 0,
    current = 0;
  let pending = false,
    connected = false,
    lost = 0,
    dialed = 0,
    heard = 0,
    sent = 0,
    ping = 0;
  let nativePort = 0,
    initial = null,
    playAt = 0,
    intent = null;
  const isHost = () => identity === 1;
  const visible = () => !$('teamPanel').classList.contains('hidden');
  const now = () => Date.now();
  const setAwake = (on) => {
    if (bridge) native('awake', { on }).catch(() => {});
  };
  function busy(on) {
    pending = on;
    $('teamJoin').disabled = $('teamCreate').disabled = on;
  }
  function entry() {
    hide('menu', true);
    hide('teamPanel', false);
    hide('teamLobby', true);
    hide('teamEntry', false);
    $('teamBack').textContent = '← 返回主菜单';
    say();
  }
  function send(m) {
    const data = JSON.stringify(m);
    if (local) local.self.receive(data);
    else if (socket?.readyState === 1) {
      // Only discard disposable snapshots when the network backs up.
      if (socket.bufferedAmount >= 160000 && m.op === 'frame') return;
      socket.send(data);
    }
  }
  function cleanup() {
    ++attempt;
    clearInterval(timer);
    timer = null;
    const old = socket;
    socket = null;
    old?.close();
    if (local) {
      const broker = local.broker;
      local = null;
      broker.dispose();
      native('stop').catch(() => {});
    }
    window.zeroNativeEvent = null;
    room = null;
    key = code = invite = base = socketURL = '';
    identity = nativePort = round = current = lost = ping = playAt = 0;
    connected = false;
    initial = intent = null;
    busy(false);
    hide('teamPanel', true);
    hide('teamAlert', true);
    setAwake(false);
  }
  function leave(message) {
    if (connected) send({ op: 'leave' });
    if (pending && bridge && !local) native('stop').catch(() => {});
    cleanup();
    hooks.menu();
    if (message) {
      entry();
      say(message);
    }
  }
  function drawCode(link) {
    const qr = window.qrcode(0, 'M');
    qr.addData(link);
    qr.make();
    const c = $('inviteQR'),
      n = qr.getModuleCount();
    c.width = c.height = (n + 8) * 6;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#07181f';
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) if (qr.isDark(y, x)) ctx.fillRect((x + 4) * 6, (y + 4) * 6, 6, 6);
  }
  function renderLobby() {
    hide('menu', true);
    hide('teamEntry', true);
    hide('teamPanel', false);
    hide('teamLobby', false);
    $('teamBack').textContent = isHost() ? '解散房间' : '离开小队';
    $('roomCode').textContent = code.slice(0, 4) + ' ' + code.slice(4);
    $('roomPlayers').textContent = '小队  ' + room.players.length + ' / 4';
    $('teamBrief').textContent = brief[room.mode];
    for (const [name, mode] of [
      ['mapRelay', 'relay'],
      ['mapNight', 'night'],
    ]) {
      $(name).classList.toggle('chosen', mode === room.mode);
      $(name).disabled = !isHost();
    }
    $('teamLevel').textContent = room.level === 'relaxed' ? '轻松' : '标准';
    $('teamLevel').disabled = !isHost();
    const roster = $('teamRoster');
    roster.replaceChildren();
    for (let i = 1; i <= 4; i++) {
      const p = room.players.find((p) => p.id === i);
      const line = document.createElement('li'),
        name = document.createElement('span'),
        detail = document.createElement('b');
      name.textContent =
        '0' + i + '   ' + (p ? p.name + (p.id === identity ? ' · 你' : '') : '等候加入');
      detail.textContent = p
        ? !p.online
          ? '重连中'
          : i === 1
            ? '队长'
            : p.ready
              ? '已准备'
              : '待准备'
        : '—';
      if (!p) line.classList.add('unfilled');
      if (p?.online && p.ready) detail.classList.add('set');
      line.append(name);
      line.append(detail);
      if (p && isHost() && p.id !== 1) {
        const kick = document.createElement('button');
        kick.textContent = '移出';
        kick.onclick = () => send({ op: 'kick', id: p.id });
        line.append(kick);
      }
      roster.append(line);
    }
    const ready = room.players.find((p) => p.id === identity)?.ready;
    const canLaunch = room.players.length >= 2 && room.players.every((p) => p.online && p.ready);
    $('teamStart').textContent = isHost()
      ? canLaunch
        ? '全员出发   ↗'
        : '等待队友准备'
      : ready
        ? '取消准备'
        : '准备就绪   ✓';
    $('teamStart').disabled = !connected || (isHost() && !canLaunch);
    $('teamStart').onclick = () => {
      hooks.unlock();
      if (!connected) return;
      send(isHost() ? { op: 'launch' } : { op: 'ready', on: !ready });
    };
    if (!invite && base) {
      const url = new URL(base);
      url.hash = 'join=' + code + (nativePort ? '&ws=' + nativePort : '');
      invite = url.href;
      drawCode(invite);
      const localOnly = /^(127\.|localhost$|\[::1\])/.test(url.hostname);
      $('inviteHost').textContent =
        localOnly && !bridge ? '电脑请用 npm run squad 开放局域网' : url.host;
      $('inviteHint').textContent = localOnly
        ? '仅本机可加入'
        : url.protocol === 'https:'
          ? '扫码加入'
          : '同一 Wi-Fi 扫码加入';
      hide('shareInvite', !bridge && !navigator.share);
    }
    if (cloud) updateRoute();
    say(connected ? '' : '正在重连…');
  }
  function updateRoute() {
    const label = routes[socket?.path] || routes.cloud;
    const status = label + (!isHost() && ping > 0 ? ' · ' + ping + ' ms' : '');
    if ($('inviteHost').textContent !== status) $('inviteHost').textContent = status;
  }
  function displayConnection() {
    const waiting = room && !room.players[0]?.online;
    let msg = !connected
      ? '信号中断 · 正在重连'
      : waiting
        ? '正在等待队长恢复连接'
        : room?.paused && !isHost()
          ? '队长已暂停行动'
          : !isHost() && room?.phase === 'play' && now() - playAt > 2300
            ? '等待队长同步战场…'
            : '';
    hide('teamAlert', !msg || !current);
    if (msg) $('teamAlert').textContent = msg;
    if (room?.phase === 'lobby' && msg) say(msg);
  }
  function message(raw) {
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    heard = now();
    if (!m || typeof m.op !== 'string') return;
    switch (m.op) {
      case 'welcome':
        if (![1, 2, 3, 4].includes(m.id) || !valid(m.code) || typeof m.key !== 'string')
          return leave(reasons.version);
        identity = m.id;
        code = m.code;
        key = m.key;
        connected = true;
        lost = 0;
        busy(false);
        setAwake(true);
        if (m.base && !nativePort && /^https?:\/\//.test(m.base)) {
          try {
            const offered = new URL(m.base);
            if (
              offered.origin === new URL(base).origin ||
              /^(localhost|127\.0\.0\.1)$/.test(new URL(base).hostname)
            )
              base = offered.origin + '/';
          } catch {}
        }
        if (intent) {
          send(intent);
          intent = null;
        }
        break;
      case 'bye':
        if (m.reason === 'busy' && lost) return;
        return leave(m.reason === 'left' ? '' : reasons[m.reason] || reasons.connect);
      case 'error':
        return say(reasons[m.reason] || reasons.connect);
      case 'room':
        if (
          !connected ||
          m.code !== code ||
          !Array.isArray(m.players) ||
          m.players.length > 4 ||
          !m.players.some((p) => p.id === identity) ||
          !['relay', 'night'].includes(m.mode)
        )
          return;
        room = m;
        round = room.round;
        if (m.phase === 'lobby') {
          if (current) {
            current = 0;
            hooks.menu();
            setAwake(true);
          }
          renderLobby();
        } else if (m.phase === 'play') {
          if (current !== round) {
            current = round;
            playAt = now();
            hide('teamPanel', true);
            hooks.begin(m, identity);
          }
          hooks.update(m);
        }
        displayConnection();
        break;
      case 'pad':
        if (isHost() && current === m.round && room?.phase === 'play') hooks.pad(m.from, m.pad);
        break;
      case 'frame':
        if (!isHost() && current === m.round && room?.phase === 'play') {
          playAt = now();
          hooks.frame(m.world);
        }
        break;
      case 'over':
        intent = null;
        if (current === m.round) hooks.over(m.won, m.world);
        break;
      case 'pong':
        ping = Math.max(0, now() - m.t);
        break;
    }
  }
  function dial() {
    dialed = heard = now();
    let ws;
    try {
      ws = cloud
        ? window.createCloudSocket({
            base,
            captain: initial.kind === 'create',
            direct: !$('relayOnly').checked,
          })
        : new WebSocket(socketURL);
    } catch {
      return leave(reasons.connect);
    }
    socket = ws;
    ws.onopen = () => {
      if (ws !== socket) return;
      send(key ? { op: 'hello', kind: 'resume', v: 1, key, code } : initial);
    };
    ws.onmessage = (e) => {
      if (ws === socket) message(e.data);
    };
    ws.onclose = () => {
      if (ws !== socket) return;
      socket = null;
      connected = false;
      if (!key) return leave(reasons.connect);
      lost ||= now();
      hooks.release();
      displayConnection();
    };
  }
  function tick() {
    local?.broker.tick();
    socket?.pulse?.();
    if (cloud && room?.phase === 'lobby') updateRoute();
    const t = now();
    if (lost && t - lost >= 45000) return leave(reasons.expired);
    if (socket && t - heard > (cloud ? 14500 : 7800)) {
      const old = socket;
      socket = null;
      old.close();
      if (!key) return leave(reasons.connect);
      connected = false;
      lost ||= t;
      hooks.release();
    }
    if (!local && !socket && key && t - dialed > 1150) dial();
    if (connected && t - sent > 2000) {
      sent = t;
      send({ op: 'ping', t });
    }
    displayConnection();
  }
  async function openPhone(token) {
    const result = await native('start');
    if (token !== attempt) return;
    base = result.url;
    nativePort = result.port;
    if (!Number.isInteger(nativePort) || nativePort < 1024 || nativePort > 65535)
      throw new Error('联机端口尚未就绪，请重新创建房间。');
    const broker = window.createSquadBroker({ maxRooms: 1 });
    const clients = new Map();
    local = {
      broker,
      self: broker.accept({
        base,
        embedded: true,
        send: (data) =>
          queueMicrotask(() => {
            if (token === attempt) message(data);
          }),
        close: () => {},
      }),
    };
    window.zeroNativeEvent = (event, id, data) => {
      if (token !== attempt) return;
      if (event === 'failed') return leave(data || reasons.connect);
      if (event === 'open') {
        clients.set(
          id,
          broker.accept({
            canCreate: false,
            base,
            send: (text) => native('send', { id, text }).catch(() => {}),
            close: () => native('close', { id }).catch(() => {}),
          })
        );
      } else if (event === 'message') clients.get(id)?.receive(data);
      else if (event === 'close') {
        clients.get(id)?.drop();
        clients.delete(id);
      }
    };
    send(initial);
  }
  async function connect(create) {
    if (pending || room) return;
    hooks.unlock();
    const name = $('teamName').value?.trim();
    if (!name) return say('先为自己取个呼号。');
    const custom = $('teamServer').value.trim();
    const raw = $('teamCode').value.trim();
    const phone = create && bridge && !custom;
    let target,
      joinCode,
      wsPort = 0;
    try {
      const link = !create && /^https?:\/\//i.test(raw) ? new URL(raw) : null;
      target = link || (custom ? new URL(custom) : home);
      if (!phone && !target) return say('请粘贴完整邀请链接，或填写服务器地址。');
      if (
        !phone &&
        (!['https:', 'http:'].includes(target.protocol) ||
          target.username ||
          target.password ||
          target.origin.length > 360)
      )
        throw new Error();
      if (!create) {
        const params = link
          ? new URLSearchParams(link.hash.slice(1))
          : invited && !custom
            ? fragment
            : null;
        joinCode = clean(link ? params.get('join') : raw);
        if (!valid(joinCode)) return say('请输入 8 位房间码，或粘贴完整邀请链接。');
        if (params?.get('ws')) {
          wsPort = Number(params.get('ws'));
          if (
            !Number.isInteger(wsPort) ||
            wsPort < 1024 ||
            wsPort > 65535 ||
            target.protocol !== 'http:'
          )
            throw new Error();
        }
      }
    } catch {
      return say('邀请链接或服务器地址无效。');
    }
    if (!phone && !cloud && target.origin + '/' === publicURL) return publicLobby(joinCode);
    if (cloud && target.origin !== home.origin) return say('请用本服的房间码或公网邀请链接加入。');
    try {
      localStorage.setItem('zero-callsign', name);
      if (cloud) localStorage.setItem('zero-relay-only', $('relayOnly').checked ? '1' : '0');
    } catch {}
    initial = {
      op: 'hello',
      v: 1,
      kind: create ? 'create' : 'join',
      name,
      code: joinCode,
      level: hooks.level(),
    };
    busy(true);
    say(phone ? '正在打开本地房间…' : '正在连接小队…');
    const token = ++attempt;
    if (phone) {
      try {
        await openPhone(token);
      } catch (error) {
        if (token === attempt) leave(error.message || reasons.connect);
      }
    } else {
      nativePort = wsPort;
      base = target.origin + '/';
      const addr = new URL('/squad', base);
      addr.protocol = addr.protocol === 'https:' ? 'wss:' : 'ws:';
      if (nativePort) addr.port = nativePort;
      socketURL = addr.href;
      dial();
    }
    if (token === attempt) timer = setInterval(tick, 500);
  }
  async function copy() {
    try {
      if (bridge) await native('copy', { text: invite });
      else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(invite);
      else {
        const el = document.createElement('textarea');
        el.value = invite;
        document.body.append(el);
        el.select();
        const copied = document.execCommand('copy');
        el.remove();
        if (!copied) throw new Error();
      }
      say('邀请链接已复制。');
    } catch {
      say(invite);
    }
  }
  $('teamOpen').onclick = entry;
  $('teamBack').onclick = () => leave();
  $('teamCreate').onclick = () => connect(true);
  $('teamJoin').onclick = () => connect(false);
  $('copyInvite').onclick = copy;
  $('shareInvite').onclick = async () => {
    try {
      if (bridge) await native('share', { text: invite });
      else await navigator.share({ title: '零号哨站 · 小队邀请', url: invite });
    } catch (e) {
      if (e.name !== 'AbortError') say('请使用复制邀请或扫码加入。');
    }
  };
  $('serverToggle').onclick = () => {
    const off = $('teamServer').classList.toggle('hidden');
    if (off) $('teamServer').value = '';
    else $('teamServer').focus();
    $('serverToggle').textContent = off ? '设置联机服务器 ▾' : '恢复默认连接 ↑';
    say(off ? '' : '异地组队请填写运行本游戏服务的 HTTPS 网址。');
  };
  function rules(mode, level) {
    if (isHost()) send({ op: 'rules', mode, level });
  }
  $('mapRelay').onclick = () => rules('relay', room.level);
  $('mapNight').onclick = () => rules('night', room.level);
  $('teamLevel').onclick = () => rules(room.mode, room.level === 'normal' ? 'relaxed' : 'normal');
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted && connected) {
      send({ op: 'leave' });
      if (cloud) cleanup();
    }
  });
  return {
    openInvite() {
      if (invited || (cloud && fragment.has('squad'))) entry();
    },
    visible,
    leave,
    setAwake,
    back() {
      if (!room) leave();
    },
    host: isHost,
    get active() {
      return !!current;
    },
    get online() {
      return !!connected;
    },
    get blocked() {
      return (
        !!current &&
        (!connected || room?.paused || !room?.players[0]?.online || (!isHost() && now() - playAt > 2300))
      );
    },
    get room() {
      return room;
    },
    pad(pad) {
      if (!isHost() && connected) send({ op: 'pad', round, pad });
    },
    frame(world) {
      if (isHost() && connected) send({ op: 'frame', round, world });
    },
    over(won, world) {
      if (!isHost()) return;
      const m = { op: 'over', round, won, world };
      if (!local) intent = m;
      send(m);
    },
    pause(on) {
      if (!isHost() || !current || intent?.op === 'over') return;
      const m = { op: 'pause', on };
      if (connected) send(m);
      else intent = m;
    },
    again() {
      if (isHost()) send({ op: 'again' });
    },
    describe() {
      return room
        ? {
            id: identity,
            phase: room.phase,
            mode: room.mode,
            round,
            level: room.level,
            online: connected,
            transport: cloud ? socket?.path || 'retry' : 'local',
            carrier: cloud ? socket?.carrier || 'http' : 'websocket',
            ping,
            paused: room.paused,
            players: room.players.map((p) => ({ ...p })),
          }
        : null;
    },
  };
};
