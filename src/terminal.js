/* Menu, quartermaster and tactical overview. Only buttons with a real action are enabled. */
window.createTerminal = function (world, profile, actions) {
  const $ = (id) => document.getElementById(id);
  const { state: p } = profile,
    { episodes, mods } = window.ZeroOps;
  const panel = $('panel');
  const level = () => (actions.difficulty() === 'relaxed' ? '轻松' : '标准');
  const next = () => p.checkpoint?.chapter ?? (p.completed === 7 ? 0 : p.unlocked);
  const record = (i) =>
    p.records[window.ZeroOps.recordSlot(i === 4 ? 'classic' : 'story', i, actions.difficulty())];
  const best = (i) => (record(i) ? '最快 ' + actions.clock(record(i)) : '尚无记录');
  function chart(chapter) {
    const ctx = $('chart').getContext('2d'),
      w = 540,
      h = 240;
    ctx.fillStyle = '#11232a';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#203639';
    ctx.lineWidth = 1;
    for (let i = 0; i < w; i += 24) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, h);
      ctx.moveTo(0, i);
      ctx.lineTo(w, i);
      ctx.stroke();
    }
    const x = (n) => 270 + n * 4.8,
      y = (n) => 123 + n * 2.66;
    ctx.fillStyle = '#445258';
    for (const b of world.colliders)
      ctx.fillRect(
        x(b.minX),
        y(b.minZ),
        Math.max(2, 4.8 * (b.maxX - b.minX)),
        Math.max(2, 2.66 * (b.maxZ - b.minZ))
      );
    const route = [
      [
        [0, 31],
        [-19, 7],
        [-24, -5],
        [-16, -23],
        [0, 31],
      ],
      [
        [0, 31],
        [-16, 14],
        [21, 11],
        [8, -26],
        [23, -10],
        [0, -29],
      ],
      [
        [0, 31],
        [0, -29],
        [0, -10],
        [0, 31],
      ],
    ][chapter];
    ctx.strokeStyle = '#d5f6a0';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    for (const [a, b] of route) ctx.lineTo(x(a), y(b));
    ctx.stroke();
    ctx.setLineDash([]);
    for (const [a, b] of route) {
      ctx.fillStyle = '#d5f6a0';
      ctx.beginPath();
      ctx.arc(x(a), y(b), 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#d7e5db';
    ctx.font = 'bold 17px monospace';
    ctx.fillText('H', x(0) + 10, y(31) + 6);
    ctx.fillText('N', 26, 46);
    ctx.fillRect(30, 12, 2, 16);
    ctx.fillText('07', 482, 214);
    ctx.strokeStyle = '#c5dbcd';
    ctx.strokeRect(71, 7, 398, 222);
  }
  function refresh() {
    const i = next(),
      ep = episodes[i],
      cp = p.checkpoint;
    $('actCode').textContent = '0' + (i + 1) + '  /  ' + ep.name;
    $('actName').textContent = cp
      ? '继续战役'
      : p.completed === 7
        ? '重温战役'
        : i
          ? '进入下一章'
          : '开始战役';
    $('chartName').textContent = '0' + (i + 1) + '   /   ' + ep.name;
    $('chartTime').textContent = ep.time;
    $('chartZone').textContent = ep.zone + ' · ' + ep.weather;
    $('balance').textContent = p.credits;
    $('saveState').textContent = !profile.writable ? '仅本次会话' : cp ? '检查点已保存' : '本地存档';
    $('lead').textContent =
      cp || i ? ep.intro : '一艘载着 47 人的渡船，在雾里失去了航向。\n你是岸上最后一个还能听见他们的人。';
    chart(i);
  }
  function open(title, text) {
    $('panelTitle').textContent = title;
    $('panelText').textContent = text;
    $('rows').replaceChildren();
    panel.classList.remove('hidden');
    for (const id of ['menu', 'pauseScreen', 'result']) $(id).inert = true;
    panel.querySelector('.dialog').scrollTop = 0;
    $('closePanel').focus({ preventScroll: true });
  }
  function close() {
    panel.classList.add('hidden');
    for (const id of ['menu', 'pauseScreen', 'result']) $(id).inert = false;
    refresh();
  }
  function row(label, sub, action, selected = false) {
    const el = document.createElement('button'),
      name = document.createElement('b'),
      detail = document.createElement('span');
    name.textContent = label;
    detail.textContent = sub;
    el.append(name);
    el.append(detail);
    el.disabled = !action;
    el.classList.toggle('current', selected);
    el.onclick = action;
    $('rows').append(el);
  }
  function launch(spec) {
    close();
    actions.launch(spec);
  }
  function chapters() {
    open(
      '章节选择',
      level() +
        '行动 · ' +
        (p.checkpoint ? '从头开始任一章节会替换当前战役检查点。' : '完成章节可解锁后续任务。')
    );
    episodes.forEach((ep, i) => {
      const active = i <= p.unlocked;
      row(
        '0' + (i + 1) + '   ' + ep.name + '   /   ' + ep.zone,
        active ? ep.intro + '  ·  ' + best(i) : '完成上一章解锁',
        active
          ? () => {
              const play = () => launch({ mode: 'story', chapter: i });
              if (!p.checkpoint) return play();
              open(
                '重新开始本章？',
                '将替换「' +
                  episodes[p.checkpoint.chapter].name +
                  '」的当前检查点。已获得的装备、档案与纪录都会保留。'
              );
              row('开始「' + ep.name + '」', '从章节开头出发', play);
              row('保留进度', '返回章节列表', chapters);
            }
          : null,
        i === next()
      );
    });
    row('经典 · 三塔夺回', best(4) + '  /  自选接入顺序，不影响战役存档', () =>
      launch({ mode: 'classic' })
    );
  }
  function locker() {
    open('整备与档案', p.credits + ' 补给点  /  每次行动可装备一个模块。点击未拥有的模块可购买并装备。');
    mods.forEach((m, i) => {
      const active = p.mod === i,
        owned = p.owned & (1 << i);
      const cost = active ? '使用中' : owned ? '装备' : m.cost + ' 点';
      row(
        m.name + '   ·   ' + cost,
        m.detail,
        active || (!owned && m.cost > p.credits)
          ? null
          : () => {
              profile.equip(i);
              locker();
            },
        active
      );
    });
    row(
      '航海档案   /   ' + [1, 2, 4].filter((bit) => p.logs & bit).length + ' / 3',
      '每章都有一个金色记录箱。集齐后，解锁尾声来信。',
      archives
    );
  }
  function archives() {
    open('航海档案', '来自七号码头的一些声音。');
    episodes.forEach((ep, i) => {
      const read = p.logs & (1 << i);
      row(
        read ? ep.log : '0' + (i + 1) + '   /   未找到',
        read
          ? ep.message
          : [
              '在西侧集装箱的南面寻找。',
              '东堤储罐旁，有人留下了一只箱子。',
              '北岸天线塔西侧，沿着后墙找。',
            ][i],
        null,
        !!read
      );
    });
    if (p.logs === 7)
      row(
        '来信   /   两个月后',
        '「我找到蓝雨衣啦。妈妈说船票要留着，下次坐船来找你们。画里的灯我又涂了一遍，这次不会灭了。」',
        null,
        true
      );
    row('返回整备', '选择行动模块', locker);
  }
  function raid() {
    open(
      '搜打撤 · 选择区域',
      '至少带回一件物资，在 H 绿圈内坚守 4 秒撤离。每次开箱都会引来追兵。阵亡或超时，本局物资全部遗失，原有装备不受影响。'
    );
    const high = (i) => p.records[window.ZeroOps.recordSlot('raid', i, actions.difficulty())];
    row(
      level() + '行动   /   背包 4 格',
      '地图上八处蓝色货箱随机分配物资。满包可用高价值物资替换最低价值的一件。',
      null,
      true
    );
    row(
      '西港  /  海雾',
      '限时 ' + (level() === '轻松' ? '05:00' : '02:35') + ' · 雨中搜寻 · 最高回收 ' + high(0) + ' 点',
      () => launch({ mode: 'raid' })
    );
    row(
      '十九号平台  /  夜航',
      '限时 ' +
        (level() === '轻松' ? '04:25' : '02:00') +
        ' · 重装巡逻 · 价值 +50% · 最高回收 ' +
        high(1) +
        ' 点',
      () => launch({ mode: 'raid', chapter: 1 })
    );
  }
  function backup() {
    if (window.webkit?.messageHandlers?.station) {
      window.webkit.messageHandlers.station
        .postMessage({ op: 'export', text: profile.backup() })
        .catch(() => transfer('导出失败，请重试。'));
      return;
    }
    const url = URL.createObjectURL(new Blob([profile.backup()], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'zero-station-v7-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  function transfer(message) {
    open('存档管理', message || '在不同浏览器、本地试玩页和离线版之间转移进度。文件只在本机读写。');
    row('导出存档', '保存战役进度、档案、补给点、装备、纪录与偏好设置', backup);
    row('导入存档', '选择本游戏导出的 JSON 文件，确认后替换当前进度', () => {
      $('importFile').value = '';
      $('importFile').click();
    });
    row('返回设置', '调整操作、声音和画面', settings);
  }
  $('importFile').onchange = async () => {
    const file = $('importFile').files?.[0];
    if (!file || !actions.inMenu()) return;
    let text;
    try {
      if (file.size <= 16384) text = await file.text();
    } catch {}
    if (
      !actions.inMenu() ||
      panel.classList.contains('hidden') ||
      $('panelTitle').textContent !== '存档管理'
    )
      return;
    const data = window.ZeroOps.readBackup(text);
    if (!data) {
      transfer('存档无效或版本不匹配。当前进度已保留。');
      return;
    }
    const summary = (d) =>
      [1, 2, 4].filter((i) => i & d.completed).length +
      ' 章 · ' +
      [1, 2, 4].filter((i) => i & d.logs).length +
      ' 份档案 · ' +
      d.credits +
      ' 点';
    open('替换当前进度？', '当前存档　' + summary(p) + '\n导入存档　' + summary(data));
    row('保留当前进度', '取消导入', () => transfer());
    row('先导出当前进度', '将原存档备份到本机', backup);
    row('确认替换', '此操作将覆盖当前进度', () => {
      if (!actions.inMenu() || !profile.restore(text)) return;
      actions.restored();
      transfer(
        profile.writable
          ? '存档已导入，可以返回主菜单继续行动。'
          : '存档已载入。浏览器限制了本地保存，退出前请导出存档。'
      );
    });
  };
  function settings() {
    open(
      '设置',
      profile.writable ? '点击切换，自动保存在此设备。' : '浏览器限制了本地保存，请在退出前手动导出存档。'
    );
    if (actions.inMenu()) row('存档管理', '导出进度或从文件恢复', () => transfer());
    const toggle = (key, choices) => {
      p[key] = choices[(choices.indexOf(p[key]) + 1) % choices.length];
      profile.save();
      actions.apply();
      settings();
    };
    row('瞄准灵敏度', Math.round(p.sensitivity * 100) + '%', () =>
      toggle('sensitivity', [0.7, 1, 1.35, 1.7])
    );
    row('减少晃动和闪光', p.reduced ? '开' : '关', () => toggle('reduced', [false, true]));
    row('背景配乐', p.scoreMuted ? '关' : '开', () => toggle('scoreMuted', [false, true]));
    row('画面质量', { auto: '自动', low: '流畅', high: '精细' }[p.quality], () =>
      toggle('quality', ['auto', 'high', 'low'])
    );
    row(
      '全屏显示',
      document.fullscreenElement ? '退出全屏' : '进入全屏',
      document.fullscreenEnabled
        ? async () => {
            try {
              if (document.fullscreenElement) await document.exitFullscreen();
              else await document.documentElement.requestFullscreen();
              settings();
            } catch {
              $('panelText').textContent = '浏览器暂未允许全屏，可使用浏览器自带的全屏功能。';
            }
          }
        : null
    );
  }
  $('campaign').onclick = () => launch({ mode: 'story', chapter: next(), resume: p.checkpoint });
  $('raid').onclick = raid;
  $('chapters').onclick = chapters;
  $('locker').onclick = $('afterLocker').onclick = locker;
  $('settings').onclick = $('pauseSettings').onclick = settings;
  $('closePanel').onclick = close;
  refresh();
  return { refresh, close, isOpen: () => !panel.classList.contains('hidden') };
};
