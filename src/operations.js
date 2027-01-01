/* The campaign has one checkpoint per completed objective. Failed raids pay nothing. */
window.ZeroOps = (() => {
  'use strict';
  const episodes = [
    {
      name: '最后一班渡船',
      zone: '西港',
      time: '05:42',
      weather: '晨雾',
      intro: '救生艇都空了，值班室却还在呼叫。去西港把备用电源接上，找到那个没上船的人。',
      end: '林遥把一张湿透的船票递给你。背面写着「白鹭号，乘客 47 人」。那艘船还在雾里打转。',
      log: '码头广播 · 05:31',
      message: '今天最后一班渡船已经离港。落在候船室的蓝色雨衣，请失主到七号码头领取。',
    },
    {
      name: '雨幕里的航标',
      zone: '东堤',
      time: '06:18',
      weather: '暴雨',
      intro: '自动防御系统把白鹭号当成了入侵者。摧毁三个橙色干扰器，守住东堤的发射站，给船发出安全航线。',
      end: '航线已收到。白鹭号转过了防波堤。水下还有一组回波，正在沿着你的信号追上来。',
      log: '引航记录 · 06:09',
      message: '风浪六级。看不见岸，只有一个人在岸边拿手电，三短三长，一直没停。',
    },
    {
      name: '天亮之前',
      zone: '北岸',
      time: '06:51',
      weather: '破晓',
      intro: '到北岸把追踪信号切到自己身上。引开无人截击机「潮汐」，击毁它，赶上最后一架救援机。',
      end: '白鹭号通过外海浮标，47 人全部平安。塔台最后收到的消息是一个孩子问，明天还有船吗？\n林遥按下发话键。会有的。',
      log: '值班室 · 06:47',
      message: '蓝雨衣的口袋里有张画。上面是七号码头、四十七个小人，还有一座亮着灯的哨站。',
    },
  ];
  const weapons = [
    {
      name: 'AR–07  /  突击步枪',
      size: 30,
      delay: 0.115,
      reload: 1.45,
      kick: 0.004,
      spread: 0.005,
      zoom: 20,
      pellets: 1,
      damage: 31,
      range: 105,
    },
    {
      name: 'SG–12  /  近战霰弹',
      size: 7,
      delay: 0.72,
      reload: 1.85,
      kick: 0.035,
      spread: 0.064,
      zoom: 12,
      pellets: 9,
      damage: 21,
      range: 28,
    },
    {
      name: 'DM–4  /  精确步枪',
      size: 8,
      delay: 0.56,
      reload: 1.7,
      kick: 0.019,
      spread: 0.009,
      zoom: 47,
      pellets: 1,
      damage: 98,
      range: 135,
    },
  ];
  const mods = [
    { name: '制式套件', cost: 0, detail: '通用配置，三种武器随时切换' },
    { name: '稳压护甲', cost: 120, detail: '护盾上限增加 35' },
    { name: '短程电容', cost: 220, detail: '电磁脉冲冷却从 18 秒缩至 10 秒' },
    { name: '快拆弹匣', cost: 300, detail: '所有武器换弹时间缩短 35%' },
  ];
  const loot = [
    { name: '导航芯片', value: 60 },
    { name: '加密航图', value: 90 },
    { name: '声呐阵列', value: 130 },
    { name: '航行记录仪', value: 180 },
  ];
  const lastStage = [3, 3, 2];
  const storageKey = 'zero-tide-v5';
  const valid = (n, max = 1e8) => Number.isSafeInteger(n) && n >= 0 && n <= max;
  // One slot per chapter, raid map and classic run, with separate difficulty records.
  function recordSlot(mode, chapter, difficulty) {
    const offset = difficulty === 'relaxed' ? 5 : 0;
    if (mode === 'raid' && chapter === 1) return offset ? 11 : 10;
    return (mode === 'story' ? chapter : mode === 'raid' ? 3 : 4) + offset;
  }
  function normalize(data) {
    const unlocked = valid(data.unlocked, 2) ? data.unlocked : 0;
    const cp = data.checkpoint;
    const safe =
      cp &&
      valid(cp.chapter, unlocked) &&
      valid(cp.stage, lastStage[cp.chapter]) &&
      valid(cp.mask, 7) &&
      (cp.chapter === 1 ? (cp.stage === 0 ? cp.mask !== 7 : cp.mask === 7) : cp.mask === 0) &&
      ['normal', 'relaxed'].includes(cp.difficulty) &&
      ['kills', 'shots', 'hits', 'elapsed'].every((key) => valid(cp[key])) &&
      cp.hits <= cp.shots;
    const checkpoint = safe
      ? {
          chapter: cp.chapter,
          stage: cp.stage,
          mask: cp.mask,
          difficulty: cp.difficulty,
          kills: cp.kills,
          shots: cp.shots,
          hits: cp.hits,
          elapsed: cp.elapsed,
          relaxed: cp.difficulty === 'relaxed' || cp.relaxed === true,
        }
      : null;
    const state = {
      credits: valid(data.credits) ? data.credits : 0,
      unlocked,
      owned: valid(data.owned, 15) ? data.owned | 1 : 1,
      logs: valid(data.logs, 7) ? data.logs : 0,
      completed: valid(data.completed, 7) ? data.completed : 0,
      records: Array.from({ length: 12 }, (_, i) => (valid(data.records?.[i]) ? data.records[i] : 0)),
      checkpoint,
      mod: 0,
      reduced: !!data.reduced,
      sensitivity: [0.7, 1, 1.35, 1.7].includes(data.sensitivity) ? data.sensitivity : 1,
      quality: ['auto', 'high', 'low'].includes(data.quality) ? data.quality : 'auto',
      difficulty: data.difficulty === 'relaxed' ? 'relaxed' : 'normal',
      scoreMuted: !!data.scoreMuted,
    };
    if (valid(data.mod, 3) && state.owned & (1 << data.mod)) state.mod = data.mod;
    return state;
  }
  // Reject malformed backups in full. Local recovery may salvage individual good fields.
  function readBackup(text) {
    if (typeof text !== 'string' || text.length > 16384) return null;
    let file;
    try {
      file = JSON.parse(text);
    } catch {
      return null;
    }
    if (file?.format !== storageKey || !file.data || typeof file.data !== 'object') return null;
    const data = file.data,
      normalized = normalize(data);
    const chapters = [0, 1, 3, 7].indexOf(normalized.completed);
    if (chapters < 0 || normalized.unlocked !== Math.min(2, chapters)) return null;
    const matches = (a, b) => {
      if (a === b) return true;
      if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
        return false;
      return (
        Object.keys(a).length === Object.keys(b).length &&
        Object.keys(a).every((k) => Object.hasOwn(b, k) && matches(a[k], b[k]))
      );
    };
    return matches(normalized, data) ? normalized : null;
  }
  function profile() {
    let data = {},
      writable = true;
    try {
      data = JSON.parse(localStorage.getItem(storageKey) || '{}') || {};
    } catch {
      data = {};
    }
    const state = normalize(data);
    function backup() {
      return JSON.stringify({ format: storageKey, data: state }, null, 2);
    }
    function restore(text) {
      const replacement = readBackup(text);
      if (!replacement) return false;
      Object.assign(state, replacement);
      save();
      return true;
    }
    function save() {
      try {
        localStorage.setItem(storageKey, JSON.stringify(state));
        writable = true;
      } catch {
        writable = false;
      }
      return writable;
    }
    function equip(index) {
      if (!valid(index, mods.length - 1)) return false;
      if (!(state.owned & (1 << index))) {
        if (state.credits < mods[index].cost) return false;
        state.credits -= mods[index].cost;
        state.owned |= 1 << index;
      }
      state.mod = index;
      save();
      return true;
    }
    function award(mode, chapter, difficulty, seconds, cargo) {
      const raid = mode === 'raid',
        story = mode === 'story';
      const index = recordSlot(mode, chapter, difficulty);
      const score = raid ? cargo : Math.max(1, Math.floor(seconds));
      const record =
        !state.records[index] || (raid ? score > state.records[index] : score < state.records[index]);
      if (record) state.records[index] = score;
      const first = story && !(state.completed & (1 << chapter));
      if (story) {
        state.completed |= 1 << chapter;
        state.unlocked = Math.max(state.unlocked, Math.min(2, chapter + 1));
        state.checkpoint = null;
      }
      const credits = raid ? cargo : story ? (first ? 150 : 70) : 90;
      state.credits = Math.min(1e8, state.credits + credits);
      save();
      return { credits, record };
    }
    save();
    return {
      state,
      save,
      equip,
      award,
      backup,
      restore,
      get writable() {
        return writable;
      },
    };
  }
  return { episodes, weapons, mods, profile, loot, recordSlot, readBackup };
})();
