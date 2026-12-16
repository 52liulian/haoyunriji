(function(){
'use strict';

/* ==================================================================
   1. 基础工具
   ================================================================== */
var $  = function(s, r){ return (r || document).querySelector(s); };
var $$ = function(s, r){ return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

var DAY = 86400000;

/** HTML 转义，防止用户输入破坏结构 */
function esc(v){
  return String(v == null ? '' : v).replace(/[&<>"']/g, function(c){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
  });
}

/** 生成短 ID */
function uid(){
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/** 'YYYY-MM-DD' -> UTC 毫秒数（避开时区问题） */
function d2n(s){
  if(!s) return NaN;
  var p = String(s).split('-').map(Number);
  if(p.length !== 3 || isNaN(p[0])) return NaN;
  return Date.UTC(p[0], p[1] - 1, p[2]);
}

/** UTC 毫秒数 -> 'YYYY-MM-DD' */
function n2d(n){
  return new Date(n).toISOString().slice(0, 10);
}

/** Date -> 本地 'YYYY-MM-DD' */
function localDate(t){
  return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
}

/** 今天的 'YYYY-MM-DD'（本地时间） */
function todayStr(){
  return localDate(new Date());
}

/** '2026-03-05' -> '3月5日' */
function fmtCN(s){
  if(!s) return '';
  var p = s.split('-');
  return (+p[1]) + '月' + (+p[2]) + '日';
}

/** '2026-03-05' -> '03-05' */
function fmtShort(s){
  if(!s) return '';
  var p = s.split('-');
  return p[1] + '-' + p[2];
}

/** 取数字，非法返回 0 */
function num(v){
  var n = parseFloat(v);
  return isNaN(n) ? 0 : n;
}

/** 数字展示：过万转「万」，保留一位小数 */
function fmtNum(n){
  if(!n) return '—';
  if(n >= 10000){
    var v = (n / 10000).toFixed(1).replace(/\.0$/, '');
    return v + '万';
  }
  return Number(n).toLocaleString('zh-CN');
}

function clamp(v, a, b){ return Math.min(b, Math.max(a, v)); }

/** 轻提示 */
function toast(msg){
  var t = $('#toast');
  if(!t) return;
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(t._timer);
  t._timer = setTimeout(function(){ t.classList.remove('on'); }, 1900);
}

/* ==================================================================
   2. 数据层
   ================================================================== */
var STORE_KEY = 'haoyun_journal_v1';

/* ---- 补剂打卡 / 医院信息卡：默认结构与归一化 ---- */
/* 首次使用时给出的常见补剂，用户可在弹层里自行增删 */
var SUP_DEFAULT_ITEMS = ['叶酸', '铁剂', '钙片', 'DHA'];

/* 医院信息卡字段：表单、展示、判空共用这一份，避免三处各写一遍 */
var HOSPITAL_FIELDS = [
  { k: 'hospital', label: '医院' },
  { k: 'doctor',   label: '主治医生' },
  { k: 'dept',     label: '科室 / 楼层' },
  { k: 'phone',    label: '急诊电话' },
  { k: 'parking',  label: '停车 / 路线' },
  { k: 'note',     label: '备注' }
];

/**
 * 补剂数据归一化。
 * 结构：{ items:[{id,name}], days:{ 'YYYY-MM-DD': [补剂 id...] } }
 * 只有完全缺少 items 时才补默认清单；用户主动删空后保持空清单，不强行恢复。
 *
 * @param {Object|null} raw 来自数据库或备份的原始对象
 * @returns {Object} 可直接使用的补剂状态
 */
function normalizeSupplements(raw){
  var out = { items: [], days: {} };
  if(raw && Array.isArray(raw.items)){
    raw.items.forEach(function(it){
      if(!it) return;
      var name = String(it.name == null ? '' : it.name).trim();
      if(!name) return;
      out.items.push({ id: it.id || uid(), name: name });
    });
  }else{
    SUP_DEFAULT_ITEMS.forEach(function(n){ out.items.push({ id: uid(), name: n }); });
  }
  if(raw && raw.days && typeof raw.days === 'object'){
    var ids = {};
    out.items.forEach(function(it){ ids[it.id] = 1; });
    Object.keys(raw.days).forEach(function(d){
      var list = raw.days[d];
      if(!/^\d{4}-\d{2}-\d{2}$/.test(d) || !Array.isArray(list)) return;
      /* 已删除的补剂不再保留勾选痕迹 */
      var keep = list.filter(function(id){ return ids[id]; });
      if(keep.length) out.days[d] = keep;
    });
  }
  return out;
}

/**
 * 产检「下次复查」归一化。
 * 结构：{ 产检记录 id: { date, note } }，单独一张映射表存，不动 exams 表结构。
 * 日期不是 YYYY-MM-DD 的脏数据直接丢弃，避免污染首页待办。
 *
 * @param {Object|null} raw 来自数据库或备份的原始对象
 * @returns {Object} 可直接使用的复查映射
 */
function normalizeFollowUps(raw){
  var out = {};
  if(!raw || typeof raw !== 'object') return out;
  Object.keys(raw).forEach(function(id){
    var f = raw[id];
    if(!f || !/^\d{4}-\d{2}-\d{2}$/.test(String(f.date || ''))) return;
    out[id] = { date: String(f.date), note: f.note ? String(f.note) : '' };
  });
  return out;
}

/**
 * 医院信息卡归一化：固定六个文本字段，缺失一律补空串。
 * @param {Object|null} raw 原始对象
 * @returns {Object} 形如 {hospital, doctor, dept, phone, parking, note}
 */
function normalizeHospitalCard(raw){
  var out = {};
  HOSPITAL_FIELDS.forEach(function(f){
    var v = raw ? raw[f.k] : '';
    out[f.k] = (v == null) ? '' : String(v);
  });
  return out;
}

/** 医院卡是否已有内容（决定展示卡片还是空态） */
function hospitalHasData(){
  var h = state.hospitalCard || {};
  for(var i = 0; i < HOSPITAL_FIELDS.length; i++){
    if(String(h[HOSPITAL_FIELDS[i].k] || '').trim()) return true;
  }
  return false;
}

/* ---- 待产包：分类固定，清单 = 预设 + 自定义 ---- */
var BAG_CATS = [
  { k: 'doc',   name: '证件资料' },
  { k: 'mom',   name: '妈妈用品' },
  { k: 'baby',  name: '宝宝用品' },
  { k: 'other', name: '其他杂物' }
];

var BAG_PRESETS = [
  { id: 'bag-doc-1', cat: 'doc',  name: '身份证（双方）' },
  { id: 'bag-doc-2', cat: 'doc',  name: '医保卡 / 就诊卡' },
  { id: 'bag-doc-3', cat: 'doc',  name: '母子健康手册 / 产检本' },
  { id: 'bag-doc-4', cat: 'doc',  name: '结婚证' },
  { id: 'bag-doc-5', cat: 'doc',  name: '生育登记 / 准生材料' },
  { id: 'bag-doc-6', cat: 'doc',  name: '银行卡与少量现金' },
  { id: 'bag-mom-1', cat: 'mom',  name: '月子服 / 哺乳衣' },
  { id: 'bag-mom-2', cat: 'mom',  name: '一次性内裤' },
  { id: 'bag-mom-3', cat: 'mom',  name: '产褥垫' },
  { id: 'bag-mom-4', cat: 'mom',  name: '产妇卫生巾' },
  { id: 'bag-mom-5', cat: 'mom',  name: '防溢乳垫' },
  { id: 'bag-mom-6', cat: 'mom',  name: '拖鞋与厚袜子' },
  { id: 'bag-mom-7', cat: 'mom',  name: '洗漱用品' },
  { id: 'bag-mom-8', cat: 'mom',  name: '吸管杯 / 水杯' },
  { id: 'bag-mom-9', cat: 'mom',  name: '收腹带' },
  { id: 'bag-mom-10', cat: 'mom', name: '出院长袖外套' },
  { id: 'bag-baby-1', cat: 'baby', name: '纸尿裤（NB 号）' },
  { id: 'bag-baby-2', cat: 'baby', name: '包被' },
  { id: 'bag-baby-3', cat: 'baby', name: '和尚服 / 连体衣' },
  { id: 'bag-baby-4', cat: 'baby', name: '帽子与袜子' },
  { id: 'bag-baby-5', cat: 'baby', name: '奶瓶与备用奶粉' },
  { id: 'bag-baby-6', cat: 'baby', name: '湿巾与护臀膏' },
  { id: 'bag-baby-7', cat: 'baby', name: '纱布巾 / 浴巾' },
  { id: 'bag-other-1', cat: 'other', name: '产检资料袋' },
  { id: 'bag-other-2', cat: 'other', name: '充电器与充电宝' },
  { id: 'bag-other-3', cat: 'other', name: '零食 / 巧克力' },
  { id: 'bag-other-4', cat: 'other', name: '陪护用品' }
];

/**
 * 待产包状态归一化。
 * 结构：{ checked: { 条目 id: true }, custom: [{id, name, cat}] }
 * 预设条目 id 固定，自定义条目跟分类一起存，便于换机后完整恢复。
 *
 * @param {Object|null} raw 来自数据库或备份的原始对象
 * @returns {Object} 可直接使用的待产包状态
 */
function normalizeDeliveryBag(raw){
  var out = { checked: {}, custom: [] };
  if(raw && raw.checked && typeof raw.checked === 'object'){
    Object.keys(raw.checked).forEach(function(id){
      if(raw.checked[id]) out.checked[id] = true;
    });
  }
  if(raw && Array.isArray(raw.custom)){
    raw.custom.forEach(function(it){
      if(!it) return;
      var name = String(it.name == null ? '' : it.name).trim();
      if(!name) return;
      var cat = ['doc', 'mom', 'baby', 'other'].indexOf(it.cat) >= 0 ? it.cat : 'other';
      out.custom.push({ id: it.id || uid(), name: name, cat: cat });
    });
  }
  return out;
}

/* ---- 身体感受：五项 1–5 分 + 一句话，一天一条，走 logs 流水 ---- */
var FEEL_FIELDS = [
  { k: 'nausea',   label: '恶心', low: '没有', high: '很重' },
  { k: 'vomit',    label: '呕吐', low: '没有', high: '很重' },
  { k: 'swelling', label: '水肿', low: '没有', high: '很重' },
  { k: 'sleep',    label: '睡眠', low: '很差', high: '很好' },
  { k: 'mood',     label: '情绪', low: '低落', high: '很好' }
];

/** 身体感受表单里当前选中的分值（弹层内交互用，不落库） */
var feelPick = {};

/** 五项在趋势图上的固定配色（与图例一致） */
var FEEL_COLORS = {
  nausea: '#e8899b', vomit: '#cf7b52', swelling: '#b48ec9',
  sleep: '#6fa8c9', mood: '#7fbfa6'
};

var state = loadState();

function loadState(){
  var base = {
    profile: { name:'', lmp:'', edd:'', height:'', preWeight:'', province:'', city:'' },
    labs: [],
    exams: [],
    weights: [],
    dadTasks: {},
    birthGuide: {},
    /* 补剂打卡、医院信息卡、待产包：低频状态，随整份 state 一起落库 */
    supplements: normalizeSupplements(null),
    hospitalCard: normalizeHospitalCard(null),
    deliveryBag: normalizeDeliveryBag(null),
    /* 产检「下次复查」：按产检 id 存的独立映射，不占 exams 表字段 */
    followUps: {},
    /* 检查项自定义模板：低频配置，随整份 state 落库（misc.examTpl） */
    examTpl: [],
    /* 备份新鲜度：手动导出的时间戳 + 每周自动备份的时间戳（只在本机） */
    backupMeta: { lastExportAt: 0, lastAutoAt: 0, lastTryAt: 0 },
    logs: []
  };
  try{
    var raw = null;
    var needMigrate = false;
    var hasBridge = window.AndroidBridge
                 && typeof window.AndroidBridge.load === 'function'
                 && typeof window.AndroidBridge.save === 'function';
    if(hasBridge){
      raw = window.AndroidBridge.load();            /* 从 SQLite 读取 */
      if(!raw){
        /* 首次升级：数据库为空时，把旧版 localStorage 数据迁移过来 */
        var old = localStorage.getItem(STORE_KEY);
        if(old){ raw = old; needMigrate = true; }
      }
    }else{
      raw = localStorage.getItem(STORE_KEY);        /* 浏览器预览环境兜底 */
    }
    if(raw){
      var s = JSON.parse(raw);
      if(s && typeof s === 'object'){
        base.profile = Object.assign(base.profile, s.profile || {});
        base.labs  = Array.isArray(s.labs)  ? s.labs  : [];
        base.exams = Array.isArray(s.exams) ? s.exams : [];
        /* 兼容早期没有体重记录的版本 */
        base.weights = Array.isArray(s.weights) ? s.weights : [];
        /* 兼容早期没有清单/指南勾选状态的版本 */
        base.dadTasks   = (s.dadTasks && typeof s.dadTasks === 'object') ? s.dadTasks : {};
        base.birthGuide = (s.birthGuide && typeof s.birthGuide === 'object') ? s.birthGuide : {};
        /* 兼容早期没有补剂打卡 / 医院信息卡 / 待产包的版本 */
        base.supplements  = normalizeSupplements(s.supplements);
        base.hospitalCard = normalizeHospitalCard(s.hospitalCard);
        base.deliveryBag  = normalizeDeliveryBag(s.deliveryBag);
        /* 兼容 v1.7.2 及更早没有「下次复查」的版本 */
        base.followUps    = normalizeFollowUps(s.followUps);
        /* 兼容 v1.7.5 及更早没有检查项模板的版本 */
        base.examTpl      = normalizeExamTemplates(s.examTpl);
        /* 备份元信息：手动导出计时 + 自动备份计时（v1.7.5 新增 lastAutoAt / lastTryAt） */
        base.backupMeta = {
          lastExportAt: (s.backupMeta && +s.backupMeta.lastExportAt) || 0,
          lastAutoAt: (s.backupMeta && +s.backupMeta.lastAutoAt) || 0,
          lastTryAt: (s.backupMeta && +s.backupMeta.lastTryAt) || 0
        };
        /* 兼容早期没有高频流水的版本 */
        base.logs = Array.isArray(s.logs) ? s.logs : [];
      }
      if(needMigrate){ window.AndroidBridge.save(raw); } /* 迁移数据落库 */
    }
  }catch(e){ /* 读取失败时用空数据 */ }
  return base;
}

function saveState(){
  /* 数据变了，事件流缓存必须失效（否则首页/时间线仍显示旧的合并结果） */
  invalidateEventsCache();
  try{
    var json = JSON.stringify(stateForStore());
    if(window.AndroidBridge && typeof window.AndroidBridge.save === 'function'){
      /* App 内写入 SQLite：容量远大于 localStorage，照片可稳定保存 */
      if(window.AndroidBridge.save(json)) return true;
      toast('保存失败，请重试');
      return false;
    }
    /* 浏览器预览环境仍用 localStorage */
    localStorage.setItem(STORE_KEY, json);
    return true;
  }catch(e){
    toast('保存失败：' + (e && e.message ? e.message : '未知错误'));
    return false;
  }
}

/** 原生照片接口是否可用；老版本 APK 没有这两个方法时退回整份 dataURL 方案 */
function photoBridge(){
  return !!(window.AndroidBridge
    && typeof window.AndroidBridge.savePhoto === 'function'
    && typeof window.AndroidBridge.readPhoto === 'function');
}

/** 原生 logs 增量接口是否可用；老版本 APK 没有这些方法时退回整份保存 */
function logsBridge(){
  return !!(window.AndroidBridge
    && typeof window.AndroidBridge.appendLog === 'function'
    && typeof window.AndroidBridge.updateLog === 'function'
    && typeof window.AndroidBridge.deleteLog === 'function'
    && typeof window.AndroidBridge.replaceLogs === 'function');
}

/**
 * 生成给原生层落库的副本。
 * 已落盘的照片只保留文件名与尺寸，避免每次保存都把几 MB base64 重新搬运、重新写文件。
 * @returns {Object} 与 state 同形、可直接序列化的对象
 */
function stateForStore(){
  var out = {};
  for(var k in state){ out[k] = state[k]; }
  /* 高频流水走 logs 增量接口，不随整份保存重写；浏览器预览无桥接时仍整份存 */
  if(logsBridge()) delete out.logs;
  out.exams = (state.exams || []).map(function(e){
    var o = {};
    for(var f in e){ o[f] = e[f]; }
    o.images = (e.images || []).map(function(im){
      if(im && im.name){
        return { name: im.name, thumbName: im.thumbName || '', w: im.w || 0, h: im.h || 0 };
      }
      /* 未落盘（浏览器环境 / 老 APK / 写入失败）：仍按 dataURL 交给原生 */
      return {
        data: (im && im.data) || '',
        thumb: (im && im.thumb) || '',
        w: (im && im.w) || 0,
        h: (im && im.h) || 0
      };
    });
    return o;
  });
  return out;
}

/**
 * 新照片立即落盘：成功后记下文件名，并释放内存里的原图 base64。
 * 浏览器环境或老 APK 无接口时原样返回。
 * @param {Object} im 照片对象 {data, thumb, w, h}
 * @returns {Object} 同一个照片对象（可能已补 name / thumbName）
 */
function persistImage(im){
  if(!im || im.name || !im.data || !photoBridge()) return im;
  try{
    var raw = window.AndroidBridge.savePhoto(im.data, im.thumb || '');
    var res = raw ? JSON.parse(raw) : null;
    if(res && res.data){
      im.name = res.data;
      im.thumbName = res.thumb || '';
      im.size = Math.round((im.data.length - 22) * 0.75);
      if(im.thumb) im.data = '';   /* 有缩略图即可显示，原图不必常驻内存 */
    }
  }catch(e){ /* 落盘失败时保留 data，保存时会按旧格式再写一次 */ }
  return im;
}

/**
 * 取原图 dataURL：内存有就用，否则按文件名向原生层读取。
 * @param {Object} im 照片对象
 * @returns {string} dataURL，读取失败退回缩略图
 */
function imageFullData(im){
  if(!im) return '';
  if(im.data) return im.data;
  if(im.name && window.AndroidBridge && typeof window.AndroidBridge.readPhoto === 'function'){
    try{
      var d = window.AndroidBridge.readPhoto(im.name);
      if(d){ im.data = d; return d; }
    }catch(e){ /* 读取失败时退回缩略图 */ }
  }
  return im.thumb || '';
}

/** 取缩略图 dataURL：缺失时按 thumbName 读回，仍失败返回空串 */
function imageThumbData(im){
  if(!im) return '';
  if(im.thumb) return im.thumb;
  if(im.thumbName && window.AndroidBridge && typeof window.AndroidBridge.readPhoto === 'function'){
    try{
      var t = window.AndroidBridge.readPhoto(im.thumbName);
      if(t){ im.thumb = t; return t; }
    }catch(e){ /* 忽略，交给调用方兜底 */ }
  }
  return '';
}

/* ==================================================================
   2.1 字号三档
   ================================================================== */
var FONT_KEY = 'haoyun_font_v1';
var FONT_LABELS = ['小', '标准', '大'];
var FONT_STEPS = [92, 100, 112];

/** 读取本机字号偏好：0 小 / 1 标准 / 2 大，缺失或越界按标准 */
var fontLevel = (function(){
  try{
    var v = parseInt(localStorage.getItem(FONT_KEY), 10);
    return (v === 0 || v === 1 || v === 2) ? v : 1;
  }catch(e){ return 1; }
})();

/**
 * 应用当前字号档位：App 内走原生 textZoom，浏览器预览用页面缩放兜底。
 */
function applyFontLevel(){
  var pct = FONT_STEPS[fontLevel] || 100;
  if(window.AndroidBridge && typeof window.AndroidBridge.setTextZoom === 'function'){
    try{ window.AndroidBridge.setTextZoom(pct); return; }catch(e){ /* 老 APK 无接口时退回页面缩放 */ }
  }
  document.documentElement.style.zoom = pct / 100;
}

/**
 * 切换字号档位并持久化，立即生效。
 *
 * @param {number} level 0 小 / 1 标准 / 2 大
 */
function setFontLevel(level){
  fontLevel = (level === 0 || level === 1 || level === 2) ? level : 1;
  try{ localStorage.setItem(FONT_KEY, String(fontLevel)); }catch(e){ /* 隐私模式写入失败不影响本次生效 */ }
  applyFontLevel();
  render();
  toast('字号已切换为「' + FONT_LABELS[fontLevel] + '」');
}

/* ==================================================================
   2.2 高频流水（logs）
   ================================================================== */

/**
 * 新增一条高频流水（身体感受等）。
 * App 内只调 appendLog 单条落库，不触发整份 state 保存。
 *
 * @param {string} kind 记录类型，如 feeling
 * @param {Object} payload 该类型的字段（备注等）
 * @param {Date} [when] 记录时间，默认当前
 * @returns {Object|null} 成功返回记录对象，失败返回 null
 */
function addLog(kind, payload, when){
  var t = when || new Date();
  var rec = {
    id: uid(),
    kind: kind,
    date: localDate(t),
    minute: t.getHours() * 60 + t.getMinutes(),
    payload: payload || {},
    created: t.getTime()
  };
  if(logsBridge()){
    var ok = false;
    try{ ok = window.AndroidBridge.appendLog(JSON.stringify(rec)); }catch(e){ ok = false; }
    if(!ok){ toast('记录保存失败，请重试'); return null; }
  }
  state.logs.push(rec);
  invalidateEventsCache();
  if(!logsBridge()) saveState();
  return rec;
}

/**
 * 更新一条流水；记录不存在时由原生层插入。
 *
 * @param {Object} rec 已合并新字段的记录对象（必须含 id）
 * @returns {boolean} 是否更新成功
 */
function patchLog(rec){
  if(!rec || !rec.id) return false;
  if(logsBridge()){
    try{
      if(!window.AndroidBridge.updateLog(JSON.stringify(rec))){
        toast('更新失败，请重试');
        return false;
      }
    }catch(e){ toast('更新失败，请重试'); return false; }
  }
  var arr = state.logs || [];
  var found = false;
  for(var i = 0; i < arr.length; i++){
    if(arr[i].id === rec.id){ arr[i] = rec; found = true; break; }
  }
  if(!found) arr.push(rec);
  state.logs = arr;
  invalidateEventsCache();
  if(!logsBridge()) saveState();
  return true;
}

/**
 * 删除一条流水。
 *
 * @param {string} id 记录 id
 * @returns {boolean} 是否删除成功
 */
function removeLog(id){
  if(!id) return false;
  if(logsBridge()){
    try{
      if(!window.AndroidBridge.deleteLog(id)) return false;
    }catch(e){ return false; }
  }
  state.logs = (state.logs || []).filter(function(x){ return x.id !== id; });
  invalidateEventsCache();
  if(!logsBridge()) saveState();
  return true;
}

/**
 * 整表替换流水：导入备份、清空数据时使用。
 * 原生可用时只动 logs 表；浏览器预览退回随整份 state 保存。
 *
 * @param {Array} list 流水数组
 * @returns {boolean} 是否写入成功
 */
function replaceLogsState(list){
  var arr = Array.isArray(list) ? list : [];
  if(logsBridge()){
    try{
      if(window.AndroidBridge.replaceLogs(JSON.stringify(arr)) < 0){
        toast('流水保存失败，请重试');
        return false;
      }
    }catch(e){ toast('流水保存失败，请重试'); return false; }
  }
  state.logs = arr;
  invalidateEventsCache();
  if(!logsBridge()) saveState();
  return true;
}

/* ==================================================================
   3. 孕期计算
   ================================================================== */
/** 根据日期算孕周；未设置末次月经时返回 null */
function gestAge(dateStr){
  var lmp = state.profile.lmp;
  var d = dateStr || todayStr();
  if(!lmp || !d) return null;
  var days = Math.round((d2n(d) - d2n(lmp)) / DAY);
  if(isNaN(days) || days < 0) return null;
  return { days: days, w: Math.floor(days / 7), d: days % 7 };
}

/** 孕周文本：孕 12 周 +3 天 */
function fmtWeek(g){
  if(!g) return '—';
  return '孕 ' + g.w + ' 周' + (g.d ? ' +' + g.d + ' 天' : '');
}

/** 短孕周：12w+3 */
function fmtWeekShort(g){
  if(!g) return '—';
  return g.w + 'w' + (g.d ? '+' + g.d : '');
}

/** 预产期：优先取档案里的 edd，否则 LMP + 280 天 */
function getEdd(){
  var p = state.profile;
  if(p.edd) return p.edd;
  if(p.lmp) return n2d(d2n(p.lmp) + 280 * DAY);
  return '';
}

/** 孕期阶段 */
function stageOf(days){
  if(days < 98)  return { name:'孕早期', tip:'补充叶酸，避免剧烈运动，注意休息' };
  if(days < 196) return { name:'孕中期', tip:'均衡营养、适度散步，按时产检' };
  return { name:'孕晚期', tip:'按时产检，留意见红与破水，准备好待产包' };
}

/* ---------------- 体重与增重参考 ---------------- */
/** 孕前 BMI；缺身高或体重返回 0 */
function bmiOf(){
  var h = num(state.profile.height) / 100;
  var w = num(state.profile.preWeight);
  if(!h || !w) return 0;
  return w / (h * h);
}

/** BMI 分类（IOM 孕期增重建议分组：偏瘦 / 正常 / 超重 / 肥胖） */
function bmiCat(bmi){
  if(bmi < 18.5) return { k:'low',    t:'偏瘦', lo:12.5, hi:18   };
  if(bmi < 25)   return { k:'normal', t:'正常', lo:11.5, hi:16   };
  if(bmi < 30)   return { k:'over',   t:'超重', lo:7,    hi:11.5 };
  return           { k:'obese',  t:'肥胖', lo:5,    hi:9    };
}

/**
 * 给定孕周（周，可带小数），返回推荐的「累计增重」区间 [lo, hi]（kg）
 * 采用 IOM 2009 思路：孕早期增重少，之后按周匀速增长，
 * 到 40 周时正好落在该 BMI 分组的总增重建议范围内。
 */
function recommendGain(week){
  var bmi = bmiOf();
  if(!bmi) return null;

  var cat = bmiCat(bmi);
  var earlyLo = cat.k === 'low' ? 1.5 : 1.0;
  var earlyHi = cat.k === 'low' ? 2.5 : (cat.k === 'normal' ? 2.0 : 1.5);
  var rateLo  = (cat.lo - earlyLo) / 27;
  var rateHi  = (cat.hi - earlyHi) / 27;

  var w = clamp(week, 0, 42);
  if(w <= 13){
    return { lo: earlyLo * w / 13, hi: earlyHi * w / 13 };
  }
  return { lo: earlyLo + rateLo * (w - 13), hi: earlyHi + rateHi * (w - 13) };
}

/** 体重记录倒序 */
function sortedWeights(){
  return state.weights.slice().sort(function(a, b){
    var c = String(b.date).localeCompare(String(a.date));
    if(c !== 0) return c;
    return (b.created || 0) - (a.created || 0);
  });
}

/** 体重概况：最新体重、累计增重、BMI、是否在推荐区间 */
function weightStats(){
  var ws = sortedWeights();
  if(!ws.length) return null;

  var latest = ws[0];
  var pre = num(state.profile.preWeight);
  var bmi = bmiOf();
  var gain = pre ? num(latest.kg) - pre : null;
  var g = gestAge(latest.date);
  var rec = g ? recommendGain(g.w + g.d / 7) : null;

  var flag = '';
  if(rec && gain !== null){
    if(gain > rec.hi + 0.8) flag = 'high';
    else if(gain < rec.lo - 0.8) flag = 'low';
    else flag = 'ok';
  }

  return { latest: latest, pre: pre, bmi: bmi, gain: gain, rec: rec, flag: flag, age: g };
}

/* ==================================================================
   4. 检查项目模板
   ================================================================== */
var EXAM_TYPES = [
  { key:'us1', label:'早孕B超', weeks:'6–8 周', items:[
    { n:'孕囊大小', u:'mm' }, { n:'胎芽长度', u:'mm' },
    { n:'胎心搏动', u:'' }, { n:'孕囊位置', u:'' }
  ]},
  { key:'nt', label:'NT 检查', weeks:'11–13+6 周', items:[
    { n:'NT 厚度', u:'mm' }, { n:'头臀长 CRL', u:'mm' },
    { n:'鼻骨', u:'' }, { n:'静脉导管血流', u:'' }
  ]},
  { key:'tang', label:'唐氏筛查', weeks:'15–20 周', items:[
    { n:'21-三体风险', u:'' }, { n:'18-三体风险', u:'' }, { n:'开放性神经管缺陷', u:'' }
  ]},
  { key:'nipt', label:'无创 DNA（NIPT）', weeks:'12–22 周', items:[
    { n:'21-三体', u:'' }, { n:'18-三体', u:'' }, { n:'13-三体', u:'' }, { n:'性染色体', u:'' }
  ]},
  { key:'amnio', label:'羊水穿刺', weeks:'16–22 周', items:[
    { n:'染色体核型', u:'' }, { n:'基因芯片', u:'' }
  ]},
  { key:'struct', label:'大排畸B超', weeks:'20–24 周', items:[
    { n:'双顶径 BPD', u:'mm' }, { n:'股骨长 FL', u:'mm' }, { n:'腹围 AC', u:'mm' },
    { n:'羊水指数 AFI', u:'cm' }, { n:'胎盘位置', u:'' }, { n:'胎盘分级', u:'' }
  ]},
  { key:'ogtt', label:'糖耐量试验 OGTT', weeks:'24–28 周', items:[
    { n:'空腹血糖', u:'mmol/L' }, { n:'1 小时血糖', u:'mmol/L' }, { n:'2 小时血糖', u:'mmol/L' }
  ]},
  { key:'routine', label:'血尿常规', weeks:'每次产检', items:[
    { n:'血红蛋白', u:'g/L' }, { n:'白细胞', u:'×10⁹/L' }, { n:'血小板', u:'×10⁹/L' },
    { n:'尿蛋白', u:'' }, { n:'尿糖', u:'' }
  ]},
  { key:'thyroid', label:'甲功 / 肝肾功能', weeks:'孕早期', items:[
    { n:'TSH', u:'mIU/L' }, { n:'FT4', u:'pmol/L' }, { n:'ALT', u:'U/L' }, { n:'肌酐', u:'μmol/L' }
  ]},
  { key:'nst', label:'胎心监护 NST', weeks:'32 周起', items:[
    { n:'胎心基线', u:'次/分' }, { n:'变异', u:'' }, { n:'加速', u:'' }, { n:'减速', u:'' }
  ]},
  { key:'us2', label:'孕晚期B超', weeks:'30–40 周', items:[
    { n:'双顶径 BPD', u:'mm' }, { n:'股骨长 FL', u:'mm' }, { n:'腹围 AC', u:'mm' },
    { n:'估计体重 EFW', u:'g' }, { n:'羊水指数 AFI', u:'cm' }, { n:'脐动脉 S/D', u:'' }
  ]},
  { key:'gbs', label:'GBS 筛查', weeks:'35–37 周', items:[
    { n:'B 族链球菌', u:'' }
  ]},
  { key:'other', label:'其他检查', weeks:'自定', items:[] }
];

/** 产检计划（天数区间，按 LMP 起算） */
var PLAN = [
  { key:'us1',     from:42,  to:63  },
  { key:'nt',      from:77,  to:97  },
  { key:'tang',    from:105, to:140 },
  { key:'struct',  from:140, to:168 },
  { key:'ogtt',    from:168, to:196 },
  { key:'nst',     from:224, to:280 },
  { key:'gbs',     from:245, to:259 }
];

function typeLabel(key){
  for(var i = 0; i < EXAM_TYPES.length; i++){
    if(EXAM_TYPES[i].key === key) return EXAM_TYPES[i].label;
  }
  return '检查';
}
function typeWeeks(key){
  for(var i = 0; i < EXAM_TYPES.length; i++){
    if(EXAM_TYPES[i].key === key) return EXAM_TYPES[i].weeks;
  }
  return '';
}

/* ==================================================================
   4.1 关键指标跨次趋势（只聚合产检记录里的同名指标项）
   ================================================================== */
/* 默认三项：产检里反复出现、通用参考区间稳定，能看出跨次变化。
   keys 与参考区间表同一套宽松匹配（去空格、转小写、允许前缀）。 */
var KEY_METRICS = [
  { k:'hb',  name:'血红蛋白', keys:['血红蛋白', 'hb', 'hgb'] },
  { k:'tsh', name:'TSH',      keys:['tsh', '促甲状腺素'] },
  { k:'glu', name:'空腹血糖', keys:['空腹血糖', '空腹葡萄糖'] }
];

/** 按 key 取关键指标定义；未知 key 回退第一项 */
function keyMetricOf(k){
  for(var i = 0; i < KEY_METRICS.length; i++){
    if(KEY_METRICS[i].k === k) return KEY_METRICS[i];
  }
  return KEY_METRICS[0];
}

/**
 * 指标项名称是否属于某个关键指标。
 * @param {Object} m KEY_METRICS 中的一项
 * @param {string} name 用户填写的指标名
 * @returns {boolean} 命中返回 true
 */
function metricMatches(m, name){
  var key = refKeyOf(name);
  if(!key) return false;
  for(var i = 0; i < m.keys.length; i++){
    var k = refKeyOf(m.keys[i]);
    if(key === k || key.indexOf(k) === 0) return true;
  }
  return false;
}

/**
 * 聚合某一关键指标的历次值。
 * 同一天录了多次只保留最后创建的那条，避免同一份报告录两遍画出重叠点；
 * 非数值（如「阴性」「<0.5」以外的文字）直接跳过，不猜。
 *
 * @param {Object} m KEY_METRICS 中的一项
 * @returns {Array} 按日期正序 [{date, v, unit, examId, created}]
 */
function keyMetricPoints(m){
  var byDate = {};
  state.exams.forEach(function(e){
    var created = e.created || 0;
    (e.items || []).forEach(function(it){
      if(!it || !it.v) return;
      if(!metricMatches(m, it.n)) return;
      var v = parseFloat(String(it.v).replace(/[<>≤≥]/g, ''));
      if(isNaN(v)) return;
      var prev = byDate[e.date];
      if(prev && prev.created > created) return;
      byDate[e.date] = { date: e.date, v: v, unit: it.u || '', examId: e.id, created: created };
    });
  });
  var out = [];
  Object.keys(byDate).forEach(function(d){ out.push(byDate[d]); });
  out.sort(function(a, b){ return String(a.date).localeCompare(String(b.date)); });
  return out;
}

/* ==================================================================
   4.2 产检「下次复查」
   ================================================================== */
/**
 * 取某条产检填写的下次复查。
 * @param {string} examId 产检记录 id
 * @returns {null|Object} {date, note}；没填返回 null
 */
function followUpOf(examId){
  var f = (state.followUps || {})[examId];
  return (f && f.date) ? f : null;
}

/**
 * 写入或清除某条产检的下次复查。
 * @param {string} examId 产检记录 id
 * @param {Object|null} fu {date, note}；无日期视为清除
 * @returns {void}
 */
function setFollowUp(examId, fu){
  if(!examId) return;
  if(!state.followUps) state.followUps = {};
  if(!fu || !fu.date){ delete state.followUps[examId]; return; }
  state.followUps[examId] = { date: fu.date, note: fu.note || '' };
}

/**
 * 复查是否已完成：之后又记了一条日期不早于复查日的产检，即视为已去过。
 * @param {string} examId 原产检记录 id
 * @param {string} date 复查日期
 * @returns {boolean} 已完成返回 true
 */
function followUpDone(examId, date){
  if(!date) return false;
  var t = d2n(date);
  if(isNaN(t)) return false;
  for(var i = 0; i < state.exams.length; i++){
    var e = state.exams[i];
    if(e.id === examId) continue;
    if(d2n(e.date) >= t) return true;
  }
  return false;
}

/**
 * 未完成的复查待办，按复查日期正序。
 * @returns {Array} [{examId, type, date, note, days, overdue}]
 */
function pendingFollowUps(){
  var today = d2n(todayStr());
  var out = [];
  state.exams.forEach(function(e){
    var fu = followUpOf(e.id);
    if(!fu) return;
    if(followUpDone(e.id, fu.date)) return;
    var days = Math.round((d2n(fu.date) - today) / DAY);
    out.push({ examId: e.id, type: e.type, date: fu.date, note: fu.note || '', days: days, overdue: days < 0 });
  });
  out.sort(function(a, b){ return String(a.date).localeCompare(String(b.date)); });
  return out;
}

/* ==================================================================
   5. 视图渲染
   ================================================================== */
var currentTab = 'home';
var metricPane = 'lab';   // 指标页内部分段：lab（血值） / weight（体重）
var birthPane = 'dad';    // 生育页内部分段：dad（爸爸行动清单） / guide（出生办理指南）

/**
 * 供原生层切换 Tab：桌面组件点击后由 MainActivity 通过 evaluateJavascript 调用。
 * @param {string} tab home / metrics / exams / timeline / birth
 * @returns {void}
 */
window.__openTab = function(tab){
  if(!tab) return;
  if(tab !== 'home' && tab !== 'metrics' && tab !== 'exams'
     && tab !== 'timeline' && tab !== 'birth') return;
  if(typeof closeSheet === 'function') closeSheet();   // 组件跳转时先收起已打开的弹层
  currentTab = tab;
  render();
  window.scrollTo(0, 0);
};

/**
 * 供原生层执行页面内快捷动作：桌面组件分区点击后由 MainActivity 调用。
 * @param {string} action supp（补剂打卡）/ add-weight（体重录入）/ bag（待产包）
 * @returns {void}
 */
window.__openAction = function(action){
  if(!action) return;
  if(action === 'supp'){ openSupplementSheet(); return; }
  if(action === 'add-weight'){
    currentTab = 'metrics';
    metricPane = 'weight';
    render();
    setTimeout(function(){ openWeightForm(null, todayStr()); }, 60);
    return;
  }
  if(action === 'bag'){
    if(typeof closeSheet === 'function') closeSheet();
    currentTab = 'birth';
    birthPane = 'bag';
    render();
    window.scrollTo(0, 0);
  }
};

/**
 * 空态卡片：图标 + 标题 + 说明 + 可选主动作。
 *
 * @param {Object} o {title 标题, desc 说明, action:{label 按钮文案, act 动作名, tab?, pane?}}
 * @returns {string} 可直接插入页面的 HTML
 */
function emptyCard(o){
  var a = (o && o.action) || null;
  return '<div class="card"><div class="empty"><div class="ico">◌</div>'
    +  '<p>' + esc((o && o.title) || '') + (o && o.desc ? '<br>' + esc(o.desc) : '') + '</p>'
    +  (a
        ? '<button class="btn btn-ghost" data-act="' + esc(a.act) + '"'
            + (a.tab ? ' data-tab="' + esc(a.tab) + '"' : '')
            + (a.pane ? ' data-pane="' + esc(a.pane) + '"' : '') + '>' + esc(a.label) + '</button>'
        : '')
    +  '</div></div>';
}

function render(){
  var main = $('#main');
  var html = '';
  if(currentTab === 'home')        html = viewHome();
  else if(currentTab === 'metrics')html = viewMetrics();
  else if(currentTab === 'exams')  html = viewExams();
  else if(currentTab === 'timeline') html = viewTimeline();
  else if(currentTab === 'birth')  html = viewBirth();
  else                              html = viewSettings();

  main.innerHTML = html;
  updateTabs();

  if(currentTab === 'metrics'){
    requestAnimationFrame(function(){
      if(metricPane === 'weight') drawWeightChart();
      else if(metricPane === 'lab') drawLabChart();
      else if(metricPane === 'feeling') drawFeelTrend();
      else if(metricPane === 'key') drawKeyChart();
    });
  }
}

function updateTabs(){
  $$('#tabbar button').forEach(function(b){
    b.classList.toggle('active', b.dataset.tab === currentTab);
  });
  /* 设置改为顶栏齿轮：停留在设置页时隐藏，避免重复入口 */
  var gear = $('#topGear');
  if(gear) gear.classList.toggle('hidden', currentTab === 'settings');
}

/* ---------------- 首页 ---------------- */
function viewHome(){
  var p = state.profile;
  var today = todayStr();
  var g = gestAge(today);
  var edd = getEdd();
  var html = '';

  /* --- Hero --- */
  if(!g){
    html += '<div class="hero hero-empty">'
         +  '<h2>先记录你的孕期信息</h2>'
         +  '<p>填写末次月经第一天，自动帮你算孕周、预产期和产检时间</p>'
         +  '<button class="btn btn-primary" data-act="edit-profile">设置孕期信息</button>'
         +  '</div>';
  }else{
    var pct = clamp(g.days / 280 * 100, 0, 100);
    var leftDays = edd ? Math.round((d2n(edd) - d2n(today)) / DAY) : null;
    var st = stageOf(g.days);
    var leftTxt = leftDays === null ? '预产期未设置'
                 : leftDays > 0 ? ('距预产期还有 ' + leftDays + ' 天')
                 : leftDays === 0 ? '今天就是预产期'
                 : ('已超过预产期 ' + (-leftDays) + ' 天');

    html += '<div class="hero">'
         +   '<div class="hero-top">'
         +     '<span class="pill">' + st.name + '</span>'
         +     '<span class="hero-date">' + fmtCN(today) + '</span>'
         +   '</div>'
         +   '<div class="hero-week"><b>' + g.w + '</b> 周 <b>' + g.d + '</b> 天</div>'
         +   '<div class="hero-meta">' + leftTxt + (edd ? ' · 预产期 ' + edd : '') + '</div>'
         +   '<div class="hero-bar"><i style="width:' + pct.toFixed(1) + '%"></i></div>'
         +   '<div class="hero-foot"><span>已孕 ' + g.days + ' 天</span><span>' + Math.round(pct) + '%</span></div>'
         +   '<button class="hero-card-btn" data-act="week-card">生成孕周卡片 ›</button>'
         + '</div>';
  }

  /* --- 快捷操作 --- */
  html += '<div class="quick">'
       +   '<button class="qbtn" data-act="add-lab">'
       +     '<span class="qi">＋</span><b>记录 HCG / 孕酮</b><small>输入抽血结果，自动画趋势</small>'
       +   '</button>'
       +   '<button class="qbtn alt" data-act="add-exam">'
       +     '<span class="qi">＋</span><b>新增产检记录</b><small>B超、NT、糖耐等各类检查</small>'
       +   '</button>'
       + '</div>';

  /* --- 爸爸行动清单入口 --- */
  var dadTasks = state.dadTasks || null;
  var dadDone = 0, dadTotal = 0;
  if(dadTasks){ for(var dk in dadTasks){ if(dadTasks[dk]) dadDone++; dadTotal++; } }
  var dadProgress = (dadTasks && dadTotal) ? (dadDone + '/' + dadTotal) : '待开始';
  html += '<div class="card" data-act="tab" data-tab="birth" data-pane="dad" style="cursor:pointer;margin-top:14px">'
       +   '<div class="item">'
       +     '<span class="dot mint"></span>'
       +     '<div class="item-main">'
       +       '<div class="item-title"><b>爸爸行动清单</b></div>'
       +       '<div class="item-sub">待产到出生，陪产爸爸该做的事</div>'
       +     '</div>'
       +     '<div class="item-ops"><span style="font-size:12px;color:var(--ink3);display:flex;align-items:center;gap:3px">' + dadProgress + ' ›</span></div>'
       +   '</div>'
       + '</div>';

  /* --- 医院信息入口：孕晚期半夜出发前最常翻的一张卡 --- */
  var hc = state.hospitalCard || {};
  var hcDone = hospitalHasData();
  var hcSub = hcDone
    ? ((hc.hospital || '医院信息') + (String(hc.phone || '').trim() ? ' · 急诊电话已记' : ''))
    : '医院 · 医生 · 急诊电话';
  html += '<div class="card" data-act="goto-hospital" style="cursor:pointer;margin-top:10px">'
       +   '<div class="item">'
       +     '<span class="dot ' + (hcDone ? 'mint' : 'gray') + '"></span>'
       +     '<div class="item-main">'
       +       '<div class="item-title"><b>医院信息</b></div>'
       +       '<div class="item-sub">' + esc(hcSub) + '</div>'
       +     '</div>'
       +     '<div class="item-ops"><span style="font-size:12px;color:var(--ink3);display:flex;align-items:center;gap:3px">'
       +       (hcDone ? '查看' : '去填写') + ' ›</span></div>'
       +   '</div>'
       + '</div>';

  /* --- 体重 --- */
  var wst = weightStats();
  html += '<div class="sec-title"><h3>体重</h3>'
       +  (wst ? '<button class="link" data-act="goto-weight">查看曲线 ›</button>'
              : '<button class="link" data-act="add-weight">＋ 记录</button>')
       + '</div>';

  if(!wst){
    html += '<div class="card"><div class="item">'
         +   '<span class="dot amber"></span>'
         +   '<div class="item-main">'
         +     '<div class="item-title"><b>还没有体重记录</b></div>'
         +     '<div class="item-sub">每周称一次，看看增长是否在合理区间</div>'
         +   '</div>'
         +   '<div class="item-ops"><button class="icon-btn" data-act="add-weight" title="记录体重">＋</button></div>'
         + '</div></div>';
  }else{
    html += '<div class="card">'
         +  '<div class="mini-grid three">'
         +    '<div class="mini"><span>当前体重</span><b>' + num(wst.latest.kg) + '</b>'
         +      '<small>kg · ' + fmtCN(wst.latest.date) + '</small></div>'
         +    '<div class="mini"><span>累计增重</span><b>'
         +      (wst.gain === null ? '—' : (wst.gain >= 0 ? '+' : '') + wst.gain.toFixed(1)) + '</b>'
         +      '<small>' + (wst.pre ? '孕前 ' + wst.pre + ' kg' : '未填孕前体重') + '</small></div>'
         +    '<div class="mini"><span>孕前 BMI</span><b>' + (wst.bmi ? wst.bmi.toFixed(1) : '—') + '</b>'
         +      '<small>' + (wst.bmi ? bmiCat(wst.bmi).t : '待补身高') + '</small></div>'
         +  '</div>';
    if(wst.rec && wst.gain !== null){
      var tipTxt = wst.flag === 'high' ? '本周增重高于推荐上限，注意控制主食与甜食'
                 : wst.flag === 'low'  ? '本周增重低于推荐下限，注意营养摄入'
                 : '本周增重在推荐范围内';
      html += '<div style="display:flex;align-items:center;gap:8px;margin-top:11px">'
           +   '<span class="badge ' + (wst.flag === 'ok' ? 'ok' : 'warn') + '">'
           +     (wst.flag === 'ok' ? '正常' : '注意') + '</span>'
           +   '<span style="font-size:12px;color:var(--ink2)">' + tipTxt
           +     '（推荐 ' + wst.rec.lo.toFixed(1) + '–' + wst.rec.hi.toFixed(1) + ' kg）</span>'
           + '</div>';
    }
    html += '</div>';
  }

  /* --- 最近血值 --- */
  var labs = sortedLabs();
  html += '<div class="sec-title"><h3>最近血值</h3>'
       +  '<button class="link" data-act="pane" data-pane="lab">查看趋势 ›</button></div>';

  if(!labs.length){
    html += emptyCard({
      title: '还没有血值记录',
      desc: '记录 HCG 和孕酮，看看翻倍情况',
      action: { label: '记录第一次', act: 'add-lab' }
    });
  }else{
    var l0 = labs[0], l1 = labs[1];
    html += '<div class="card"><div class="mini-grid">';
    html += '<div class="mini"><span>HCG（mIU/mL）</span><b>' + fmtNum(num(l0.hcg)) + '</b>'
         +  '<small>' + fmtCN(l0.date) + ' · ' + fmtWeekShort(gestAge(l0.date)) + '</small>';
    if(l1 && num(l1.hcg) && num(l0.hcg)){
      var times = num(l0.hcg) / num(l1.hcg);
      html += '<small><em style="white-space:nowrap">较上次 ×' + times.toFixed(1) + '</em></small>';
    }
    html += '</div>';
    html += '<div class="mini"><span>孕酮（ng/mL）</span><b>' + (num(l0.prog) ? num(l0.prog) : '—') + '</b>'
         +  '<small>' + fmtCN(l0.date) + ' · ' + fmtWeekShort(gestAge(l0.date)) + '</small>';
    if(l1 && num(l1.prog) && num(l0.prog)){
      var diff = num(l0.prog) - num(l1.prog);
      html += '<small><em style="white-space:nowrap">较上次 ' + (diff >= 0 ? '+' : '') + diff.toFixed(1) + '</em></small>';
    }
    html += '</div>';
    html += '</div></div>';
  }

  /* --- 下一项产检 --- */
  var next = nextPlanItem();
  if(next){
    html += '<div class="sec-title"><h3>下一项产检</h3>'
         +  '<button class="link" data-act="tab" data-tab="exams">全部计划 ›</button></div>'
         +  '<div class="card"><div class="item">'
         +    '<span class="dot amber"></span>'
         +    '<div class="item-main">'
         +      '<div class="item-title"><b>' + esc(typeLabel(next.key)) + '</b>'
         +        '<span class="badge ' + next.cls + '">' + next.status + '</span></div>'
         +      '<div class="item-sub">建议 ' + esc(typeWeeks(next.key)) + ' · ' + next.when + '</div>'
         +    '</div>'
         +    '<div class="item-ops"><button class="icon-btn" data-act="add-exam-type" data-type="' + next.key + '" title="记录这项">＋</button></div>'
         +  '</div></div>';
  }

  /* --- 下次复查：只显示最近一条未完成的，纯备忘不推送 --- */
  var fus = pendingFollowUps();
  if(fus.length){
    var fu = fus[0];
    var fuTxt = fu.overdue ? ('已过期 ' + (-fu.days) + ' 天')
              : fu.days === 0 ? '就是今天'
              : ('还有 ' + fu.days + ' 天');
    html += '<div class="sec-title"><h3>下次复查</h3>'
         +  '<button class="link" data-act="tab" data-tab="exams">产检记录 ›</button></div>'
         +  '<div class="card" data-act="view-exam" data-id="' + esc(fu.examId) + '" style="cursor:pointer">'
         +    '<div class="item">'
         +      '<span class="dot ' + (fu.overdue ? 'amber' : 'gray') + '"></span>'
         +      '<div class="item-main">'
         +        '<div class="item-title"><b>' + fmtCN(fu.date) + '</b>'
         +          '<span class="badge ' + (fu.overdue ? 'warn' : 'now') + '">' + fuTxt + '</span></div>'
         +        '<div class="item-sub">' + esc(typeLabel(fu.type)) + ' 之后复查'
         +          (fu.note ? ' · ' + esc(fu.note) : '')
         +          (fus.length > 1 ? ' · 另有 ' + (fus.length - 1) + ' 条' : '') + '</div>'
         +      '</div>'
         +      '<div class="item-ops"><span style="font-size:12px;color:var(--ink3)">详情 ›</span></div>'
         +    '</div>'
         +  '</div>';
  }

  /* --- 最近记录 --- */
  var evs = allEvents().slice(0, 3);
  html += '<div class="sec-title"><h3>最近记录</h3>'
       +  '<button class="link" data-act="tab" data-tab="timeline">时间线 ›</button></div>';

  if(!evs.length){
    html += emptyCard({
      title: '还没有任何记录',
      desc: '从一条血值或体重开始',
      action: { label: '载入示例数据看看', act: 'load-demo' }
    });
  }else{
    html += '<div class="card"><div class="list">';
    evs.forEach(function(ev){
      html += '<div class="item">'
           +   '<span class="dot ' + (ev.kind === 'lab' ? 'mint' : ev.kind === 'weight' ? 'amber' : ev.kind === 'feeling' ? 'felt' : '') + '"></span>'
           +   '<div class="item-main">'
           +     '<div class="item-title"><b>' + esc(ev.title) + '</b></div>'
           +     '<div class="item-sub">' + fmtCN(ev.date) + ' · ' + fmtWeekShort(gestAge(ev.date)) + ' · ' + esc(ev.summary) + '</div>'
           +   '</div>'
           + '</div>';
    });
    html += '</div></div>';
  }

  return html;
}

/* ---------------- 生育页（爸爸行动清单 / 出生办理指南） ---------------- */
/* 内容初稿，待逐条复核；睡眠姿势已按现行指南写「仰卧」 */
var DAD_TASKS = [
  { id:'d01', stage:'入院待产', title:'确认待产包送进医院', detail:'证件、产妇用品、宝宝衣物分袋装好，放到车里顺手能拿的位置。', tag:'准备' },
  { id:'d02', stage:'入院待产', title:'记住关键联系电话', detail:'产科护士站、主治医师、月嫂或家政、双方父母，存进手机快捷拨号。', tag:'准备' },
  { id:'d03', stage:'入院待产', title:'办入院手续、缴押金', detail:'带好身份证、医保卡、孕检档案，确认病房和待产室位置。', tag:'流程' },
  { id:'d04', stage:'分娩当天', title:'陪产时保持冷静、多说话', detail:'按护士指引陪伴，帮她调整呼吸、擦汗、补水，不说「用力」以外的催促话。', tag:'情感支持' },
  { id:'d05', stage:'分娩当天', title:'宝宝出生后确认信息', detail:'核对性别、出生时间、体重，记住医生交代的观察事项。', tag:'优先' },
  { id:'d06', stage:'分娩当天', title:'第一口奶尽早接触', detail:'条件允许时，出生后尽早母婴皮肤接触，配合护士完成初次哺乳。', tag:'护理' },
  { id:'d07', stage:'住院期间', title:'学会正确拍嗝', detail:'喂奶后竖抱、空心掌由下向上轻拍背部，拍出嗝再放下。', tag:'护理' },
  { id:'d08', stage:'住院期间', title:'睡眠姿势统一仰卧', detail:'即使吐奶也保持仰卧，侧卧和俯卧会增加风险；枕头不要放。', tag:'优先' },
  { id:'d09', stage:'住院期间', title:'注意黄疸变化', detail:'观察皮肤和眼白是否明显发黄、范围是否扩大，有异常及时叫护士。', tag:'持续观察' },
  { id:'d10', stage:'住院期间', title:'记录大小便次数', detail:'留意宝宝吃奶、尿布和大便情况，按护士教的判断是否吃饱。', tag:'持续观察' },
  { id:'d11', stage:'住院期间', title:'学会换尿布和脐部护理', detail:'脐带未脱落前保持干燥、不沾水，尿布别盖住脐部。', tag:'护理' },
  { id:'d12', stage:'住院期间', title:'夜间分工、保证休息', detail:'和伴侣分班值守，别两人都熬着，白天轮换补觉。', tag:'情感支持' },
  { id:'d13', stage:'出院前后', title:'领取出院小结和疫苗本', detail:'收好出院记录、出生医学证明领取凭证、预防接种证，别塞混。', tag:'流程' },
  { id:'d14', stage:'出院前后', title:'确认复诊时间', detail:'记下产后复查、宝宝满月体检和疫苗预约的具体日期。', tag:'流程' },
  { id:'d15', stage:'出院前后', title:'布置回家后的睡眠环境', detail:'婴儿床或独立睡眠位，床垫偏硬、无松软被褥和玩偶。', tag:'护理' },
  { id:'d16', stage:'出院前后', title:'安装好安全座椅', detail:'出院回家路上使用，按说明书固定，别抱着坐车。', tag:'安全' },
  { id:'d17', stage:'出院前后', title:'约定家里探视规则', detail:'和长辈沟通探视时间，感冒或吸烟的人暂不接触宝宝。', tag:'安全' },
  { id:'d18', stage:'出生后', title:'办理出生一件事联办', detail:'出生证、户口、医保、社保卡等可否一次联办、怎么办理，见「出生办理指南」中你所在地区的说明。', tag:'流程' },
  { id:'d19', stage:'出生后', title:'尽早办少儿医保', detail:'多数地区对新生儿参保有时间窗口，越早办越早享受待遇。缴费标准与窗口期见「出生办理指南」中你所在地区的说明。', tag:'优先' },
  { id:'d20', stage:'出生后', title:'照顾好产妇情绪', detail:'产后几周情绪波动常见，多倾听、少讲道理，异常低落要及时求助。', tag:'情感支持' }
];

/* 省 / 直辖市 → 主要城市（含直辖市本级）。用于档案地区选择 */
var REGION_CITIES = {
  '北京市': ['北京市'], '天津市': ['天津市'], '上海市': ['上海市'], '重庆市': ['重庆市'],
  '河北省': ['石家庄市','唐山市','保定市','邯郸市','秦皇岛市','张家口市','廊坊市','沧州市'],
  '山西省': ['太原市','大同市','运城市','临汾市','长治市','晋中市'],
  '辽宁省': ['沈阳市','大连市','鞍山市','抚顺市','锦州市','营口市'],
  '吉林省': ['长春市','吉林市','四平市','通化市','延边州'],
  '黑龙江省': ['哈尔滨市','齐齐哈尔市','牡丹江市','大庆市','佳木斯市'],
  '江苏省': ['南京市','苏州市','无锡市','常州市','徐州市','南通市','扬州市','盐城市'],
  '浙江省': ['杭州市','宁波市','温州市','嘉兴市','绍兴市','金华市','台州市','湖州市'],
  '安徽省': ['合肥市','芜湖市','蚌埠市','阜阳市','安庆市','马鞍山市','滁州市'],
  '福建省': ['福州市','厦门市','泉州市','漳州市','莆田市','南平市','龙岩市'],
  '江西省': ['南昌市','赣州市','九江市','上饶市','宜春市','吉安市','抚州市'],
  '山东省': ['济南市','青岛市','烟台市','潍坊市','淄博市','临沂市','济宁市','威海市'],
  '河南省': ['郑州市','开封市','洛阳市','平顶山市','安阳市','新乡市','焦作市','许昌市','漯河市','南阳市','商丘市','信阳市','周口市','驻马店市'],
  '湖北省': ['武汉市','宜昌市','襄阳市','荆州市','黄冈市','孝感市','十堰市'],
  '湖南省': ['长沙市','株洲市','湘潭市','衡阳市','岳阳市','常德市','郴州市','邵阳市'],
  '广东省': ['广州市','深圳市','珠海市','佛山市','东莞市','中山市','惠州市','汕头市','湛江市'],
  '广西壮族自治区': ['南宁市','柳州市','桂林市','梧州市','北海市','玉林市','百色市'],
  '海南省': ['海口市','三亚市','儋州市','琼海市','文昌市'],
  '四川省': ['成都市','绵阳市','德阳市','宜宾市','南充市','泸州市','乐山市','达州市'],
  '贵州省': ['贵阳市','遵义市','六盘水市','安顺市','毕节市','铜仁市'],
  '云南省': ['昆明市','曲靖市','玉溪市','大理州','红河州','楚雄州','丽江市'],
  '西藏自治区': ['拉萨市','日喀则市','昌都市','林芝市','山南市'],
  '陕西省': ['西安市','宝鸡市','咸阳市','渭南市','汉中市','榆林市','延安市'],
  '甘肃省': ['兰州市','天水市','白银市','庆阳市','张掖市','酒泉市'],
  '青海省': ['西宁市','海东市','格尔木市','德令哈市'],
  '宁夏回族自治区': ['银川市','吴忠市','石嘴山市','固原市','中卫市'],
  '新疆维吾尔自治区': ['乌鲁木齐市','克拉玛依市','吐鲁番市','哈密市','喀什地区','伊犁州'],
  '内蒙古自治区': ['呼和浩特市','包头市','鄂尔多斯市','赤峰市','通辽市','乌兰察布市'],
  '香港特别行政区': ['香港'], '澳门特别行政区': ['澳门'], '台湾省': ['台北市','高雄市','台中市','台南市']
};
var REGION_PROVINCES = Object.keys(REGION_CITIES);

/* ---------------- 出生办理指南数据 ----------------
   内容整理至 2026-12。已核实省份写本地要点，其余为省级入口 + 全国通行流程；
   所有细则、金额、时限以当地官方最新公告为准（页面底部有固定免责说明）。 */
var GUIDE_UPDATED = '2026-12';

/* 各省（区、市）政务服务平台名称；未列出的地区用通用表述，不猜名字 */
var PROVINCE_HUB = {
  '北京市':'京通', '天津市':'津心办', '上海市':'随申办', '重庆市':'渝快办',
  '河北省':'冀时办', '山西省':'三晋通', '内蒙古自治区':'蒙速办',
  '辽宁省':'辽事通', '吉林省':'吉事办', '黑龙江省':'全省事',
  '江苏省':'苏服办', '浙江省':'浙里办', '安徽省':'皖事通', '福建省':'闽政通',
  '江西省':'赣服通', '山东省':'爱山东', '河南省':'豫事办',
  '湖北省':'鄂汇办', '湖南省':'湘易办', '广东省':'粤省事',
  '广西壮族自治区':'智桂通', '海南省':'海易办', '四川省':'天府通办',
  '贵州省':'贵人服务', '云南省':'一部手机办事通', '陕西省':'秦务员',
  '甘肃省':'甘快办', '青海省':'青松办', '宁夏回族自治区':'我的宁夏'
};

/* 已核实的省份要点（依据当地政务服务网公开的办事指南整理） */
var PROVINCE_DETAIL = {
  '河南省': [
    { title:'联办范围', desc:'一次可联办出生医学证明、预防接种证、户口登记、医保参保、社保卡、生育医疗费、生育津贴、育儿指导共 8 项。' },
    { title:'办理入口', desc:'豫事办 APP、支付宝豫事办小程序或河南政务服务网，搜「出生一件事」。办理免费，一般 5 个工作日办结，进度在豫事办「我的办件」查询。' },
    { title:'联办条件', desc:'父母一方为河南户籍、省内出生、婚内生育、同民族、非军人、未在线下办过入户、母亲入院已完成人证核验。任一条不满足需分项办理。' },
    { title:'出生医学证明', desc:'河南出生证首签本身就在联办事项内，申报时选自取或邮寄即可，无需先在线下单独领取。' },
    { title:'医保缴费', desc:'河南省 2026 年度城乡居民医保个人缴费 400 元/人，建议出生后 90 天内完成参保缴费。年度标准每年可能调整。' }
  ],
  '北京市': [
    { title:'联办范围', desc:'出生医学证明申领、出生登记、城乡居民医保参保登记、社会保障卡申领、预防接种证、生育医疗费用报销、科学育儿指导、新生儿疾病筛查结果查询，共 8 项。' },
    { title:'办理入口', desc:'北京市政务服务网「高效办成一件事 → 出生」，或京通小程序（微信 / 支付宝 / 百度）。' },
    { title:'联办条件', desc:'父母双方均为北京市户籍、婚内在本市助产机构出生、不满一周岁、随父母家庭户落户，且父母信息与《北京市母子健康档案》一致。' },
    { title:'时限', desc:'全流程约 33 个工作日，其中制卡与邮寄约 30 个工作日；社保卡可选邮寄或到银行网点自取。' },
    { title:'医保', desc:'需在取得户籍后 90 日内办理参保登记；参保登记成功后，于次月 5—20 日通过税务渠道缴费。' }
  ],
  '上海市': [
    { title:'办理入口', desc:'随申办 APP「出生一件事」主题。办理前父亲需先实名登录并授权调用本人电子证照（身份证、户口簿、结婚证等）。' },
    { title:'办理方式', desc:'由母亲发起申报、一表填报，最后由父亲在随申办签章确认，之后各联办事项推送各部门在线办理，进度可在 APP 内查询。' },
    { title:'注意', desc:'需父母双方都有实名账号；任一环节未完成签章，联办不会继续推进。' }
  ],
  '广东省': [
    { title:'联办范围', desc:'生育登记凭证、出生医学证明、预防接种电子档案、出生登记、城乡居民医保参保登记、社保卡、新生儿医保缴费、生育医疗费报销、科学育儿指导，共 9 项。' },
    { title:'办理入口', desc:'下载「粤省事」APP（注意是 APP，不是小程序），首页搜「出生一件事」。' },
    { title:'联办条件', desc:'母亲在省内具签发资质的助产机构分娩且系首次申领出生证；新生儿不满 1 周岁；父母双方均为广东户籍且婚内，随家庭户落户。' },
    { title:'时限与材料', desc:'最短 5 个工作日办结（不含制证与邮寄）。材料为父母双方身份证、户口簿、结婚证，可调电子证照；户口簿需入户后到派出所打印。' }
  ],
  '浙江省': [
    { title:'联办范围', desc:'出生医学证明、出生户口登记、城乡居民医保参保（含医保电子码与亲情账户绑定）、生育津贴支付、社保卡申领、预防接种证、育儿补贴申领。' },
    { title:'办理入口', desc:'浙里办 APP 或浙江政务服务网，搜「新生儿出生一件事」，承诺 14 个工作日办结、零跑动。' },
    { title:'联办条件', desc:'省内助产机构出生、父母至少一方为浙江户籍、随父或母在省内申报家庭户出生登记、参保类型选户籍地基本医疗保险。' },
    { title:'注意', desc:'联办至少要选「出生医学证明 + 落户登记」两项；若已线上单办出生证或线下已办，则不能再联办后续事项。' }
  ]
};

/* 港澳台不适用内地「出生一件事」流程 */
var SPECIAL_REGION_NOTE = {
  '香港特别行政区':'香港的出生登记按当地制度办理（一般需在出生后 42 天内向出生登记处登记），医疗与福利按香港本地安排，内地「出生一件事」流程不适用。',
  '澳门特别行政区':'澳门的出生登记按当地民事登记制度办理，医疗与福利按澳门本地安排，内地「出生一件事」流程不适用。',
  '台湾省':'台湾地区的出生登记与医保按当地规定办理，内地「出生一件事」流程不适用。'
};

/* 全国通行的顺序、材料与注意事项：不含具体金额，避免误导 */
var GUIDE_COMMON_GROUPS = [
  { title:'办理顺序与时间节点', items:[
    { title:'出院前', desc:'在分娩医院完成出生医学证明首签，领取预防接种证并接种首针疫苗。' },
    { title:'出生 1 个月内', desc:'到父母一方户籍地派出所申报出生登记。多数地区要求一个月内办理，超期需说明情况。' },
    { title:'出生 90 天内', desc:'办理城乡居民医保参保登记与缴费。多数地区以 90 天作为享受当年待遇的关键窗口，越早办越早生效。' },
    { title:'参保之后', desc:'申领社会保障卡；生育医疗费报销与生育津贴按当地时限申报，逾期可能不予受理。' }
  ]},
  { title:'一般可联办的事项', items:[
    { title:'出生医学证明', desc:'由分娩医院签发，多数地区已并入联办，申报时可选自取或邮寄。' },
    { title:'出生户口登记', desc:'在父母一方户籍地派出所办理，通常要求出生后一个月内申报。' },
    { title:'城乡居民医保参保', desc:'新生儿参保登记，多数地区要求在出生后 90 天内完成，可同步申领医保电子凭证。' },
    { title:'社会保障卡', desc:'部分地区与联办打包，制卡与邮寄需要额外时间，急用可先办临时凭证。' },
    { title:'预防接种证', desc:'出生后医院发放纸质证或电子档案，之后按接种证上的时间到社区接种门诊接种。' },
    { title:'生育医疗费与津贴', desc:'一般由产妇所在单位或医保经办机构办理，注意当地申领时限。' }
  ]},
  { title:'一般需要准备的材料', items:[
    { title:'父母双方证件', desc:'身份证、户口簿、结婚证。多数地区可调用电子证照，不必带原件。' },
    { title:'出生医学证明', desc:'副页不要自行撕下，由派出所办理入户时留存；撕下、过塑或涂改都可能导致证件作废。' },
    { title:'孕期建档资料', desc:'母子健康手册等，部分地区要求申报信息与孕期建档信息一致。' }
  ]},
  { title:'容易踩的坑', items:[
    { title:'姓名定了改不了', desc:'出生医学证明一经签发，新生儿姓名不能更改，名字要在申报前定好。' },
    { title:'不是所有情况都能联办', desc:'非婚生、父母户籍跨省、军人身份、超期未落户等情形，多数地区不支持线上联办，需要分项办理。' },
    { title:'医保别错过征缴期', desc:'错过参保窗口，可能当年无法享受待遇或需按当地规定补办，具体咨询当地医保局。' }
  ]}
];

function provinceHub(pv){ return PROVINCE_HUB[pv] || ''; }
function hasProvinceDetail(pv){ return !!(pv && PROVINCE_DETAIL[pv]); }

function guideEntryItems(pv){
  var hub = provinceHub(pv);
  var where = hub ? ('在' + (pv ? pv + '的' : '') + '「' + hub + '」APP 或小程序')
                  : '在当地政务服务网或官方政务 APP';
  var items = [
    { title:'线上办理', desc: where + '，搜索「出生一件事」或「新生儿出生一件事」，按提示一表申报。' },
    { title:'线下兜底', desc:'线上办不了或条件不符时，按「医院办出生证 → 派出所落户 → 医保局参保 → 人社或银行领社保卡」逐项办理。' }
  ];
  if(pv && !hub){
    items.push({ title:'平台名称待确认', desc:'该地区政务平台名称尚未核实，请在应用商店搜索本省政务服务 APP，或直接访问省政府服务网查询。' });
  }
  return items;
}

function guideForProvince(province){
  if(province && SPECIAL_REGION_NOTE[province]){
    return { kind:'special', note:SPECIAL_REGION_NOTE[province], groups:[] };
  }
  var groups = [{ title:'办理入口', items: guideEntryItems(province) }];
  if(hasProvinceDetail(province)){
    groups.push({ title:'本地要点（已核实）', items: PROVINCE_DETAIL[province] });
  }
  groups = groups.concat(GUIDE_COMMON_GROUPS);
  return {
    kind: hasProvinceDetail(province) ? 'detail' : (province ? 'hub' : 'generic'),
    note: '',
    groups: groups
  };
}

/** 地区文案：省 · 市；只选了省、或直辖市省市同名时只显示一个 */
function regionText(pv, c){
  if(!pv) return '';
  return (c && c !== pv) ? (pv + ' · ' + c) : pv;
}

function viewBirth(){
  var html = '<div class="sec-title"><h3>待产</h3>'
    + '<button class="link" data-act="birth-sheet-open">一页纸</button></div>'
    + '<div class="seg-tabs">'
    + '<button data-act="birth-pane" data-pane="dad" class="' + (birthPane === 'dad' ? 'active' : '') + '">爸爸清单</button>'
    + '<button data-act="birth-pane" data-pane="guide" class="' + (birthPane === 'guide' ? 'active' : '') + '">出生指南</button>'
    + '<button data-act="birth-pane" data-pane="hospital" class="' + (birthPane === 'hospital' ? 'active' : '') + '">医院信息</button>'
    + '<button data-act="birth-pane" data-pane="bag" class="' + (birthPane === 'bag' ? 'active' : '') + '">待产包</button>'
    + '</div>';
  if(birthPane === 'guide')   return html + viewBirthGuide();
  if(birthPane === 'hospital') return html + viewHospitalCard();
  if(birthPane === 'bag')     return html + viewDeliveryBag();
  return html + viewDadTasks();
}

/* ---------------- 待产包清单 ---------------- */
/** 某个分类下的全部条目：预设在前，自定义在后 */
function bagListFor(cat){
  var arr = [];
  BAG_PRESETS.forEach(function(it){ if(it.cat === cat) arr.push(it); });
  (state.deliveryBag.custom || []).forEach(function(it){ if(it.cat === cat) arr.push(it); });
  return arr;
}

/** 待产包整体进度 */
function bagProgress(){
  var total = 0, done = 0;
  BAG_CATS.forEach(function(c){
    bagListFor(c.k).forEach(function(it){
      total++;
      if(state.deliveryBag.checked[it.id]) done++;
    });
  });
  return { total: total, done: done };
}

/**
 * 待产包分段：总进度 + 按分类的可勾选清单。
 * 自定义条目可删除；勾选状态与自定义条目分别存在 misc.deliveryBag。
 * @returns {string} 可直接插入页面的 HTML
 */
function viewDeliveryBag(){
  var st = bagProgress();
  var pct = st.total ? Math.round(st.done / st.total * 100) : 0;
  var html = '<div class="sec-title"><h3>待产包</h3>'
           +   '<button class="link" data-act="bag-add">＋ 添加</button></div>'
           + '<div class="card" style="margin-bottom:12px">'
           +   '<div style="display:flex;align-items:baseline;justify-content:space-between;margin-bottom:8px">'
           +     '<b style="font-size:14px">已备 ' + st.done + ' / ' + st.total + '</b>'
           +     '<span style="font-size:12px;color:var(--ink3)">' + pct + '%</span>'
           +   '</div>'
           +   '<div class="hero-bar" style="background:var(--brand-soft)"><i style="width:' + pct + '%;background:var(--brand)"></i></div>'
           +   '<p class="hint" style="margin-top:10px">清单按常见医院要求整理，可按本院规定增删；入院前当对照表逐项核对一遍。</p>'
           + '</div>';

  BAG_CATS.forEach(function(c){
    var list = bagListFor(c.k);
    var hit = list.filter(function(it){ return state.deliveryBag.checked[it.id]; }).length;
    html += '<div class="bag-cat"><b>' + c.name + '</b><small>' + hit + ' / ' + list.length + '</small></div>'
         +  '<div class="card" style="margin-bottom:12px;padding-top:6px;padding-bottom:6px"><div class="list">';
    list.forEach(function(it){
      var on = !!state.deliveryBag.checked[it.id];
      var custom = it.id.indexOf('bag-custom-') === 0;
      html += '<div class="item" data-act="bag-toggle" data-id="' + esc(it.id) + '" style="cursor:pointer">'
        +     '<span class="dot ' + (on ? 'mint' : 'gray') + '" style="margin-top:5px"></span>'
        +     '<div class="item-main"><div class="item-title"><b style="'
        +       (on ? 'color:var(--ink3);text-decoration:line-through' : '') + '">' + esc(it.name) + '</b></div></div>'
        +     '<div class="item-ops">'
        +       '<span class="ck' + (on ? ' on' : '') + '" aria-hidden="true"></span>'
        +       (custom ? '<button class="icon-btn" data-act="bag-del" data-id="' + esc(it.id) + '" title="删除">删</button>' : '')
        +     '</div>'
        +   '</div>';
    });
    html += '</div></div>';
  });
  return html;
}

/* ---------------- 医院 / 医生信息卡 ---------------- */
/**
 * 医院信息分段：已有内容则展示信息卡（电话可一键拨号），否则显示空态引导。
 * @returns {string} 可直接插入页面的 HTML
 */
function viewHospitalCard(){
  var h = state.hospitalCard || {};
  if(!hospitalHasData()){
    return emptyCard({
      title: '还没有医院信息',
      desc: '把医院、医生和急诊电话记在这里，半夜出发不慌',
      action: { label: '填写医院信息', act: 'edit-hospital' }
    });
  }

  var html = '<div class="card">'
    + '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:2px">'
    +   '<b style="font-size:14.5px">' + esc(h.hospital || '医院信息') + '</b>'
    +   '<button class="btn btn-ghost btn-mini" data-act="edit-hospital">编辑</button>'
    + '</div>';

  HOSPITAL_FIELDS.forEach(function(f){
    if(f.k === 'hospital') return;
    var v = String(h[f.k] || '').trim();
    if(!v) return;
    html += '<div class="set-row"><span class="k">' + esc(f.label) + '</span>'
         +  '<span class="v" style="text-align:right;max-width:64%">' + esc(v) + '</span></div>';
  });
  html += '</div>';

  var tel = String(h.phone || '').replace(/[^\d+]/g, '');
  if(tel){
    html += '<div class="tel-actions">'
         +   '<a class="primary" href="tel:' + esc(tel) + '">拨打 ' + esc(h.phone) + '</a>'
         + '</div>';
  }

  html += '<p class="placeholder-note">信息只保存在这台设备上。点上面的按钮会打开系统拨号盘，不会自动拨出；'
       +  '情况紧急请直接拨打 120。</p>';
  return html;
}

function viewDadTasks(){
  var done = 0;
  DAD_TASKS.forEach(function(t){ if(state.dadTasks[t.id]) done++; });
  var total = DAD_TASKS.length;
  var pct = total ? Math.round(done / total * 100) : 0;

  var html = '<div class="card" style="margin-bottom:14px">'
    + '<div style="display:flex;align-items:baseline;justify-content:space-between;margin-bottom:8px">'
    +   '<b style="font-size:14px">完成进度</b>'
    +   '<span style="font-size:13px;color:var(--mint)">已办 ' + done + ' / ' + total + ' · ' + pct + '%</span>'
    + '</div>'
    + '<div class="hero-bar" style="background:var(--mint-soft)"><i style="width:' + pct + '%;background:var(--mint)"></i></div>'
    + '<div style="display:flex;align-items:center;justify-content:space-between;margin-top:12px">'
    +   '<span style="font-size:12px;color:var(--ink3)">待产到出生后，陪产爸爸逐条对照</span>'
    +   (done ? '<button class="btn btn-danger btn-mini" data-act="reset-dad">重置</button>' : '')
    + '</div>'
    + '</div>';

  var lastStage = '';
  DAD_TASKS.forEach(function(t){
    if(t.stage !== lastStage){
      lastStage = t.stage;
      html += '<div class="sec-title"><h3>' + esc(t.stage) + '</h3></div>';
    }
    var checked = !!state.dadTasks[t.id];
    html += '<div class="card" data-act="toggle-dad" data-id="' + t.id + '" style="cursor:pointer;margin-bottom:10px">'
      + '<div class="item">'
      +   '<span class="dot ' + (checked ? 'mint' : 'gray') + '" style="margin-top:5px"></span>'
      +   '<div class="item-main">'
      +     '<div class="item-title"><b style="' + (checked ? 'color:var(--ink3);text-decoration:line-through' : '') + '">' + esc(t.title) + '</b>'
      +       '<span class="badge ' + (t.tag === '优先' ? 'bad' : t.tag === '流程' ? 'now' : 'mute') + '">' + esc(t.tag) + '</span></div>'
      +     '<div class="item-sub">' + esc(t.detail) + '</div>'
      +   '</div>'
      +   '<div class="item-ops"><span class="ck' + (checked ? ' on' : '') + '" aria-hidden="true"></span></div>'
      + '</div>'
      + '</div>';
  });
  html += '<p class="placeholder-note">内容初稿，逐条复核后定稿。医学与安全提示以医生和专业机构意见为准。</p>';
  return html;
}

function viewBirthGuide(){
  var province = state.profile.province || '';
  var city = state.profile.city || '';
  var guide = guideForProvince(province);
  var regionTxt = regionText(province, city) || '未设置';
  var hub = provinceHub(province);

  var badge = !province ? '<span class="badge mute">通用</span>'
    : guide.kind === 'detail' ? '<span class="badge ok">已收录明细</span>'
    : guide.kind === 'special' ? '<span class="badge warn">不适用内地流程</span>'
    : '<span class="badge now">省级通用</span>';

  var hint = '';
  if(!province){
    hint = '尚未设置地区，当前显示通用办理路径。在「孕期档案」里选好地区后，这里会显示对应省份的办理入口。';
  }else if(guide.kind === 'detail'){
    hint = '已收录' + province + '的办理入口与本地要点，整理至 ' + GUIDE_UPDATED + '。';
  }else if(guide.kind === 'hub'){
    hint = '已按' + province + '的办理入口整理通用流程，该省具体细则、金额与时限请以当地最新公告为准。';
  }else if(guide.kind === 'special'){
    hint = '当前地区不适用内地「出生一件事」联办流程。';
  }

  var html = '<div class="card" style="margin-bottom:14px;padding:13px 16px">'
    + '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px">'
    +   '<span style="font-size:13px;color:var(--ink)">地区：<b>' + esc(regionTxt) + '</b> ' + badge + '</span>'
    +   '<button class="btn btn-ghost btn-mini" data-act="edit-profile">' + (province ? '修改' : '去设置') + '</button>'
    + '</div>'
    + '<div style="font-size:12.5px;color:var(--ink2);line-height:1.6;margin-top:8px">' + esc(hint) + '</div>'
    + '</div>';

  if(guide.kind === 'special'){
    html += '<div class="card"><div class="list"><div class="item">'
      +   '<span class="dot mint" style="margin-top:5px"></span>'
      +   '<div class="item-main"><div class="item-note">' + esc(guide.note) + '</div></div>'
      + '</div></div></div>';
  }else{
    guide.groups.forEach(function(g){
      html += '<div class="sec-title"><h3>' + esc(g.title) + '</h3></div>';
      html += '<div class="card"><div class="list">';
      g.items.forEach(function(it){
        html += '<div class="item">'
          +   '<span class="dot mint" style="margin-top:5px"></span>'
          +   '<div class="item-main">'
          +     '<div class="item-title"><b>' + esc(it.title) + '</b></div>'
          +     '<div class="item-note">' + esc(it.desc) + '</div>'
          +   '</div>'
          + '</div>';
      });
      html += '</div></div>';
    });
  }

  /* 底部免责说明：固定展示，不随地区变化 */
  html += '<div class="card" style="margin-top:16px;background:var(--amber-soft);border:1px solid #f6e6cb;box-shadow:none">'
    + '<div style="font-size:12.5px;color:var(--amber);line-height:1.75">'
    +   '<b>免责说明</b><br>'
    +   '本页内容仅为个人备忘整理，不构成官方解释，也不作为办理依据。各地政策、办理入口、缴费标准与办理时限都可能调整，实际办理请以当地卫健、公安、医保等部门及政务服务平台发布的最新公告为准。'
    + '</div>'
    + '<div style="font-size:12px;color:var(--ink3);line-height:1.7;margin-top:8px">'
    +   '内容整理至 ' + GUIDE_UPDATED + ' · 办理前建议在' + (hub ? '「' + esc(hub) + '」或' : '') + '当地政务服务网核对最新办事指南'
    + '</div>'
    + '</div>';
  return html;
}

/* ---------------- 血值页 ---------------- */
function viewLabPane(){
  var labs = sortedLabs();
  var html = '';

  html += '<div class="sec-title"><h3>HCG / 孕酮</h3>'
       +  '<button class="link" data-act="add-lab">＋ 记录</button></div>';

  /* 最新两个指标 */
  if(labs.length){
    var l0 = labs[0];
    html += '<div class="card" style="margin-bottom:12px"><div class="mini-grid">'
         +    '<div class="mini"><span>最新 HCG</span><b>' + fmtNum(num(l0.hcg)) + '</b>'
         +      '<small>mIU/mL · ' + fmtCN(l0.date) + '</small></div>'
         +    '<div class="mini"><span>最新孕酮</span><b>' + (num(l0.prog) || '—') + '</b>'
         +      '<small>ng/mL · ' + fmtCN(l0.date) + '</small></div>'
         +  '</div></div>';
  }

  /* 趋势图 */
  html += '<div class="card chart-card">'
       +   '<div class="chart-head">'
       +     '<div class="chart-legend">'
       +       '<span class="lg"><i style="background:#6b73c9"></i>HCG（对数轴）</span>'
       +       '<span class="lg"><i style="background:#e8899b"></i>孕酮</span>'
       +     '</div>'
       +   '</div>'
       +   '<div class="chart-box" id="chartBox">'
       +     '<canvas id="labChart"></canvas>'
       +     '<div class="chart-tip" id="chartTip"></div>'
       +     '<div class="chart-empty" id="chartEmpty">还没有血值数据<br>点右上角「记录」添加</div>'
       +   '</div>'
       + '</div>';

  html += '<p class="placeholder-note">提示：HCG 早期通常每 48 小时翻倍一次，8–10 周达到峰值后逐渐下降，属正常现象。孕酮单位若为 nmol/L，需除以 3.18 换算为 ng/mL。</p>';

  /* 记录列表 */
  html += '<div class="sec-title"><h3>全部记录</h3><span style="font-size:12px;color:var(--ink3)">' + labs.length + ' 条</span></div>';

  if(!labs.length){
    html += emptyCard({
      title: '还没有记录',
      desc: 'HCG 隔 48 小时看翻倍',
      action: { label: '添加第一条', act: 'add-lab' }
    });
  }else{
    html += '<div class="card">';
    labs.forEach(function(l){
      html += '<div class="lab-row">'
           +    '<div class="lab-date"><b>' + fmtShort(l.date) + '</b>'
           +      '<small>' + fmtWeekShort(gestAge(l.date)) + '</small></div>'
           +    '<div class="lab-vals">'
           +      '<div><span>HCG</span><b>' + (num(l.hcg) ? fmtNum(num(l.hcg)) : '—') + '<i>mIU/mL</i></b></div>'
           +      '<div><span>孕酮</span><b>' + (num(l.prog) || '—') + '<i>ng/mL</i></b></div>'
           +    '</div>'
           +    '<div class="item-ops">'
           +      '<button class="icon-btn" data-act="edit-lab" data-id="' + l.id + '" title="编辑">改</button>'
           +      '<button class="icon-btn" data-act="del-lab" data-id="' + l.id + '" title="删除">删</button>'
           +    '</div>'
           +  '</div>';
      if(l.note){
        html += '<div style="padding:0 0 10px;font-size:12.5px;color:var(--ink2);margin-top:-4px">' + esc(l.note) + '</div>';
      }
    });
    html += '</div>';
  }

  return html;
}

/* ---------------- 指标页（血值 / 体重 / 感受 / 关键指标 分段切换） ---------------- */
var keyMetricK = 'hb';   // 关键指标趋势当前选中的指标（KEY_METRICS 的 k）

/* ---------------- 关键指标跨次趋势 ---------------- */
function viewKeyPane(){
  var m = keyMetricOf(keyMetricK);
  var pts = keyMetricPoints(m);
  var ref = refRangeOf(m.name);
  var html = '';

  html += '<div class="sec-title"><h3>关键指标</h3>'
       +  '<span style="font-size:12px;color:var(--ink3)">取自产检记录</span></div>';

  /* 指标切换：每项后面跟已记录的次数，没记录也能一眼看到是 0 */
  html += '<div class="tl-filter">';
  KEY_METRICS.forEach(function(k){
    html += '<button class="tl-chip' + (k.k === m.k ? ' on' : '') + '"'
         +   ' data-act="key-metric" data-v="' + k.k + '">' + esc(k.name)
         +   '<i>' + keyMetricPoints(k).length + '</i></button>';
  });
  html += '</div>';

  if(!pts.length){
    html += emptyCard({
      title: '该指标还没有记录',
      desc: '在产检记录里填了「' + m.name + '」后，这里会画出跨次的走势',
      action: { label: '新增产检记录', act: 'add-exam' }
    });
    return html;
  }

  /* 趋势图 */
  html += '<div class="card chart-card">'
       +   '<div class="chart-head">'
       +     '<div class="chart-legend">'
       +       '<span class="lg"><i style="background:#6b73c9"></i>' + esc(m.name) + '</span>'
       +       '<span class="lg"><i style="background:#9ecdb8"></i>参考区间</span>'
       +     '</div>'
       +     '<span style="font-size:11.5px;color:var(--ink3)">' + pts.length + ' 次'
       +       (ref && ref.unit ? ' · ' + esc(ref.unit) : '') + '</span>'
       +   '</div>'
       +   '<div class="chart-box" id="kChartBox"><canvas id="keyChart"></canvas></div>'
       + '</div>';

  html += '<p class="placeholder-note">'
       + (ref ? '参考区间 ' + esc(refRangeText(ref)) + '，为通用值，不同实验室、不同孕周会有差异。'
              : '该指标暂无内置参考区间。')
       + '这里只把你自己记录的数值和区间画在一起，不作判断，请以报告单与医生意见为准。</p>';

  /* 全部记录（倒序，最近的在上面） */
  html += '<div class="sec-title"><h3>全部记录</h3>'
       +  '<span style="font-size:12px;color:var(--ink3)">' + pts.length + ' 次</span></div>'
       +  '<div class="card">';

  pts.slice().reverse().forEach(function(p){
    var r = refCheck(m.name, String(p.v));
    html += '<div class="lab-row">'
         +    '<div class="lab-date"><b>' + fmtShort(p.date) + '</b>'
         +      '<small>' + fmtWeekShort(gestAge(p.date)) + '</small></div>'
         +    '<div class="lab-vals">'
         +      '<div><span>实测值</span><b' + (r && r.out ? ' class="ref-out"' : '') + '>'
         +        (Math.round(p.v * 100) / 100) + (p.unit ? '<i>' + esc(p.unit) + '</i>' : '') + '</b></div>'
         +      (ref ? '<div><span>参考区间</span><b style="font-size:13px;font-weight:500">'
         +        esc(refRangeText(ref)) + '</b></div>' : '')
         +    '</div>'
         +  '</div>';
  });

  html += '</div>';
  return html;
}

/* ---------------- 指标页分段切换 ---------------- */
function viewMetrics(){
  var html = '<div class="seg-tabs">'
    + '<button data-act="pane" data-pane="lab" class="' + (metricPane === 'lab' ? 'active' : '') + '">血值</button>'
    + '<button data-act="pane" data-pane="weight" class="' + (metricPane === 'weight' ? 'active' : '') + '">体重</button>'
    + '<button data-act="pane" data-pane="feeling" class="' + (metricPane === 'feeling' ? 'active' : '') + '">感受</button>'
    + '<button data-act="pane" data-pane="key" class="' + (metricPane === 'key' ? 'active' : '') + '">关键指标</button>'
    + '</div>';

  if(metricPane === 'weight') return html + viewWeightPane();
  if(metricPane === 'feeling') return html + viewFeelingPane();
  if(metricPane === 'key') return html + viewKeyPane();
  return html + viewLabPane();
}

/* ---------------- 体重页 ---------------- */
function viewWeightPane(){
  var ws = sortedWeights();
  var st = weightStats();
  var html = '';

  html += '<div class="sec-title"><h3>体重变化</h3>'
       +  '<button class="link" data-act="add-weight">＋ 记录</button></div>';

  if(!ws.length){
    html += emptyCard({
      title: '还没有体重记录',
      desc: '建议每周固定时间（早晨空腹）称一次',
      action: { label: '记录第一次', act: 'add-weight' }
    });
    return html;
  }

  /* 三个概览数字 */
  html += '<div class="card" style="margin-bottom:12px"><div class="mini-grid three">'
       +    '<div class="mini"><span>当前体重</span><b>' + num(st.latest.kg) + '</b>'
       +      '<small>kg · ' + fmtCN(st.latest.date) + '</small></div>'
       +    '<div class="mini"><span>累计增重</span><b>'
       +      (st.gain === null ? '—' : (st.gain >= 0 ? '+' : '') + st.gain.toFixed(1)) + '</b>'
       +      '<small>' + (st.pre ? '孕前 ' + st.pre + ' kg' : '未填孕前') + '</small></div>'
       +    '<div class="mini"><span>孕前 BMI</span><b>' + (st.bmi ? st.bmi.toFixed(1) : '—') + '</b>'
       +      '<small>' + (st.bmi ? bmiCat(st.bmi).t : '待补身高') + '</small></div>'
       +  '</div></div>';

  /* 推荐区间提示 */
  if(st.rec && st.gain !== null){
    var txt, label, cls;
    if(st.flag === 'high'){
      label = '偏快'; cls = 'warn';
      txt = '本周累计增重高于推荐上限 ' + st.rec.hi.toFixed(1) + ' kg，注意控制主食、甜食和夜宵';
    }else if(st.flag === 'low'){
      label = '偏慢'; cls = 'warn';
      txt = '本周累计增重低于推荐下限 ' + st.rec.lo.toFixed(1) + ' kg，注意蛋白质和主食摄入';
    }else{
      label = '正常'; cls = 'ok';
      txt = '本周累计增重在推荐范围内（' + st.rec.lo.toFixed(1) + '–' + st.rec.hi.toFixed(1) + ' kg）';
    }
    html += '<div class="card" style="margin-bottom:12px;display:flex;gap:9px;align-items:flex-start">'
         +   '<span class="badge ' + cls + '" style="margin-top:2px">' + label + '</span>'
         +   '<div style="font-size:12.5px;color:var(--ink2);line-height:1.65">' + txt
         +     '<div style="color:var(--ink3);margin-top:2px">按孕前 BMI ' + st.bmi.toFixed(1) + '（'
         +     bmiCat(st.bmi).t + '）分组，孕期总增重建议 ' + bmiCat(st.bmi).lo + '–' + bmiCat(st.bmi).hi + ' kg</div>'
         +   '</div></div>';
  }else if(!st.bmi){
    html += '<div class="card" style="margin-bottom:12px;font-size:12.5px;color:var(--ink2);line-height:1.65">'
         +   '填写 <b>身高</b> 和 <b>孕前体重</b> 后，这里会显示个性化的增重推荐区间。'
         +   ' <button class="btn btn-ghost btn-mini" style="margin-left:6px;vertical-align:middle" data-act="edit-profile">去填写</button></div>';
  }

  /* 曲线 */
  html += '<div class="card chart-card">'
       +   '<div class="chart-head"><div class="chart-legend">'
       +     '<span class="lg"><i style="background:#e8899b"></i>体重</span>'
       +     (st.bmi ? '<span class="lg"><i style="background:#9ecdb8"></i>推荐区间</span>' : '')
       +   '</div></div>'
       +   '<div class="chart-box" id="wChartBox">'
       +     '<canvas id="weightChart"></canvas>'
       +     '<div class="chart-tip" id="wChartTip"></div>'
       +   '</div>'
       + '</div>';

  html += '<p class="placeholder-note">推荐区间参考 IOM 孕期增重指南，按孕前 BMI 分组推算，仅供参考。体重受多胎、水肿、称重时间等影响较大，请以产检医生判断为准。</p>';

  /* 列表 */
  html += '<div class="sec-title"><h3>全部记录</h3>'
       +  '<span style="font-size:12px;color:var(--ink3)">' + ws.length + ' 条</span></div>'
       +  '<div class="card">';

  ws.forEach(function(w, i){
    var prev = ws[i + 1];
    var diff = prev ? num(w.kg) - num(prev.kg) : null;
    var gain = st.pre ? num(w.kg) - st.pre : null;

    html += '<div class="lab-row">'
         +    '<div class="lab-date"><b>' + fmtShort(w.date) + '</b>'
         +      '<small>' + fmtWeekShort(gestAge(w.date)) + '</small></div>'
         +    '<div class="lab-vals">'
         +      '<div><span>体重</span><b>' + num(w.kg) + '<i>kg</i></b></div>'
         +      '<div><span>较上次</span><b>'
         +        (diff === null ? '—' : (diff >= 0 ? '+' : '') + diff.toFixed(1)) + '<i>kg</i></b></div>'
         +      '<div><span>较孕前</span><b>'
         +        (gain === null ? '—' : (gain >= 0 ? '+' : '') + gain.toFixed(1)) + '<i>kg</i></b></div>'
         +    '</div>'
         +    '<div class="item-ops">'
         +      '<button class="icon-btn" data-act="edit-weight" data-id="' + w.id + '" title="编辑">改</button>'
         +      '<button class="icon-btn" data-act="del-weight" data-id="' + w.id + '" title="删除">删</button>'
         +    '</div>'
         +  '</div>';
    if(w.note){
      html += '<div style="padding:0 0 10px;font-size:12.5px;color:var(--ink2);margin-top:-4px">' + esc(w.note) + '</div>';
    }
  });

  html += '</div>';

  return html;
}

/* ---------------- 产检页 ---------------- */
/** 费用显示文本：如「235.5 元（自费）」，没记费用时返回空串 */
function feeText(e){
  if(!e || !e.fee) return '';
  return e.fee + ' 元' + (e.feeType === 'self' ? '（自费）' : e.feeType === 'insurance' ? '（医保）' : '');
}

/** 产检费用合计：自费单独累计，供设置页统计 */
function feeSummary(){
  var total = 0, self = 0;
  state.exams.forEach(function(e){
    var v = parseFloat(e.fee);
    if(isNaN(v)) return;
    total += v;
    if(e.feeType === 'self') self += v;
  });
  return { total: total, self: self };
}

function viewExams(){
  var exams = sortedExams();
  var g = gestAge(todayStr());
  var html = '';

  html += '<div class="sec-title"><h3>产检记录</h3>'
       +  '<div style="display:flex;gap:14px;align-items:baseline">'
       +    '<button class="link" data-act="exam-summary-open"'
       +      (exams.length ? '' : ' style="color:var(--ink3)"') + '>小结</button>'
       +    '<button class="link" data-act="archive-open">归档</button>'
       +    '<button class="link" data-act="add-exam">＋ 新增</button>'
       +  '</div></div>';

  /* 计划清单 */
  if(g){
    html += '<div class="card" style="margin-bottom:16px">'
         +  '<div style="font-size:13px;color:var(--ink2);margin-bottom:8px">产检时间表（按孕周自动对照）</div>'
         +  '<div class="list">';
    PLAN.forEach(function(p){
      var done = null;
      for(var i = 0; i < state.exams.length; i++){
        if(state.exams[i].type === p.key){ done = state.exams[i]; break; }
      }
      var status, cls;
      if(done){ status = '已完成'; cls = 'ok'; }
      else if(g.days > p.to){ status = '已过建议期'; cls = 'warn'; }
      else if(g.days >= p.from){ status = '现在可做'; cls = 'now'; }
      else {
        var wait = Math.ceil((p.from - g.days) / 7);
        status = '还有约 ' + wait + ' 周'; cls = 'mute';
      }
      html += '<div class="item">'
           +   '<span class="dot ' + (done ? 'mint' : (cls === 'warn' ? 'amber' : 'gray')) + '"></span>'
           +   '<div class="item-main">'
           +     '<div class="item-title"><b>' + esc(typeLabel(p.key)) + '</b>'
           +       '<span class="badge ' + cls + '">' + status + '</span></div>'
           +     '<div class="item-sub">建议 ' + esc(typeWeeks(p.key)) + '</div>'
           +   '</div>'
           +   '<div class="item-ops"><button class="icon-btn" data-act="add-exam-type" data-type="' + p.key + '" title="记录">＋</button></div>'
           + '</div>';
    });
    html += '</div></div>';
  }

  /* 记录列表 */
  if(!exams.length){
    html += emptyCard({
      title: '还没有产检记录',
      desc: '每次检查完顺手记一下，报告就不会丢',
      action: { label: '新增产检记录', act: 'add-exam' }
    });
  }else{
    exams.forEach(function(e){
      var g2 = gestAge(e.date);
      html += '<div class="card" style="margin-bottom:12px">'
           +   '<div class="item">'
           +     '<div class="item-main">'
           +       '<div class="item-title"><b>' + esc(typeLabel(e.type)) + '</b>'
           +         (e.result ? '<span class="badge ' + (e.result === 'ok' ? 'ok' : e.result === 'warn' ? 'warn' : 'bad') + '">'
           +           (e.result === 'ok' ? '正常' : e.result === 'warn' ? '需复查' : '异常') + '</span>' : '')
           +       '</div>'
           +       '<div class="item-sub">' + e.date + ' · ' + fmtWeek(g2)
           +         (e.hospital ? ' · ' + esc(e.hospital) : '')
           +         (e.fee ? ' · ' + esc(feeText(e)) : '') + '</div>'
           +     '</div>'
           +     '<div class="item-ops">'
           +       '<button class="icon-btn" data-act="view-exam" data-id="' + e.id + '" title="详情">详情</button>'
           +     '</div>'
           +   '</div>';
      if(e.items && e.items.length){
        var parts = [];
        e.items.forEach(function(it){
          if(!it.v) return;
          var txt = esc(it.n) + ' ' + esc(it.v) + (it.u ? esc(it.u) : '');
          var r = refCheck(it.n, it.v);
          /* 超出参考区间的项在列表里直接标色，一眼能看到 */
          parts.push(r && r.out ? '<span class="ref-out">' + txt + '</span>' : txt);
        });
        if(parts.length){
          html += '<div class="tl-items" style="padding:8px 0 0;border-top:1px dashed var(--line);margin-top:10px">'
               +  parts.slice(0, 4).map(function(t){ return '<div>' + t + '</div>'; }).join('')
               +  (parts.length > 4 ? '<div style="color:var(--ink3)">…还有 ' + (parts.length - 4) + ' 项</div>' : '')
               +  '</div>';
        }
      }
      /* 下次复查：已复查 / 已过期 / 待复查 只标状态，不催不推 */
      var fu = followUpOf(e.id);
      if(fu){
        var fuDone = followUpDone(e.id, fu.date);
        var fuLate = Math.round((d2n(fu.date) - d2n(todayStr())) / DAY);
        html += '<div style="display:flex;align-items:center;gap:7px;margin-top:9px;font-size:12.5px;color:var(--ink2)">'
             +   '<span class="badge ' + (fuDone ? 'ok' : fuLate < 0 ? 'warn' : 'now') + '">'
             +     (fuDone ? '已复查' : fuLate < 0 ? '已过期' : '待复查') + '</span>'
             +   '<span>下次复查 ' + fmtCN(fu.date)
             +     (!fuDone && fuLate < 0 ? '（已过 ' + (-fuLate) + ' 天）' : '')
             +     (fu.note ? ' · ' + esc(fu.note) : '') + '</span>'
             + '</div>';
      }

      if(e.note){
        html += '<div class="item-note">' + esc(e.note) + '</div>';
      }

      /* 报告照片缩略图 */
      if(e.images && e.images.length){
        html += '<div class="shot-strip">';
        e.images.slice(0, 3).forEach(function(im, i){
          html += '<div class="mini-shot" data-act="open-shot" data-exam="' + e.id + '" data-idx="' + i + '">'
               +   '<img src="' + (im.thumb || im.data) + '" alt="检查报告">'
               + '</div>';
        });
        if(e.images.length > 3){
          html += '<div class="more">+' + (e.images.length - 3) + '</div>';
        }
        html += '</div>';
      }

      html += '</div>';
    });
  }

  return html;
}

/* ---------------- 时间线 ---------------- */
var tlFilter = 'all';    /* all | lab | weight | exam —— 仅内存，不落库 */
var tlQuery = '';
/* 首屏只展开最近几个月的分组，避免记录变多后一次渲染全部 */
var tlMonthsShown = 2;

/** 顶部计数文案：有筛选或关键词时说“筛出”，否则说“共” */
function tlCountText(n){
  return (tlFilter === 'all' && !tlQuery.trim()) ? ('共 ' + n + ' 条') : ('筛出 ' + n + ' 条');
}

/** 按类型与关键词过滤事件（关键词匹配医院、备注、指标名、数值） */
function tlFiltered(evs){
  var q = tlQuery.trim().toLowerCase();
  return evs.filter(function(ev){
    if(tlFilter !== 'all' && ev.kind !== tlFilter) return false;
    if(!q) return true;
    return String(ev.text || '').toLowerCase().indexOf(q) >= 0;
  });
}

function tlItemHtml(ev){
  var cls = ev.kind === 'lab' ? 'mint'
          : ev.kind === 'weight' ? 'amber'
          : ev.kind === 'feeling' ? 'felt'
          : (ev.badgeCls === 'warn' ? 'amber' : '');
  return '<div class="tl-item ' + cls + '" data-kind="' + ev.kind + '" data-id="' + esc(ev.id) + '">'
       +   '<div class="tl-date">' + fmtCN(ev.date) + ' · ' + fmtWeek(gestAge(ev.date)) + '</div>'
       +   '<div class="tl-card">'
       +     '<div class="tl-head"><b>' + esc(ev.title) + '</b>'
       +       (ev.badge ? '<span class="badge ' + ev.badgeCls + '">' + esc(ev.badge) + '</span>' : '')
       +     '</div>'
       +     '<div class="tl-meta">' + esc(ev.summary) + '</div>'
       +     (ev.detail ? '<div class="tl-items">' + ev.detail + '</div>' : '')
       +     (ev.note ? '<div class="tl-note">' + esc(ev.note) + '</div>' : '')
       +   '</div>'
       + '</div>';
}

/** 列表主体：按月分组。筛选与搜索只重绘这一块，输入框不丢焦点 */
function tlListHtml(){
  var all = allEvents();
  var evs = tlFiltered(all);

  if(!evs.length){
    if(!all.length){
      return emptyCard({
        title: '时间线还是空的',
        desc: '记录血值、产检或身体感受后会自动排进来',
        action: { label: '记录血值', act: 'add-lab' }
      });
    }
    return emptyCard({
      title: '没有符合条件的记录',
      desc: '换个关键词，或切回「全部」',
      action: { label: '清除筛选', act: 'tl-reset' }
    });
  }

  /* 倒序事件流里同月记录是连续的，一趟即可分组 */
  var groups = [], cur = null;
  evs.forEach(function(ev){
    var mk = String(ev.date).slice(0, 7);
    if(!cur || cur.key !== mk){ cur = { key: mk, items: [] }; groups.push(cur); }
    cur.items.push(ev);
  });

  /* 首屏只渲染最近两个月；筛选或搜索时结果集通常已经很小，直接全渲染，
     避免出现「明明搜到了却看不见」的错觉。 */
  var collapsed = (tlFilter === 'all' && !tlQuery.trim());
  var limit = collapsed ? Math.min(groups.length, tlMonthsShown) : groups.length;
  var shownGroups = groups.slice(0, limit);

  var html = '', shownCount = 0;
  shownGroups.forEach(function(g){
    shownCount += g.items.length;
    var p = g.key.split('-');
    html += '<div class="tl-month"><b>' + p[0] + ' 年 ' + (+p[1]) + ' 月</b>'
         +  '<span>' + g.items.length + ' 条</span></div>'
         +  '<div class="tl">' + g.items.map(tlItemHtml).join('') + '</div>';
  });

  var rest = evs.length - shownCount;
  if(rest > 0){
    html += '<button class="tl-more" data-act="tl-more">'
         +  '<b>展开更多</b>'
         +  '<span>还有 ' + rest + ' 条 · ' + (groups.length - limit) + ' 个月</span>'
         + '</button>';
  }
  html += '<div class="tl-hint">长按任意记录，可编辑、删除或按这天再记一条</div>';
  return html;
}

/** 重绘列表与计数（用于筛选、搜索、清空关键词） */
function renderTlList(){
  var box = $('#tlList');
  if(box) box.innerHTML = tlListHtml();
  var cnt = $('#tlCount');
  if(cnt) cnt.textContent = tlCountText(tlFiltered(allEvents()).length);
}

function viewTimeline(){
  var evs = allEvents();
  var counts = { all: evs.length, lab: 0, weight: 0, exam: 0, feeling: 0 };
  evs.forEach(function(ev){ counts[ev.kind] = (counts[ev.kind] || 0) + 1; });

  var html = '<div class="sec-title"><h3>孕期时间线</h3>'
           + '<div style="display:flex;align-items:baseline;gap:14px">'
           +   '<button class="link" data-act="stage-review-open">回顾</button>'
           +   '<span id="tlCount" style="font-size:12px;color:var(--ink3)">'
           +   tlCountText(tlFiltered(evs).length) + '</span>'
           + '</div></div>';

  if(!evs.length) return html + tlListHtml();

  var chips = [['all','全部'], ['lab','血值'], ['weight','体重'], ['exam','产检'], ['feeling','感受']];
  html += '<div class="tl-filter">';
  chips.forEach(function(c){
    html += '<button class="tl-chip' + (tlFilter === c[0] ? ' on' : '') + '"'
          + ' data-act="tl-filter" data-v="' + c[0] + '">' + c[1]
          + '<i>' + (counts[c[0]] || 0) + '</i></button>';
  });
  html += '</div>';

  html += '<div class="tl-search-wrap">'
       +   '<span class="tl-search-ico">'
       +     '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="7"></circle><path d="M20 20l-4.6-4.6"></path></svg>'
       +   '</span>'
       +   '<input class="tl-search" id="tlSearch" type="text" inputmode="search"'
       +     ' autocomplete="off" placeholder="搜索医院、备注、指标名、感受" value="' + esc(tlQuery) + '">'
       +   (tlQuery ? '<button class="tl-search-clear" data-act="tl-clear" aria-label="清空关键词">✕</button>' : '')
       + '</div>';

  html += '<div id="tlList">' + tlListHtml() + '</div>';
  return html;
}

/* ---------------- 长按：记录快捷操作 ---------------- */
function findRecord(kind, id){
  var arr;
  if(kind === 'feeling'){
    arr = state.logs || [];
    for(var k = 0; k < arr.length; k++){ if(arr[k].id === id) return arr[k]; }
    return null;
  }
  arr = kind === 'lab' ? state.labs : kind === 'weight' ? state.weights : state.exams;
  for(var i = 0; i < arr.length; i++){ if(arr[i].id === id) return arr[i]; }
  return null;
}

function openTlActions(kind, id){
  var rec = findRecord(kind, id);
  if(!rec) return;

  var label = kind === 'lab' ? '血值记录'
            : kind === 'weight' ? '体重记录'
            : kind === 'feeling' ? '身体感受'
            : typeLabel(rec.type);
  var kindLabel = kind === 'lab' ? '血值' : kind === 'weight' ? '体重' : kind === 'feeling' ? '感受' : '产检';
  /* 感受一天一条，不提供「按这天再记一条」 */
  var canDup = kind !== 'feeling';

  var body = '<div class="opt-info"><b>' + esc(label) + '</b>'
           +   '<span>' + esc(fmtCN(rec.date)) + ' · ' + esc(fmtWeek(gestAge(rec.date))) + '</span>'
           + '</div>'
           + '<div class="opt-list">'
           +   '<button class="opt-card" data-act="tl-edit" data-kind="' + kind + '" data-id="' + esc(id) + '">'
           +     '<span class="dot"></span><span class="opt-main"><b>编辑这条记录</b>'
           +       '<span class="opt-sub">' + (kind === 'feeling' ? '修改分数与备注' : '修改日期、数值、备注' + (kind === 'exam' ? '与照片' : '')) + '</span></span>'
           +     '<span class="opt-go">›</span>'
           +   '</button>'
           +   (canDup
             ? '<button class="opt-card" data-act="tl-dup" data-kind="' + kind + '" data-id="' + esc(id) + '">'
             +   '<span class="dot mint"></span><span class="opt-main"><b>按这天再记一条</b>'
             +     '<span class="opt-sub">沿用 ' + esc(fmtCN(rec.date)) + ' 作为日期，内容留空重填</span></span>'
             +   '<span class="opt-go">›</span>'
             + '</button>'
             : '')
           +   '<button class="opt-card" data-act="tl-del" data-kind="' + kind + '" data-id="' + esc(id) + '">'
           +     '<span class="dot" style="background:var(--danger)"></span><span class="opt-main"><b>删除这条' + kindLabel + '记录</b>'
           +       '<span class="opt-sub">删除后无法恢复' + (kind === 'exam' ? '，报告照片一并移除' : '') + '</span></span>'
           +     '<span class="opt-go">›</span>'
           +   '</button>'
           + '</div>';

  openSheet('记录操作', body,
    '<button class="btn btn-ghost btn-block" data-act="close-sheet">取消</button>');
}

/** 从长按面板进入表单：asCopy=true 时按原日期新建一条 */
function openRecordForm(kind, id, asCopy){
  var rec = findRecord(kind, id);
  if(!rec) return;
  closeSheet();
  setTimeout(function(){
    if(kind === 'lab')          asCopy ? openLabForm(null, rec.date)    : openLabForm(rec);
    else if(kind === 'weight')  asCopy ? openWeightForm(null, rec.date) : openWeightForm(rec);
    else if(kind === 'feeling') openFeelingForm(rec.date);
    else                        asCopy ? openExamForm(null, rec.type, rec.date) : openExamForm(rec, null);
  }, 140);
}

/* ---------------- 孕周卡片（Canvas 生成图片） ---------------- */
var weekCardData = null;

function roundRect(ctx, x, y, w, h, r){
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

var CARD_FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei",-apple-system,sans-serif';

/**
 * 画一张孕周卡片。
 * 版式按 720 × 960 逻辑尺寸书写，导出默认 ×3（2160 × 2880）高清，
 * 与产检小结长图同一套「导出图片一律高清」规则。
 */
function drawWeekCard(g){
  var W = 720, H = 960, S = 3;
  var cv = document.createElement('canvas');
  cv.width = W * S; cv.height = H * S;
  var ctx = cv.getContext('2d');
  ctx.setTransform(S, 0, 0, S, 0, 0);   /* 之后所有坐标仍按 720 × 960 书写 */

  /* 背景：与首页 hero 同一套渐变 */
  var bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#ffdfe7');
  bg.addColorStop(0.56, '#fff3e9');
  bg.addColorStop(1, '#e9f6f0');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  /* 两枚柔光圆 */
  ctx.fillStyle = 'rgba(255,255,255,.32)';
  ctx.beginPath(); ctx.arc(700, -30, 180, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.24)';
  ctx.beginPath(); ctx.arc(40, 940, 170, 0, Math.PI * 2); ctx.fill();

  /* 白色内卡 */
  ctx.fillStyle = 'rgba(255,255,255,.80)';
  roundRect(ctx, 48, 48, W - 96, H - 96, 44);
  ctx.fill();

  ctx.textAlign = 'center';

  /* 顶部品牌 */
  var lg = ctx.createLinearGradient(94, 96, 150, 152);
  lg.addColorStop(0, '#f3a0b1');
  lg.addColorStop(1, '#e8899b');
  ctx.fillStyle = lg;
  roundRect(ctx, 94, 92, 56, 56, 17);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = '700 26px ' + CARD_FONT;
  ctx.textBaseline = 'middle';
  ctx.fillText('孕', 122, 121);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#3e323a';
  ctx.font = '600 24px ' + CARD_FONT;
  ctx.fillText('好孕日记', 166, 112);
  ctx.fillStyle = '#b3a3a9';
  ctx.font = '500 13px ' + CARD_FONT;
  ctx.fillText('HAOYUN  JOURNAL', 167, 138);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#a58d93';
  ctx.font = '500 15px ' + CARD_FONT;
  ctx.fillText(todayStr(), 626, 121);

  /* 孕周主体 */
  ctx.textAlign = 'center';
  ctx.fillStyle = '#3e323a';
  ctx.font = '700 176px ' + CARD_FONT;
  var wkTxt = String(g.w);
  ctx.fillText(wkTxt, 340, 300);
  var wkWidth = ctx.measureText(wkTxt).width;
  ctx.fillStyle = '#8b7278';
  ctx.font = '600 34px ' + CARD_FONT;
  ctx.fillText('周', 340 + wkWidth / 2 + 30, 336);

  ctx.fillStyle = '#9c5a6c';
  ctx.font = '600 28px ' + CARD_FONT;
  ctx.fillText(g.d ? '+ ' + g.d + ' 天' : '满 ' + g.w + ' 周', 360, 402);

  /* 分隔线 */
  ctx.strokeStyle = 'rgba(62,50,58,.10)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(140, 442); ctx.lineTo(580, 442); ctx.stroke();

  /* 预产期倒数 */
  var edd = getEdd();
  var left = edd ? Math.round((d2n(edd) - d2n(todayStr())) / DAY) : null;
  ctx.fillStyle = '#8b7278';
  ctx.font = '500 21px ' + CARD_FONT;
  ctx.fillText(left === null ? '预产期'
             : left > 0 ? '距离预产期'
             : left === 0 ? '预产期'
             : '预产期状态', 360, 482);

  if(left === null){
    ctx.fillStyle = '#3e323a';
    ctx.font = '600 40px ' + CARD_FONT;
    ctx.fillText('未设置', 360, 542);
  }else if(left > 0){
    ctx.fillStyle = '#cf6c81';
    ctx.font = '700 74px ' + CARD_FONT;
    ctx.fillText(String(left), 336, 542);
    var lw = ctx.measureText(String(left)).width;
    ctx.fillStyle = '#9c5a6c';
    ctx.font = '600 26px ' + CARD_FONT;
    ctx.fillText('天', 336 + lw / 2 + 26, 550);
  }else if(left === 0){
    ctx.fillStyle = '#cf6c81';
    ctx.font = '700 52px ' + CARD_FONT;
    ctx.fillText('今天就是预产期', 360, 542);
  }else{
    ctx.fillStyle = '#cf6c81';
    ctx.font = '700 52px ' + CARD_FONT;
    ctx.fillText('已超过预产期 ' + (-left) + ' 天', 360, 542);
  }

  ctx.fillStyle = '#a58d93';
  ctx.font = '500 19px ' + CARD_FONT;
  ctx.fillText(edd ? ('预产期 ' + edd) : '在档案里填写末次月经即可自动计算', 360, 592);

  /* 进度条 */
  var pct = clamp(g.days / 280, 0, 1);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#b3a3a9';
  ctx.font = '500 17px ' + CARD_FONT;
  ctx.fillText('孕期进度', 140, 648);
  ctx.textAlign = 'right';
  ctx.fillText(Math.round(pct * 100) + '%', 580, 648);

  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(62,50,58,.09)';
  roundRect(ctx, 140, 668, 440, 14, 7);
  ctx.fill();
  if(pct > 0){
    var pg = ctx.createLinearGradient(140, 0, 580, 0);
    pg.addColorStop(0, '#f3a0b1');
    pg.addColorStop(0.55, '#e8899b');
    pg.addColorStop(1, '#eaa96c');
    ctx.fillStyle = pg;
    roundRect(ctx, 140, 668, Math.max(14, 440 * pct), 14, 7);
    ctx.fill();
  }

  /* 阶段胶囊 */
  var stage = stageOf(g.days);
  ctx.font = '600 20px ' + CARD_FONT;
  var sw = ctx.measureText(stage.name).width;
  ctx.fillStyle = 'rgba(232,137,155,.16)';
  roundRect(ctx, 360 - sw / 2 - 18, 722, sw + 36, 42, 21);
  ctx.fill();
  ctx.fillStyle = '#b3607a';
  ctx.textAlign = 'center';
  ctx.fillText(stage.name, 360, 744);

  /* 底部 */
  var name = (state.profile.name || '').trim();
  if(name){
    ctx.fillStyle = '#3e323a';
    ctx.font = '600 24px ' + CARD_FONT;
    ctx.fillText(name, 360, 800);
  }
  ctx.fillStyle = '#a58d93';
  ctx.font = '500 17px ' + CARD_FONT;
  ctx.fillText('已孕 ' + g.days + ' 天', 360, name ? 834 : 806);

  ctx.fillStyle = '#c0aeb4';
  ctx.font = '500 14px ' + CARD_FONT;
  ctx.fillText('好孕日记 · 陪伴每一周', 360, 878);

  return cv.toDataURL('image/png');
}

function openWeekCard(){
  var g = gestAge(todayStr());
  if(!g){ toast('先在档案里填写末次月经'); return; }
  weekCardData = drawWeekCard(g);

  openSheet('孕周卡片',
    '<div class="wc-preview"><img src="' + weekCardData + '" alt="孕周卡片"></div>'
    + '<p class="hint" style="text-align:center">保存成 PNG 图片，可发家人群或朋友圈</p>',
    '<div style="display:flex;gap:10px">'
    + '<button class="btn btn-ghost" style="flex:1" data-act="close-sheet">取消</button>'
    + '<button class="btn btn-primary" style="flex:1" data-act="week-card-save">保存图片</button>'
    + '</div>');
}

/** 图片另存：Android 走原生「另存为」，浏览器走 a[download] */
function saveImage(filename, dataUrl){
  var b64 = String(dataUrl || '').split(',')[1] || '';
  if(!b64){ toast('图片生成失败'); return; }

  if(window.AndroidBridge && typeof window.AndroidBridge.saveFile === 'function'){
    try{
      window.__onNativeSaveDone = function(ok){
        toast(ok ? ('已保存：' + filename) : '保存已取消');
        window.__onNativeSaveDone = null;
      };
      window.AndroidBridge.saveFile(filename, b64, 'image/png');
      return;
    }catch(e){ /* 桥失败退回浏览器下载 */ }
  }

  var a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  toast('图片已导出');
}

/* ---------------- 设置 ---------------- */
/* 桌面组件状态（仅安卓 App 有意义）：以原生系统查询为准，不存本地偏好 */
var widgetStatus = { pinned:false };
function fetchWidgetStatus(){
  try{
    if(window.AndroidBridge){
      widgetStatus.pinned = !!window.AndroidBridge.isWidgetPinned();
    }
  }catch(err){}
  return widgetStatus;
}
/* 原生层 onResume 回传最新状态：从桌面添加 / 删除组件后回到 App 时刷新入口标签 */
window.__onWidgetStatus = function(pinned){
  widgetStatus = { pinned:!!pinned };
  if(currentTab === 'settings') render();
};

function viewSettings(){
  var p = state.profile;
  var g = gestAge(todayStr());
  var edd = getEdd();
  var html = '';

  html += '<div class="sec-title" style="align-items:center"><h3>孕期档案</h3>'
       +  '<button class="btn btn-ghost btn-mini" data-act="edit-profile">编辑</button></div>';

  html += '<div class="card">'
       +   '<div class="set-row"><span class="k">昵称</span><span class="v">' + (p.name ? esc(p.name) : '未填写') + '</span></div>'
       +   '<div class="set-row"><span class="k">末次月经</span><span class="v">' + (p.lmp || '未填写') + '</span></div>'
       +   '<div class="set-row"><span class="k">预产期</span><span class="v">' + (edd || '未填写') + '</span></div>'
       +   '<div class="set-row"><span class="k">当前孕周</span><span class="v">' + fmtWeek(g) + '</span></div>'
       +   '<div class="set-row"><span class="k">身高 / 孕前体重</span><span class="v">'
       +      ((p.height ? p.height + ' cm' : '—') + ' / ' + (p.preWeight ? p.preWeight + ' kg' : '—')) + '</span></div>'
       +   '<div class="set-row"><span class="k">所在地区</span><span class="v">'
       +      (regionText(p.province, p.city) ? esc(regionText(p.province, p.city)) : '未填写') + '</span></div>'
       + '</div>';

  html += '<div class="sec-title"><h3>数据</h3></div>';
  /* 体积统计走原生 stat：照片目录（原图 + 缩略图）、数据库、自动备份分列显示 */
  var usage = storageUsage();
  var imgCount = usage.photoCount;
  var imgSize = fmtSize(usage.photosBytes);
  var avgSize = imgCount ? fmtSize(Math.round(usage.photosBytes / imgCount)) : '—';
  var feeSum = feeSummary();

  /* 备份新鲜度：从没导出过、或距上次导出超过 30 天时温和提醒（有记录才提示） */
  var lastExportAt = (state.backupMeta && +state.backupMeta.lastExportAt) || 0;
  var recCount = state.labs.length + state.weights.length + state.exams.length + (state.logs || []).length;
  var sinceDays = lastExportAt ? Math.floor((Date.now() - lastExportAt) / DAY) : -1;
  if(recCount > 0 && (!lastExportAt || sinceDays >= 30)){
    html += '<div class="card nudge">'
         +   '<b>' + (lastExportAt ? '距上次备份已 ' + sinceDays + ' 天' : '还没有导出过备份') + '</b>'
         +   '<p>记录只存在这台设备上，换机、清理或误删都可能丢失，建议现在导出一份。</p>'
         +   '<button class="btn btn-primary btn-block" data-act="export-json">立即备份</button>'
         + '</div>';
  }

  html += '<div class="card">'
       +   '<div class="set-row"><span class="k">血值记录</span><span class="v">' + state.labs.length + ' 条</span></div>'
       +   '<div class="set-row"><span class="k">体重记录</span><span class="v">' + state.weights.length + ' 条</span></div>'
       +   '<div class="set-row"><span class="k">产检记录</span><span class="v">' + state.exams.length + ' 条</span></div>'
       +   '<div class="set-row"><span class="k">产检费用</span><span class="v">' + feeSum.total.toFixed(2) + ' 元</span></div>'
       +   '<div class="set-row"><span class="k">其中自费</span><span class="v">' + feeSum.self.toFixed(2) + ' 元</span></div>'
       +   '<div class="set-row"><span class="k">补剂打卡</span><span class="v">' + Object.keys(state.supplements.days || {}).length + ' 天</span></div>'
       +   '<div class="set-row"><span class="k">身体感受</span><span class="v">' + feelingRecords().length + ' 条</span></div>'
       +   '<div class="set-row"><span class="k">待产包</span><span class="v">' + bagProgress().done + ' / ' + bagProgress().total + ' 项</span></div>'
       +   '<div class="set-row"><span class="k">报告照片</span><span class="v">' + imgCount + ' 张 · ' + imgSize
       +      (usage.estimate ? '（估算）' : '') + '</span></div>'
       +   '<div class="set-row"><span class="k">平均每张</span><span class="v">' + avgSize + '</span></div>'
       +   '<div class="set-row"><span class="k">数据库</span><span class="v">'
       +      (usage.estimate ? '需在 App 内查看' : fmtSize(usage.dbBytes)) + '</span></div>'
       +   '<div class="set-row"><span class="k">自动备份</span><span class="v">'
       +      (usage.estimate ? '需在 App 内查看' : usage.backupCount + ' 份 · ' + fmtSize(usage.backupBytes))
       +    '</span></div>'
       +   '<div class="set-actions" style="margin-top:14px">'
       +     '<button class="btn btn-ghost" data-act="export-json">导出备份</button>'
       +     '<button class="btn btn-ghost" data-act="import-json">导入备份</button>'
       +     '<button class="btn btn-ghost" data-act="export-csv">导出表格</button>'
       +     '<button class="btn btn-danger" data-act="clear-all">清空数据</button>'
       +   '</div>'
       +   '<button class="btn btn-ghost btn-block" style="margin-top:10px" data-act="export-photos">导出报告照片到相册</button>'
       +   '<button class="btn btn-ghost btn-block" style="margin-top:10px" data-act="switch-phone">换新手机 · 搬家步骤</button>'
       +   '<p class="placeholder-note" style="margin-top:10px">点「导出备份」会先让你选：轻量备份只含文字与指标（几十 KB），换机搬家才连报告照片一起打包。'
       +     (lastExportAt ? '上次备份：' + new Date(lastExportAt).toLocaleDateString('zh-CN') + '。' : '')
       +   '</p>'
       + '</div>';

  /* 自动备份：每周一份轻量快照，存本机私有目录，可一键恢复 */
  html += '<div class="sec-title"><h3>自动备份</h3></div>';
  html += '<div class="card">';
  var autoList = listAutoBackups();
  if(!autoBackupBridge()){
    html += '<p class="placeholder-note">自动备份在安卓 App 内生效：距上次自动备份满 7 天、打开 App 时自动存一份只含文字与指标的快照（不含报告原图）。</p>';
  }else if(!autoList.length){
    html += '<p class="placeholder-note">还没有自动备份。打开 App 且距上次满 7 天时，会自动存一份只含文字与指标的快照；报告原图仍需用「换机搬家 · 含原图」手动导出。</p>';
  }else{
    autoList.forEach(function(b, i){
      html += '<div style="display:flex;align-items:center;gap:10px;padding:9px 0'
           +      (i ? ';border-top:1px dashed var(--line)' : '') + '">'
           +   '<div style="flex:1;min-width:0">'
           +     '<div style="font-size:13px">' + autoBackupLabel(b) + (i === 0 ? '（最近）' : '') + '</div>'
           +     '<div style="font-size:11.5px;color:var(--ink3);margin-top:2px">'
           +       fmtSize(b.size) + ' · 只含文字与指标</div>'
           +   '</div>'
           +   '<button class="btn btn-ghost btn-mini" data-act="auto-restore" data-name="' + esc(b.name) + '">恢复</button>'
           + '</div>';
    });
    html += '<p class="placeholder-note" style="margin-top:10px">只保留最近 4 份。恢复会覆盖当前记录（本机已有的报告照片保留），恢复前建议先手动导出一次。</p>';
  }
  html += '</div>';

  /* 显示：字号三档，偏好只存本机，不进备份 */
  html += '<div class="sec-title"><h3>显示</h3></div>';
  html += '<div class="card">'
       +   '<div class="set-row"><span class="k">字号</span><span class="v">' + FONT_LABELS[fontLevel] + '</span></div>'
       +   '<div class="seg-tabs" style="margin-top:12px">'
       +     FONT_LABELS.map(function(lbl, i){
               return '<button data-act="set-font" data-v="' + i + '" class="' + (i === fontLevel ? 'active' : '') + '">' + lbl + '</button>';
             }).join('')
       +   '</div>'
       +   '<p class="placeholder-note" style="margin-top:10px">调大后正文、卡片和表单一起放大；偏好只存本机，不会写进备份。</p>'
       + '</div>';

  /* 桌面组件：仅安卓 App 显示（浏览器无 widget），状态每次渲染从原生层拉取 */
  if(window.AndroidBridge){
    var ws = fetchWidgetStatus();
    html += '<div class="sec-title"><h3>桌面</h3></div>';
    html += '<div class="card">';
    if(ws.pinned){
      html += '<div class="set-row"><span class="k">桌面组件</span><span class="v" style="color:var(--accent)">已添加到桌面</span></div>'
           +  '<p class="placeholder-note" style="margin-top:6px">桌面已显示孕周、距预产期与孕期进度；在 App 里记录后会自动刷新。</p>'
           +  '<p class="placeholder-note" style="margin-top:4px">还可以再加另外两种：<b>精简孕周（4×1）</b>只占一行，<b>今日打卡（2×2）</b>显示补剂打卡与体重变化。</p>';
    }else{
      html += '<div class="set-row"><span class="k">桌面组件</span><span class="v">未添加</span></div>'
           +  '<p class="placeholder-note" style="margin-top:6px">长按桌面空白处 → 点「小部件 / 小组件」→ 找到「好孕日记」，三种尺寸按需拖到桌面：</p>'
           +  '<p class="placeholder-note" style="margin-top:4px">· <b>孕周（4×2）</b>孕周、距预产期、下次产检与进度<br>'
           +  '· <b>精简孕周（4×1）</b>只占一行，看孕周与进度<br>'
           +  '· <b>今日打卡（2×2）</b>补剂打卡与体重变化</p>'
           +  '<p class="placeholder-note" style="margin-top:4px">添加后不用打开 App 也能看到，App 内记录会自动刷新。</p>';
    }
    html += '</div>';
  }

  html += '<p class="placeholder-note">所有数据只保存在这台设备上，不会上传到任何服务器。换手机或清理数据前，先「导出备份」，之后用「导入备份」恢复。轻量备份不含报告照片；整包搬家请在「导出备份」弹窗里选「换机搬家 · 含原图」。<br><br>'
       +  '本工具用于个人记录，检查结果与诊断请以医生意见为准。</p>';

  html += '<div style="text-align:center;padding:26px 0 8px;font-size:11.5px;color:var(--ink3)">好孕日记 · 陪伴每一周</div>';

  return html;
}

/* ==================================================================
   6. 数据整理
   ================================================================== */
function sortedLabs(){
  return state.labs.slice().sort(function(a, b){
    var c = String(b.date).localeCompare(String(a.date));
    if(c !== 0) return c;
    return (b.created || 0) - (a.created || 0);
  });
}

function sortedExams(){
  return state.exams.slice().sort(function(a, b){
    var c = String(b.date).localeCompare(String(a.date));
    if(c !== 0) return c;
    return (b.created || 0) - (a.created || 0);
  });
}

/* 事件流缓存：血值 / 产检 / 体重 / 感受合成一次很贵（字符串转义 + 参考范围判定），
   首页最近记录、时间线列表、各处计数都会取同一份，缓存后只在数据变更时失效。
   注意：调用方一律只读，不要就地 sort / splice 返回的数组。 */
var _evCache = null;

/** 数据变更后清空事件流缓存（saveState 会调用） */
function invalidateEventsCache(){
  _evCache = null;
}

/** 合并血值与产检成统一事件流（倒序） */
function allEvents(){
  if(_evCache) return _evCache;
  var out = [];

  state.labs.forEach(function(l){
    var g = gestAge(l.date);
    var sum = [];
    if(num(l.hcg)) sum.push('HCG ' + fmtNum(num(l.hcg)) + ' mIU/mL');
    if(num(l.prog)) sum.push('孕酮 ' + num(l.prog) + ' ng/mL');
    out.push({
      kind: 'lab',
      id: l.id,
      date: l.date,
      created: l.created || 0,
      title: '血值检查',
      summary: sum.join(' · ') || '未填写数值',
      detail: '',
      note: l.note || '',
      badge: '',
      badgeCls: '',
      /* 搜索用纯文本（不含 HTML 标签，避免匹配到转义实体） */
      text: ['血值', 'hcg', '孕酮', l.hcg, l.prog, l.note].join(' ')
    });
  });

  state.exams.forEach(function(e){
    var parts = [];
    (e.items || []).forEach(function(it){
      if(!it.v) return;
      var txt = esc(it.n) + ' ' + esc(it.v) + (it.u ? esc(it.u) : '');
      var r = refCheck(it.n, it.v);
      parts.push(r && r.out ? '<span class="ref-out">' + txt + '</span>' : txt);
    });
    out.push({
      kind: 'exam',
      id: e.id,
      date: e.date,
      created: e.created || 0,
      title: typeLabel(e.type),
      summary: (e.hospital ? e.hospital : '产检')
             + (parts.length ? ' · ' + parts.length + ' 项指标' : '')
             + (e.images && e.images.length ? ' · ' + e.images.length + ' 张照片' : ''),
      detail: parts.length ? parts.map(function(t){ return '<div>' + t + '</div>'; }).join('') : '',
      note: e.note || '',
      badge: e.result === 'ok' ? '正常' : e.result === 'warn' ? '需复查' : e.result === 'bad' ? '异常' : '',
      badgeCls: e.result === 'ok' ? 'ok' : e.result === 'warn' ? 'warn' : 'bad',
      text: [typeLabel(e.type), e.hospital, e.note]
            .concat((e.items || []).map(function(it){ return it.n + ' ' + it.v + ' ' + (it.u || ''); }))
            .join(' ')
    });
  });

  var preW = num(state.profile.preWeight);
  state.weights.forEach(function(w){
    var gain = preW ? num(w.kg) - preW : null;
    out.push({
      kind: 'weight',
      id: w.id,
      date: w.date,
      created: w.created || 0,
      title: '体重记录',
      summary: num(w.kg) + ' kg'
             + (gain === null ? '' : ' · 较孕前 ' + (gain >= 0 ? '+' : '') + gain.toFixed(1) + ' kg'),
      detail: '',
      note: w.note || '',
      badge: '',
      badgeCls: '',
      text: ['体重', w.kg, w.note].join(' ')
    });
  });

  /* 身体感受：一天一条，来自 logs 流水 */
  (state.logs || []).forEach(function(rec){
    if(rec.kind !== 'feeling') return;
    var p = feelingPayload(rec);
    var sum = [];
    FEEL_FIELDS.forEach(function(f){ if(p[f.k]) sum.push(f.label + ' ' + p[f.k]); });
    out.push({
      kind: 'feeling',
      id: rec.id,
      date: rec.date,
      created: rec.created || 0,
      title: '身体感受',
      summary: sum.join(' · ') || '仅文字记录',
      detail: '',
      note: p.note || '',
      badge: '',
      badgeCls: '',
      text: ['身体感受', '感受'].concat(sum).join(' ') + ' ' + (p.note || '')
    });
  });

  out.sort(function(a, b){
    var c = String(b.date).localeCompare(String(a.date));
    if(c !== 0) return c;
    return b.created - a.created;
  });
  _evCache = out;
  return out;
}

/** 下一项待做产检 */
function nextPlanItem(){
  var g = gestAge(todayStr());
  if(!g) return null;

  for(var i = 0; i < PLAN.length; i++){
    var p = PLAN[i];
    var done = false;
    for(var j = 0; j < state.exams.length; j++){
      if(state.exams[j].type === p.key){ done = true; break; }
    }
    if(done) continue;
    if(g.days > p.to) continue;           // 已经过了建议期就跳过

    var cls, status, when;
    if(g.days >= p.from){
      cls = 'now'; status = '现在可做'; when = '本周适合安排';
    }else{
      var wait = Math.ceil((p.from - g.days) / 7);
      cls = 'mute'; status = '待安排'; when = '约 ' + wait + ' 周后（孕 ' + Math.floor(p.from / 7) + ' 周起）';
    }
    return { key: p.key, cls: cls, status: status, when: when };
  }
  return null;
}

/* ==================================================================
   11.6 产检小结长图（v1.7.2）
   ------------------------------------------------------------------
   版式统一按 720 逻辑宽书写，导出默认 ×3（2160 宽）高清，不设倍率开关。
   画布高度按内容量算后动态确定，逻辑总高上限 6000 px，
   超限按「先砍照片区 → 再截断台账 → 最后合并指标组」降级。
   医学红线：只呈现用户自己填写的事实，参考区间只标色、不下结论；
   页脚免责文案任何情况下都画。
   ================================================================== */
var examSummaryData = null;          /* 最近一次生成的长图 dataURL */

var ES_FONT = CARD_FONT;             /* 与孕周卡片同一套字体栈 */
var ES_INK = '#3e323a', ES_MUTED = '#8b7278', ES_SOFT = '#a58d93';
var ES_FAINT = '#b3a3a9', ES_PINK = '#cf6c81', ES_HAIR = 'rgba(62,50,58,.09)';

var ES_W = 720, ES_CARD_X = 32, ES_CARD_W = 656, ES_PAD = 44;
var ES_X0 = ES_CARD_X + ES_PAD, ES_X1 = ES_CARD_X + ES_CARD_W - ES_PAD;   /* 76 → 644 */
var ES_ROW_EXAM = 66, ES_ROW_ITEM = 42, ES_GRP_H = 34;
var ES_PHOTO_W = 180, ES_PHOTO_H = 134, ES_PHOTO_GAP = 14;
var ES_BADGE_COL = 62;               /* 徽标列宽：按最长「需复查」留余量，所有徽标共用一条中心线 */
var ES_MAX_EXAMS = 30, ES_MAX_PHOTOS = 6, ES_MAX_H = 6000;
var ES_BADGE = {
  ok:   { t:'正常',   bg:'#eaf4ec', fg:'#3f7f57' },
  warn: { t:'需复查', bg:'#fdf1e2', fg:'#a9711f' },
  bad:  { t:'异常',   bg:'#fbe8ec', fg:'#b3465a' }
};

/**
 * 画一行文字（省掉每次重复写 font / fillStyle / align / baseline）。
 * @param {CanvasRenderingContext2D} ctx 画布上下文
 * @param {string} s 文本
 * @param {number} x 横坐标（按 textAlign 解释）
 * @param {number} y 纵坐标（按 textBaseline 解释）
 * @param {string} font CSS font 简写
 * @param {string} color 颜色
 * @param {string} [align=left] left / center / right
 * @param {string} [baseline=alphabetic] alphabetic / middle
 * @returns {void}
 */
function esText(ctx, s, x, y, font, color, align, baseline){
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = baseline || 'alphabetic';
  ctx.fillText(s, x, y);
}

/** 金额文本：¥ 1,280 */
function esMoney(n){
  return '¥ ' + (Math.round(n * 100) / 100).toLocaleString('zh-CN');
}

/**
 * 聚合产检小结所需数据：台账、指标分组、照片、孕周与体重概况。
 * @returns {Object|null} 无产检记录返回 null；否则返回绘制层可直接消费的模型
 *   { name, today, gest, edd, toEdd, stage, weight, exams[], examsTotal,
 *     examsHidden, labs[], photos[], photoTotal }
 */
function buildExamSummaryModel(){
  var examsDesc = sortedExams();          /* 日期倒序 */
  if(!examsDesc.length) return null;

  var today = todayStr();
  var g = gestAge(today);
  var edd = getEdd();
  var ws = weightStats();
  var weight = null;
  if(ws){
    weight = {
      pre: num(state.profile.preWeight),
      latest: num(ws.latest.kg),
      gain: ws.gain,
      bmi: ws.bmi || 0,
      recLo: ws.rec ? ws.rec.lo : null,
      recHi: ws.rec ? ws.rec.hi : null
    };
  }

  /* 台账：按日期正序；超过上限保留最近的 30 条，其余折叠成一行说明。
     费用合计按全部记录累计，不随展示条数变化。 */
  var feeTotal = 0;
  examsDesc.forEach(function(e){ feeTotal += num(e.fee) || 0; });
  var examsAsc = examsDesc.slice().reverse();
  var hidden = 0;
  if(examsAsc.length > ES_MAX_EXAMS){
    hidden = examsAsc.length - ES_MAX_EXAMS;
    examsAsc = examsAsc.slice(hidden);
  }
  var exams = examsAsc.map(function(e){
    return {
      date: e.date,
      w: fmtWeek(gestAge(e.date)),
      type: typeLabel(e.type),
      hospital: e.hospital || '',
      result: e.result || '',
      fee: num(e.fee)
    };
  });

  /* 指标明细：按产检日期倒序分组，每组只留用户填了值的项 */
  var labs = [];
  examsDesc.forEach(function(e){
    var items = [];
    (e.items || []).forEach(function(it){
      if(!it.v) return;
      var r = refCheck(it.n, it.v);
      items.push({
        n: it.n,
        v: it.v,
        u: it.u || '',
        ref: r ? refRangeText(r) : '',
        flag: (r && r.out) ? r.dir : ''      /* 只标「偏高 / 偏低」，不下结论 */
      });
    });
    if(!items.length) return;
    labs.push({
      date: e.date,
      type: typeLabel(e.type),
      w: fmtWeek(gestAge(e.date)),
      items: items
    });
  });

  /* 报告照片：按产检日期倒序取最近 6 张，角标保留日期（月-日） */
  var photos = [], photoTotal = 0;
  examsDesc.forEach(function(e){
    (e.images || []).forEach(function(im){
      photoTotal++;
      if(photos.length >= ES_MAX_PHOTOS) return;
      var data = imageThumbData(im);
      if(!data) return;
      photos.push({ tag: String(e.date).slice(5), data: data });
    });
  });

  var d = {
    name: (state.profile.name || '').trim(),
    today: today,
    gest: g,
    edd: edd,
    toEdd: edd ? Math.round((d2n(edd) - d2n(today)) / DAY) : null,
    stage: g ? stageOf(g.days).name : '',
    weight: weight,
    exams: exams,
    examsTotal: exams.length + hidden,
    examsHidden: hidden,
    feeTotal: feeTotal,
    labs: labs,
    photos: photos,
    photoTotal: photoTotal
  };
  esFitHeight(d);
  return d;
}

/**
 * 量算整张图的逻辑高度（与绘制层共用同一套行高常量，不做两遍绘制）。
 * @param {Object} d 模型
 * @returns {number} 逻辑像素高度（含上下各 32 的外边距）
 */
function esMeasure(d){
  var h = 44;                                         /* 卡片上内边距 */
  h += 48 + 32;                                       /* 品牌行 */
  h += 40 + 8 + 18 + 22;                              /* 主标题 + 副标 */
  h += 1 + 30;                                        /* 分隔线 */
  h += (d.gest ? 196 : 96) + 32;                       /* 孕周概览卡（未设置末次月经时用紧凑卡） */
  if(d.weight) h += 16 + 14 + 104 + 32;               /* 体重概况：无记录时整块不画 */
  h += 16 + 14 + d.exams.length * ES_ROW_EXAM + 32;   /* 产检台账 */
  if(d.examsHidden) h += 28;                          /* 「另有 N 次未展示」 */
  if(d.labs.length){
    h += 16 + 14;                                     /* 区块标题 */
    d.labs.forEach(function(g){ h += ES_GRP_H + g.items.length * ES_ROW_ITEM; });
    h += d.photos.length ? 8 + 34 + 32 : 32;          /* 区间说明 + 与下一块的间距 */
  }
  if(d.photos.length){
    var rows = Math.ceil(d.photos.length / 3);
    h += 16 + 14 + rows * ES_PHOTO_H + (rows - 1) * ES_PHOTO_GAP;
  }
  /* 没有照片区时不留大段空白，直接收紧到页脚 */
  h += (d.photos.length ? 40 : 24) + 1 + 18 + 36 + 24 + 14;   /* 页脚 */
  h += 44;                                            /* 卡片下内边距 */
  return Math.round(h + 64);                          /* 上下各 32 的外边距 */
}

/**
 * 逻辑高上限保护：超 6000 px 时先砍照片区，再截断最旧的台账，最后合并最旧的指标组。
 * 目的只有一个——不让过大的画布把 toDataURL 拖死或抛错。
 * @param {Object} d 模型（就地修改）
 * @returns {void}
 */
function esFitHeight(d){
  while(esMeasure(d) > ES_MAX_H && d.photos.length) d.photos.pop();
  while(esMeasure(d) > ES_MAX_H && d.exams.length > 1){
    d.exams.shift();
    d.examsHidden++;
  }
  while(esMeasure(d) > ES_MAX_H && d.labs.length > 1) d.labs.pop();
}

/**
 * 预加载照片缩略图：加载失败的张直接摘掉，不留空白格。
 * @param {Array} list 模型里的 photos（每项 { tag, data }），就地把 Image 挂到 img 字段
 * @param {Function} done 全部结束（成功或失败）后回调一次
 * @returns {void}
 */
function esLoadPhotos(list, done){
  if(!list.length){ done(); return; }

  var pending = list.length;
  function settle(){
    if(--pending > 0) return;
    var ok = list.filter(function(p){ return p.img; });
    list.length = 0;
    Array.prototype.push.apply(list, ok);
    done();
  }

  list.forEach(function(p){
    if(!p.data){ p.img = null; settle(); return; }
    var im = new Image();
    im.onload = function(){ p.img = im; settle(); };
    im.onerror = function(){ p.img = null; settle(); };
    im.src = p.data;
  });
}

/**
 * 绘制整张长图。
 * @param {Object} d 模型（buildExamSummaryModel 的返回值）
 * @param {number} [scale=3] 导出倍率：1 逻辑像素 = scale 物理像素
 * @returns {HTMLCanvasElement} 已画好的画布
 */
function esDraw(d, scale){
  var S = scale || 3;
  var H = esMeasure(d);
  var cv = document.createElement('canvas');
  cv.width = Math.round(ES_W * S);
  cv.height = Math.round(H * S);
  cv.style.width = ES_W + 'px';
  cv.style.height = H + 'px';
  var ctx = cv.getContext('2d');
  ctx.setTransform(S, 0, 0, S, 0, 0);   /* 之后所有坐标仍按 720 逻辑宽书写 */

  /* ---------- 背景：与首页 hero、孕周卡片同一套渐变 ---------- */
  var bg = ctx.createLinearGradient(0, 0, ES_W, H);
  bg.addColorStop(0, '#ffdfe7');
  bg.addColorStop(0.45, '#fff3e9');
  bg.addColorStop(1, '#e9f6f0');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, ES_W, H);

  ctx.fillStyle = 'rgba(255,255,255,.34)';
  ctx.beginPath(); ctx.arc(700, 40, 190, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.26)';
  ctx.beginPath(); ctx.arc(20, H - 60, 200, 0, Math.PI * 2); ctx.fill();

  /* ---------- 白色内卡 ---------- */
  ctx.fillStyle = 'rgba(255,255,255,.86)';
  roundRect(ctx, ES_CARD_X, 32, ES_CARD_W, H - 64, 36);
  ctx.fill();

  var y = 32 + 44;

  /* ---------- 1. 页头 ---------- */
  var lg = ctx.createLinearGradient(ES_X0, y, ES_X0 + 48, y + 48);
  lg.addColorStop(0, '#f3a0b1');
  lg.addColorStop(1, '#e8899b');
  ctx.fillStyle = lg;
  roundRect(ctx, ES_X0, y, 48, 48, 14);
  ctx.fill();
  esText(ctx, '孕', ES_X0 + 24, y + 25, '700 23px ' + ES_FONT, '#fff', 'center', 'middle');

  esText(ctx, '好孕日记', ES_X0 + 62, y + 18, '600 20px ' + ES_FONT, ES_INK);
  esText(ctx, 'HAOYUN  JOURNAL', ES_X0 + 63, y + 38, '500 11px ' + ES_FONT, ES_FAINT);
  esText(ctx, '生成于 ' + d.today, ES_X1, y + 18, '500 12.5px ' + ES_FONT, ES_SOFT, 'right');
  y += 48 + 32;

  /* ---------- 2. 主标题 ---------- */
  esText(ctx, '产检小结', ES_X0, y + 32, '700 38px ' + ES_FONT, ES_INK);
  if(d.name){
    esText(ctx, d.name, ES_X1, y + 30, '500 15px ' + ES_FONT, ES_SOFT, 'right');
  }
  y += 40 + 8;
  esText(ctx, d.examsTotal + ' 次产检 · 累计 ' + esMoney(d.feeTotal)
             + ' · ' + d.photoTotal + ' 张报告照片',
         ES_X0, y + 14, '500 13px ' + ES_FONT, ES_MUTED);
  y += 18 + 22;
  ctx.strokeStyle = ES_HAIR; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(ES_X0, y); ctx.lineTo(ES_X1, y); ctx.stroke();
  y += 1 + 30;

  /* ---------- 3. 孕周概览卡（未设置末次月经时用紧凑卡，不撑大空白） ---------- */
  var cardH = d.gest ? 196 : 96;
  var cg = ctx.createLinearGradient(ES_X0, y, ES_X1, y + cardH);
  cg.addColorStop(0, 'rgba(255,255,255,.92)');
  cg.addColorStop(1, 'rgba(255,255,255,.62)');
  ctx.fillStyle = cg;
  roundRect(ctx, ES_X0, y, ES_X1 - ES_X0, cardH, 24);
  ctx.fill();
  ctx.strokeStyle = 'rgba(232,137,155,.20)'; ctx.lineWidth = 1;
  roundRect(ctx, ES_X0 + .5, y + .5, ES_X1 - ES_X0 - 1, cardH - 1, 24);
  ctx.stroke();

  if(d.gest){
    esText(ctx, '孕周', ES_X0 + 28, y + 34, '500 12px ' + ES_FONT, ES_FAINT);

    /* 阶段胶囊（右上） */
    if(d.stage){
      ctx.font = '600 12.5px ' + ES_FONT;
      var stW = ctx.measureText(d.stage).width;
      ctx.fillStyle = 'rgba(232,137,155,.16)';
      roundRect(ctx, ES_X1 - 28 - stW - 28, y + 20, stW + 28, 28, 14);
      ctx.fill();
      esText(ctx, d.stage, ES_X1 - 28 - (stW + 28) / 2, y + 34, '600 12.5px ' + ES_FONT, '#b3607a', 'center', 'middle');
    }

    /* 大号孕周 */
    var bigTxt = String(d.gest.w);
    esText(ctx, bigTxt, ES_X0 + 26, y + 132, '700 92px ' + ES_FONT, ES_INK);
    ctx.font = '700 92px ' + ES_FONT;
    var bw = ctx.measureText(bigTxt).width;
    esText(ctx, '周', ES_X0 + 26 + bw + 12, y + 132, '600 26px ' + ES_FONT, ES_MUTED);
    esText(ctx, '+ ' + d.gest.d + ' 天', ES_X0 + 26 + bw + 52, y + 132, '600 21px ' + ES_FONT, '#9c5a6c');

    /* 进度条 */
    var pct = Math.max(0, Math.min(1, d.gest.days / 280));
    esText(ctx, '孕期进度', ES_X0 + 28, y + 160, '500 11.5px ' + ES_FONT, ES_FAINT);
    esText(ctx, Math.round(pct * 100) + '%', ES_X1 - 28, y + 160, '500 11.5px ' + ES_FONT, ES_FAINT, 'right');
    var barX = ES_X0 + 28, barW = (ES_X1 - 28) - barX;
    ctx.fillStyle = 'rgba(62,50,58,.09)';
    roundRect(ctx, barX, y + 170, barW, 9, 4.5); ctx.fill();
    var pg = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    pg.addColorStop(0, '#f3a0b1'); pg.addColorStop(0.55, '#e8899b'); pg.addColorStop(1, '#eaa96c');
    ctx.fillStyle = pg;
    roundRect(ctx, barX, y + 170, Math.max(9, barW * pct), 9, 4.5); ctx.fill();

    /* 右列：距预产期 / 预产期 */
    if(d.toEdd !== null){
      esText(ctx, '距预产期', ES_X1 - 28, y + 70, '500 12.5px ' + ES_FONT, ES_MUTED, 'right');
      esText(ctx, String(d.toEdd) + ' 天', ES_X1 - 28, y + 108, '700 34px ' + ES_FONT, ES_PINK, 'right');
      esText(ctx, '预产期 ' + d.edd, ES_X1 - 28, y + 134, '500 12.5px ' + ES_FONT, ES_SOFT, 'right');
    }else{
      esText(ctx, '预产期', ES_X1 - 28, y + 70, '500 12.5px ' + ES_FONT, ES_MUTED, 'right');
      esText(ctx, '未设置', ES_X1 - 28, y + 108, '700 28px ' + ES_FONT, ES_FAINT, 'right');
    }
  }else{
    /* 紧凑卡：只写「未设置」与补救路径，不占大块空白 */
    esText(ctx, '孕周', ES_X0 + 28, y + 28, '500 12px ' + ES_FONT, ES_FAINT);
    esText(ctx, '未设置末次月经', ES_X0 + 28, y + 60, '600 20px ' + ES_FONT, ES_INK);
    esText(ctx, '在「我的」→ 档案里填写后重新生成', ES_X0 + 28, y + 82, '500 11px ' + ES_FONT, ES_FAINT);
    if(d.toEdd !== null){
      esText(ctx, '预产期', ES_X1 - 28, y + 40, '500 11.5px ' + ES_FONT, ES_MUTED, 'right');
      esText(ctx, d.edd, ES_X1 - 28, y + 66, '600 15px ' + ES_FONT, ES_SOFT, 'right');
    }
  }

  y += cardH + 32;

  /* ---------- 区块标题工具 ---------- */
  function section(title, hint){
    ctx.fillStyle = '#e8899b';
    roundRect(ctx, ES_X0, y + 3, 3, 12, 1.5); ctx.fill();
    esText(ctx, title, ES_X0 + 14, y + 14, '600 13px ' + ES_FONT, ES_MUTED);
    if(hint) esText(ctx, hint, ES_X1, y + 14, '500 11px ' + ES_FONT, ES_FAINT, 'right');
    y += 16 + 14;
  }

  /* ---------- 4. 体重概况（没有体重记录时整块不画，不留空态占位） ---------- */
  if(d.weight){
    section('体重概况', '仅供参考，不作判断');
    var wH = 104;
    ctx.fillStyle = 'rgba(62,50,58,.035)';
    roundRect(ctx, ES_X0, y, ES_X1 - ES_X0, wH, 20); ctx.fill();

    var gainTxt = d.weight.gain === null
      ? '—'
      : (d.weight.gain > 0 ? '+' : '') + d.weight.gain.toFixed(1);
    var cols = [
      { k:'孕前体重', v: d.weight.pre ? d.weight.pre.toFixed(1) : '—', u:'kg', c:ES_INK },
      { k:'最新体重', v: d.weight.latest.toFixed(1), u:'kg', c:ES_INK },
      { k:'累计增重', v: gainTxt, u:'kg', c:ES_PINK }
    ];
    var colW = (ES_X1 - ES_X0) / 3;
    cols.forEach(function(it, i){
      var cx = ES_X0 + colW * i + colW / 2;
      esText(ctx, it.k, cx, y + 30, '500 11.5px ' + ES_FONT, ES_SOFT, 'center');
      esText(ctx, it.v, cx - 8, y + 66, '700 26px ' + ES_FONT, it.c, 'center');
      ctx.textAlign = 'center';
      var vw = ctx.measureText(it.v).width;
      esText(ctx, it.u, cx - 8 + vw / 2 + 12, y + 66, '500 11px ' + ES_FONT, ES_SOFT, 'left');
    });
    esText(ctx, (d.weight.recLo !== null && d.weight.bmi)
               ? '推荐增重 ' + d.weight.recLo.toFixed(1) + '–' + d.weight.recHi.toFixed(1)
                 + ' kg（按孕前 BMI ' + d.weight.bmi.toFixed(1) + ' 计算）'
               : '推荐增重需要先填写孕前身高与体重',
           (ES_X0 + ES_X1) / 2, y + 90, '500 10.5px ' + ES_FONT, ES_FAINT, 'center');
    y += wH + 32;
  }

  /* ---------- 5. 产检台账 ---------- */
  section('产检记录', '共 ' + d.examsTotal + ' 次 · ' + esMoney(d.feeTotal));
  d.exams.forEach(function(e, i){
    var cy = y + ES_ROW_EXAM * i + ES_ROW_EXAM / 2;
    var l1 = cy - 4, l2 = cy + 15;          /* 行内两条文字的基线：项目名 / 医院 */
    esText(ctx, e.date, ES_X0, l1, '600 13px ' + ES_FONT, ES_INK);
    esText(ctx, e.w, ES_X0, l2, '500 11px ' + ES_FONT, ES_FAINT);
    esText(ctx, e.type, ES_X0 + 168, l1, '600 14px ' + ES_FONT, ES_INK);
    esText(ctx, e.hospital || '—', ES_X0 + 168, l2, '500 11px ' + ES_FONT, ES_SOFT);

    /* 右侧一行：金额统一右对齐，徽标按列居中（所有行共用一条中心线） */
    var badgeAxis = ES_X1 - ES_BADGE_COL / 2;
    var feeRight  = ES_X1 - ES_BADGE_COL - 12;
    var b = ES_BADGE[e.result];
    if(b){
      ctx.font = '600 11px ' + ES_FONT;
      var bdw = ctx.measureText(b.t).width + 24;
      ctx.fillStyle = b.bg;
      roundRect(ctx, badgeAxis - bdw / 2, l1 - 15.5, bdw, 21, 10.5); ctx.fill();
      esText(ctx, b.t, badgeAxis, l1 - 5, '600 11px ' + ES_FONT, b.fg, 'center', 'middle');
    }
    if(e.fee) esText(ctx, esMoney(e.fee), feeRight, l1, '500 12px ' + ES_FONT, ES_SOFT, 'right');

    if(i < d.exams.length - 1){
      ctx.strokeStyle = ES_HAIR; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(ES_X0, y + ES_ROW_EXAM * (i + 1)); ctx.lineTo(ES_X1, y + ES_ROW_EXAM * (i + 1)); ctx.stroke();
    }
  });
  y += d.exams.length * ES_ROW_EXAM;
  if(d.examsHidden){
    esText(ctx, '另有 ' + d.examsHidden + ' 次未展示', ES_X1, y + 22, '500 10.5px ' + ES_FONT, ES_FAINT, 'right');
    y += 28;
  }
  y += 32;

  /* ---------- 6. 指标明细（按产检日期分组） ---------- */
  if(d.labs.length){
    section('指标明细', '按产检日期分组 · 只列已填写项');
    d.labs.forEach(function(g, gi){
      if(gi > 0){
        ctx.strokeStyle = 'rgba(62,50,58,.06)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(ES_X0, y); ctx.lineTo(ES_X1, y); ctx.stroke();
      }
      /* 分组头：日期 · 检查类型（右对齐孕周） */
      ctx.font = '600 12px ' + ES_FONT;
      esText(ctx, g.date, ES_X0, y + 22, '600 12px ' + ES_FONT, '#6b5b62');
      var dw = ctx.measureText(g.date).width;
      esText(ctx, '·  ' + g.type, ES_X0 + dw + 8, y + 22, '500 12px ' + ES_FONT, ES_MUTED);
      if(g.w) esText(ctx, g.w, ES_X1, y + 22, '500 10.5px ' + ES_FONT, ES_FAINT, 'right');
      y += ES_GRP_H;

      g.items.forEach(function(it, i){
        var cy = y + ES_ROW_ITEM * i + ES_ROW_ITEM / 2;
        if(it.flag){
          ctx.fillStyle = '#e9b26a';
          roundRect(ctx, ES_X0, cy - 7, 3, 14, 1.5); ctx.fill();
        }
        esText(ctx, it.n, ES_X0 + 12, cy + 4, '500 12.5px ' + ES_FONT, ES_INK);
        var valTxt = it.v + (it.u ? ' ' + it.u : '');
        esText(ctx, valTxt, ES_X0 + 300, cy + 4, '600 13px ' + ES_FONT, ES_INK, 'right');
        if(it.flag) esText(ctx, it.flag, ES_X0 + 314, cy + 4, '600 10.5px ' + ES_FONT, '#b5762a');
        if(it.ref) esText(ctx, '参考 ' + it.ref, ES_X1, cy + 4, '500 10.5px ' + ES_FONT, ES_FAINT, 'right');
        if(i < g.items.length - 1){
          ctx.strokeStyle = 'rgba(62,50,58,.06)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(ES_X0 + 12, y + ES_ROW_ITEM * (i + 1)); ctx.lineTo(ES_X1, y + ES_ROW_ITEM * (i + 1)); ctx.stroke();
        }
      });
      y += g.items.length * ES_ROW_ITEM;
    });
    esText(ctx, '区间为本机内置通用参考值，随实验室与孕周而异，仅供对照；结果解读请以报告与医生为准。',
           ES_X0, y + 22, '500 10.5px ' + ES_FONT, ES_FAINT);
    y += d.photos.length ? 8 + 34 + 32 : 32;
  }

  /* ---------- 7. 报告照片 ---------- */
  if(d.photos.length){
    section('报告照片', '共 ' + d.photoTotal + ' 张'
          + (d.photos.length < d.photoTotal ? '，展示最近 ' + d.photos.length + ' 张' : ''));
    d.photos.forEach(function(p, i){
      var col = i % 3, row = Math.floor(i / 3);
      var px = ES_X0 + col * (ES_PHOTO_W + ES_PHOTO_GAP);
      var py = y + row * (ES_PHOTO_H + ES_PHOTO_GAP);

      ctx.save();
      roundRect(ctx, px, py, ES_PHOTO_W, ES_PHOTO_H, 12);
      ctx.clip();
      if(p.img){
        /* 等比铺满 + 居中裁切，保持缩略图不变形 */
        var iw = p.img.width || 1, ih = p.img.height || 1;
        var sc = Math.max(ES_PHOTO_W / iw, ES_PHOTO_H / ih);
        var dw2 = iw * sc, dh2 = ih * sc;
        ctx.drawImage(p.img, px + (ES_PHOTO_W - dw2) / 2, py + (ES_PHOTO_H - dh2) / 2, dw2, dh2);
      }else{
        var tg = ctx.createLinearGradient(px, py, px + ES_PHOTO_W, py + ES_PHOTO_H);
        tg.addColorStop(0, '#f7e8ec'); tg.addColorStop(1, '#f2efe7');
        ctx.fillStyle = tg;
        ctx.fillRect(px, py, ES_PHOTO_W, ES_PHOTO_H);
        ctx.fillStyle = 'rgba(62,50,58,.10)';
        roundRect(ctx, px + ES_PHOTO_W / 2 - 26, py + 34, 52, 40, 6); ctx.fill();
        ctx.fillStyle = 'rgba(62,50,58,.16)';
        ctx.beginPath(); ctx.arc(px + ES_PHOTO_W / 2 - 12, py + 48, 5, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath();
        ctx.moveTo(px + ES_PHOTO_W / 2 - 22, py + 70);
        ctx.lineTo(px + ES_PHOTO_W / 2 - 4, py + 50);
        ctx.lineTo(px + ES_PHOTO_W / 2 + 12, py + 70);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();

      /* 日期角标（左下角） */
      ctx.font = '500 10px ' + ES_FONT;
      var tw = ctx.measureText(p.tag).width;
      ctx.fillStyle = 'rgba(255,255,255,.82)';
      roundRect(ctx, px + 10, py + ES_PHOTO_H - 26, tw + 16, 18, 9); ctx.fill();
      esText(ctx, p.tag, px + 18, py + ES_PHOTO_H - 17, '500 10px ' + ES_FONT, ES_MUTED, 'left', 'middle');
    });
    var rows = Math.ceil(d.photos.length / 3);
    y += rows * ES_PHOTO_H + (rows - 1) * ES_PHOTO_GAP;
  }

  /* 没有照片区时不留大段空白 */
  y += d.photos.length ? 40 : 24;
  ctx.strokeStyle = ES_HAIR; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(ES_X0, y); ctx.lineTo(ES_X1, y); ctx.stroke();
  y += 1 + 18;

  /* ---------- 8. 页脚（固定免责，任何情况下都画） ---------- */
  esText(ctx, '本小结由「好孕日记」根据你填写的数据生成，只呈现记录与事实，不构成医学判断。',
         ES_X0, y + 12, '500 10.5px ' + ES_FONT, ES_FAINT);
  esText(ctx, '检查结果的解读与后续处置请以产检医生意见为准。',
         ES_X0, y + 30, '500 10.5px ' + ES_FONT, ES_FAINT);
  y += 36 + 24;
  esText(ctx, '好孕日记 · 陪伴每一周', (ES_X0 + ES_X1) / 2, y + 10, '500 11px ' + ES_FONT, '#c0aeb4', 'center');

  return cv;
}

/**
 * 打开产检小结：聚合数据 → 预加载照片 → 默认 ×3 出图 → 弹层预览。
 * 无产检记录时不生成图，只给提示；单张 PNG 超 4 MB 时内部降到 ×2。
 * @returns {void}
 */
function openExamSummary(){
  var d = buildExamSummaryModel();
  if(!d){ toast('先记一条产检'); return; }

  esLoadPhotos(d.photos, function(){
    var cv = null, url = '';
    try{
      cv = esDraw(d, 3);
      url = cv.toDataURL('image/png');
    }catch(e){
      cv = null;
    }
    /* 体积兜底：单张 PNG 超 4 MB 或 ×3 出图失败时降到 ×2（仍远高于屏幕 1×） */
    if(!cv || url.length * 0.75 > 4 * 1024 * 1024){
      try{
        cv = esDraw(d, 2);
        url = cv.toDataURL('image/png');
      }catch(e2){
        toast('图片生成失败');
        return;
      }
    }
    examSummaryData = url;

    openSheet('产检小结',
      '<div class="es-preview"><img src="' + url + '" alt="产检小结"></div>'
      + '<p class="hint" style="text-align:center">' + cv.width + ' × ' + cv.height
      + ' px 高清长图 · 保存后可发家人群或本地存档</p>',
      '<div style="display:flex;gap:10px">'
      + '<button class="btn btn-ghost" style="flex:1" data-act="close-sheet">取消</button>'
      + '<button class="btn btn-primary" style="flex:1" data-act="exam-summary-save">保存图片</button>'
      + '</div>');
  });
}
/* ==================================================================
   11.7 孕期输出（v1.7.4）：入院待产一页纸 + 孕期阶段回顾长图
   ------------------------------------------------------------------
   两项都是「只读输出」：不改表、不动原生层、不加权限，只把已有记录
   排成一张图。画布规范沿用 11.6 产检小结：
   · 版式一律按 720 逻辑宽书写，导出默认 ×3 高清，超 4 MB 内部降 ×2；
   · 一页纸固定 A4 比例（720 × 1018），永远一页，靠条数上限收敛内容；
   · 阶段回顾高度随记录量浮动，逻辑总高上限 6000 px。
   医学红线：只呈现用户自己填写的事实与时间差，不下结论；
   两图页脚固定免责，任何情况下都画。
   ================================================================== */
var birthSheetData = null;           /* 最近一次生成的一页纸 dataURL */
var stageReviewData = null;          /* 最近一次生成的阶段回顾 dataURL */

var PO_FONT = CARD_FONT;             /* 与孕周卡片、产检小结同一套字体栈 */
var PO_INK = '#3e323a', PO_MUTED = '#8b7278', PO_SOFT = '#a58d93';
var PO_FAINT = '#b3a3a9', PO_GOOD = '#3f7f57', PO_WARN = '#b5762a';
var PO_DEEP = '#b3607a', PO_HAIR = 'rgba(62,50,58,.09)';

var PO_RESULT = { ok: '正常', warn: '需复查', bad: '异常' };

/**
 * 文本超宽时按当前字体裁成「…」，给固定宽度的表格行用。
 * @param {CanvasRenderingContext2D} ctx 画布上下文
 * @param {string} s 原始文本
 * @param {number} maxW 允许的最大宽度（逻辑像素）
 * @param {string} font CSS font 简写（用于量宽）
 * @returns {string} 放得下就原样返回，否则截断加省略号
 */
function poClip(ctx, s, maxW, font){
  ctx.font = font;
  var t = String(s == null ? '' : s);
  if(ctx.measureText(t).width <= maxW) return t;
  while(t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}

/* ==================================================================
   11.7.1 入院待产一页纸（A4 固定版式）
   ================================================================== */
var BS_W = 720, BS_H = 1018;         /* A4 210 × 297 等比，导出 ×3 = 2160 × 3054 */
var BS_MX = 28;                      /* 卡片外边距 */
var BS_X0 = 64, BS_X1 = 656;         /* 卡内文字左右边界 */
var BS_MAX_PENDING = 12;             /* 未备清单最多列 12 条，其余折叠 */

/**
 * 聚合入院待产一页纸所需数据。
 * 缺项不做拦截——入院场景下图必须能出，缺的内容用空态文案提示去补。
 * @returns {Object} { name, today, gest, edd, toEdd, stage, hospital, bag, exam, followUps }
 */
function buildBirthSheetModel(){
  var today = todayStr();
  var g = gestAge(today);
  var edd = getEdd();
  var h = state.hospitalCard || {};
  var bag = bagProgress();

  /* 未备清单：按「证件 → 妈妈 → 宝宝 → 其他」顺序，最多 12 条 */
  var pending = [];
  BAG_CATS.forEach(function(c){
    bagListFor(c.k).forEach(function(it){
      if(!state.deliveryBag.checked[it.id]) pending.push(it.name);
    });
  });
  var pendingTotal = pending.length;
  if(pending.length > BS_MAX_PENDING) pending = pending.slice(0, BS_MAX_PENDING);

  var cats = BAG_CATS.map(function(c){
    var list = bagListFor(c.k);
    var done = list.filter(function(it){ return state.deliveryBag.checked[it.id]; }).length;
    return { name: c.name, done: done, total: list.length };
  });

  var exams = sortedExams();          /* 日期倒序 */
  var latest = exams.length ? exams[0] : null;

  return {
    name: (state.profile.name || '').trim(),
    today: today,
    gest: g,
    edd: edd,
    toEdd: edd ? Math.round((d2n(edd) - d2n(today)) / DAY) : null,
    stage: g ? stageOf(g.days).name : '',
    hospital: {
      name: String(h.hospital || '').trim(),
      doctor: String(h.doctor || '').trim(),
      dept: String(h.dept || '').trim(),
      phone: String(h.phone || '').trim(),
      parking: String(h.parking || '').trim()
    },
    bag: {
      done: bag.done,
      total: bag.total,
      cats: cats,
      pending: pending,
      pendingTotal: pendingTotal
    },
    exam: latest ? {
      date: latest.date,
      type: typeLabel(latest.type),
      result: latest.result || '',
      hospital: latest.hospital || ''
    } : null,
    followUps: pendingFollowUps().slice(0, 2)
  };
}

/**
 * 画入院待产一页纸（固定 A4 版式，不随数据量变化）。
 * @param {Object} d buildBirthSheetModel() 的返回值
 * @param {number} [scale=3] 导出倍率
 * @returns {HTMLCanvasElement} 已画好的画布
 */
function bsDraw(d, scale){
  var S = scale || 3;
  var cv = document.createElement('canvas');
  cv.width = BS_W * S;
  cv.height = BS_H * S;
  cv.style.width = BS_W + 'px';
  cv.style.height = BS_H + 'px';
  var ctx = cv.getContext('2d');
  ctx.setTransform(S, 0, 0, S, 0, 0);   /* 之后所有坐标仍按 720 × 1018 逻辑尺寸书写 */

  /* ---------- 背景：与首页 hero、孕周卡片同一套渐变 ---------- */
  var bg = ctx.createLinearGradient(0, 0, BS_W, BS_H);
  bg.addColorStop(0, '#ffdfe7');
  bg.addColorStop(0.45, '#fff3e9');
  bg.addColorStop(1, '#e9f6f0');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, BS_W, BS_H);

  ctx.fillStyle = 'rgba(255,255,255,.32)';
  ctx.beginPath(); ctx.arc(700, 30, 180, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.24)';
  ctx.beginPath(); ctx.arc(20, BS_H - 40, 190, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,.88)';
  roundRect(ctx, BS_MX, BS_MX, BS_W - BS_MX * 2, BS_H - BS_MX * 2, 32);
  ctx.fill();

  var y = 64;

  /* ---------- 1. 页头 ---------- */
  var lg = ctx.createLinearGradient(BS_X0, y, BS_X0 + 40, y + 40);
  lg.addColorStop(0, '#f3a0b1');
  lg.addColorStop(1, '#e8899b');
  ctx.fillStyle = lg;
  roundRect(ctx, BS_X0, y, 40, 40, 12);
  ctx.fill();
  esText(ctx, '孕', BS_X0 + 20, y + 21, '700 20px ' + PO_FONT, '#fff', 'center', 'middle');
  esText(ctx, '好孕日记', BS_X0 + 52, y + 16, '600 17px ' + PO_FONT, PO_INK);
  esText(ctx, 'HAOYUN  JOURNAL', BS_X0 + 53, y + 34, '500 10px ' + PO_FONT, PO_FAINT);
  esText(ctx, '生成于 ' + d.today, BS_X1, y + 18, '500 11px ' + PO_FONT, PO_SOFT, 'right');
  y += 40 + 20;

  /* ---------- 2. 主标题 ---------- */
  esText(ctx, '入院待产一页纸', BS_X0, y + 30, '700 30px ' + PO_FONT, PO_INK);
  if(d.name) esText(ctx, d.name, BS_X1, y + 28, '500 13px ' + PO_FONT, PO_SOFT, 'right');
  y += 38;
  esText(ctx, '打印出来放进待产包，入院时对照', BS_X0, y + 12, '500 11.5px ' + PO_FONT, PO_MUTED);
  y += 18 + 14;
  ctx.strokeStyle = PO_HAIR; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(BS_X0, y); ctx.lineTo(BS_X1, y); ctx.stroke();
  y += 18;

  /* ---------- 3. 四格信息条 ---------- */
  var cellW = (BS_X1 - BS_X0) / 4;
  ctx.fillStyle = 'rgba(255,255,255,.72)';
  roundRect(ctx, BS_X0, y, BS_X1 - BS_X0, 74, 18);
  ctx.fill();

  var leftTxt = d.toEdd === null ? '—'
              : d.toEdd > 0 ? ('还有 ' + d.toEdd + ' 天')
              : d.toEdd === 0 ? '就是今天'
              : ('已超 ' + (-d.toEdd) + ' 天');
  var info = [
    { k: '当前孕周',
      v: d.gest ? (d.gest.w + ' 周 +' + d.gest.d + ' 天') : '未设置',
      s: d.gest ? ('已孕 ' + d.gest.days + ' 天') : '待填末次月经' },
    { k: '预产期', v: d.edd || '未设置', s: d.edd ? '按末次月经推算' : '' },
    { k: '距预产期', v: leftTxt, s: d.edd ? '' : '待填末次月经' },
    { k: '阶段', v: d.stage || '—', s: '入院前对照' }
  ];
  info.forEach(function(it, i){
    var cx = BS_X0 + i * cellW;
    if(i > 0){
      ctx.strokeStyle = 'rgba(62,50,58,.07)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx, y + 14); ctx.lineTo(cx, y + 60); ctx.stroke();
    }
    esText(ctx, it.k, cx + 16, y + 22, '500 10.5px ' + PO_FONT, PO_FAINT);
    esText(ctx, it.v, cx + 16, y + 45, '700 15px ' + PO_FONT, PO_INK);
    if(it.s) esText(ctx, it.s, cx + 16, y + 62, '500 10px ' + PO_FONT, PO_SOFT);
  });
  y += 74 + 22;

  /* ---------- 4. 医院信息 ---------- */
  esText(ctx, '医院信息', BS_X0, y + 14, '600 13.5px ' + PO_FONT, PO_INK);
  esText(ctx, '待产页可修改', BS_X1, y + 14, '500 10px ' + PO_FONT, PO_FAINT, 'right');
  y += 22;

  var hBoxH = 146;
  ctx.fillStyle = 'rgba(255,255,255,.72)';
  roundRect(ctx, BS_X0, y, BS_X1 - BS_X0, hBoxH, 18);
  ctx.fill();

  var hx = BS_X0 + 18, hw = BS_X1 - BS_X0 - 36;
  var h = d.hospital;
  if(h.name || h.doctor || h.dept || h.phone || h.parking){
    esText(ctx, h.name || '医院未填写', hx, y + 32, '700 17px ' + PO_FONT, h.name ? PO_INK : PO_SOFT);
    var line1 = [];
    if(h.doctor) line1.push('医生 ' + h.doctor);
    if(h.dept)   line1.push(h.dept);
    if(line1.length){
      esText(ctx, poClip(ctx, line1.join(' · '), hw, '500 11.5px ' + PO_FONT),
             hx, y + 54, '500 11.5px ' + PO_FONT, PO_MUTED);
    }
    if(h.parking){
      esText(ctx, poClip(ctx, '停车 / 路线 ' + h.parking, hw, '500 11.5px ' + PO_FONT),
             hx, y + 74, '500 11.5px ' + PO_FONT, PO_MUTED);
    }
  }else{
    esText(ctx, '未填写医院信息', hx, y + 32, '600 16px ' + PO_FONT, PO_SOFT);
    esText(ctx, '在待产页「医院信息」里补上医院、急诊电话与路线，入院时能省很多事',
           hx, y + 56, '500 11px ' + PO_FONT, PO_SOFT);
  }

  /* 急诊电话：高亮块，打印出来后一眼能找到 */
  var phY = y + 86;
  ctx.fillStyle = 'rgba(232,137,155,.13)';
  roundRect(ctx, hx, phY, hw, 44, 14);
  ctx.fill();
  esText(ctx, '急诊电话', hx + 16, phY + 16, '500 10px ' + PO_FONT, PO_SOFT);
  esText(ctx, h.phone || '未填写', hx + 16, phY + 37,
         h.phone ? ('700 20px ' + PO_FONT) : ('600 15px ' + PO_FONT),
         h.phone ? PO_DEEP : PO_FAINT);
  esText(ctx, '情况紧急请直接拨打 120', hx + hw - 16, phY + 26,
         '500 10.5px ' + PO_FONT, PO_FAINT, 'right', 'middle');
  y += hBoxH + 20;

  /* ---------- 5. 待产包 ---------- */
  var bpct = d.bag.total ? Math.round(d.bag.done / d.bag.total * 100) : 0;
  esText(ctx, '待产包', BS_X0, y + 14, '600 13.5px ' + PO_FONT, PO_INK);
  esText(ctx, '已备 ' + d.bag.done + ' / ' + d.bag.total
             + (d.bag.pendingTotal ? (' · 未备 ' + d.bag.pendingTotal + ' 项') : ' · 全部已备'),
         BS_X1, y + 14, '500 11px ' + PO_FONT,
         d.bag.pendingTotal ? PO_MUTED : PO_GOOD, 'right');
  y += 22;

  ctx.fillStyle = 'rgba(62,50,58,.08)';
  roundRect(ctx, BS_X0, y, BS_X1 - BS_X0, 10, 5);
  ctx.fill();
  if(bpct > 0){
    var pg = ctx.createLinearGradient(BS_X0, 0, BS_X1, 0);
    pg.addColorStop(0, '#f3a0b1');
    pg.addColorStop(1, '#eaa96c');
    ctx.fillStyle = pg;
    roundRect(ctx, BS_X0, y, Math.max(10, (BS_X1 - BS_X0) * bpct / 100), 10, 5);
    ctx.fill();
  }
  y += 10 + 12;

  /* 四分类完成情况 */
  var cw = (BS_X1 - BS_X0) / 4;
  d.bag.cats.forEach(function(c, i){
    var done = c.done >= c.total && c.total > 0;
    esText(ctx, c.name + ' ' + c.done + '/' + c.total, BS_X0 + i * cw, y + 10,
           '500 11px ' + PO_FONT, done ? PO_GOOD : PO_MUTED);
  });
  y += 20 + 8;

  /* 未备清单：两列，最多 12 条 */
  if(d.bag.pendingTotal === 0){
    esText(ctx, '全部已备，入院前再对照清单核一遍。', BS_X0, y + 14, '500 11.5px ' + PO_FONT, PO_GOOD);
    y += 24;
  }else{
    var halfW = (BS_X1 - BS_X0) / 2;
    d.bag.pending.forEach(function(name, i){
      var col = i % 2, row = Math.floor(i / 2);
      var tx = BS_X0 + col * halfW;
      var ty = y + row * 26 + 14;
      ctx.fillStyle = '#e9b26a';
      ctx.beginPath(); ctx.arc(tx + 3, ty - 4, 2.4, 0, Math.PI * 2); ctx.fill();
      esText(ctx, poClip(ctx, name, halfW - 24, '500 11.5px ' + PO_FONT),
             tx + 12, ty, '500 11.5px ' + PO_FONT, PO_MUTED);
    });
    y += Math.ceil(d.bag.pending.length / 2) * 26;
    if(d.bag.pendingTotal > d.bag.pending.length){
      esText(ctx, '另有 ' + (d.bag.pendingTotal - d.bag.pending.length) + ' 项未备',
             BS_X1, y + 12, '500 10px ' + PO_FONT, PO_FAINT, 'right');
      y += 18;
    }
  }
  y += 18;

  /* ---------- 6. 产检与复查 ---------- */
  esText(ctx, '产检与复查', BS_X0, y + 14, '600 13.5px ' + PO_FONT, PO_INK);
  esText(ctx, '最近一次 + 待复查', BS_X1, y + 14, '500 10px ' + PO_FONT, PO_FAINT, 'right');
  y += 22;

  if(d.exam){
    esText(ctx, d.exam.date + ' · ' + d.exam.type, BS_X0, y + 14, '600 13px ' + PO_FONT, PO_INK);
    var meta = [];
    if(PO_RESULT[d.exam.result]) meta.push(PO_RESULT[d.exam.result]);
    if(d.exam.hospital) meta.push(d.exam.hospital);
    if(meta.length){
      esText(ctx, poClip(ctx, meta.join(' · '), BS_X1 - BS_X0, '500 11px ' + PO_FONT),
             BS_X0, y + 32, '500 11px ' + PO_FONT, PO_MUTED);
    }
    y += 42;
  }else{
    esText(ctx, '还没有产检记录', BS_X0, y + 14, '500 11.5px ' + PO_FONT, PO_SOFT);
    y += 24;
  }

  if(d.followUps.length){
    d.followUps.forEach(function(f){
      var t = f.overdue ? ('已过期 ' + (-f.days) + ' 天')
            : f.days === 0 ? '就是今天'
            : ('还有 ' + f.days + ' 天');
      esText(ctx, '复查', BS_X0, y + 14, '500 10.5px ' + PO_FONT, PO_FAINT);
      esText(ctx, poClip(ctx, f.date + ' · ' + typeLabel(f.type), BS_X1 - BS_X0 - 150, '500 12px ' + PO_FONT),
             BS_X0 + 46, y + 14, '500 12px ' + PO_FONT, PO_INK);
      esText(ctx, t, BS_X1, y + 14, '600 11px ' + PO_FONT,
             f.overdue ? PO_WARN : PO_DEEP, 'right');
      y += 24;
    });
  }else{
    esText(ctx, '暂无待复查', BS_X0, y + 14, '500 10.5px ' + PO_FONT, PO_FAINT);
    y += 22;
  }

  /* ---------- 7. 页脚（固定在卡片底部，任何情况下都画） ---------- */
  var fy = BS_H - BS_MX - 88;
  ctx.strokeStyle = PO_HAIR; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(BS_X0, fy); ctx.lineTo(BS_X1, fy); ctx.stroke();

  esText(ctx, '情况紧急请直接拨打 120，听从产检医生安排。', BS_X0, fy + 22,
         '600 11.5px ' + PO_FONT, PO_DEEP);
  esText(ctx, '好孕日记 · 陪伴每一周', BS_X1, fy + 22, '500 10px ' + PO_FONT, '#c0aeb4', 'right');
  esText(ctx, '本页由「好孕日记」根据你填写的数据生成，只呈现记录与事实，不构成医学判断。',
         BS_X0, fy + 44, '500 10px ' + PO_FONT, PO_FAINT);
  esText(ctx, '医院、待产包与复查信息均以你填写的为准，有变动请在 App 内更新后重新生成。',
         BS_X0, fy + 60, '500 10px ' + PO_FONT, PO_FAINT);

  return cv;
}

/**
 * 打开入院待产一页纸：聚合 → ×3 出图 → 弹层预览。
 * 任何情况都能出图（缺项用空态文案），单张 PNG 超 4 MB 或 ×3 失败时降 ×2。
 * @returns {void}
 */
function openBirthSheet(){
  var d = buildBirthSheetModel();
  var cv = null, url = '';
  try{
    cv = bsDraw(d, 3);
    url = cv.toDataURL('image/png');
  }catch(e){
    cv = null;
  }
  if(!cv || url.length * 0.75 > 4 * 1024 * 1024){
    try{
      cv = bsDraw(d, 2);
      url = cv.toDataURL('image/png');
    }catch(e2){
      toast('图片生成失败');
      return;
    }
  }
  birthSheetData = url;

  openSheet('入院待产一页纸',
    '<div class="es-preview"><img src="' + url + '" alt="入院待产一页纸"></div>'
    + '<p class="hint" style="text-align:center">A4 比例 · ' + cv.width + ' × ' + cv.height
    + ' px · 打印时选 A4 纸张、按原比例</p>',
    '<div style="display:flex;gap:10px">'
    + '<button class="btn btn-ghost" style="flex:1" data-act="close-sheet">取消</button>'
    + '<button class="btn btn-primary" style="flex:1" data-act="birth-sheet-save">保存图片</button>'
    + '</div>');
}

/* ==================================================================
   11.7.2 孕期阶段回顾长图
   ================================================================== */
var SR_W = 720, SR_CARD_X = 32, SR_CARD_W = 656, SR_PAD = 44;
var SR_X0 = SR_CARD_X + SR_PAD, SR_X1 = SR_CARD_X + SR_CARD_W - SR_PAD;   /* 76 → 644 */
var SR_ROW = 30, SR_MAX_H = 6000;

/* 三段边界与 stageOf() 完全一致：0–97 / 98–195 / 196 天起 */
var SR_STAGES = [
  { name: '孕早期', from: 0,   to: 97,   weeks: '0 – 13 周+6' },
  { name: '孕中期', from: 98,  to: 195,  weeks: '14 – 27 周+6' },
  { name: '孕晚期', from: 196, to: null, weeks: '28 周起' }
];

/**
 * 取日期落在 [from, to] 内的记录（to 为空表示不设上限）。
 * @param {Array} list 带 date 字段的记录
 * @param {string} from 起始日期（含）
 * @param {string|null} to 结束日期（含），null 表示到今天为止
 * @returns {Array} 过滤后的新数组
 */
function srInRange(list, from, to){
  return (list || []).filter(function(x){
    if(!x || !x.date) return false;
    if(x.date < from) return false;
    if(to && x.date > to) return false;
    return true;
  });
}

/**
 * 聚合孕期阶段回顾所需数据：总览 + 三段各自的五行统计。
 * 没有末次月经时无法划分阶段，返回 null。
 * @returns {Object|null} { name, today, gest, edd, span, overview, stages[], records }
 */
function buildStageReviewModel(){
  var today = todayStr();
  var g = gestAge(today);
  if(!g) return null;
  var lmpN = d2n(state.profile.lmp);
  if(isNaN(lmpN)) return null;

  var labs = state.labs || [];
  var weights = state.weights || [];
  var exams = state.exams || [];
  var feels = feelingRecords();
  var supDays = (state.supplements && state.supplements.days) || {};

  /* 记录跨度：所有记录里最早的一天 */
  var earliest = '';
  function touch(d){
    if(d && (!earliest || d < earliest)) earliest = d;
  }
  labs.forEach(function(x){ touch(x.date); });
  weights.forEach(function(x){ touch(x.date); });
  exams.forEach(function(x){ touch(x.date); });
  feels.forEach(function(x){ touch(x.date); });
  Object.keys(supDays).forEach(function(d){
    if(supDays[d] && supDays[d].length) touch(d);
  });

  var supTotal = Object.keys(supDays).filter(function(d){
    return supDays[d] && supDays[d].length;
  }).length;

  var stages = SR_STAGES.map(function(st){
    var fromD = n2d(lmpN + st.from * DAY);
    var toD   = st.to === null ? null : n2d(lmpN + st.to * DAY);
    /* 已结束的段截到段末，进行中与未开始的段截到今天 */
    var limit = (toD && toD < today) ? toD : today;
    var status = g.days < st.from ? '未开始'
               : (st.to !== null && g.days > st.to) ? '已结束'
               : '进行中';

    var eIn = srInRange(exams, fromD, limit);
    var wIn = srInRange(weights, fromD, limit).sort(function(a, b){
      return String(a.date).localeCompare(String(b.date));
    });
    var lIn = srInRange(labs, fromD, limit);
    var fIn = srInRange(feels, fromD, limit);
    var sN = 0;
    Object.keys(supDays).forEach(function(d){
      if(d >= fromD && d <= limit && supDays[d] && supDays[d].length) sN++;
    });

    /* 补剂分母：这一段已经过的天数（未开始为 0） */
    var elapsed = 0;
    if(g.days >= st.from){
      elapsed = (st.to === null ? g.days : Math.min(g.days, st.to)) - st.from + 1;
      if(elapsed < 0) elapsed = 0;
    }

    var rows = [];

    /* 产检：次数 + 类型（最多 3 个） */
    var exV = eIn.length + ' 次';
    if(eIn.length){
      var seen = [];
      eIn.forEach(function(e){
        var n = typeLabel(e.type);
        if(seen.indexOf(n) < 0) seen.push(n);
      });
      exV += ' · ' + seen.slice(0, 3).join(' / ') + (seen.length > 3 ? ' 等' : '');
    }
    rows.push({ k: '产检', v: exV });

    /* 体重：段内首末值 */
    var wtV = '—';
    if(wIn.length === 1){
      wtV = num(wIn[0].kg).toFixed(1) + ' kg（1 次）';
    }else if(wIn.length > 1){
      var wA = num(wIn[0].kg), wB = num(wIn[wIn.length - 1].kg), dv = wB - wA;
      wtV = wA.toFixed(1) + ' → ' + wB.toFixed(1) + ' kg（' + (dv >= 0 ? '+' : '') + dv.toFixed(1) + '）';
    }
    rows.push({ k: '体重', v: wtV });

    /* 血值：条数 + 末次数值 */
    var lbV = '—';
    if(lIn.length){
      var last = lIn.slice().sort(function(a, b){
        return String(b.date).localeCompare(String(a.date));
      })[0];
      lbV = lIn.length + ' 条';
      var units = [];
      if(num(last.hcg))  units.push('HCG ' + fmtNum(num(last.hcg)));
      if(num(last.prog)) units.push('孕酮 ' + num(last.prog));
      if(units.length) lbV += ' · 末次 ' + units.join(' / ');
    }
    rows.push({ k: '血值', v: lbV });

    /* 感受：记录天数 + 五项均值（只统计打了分的项） */
    var flV = '—';
    if(fIn.length){
      var sum = {}, cnt = {};
      fIn.forEach(function(rec){
        var p = feelingPayload(rec);
        FEEL_FIELDS.forEach(function(f){
          var v = p[f.k];
          if(v > 0){ sum[f.k] = (sum[f.k] || 0) + v; cnt[f.k] = (cnt[f.k] || 0) + 1; }
        });
      });
      flV = fIn.length + ' 天 · 均值 ' + FEEL_FIELDS.map(function(f){
        return cnt[f.k] ? (sum[f.k] / cnt[f.k]).toFixed(1) : '—';
      }).join(' / ');
    }
    rows.push({ k: '感受', v: flV });

    /* 补剂：段内打卡天数 / 已经过的天数 */
    rows.push({ k: '补剂', v: elapsed ? (sN + ' / ' + elapsed + ' 天') : '—' });

    return {
      name: st.name,
      weeks: st.weeks,
      from: fromD,
      to: toD,
      status: status,
      rows: rows,
      empty: !(eIn.length || wIn.length || lIn.length || fIn.length || sN)
    };
  });

  /* 总览：体重整体首末值 */
  var allW = weights.slice().sort(function(a, b){
    return String(a.date).localeCompare(String(b.date));
  });
  var weight = allW.length
    ? { first: num(allW[0].kg), last: num(allW[allW.length - 1].kg), n: allW.length }
    : null;

  var records = labs.length + weights.length + exams.length + feels.length + supTotal;

  var d = {
    name: (state.profile.name || '').trim(),
    today: today,
    gest: g,
    edd: getEdd(),
    span: earliest ? { from: earliest, days: Math.round((d2n(today) - d2n(earliest)) / DAY) + 1 } : null,
    overview: {
      exams: exams.length,
      labs: labs.length,
      feels: feels.length,
      sup: supTotal,
      weight: weight
    },
    stages: stages,
    records: records
  };
  srFitHeight(d);
  return d;
}

/** 单段卡片高度：段头 66 + 行数 × 行高 + 底部留白 14 */
function srStageH(s){
  return 66 + (s.empty ? 1 : s.rows.length) * SR_ROW + 14;
}

/**
 * 量算整张图的逻辑高度（与绘制层共用同一套常量，不做两遍绘制）。
 * @param {Object} d 模型
 * @returns {number} 逻辑像素高度
 */
function srMeasure(d){
  var h = 44;
  h += 48 + 30;                                 /* 页头 */
  h += 40 + 8 + 18 + 22;                        /* 主标题 + 副标 */
  h += 1 + 28;                                  /* 分隔线 */
  h += 176 + 28;                                /* 总览卡 */
  d.stages.forEach(function(s){ h += srStageH(s) + 14; });
  h += 20;                                      /* 五项均值口径说明 */
  h += 24;                                      /* 说明到页脚 */
  h += 1 + 18 + 36 + 26 + 14;                   /* 页脚 */
  h += 44;                                      /* 卡片下内边距 */
  return Math.round(h + 64);                    /* 上下各 32 的外边距 */
}

/**
 * 逻辑高上限保护：超 6000 px 时从最早的阶段开始砍统计行（每段至少留 2 行）。
 * 目的只是不让过大画布把 toDataURL 拖死。
 * @param {Object} d 模型（就地修改）
 * @returns {void}
 */
function srFitHeight(d){
  var guard = 0;
  while(srMeasure(d) > SR_MAX_H && guard++ < 40){
    var cut = false;
    for(var i = 0; i < d.stages.length; i++){
      if(d.stages[i].rows.length > 2){ d.stages[i].rows.pop(); cut = true; break; }
    }
    if(!cut) break;
  }
}

/**
 * 绘制阶段回顾长图。
 * @param {Object} d 模型
 * @param {number} [scale=3] 导出倍率
 * @returns {HTMLCanvasElement} 已画好的画布
 */
function srDraw(d, scale){
  var S = scale || 3;
  var H = srMeasure(d);
  var cv = document.createElement('canvas');
  cv.width = Math.round(SR_W * S);
  cv.height = Math.round(H * S);
  cv.style.width = SR_W + 'px';
  cv.style.height = H + 'px';
  var ctx = cv.getContext('2d');
  ctx.setTransform(S, 0, 0, S, 0, 0);

  /* ---------- 背景与白色内卡 ---------- */
  var bg = ctx.createLinearGradient(0, 0, SR_W, H);
  bg.addColorStop(0, '#ffdfe7');
  bg.addColorStop(0.45, '#fff3e9');
  bg.addColorStop(1, '#e9f6f0');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, SR_W, H);

  ctx.fillStyle = 'rgba(255,255,255,.34)';
  ctx.beginPath(); ctx.arc(700, 40, 190, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.26)';
  ctx.beginPath(); ctx.arc(20, H - 60, 200, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,.86)';
  roundRect(ctx, SR_CARD_X, 32, SR_CARD_W, H - 64, 36);
  ctx.fill();

  var y = 32 + 44;

  /* ---------- 1. 页头 ---------- */
  var lg = ctx.createLinearGradient(SR_X0, y, SR_X0 + 48, y + 48);
  lg.addColorStop(0, '#f3a0b1');
  lg.addColorStop(1, '#e8899b');
  ctx.fillStyle = lg;
  roundRect(ctx, SR_X0, y, 48, 48, 14);
  ctx.fill();
  esText(ctx, '孕', SR_X0 + 24, y + 25, '700 23px ' + PO_FONT, '#fff', 'center', 'middle');

  esText(ctx, '好孕日记', SR_X0 + 62, y + 18, '600 20px ' + PO_FONT, PO_INK);
  esText(ctx, 'HAOYUN  JOURNAL', SR_X0 + 63, y + 38, '500 11px ' + PO_FONT, PO_FAINT);
  esText(ctx, '生成于 ' + d.today, SR_X1, y + 18, '500 12.5px ' + PO_FONT, PO_SOFT, 'right');
  y += 48 + 30;

  /* ---------- 2. 主标题 ---------- */
  esText(ctx, '孕期回顾', SR_X0, y + 32, '700 38px ' + PO_FONT, PO_INK);
  if(d.name) esText(ctx, d.name, SR_X1, y + 30, '500 15px ' + PO_FONT, PO_SOFT, 'right');
  y += 40 + 8;
  esText(ctx, '孕早期 / 孕中期 / 孕晚期 · 每段只汇总你自己的记录',
         SR_X0, y + 14, '500 13px ' + PO_FONT, PO_MUTED);
  y += 18 + 22;
  ctx.strokeStyle = PO_HAIR; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(SR_X0, y); ctx.lineTo(SR_X1, y); ctx.stroke();
  y += 1 + 28;

  /* ---------- 3. 总览卡 ---------- */
  var ovH = 176;
  var og = ctx.createLinearGradient(SR_X0, y, SR_X1, y + ovH);
  og.addColorStop(0, 'rgba(255,255,255,.92)');
  og.addColorStop(1, 'rgba(255,255,255,.62)');
  ctx.fillStyle = og;
  roundRect(ctx, SR_X0, y, SR_X1 - SR_X0, ovH, 24);
  ctx.fill();
  ctx.strokeStyle = 'rgba(232,137,155,.20)'; ctx.lineWidth = 1;
  roundRect(ctx, SR_X0 + .5, y + .5, SR_X1 - SR_X0 - 1, ovH - 1, 24);
  ctx.stroke();

  esText(ctx, '当前孕周', SR_X0 + 28, y + 28, '500 11.5px ' + PO_FONT, PO_FAINT);
  esText(ctx, '孕 ' + d.gest.w + ' 周 +' + d.gest.d + ' 天', SR_X0 + 28, y + 66,
         '700 30px ' + PO_FONT, PO_INK);
  esText(ctx, d.edd ? ('预产期 ' + d.edd) : '预产期未设置', SR_X1 - 28, y + 34,
         '500 12px ' + PO_FONT, PO_MUTED, 'right');
  esText(ctx, d.span
           ? ('记录跨度 ' + d.span.from + ' → 今天 · 共 ' + d.span.days + ' 天')
           : '还没有任何记录',
         SR_X1 - 28, y + 56, '500 11px ' + PO_FONT, PO_FAINT, 'right');

  ctx.strokeStyle = PO_HAIR; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(SR_X0 + 24, y + 96); ctx.lineTo(SR_X1 - 24, y + 96); ctx.stroke();

  var gainTxt = '—';
  if(d.overview.weight && d.overview.weight.n > 1){
    var gv = d.overview.weight.last - d.overview.weight.first;
    gainTxt = (gv >= 0 ? '+' : '') + gv.toFixed(1) + ' kg';
  }
  var stats = [
    { k: '产检', v: d.overview.exams + ' 次' },
    { k: '体重', v: gainTxt },
    { k: '血值', v: d.overview.labs + ' 条' },
    { k: '感受', v: d.overview.feels + ' 天' },
    { k: '补剂', v: d.overview.sup + ' 天' }
  ];
  var sw = (SR_X1 - SR_X0 - 56) / stats.length;
  stats.forEach(function(s, i){
    var sx = SR_X0 + 28 + i * sw;
    esText(ctx, s.k, sx, y + 126, '500 10.5px ' + PO_FONT, PO_FAINT);
    esText(ctx, s.v, sx, y + 152, '600 16px ' + PO_FONT, PO_INK);
  });
  y += ovH + 28;

  /* ---------- 4. 三段统计卡 ---------- */
  d.stages.forEach(function(s){
    var hh = srStageH(s);
    ctx.fillStyle = 'rgba(255,255,255,.72)';
    roundRect(ctx, SR_X0, y, SR_X1 - SR_X0, hh, 20);
    ctx.fill();
    ctx.strokeStyle = 'rgba(62,50,58,.06)'; ctx.lineWidth = 1;
    roundRect(ctx, SR_X0 + .5, y + .5, SR_X1 - SR_X0 - 1, hh - 1, 20);
    ctx.stroke();

    /* 段头：阶段名 + 状态胶囊 */
    esText(ctx, s.name, SR_X0 + 20, y + 30, '600 16px ' + PO_FONT, PO_INK);

    ctx.font = '600 10.5px ' + PO_FONT;
    var pillW = ctx.measureText(s.status).width + 22;
    var pillFg = s.status === '进行中' ? PO_DEEP : s.status === '已结束' ? PO_GOOD : PO_FAINT;
    var pillBg = s.status === '进行中' ? 'rgba(232,137,155,.15)'
               : s.status === '已结束' ? 'rgba(63,127,87,.12)' : 'rgba(62,50,58,.07)';
    ctx.fillStyle = pillBg;
    roundRect(ctx, SR_X1 - 20 - pillW, y + 15, pillW, 22, 11);
    ctx.fill();
    esText(ctx, s.status, SR_X1 - 20 - pillW / 2, y + 26, '600 10.5px ' + PO_FONT,
           pillFg, 'center', 'middle');

    /* 日期区间 + 孕周区间 */
    var range = s.to ? (s.from + ' – ' + s.to) : (s.from + ' 起');
    esText(ctx, s.weeks + ' · ' + range, SR_X0 + 20, y + 52,
           '500 11px ' + PO_FONT, PO_FAINT);

    if(s.empty){
      esText(ctx, '这一阶段还没有记录', SR_X0 + 20, y + 66 + SR_ROW / 2 + 4,
             '500 12px ' + PO_FONT, PO_SOFT);
    }else{
      s.rows.forEach(function(r, i){
        var ry = y + 66 + i * SR_ROW + SR_ROW / 2 + 4;
        esText(ctx, r.k, SR_X0 + 20, ry, '500 11px ' + PO_FONT, PO_FAINT);
        esText(ctx, poClip(ctx, r.v, SR_X1 - (SR_X0 + 62) - 20, '500 12.5px ' + PO_FONT),
               SR_X0 + 62, ry, '500 12.5px ' + PO_FONT, PO_INK);
        if(i < s.rows.length - 1){
          ctx.strokeStyle = 'rgba(62,50,58,.05)'; ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(SR_X0 + 62, y + 66 + (i + 1) * SR_ROW);
          ctx.lineTo(SR_X1 - 20, y + 66 + (i + 1) * SR_ROW);
          ctx.stroke();
        }
      });
    }
    y += hh + 14;
  });

  /* ---------- 5. 口径说明 + 页脚 ---------- */
  esText(ctx, '感受为五项 1–5 分均值，顺序：恶心 / 呕吐 / 水肿 / 睡眠 / 情绪；补剂为打卡天数 / 已经过天数。',
         SR_X0, y + 14, '500 10.5px ' + PO_FONT, PO_FAINT);
  y += 20 + 24;

  ctx.strokeStyle = PO_HAIR; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(SR_X0, y); ctx.lineTo(SR_X1, y); ctx.stroke();
  y += 1 + 18;

  esText(ctx, '本回顾由「好孕日记」根据你填写的数据生成，只呈现记录与事实，不构成医学判断。',
         SR_X0, y + 12, '500 10.5px ' + PO_FONT, PO_FAINT);
  esText(ctx, '记录不代表检查结果正常或异常，检查结果的解读与后续处置请以产检医生意见为准。',
         SR_X0, y + 30, '500 10.5px ' + PO_FONT, PO_FAINT);
  y += 36 + 24;
  esText(ctx, '好孕日记 · 陪伴每一周', (SR_X0 + SR_X1) / 2, y + 10,
         '500 11px ' + PO_FONT, '#c0aeb4', 'center');

  return cv;
}

/**
 * 打开孕期阶段回顾：聚合 → ×3 出图 → 弹层预览。
 * 没有末次月经无法划分阶段；一条记录都没有时也不出图。
 * @returns {void}
 */
function openStageReview(){
  var d = buildStageReviewModel();
  if(!d){ toast('先在档案里填写末次月经'); return; }
  if(!d.records){ toast('先记录一些再生成'); return; }

  var cv = null, url = '';
  try{
    cv = srDraw(d, 3);
    url = cv.toDataURL('image/png');
  }catch(e){
    cv = null;
  }
  if(!cv || url.length * 0.75 > 4 * 1024 * 1024){
    try{
      cv = srDraw(d, 2);
      url = cv.toDataURL('image/png');
    }catch(e2){
      toast('图片生成失败');
      return;
    }
  }
  stageReviewData = url;

  openSheet('孕期回顾',
    '<div class="es-preview"><img src="' + url + '" alt="孕期回顾"></div>'
    + '<p class="hint" style="text-align:center">' + cv.width + ' × ' + cv.height
    + ' px 高清长图 · 孕早 / 中 / 晚三段汇总</p>',
    '<div style="display:flex;gap:10px">'
    + '<button class="btn btn-ghost" style="flex:1" data-act="close-sheet">取消</button>'
    + '<button class="btn btn-primary" style="flex:1" data-act="stage-review-save">保存图片</button>'
    + '</div>');
}
/* ==================================================================
   7. 折线图（Canvas 手绘，双 Y 轴）
   ================================================================== */
var chartHl = null;   // 当前高亮的点索引

function drawLabChart(hlIndex){
  var cv = $('#labChart');
  if(!cv) return;

  var box = $('#chartBox');
  var emptyEl = $('#chartEmpty');
  var tipEl = $('#chartTip');

  var labs = state.labs
    .filter(function(l){ return l.date && (num(l.hcg) > 0 || num(l.prog) > 0); })
    .sort(function(a, b){ return String(a.date).localeCompare(String(b.date)); });

  if(!labs.length){
    cv.style.display = 'none';
    if(emptyEl) emptyEl.style.display = 'flex';
    return;
  }
  cv.style.display = 'block';
  if(emptyEl) emptyEl.style.display = 'none';

  var W = Math.max(280, box.clientWidth || 320);
  var H = 214;
  var dpr = Math.min(window.devicePixelRatio || 1, 2);

  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  cv.style.width = W + 'px';
  cv.style.height = H + 'px';

  var ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  var L = 44, R = 42, T = 18, B = 30;
  var plotW = W - L - R;
  var plotH = H - T - B;

  /* --- X 轴映射 --- */
  var t0 = d2n(labs[0].date);
  var t1 = d2n(labs[labs.length - 1].date);
  var single = (t1 === t0);
  var span = single ? DAY : (t1 - t0);
  function xOf(t){
    if(single) return L + plotW / 2;
    return L + (t - t0) / span * plotW;
  }

  /* --- HCG 对数轴 --- */
  var hvals = [];
  labs.forEach(function(l){ if(num(l.hcg) > 0) hvals.push(num(l.hcg)); });

  var hMin = 0, hMax = 1, hasH = hvals.length > 0;
  if(hasH){
    var lo = Math.min.apply(null, hvals);
    var hi = Math.max.apply(null, hvals);
    hMin = Math.floor(Math.log10(lo * 0.75));
    hMax = Math.ceil(Math.log10(hi * 1.35));
    if(hMax <= hMin) hMax = hMin + 1;
  }
  function yHcg(v){
    var r = (Math.log10(v) - hMin) / (hMax - hMin);
    return T + (1 - r) * plotH;
  }

  /* --- 孕酮线性轴 --- */
  var pvals = [];
  labs.forEach(function(l){ if(num(l.prog) > 0) pvals.push(num(l.prog)); });

  var pMax = 0, hasP = pvals.length > 0;
  if(hasP){
    pMax = Math.max.apply(null, pvals) * 1.3;
    if(pMax <= 5) pMax = 5;
    pMax = Math.ceil(pMax);
  }
  function yProg(v){
    return T + (1 - v / pMax) * plotH;
  }

  /* --- 网格与坐标轴文字 --- */
  ctx.font = '10px -apple-system, "PingFang SC", sans-serif';
  ctx.textBaseline = 'middle';

  var gridColor = '#f2eaeb';
  var tickLabelColor = '#b7adb5';

  if(hasH){
    for(var k = hMin; k <= hMax; k++){
      var y = yHcg(Math.pow(10, k));
      if(y < T - 1 || y > T + plotH + 1) continue;
      ctx.beginPath();
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      ctx.moveTo(L, y + 0.5);
      ctx.lineTo(L + plotW, y + 0.5);
      ctx.stroke();

      ctx.fillStyle = '#9aa0d4';
      ctx.textAlign = 'right';
      ctx.fillText(fmtAxis(Math.pow(10, k)), L - 8, y);
    }
  }else if(hasP){
    for(var q = 0; q <= 2; q++){
      var yy = T + plotH * q / 2;
      ctx.beginPath();
      ctx.strokeStyle = gridColor;
      ctx.moveTo(L, yy + 0.5);
      ctx.lineTo(L + plotW, yy + 0.5);
      ctx.stroke();

      ctx.fillStyle = tickLabelColor;
      ctx.textAlign = 'right';
      ctx.fillText(String(Math.round(pMax * (1 - q / 2))), L - 8, yy);
    }
  }

  /* 右轴：孕酮刻度 */
  if(hasP){
    ctx.textAlign = 'left';
    for(var q2 = 0; q2 <= 2; q2++){
      var y2 = T + plotH * q2 / 2;
      ctx.fillStyle = '#e5aebb';
      ctx.fillText(String(Math.round(pMax * (1 - q2 / 2))), L + plotW + 8, y2);
    }
  }

  /* X 轴日期标签（最多 4 个） */
  ctx.fillStyle = tickLabelColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  var n = labs.length;
  var idxs = [];
  if(n === 1) idxs = [0];
  else if(n === 2) idxs = [0, 1];
  else if(n === 3) idxs = [0, 1, 2];
  else idxs = [0, Math.round((n - 1) / 3), Math.round((n - 1) * 2 / 3), n - 1];

  var used = {};
  idxs.forEach(function(i){
    var x = xOf(d2n(labs[i].date));
    if(used[Math.round(x)]) return;
    used[Math.round(x)] = 1;
    ctx.fillText(fmtCN(labs[i].date), clamp(x, L + 12, L + plotW - 12), T + plotH + 10);
  });

  /* --- 折线绘制 --- */
  function drawSeries(points, yFn, color){
    if(points.length < 2) return;
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    points.forEach(function(pt, i){
      if(i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.stroke();
  }

  var hPoints = [], pPoints = [];
  labs.forEach(function(l){
    var x = xOf(d2n(l.date));
    if(num(l.hcg) > 0) hPoints.push({ x: x, y: yHcg(num(l.hcg)), v: num(l.hcg) });
    if(num(l.prog) > 0) pPoints.push({ x: x, y: yProg(num(l.prog)), v: num(l.prog) });
  });

  /* 面积淡色填充（仅孕酮，增加层次） */
  if(pPoints.length >= 2){
    ctx.beginPath();
    ctx.moveTo(pPoints[0].x, T + plotH);
    pPoints.forEach(function(pt){ ctx.lineTo(pt.x, pt.y); });
    ctx.lineTo(pPoints[pPoints.length - 1].x, T + plotH);
    ctx.closePath();
    var grad = ctx.createLinearGradient(0, T, 0, T + plotH);
    grad.addColorStop(0, 'rgba(232,137,155,.16)');
    grad.addColorStop(1, 'rgba(232,137,155,0)');
    ctx.fillStyle = grad;
    ctx.fill();
  }

  drawSeries(hPoints, yHcg, '#6b73c9');
  drawSeries(pPoints, yProg, '#e8899b');

  /* --- 数据点 --- */
  function drawDots(points, color){
    points.forEach(function(pt){
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = color;
      ctx.stroke();
    });
  }
  drawDots(hPoints, '#6b73c9');
  drawDots(pPoints, '#e8899b');

  /* --- 高亮点 --- */
  if(typeof hlIndex === 'number' && hlIndex >= 0 && hlIndex < labs.length){
    var lb = labs[hlIndex];
    var hx = xOf(d2n(lb.date));

    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = 'rgba(120,110,120,.35)';
    ctx.lineWidth = 1;
    ctx.moveTo(hx, T);
    ctx.lineTo(hx, T + plotH);
    ctx.stroke();
    ctx.restore();

    if(num(lb.hcg) > 0){
      ctx.beginPath();
      ctx.arc(hx, yHcg(num(lb.hcg)), 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#6b73c9';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    }
    if(num(lb.prog) > 0){
      ctx.beginPath();
      ctx.arc(hx, yProg(num(lb.prog)), 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#e8899b';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    }

    if(tipEl){
      var txt = fmtCN(lb.date) + '　HCG ' + (num(lb.hcg) ? fmtNum(num(lb.hcg)) : '—')
              + '　孕酮 ' + (num(lb.prog) || '—');
      tipEl.textContent = txt;
      tipEl.style.left = clamp(hx, 80, W - 80) + 'px';
      tipEl.style.top = (T - 2) + 'px';
      tipEl.classList.add('on');
    }
  }else if(tipEl){
    tipEl.classList.remove('on');
  }

  /* 保存映射，供交互使用 */
  cv._labs = labs;
  cv._xOf = xOf;
  cv._W = W;
}

/** 坐标轴数字：1200 -> 1.2k，100000 -> 100k */
function fmtAxis(v){
  if(v >= 1000000) return (v / 1000000) + 'M';
  if(v >= 1000) return (v / 1000) + 'k';
  return String(v);
}

/* ---------------- 体重折线图 ---------------- */
function drawWeightChart(hlIndex){
  var cv = $('#weightChart');
  if(!cv) return;

  var box = $('#wChartBox');
  var tipEl = $('#wChartTip');

  var ws = state.weights
    .filter(function(w){ return w.date && num(w.kg) > 0; })
    .sort(function(a, b){ return String(a.date).localeCompare(String(b.date)); });
  if(!ws.length) return;

  var W = Math.max(280, box.clientWidth || 320);
  var H = 224;
  var dpr = Math.min(window.devicePixelRatio || 1, 2);

  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  cv.style.width = W + 'px';
  cv.style.height = H + 'px';

  var ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  var L = 46, R = 18, T = 18, B = 28;
  var plotW = W - L - R;
  var plotH = H - T - B;

  var t0 = d2n(ws[0].date);
  var t1 = d2n(ws[ws.length - 1].date);
  var single = (t1 === t0);
  var span = single ? DAY : (t1 - t0);
  function xOf(t){
    return single ? L + plotW / 2 : L + (t - t0) / span * plotW;
  }

  var pre = num(state.profile.preWeight);
  var useBand = !!bmiOf() && !!state.profile.lmp && !single;

  /* 推荐增重区间：沿时间轴采样 */
  var band = [];
  if(useBand){
    for(var s = 0; s <= 24; s++){
      var tt = t0 + (t1 - t0) * s / 24;
      var gg = gestAge(n2d(tt));
      if(!gg) continue;
      var rc = recommendGain(gg.w + gg.d / 7);
      if(!rc) continue;
      band.push({ x: xOf(tt), lo: pre + rc.lo, hi: pre + rc.hi });
    }
  }

  /* Y 轴范围：包含所有体重点、孕前体重与推荐带 */
  var vals = ws.map(function(w){ return num(w.kg); });
  if(pre) vals.push(pre);
  band.forEach(function(p){ vals.push(p.lo); vals.push(p.hi); });

  var vMin = Math.min.apply(null, vals);
  var vMax = Math.max.apply(null, vals);
  var pad = Math.max(1, (vMax - vMin) * 0.18);
  vMin = Math.floor(vMin - pad);
  vMax = Math.ceil(vMax + pad);
  if(vMax - vMin < 4) vMax = vMin + 4;

  function yOf(v){
    return T + (1 - (v - vMin) / (vMax - vMin)) * plotH;
  }

  /* 网格 + 左侧刻度 */
  ctx.font = '10px -apple-system, "PingFang SC", sans-serif';
  ctx.textBaseline = 'middle';
  var needDecimal = (vMax - vMin) <= 8;

  for(var i = 0; i <= 4; i++){
    var v = vMin + (vMax - vMin) * i / 4;
    var y = yOf(v);
    ctx.beginPath();
    ctx.strokeStyle = '#f2eaeb';
    ctx.lineWidth = 1;
    ctx.moveTo(L, y + 0.5);
    ctx.lineTo(L + plotW, y + 0.5);
    ctx.stroke();

    ctx.fillStyle = '#b7adb5';
    ctx.textAlign = 'right';
    ctx.fillText(needDecimal ? v.toFixed(1) : String(Math.round(v)), L - 8, y);
  }

  /* 推荐区间填充带 */
  if(band.length >= 2){
    ctx.beginPath();
    ctx.moveTo(band[0].x, yOf(band[0].hi));
    band.forEach(function(p){ ctx.lineTo(p.x, yOf(p.hi)); });
    for(var j = band.length - 1; j >= 0; j--){ ctx.lineTo(band[j].x, yOf(band[j].lo)); }
    ctx.closePath();
    ctx.fillStyle = 'rgba(158,205,184,.20)';
    ctx.fill();

    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(126,178,155,.7)';
    ctx.lineWidth = 1;
    ['hi', 'lo'].forEach(function(key){
      ctx.beginPath();
      band.forEach(function(p, k){
        var yy = yOf(p[key]);
        if(k === 0) ctx.moveTo(p.x, yy); else ctx.lineTo(p.x, yy);
      });
      ctx.stroke();
    });
    ctx.restore();
  }

  /* 孕前体重参考线 */
  if(pre){
    ctx.save();
    ctx.setLineDash([2, 4]);
    ctx.strokeStyle = '#d3c9ce';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(L, yOf(pre));
    ctx.lineTo(L + plotW, yOf(pre));
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#b0a6ad';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('孕前 ' + pre + 'kg', L + plotW - 3, yOf(pre) - 4);
    ctx.textBaseline = 'middle';
  }

  /* 折线与面积 */
  var pts = ws.map(function(w){
    return { x: xOf(d2n(w.date)), y: yOf(num(w.kg)), v: num(w.kg) };
  });

  if(pts.length >= 2){
    ctx.beginPath();
    ctx.moveTo(pts[0].x, T + plotH);
    pts.forEach(function(p){ ctx.lineTo(p.x, p.y); });
    ctx.lineTo(pts[pts.length - 1].x, T + plotH);
    ctx.closePath();
    var grad = ctx.createLinearGradient(0, T, 0, T + plotH);
    grad.addColorStop(0, 'rgba(232,137,155,.18)');
    grad.addColorStop(1, 'rgba(232,137,155,0)');
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    ctx.strokeStyle = '#e8899b';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    pts.forEach(function(p, k){
      if(k === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
  }

  pts.forEach(function(p){
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#e8899b';
    ctx.stroke();
  });

  /* X 轴日期标签 */
  ctx.fillStyle = '#b7adb5';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  var n = ws.length;
  var idxs = n === 1 ? [0]
           : n === 2 ? [0, 1]
           : n === 3 ? [0, 1, 2]
           : [0, Math.round((n - 1) / 3), Math.round((n - 1) * 2 / 3), n - 1];

  var used = {};
  idxs.forEach(function(k){
    var x = xOf(d2n(ws[k].date));
    if(used[Math.round(x)]) return;
    used[Math.round(x)] = 1;
    ctx.fillText(fmtCN(ws[k].date), clamp(x, L + 14, L + plotW - 14), T + plotH + 9);
  });

  /* 高亮 */
  if(typeof hlIndex === 'number' && hlIndex >= 0 && hlIndex < ws.length){
    var cw = ws[hlIndex];
    var hx = xOf(d2n(cw.date));
    var hy = yOf(num(cw.kg));

    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = 'rgba(120,110,120,.35)';
    ctx.lineWidth = 1;
    ctx.moveTo(hx, T);
    ctx.lineTo(hx, T + plotH);
    ctx.stroke();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(hx, hy, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = '#e8899b';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#fff';
    ctx.stroke();

    if(tipEl){
      var partsTxt = [fmtCN(cw.date), num(cw.kg) + 'kg'];
      if(pre){
        var dGain = num(cw.kg) - pre;
        partsTxt.push('较孕前 ' + (dGain >= 0 ? '+' : '') + dGain.toFixed(1));
      }
      var cg = gestAge(cw.date);
      var crec = cg ? recommendGain(cg.w + cg.d / 7) : null;
      if(crec) partsTxt.push('推荐至 ' + crec.hi.toFixed(1));

      tipEl.textContent = partsTxt.join('　');
      tipEl.style.left = clamp(hx, 84, W - 84) + 'px';
      tipEl.style.top = (T - 2) + 'px';
      tipEl.classList.add('on');
    }
  }else if(tipEl){
    tipEl.classList.remove('on');
  }

  cv._ws = ws;
  cv._xOf = xOf;
  cv._W = W;
}

/* ---------------- 关键指标跨次趋势（单指标折线 + 参考区间色带） ---------------- */
/**
 * 画某一关键指标的历次值。
 * 只呈现记录值与参考区间，不写「偏高 / 偏低」这类结论文字。
 */
function drawKeyChart(){
  var cv = $('#keyChart');
  if(!cv) return;

  var box = $('#kChartBox');
  var m = keyMetricOf(keyMetricK);
  var pts = keyMetricPoints(m);
  var ref = refRangeOf(m.name);
  if(!pts.length) return;   /* 无数据时由视图层给空态，不画空图 */

  var W = Math.max(280, (box && box.clientWidth) || 320);
  var H = 208;
  var dpr = Math.min(window.devicePixelRatio || 1, 2);

  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  cv.style.width = W + 'px';
  cv.style.height = H + 'px';

  var ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  var L = 46, R = 16, T = 22, B = 28;
  var plotW = W - L - R;
  var plotH = H - T - B;

  /* X 轴：按日期映射，只有一个点时居中 */
  var t0 = d2n(pts[0].date);
  var t1 = d2n(pts[pts.length - 1].date);
  var single = (t1 === t0);
  function xOf(t){
    return single ? L + plotW / 2 : L + (t - t0) / (t1 - t0) * plotW;
  }

  /* Y 轴范围：把参考区间上下限一起算进去，色带才不会被裁掉 */
  var vals = pts.map(function(p){ return p.v; });
  if(ref && ref.low !== null) vals.push(ref.low);
  if(ref && ref.high !== null) vals.push(ref.high);
  var vMin = Math.min.apply(null, vals);
  var vMax = Math.max.apply(null, vals);
  var pad = vMax - vMin;
  if(pad <= 0) pad = Math.abs(vMax) * 0.3 || 1;
  vMin -= pad * 0.18;
  vMax += pad * 0.18;
  function yOf(v){ return T + (1 - (v - vMin) / (vMax - vMin)) * plotH; }

  /* 网格 + 左轴刻度 */
  ctx.font = '10px -apple-system, "PingFang SC", sans-serif';
  ctx.textBaseline = 'middle';
  var step = (vMax - vMin) / 4;
  var dec = step < 5 ? 1 : 0;

  for(var i = 0; i <= 4; i++){
    var gv = vMin + step * i;
    var gy = yOf(gv);
    ctx.beginPath();
    ctx.strokeStyle = '#f2eaeb';
    ctx.lineWidth = 1;
    ctx.moveTo(L, gy + 0.5);
    ctx.lineTo(L + plotW, gy + 0.5);
    ctx.stroke();

    ctx.fillStyle = '#b7adb5';
    ctx.textAlign = 'right';
    ctx.fillText(dec ? gv.toFixed(1) : String(Math.round(gv)), L - 8, gy);
  }

  /* 参考区间色带：上下限都有才填色，单边区间只画虚线 */
  if(ref){
    if(ref.low !== null && ref.high !== null){
      var yh = yOf(ref.high), yl = yOf(ref.low);
      ctx.fillStyle = 'rgba(158,205,184,.20)';
      ctx.fillRect(L, yh, plotW, yl - yh);
      /* 带够高才在带内标区间文字，避免压住折线 */
      if(yl - yh >= 18){
        ctx.fillStyle = 'rgba(126,178,155,.9)';
        ctx.textAlign = 'right';
        ctx.fillText(refRangeText(ref), L + plotW - 4, (yh + yl) / 2);
      }
    }
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(126,178,155,.7)';
    ctx.lineWidth = 1;
    [ref.high, ref.low].forEach(function(b){
      if(b === null) return;
      var y = yOf(b);
      ctx.beginPath();
      ctx.moveTo(L, y + 0.5);
      ctx.lineTo(L + plotW, y + 0.5);
      ctx.stroke();
    });
    ctx.restore();
  }

  /* 折线 */
  var xy = pts.map(function(p){
    return { x: xOf(d2n(p.date)), y: yOf(p.v), v: p.v };
  });

  if(xy.length >= 2){
    ctx.beginPath();
    ctx.strokeStyle = '#6b73c9';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    xy.forEach(function(p, k){
      if(k === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
  }

  /* 数据点 + 数值 */
  xy.forEach(function(p){
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#6b73c9';
    ctx.stroke();

    ctx.fillStyle = '#5b639f';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(String(Math.round(p.v * 100) / 100), clamp(p.x, L + 12, L + plotW - 12), p.y - 7);
    ctx.textBaseline = 'middle';
  });

  /* X 轴日期（最多 4 个） */
  ctx.fillStyle = '#b7adb5';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  var n = pts.length;
  var idxs = n === 1 ? [0]
           : n === 2 ? [0, 1]
           : n === 3 ? [0, 1, 2]
           : [0, Math.round((n - 1) / 3), Math.round((n - 1) * 2 / 3), n - 1];

  var used = {};
  idxs.forEach(function(k){
    var x = xOf(d2n(pts[k].date));
    if(used[Math.round(x)]) return;
    used[Math.round(x)] = 1;
    ctx.fillText(fmtCN(pts[k].date), clamp(x, L + 14, L + plotW - 14), T + plotH + 9);
  });
}

/* 体重图交互 */
function bindWeightChartEvents(){
  var cv = $('#weightChart');
  if(!cv) return;

  function pick(clientX){
    var r = cv.getBoundingClientRect();
    var mx = clientX - r.left;
    var ws = cv._ws || [];
    if(!ws.length) return;
    var best = 0, bestD = Infinity;
    for(var i = 0; i < ws.length; i++){
      var x = cv._xOf(d2n(ws[i].date));
      var dd = Math.abs(x - mx);
      if(dd < bestD){ bestD = dd; best = i; }
    }
    drawWeightChart(best);
  }

  cv.addEventListener('mousemove', function(e){ pick(e.clientX); });
  cv.addEventListener('mouseleave', function(){ drawWeightChart(); });
  cv.addEventListener('touchstart', function(e){
    if(e.touches[0]) pick(e.touches[0].clientX);
  }, { passive: true });
  cv.addEventListener('touchmove', function(e){
    if(e.touches[0]) pick(e.touches[0].clientX);
  }, { passive: true });
  cv.addEventListener('touchend', function(){
    setTimeout(function(){ drawWeightChart(); }, 1600);
  });
}

/* 图表交互 */
function bindChartEvents(){
  var cv = $('#labChart');
  if(!cv) return;

  function pick(clientX){
    var r = cv.getBoundingClientRect();
    var mx = clientX - r.left;
    var labs = cv._labs || [];
    if(!labs.length) return;
    var best = 0, bestD = Infinity;
    for(var i = 0; i < labs.length; i++){
      var x = cv._xOf(d2n(labs[i].date));
      var d = Math.abs(x - mx);
      if(d < bestD){ bestD = d; best = i; }
    }
    chartHl = best;
    drawLabChart(best);
  }

  cv.addEventListener('mousemove', function(e){ pick(e.clientX); });
  cv.addEventListener('mouseleave', function(){ chartHl = null; drawLabChart(); });
  cv.addEventListener('touchstart', function(e){
    if(e.touches[0]) pick(e.touches[0].clientX);
  }, { passive: true });
  cv.addEventListener('touchmove', function(e){
    if(e.touches[0]) pick(e.touches[0].clientX);
  }, { passive: true });
  cv.addEventListener('touchend', function(){
    setTimeout(function(){ chartHl = null; drawLabChart(); }, 1600);
  });
}

window.addEventListener('resize', function(){
  if(currentTab === 'metrics' && metricPane === 'lab') drawLabChart(chartHl);
  else if(currentTab === 'metrics' && metricPane === 'weight') drawWeightChart();
  else if(currentTab === 'metrics' && metricPane === 'feeling') drawFeelTrend();
  else if(currentTab === 'metrics' && metricPane === 'key') drawKeyChart();
});

/* ==================================================================
   7.6 身体感受：近 30 天迷你趋势（五项各一条线，1–5 分）
   ================================================================== */
/**
 * 画近 30 天五项评分折线。
 * 某天没有给某一项打分就断线，不用 0 或插值补点，避免造出不存在的走势。
 * 只呈现记录，不作任何判断。
 */
function drawFeelTrend(){
  var cv = $('#feelTrend');
  if(!cv) return;
  var box = cv.parentNode;
  var W = Math.max(240, box.clientWidth || 300);
  var H = 108;
  var dpr = Math.min(window.devicePixelRatio || 1, 2);

  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  cv.style.width = W + 'px';
  cv.style.height = H + 'px';

  var ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  var DAYS = 30;
  var t1 = d2n(todayStr());
  var t0 = t1 - (DAYS - 1) * DAY;
  var L = 20, R = 10, T = 10, B = 18;
  var plotW = W - L - R;
  var plotH = H - T - B;

  function xOf(n){ return L + (n - t0) / ((DAYS - 1) * DAY) * plotW; }
  function yOf(v){ return T + (1 - (v - 1) / 4) * plotH; }   /* 1 分在底、5 分在顶 */

  /* 按日归档：一天一条的规则由表单保证，这里再兜底取日期匹配的那条 */
  var byDay = {};
  feelingRecords().forEach(function(rec){
    var n = d2n(rec.date);
    if(n < t0 || n > t1) return;
    byDay[n] = feelingPayload(rec);
  });

  /* 网格：1 / 3 / 5 三条横线 + 左侧刻度 */
  ctx.strokeStyle = '#f2ebed';
  ctx.lineWidth = 1;
  [1, 3, 5].forEach(function(v){
    var y = yOf(v);
    ctx.beginPath();
    ctx.moveTo(L, y);
    ctx.lineTo(W - R, y);
    ctx.stroke();
  });
  ctx.fillStyle = '#b3a8b2';
  ctx.font = '10px -apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('5', 8, yOf(5));
  ctx.fillText('3', 8, yOf(3));
  ctx.fillText('1', 8, yOf(1));

  /* 五项折线：相邻两天都有分才连线 */
  FEEL_FIELDS.forEach(function(f){
    var color = FEEL_COLORS[f.k] || '#e8899b';
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    var prev = null;
    for(var i = 0; i < DAYS; i++){
      var n = t0 + i * DAY;
      var p = byDay[n];
      var v = p ? parseInt(p[f.k], 10) : 0;
      if(!(v >= 1 && v <= 5)){ prev = null; continue; }
      var x = xOf(n), y = yOf(v);
      if(prev){
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, Math.PI * 2);
      ctx.fill();
      prev = { x: x, y: y };
    }
  });

  /* 底部日期标签：30 天前 —— 今天 */
  ctx.fillStyle = '#b3a8b2';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillText('30 天前', 2, H - 4);
  ctx.textAlign = 'right';
  ctx.fillText('今天', W - 2, H - 4);
}

/* ==================================================================
   8. 弹层
   ================================================================== */
var sheetSubmit = null;
var confirmCb = null;
var confirmCancelCb = null;

/* ---------------- 补剂打卡（日常清单，按天勾选） ---------------- */
var supHistoryOpen = false;   /* 「查看更早记录」展开状态，关弹层后重置 */
var supHistMonth = '';        /* 更早记录当前查看的月份（YYYY-MM），关弹层后回到本月 */
/**
 * 取某天已勾选的补剂 id 列表。
 * @param {string} dateStr 'YYYY-MM-DD'
 * @returns {Array<string>} 没有记录时返回空数组
 */
function supIdsOf(dateStr){
  var days = state.supplements.days || {};
  var list = days[dateStr];
  return Array.isArray(list) ? list : [];
}

/**
 * 连续打卡天数。
 * 今天还没勾选时从昨天开始数——白天没打卡不算断，避免早上就看到「连续 0 天」。
 * @returns {number} 连续天数
 */
function supStreak(){
  var d = todayStr();
  if(!supIdsOf(d).length) d = n2d(d2n(d) - DAY);
  var n = 0;
  while(supIdsOf(d).length){
    n++;
    d = n2d(d2n(d) - DAY);
  }
  return n;
}

/** 近 7 天打卡圆点（含今天），填充表示当天有勾选 */
function supWeekHtml(){
  var html = '';
  for(var i = 6; i >= 0; i--){
    var d = n2d(d2n(todayStr()) - i * DAY);
    var on = supIdsOf(d).length > 0;
    var p = d.split('-');
    html += '<div class="sup-day' + (on ? ' on' : '') + (i === 0 ? ' today' : '') + '">'
         +   '<i>' + (on ? '✓' : '') + '</i>' + (+p[1]) + '/' + (+p[2])
         + '</div>';
  }
  return html;
}

/** 历史补剂月历：日期格沿用近 7 天的圆点样式，已打卡的圆点填色打勾
 * @returns {string} 月历 HTML（含星期表头） */
function supCalendarHtml(){
  var ym = supHistMonth || todayStr().slice(0, 7);
  var p = ym.split('-');
  var y = +p[0], m = +p[1];
  var dim = daysInMonth(y, m);
  var first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  var cells = Math.ceil((first + dim) / 7) * 7;
  if(cells < 35) cells = 35;
  var wd = ['日','一','二','三','四','五','六'];
  var today = todayStr();

  var html = '<div class="sup-cal">';
  wd.forEach(function(w){ html += '<span class="wd">' + w + '</span>'; });
  for(var i = 0; i < cells; i++){
    var day = i - first + 1;
    if(day < 1 || day > dim){ html += '<span class="cd blank"></span>'; continue; }
    var ds = ym + '-' + (day < 10 ? '0' + day : String(day));
    var on = supIdsOf(ds).length > 0;
    html += '<div class="cd' + (on ? ' on' : '') + (ds === today ? ' today' : '') + '"'
         +   (on ? ' data-day="' + ds + '"' : '')
         +   '><i>' + (on ? '✓' : '') + '</i>' + day + '</div>';
  }
  html += '</div>';
  return html;
}

/** 长按已打卡日期：二级弹层显示当天吃了哪些补剂
 * @param {string} day 'YYYY-MM-DD'，未打卡的日期不会调用 */
function openSupDayDetail(day){
  var ids = supIdsOf(day);
  if(!ids.length) return;
  var nameOf = {};
  (state.supplements.items || []).forEach(function(it){ nameOf[it.id] = it.name; });
  var rows = ids.map(function(id){
    return '<div class="item sup-item">'
      +   '<span class="dot mint"></span>'
      +   '<div class="item-main"><div class="item-title"><b>' + esc(nameOf[id] || '已删除补剂') + '</b></div></div>'
      + '</div>';
  }).join('');
  var p = day.split('-');
  setPick('<div class="card" style="margin:0"><div class="list">' + rows + '</div></div>'
        + '<p class="hint" style="margin-top:10px">当天共打卡 ' + ids.length + ' 项，仅记录，不涉及剂量。</p>',
    '<button class="btn btn-ghost btn-block" data-act="close-pick-sheet">关闭</button>');
  showPick((+p[1]) + ' 月 ' + (+p[2]) + ' 日打卡');
  $('#pickBody').scrollTop = 0;
}

/** 历史打卡月历：按月查看，支持切换月份
 * @returns {string} 历史卡片 HTML（月份导航 + 月历） */
function supHistoryHtml(){
  var days = state.supplements.days || {};
  var thisMonth = todayStr().slice(0, 7);
  if(!supHistMonth) supHistMonth = thisMonth;
  var p = supHistMonth.split('-');

  var count = Object.keys(days).filter(function(d){
    return d.slice(0, 7) === supHistMonth && Array.isArray(days[d]) && days[d].length;
  }).length;

  var atCurrent = supHistMonth >= thisMonth;
  var nav = '<div class="sup-hist-nav">'
    +   '<button class="icon-btn" data-act="sup-hist-prev" aria-label="上个月">‹</button>'
    +   '<span>' + (+p[0]) + ' 年 ' + (+p[1]) + ' 月</span>'
    +   (atCurrent
          ? '<button class="icon-btn" disabled aria-label="下个月">›</button>'
          : '<button class="icon-btn" data-act="sup-hist-next" aria-label="下个月">›</button>')
    + '</div>';

  return '<div class="card" style="margin:0 0 12px">'
    + '<div class="sup-hist-head"><b>更早记录</b><span>共 ' + count + ' 天</span></div>'
    + nav + supCalendarHtml() + '</div>';
}

/** 月份增减：'YYYY-MM' 前后移动 delta 个月
 * @param {string} ym 起始月份
 * @param {number} delta 月数（负数向前）
 * @returns {string} 目标月份 'YYYY-MM' */
function supShiftMonth(ym, delta){
  var p = ym.split('-');
  var n = (+p[1]) - 1 + delta;
  var y = +p[0] + Math.floor(n / 12);
  var m = ((n % 12) + 12) % 12 + 1;
  return y + '-' + (m < 10 ? '0' + m : String(m));
}

/** 补剂弹层内容：今日进度 + 近 7 天 + 清单勾选 + 新增入口 */
function supBodyHtml(){
  var items = state.supplements.items || [];
  var ids = supIdsOf(todayStr());
  var hit = items.filter(function(it){ return ids.indexOf(it.id) >= 0; }).length;
  var total = items.length;
  var pct = total ? Math.round(hit / total * 100) : 0;

  var html = '<div class="card" style="margin:0 0 12px">'
    + '<div style="display:flex;align-items:baseline;justify-content:space-between;margin-bottom:8px">'
    +   '<b style="font-size:14px">今日 ' + hit + ' / ' + total + '</b>'
    +   '<span style="font-size:13px;color:var(--mint)">连续 ' + supStreak() + ' 天</span>'
    + '</div>'
    + '<div class="hero-bar" style="background:var(--mint-soft)"><i style="width:' + pct + '%;background:var(--mint)"></i></div>'
    + '<div class="sup-week">' + supWeekHtml() + '</div>'
    + '<div class="sup-hist-toggle">'
    +   '<button class="btn btn-ghost btn-mini" data-act="sup-history">'
    +     (supHistoryOpen ? '收起更早记录' : '查看更早记录 ›')
    +   '</button>'
    + '</div>'
    + '</div>';

  /* 7 天以前的打卡明细：展开后才渲染，避免默认把弹层撑长 */
  if(supHistoryOpen) html += supHistoryHtml();

  if(!total){
    html += '<div class="card"><div class="empty"><div class="ico">◌</div>'
      + '<p>还没有补剂<br>在下面输入名称，添加第一种</p></div></div>';
  }else{
    html += '<div class="card" style="padding-top:4px;padding-bottom:4px"><div class="list">';
    items.forEach(function(it){
      var on = ids.indexOf(it.id) >= 0;
      html += '<div class="item sup-item" data-act="sup-toggle" data-id="' + esc(it.id) + '" style="cursor:pointer">'
        +   '<span class="dot ' + (on ? 'mint' : 'gray') + '" style="margin-top:5px"></span>'
        +   '<div class="item-main"><div class="item-title"><b style="'
        +     (on ? 'color:var(--ink3);text-decoration:line-through' : '') + '">' + esc(it.name) + '</b></div></div>'
        +   '<div class="item-ops">'
        +     '<span class="ck' + (on ? ' on' : '') + '" aria-hidden="true"></span>'
        +     '<button class="icon-btn" data-act="sup-del" data-id="' + esc(it.id) + '" title="删除">删</button>'
        +   '</div>'
        + '</div>';
    });
    html += '</div></div>';
  }

  html += '<div class="sup-add">'
    +   '<input class="input" id="supName" maxlength="12" placeholder="添加补剂，如 维生素D">'
    +   '<button class="btn btn-ghost btn-mini" data-act="sup-add">添加</button>'
    + '</div>'
    + '<p class="hint">只记录今天有没有吃，不涉及剂量与用药建议；补什么、补多少请按医生嘱咐。</p>';
  return html;
}

/** 打开补剂打卡弹层 */
function openSupplementSheet(){
  supHistoryOpen = false;
  supHistMonth = todayStr().slice(0, 7);
  openSheet('补剂打卡', supBodyHtml(),
    '<button class="btn btn-primary btn-block" data-act="close-sheet">完成</button>');
}

/** 局部刷新弹层内容：勾选 / 新增后不关弹层，并保留滚动位置 */
function refreshSupplementSheet(){
  var body = $('#sheetBody');
  if(!body) return;
  var sc = body.scrollTop;
  body.innerHTML = supBodyHtml();
  body.scrollTop = sc;
}

/**
 * 快速记录面板：从底部加号打开，汇总日常与孕晚期常用入口。
 * 尚未实现的项先提示开发中，功能上线后把 v 值接到对应表单即可。
 */
function openQuickSheet(){
  var items = [
    { v:'lab',         label:'血值',    sub:'HCG · 孕酮',        color:'var(--mint)' },
    { v:'weight',      label:'体重',    sub:'今日体重',          color:'#c98a4b' },
    { v:'exam',        label:'产检',    sub:'报告与指标',        color:'var(--brand)' },
    { v:'feeling',     label:'身体感受', sub:'恶心 · 睡眠 · 情绪', color:'#8b8fd6' },
    { v:'supplement',  label:'补剂',    sub:'叶酸 · 铁 · 钙',    color:'#c98a4b' },
    { v:'bag',         label:'备产包',  sub:'入院清单',          color:'#7d9fc7' }
  ];
  var body = '<div class="quick-grid">' + items.map(function(it){
    return '<button class="quick-item" data-act="quick-pick" data-v="' + it.v + '">'
      +  '<span class="dot" style="background:' + it.color + '"></span>'
      +  '<span class="qm"><b>' + it.label + '</b><small>' + it.sub + '</small></span>'
      +  '</button>';
  }).join('') + '</div>';
  openSheet('快速记录', body,
    '<button class="btn btn-ghost btn-block" data-act="close-sheet">取消</button>');
}

function openSheet(title, bodyHtml, footHtml){
  $('#sheetTitle').textContent = title;
  $('#sheetBody').innerHTML = bodyHtml;
  $('#sheetFoot').innerHTML = footHtml || '';
  $('#sheet').classList.add('on');
  $('#mask').classList.add('on');
  document.body.style.overflow = 'hidden';
  $('#sheetBody').scrollTop = 0;
}

function closeSheet(){
  var onCancel = confirmCancelCb;
  $('#sheet').classList.remove('on');
  $('#mask').classList.remove('on');
  document.body.style.overflow = '';
  sheetSubmit = null;
  confirmCb = null;
  confirmCancelCb = null;
  if(typeof onCancel === 'function') onCancel();
}

/* 统一二次确认：自定义弹层，不再使用系统 confirm/alert */
function confirmSheet(title, msgHtml, okText, onOk, danger, onCancel){
  confirmCb = onOk;
  confirmCancelCb = onCancel || null;
  openSheet(title,
    '<p class="placeholder-note" style="margin:2px 0 4px;line-height:1.75">' + msgHtml + '</p>',
    '<div style="display:flex;gap:10px">'
    + '<button class="btn btn-ghost" style="flex:1" data-act="close-sheet">取消</button>'
    + '<button class="btn ' + (danger ? 'btn-danger' : 'btn-primary') + '" style="flex:1" data-act="confirm-yes">' + (okText || '确定') + '</button>'
    + '</div>');
}

/* ==================================================================
   8.1 二级选择器（日期 / 地区），风格与主弹层统一
   ================================================================== */
var pickDateCb = null, pickDateY = 0, pickDateM = 0, pickDateD = 0, pickDateMode = 'day';
var pickRegionCb = null, pickProvince = '', pickCity = '', pickRegionPhase = 'province';
var pickExamCb = null;

function showPick(title){
  $('#pickTitle').textContent = title;
  $('#pickSheet').classList.add('on');
  /* 主弹层已经开着时，二级弹层不再叠一层深色遮罩，避免背景被压成近黑 */
  $('#pickMask').classList.toggle('clear', $('#sheet').classList.contains('on'));
  $('#pickMask').classList.add('on');
}
function setPick(html, footHtml){
  var sc = $('#pickBody').scrollTop;
  $('#pickBody').innerHTML = html;
  $('#pickFoot').innerHTML = footHtml || '';
  $('#pickBody').scrollTop = sc;
}
function closePickSheet(){
  $('#pickSheet').classList.remove('on');
  $('#pickMask').classList.remove('on');
  $('#pickMask').classList.remove('clear');
  pickDateCb = null; pickRegionCb = null; pickExamCb = null;
}
function daysInMonth(y, m){ return new Date(Date.UTC(y, m, 0)).getUTCDate(); }

/* ---- 日期（日历式，参考 Semi DatePicker 版式） ---- */
function openDatePicker(initial, onConfirm){
  pickDateCb = onConfirm;
  var base = (initial && !isNaN(d2n(initial))) ? initial : todayStr();
  var p = base.split('-');
  pickDateY = +p[0]; pickDateM = +p[1]; pickDateD = +p[2];
  pickDateMode = 'day';
  renderDatePicker();
  showPick('选择日期');
  $('#pickBody').scrollTop = 0;
}
function pickDateVal(){
  return pickDateY + '-' + String(pickDateM).padStart(2,'0') + '-' + String(pickDateD).padStart(2,'0');
}
function renderDatePicker(){
  var y = pickDateY, m = pickDateM, d = pickDateD;
  var dim = daysInMonth(y, m);
  if(d > dim){ d = dim; pickDateD = d; }

  var html = '';
  if(pickDateMode === 'month'){
    /* 年月面板：‹ 年 › + 12 个月 */
    html += '<div class="dp-head m3">'
      + '<button class="dp-nav" data-act="dp-prev" aria-label="上一年">‹</button>'
      + '<button class="dp-title" data-act="dp-toggle">' + y + ' 年<i>▼</i></button>'
      + '<button class="dp-nav" data-act="dp-next" aria-label="下一年">›</button>'
      + '</div>';
    html += '<div class="dp-months">';
    for(var mm = 1; mm <= 12; mm++){
      html += '<button class="dp-month' + (mm === m ? ' on' : '') + '" data-act="dp-month" data-v="' + mm + '">' + mm + ' 月</button>';
    }
    html += '</div>';
  }else{
    var wd = ['日','一','二','三','四','五','六'];
    var tn = d2n(todayStr());
    var selN = d2n(y + '-' + String(m).padStart(2,'0') + '-' + String(d).padStart(2,'0'));
    var first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    var cells = Math.ceil((first + dim) / 7) * 7;
    if(cells < 35) cells = 35;

    html += '<div class="dp-head">'
      + '<button class="dp-nav jump" data-act="dp-prev-year" aria-label="上一年">«</button>'
      + '<button class="dp-nav" data-act="dp-prev" aria-label="上个月">‹</button>'
      + '<button class="dp-title" data-act="dp-toggle">' + y + ' 年 ' + m + ' 月<i>▼</i></button>'
      + '<button class="dp-nav" data-act="dp-next" aria-label="下个月">›</button>'
      + '<button class="dp-nav jump" data-act="dp-next-year" aria-label="下一年">»</button>'
      + '</div>';

    html += '<div class="dp-week">';
    for(var w = 0; w < 7; w++){
      html += '<span>' + wd[w] + '</span>';
    }
    html += '</div>';

    html += '<div class="dp-grid">';
    for(var i = 0; i < cells; i++){
      var day = i - first + 1;
      if(day < 1 || day > dim){
        html += '<span class="dp-day blank"></span>';
        continue;
      }
      var n = d2n(y + '-' + String(m).padStart(2,'0') + '-' + String(day).padStart(2,'0'));
      var cls = 'dp-day';
      if(n === selN) cls += ' on';
      if(n === tn) cls += ' today';
      html += '<button class="' + cls + '" data-act="dp-day" data-v="' + day + '">' + day + '</button>';
    }
    html += '</div>';
  }

  var wk = ['周日','周一','周二','周三','周四','周五','周六'][new Date(d2n(pickDateVal())).getUTCDay()];
  html += '<div class="dp-preview">已选 <b>' + pickDateVal() + '</b> · ' + wk + '</div>';

  setPick('<div class="dp-wrap">' + html + '</div>',
    '<div class="dp-foot">'
    + '<button class="btn btn-ghost" data-act="dp-today">今天</button>'
    + '<button class="btn btn-primary" data-act="pick-date-ok">确定</button>'
    + '</div>');
}

/* ---- 地区 ---- */
/* 单字段「地区」：未选过省时先进省阶段；已选过则直接进城市阶段，可点「重新选省」回退 */
function openRegionPicker(province, city, onConfirm){
  pickRegionCb = onConfirm;
  pickProvince = province || '';
  pickCity = city || '';
  pickRegionPhase = pickProvince ? 'city' : 'province';
  renderRegionPicker();
  showPick('选择地区');
  $('#pickBody').scrollTop = 0;
}
function renderRegionPicker(){
  var html = '';
  if(pickRegionPhase === 'province'){
    html += '<div class="pick-sec">省 / 直辖市（共 ' + REGION_PROVINCES.length + ' 个）</div>';
    html += '<div class="pick-grid" style="grid-template-columns:repeat(3,1fr)">';
    REGION_PROVINCES.forEach(function(pv){
      html += '<button class="pick-chip' + (pv===pickProvince?' on':'') + '" data-act="pick-prov" data-v="' + esc(pv) + '" style="font-size:12.5px;padding:9px 2px">' + esc(pv) + '</button>';
    });
    html += '</div>';
    setPick(html, '');
  }else{
    var list = REGION_CITIES[pickProvince] || [];
    html += '<div style="display:flex;align-items:center;justify-content:space-between;margin:4px 0 6px">'
      + '<button class="btn btn-ghost btn-mini" data-act="pick-back">‹ 重新选省</button>'
      + '<span style="font-size:12.5px;color:var(--ink2)">' + esc(pickProvince) + '</span></div>';
    html += '<div class="pick-sec">城市（可不填）</div>';
    html += '<div class="pick-grid" style="grid-template-columns:repeat(3,1fr)">';
    list.forEach(function(c){
      html += '<button class="pick-chip' + (c===pickCity?' on':'') + '" data-act="pick-city-sel" data-v="' + esc(c) + '" style="font-size:12.5px;padding:9px 2px">' + esc(c) + '</button>';
    });
    html += '</div>';
    setPick(html, '<button class="btn btn-primary btn-block" data-act="pick-region-ok">确定</button>');
  }
}

/* ---- 检查项目（单选卡片列表，走二级弹层，保持与项目一致的 opt-card 风格） ---- */
function openExamTypePicker(currentKey, onPick){
  pickExamCb = onPick;
  renderExamTypePicker(currentKey);
  showPick('选择检查项目');
  $('#pickBody').scrollTop = 0;
}
function renderExamTypePicker(currentKey){
  var html = '<div class="pick-sec">共 ' + EXAM_TYPES.length + ' 类，括号内为建议孕周</div>'
    + '<div class="opt-list">';
  EXAM_TYPES.forEach(function(t){
    var on = t.key === currentKey;
    html += '<button class="opt-card' + (on ? ' primary' : '') + '" data-act="pick-etype-sel" data-v="' + esc(t.key) + '">'
      +   '<span class="dot' + (on ? '' : ' gray') + '"></span>'
      +   '<span class="opt-main">'
      +     '<b>' + esc(t.label) + '</b>'
      +     '<span class="opt-sub">建议孕周：' + esc(t.weeks) + '</span>'
      +   '</span>'
      +   (on ? '<span class="opt-go">✓</span>' : '')
      + '</button>';
  });
  html += '</div>';
  setPick(html, '<button class="btn btn-ghost btn-block" data-act="close-pick-sheet">取消</button>');
}

/* ==================================================================
   8.5 报告照片：拍照 / 选图 / 压缩 / 查看
   ================================================================== */
var tempImages = [];        // 表单编辑期间的照片数组
var IMG_MAX = 1400;         // 保存用长边上限（px）
var IMG_QUALITY = 0.78;     // 保存用 JPEG 质量
var IMG_TARGET_BYTES = 532480;  // 单张入库目标体积（520 KB），超出才二次压缩
var THUMB_MAX = 220;        // 缩略图长边
var SHOT_LIMIT = 12;        // 单条记录最多张数

/** dataURL 的近似字节数（base64 按 3/4 折算） */
function dataUrlBytes(url){
  if(!url) return 0;
  var comma = url.indexOf(',');
  return Math.round((url.length - comma - 1) * 0.75);
}

/** 按长边限制把图片绘到 canvas（白底，避免透明 PNG 变黑） */
function imageToCanvas(img, maxSide){
  var scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  var cv = document.createElement('canvas');
  cv.width  = Math.max(1, Math.round(img.width * scale));
  cv.height = Math.max(1, Math.round(img.height * scale));
  var ctx = cv.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.drawImage(img, 0, 0, cv.width, cv.height);
  return cv;
}

/** 读取并压缩一张图片 -> { data, thumb, w, h }
 *  首轮按 1400 / 0.78 保证报告文字清晰；超过 520 KB 时逐级收长边与质量，
 *  最多再压两轮，避免个别复杂照片把库撑大。 */
function compressImage(file){
  return new Promise(function(resolve, reject){
    if(!file || !/^image\//.test(file.type || '')){
      reject(new Error('not image'));
      return;
    }

    var reader = new FileReader();
    reader.onerror = function(){ reject(new Error('read fail')); };
    reader.onload = function(ev){
      var img = new Image();
      img.onerror = function(){ reject(new Error('decode fail')); };
      img.onload = function(){
        try{
          var big = imageToCanvas(img, IMG_MAX);
          var data = big.toDataURL('image/jpeg', IMG_QUALITY);
          var retry = [[1150, 0.72], [980, 0.68]];
          for(var i = 0; i < retry.length && dataUrlBytes(data) > IMG_TARGET_BYTES; i++){
            big = imageToCanvas(img, retry[i][0]);
            data = big.toDataURL('image/jpeg', retry[i][1]);
          }
          var small = imageToCanvas(img, THUMB_MAX);
          resolve({
            data: data,
            thumb: small.toDataURL('image/jpeg', 0.62),
            w: big.width,
            h: big.height
          });
        }catch(err){ reject(err); }
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });
}

/** 渲染表单里的照片格子 */
function renderShotList(){
  var box = $('#shotList');
  if(!box) return;

  var html = tempImages.map(function(im, i){
    return '<div class="shot">'
         +   '<img src="' + (im.thumb || im.data) + '" alt="检查报告">'
         +   '<button type="button" class="del" data-act="del-shot" data-idx="' + i + '">✕</button>'
         + '</div>';
  }).join('');

  if(tempImages.length < SHOT_LIMIT){
    html += '<div class="shot-add" data-act="pick-shot"><i>＋</i>添加</div>';
  }
  box.innerHTML = html;
}

/** 处理选择 / 拍摄的文件 */
function handleShotFiles(files){
  var arr = Array.prototype.slice.call(files || []);
  if(!arr.length) return;

  var room = SHOT_LIMIT - tempImages.length;
  if(room <= 0){ toast('单条记录最多 ' + SHOT_LIMIT + ' 张'); return; }
  if(arr.length > room){
    arr = arr.slice(0, room);
    toast('最多再添加 ' + room + ' 张');
  }

  toast('正在压缩图片…');

  Promise.all(arr.map(function(f){
    return compressImage(f).catch(function(){ return null; });
  })).then(function(list){
    var ok = list.filter(Boolean);
    if(!ok.length){
      toast('图片读取失败，可先截图或转成 JPG 再上传');
      return;
    }
    ok.forEach(function(im){ tempImages.push(persistImage(im)); });
    renderShotList();
    toast('已添加 ' + ok.length + ' 张');
  });
}

/* ---------- 全屏查看 ---------- */
var lbList = [], lbIdx = 0;

function openLightbox(images, idx){
  lbList = images || [];
  if(!lbList.length) return;
  lbIdx = clamp(idx || 0, 0, lbList.length - 1);
  showLightbox();
  $('#lightbox').classList.add('on');
  document.body.style.overflow = 'hidden';
}

function showLightbox(){
  var im = lbList[lbIdx];
  if(!im) return;
  $('#lbImg').src = imageFullData(im);
  $('#lbCount').textContent = (lbIdx + 1) + ' / ' + lbList.length;
  $('#lbPrev').disabled = (lbIdx === 0);
  $('#lbNext').disabled = (lbIdx === lbList.length - 1);
}

function closeLightbox(){
  $('#lightbox').classList.remove('on');
  /* 详情弹层还开着时，保持页面不滚动 */
  document.body.style.overflow = $('#sheet').classList.contains('on') ? 'hidden' : '';
}

/** 按 id 找产检记录 */
function findExam(id){
  for(var i = 0; i < state.exams.length; i++){
    if(state.exams[i].id === id) return state.exams[i];
  }
  return null;
}

/* ==================================================================
   9. 表单：孕期档案
   ================================================================== */
function openProfileForm(){
  var p = state.profile;
  var body = ''
    + '<div class="field"><label>昵称（选填）</label>'
    +   '<input class="input" id="fName" placeholder="怎么称呼你" value="' + esc(p.name) + '"></div>'
    + '<div class="field"><label class="req">末次月经第一天</label>'
    +   '<input class="input pick-field" id="fLmp" readonly placeholder="点击选择日期" value="' + esc(p.lmp) + '" data-act="pick-lmp"></div>'
    + '<div class="field"><label class="req">预产期</label>'
    +   '<input class="input pick-field" id="fEdd" readonly placeholder="点击选择日期" value="' + esc(getEdd()) + '" data-act="pick-edd"></div>'
    + '<p class="hint">两项会自动换算（预产期 = 末次月经 + 280 天）。若医生给过预产期，直接改上面那一项即可。</p>'
    + '<div class="grid2" style="margin-top:14px">'
    +   '<div class="field" style="margin:0"><label>身高（cm）</label>'
    +     '<input class="input" type="number" inputmode="decimal" id="fHeight" placeholder="160" value="' + esc(p.height) + '"></div>'
    +   '<div class="field" style="margin:0"><label>孕前体重（kg）</label>'
    +     '<input class="input" type="number" inputmode="decimal" id="fWeight" placeholder="52" value="' + esc(p.preWeight) + '"></div>'
    + '</div>'
    + '<div class="field" style="margin-top:14px"><label>地区</label>'
    +   '<input class="input pick-field" id="fRegion" readonly placeholder="点击选择地区" value="' + esc(regionText(p.province, p.city)) + '" data-act="pick-region"></div>'
    + '<p class="hint">地区用于「出生办理指南」按省 / 直辖市显示对应政策，仅河南已收录明细，其余地区显示通用建议。</p>'
    + '<input type="hidden" id="fProvince" value="' + esc(p.province || '') + '">'
    + '<input type="hidden" id="fCity" value="' + esc(p.city || '') + '">';

  openSheet('孕期档案', body,
    '<button class="btn btn-primary btn-block" data-act="save-profile">保存</button>');

  var lmpEl = $('#fLmp'), eddEl = $('#fEdd');
  var provinceEl = $('#fProvince'), cityEl = $('#fCity');

  sheetSubmit = function(){
    var lmp = lmpEl.value;
    var edd = eddEl.value;
    if(!lmp && !edd){ toast('请至少填写一项日期'); return false; }

    state.profile.name = $('#fName').value.trim();
    state.profile.lmp = lmp || n2d(d2n(edd) - 280 * DAY);
    state.profile.edd = edd || n2d(d2n(lmp) + 280 * DAY);
    state.profile.height = $('#fHeight').value;
    state.profile.preWeight = $('#fWeight').value;
    state.profile.province = provinceEl.value;
    state.profile.city = cityEl.value;

    saveState();
    render();
    toast('档案已保存');
    return true;
  };
}

/* ==================================================================
   9.5 表单：医院 / 医生信息卡
   ================================================================== */
/**
 * 医院信息卡表单：医院、医生、科室楼层、急诊电话、停车路线、备注。
 * 全部选填；电话只做格式粗校验，保存后由信息卡提供一键拨号。
 */
function openHospitalForm(){
  var h = state.hospitalCard || {};

  var body = ''
    + '<div class="field"><label>医院名称</label>'
    +   '<input class="input" id="hHospital" maxlength="30" placeholder="如：市妇幼保健院" value="' + esc(h.hospital) + '"></div>'
    + '<div class="grid2">'
    +   '<div class="field"><label>主治医生</label>'
    +     '<input class="input" id="hDoctor" maxlength="20" placeholder="如：李医生" value="' + esc(h.doctor) + '"></div>'
    +   '<div class="field"><label>科室 / 楼层</label>'
    +     '<input class="input" id="hDept" maxlength="20" placeholder="如：产科 3 楼" value="' + esc(h.dept) + '"></div>'
    + '</div>'
    + '<div class="field"><label>急诊 / 科室电话</label>'
    +   '<input class="input" type="tel" inputmode="tel" id="hPhone" maxlength="20" placeholder="如：0371-12345678" value="' + esc(h.phone) + '"></div>'
    + '<div class="field"><label>停车 / 路线备注</label>'
    +   '<input class="input" id="hParking" maxlength="40" placeholder="如：从东门进，车位在地下一层" value="' + esc(h.parking) + '"></div>'
    + '<div class="field"><label>其他备注</label>'
    +   '<textarea id="hNote" placeholder="如：建档在 2 号窗口，需带身份证">' + esc(h.note || '') + '</textarea></div>'
    + '<p class="hint">保存后可在「医院信息」里一键拨号；信息只存在本机，不会上传。</p>';

  openSheet('医院信息', body,
    '<button class="btn btn-primary btn-block" data-act="save-hospital">保存</button>');

  sheetSubmit = function(){
    var phone = $('#hPhone').value.trim();
    if(phone && !/^[0-9+\-\s()]{5,20}$/.test(phone)){
      toast('电话格式看起来不对，请检查');
      return false;
    }
    state.hospitalCard = {
      hospital: $('#hHospital').value.trim(),
      doctor:   $('#hDoctor').value.trim(),
      dept:     $('#hDept').value.trim(),
      phone:    phone,
      parking:  $('#hParking').value.trim(),
      note:     $('#hNote').value.trim()
    };
    saveState();
    render();
    toast('已保存');
    return true;
  };
}

/* ==================================================================
   9.6 表单：待产包自定义条目
   ================================================================== */
/** 待产包添加时的当前分类（弹层内交互用） */
var bagCat = 'doc';

/** 添加自定义待产包物品：名称 + 分类 */
function openBagForm(){
  bagCat = 'doc';
  var seg = '<div class="bag-seg">';
  BAG_CATS.forEach(function(c){
    seg += '<button type="button" data-act="bag-cat" data-v="' + c.k + '" class="' + (c.k === bagCat ? 'on' : '') + '">' + c.name + '</button>';
  });
  seg += '</div>';

  var body = ''
    + '<div class="field"><label class="req">物品名称</label>'
    +   '<input class="input" id="bagName" maxlength="20" placeholder="如：吸奶器"></div>'
    + '<div class="field"><label>放到哪个分类</label>' + seg + '</div>'
    + '<p class="hint">自定义条目会一起进备份；预设条目不可删除，没勾选也不影响使用。</p>';

  openSheet('添加待产包物品', body,
    '<button class="btn btn-primary btn-block" data-act="save-bag">添加</button>');

  sheetSubmit = function(){
    var name = $('#bagName').value.trim();
    if(!name){ toast('请输入物品名称'); return false; }
    var dup = false;
    BAG_CATS.forEach(function(c){
      bagListFor(c.k).forEach(function(it){ if(it.name === name) dup = true; });
    });
    if(dup){ toast('清单里已经有这一项了'); return false; }
    state.deliveryBag.custom.push({ id: 'bag-custom-' + uid(), name: name, cat: bagCat });
    saveState();
    render();
    toast('已添加');
    return true;
  };
}

/* ==================================================================
   9.7 身体感受（logs 流水，一天一条）
   ================================================================== */
/** 全部身体感受记录，按日期倒序 */
function feelingRecords(){
  return (state.logs || []).filter(function(x){ return x.kind === 'feeling'; })
    .sort(function(a, b){ return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
}

/** 取某天的身体感受记录，没有返回 null */
function feelingOf(dateStr){
  var arr = state.logs || [];
  for(var i = 0; i < arr.length; i++){
    if(arr[i].kind === 'feeling' && arr[i].date === dateStr) return arr[i];
  }
  return null;
}

/**
 * 把 payload 归一化成固定五项分值 + 备注。
 * 兼容 payload 为对象或 JSON 字符串两种形态（老库兜底）。
 * @param {Object} rec 流水记录
 * @returns {Object} {nausea, vomit, swelling, sleep, mood, note}
 */
function feelingPayload(rec){
  var p = (rec && rec.payload) || {};
  if(typeof p === 'string'){
    try{ p = JSON.parse(p); }catch(e){ p = {}; }
  }
  var out = {};
  FEEL_FIELDS.forEach(function(f){
    var v = parseInt(p[f.k], 10);
    out[f.k] = (v >= 1 && v <= 5) ? v : 0;
  });
  out.note = String(p.note || '');
  return out;
}

/** 把 'YYYY-MM-DD' 变成当天中午的 Date，避免时区把日期挪一天 */
function noonOf(dateStr){
  var p = String(dateStr).split('-');
  return new Date(+p[0], +p[1] - 1, +p[2], 12, 0, 0);
}

/**
 * 近 30 天迷你趋势卡片。
 * 窗口内一条记录都没有时只给空态，不画 0 值假线；有记录时给 canvas，实际绘制见 drawFeelTrend()。
 * @returns {string} 卡片 HTML
 */
function feelingTrendHtml(){
  var t1 = d2n(todayStr());
  var t0 = t1 - 29 * DAY;
  var hits = feelingRecords().filter(function(rec){
    var n = d2n(rec.date);
    return n >= t0 && n <= t1;
  });

  var head = '<div class="chart-head"><b style="font-size:13.5px">近 30 天趋势</b>'
           +   '<span style="font-size:11px;color:var(--ink3)">1–5 分</span></div>';

  if(!hits.length){
    return '<div class="card chart-card" style="margin-bottom:12px">' + head
         +   '<p class="placeholder-note" style="margin:6px 4px 2px">近 30 天还没有感受记录，打分后这里会出现趋势。</p>'
         + '</div>';
  }

  var lg = '';
  FEEL_FIELDS.forEach(function(f){
    lg += '<span class="lg"><i style="background:' + (FEEL_COLORS[f.k] || 'var(--brand)') + '"></i>' + f.label + '</span>';
  });

  return '<div class="card chart-card" style="margin-bottom:12px">' + head
       +   '<div class="chart-box"><canvas id="feelTrend"></canvas></div>'
       +   '<div class="chart-legend feel-lg">' + lg + '</div>'
       +   '<p class="placeholder-note" style="margin:2px 4px 0">只是记录，不作判断。'
       +     '恶心 / 呕吐 / 水肿 分数越高越重，睡眠 / 情绪 分数越高越好；线断开表示那天没打分。</p>'
       + '</div>';
}

/** 指标页第三分段：身体感受列表（含最近一次摘要） */
function viewFeelingPane(){
  var list = feelingRecords();
  var html = '<div class="sec-title"><h3>身体感受</h3>'
           +   '<button class="link" data-act="add-feeling">＋ 记录</button></div>';

  if(!list.length){
    return html
      + emptyCard({
          title: '还没有感受记录',
          desc: '恶心、呕吐、水肿、睡眠、情绪各打 1–5 分，一天一条',
          action: { label: '记录今天的感觉', act: 'add-feeling' }
        })
      + '<p class="placeholder-note">只记录自己的感受，不作任何判断；持续不适请咨询医生。</p>';
  }

  var last = feelingPayload(list[0]);
  var lastTags = '';
  FEEL_FIELDS.forEach(function(f){
    if(last[f.k]) lastTags += '<span class="feel-tag">' + f.label + ' ' + last[f.k] + '</span>';
  });
  html += '<div class="card" style="margin-bottom:12px">'
       +   '<div class="item-sub" style="margin:0 0 6px">最近一次 · ' + esc(fmtCN(list[0].date))
       +     ' · ' + esc(fmtWeek(gestAge(list[0].date))) + '</div>'
       +   '<div class="feel-tags" style="margin-top:0">' + (lastTags || '<span class="feel-tag">仅文字记录</span>') + '</div>'
       +   (last.note ? '<div class="item-note">' + esc(last.note) + '</div>' : '')
       + '</div>';

  /* 近 30 天迷你趋势：五项各一条线，只呈现记录 */
  html += feelingTrendHtml();

  html += '<div class="card"><div class="list">';
  list.slice(0, 30).forEach(function(rec){
    var p = feelingPayload(rec);
    var tags = '';
    FEEL_FIELDS.forEach(function(f){
      if(p[f.k]) tags += '<span class="feel-tag">' + f.label + ' ' + p[f.k] + '</span>';
    });
    html += '<div class="item" data-act="edit-feeling" data-date="' + esc(rec.date) + '" style="cursor:pointer">'
      +     '<div class="item-main">'
      +       '<div class="item-title"><b>' + esc(fmtCN(rec.date)) + '</b>'
      +         '<span class="badge mute">' + esc(fmtWeek(gestAge(rec.date))) + '</span></div>'
      +       (tags ? '<div class="feel-tags">' + tags + '</div>' : '')
      +       (p.note ? '<div class="item-note">' + esc(p.note) + '</div>' : '')
      +     '</div>'
      +     '<div class="item-ops"><span style="font-size:12px;color:var(--ink3)">›</span></div>'
      +   '</div>';
  });
  html += '</div></div>';
  if(list.length > 30) html += '<p class="placeholder-note">只显示最近 30 条。</p>';
  return html;
}

/**
 * 身体感受表单：日期 + 五项 1–5 分 + 一句话。
 * 同一天已有记录时进入编辑态（可删除），避免一天多条难以回看。
 * @param {string} [dateStr] 指定日期，默认今天
 */
function openFeelingForm(dateStr){
  var date = dateStr || todayStr();
  var exist = feelingOf(date);
  var p = exist ? feelingPayload(exist) : {};
  feelPick = {};
  FEEL_FIELDS.forEach(function(f){ feelPick[f.k] = p[f.k] || 0; });

  var body = '<div class="field"><label class="req">日期</label>'
    + '<input class="input pick-field" id="feelDate" readonly value="' + esc(date) + '" data-act="pick-date" data-target="feelDate"></div>';

  FEEL_FIELDS.forEach(function(f){
    var vals = '';
    for(var v = 1; v <= 5; v++){
      vals += '<button type="button" class="feel-v' + (feelPick[f.k] === v ? ' on' : '') + '"'
           +  ' data-act="feel-score" data-k="' + f.k + '" data-v="' + v + '">' + v + '</button>';
    }
    body += '<div class="feel-row" data-row="' + f.k + '">'
         +   '<label>' + f.label + '</label>'
         +   '<div class="feel-scale"><div class="feel-vals">' + vals + '</div>'
         +     '<div class="feel-ends"><span>' + f.low + '</span><span>' + f.high + '</span></div>'
         +   '</div>'
         + '</div>';
  });

  body += '<div class="field" style="margin-top:4px"><label>一句话备注</label>'
       +   '<textarea id="feelNote" maxlength="80" placeholder="如：早上吐了两次，下午补觉 2 小时">' + esc(p.note || '') + '</textarea></div>'
       + '<p class="hint">只用于自己回看趋势，不作判断。恶心 / 呕吐 / 水肿：5 = 最重；睡眠 / 情绪：5 = 最好。'
       +   '持续不适请咨询医生。再点一次已选分数可取消。</p>';

  var foot = exist
    ? '<div style="display:flex;gap:10px">'
      + '<button class="btn btn-ghost" style="flex:1" data-act="feel-del" data-id="' + esc(exist.id) + '">删除</button>'
      + '<button class="btn btn-primary" style="flex:1" data-act="save-feeling">保存修改</button>'
      + '</div>'
    : '<button class="btn btn-primary btn-block" data-act="save-feeling">保存记录</button>';

  openSheet(exist ? '编辑身体感受' : '记录身体感受', body, foot);

  sheetSubmit = function(){
    var d = $('#feelDate').value;
    if(!d){ toast('请选择日期'); return false; }
    var note = $('#feelNote').value.trim();
    var hasScore = false;
    FEEL_FIELDS.forEach(function(f){ if(feelPick[f.k]) hasScore = true; });
    if(!hasScore && !note){ toast('至少打一项分，或写一句备注'); return false; }

    var other = feelingOf(d);
    if(other && (!exist || other.id !== exist.id)){
      toast('这天已经有一条了，请在列表里点开编辑');
      return false;
    }

    var payload = { note: note };
    FEEL_FIELDS.forEach(function(f){ if(feelPick[f.k]) payload[f.k] = feelPick[f.k]; });

    if(exist){
      patchLog({
        id: exist.id, kind: 'feeling', date: d,
        minute: exist.minute || 0, payload: payload, created: exist.created || Date.now()
      });
    }else{
      if(!addLog('feeling', payload, noonOf(d))) return false;
    }

    render();
    toast(exist ? '已更新' : '已记录');
    return true;
  };
}

/* ==================================================================
   10. 表单：血值记录
   ================================================================== */
function openLabForm(lab, presetDate){
  var isEdit = !!lab;
  var d = lab ? lab : { date: presetDate || todayStr(), hcg:'', prog:'', note:'' };

  /* 新建时上次数值只进 placeholder 与提示，绝不预填——旧值被当成新值保存是这类功能最大的坑 */
  var last = isEdit ? null : lastLab();
  var hcgPh = (last && num(last.hcg)) ? '上次 ' + num(last.hcg) : '如 1240';
  var progPh = (last && num(last.prog)) ? '上次 ' + num(last.prog) : '如 28.6';
  var lastHint = last
    ? '<p class="hint" style="margin-top:0">上次记录：' + daysAgoText(last.date) + '（' + fmtCN(last.date) + '）'
      + (num(last.hcg) ? ' HCG ' + num(last.hcg) : '') + (num(last.prog) ? ' 孕酮 ' + num(last.prog) : '') + '。</p>'
    : '';
  var fillBtn = (last && (num(last.hcg) || num(last.prog)))
    ? '<button type="button" class="btn btn-ghost btn-mini" data-act="lab-fill-last" style="margin-bottom:12px">沿用上次数值</button>'
    : '';

  var body = ''
    + lastHint
    + '<div class="field"><label class="req">抽血日期</label>'
    +   '<input class="input pick-field" id="labDate" readonly placeholder="点击选择日期" value="' + esc(d.date) + '" data-act="pick-date" data-target="labDate"></div>'
    + fillBtn
    + '<div class="grid2">'
    +   '<div class="field"><label>HCG（mIU/mL）</label>'
    +     '<input class="input" type="number" inputmode="decimal" id="labHcg" placeholder="' + esc(hcgPh) + '" value="' + (num(d.hcg) ? num(d.hcg) : '') + '"></div>'
    +   '<div class="field"><label>孕酮（ng/mL）</label>'
    +     '<input class="input" type="number" inputmode="decimal" id="labProg" placeholder="' + esc(progPh) + '" value="' + (num(d.prog) ? num(d.prog) : '') + '"></div>'
    + '</div>'
    + '<div class="field"><label>备注</label>'
    +   '<textarea id="labNote" placeholder="如：市妇幼抽血，医生让 3 天后复查">' + esc(d.note || '') + '</textarea></div>'
    + '<p class="hint">两个数值至少填一个。HCG 只填数字，单位是 mIU/mL；孕酮单位若为 nmol/L，请 ÷3.18 换算成 ng/mL 再填。</p>';

  openSheet(isEdit ? '编辑血值记录' : '记录 HCG / 孕酮', body,
    '<button class="btn btn-primary btn-block" data-act="save-lab">' + (isEdit ? '保存修改' : '保存记录') + '</button>');

  sheetSubmit = function(){
    var date = $('#labDate').value;
    var hcg = $('#labHcg').value.trim();
    var prog = $('#labProg').value.trim();

    if(!date){ toast('请选择抽血日期'); return false; }
    if(!num(hcg) && !num(prog)){ toast('HCG 和孕酮至少要填一个'); return false; }

    if(isEdit){
      lab.date = date;
      lab.hcg = hcg;
      lab.prog = prog;
      lab.note = $('#labNote').value.trim();
    }else{
      state.labs.push({
        id: uid(),
        date: date,
        hcg: hcg,
        prog: prog,
        note: $('#labNote').value.trim(),
        created: Date.now()
      });
    }

    saveState();
    render();
    toast(isEdit ? '已更新' : '已记录');
    return true;
  };
}

/* ==================================================================
   10.5 表单：体重记录
   ================================================================== */

/**
 * 推荐增重提示的内层文案。
 * 参考日期取「本次要记录的那一天」，而不是最近一条体重记录的日期：
 * 旧实现用 weightStats().age（= 最新记录当天的孕周）配「按当前孕周」的措辞，
 * 最新记录是两三周前时，就会和首页的当前孕周对不上。
 * @param {string} dateStr 记录日期 YYYY-MM-DD；传空按今天算
 * @returns {string} 提示段落的内层 HTML（外层 <p class="hint" id="wHint"> 由表单提供）
 */
function weightGainHintHtml(dateStr){
  var day = dateStr || todayStr();
  var g = gestAge(day);
  var pre = num(state.profile.preWeight);
  var rec = g ? recommendGain(g.w + g.d / 7) : null;

  if(rec){
    return '按 ' + fmtCN(day) + '（' + esc(fmtWeek(g)) + '）的推荐，累计增重 '
         + rec.lo.toFixed(1) + '–' + rec.hi.toFixed(1) + ' kg'
         + (pre ? '；对应体重 ' + (pre + rec.lo).toFixed(1) + '–' + (pre + rec.hi).toFixed(1) + ' kg' : '')
         + '。';
  }
  return '建议每周固定时间称重（早晨空腹、排便后、穿相近衣物），曲线更有参考价值。'
       + '填写末次月经、身高与孕前体重后，可显示个性化增重推荐区间。';
}

function openWeightForm(w, presetDate){
  var isEdit = !!w;
  var d = w || { date: presetDate || todayStr(), kg:'', note:'' };

  /* 新建时上次体重只进 placeholder 与提示，不预填数值 */
  var last = isEdit ? null : lastWeight();
  var kgPh = last ? '上次 ' + num(last.kg) : '如 58.2';
  var lastHint = last
    ? '<p class="hint" style="margin-top:0">上次记录：' + daysAgoText(last.date) + '（' + fmtCN(last.date) + '）'
      + num(last.kg) + ' kg。</p>'
    : '';
  var fillBtn = last
    ? '<button type="button" class="btn btn-ghost btn-mini" data-act="weight-fill-last" style="margin-bottom:12px">沿用上次数值</button>'
    : '';

  var hint = '<p class="hint" id="wHint">' + weightGainHintHtml(d.date) + '</p>';

  var body = ''
    + lastHint
    + '<div class="field"><label class="req">记录日期</label>'
    +   '<input class="input pick-field" id="wDate" readonly placeholder="点击选择日期" value="' + esc(d.date) + '" data-act="pick-date" data-target="wDate"></div>'
    + fillBtn
    + '<div class="field"><label class="req">体重（kg）</label>'
    +   '<input class="input" type="number" inputmode="decimal" step="0.1" id="wKg" placeholder="' + esc(kgPh) + '" value="'
    +   (num(d.kg) ? num(d.kg) : '') + '"></div>'
    + '<div class="field"><label>备注</label>'
    +   '<textarea id="wNote" placeholder="如：早晨空腹称重 / 产检称的">' + esc(d.note || '') + '</textarea></div>'
    + hint;

  openSheet(isEdit ? '编辑体重记录' : '记录体重', body,
    '<button class="btn btn-primary btn-block" data-act="save-weight">'
    + (isEdit ? '保存修改' : '保存记录') + '</button>');

  sheetSubmit = function(){
    var date = $('#wDate').value;
    var kg = $('#wKg').value.trim();

    if(!date){ toast('请选择记录日期'); return false; }
    if(!num(kg) || num(kg) < 20 || num(kg) > 200){ toast('请输入合理的体重（20–200 kg）'); return false; }

    if(isEdit){
      w.date = date;
      w.kg = kg;
      w.note = $('#wNote').value.trim();
    }else{
      state.weights.push({
        id: uid(),
        date: date,
        kg: kg,
        note: $('#wNote').value.trim(),
        created: Date.now()
      });
    }

    saveState();
    render();
    toast(isEdit ? '已更新' : '已记录');
    return true;
  };
}

/* ==================================================================
   11. 表单：产检记录
   ================================================================== */
function itemRowHtml(it){
  it = it || { n:'', v:'', u:'' };
  return '<div class="item-row">'
       +   '<input class="input i-name" placeholder="项目" value="' + esc(it.n) + '">'
       +   '<input class="input i-val" placeholder="结果" value="' + esc(it.v) + '">'
       +   '<input class="input i-unit" placeholder="单位" value="' + esc(it.u) + '">'
       +   '<button type="button" class="icon-btn" data-act="del-item">✕</button>'
       + '</div>';
}

/**
 * 打开产检表单。
 * @param {Object} exam 编辑时传记录本体；新建传 null
 * @param {string} presetType 新建时的预置检查类型 key（从时间表点「＋」带入）
 * @param {string} presetDate 新建时的预置日期
 * @param {Object} copySource 「再记一条」时传入的原记录：复制类型 / 医院 / 费用类型 / 指标数值 / 备注，
 *   日期改今天，照片与下次复查不复制
 */
function openExamForm(exam, presetType, presetDate, copySource){
  var isEdit = !!exam;
  var type = isEdit ? exam.type : (copySource ? copySource.type : (presetType || 'us1'));
  var d = exam || (copySource
        ? { date: todayStr(), hospital: copySource.hospital, result: 'ok',
            fee: '', feeType: copySource.feeType, items: copySource.items, note: copySource.note }
        : { date: presetDate || todayStr(), hospital:'', result:'ok', items:[], note:'' });
  /* 下次复查单独存（state.followUps），编辑时按记录 id 取回 */
  var fu = isEdit ? followUpOf(exam.id) : null;

  /* 本次编辑的照片列表（编辑时载入原图；复制不带走照片） */
  tempImages = (isEdit && Array.isArray(d.images)) ? d.images.slice() : [];

  /* 新建时带出上次记录里的事实性字段：医院 / 费用类型 / 同类型指标项名与单位。
     数值一律不预填，避免旧值被当成新结果存进去 */
  var prefillNote = '';
  if(!isEdit && !copySource){
    var last = lastExam();
    if(last){
      d.hospital = last.hospital || '';
      d.feeType = last.feeType || '';
      var same = lastSameTypeExam(type);
      if(same && same.items && same.items.length){
        d.items = same.items;
        prefillNote = '已沿用 ' + fmtCN(same.date) + '「' + typeLabel(type) + '」的指标项，医院与费用类型取最近一次；数值请按本次报告填';
      }else if(d.hospital || d.feeType){
        prefillNote = '已带入最近一次的医院与费用类型';
      }
    }
  }

  /* 编辑 / 复制用已有指标；新建优先上次同类型的项目名与单位，没有再回落到模板 */
  var items = [];
  if(isEdit || copySource){
    items = (d.items || []).map(function(i){ return { n:i.n, v:i.v, u:i.u }; });
  }else{
    if(d.items && d.items.length){
      items = d.items.map(function(i){ return { n:i.n, v:'', u:i.u }; });
    }else{
      var tpl = findType(type);
      items = tpl.items.map(function(i){ return { n:i.n, v:'', u:i.u }; });
    }
  }

  var body = ''
    + (copySource
        ? '<p class="hint" style="margin-top:0">已复制 ' + fmtCN(copySource.date) + ' 的「' + esc(typeLabel(copySource.type))
          + '」，日期改为今天，照片与复查不复制，请核对数值。</p>'
        : '')
    + (prefillNote ? '<p class="hint" style="margin-top:0">' + esc(prefillNote) + '</p>' : '')
    + '<div class="field"><label class="req">检查日期</label>'
    +   '<input class="input pick-field" id="exDate" readonly placeholder="点击选择日期" value="' + esc(d.date) + '" data-act="pick-date" data-target="exDate"></div>'
    + '<div class="field"><label class="req">检查项目</label>'
    +   '<input class="input pick-field" id="exType" readonly placeholder="点击选择检查项目" value="' + esc(examTypeText(type)) + '" data-type="' + esc(type) + '" data-act="pick-exam-type"></div>'
    + '<div class="field"><label>医院 / 科室</label>'
    +   '<input class="input" id="exHospital" placeholder="如：市妇幼 产科门诊" value="' + esc(d.hospital || '') + '"></div>'
    + '<div class="grid2">'
    +   '<div class="field"><label>本次费用（元）</label>'
    +     '<input class="input" id="exFee" inputmode="decimal" placeholder="如：235.5" value="' + esc(d.fee || '') + '"></div>'
    +   '<div class="field"><label>费用类型</label>'
    +     '<div class="seg">'
    +       '<label><input type="radio" name="feeType" value="self"' + (d.feeType === 'self' ? ' checked' : '') + '><span>自费</span></label>'
    +       '<label><input type="radio" name="feeType" value="insurance"' + (d.feeType === 'insurance' ? ' checked' : '') + '><span>医保</span></label>'
    +       '<label><input type="radio" name="feeType" value=""' + (!d.feeType ? ' checked' : '') + '><span>未记</span></label>'
    +     '</div></div>'
    + '</div>'
    + '<div class="field"><label>结果结论</label>'
    +   '<div class="seg">'
    +     '<label><input type="radio" name="res" value="ok"' + (d.result === 'ok' ? ' checked' : '') + '><span>正常</span></label>'
    +     '<label><input type="radio" name="res" value="warn"' + (d.result === 'warn' ? ' checked' : '') + '><span>需复查</span></label>'
    +     '<label><input type="radio" name="res" value="bad"' + (d.result === 'bad' ? ' checked' : '') + '><span>异常</span></label>'
    +     '<label><input type="radio" name="res" value=""' + (!d.result ? ' checked' : '') + '><span>未判定</span></label>'
    +   '</div></div>'
    + '<div class="field"><div class="field-head">'
    +   '<label>具体指标</label>'
    +   '<button type="button" class="btn btn-ghost btn-mini" data-act="exam-tpl-open">模板</button></div>'
    +   '<div class="item-rows" id="itemRows">'
    +     items.map(itemRowHtml).join('')
    +   '</div>'
    +   '<button type="button" class="add-item" data-act="add-item">＋ 添加一项指标</button></div>'
    + '<div class="field"><label>下次复查（可选）</label>'
    +   '<div style="display:flex;gap:8px;align-items:center">'
    +     '<input class="input pick-field" id="exFuDate" readonly placeholder="点击选择日期"'
    +       ' value="' + esc(fu ? fu.date : '') + '" data-act="pick-date" data-target="exFuDate" style="flex:1;min-width:0">'
    +     '<button type="button" class="btn btn-ghost btn-mini" data-act="clear-fu-date">清除</button>'
    +   '</div>'
    +   '<input class="input" id="exFuNote" placeholder="如：复查血常规，带上次报告"'
    +     ' value="' + esc(fu ? fu.note : '') + '" style="margin-top:8px">'
    +   '<p class="hint">只帮你自己记着这件事，不推送提醒；未到期的会显示在首页待办里。</p></div>'
    + '<div class="field"><label>医生嘱咐 / 备注</label>'
    +   '<textarea id="exNote" placeholder="如：胎盘位于后壁，注意休息，2 周后复查">' + esc(d.note || '') + '</textarea></div>'
    + '<div class="field"><label>B超单 / 报告照片</label>'
    +   '<div class="shots" id="shotList"></div>'
    +   '<div class="shot-actions">'
    +     '<button type="button" data-act="pick-shot">从相册选择</button>'
    +     '<button type="button" data-act="take-shot">拍照</button>'
    +   '</div>'
    +   '<p class="hint">照片会压缩后保存在本机，不会上传。正对报告单拍摄、避开反光，文字更清楚。</p></div>';

  openSheet(isEdit ? '编辑产检记录' : '新增产检记录', body,
    '<button class="btn btn-primary btn-block" data-act="save-exam">' + (isEdit ? '保存修改' : '保存记录') + '</button>');

  renderShotList();

  sheetSubmit = function(){
    var date = $('#exDate').value;
    if(!date){ toast('请选择检查日期'); return false; }

    var rows = $$('#itemRows .item-row');
    var newItems = [];
    rows.forEach(function(r){
      var n = $('.i-name', r).value.trim();
      var v = $('.i-val', r).value.trim();
      var u = $('.i-unit', r).value.trim();
      if(n || v) newItems.push({ n: n || '项目', v: v, u: u });
    });

    var resEl = document.querySelector('input[name="res"]:checked');
    var result = resEl ? resEl.value : '';

    var feeEl = $('#exFee');
    var fee = feeEl ? feeEl.value.trim() : '';
    if(fee && (!/^\d+(\.\d{1,2})?$/.test(fee) || parseFloat(fee) > 100000)){
      toast('费用请填数字，最多两位小数');
      return false;
    }
    var feeTypeEl = document.querySelector('input[name="feeType"]:checked');
    var feeType = feeTypeEl ? feeTypeEl.value : '';

    var t = $('#exType').dataset.type || 'us1';

    var fuDateEl = $('#exFuDate');
    var fuNoteEl = $('#exFuNote');
    var fuDate = fuDateEl ? fuDateEl.value.trim() : '';
    var fuNote = fuNoteEl ? fuNoteEl.value.trim() : '';
    var newFu = fuDate ? { date: fuDate, note: fuNote } : null;
    var examId = isEdit ? exam.id : uid();

    if(isEdit){
      exam.date = date;
      exam.type = t;
      exam.hospital = $('#exHospital').value.trim();
      exam.result = result;
      exam.fee = fee;
      exam.feeType = feeType;
      exam.items = newItems;
      exam.note = $('#exNote').value.trim();
      exam.images = tempImages.slice();
    }else{
      state.exams.push({
        id: examId,
        date: date,
        type: t,
        hospital: $('#exHospital').value.trim(),
        result: result,
        fee: fee,
        feeType: feeType,
        items: newItems,
        note: $('#exNote').value.trim(),
        images: tempImages.slice(),
        created: Date.now()
      });
    }
    setFollowUp(examId, newFu);

    if(!saveState()){
      /* 空间不足时保留弹层，方便先删掉几张照片再存 */
      return false;
    }
    render();
    toast(isEdit ? '已更新' : '已保存');
    return true;
  };
}

/** 检查项目显示文案：名称 + 建议孕周，供只读字段回显
 *  参数 key：EXAM_TYPES 里的类型 key
 *  返回：如「早孕B超（6–8 周）」；未知 key 回退为「检查」 */
function examTypeText(key){
  var t = findType(key);
  return t.weeks ? t.label + '（' + t.weeks + '）' : t.label;
}

/** 切换检查项目后重建指标行：优先上次同类型的项目名与单位，没有再回落模板；
 *  与旧下拉一致，会用空值覆盖已填内容。
 *  参数 key：新选中的类型 key */
function rebuildExamItems(key){
  var same = lastSameTypeExam(key);
  var rows = (same && same.items && same.items.length)
    ? same.items
    : (findType(key).items.length ? findType(key).items : [{ n:'', v:'', u:'' }]);
  $('#itemRows').innerHTML = rows.map(function(i){
    return itemRowHtml({ n:i.n, v:'', u:i.u });
  }).join('');
}

function findType(key){
  for(var i = 0; i < EXAM_TYPES.length; i++){
    if(EXAM_TYPES[i].key === key) return EXAM_TYPES[i];
  }
  return { key: key, label: '检查', weeks: '', items: [] };
}

/* ---------- 产检详情 ---------- */
/* ==================================================================
   11.5 检查项参考范围（本地静态表，只标色、不下结论）
   ================================================================== */
/* 通用参考值：不同实验室、不同孕周会有差异，页面只据此提示「超出区间」，
   不改写用户自己填的结论，也不生成任何医学判断。 */
var REF_RANGES = [
  { keys: ['血红蛋白', 'hb', 'hgb'],      low: 110, high: 150,  unit: 'g/L' },
  { keys: ['白细胞', 'wbc'],              low: 3.5, high: 9.5,  unit: '×10⁹/L' },
  { keys: ['血小板', 'plt'],              low: 100, high: 300,  unit: '×10⁹/L' },
  { keys: ['空腹血糖', '空腹葡萄糖'],      low: 3.9, high: 5.1,  unit: 'mmol/L' },
  { keys: ['1小时血糖', '服糖1小时', '餐后1小时'], low: null, high: 10.0, unit: 'mmol/L' },
  { keys: ['2小时血糖', '服糖2小时', '餐后2小时'], low: null, high: 8.5,  unit: 'mmol/L' },
  { keys: ['tsh', '促甲状腺素'],           low: 0.1, high: 4.0,  unit: 'mIU/L' },
  { keys: ['ft4'],                        low: 12,  high: 22,   unit: 'pmol/L' },
  { keys: ['alt', '谷丙转氨酶'],           low: 7,   high: 40,   unit: 'U/L' },
  { keys: ['肌酐', 'cr'],                  low: 41,  high: 81,   unit: 'μmol/L' },
  { keys: ['nt厚度', 'nt'],                low: null, high: 2.5, unit: 'mm' }
];

/** 名称规范化：去空格、转小写，便于和参考表键名匹配 */
function refKeyOf(name){
  return String(name || '').toLowerCase().replace(/[\s　]/g, '');
}

/**
 * 按指标名查参考区间（不看填的值）。
 * @param {string} name 指标名（如「血红蛋白」）
 * @returns {null|Object} 未收录返回 null；否则 {low, high, unit}
 */
function refRangeOf(name){
  var key = refKeyOf(name);
  if(!key) return null;
  for(var i = 0; i < REF_RANGES.length; i++){
    var r = REF_RANGES[i];
    for(var j = 0; j < r.keys.length; j++){
      var k = refKeyOf(r.keys[j]);
      if(key === k || key.indexOf(k) === 0) return { low: r.low, high: r.high, unit: r.unit };
    }
  }
  return null;
}

/**
 * 指标与参考区间比对。
 * @param {string} name 指标名（如「血红蛋白」）
 * @param {string} value 用户填写的值，非数值直接跳过
 * @returns {null|Object} 未收录返回 null；否则 {low, high, unit, out, dir}
 */
function refCheck(name, value){
  var v = parseFloat(String(value).replace(/[<>≤≥]/g, ''));
  if(isNaN(v)) return null;
  var r = refRangeOf(name);
  if(!r) return null;
  var out = (r.low !== null && v < r.low) || (r.high !== null && v > r.high);
  return {
    low: r.low, high: r.high, unit: r.unit,
    out: out,
    dir: (r.high !== null && v > r.high) ? '偏高' : (r.low !== null && v < r.low) ? '偏低' : ''
  };
}

/** 参考区间文本：如「110–150 g/L」；只有上限时写「≤ 2.5 mm」 */
function refRangeText(r){
  if(r.low === null) return '≤ ' + r.high + (r.unit ? ' ' + r.unit : '');
  if(r.high === null) return '≥ ' + r.low + (r.unit ? ' ' + r.unit : '');
  return r.low + '–' + r.high + (r.unit ? ' ' + r.unit : '');
}

function openExamDetail(id){
  var e = null;
  for(var i = 0; i < state.exams.length; i++){
    if(state.exams[i].id === id){ e = state.exams[i]; break; }
  }
  if(!e) return;

  var g = gestAge(e.date);
  var fu = followUpOf(e.id);
  var body = ''
    + '<div class="card" style="box-shadow:none;background:#fdfbfb;border:1px solid var(--line)">'
    +   '<div class="set-row"><span class="k">检查项目</span><span class="v">' + esc(typeLabel(e.type)) + '</span></div>'
    +   '<div class="set-row"><span class="k">检查日期</span><span class="v">' + e.date + '　' + fmtWeek(g) + '</span></div>'
    +   '<div class="set-row"><span class="k">医院</span><span class="v">' + (e.hospital ? esc(e.hospital) : '—') + '</span></div>'
    +   (e.fee ? '<div class="set-row"><span class="k">费用</span><span class="v">' + esc(feeText(e)) + '</span></div>' : '')
    +   '<div class="set-row"><span class="k">结论</span><span class="v">'
    +     (e.result === 'ok' ? '正常' : e.result === 'warn' ? '需复查' : e.result === 'bad' ? '异常' : '未判定') + '</span></div>'
    +   (fu ? '<div class="set-row"><span class="k">下次复查</span><span class="v">' + fmtCN(fu.date)
            + (followUpDone(e.id, fu.date) ? '　<span class="badge ok">已复查</span>' : '') + '</span></div>' : '')
    +   (fu && fu.note ? '<div class="set-row"><span class="k">复查备注</span><span class="v">' + esc(fu.note) + '</span></div>' : '')
    + '</div>';

  if(e.items && e.items.length){
    body += '<div class="sec-title" style="margin:18px 0 6px"><h3>检查指标</h3></div><div class="card" style="box-shadow:none;background:#fdfbfb;border:1px solid var(--line)">';
    var anyRef = false;
    e.items.forEach(function(it){
      var r = it.v ? refCheck(it.n, it.v) : null;
      if(r) anyRef = true;
      var valHtml = it.v ? esc(it.v) : '—';
      if(r && r.out) valHtml = '<span class="ref-out">' + valHtml + (r.dir ? ' ' + r.dir : '') + '</span>';
      body += '<div class="set-row"><span class="k">' + esc(it.n) + '</span><span class="v">'
            + valHtml + (it.u ? ' ' + esc(it.u) : '')
            + (r ? '<span class="ref-note">参考 ' + esc(refRangeText(r)) + '</span>' : '')
            + '</span></div>';
    });
    body += '</div>';
    if(anyRef){
      body += '<p class="hint" style="margin-top:6px">参考区间为通用值，标色只表示超出该区间，不代表异常结论；'
            + '不同实验室、不同孕周会有差异，请以报告单与医生为准。</p>';
    }
  }

  if(e.note){
    body += '<div class="sec-title" style="margin:18px 0 6px"><h3>备注</h3></div>'
          + '<div class="card" style="box-shadow:none;background:#fdfbfb;border:1px solid var(--line)">'
          + '<div style="font-size:13.5px;line-height:1.75;white-space:pre-wrap">' + esc(e.note) + '</div></div>';
  }

  /* 报告照片 */
  if(e.images && e.images.length){
    body += '<div class="sec-title" style="margin:18px 0 6px"><h3>报告照片</h3>'
          +   '<span style="font-size:12px;color:var(--ink3)">' + e.images.length + ' 张 · 点击看大图</span></div>'
          +   '<div class="shots">';
    e.images.forEach(function(im, i){
      body += '<div class="shot" data-act="open-shot" data-exam="' + e.id + '" data-idx="' + i + '">'
            +   '<img src="' + (im.thumb || im.data) + '" alt="检查报告">'
            + '</div>';
    });
    body += '</div>';
  }

  body += '<div class="set-actions" style="margin-top:20px">'
        +   '<button class="btn btn-ghost" data-act="edit-exam" data-id="' + e.id + '">编辑</button>'
        +   '<button class="btn btn-ghost" data-act="copy-exam" data-id="' + e.id + '">再记一条</button>'
        +   '<button class="btn btn-danger" data-act="del-exam" data-id="' + e.id + '">删除</button>'
        + '</div>';

  openSheet('检查详情', body, '<button class="btn btn-ghost btn-block" data-act="close-sheet">关闭</button>');
}

/* ==================================================================
   11.8 录入效率：带出上次值 / 检查项模板 / 批量归档 / 复制上一条
   ================================================================== */

/* ---------- 上次记录（只读，不改原数组顺序） ---------- */

/** 最近一次产检（按日期倒序，同日按创建时间）；没有返回 null */
function lastExam(){
  var list = sortedExams();
  return list.length ? list[0] : null;
}

/** 最近一次同类型产检；没有返回 null */
function lastSameTypeExam(type){
  var list = sortedExams();
  for(var i = 0; i < list.length; i++){
    if(list[i].type === type) return list[i];
  }
  return null;
}

/** 最近一次血值；没有返回 null */
function lastLab(){
  var list = sortedLabs();
  return list.length ? list[0] : null;
}

/** 最近一次体重；没有返回 null */
function lastWeight(){
  var list = state.weights.slice().sort(function(a, b){
    var c = String(b.date).localeCompare(String(a.date));
    if(c !== 0) return c;
    return (b.created || 0) - (a.created || 0);
  });
  return list.length ? list[0] : null;
}

/** 距今天的天数文案：今天 / 昨天 / N 天前 */
function daysAgoText(date){
  var n = Math.round((d2n(todayStr()) - d2n(date)) / DAY);
  if(isNaN(n)) return '';
  return n <= 0 ? '今天' : n === 1 ? '昨天' : n + ' 天前';
}

/* ---------- 检查项模板（misc.examTpl；原生侧包成 {list:[...]}） ---------- */

/**
 * 模板归一化：只保留有项目名的指标，最多 20 个模板、每个最多 20 项。
 * @param {Array} raw 来自数据库或备份的原始数组
 * @returns {Array} [{id, name, items:[{n,u}], updated}]
 */
function normalizeExamTemplates(raw){
  var out = [];
  if(!Array.isArray(raw)) return out;
  raw.forEach(function(t){
    if(!t || out.length >= 20) return;
    var name = String(t.name == null ? '' : t.name).trim();
    if(!name) return;
    var items = [];
    (Array.isArray(t.items) ? t.items : []).forEach(function(i){
      var n = String((i && i.n) || '').trim();
      if(!n || items.length >= 20) return;
      items.push({ n: n, u: String((i && i.u) || '').trim() });
    });
    if(!items.length) return;
    out.push({ id: t.id || uid(), name: name, items: items, updated: +t.updated || 0 });
  });
  return out;
}

function findExamTpl(id){
  var list = state.examTpl || [];
  for(var i = 0; i < list.length; i++){
    if(list[i].id === id) return list[i];
  }
  return null;
}

/** 把一组指标套进表单：只换项目名与单位，已填数值按项目名匹配保留 */
function applyExamTpl(items){
  var box = $('#itemRows');
  if(!box) return;
  var oldVals = {};
  $$('#itemRows .item-row').forEach(function(r){
    var n = $('.i-name', r).value.trim(), v = $('.i-val', r).value.trim();
    if(n && v) oldVals[n] = v;
  });
  box.innerHTML = items.map(function(i){
    return itemRowHtml({ n: i.n, v: oldVals[i.n] || '', u: i.u || '' });
  }).join('');
}

var tplDeleteArm = '';   // 行内二次确认：先点「删除」变「确认删除」，不顶掉产检表单

/** 打开模板选择器（走二级弹层，不替换产检表单） */
function openExamTplPicker(){
  tplDeleteArm = '';
  renderExamTplPicker();
  showPick('检查项模板');
  $('#pickBody').scrollTop = 0;
}

function renderExamTplPicker(){
  var type = ($('#exType') && $('#exType').dataset.type) || 'us1';
  var tpl = findType(type);
  var same = lastSameTypeExam(type);

  var html = '<div class="pick-sec">套用只替换项目名与单位，已填的数值按项目名保留</div><div class="opt-list">';

  html += '<button class="opt-card" data-act="exam-tpl-apply" data-kind="std">'
       +  '<span class="dot"></span><span class="opt-main"><b>标准模板 · ' + esc(tpl.label) + '</b>'
       +  '<span class="opt-sub">' + (tpl.items.length
            ? tpl.items.length + ' 项：' + esc(tpl.items.map(function(i){ return i.n; }).join('、'))
            : '该类型没有预设指标，可自由填写') + '</span></span></button>';

  if(same && same.items && same.items.length){
    html += '<button class="opt-card" data-act="exam-tpl-apply" data-kind="last">'
         +  '<span class="dot mint"></span><span class="opt-main"><b>上次同类检查</b>'
         +  '<span class="opt-sub">' + fmtCN(same.date) + ' · ' + same.items.length + ' 项（数值不带入）</span></span></button>';
  }

  (state.examTpl || []).forEach(function(t){
    var armed = tplDeleteArm === t.id;
    html += '<div class="opt-card">'
         +  '<span class="dot gray"></span>'
         +  '<span class="opt-main" data-act="exam-tpl-apply" data-kind="custom" data-id="' + t.id + '" style="cursor:pointer">'
         +    '<b>' + esc(t.name) + '</b>'
         +    '<span class="opt-sub">' + t.items.length + ' 项：'
         +      esc(t.items.slice(0, 4).map(function(i){ return i.n; }).join('、'))
         +      (t.items.length > 4 ? ' 等' : '') + '</span>'
         +  '</span>'
         +  '<button class="btn ' + (armed ? 'btn-danger' : 'btn-ghost') + ' btn-mini" data-act="exam-tpl-del" data-id="' + t.id + '">'
         +    (armed ? '确认删除' : '删除') + '</button>'
         +  '</div>';
  });

  html += '</div>';
  setPick(html,
    '<button class="btn btn-primary btn-block" data-act="exam-tpl-save-open">把当前指标存为模板</button>'
    + '<button class="btn btn-ghost btn-block" style="margin-top:8px" data-act="close-pick-sheet">取消</button>');
}

/** 存为模板：切到命名界面（仍在二级弹层里） */
function openExamTplSave(){
  setPick('<div class="pick-sec">把当前表单的「项目名 + 单位」存成模板，下次一键套用；同名会直接覆盖</div>'
    + '<input class="input" id="tplName" placeholder="模板名称，如：血常规 + 尿常规" maxlength="20">',
    '<button class="btn btn-primary btn-block" data-act="exam-tpl-save">保存模板</button>'
    + '<button class="btn btn-ghost btn-block" style="margin-top:8px" data-act="exam-tpl-open">返回模板列表</button>');
  $('#pickTitle').textContent = '存为模板';
  $('#pickBody').scrollTop = 0;
}

/** 保存当前表单的指标项为模板；同名覆盖并明确提示 */
function saveExamTplFromForm(){
  var nameEl = $('#tplName');
  var name = nameEl ? nameEl.value.trim() : '';
  if(!name){ toast('给模板起个名字'); return; }
  var items = [];
  $$('#itemRows .item-row').forEach(function(r){
    var n = $('.i-name', r).value.trim(), u = $('.i-unit', r).value.trim();
    if(n) items.push({ n: n, u: u });
  });
  if(!items.length){ toast('至少填一个项目名'); return; }
  if(!Array.isArray(state.examTpl)) state.examTpl = [];
  var found = null;
  state.examTpl.forEach(function(t){ if(t.name === name) found = t; });
  if(found){
    found.items = items;
    found.updated = Date.now();
  }else{
    state.examTpl.push({ id: uid(), name: name, items: items, updated: Date.now() });
  }
  saveState();
  closePickSheet();
  toast(found ? '已覆盖同名模板' : '已保存模板');
}

/** 行内二次确认删除模板 */
function deleteExamTpl(id){
  if(tplDeleteArm !== id){
    tplDeleteArm = id;
    renderExamTplPicker();
    return;
  }
  tplDeleteArm = '';
  state.examTpl = (state.examTpl || []).filter(function(t){ return t.id !== id; });
  saveState();
  renderExamTplPicker();
  toast('已删除模板');
}

/** 套用模板：标准 / 上次同类 / 自定义 */
function applyExamTplAction(kind, id){
  var type = ($('#exType') && $('#exType').dataset.type) || 'us1';
  var items = null;
  if(kind === 'std'){
    items = findType(type).items.map(function(i){ return { n: i.n, u: i.u }; });
  }else if(kind === 'last'){
    var same = lastSameTypeExam(type);
    items = same ? same.items.map(function(i){ return { n: i.n, u: i.u }; }) : null;
  }else{
    var t = findExamTpl(id);
    items = t ? t.items : null;
  }
  if(!items || !items.length){ toast('这个模板没有指标项'); return; }
  applyExamTpl(items);
  closePickSheet();
  toast('已套用 ' + items.length + ' 项');
}

/* ---------- 批量归档：一次选多张报告照片，每张生成一条只有照片的记录 ---------- */
var archiveShots = [];   // [{im, date, type}]
var ARCHIVE_LIMIT = 9;

function openArchiveSheet(){
  archiveShots = [];
  openSheet('批量归档照片',
    '<p class="hint" style="margin-top:0">一次选多张报告照片（最多 ' + ARCHIVE_LIMIT + ' 张），每张生成一条产检记录；'
    + '日期和检查类型可逐张改，之后再点进记录补指标。</p>'
    + '<button class="btn btn-ghost btn-block" data-act="archive-pick">选择照片</button>'
    + '<div id="archiveList"></div>',
    '<button class="btn btn-primary btn-block" data-act="archive-save">归档 0 条</button>');
  renderArchiveList();
}

function renderArchiveList(){
  var box = $('#archiveList');
  if(!box) return;
  box.innerHTML = archiveShots.map(function(s, i){
    return '<div style="display:flex;gap:10px;align-items:center;padding:10px 0;border-top:1px dashed var(--line)">'
      + '<img src="' + (s.im.thumb || s.im.data) + '" alt="报告" style="width:56px;height:56px;object-fit:cover;border-radius:10px;flex:none">'
      + '<div style="flex:1;min-width:0">'
      +   '<input class="input pick-field" id="arDate' + i + '" readonly value="' + esc(s.date) + '"'
      +     ' data-act="pick-date" data-target="arDate' + i + '" style="margin-bottom:6px">'
      +   '<button class="btn btn-ghost btn-mini btn-block" data-act="archive-type" data-idx="' + i + '">'
      +     esc(typeLabel(s.type)) + '</button>'
      + '</div>'
      + '<button class="icon-btn" data-act="archive-del" data-idx="' + i + '" style="flex:none">✕</button>'
      + '</div>';
  }).join('');
  var btn = document.querySelector('[data-act="archive-save"]');
  if(btn) btn.textContent = '归档 ' + archiveShots.length + ' 条';
}

/** 逐张串行压缩：大图并发容易把内存顶满，归档更看重稳定 */
function handleArchiveFiles(files){
  var arr = Array.prototype.slice.call(files || []);
  if(!arr.length) return;
  var room = ARCHIVE_LIMIT - archiveShots.length;
  if(room <= 0){ toast('单批最多 ' + ARCHIVE_LIMIT + ' 张'); return; }
  if(arr.length > room){
    arr = arr.slice(0, room);
    toast('最多再选 ' + room + ' 张');
  }
  var last = lastExam();
  var defType = last ? last.type : 'us1';
  var done = 0, failed = 0;
  toast('正在压缩 0/' + arr.length);
  (function next(i){
    if(i >= arr.length){
      toast(failed ? '已就绪 ' + done + ' 张，' + failed + ' 张读取失败' : '已就绪 ' + done + ' 张');
      return;
    }
    compressImage(arr[i]).then(function(im){
      archiveShots.push({ im: persistImage(im), date: todayStr(), type: defType });
      done++;
    }).catch(function(){
      failed++;
    }).then(function(){
      renderArchiveList();
      if(i + 1 < arr.length) toast('正在压缩 ' + (i + 1) + '/' + arr.length);
      next(i + 1);
    });
  })(0);
}

/** 批量落库：日期从各自行读回（用户可能在日历里改过），其余字段留空 */
function saveArchive(){
  if(!archiveShots.length){ toast('先选择照片'); return; }
  archiveShots.forEach(function(s, i){
    var dateEl = document.getElementById('arDate' + i);
    state.exams.push({
      id: uid(),
      date: dateEl && dateEl.value ? dateEl.value : todayStr(),
      type: s.type,
      hospital: '',
      result: '',
      fee: '',
      feeType: '',
      items: [],
      note: '',
      images: [s.im],
      created: Date.now() + i   // 同批保持选择顺序
    });
  });
  var n = archiveShots.length;
  if(!saveState()) return;   // 失败时保留弹层，可重试
  archiveShots = [];
  closeSheet();
  render();
  toast('已归档 ' + n + ' 条，可点进记录补指标');
}
/* ==================================================================
   12. 导入导出
   ================================================================== */
/**
 * 通用下载函数。
 * 在 Android 壳内（存在 AndroidBridge）时走系统「另存为」文件选择器；
 * 在普通浏览器里走 Blob + a[download]。
 * 返回 true 表示已交给原生层处理，调用方无需再提示成功。
 */
function download(filename, content, mime){
  /* App 内：转 base64 后交给原生层保存 */
  if(window.AndroidBridge && typeof window.AndroidBridge.saveFile === 'function'){
    try{
      var b64 = btoa(unescape(encodeURIComponent(content)));
      window.__onNativeSaveDone = function(ok){
        toast(ok ? ('已保存：' + filename) : '导出已取消');
        window.__onNativeSaveDone = null;
      };
      window.AndroidBridge.saveFile(filename, b64, mime || '');
      return true;
    }catch(e){ /* 桥调用失败时退回浏览器下载 */ }
  }

  /* 浏览器环境 */
  var blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);
  return false;
}

/** 备份用记录；withPhotos=false 时剥掉照片 base64，只留张数 */
function examForBackup(e, withPhotos){
  var o = {
    id: e.id,
    date: e.date,
    type: e.type,
    hospital: e.hospital,
    result: e.result,
    fee: e.fee || '',
    feeType: e.feeType || '',
    items: e.items,
    note: e.note,
    created: e.created
  };
  if(withPhotos){
    o.images = (e.images || []).map(function(im){
      /* 原图平时只在文件里，导出完整备份时再按需读回 */
      return { data: imageFullData(im), thumb: imageThumbData(im), w: im.w, h: im.h };
    });
  }else{
    o.imageCount = (e.images || []).length;
  }
  return o;
}

/** 报告照片占用统计：{ count, bytes } */
function photoStats(){
  var count = 0, bytes = 0;
  state.exams.forEach(function(e){
    (e.images || []).forEach(function(im){
      count++;
      if(im && im.size) bytes += im.size;
      else if(im && im.data) bytes += Math.round((im.data.length - 22) * 0.75);
    });
  });
  return { count: count, bytes: bytes };
}

function fmtSize(bytes){
  return bytes > 1048576 ? (bytes / 1048576).toFixed(1) + ' MB'
       : bytes > 0 ? Math.max(1, Math.round(bytes / 1024)) + ' KB' : '0 KB';
}

/**
 * 组装备份 JSON 文本。
 * 手动导出与每周自动备份共用同一份结构，避免两处字段走偏。
 *
 * @param {boolean} withPhotos 是否连照片 base64 一起打包
 * @returns {string} 可直接落盘的 JSON 文本
 */
function buildBackupJson(withPhotos){
  var st = photoStats();
  var withImg = !!withPhotos && st.count > 0;

  return JSON.stringify({
    app: 'haoyun-journal',
    version: 3,
    exportedAt: new Date().toISOString(),
    photos: withImg ? 'included' : 'excluded',
    profile: state.profile,
    labs: state.labs,
    weights: state.weights,
    exams: state.exams.map(function(e){ return examForBackup(e, withImg); }),
    dadTasks: state.dadTasks,
    birthGuide: state.birthGuide,
    supplements: state.supplements,
    hospitalCard: state.hospitalCard,
    deliveryBag: state.deliveryBag,
    followUps: state.followUps || {},
    examTpl: state.examTpl || [],
    backupMeta: state.backupMeta,
    logs: state.logs || []
  }, null, 2);
}

/**
 * 导出备份。
 * withPhotos=false（默认）：纯数据包，不含照片 base64。几十张原图就是几百 MB，
 *   WebView 里 stringify + btoa 极易 OOM，日常备份走这条。
 * withPhotos=true：完整包，连照片一起写进去，用于换手机整包搬家。
 */
function exportJson(withPhotos){
  var st = photoStats();
  var withImg = !!withPhotos && st.count > 0;

  var data = buildBackupJson(withPhotos);

  var name = '好孕日记备份-' + todayStr() + (withImg ? '-含照片' : '') + '.json';

  /* 原生层已保存时会自行提示，这里只在浏览器环境提示 */
  var handedToNative = download(name, data, 'application/json');
  if(handedToNative){
    /* App 内等原生回执：用户在系统「另存为」里取消，不算完成备份 */
    var prevDone = window.__onNativeSaveDone;
    window.__onNativeSaveDone = function(ok){
      if(ok) markBackupExported();
      if(prevDone) prevDone(ok);
    };
  }else{
    markBackupExported();
    toast('备份已导出');
  }
}

/** 导出成功后记录时间戳，供设置页「备份新鲜度」提醒使用 */
function markBackupExported(){
  if(!state.backupMeta) state.backupMeta = { lastExportAt: 0, lastAutoAt: 0, lastTryAt: 0 };
  state.backupMeta.lastExportAt = Date.now();
  saveState();
  render();
}

/* ==================== 体积统计与自动备份 ==================== */

/**
 * 数据体积统计：优先走原生 stat（能覆盖历史照片），无桥接时退回内存估算。
 * 老实现只累加 im.size，而该字段仅本次会话新加的照片才有，历史照片会显示 0 KB。
 *
 * @returns {Object} {photoCount, photosBytes, dbBytes, backupCount, backupBytes, estimate}
 */
function storageUsage(){
  if(window.AndroidBridge && typeof window.AndroidBridge.storageUsage === 'function'){
    try{
      var raw = window.AndroidBridge.storageUsage();
      var o = raw ? JSON.parse(raw) : null;
      if(o && typeof o.photosBytes === 'number'){
        o.estimate = false;
        return o;
      }
    }catch(e){ /* 落到底下的估算分支 */ }
  }
  var st = photoStats();
  return {
    photoCount: st.count, photosBytes: st.bytes, dbBytes: 0,
    backupCount: 0, backupBytes: 0, files: {}, estimate: true
  };
}

/* 自动备份：距上次满 7 天补一份轻量快照，只留最近 4 份 */
var AUTO_BACKUP_DAYS = 7;
var autoBackupCache = null;

/** 原生自动备份接口是否齐全；老 APK 缺接口时整块跳过 */
function autoBackupBridge(){
  return !!(window.AndroidBridge
    && typeof window.AndroidBridge.autoBackup === 'function'
    && typeof window.AndroidBridge.listBackups === 'function'
    && typeof window.AndroidBridge.readBackup === 'function');
}

/** 自动备份列表（新到旧）；一次渲染只调一次原生 */
function listAutoBackups(){
  if(autoBackupCache) return autoBackupCache;
  var out = [];
  if(autoBackupBridge()){
    try{
      var raw = window.AndroidBridge.listBackups();
      var o = raw ? JSON.parse(raw) : null;
      if(o && Array.isArray(o.items)) out = o.items;
    }catch(e){ /* 读不到就当没有，不影响设置页渲染 */ }
  }
  autoBackupCache = out;
  return out;
}

/** 备份条目展示文案：优先用文件名里的时间，读不出再用文件修改时间 */
function autoBackupLabel(b){
  var m = /auto-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/.exec((b && b.name) || '');
  if(m) return (+m[2]) + '月' + (+m[3]) + '日 ' + m[4] + ':' + m[5];
  if(b && b.time) return new Date(b.time).toLocaleString('zh-CN');
  return '自动备份';
}

/** 是否该补一份自动备份：有记录、距上次满 7 天、今天还没试过 */
function autoBackupPending(){
  var recCount = state.labs.length + state.weights.length + state.exams.length + (state.logs || []).length;
  if(!recCount) return false;
  var meta = state.backupMeta || {};
  var last = +meta.lastAutoAt || 0;
  if(last && Date.now() - last < AUTO_BACKUP_DAYS * DAY) return false;
  var tried = +meta.lastTryAt || 0;
  if(tried && localDate(new Date(tried)) === todayStr()) return false;
  return true;
}

/**
 * 启动后的自动备份检查：满足条件就静默写一份。
 * 不 toast、不弹层——备份是保底动作，不打断打开 App 的动线；失败只记时间戳，
 * 同一天不再重试，避免每次启动都做一次无用写入。
 */
function maybeAutoBackup(){
  if(!autoBackupBridge() || !autoBackupPending()) return;
  setTimeout(function(){
    var res = null;
    try{ res = JSON.parse(window.AndroidBridge.autoBackup(buildBackupJson(false)) || 'null'); }catch(e){}
    if(!state.backupMeta) state.backupMeta = { lastExportAt: 0 };
    if(res && res.ok){
      state.backupMeta.lastAutoAt = Date.now();
      state.backupMeta.lastTryAt = 0;
    }else{
      state.backupMeta.lastTryAt = Date.now();
    }
    autoBackupCache = null;
    saveState();
  }, 1500);
}

/**
 * 恢复一份自动备份：覆盖当前记录，本机已有的报告照片按导入逻辑保留。
 * 只覆盖数据，本机的导出/自动备份时间戳不跟着回退，避免「该导出了」误报。
 *
 * @param {string} name 备份文件名
 */
function restoreAutoBackup(name){
  if(!name) return;
  confirmSheet('恢复自动备份',
    '将用这份备份覆盖当前记录（本机已有的报告照片会保留）。恢复前建议先手动导出一次，确定恢复吗？',
    '恢复', function(){
      var text = '';
      try{ text = window.AndroidBridge.readBackup(name); }catch(e){}
      if(!text){ toast('读取备份失败，请重试'); return; }
      var d = null;
      try{ d = JSON.parse(text); }catch(e){}
      if(!d || !d.app){ toast('备份内容无法识别'); return; }
      var cur = state.backupMeta || {};
      /* 只保留本机的导出计时；自动备份计时由 doImport 内部原样保留 */
      d.backupMeta = { lastExportAt: cur.lastExportAt || 0 };
      autoBackupCache = null;
      pendingImport = d;
      doImport();
    }, true);
}

/** 换机引导：三步说明 + 两个真按钮，纯页面逻辑，不碰数据 */
function openSwitchPhone(){
  var st = photoStats();
  openSheet('换新手机',
    '<div style="border:1px solid var(--line);border-radius:14px;padding:12px 14px;margin-bottom:10px">'
    +   '<b style="font-size:13.5px">① 旧手机上导出</b>'
    +   '<div style="font-size:12.5px;color:var(--ink2);margin-top:6px;line-height:1.65">'
    +     '点下方「导出完整备份」，在弹出选项里选「换机搬家 · 含原图」。只导轻量备份的话，新手机上报告照片不会回来。'
    +   '</div>'
    + '</div>'
    + '<div style="border:1px solid var(--line);border-radius:14px;padding:12px 14px;margin-bottom:10px">'
    +   '<b style="font-size:13.5px">② 把文件送到新手机</b>'
    +   '<div style="font-size:12.5px;color:var(--ink2);margin-top:6px;line-height:1.65">'
    +     '微信「文件传输助手」、数据线或网盘都可以。文件名形如「好孕日记备份-日期-含照片.json」，别改后缀。'
    +   '</div>'
    + '</div>'
    + '<div style="border:1px solid var(--line);border-radius:14px;padding:12px 14px;margin-bottom:10px">'
    +   '<b style="font-size:13.5px">③ 新手机装好 App 后导入</b>'
    +   '<div style="font-size:12.5px;color:var(--ink2);margin-top:6px;line-height:1.65">'
    +     '装同一个 APK，点下方「导入备份」选那个文件。导入会覆盖新机当前记录，照片随完整包一起恢复。'
    +   '</div>'
    + '</div>'
    + '<p class="placeholder-note">'
    +   (st.count
        ? '本机现有 ' + st.count + ' 张报告照片，完整备份会把它们一起打包。'
        : '本机还没有报告照片，完整备份与轻量备份体积一样。')
    + '</p>',
    '<button class="btn btn-primary btn-block" data-act="switch-phone-export">导出完整备份（含原图）</button>'
    + '<button class="btn btn-ghost btn-block" style="margin-top:8px" data-act="switch-phone-import">在新手机上导入备份</button>');
}

/** 导出前先让用户选轻重：轻量备份 / 换机搬家（含原图） */
function openExportChoice(){
  var st = photoStats();
  var fullSub = st.count
    ? '连 ' + st.count + ' 张报告照片（约 ' + fmtSize(st.bytes) + '）一起打包'
    : '当前还没有报告照片，导出结果与轻量备份相同';
  var fullMeta = st.count
    ? '换新手机时用这个，导入后照片一起回来；文件较大，导出时可能卡顿十几秒'
    : '有新报告并加了照片后，这里才会真正变大';

  openSheet('导出备份',
    '<div class="opt-list">'
    + '<button class="opt-card primary" data-act="export-json-light">'
    +   '<span class="dot"></span>'
    +   '<span class="opt-main">'
    +     '<b>轻量备份</b>'
    +     '<span class="opt-sub">只含文字、指标与清单，通常几十 KB</span>'
    +     '<span class="opt-meta">日常备份用这个；换设备后照片不会跟着走</span>'
    +   '</span>'
    +   '<span class="opt-go">›</span>'
    + '</button>'
    + '<button class="opt-card" data-act="export-json-full">'
    +   '<span class="dot mint"></span>'
    +   '<span class="opt-main">'
    +     '<b>换机搬家 · 含原图</b>'
    +     '<span class="opt-sub">' + fullSub + '</span>'
    +     '<span class="opt-meta">' + fullMeta + '</span>'
    +   '</span>'
    +   '<span class="opt-go">›</span>'
    + '</button>'
    + '</div>',
    '<button class="btn btn-ghost btn-block" data-act="close-sheet">取消</button>');
}

/** 完整备份（含原图）：选项卡片里已说明体积，这里直接开工 */
function exportJsonFull(){
  var st = photoStats();
  if(!st.count){
    toast('暂无报告照片，已导出普通备份');
    exportJson(false);
    return;
  }
  toast('正在生成完整备份…');
  /* 让 toast 先绘制，再做 stringify + base64 这类同步重活 */
  setTimeout(function(){ exportJson(true); }, 80);
}

function exportCsv(){
  var rows = [['类型', '日期', '孕周', '项目', '结果', '单位', '备注']];

  state.labs.forEach(function(l){
    var g = gestAge(l.date);
    var wk = g ? (g.w + '周' + (g.d ? '+' + g.d + '天' : '')) : '';
    if(num(l.hcg)) rows.push(['血值', l.date, wk, 'HCG', num(l.hcg), 'mIU/mL', l.note || '']);
    if(num(l.prog)) rows.push(['血值', l.date, wk, '孕酮', num(l.prog), 'ng/mL', l.note || '']);
    if(!num(l.hcg) && !num(l.prog)) rows.push(['血值', l.date, wk, '', '', '', l.note || '']);
  });

  state.exams.forEach(function(e){
    var g = gestAge(e.date);
    var wk = g ? (g.w + '周' + (g.d ? '+' + g.d + '天' : '')) : '';
    var name = typeLabel(e.type);
    var res = e.result === 'ok' ? '正常' : e.result === 'warn' ? '需复查' : e.result === 'bad' ? '异常' : '';
    if(e.items && e.items.length){
      e.items.forEach(function(it){
        rows.push(['产检', e.date, wk, name + '-' + it.n, it.v || '', it.u || '', e.note || '']);
      });
    }else{
      rows.push(['产检', e.date, wk, name, res, '', e.note || '']);
    }
  });

  var preW = num(state.profile.preWeight);
  state.weights.forEach(function(w){
    var wg = gestAge(w.date);
    var wwk = wg ? (wg.w + '周' + (wg.d ? '+' + wg.d + '天' : '')) : '';
    var wgain = preW ? (num(w.kg) - preW) : null;
    rows.push(['体重', w.date, wwk, '体重', num(w.kg), 'kg',
      (wgain === null ? '' : '较孕前 ' + (wgain >= 0 ? '+' : '') + wgain.toFixed(1) + 'kg　') + (w.note || '')]);
  });

  var csv = '\ufeff' + rows.map(function(r){
    return r.map(function(c){
      return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"';
    }).join(',');
  }).join('\r\n');

  if(!download('好孕日记-' + todayStr() + '.csv', csv, 'text/csv;charset=utf-8')){
    toast('表格已导出');
  }
}

var pendingImport = null;

function importJson(file){
  var reader = new FileReader();
  reader.onload = function(){
    try{
      var d = JSON.parse(reader.result);
      if(!d || (!d.labs && !d.exams && !d.weights && !d.profile && !d.logs && !d.supplements && !d.hospitalCard && !d.deliveryBag)) throw new Error('格式不对');
      pendingImport = d;

      var hasPhotos = d.photos !== 'excluded' && (d.exams || []).some(function(e){
        return e.images && e.images.length;
      });
      confirmSheet('导入备份',
        '将用备份内容覆盖当前记录：血值 ' + (d.labs || []).length + ' 条、体重 ' + (d.weights || []).length
        + ' 条、产检 ' + (d.exams || []).length + ' 条'
        + (Array.isArray(d.logs) && d.logs.length ? '、流水 ' + d.logs.length + ' 条' : '')
        + '。'
        + (hasPhotos
            ? '备份内含报告照片，会一并恢复。'
            : '备份不含报告照片（导出时已排除）。本机同一记录的已有照片会保留，但换设备后原图无法恢复。'),
        '覆盖导入', doImport, true);
    }catch(err){
      toast('导入失败：文件格式不正确');
    }
  };
  reader.readAsText(file);
}

function doImport(){
  var d = pendingImport;
  pendingImport = null;
  if(!d) return;

  /* 备份不含照片时，按记录 id 保留本机已有的照片，避免同机恢复把原图冲掉 */
  var prev = {};
  state.exams.forEach(function(e){ prev[e.id] = e; });
  var keptPhotos = 0;

  state.profile = Object.assign({ name:'', lmp:'', edd:'', height:'', preWeight:'', province:'', city:'' }, d.profile || {});
  state.labs    = Array.isArray(d.labs) ? d.labs.map(normalizeLab) : [];
  state.weights = Array.isArray(d.weights) ? d.weights.map(normalizeWeight) : [];
  state.exams   = Array.isArray(d.exams) ? d.exams.map(function(raw){
    var e = normalizeExam(raw);
    if(!e.images.length && prev[e.id] && prev[e.id].images && prev[e.id].images.length){
      e.images = prev[e.id].images;
      keptPhotos += e.images.length;
    }
    return e;
  }) : [];
  /* 兼容旧备份：没有新字段时置空，不报错 */
  state.dadTasks   = (d.dadTasks && typeof d.dadTasks === 'object') ? d.dadTasks : {};
  state.birthGuide = (d.birthGuide && typeof d.birthGuide === 'object') ? d.birthGuide : {};
  state.supplements  = normalizeSupplements(d.supplements);
  state.hospitalCard = normalizeHospitalCard(d.hospitalCard);
  state.deliveryBag  = normalizeDeliveryBag(d.deliveryBag);
  /* 复查按产检 id 存，导入时 id 不变，直接按备份恢复 */
  state.followUps    = normalizeFollowUps(d.followUps);
  /* 检查项模板：没有该字段的旧备份得到空数组 */
  state.examTpl      = normalizeExamTemplates(d.examTpl);
  /* 导入不视为一次导出：导出时间戳沿用备份里的值，没有就置 0 由提醒兜底。
     自动备份时间戳是本机属性，导入前后保持不变——否则恢复一份旧包后，
     下次启动会立刻又写一份，白占一份轮转名额。 */
  var keepAutoAt = (state.backupMeta && +state.backupMeta.lastAutoAt) || 0;
  state.backupMeta = {
    lastExportAt: (d.backupMeta && +d.backupMeta.lastExportAt) || 0,
    lastAutoAt: keepAutoAt
  };
  /* 高频流水整表替换：只动 logs 表，不混进整份保存 */
  replaceLogsState(Array.isArray(d.logs) ? d.logs : []);

  /* 备份里的照片是 dataURL：导入时立即落盘，避免之后每次保存都重复搬运 */
  state.exams.forEach(function(e){
    (e.images || []).forEach(function(im){ persistImage(im); });
  });

  saveState();
  render();
  toast(keptPhotos ? '导入成功，已保留本机 ' + keptPhotos + ' 张照片' : '导入成功');
}

function normalizeLab(l){
  return {
    id: l.id || uid(),
    date: l.date || todayStr(),
    hcg: l.hcg || '',
    prog: l.prog || '',
    note: l.note || '',
    created: l.created || Date.now()
  };
}

function normalizeExam(e){
  return {
    id: e.id || uid(),
    date: e.date || todayStr(),
    type: e.type || 'other',
    hospital: e.hospital || '',
    result: e.result || '',
    fee: e.fee || '',
    feeType: (e.feeType === 'self' || e.feeType === 'insurance') ? e.feeType : '',
    items: Array.isArray(e.items) ? e.items : [],
    images: Array.isArray(e.images) ? e.images : [],
    note: e.note || '',
    created: e.created || Date.now()
  };
}

function normalizeWeight(w){
  return {
    id: w.id || uid(),
    date: w.date || todayStr(),
    kg: w.kg || '',
    note: w.note || '',
    created: w.created || Date.now()
  };
}

/* ==================================================================
   13. 示例数据
   ================================================================== */
function loadDemo(){
  if(state.labs.length || state.exams.length || state.weights.length){
    confirmSheet('载入示例数据', '当前已有记录，载入会再追加一组示例数据用于预览，确定吗？', '载入', demoApply);
    return;
  }
  demoApply();
}

function demoApply(){
  var today = todayStr();
  var lmp = n2d(d2n(today) - 168 * DAY);   // 24 周

  state.profile.lmp = lmp;
  state.profile.edd = n2d(d2n(lmp) + 280 * DAY);
  if(!state.profile.name) state.profile.name = '小满妈妈';

  var seq = [
    { off: 30, hcg: 186,     prog: 22.4 },
    { off: 33, hcg: 512,     prog: 25.8 },
    { off: 36, hcg: 1680,    prog: 27.1 },
    { off: 40, hcg: 6240,    prog: 30.2 },
    { off: 45, hcg: 24800,   prog: 31.6 },
    { off: 52, hcg: 86400,   prog: 29.4 },
    { off: 58, hcg: 132000,  prog: 27.8 }
  ];
  seq.forEach(function(s, i){
    state.labs.push({
      id: uid(),
      date: n2d(d2n(lmp) + s.off * DAY),
      hcg: String(s.hcg),
      prog: String(s.prog),
      note: i === 0 ? '首次抽血，确认怀孕' : '',
      created: Date.now() - (seq.length - i) * 1000
    });
  });

  var demoExams = [
    { off: 49,  type:'us1',     result:'ok',   hospital:'市妇幼 产科', items:[
      { n:'孕囊大小', v:'22×18', u:'mm' }, { n:'胎芽长度', v:'8', u:'mm' }, { n:'胎心搏动', v:'可见', u:'' } ], note:'宫内早孕，可见胎心' },
    { off: 84,  type:'nt',      result:'ok',   hospital:'市妇幼 超声科', items:[
      { n:'NT 厚度', v:'1.6', u:'mm' }, { n:'头臀长 CRL', v:'62', u:'mm' }, { n:'鼻骨', v:'可见', u:'' } ], note:'NT 在正常范围' },
    { off: 112, type:'tang',    result:'ok',   hospital:'市妇幼 产科', items:[
      { n:'21-三体风险', v:'1/12000 低风险', u:'' }, { n:'18-三体风险', v:'1/30000 低风险', u:'' } ], note:'' },
    { off: 154, type:'struct',  result:'ok',   hospital:'市妇幼 超声科', items:[
      { n:'双顶径 BPD', v:'52', u:'mm' }, { n:'股骨长 FL', v:'36', u:'mm' },
      { n:'羊水指数 AFI', v:'14.2', u:'cm' }, { n:'胎盘位置', v:'后壁', u:'' } ], note:'结构未见明显异常' }
  ];
  demoExams.forEach(function(e, i){
    state.exams.push({
      id: uid(),
      date: n2d(d2n(lmp) + e.off * DAY),
      type: e.type,
      hospital: e.hospital,
      result: e.result,
      items: e.items,
      note: e.note,
      created: Date.now() - (demoExams.length - i) * 1000
    });
  });

  /* 体重示例：孕前 52kg / 162cm */
  if(!num(state.profile.preWeight)) state.profile.preWeight = '52';
  if(!num(state.profile.height)) state.profile.height = '162';

  var demoWeights = [
    { off: 56,  kg: 52.4 }, { off: 70,  kg: 52.0 }, { off: 84,  kg: 53.2 },
    { off: 98,  kg: 54.6 }, { off: 112, kg: 56.0 }, { off: 126, kg: 57.1 },
    { off: 140, kg: 58.0 }, { off: 154, kg: 58.9 }, { off: 168, kg: 59.4 }
  ];
  demoWeights.forEach(function(dw, i){
    state.weights.push({
      id: uid(),
      date: n2d(d2n(lmp) + dw.off * DAY),
      kg: String(dw.kg),
      note: i === 0 ? '早晨空腹称重' : '',
      created: Date.now() - (demoWeights.length - i) * 1000
    });
  });

  saveState();
  currentTab = 'home';
  render();
  toast('示例数据已载入');
}

/* ==================================================================
   14. 事件委托
   ================================================================== */
/* ---- 时间线：关键词输入（只重绘列表，输入框不丢焦点） ---- */
document.addEventListener('input', function(e){
  if(!e.target || e.target.id !== 'tlSearch') return;
  tlQuery = e.target.value;
  tlMonthsShown = 2;
  var box = $('#tlList');
  if(box) box.innerHTML = tlListHtml();
  var cnt = $('#tlCount');
  if(cnt) cnt.textContent = tlCountText(tlFiltered(allEvents()).length);

  var wrap = e.target.parentNode;
  if(!wrap) return;
  var clearBtn = $('.tl-search-clear', wrap);
  if(tlQuery && !clearBtn){
    var b = document.createElement('button');
    b.className = 'tl-search-clear';
    b.setAttribute('data-act', 'tl-clear');
    b.setAttribute('aria-label', '清空关键词');
    b.textContent = '✕';
    wrap.appendChild(b);
  }else if(!tlQuery && clearBtn){
    clearBtn.remove();
  }
});

/* ---- 时间线：长按记录弹出快捷操作 ---- */
/* 触屏与鼠标统一走这一套；按住 460ms 触发，位移超过 9px 或滚动即取消 */
var lpTimer = null, lpFrom = null, lpNode = null, lpTouchAt = 0, lpFiredAt = 0;

function lpStart(node, x, y){
  var el = (node && node.closest) ? node.closest('.tl-item[data-kind], .sup-cal .cd[data-day]') : null;
  if(!el) return;
  lpCancel();
  lpNode = el;
  lpFrom = { x: x, y: y };
  el.classList.add('pressing');
  lpTimer = setTimeout(function(){
    var kind = el.dataset.kind, id = el.dataset.id, day = el.dataset.day;
    lpTimer = null; lpFrom = null; lpNode = null;
    lpFiredAt = Date.now();   /* 标记长按已触发，吞掉手指抬起时系统补发的 click */
    el.classList.remove('pressing');
    if(navigator.vibrate){ try{ navigator.vibrate(14); }catch(err){} }
    if(day){ openSupDayDetail(day); return; }
    openTlActions(kind, id);
  }, 460);
}
function lpMove(x, y){
  if(!lpFrom) return;
  if(Math.abs(x - lpFrom.x) > 9 || Math.abs(y - lpFrom.y) > 9) lpCancel();
}
function lpCancel(){
  if(lpTimer){ clearTimeout(lpTimer); lpTimer = null; }
  if(lpNode){ lpNode.classList.remove('pressing'); lpNode = null; }
  lpFrom = null;
}

document.addEventListener('touchstart', function(e){
  lpTouchAt = Date.now();
  var t = e.touches && e.touches[0];
  if(t) lpStart(e.target, t.clientX, t.clientY);
}, { passive: true });
document.addEventListener('touchmove', function(e){
  var t = e.touches && e.touches[0];
  if(t) lpMove(t.clientX, t.clientY);
}, { passive: true });
document.addEventListener('touchend', lpCancel, { passive: true });
document.addEventListener('touchcancel', lpCancel, { passive: true });

document.addEventListener('mousedown', function(e){
  if(e.button !== 0) return;
  if(Date.now() - lpTouchAt < 900) return;   /* 触屏后浏览器补发的鼠标事件，忽略 */
  lpStart(e.target, e.clientX, e.clientY);
});
document.addEventListener('mousemove', function(e){ lpMove(e.clientX, e.clientY); });
document.addEventListener('mouseup', lpCancel);
window.addEventListener('scroll', lpCancel, true);

/* 长按记录时不弹系统菜单 */
document.addEventListener('contextmenu', function(e){
  if(e.target && e.target.closest && e.target.closest('.tl-item[data-kind], .sup-cal .cd[data-day]')) e.preventDefault();
});
/* 长按目标不进入系统文本选择，避免选中高亮把背景压黑 */
document.addEventListener('selectstart', function(e){
  if(e.target && e.target.closest && e.target.closest('.tl-item[data-kind], .sup-cal .cd[data-day]')) e.preventDefault();
});

/* ---- 动作映射表 ----
   键即 data-act 的取值，处理函数签名统一为 fn(el, ev)：
   el 是带 data-act 的那个元素，ev 是原始事件。
   新增入口：在这里登记一行即可，不必再改 switch，也不会漏 break。
   顺序沿用原 switch，按域分组，便于与历史代码对照。 */
var ACTS = {

  /* ---- 底部 Tab ---- */
  'tab': function(el){
    currentTab = el.dataset.tab;
    /* 入口可指定待产页分段：爸爸清单卡片始终进「爸爸清单」，不沿用上次停留的分段 */
    if(el.dataset.pane) birthPane = el.dataset.pane;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  /* ---- 底部加号：快速记录 ---- */
  'quick-add': function(){
    openQuickSheet();
  },
  'quick-pick': function(el){
    var v = el.dataset.v;
    if(v === 'lab') openLabForm();
    else if(v === 'weight') openWeightForm();
    else if(v === 'exam') openExamForm();
    else if(v === 'supplement') openSupplementSheet();
    else if(v === 'feeling') openFeelingForm();
    else if(v === 'bag'){
      closeSheet();
      birthPane = 'bag';
      currentTab = 'birth';
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    else toast('该功能正在开发中');
  },

  /* ---- 待产包：勾选 / 添加 / 分类 / 删除 ---- */
  'bag-toggle': function(el){
    var id = el.dataset.id;
    if(!id) return;
    var checked = state.deliveryBag.checked;
    if(checked[id]) delete checked[id];
    else checked[id] = true;
    saveState();
    render();
  },
  'bag-add': function(){
    openBagForm();
  },
  'bag-cat': function(el){
    bagCat = el.dataset.v || 'doc';
    $$('.bag-seg button', $('#sheetBody')).forEach(function(b){
      b.classList.toggle('on', b.dataset.v === bagCat);
    });
  },
  'save-bag': function(){
    if(typeof sheetSubmit === 'function' && sheetSubmit() !== false) closeSheet();
  },
  'bag-del': function(el){
    var id = el.dataset.id;
    var target = null;
    (state.deliveryBag.custom || []).forEach(function(x){ if(x.id === id) target = x; });
    if(!target) return;
    confirmSheet('删除待产包物品',
      '「' + esc(target.name) + '」会从清单里移除，且无法恢复。',
      '删除', function(){
        state.deliveryBag.custom = state.deliveryBag.custom.filter(function(x){ return x.id !== id; });
        delete state.deliveryBag.checked[id];
        saveState();
        render();
        toast('已删除');
      }, true);
  },

  /* ---- 身体感受：打开 / 打分 / 删除 ---- */
  'add-feeling': function(){
    openFeelingForm();
  },
  'edit-feeling': function(el){
    openFeelingForm(el.dataset.date || todayStr());
  },
  'feel-score': function(el){
    var k = el.dataset.k;
    var v = parseInt(el.dataset.v, 10);
    if(!k || !(v >= 1 && v <= 5)) return;
    feelPick[k] = (feelPick[k] === v) ? 0 : v;
    var row = el.closest('[data-row]');
    if(row){
      $$('.feel-v', row).forEach(function(b){
        b.classList.toggle('on', parseInt(b.dataset.v, 10) === feelPick[k]);
      });
    }
  },
  'feel-del': function(el){
    var id = el.dataset.id;
    if(!id) return;
    confirmSheet('删除感受记录', '这条记录会从流水里删除，且无法恢复。', '删除', function(){
      if(removeLog(id)){
        render();
        toast('已删除');
      }
    }, true);
  },
  'save-feeling': function(){
    if(typeof sheetSubmit === 'function' && sheetSubmit() !== false) closeSheet();
  },

  /* ---- 补剂打卡：勾选 / 新增 / 删除 / 更早记录 ---- */
  'sup-toggle': function(el){
    var sid = el.dataset.id;
    if(!sid) return;
    var days = state.supplements.days;
    var d = todayStr();
    var list = Array.isArray(days[d]) ? days[d].slice() : [];
    var i = list.indexOf(sid);
    if(i >= 0) list.splice(i, 1);
    else list.push(sid);
    if(list.length) days[d] = list;
    else delete days[d];
    saveState();
    refreshSupplementSheet();
    render();
  },
  'sup-history': function(){
    supHistoryOpen = !supHistoryOpen;
    refreshSupplementSheet();
  },
  'sup-hist-prev': function(){
    supHistMonth = supShiftMonth(supHistMonth || todayStr().slice(0, 7), -1);
    refreshSupplementSheet();
  },
  'sup-hist-next': function(){
    var cur = todayStr().slice(0, 7);
    var next = supShiftMonth(supHistMonth || cur, 1);
    if(next > cur) return;
    supHistMonth = next;
    refreshSupplementSheet();
  },
  'sup-add': function(){
    var inp = $('#supName');
    var name = inp ? inp.value.trim() : '';
    if(!name){ toast('请输入补剂名称'); return; }
    var items = state.supplements.items;
    for(var i = 0; i < items.length; i++){
      if(items[i].name === name){ toast('清单里已经有这一项了'); return; }
    }
    items.push({ id: uid(), name: name });
    saveState();
    refreshSupplementSheet();
    var again = $('#supName');
    if(again) again.focus();
    render();
  },
  'sup-del': function(el){
    var sid = el.dataset.id;
    var items = state.supplements.items;
    var target = null;
    for(var i = 0; i < items.length; i++){ if(items[i].id === sid){ target = items[i]; break; } }
    if(!target) return;
    confirmSheet('删除补剂',
      '「' + esc(target.name) + '」会从清单和每天的打卡记录里一起移除，且无法恢复。',
      '删除', function(){
        state.supplements.items = state.supplements.items.filter(function(x){ return x.id !== sid; });
        Object.keys(state.supplements.days).forEach(function(d){
          var list = state.supplements.days[d].filter(function(x){ return x !== sid; });
          if(list.length) state.supplements.days[d] = list;
          else delete state.supplements.days[d];
        });
        saveState();
        render();
        openSupplementSheet();
        toast('已删除');
      }, true);
  },

  /* ---- 字号三档 ---- */
  'set-font': function(el){
    setFontLevel(parseInt(el.dataset.v, 10));
  },

  /* ---- 时间线：筛选 / 清空关键词 / 一键重置 ---- */
  'tl-filter': function(el){
    tlFilter = el.dataset.v || 'all';
    tlMonthsShown = 2;
    /* 只切 chip 的选中态与列表，避免整页重绘把搜索框内容丢焦点 */
    $$('.tl-chip').forEach(function(b){
      b.classList.toggle('on', b.dataset.v === tlFilter);
    });
    renderTlList();
  },
  'tl-clear': function(){
    tlQuery = '';
    tlMonthsShown = 2;
    var inp = $('#tlSearch');
    if(inp) inp.value = '';
    var wrap = $('.tl-search-wrap');
    if(wrap){ var c = $('.tl-search-clear', wrap); if(c) c.remove(); }
    var box = $('#tlList');
    if(box) box.innerHTML = tlListHtml();
    var cnt = $('#tlCount');
    if(cnt) cnt.textContent = tlCountText(tlFiltered(allEvents()).length);
    if(inp) inp.focus();
  },
  'tl-reset': function(){
    /* 空态里的一键重置：清关键词并回到「全部」类型 */
    tlFilter = 'all';
    tlQuery = '';
    tlMonthsShown = 2;
    var inp = $('#tlSearch');
    if(inp) inp.value = '';
    $$('.tl-chip').forEach(function(b){
      b.classList.toggle('on', b.dataset.v === 'all');
    });
    renderTlList();
  },
  /* 展开更早：每次多放 3 个月，放下为止 */
  'tl-more': function(){
    tlMonthsShown += 3;
    renderTlList();
  },

  /* ---- 长按记录弹出的快捷操作 ---- */
  'tl-edit': function(el){
    openRecordForm(el.dataset.kind, el.dataset.id, false);
  },
  'tl-dup': function(el){
    openRecordForm(el.dataset.kind, el.dataset.id, true);
  },
  'tl-del': function(el){
    var kind = el.dataset.kind, rid = el.dataset.id;
    var label = kind === 'lab' ? '血值记录'
              : kind === 'weight' ? '体重记录'
              : kind === 'feeling' ? '感受记录'
              : '产检记录';
    confirmSheet('删除' + label,
      '删除后无法恢复' + (kind === 'exam' ? '，这条记录的报告照片也会一并移除' : '') + '，确定吗？',
      '删除',
      function(){
        if(kind === 'feeling'){
          if(removeLog(rid)){ render(); toast('已删除'); }
          return;
        }
        if(kind === 'lab')         state.labs    = state.labs.filter(function(x){ return x.id !== rid; });
        else if(kind === 'weight') state.weights = state.weights.filter(function(x){ return x.id !== rid; });
        else{
          state.exams = state.exams.filter(function(x){ return x.id !== rid; });
          setFollowUp(rid, null);   /* 复查挂在产检 id 上，记录删了也要一起清掉 */
        }
        saveState(); render(); toast('已删除');
      }, true);
  },

  /* ---- 孕周卡片 ---- */
  'week-card': function(){
    openWeekCard();
  },
  'week-card-save': function(){
    if(!weekCardData){ toast('卡片还没生成'); return; }
    var g = gestAge(todayStr());
    var name = '好孕周卡-第' + (g ? g.w : '') + '周-' + todayStr() + '.png';
    closeSheet();
    setTimeout(function(){ saveImage(name, weekCardData); }, 160);
  },

  /* ---- 产检小结长图 ---- */
  'exam-summary-open': function(){
    openExamSummary();
  },
  'exam-summary-save': function(){
    if(!examSummaryData){ toast('小结还没生成'); return; }
    var fname = '产检小结-' + todayStr() + '.png';
    closeSheet();
    setTimeout(function(){ saveImage(fname, examSummaryData); }, 160);
  },

  /* ---- 孕期输出：入院待产一页纸 / 阶段回顾长图 ---- */
  'birth-sheet-open': function(){
    openBirthSheet();
  },
  'birth-sheet-save': function(){
    if(!birthSheetData){ toast('一页纸还没生成'); return; }
    var fname = '入院待产一页纸-' + todayStr() + '.png';
    closeSheet();
    setTimeout(function(){ saveImage(fname, birthSheetData); }, 160);
  },
  'stage-review-open': function(){
    openStageReview();
  },
  'stage-review-save': function(){
    if(!stageReviewData){ toast('回顾还没生成'); return; }
    var fname = '孕期回顾-' + todayStr() + '.png';
    closeSheet();
    setTimeout(function(){ saveImage(fname, stageReviewData); }, 160);
  },

  /* ---- 通用弹层 ---- */
  'close-sheet': function(){
    closeSheet();
  },
  'sheet-submit': function(){
    if(typeof sheetSubmit === 'function'){
      var ok = sheetSubmit();
      if(ok !== false) closeSheet();
    }
  },

  /* ---- 档案 ---- */
  'edit-profile': function(){
    closeSheet();
    setTimeout(openProfileForm, 120);
  },
  'save-profile': function(){
    if(typeof sheetSubmit === 'function' && sheetSubmit() !== false) closeSheet();
  },

  /* ---- 档案：日期选择 ---- */
  'pick-lmp': function(){
    openDatePicker($('#fLmp').value, function(v){
      $('#fLmp').value = v;
      if(v) $('#fEdd').value = n2d(d2n(v) + 280 * DAY);
    });
  },
  'pick-edd': function(){
    openDatePicker($('#fEdd').value, function(v){
      $('#fEdd').value = v;
      if(v) $('#fLmp').value = n2d(d2n(v) - 280 * DAY);
    });
  },
  /* ---- 其它表单日期（血值/体重/产检）通用 ---- */
  'pick-date': function(el){
    var tgt = el.dataset.target;
    if(!tgt) return;
    var inp = document.getElementById(tgt);
    if(!inp) return;
    openDatePicker(inp.value, function(v){
      inp.value = v;
      /* 体重表单的推荐增重区间跟着所选日期走，改日期后立即刷新 */
      if(tgt === 'wDate'){
        var hint = document.getElementById('wHint');
        if(hint) hint.innerHTML = weightGainHintHtml(v);
      }
    });
  },

  /* ---- 日期选择器内部（日历式） ---- */
  'dp-prev-year': function(){
    pickDateY--;
    renderDatePicker();
  },
  'dp-next-year': function(){
    pickDateY++;
    renderDatePicker();
  },
  'dp-prev': function(){
    if(pickDateMode === 'month'){ pickDateY--; }
    else if(--pickDateM < 1){ pickDateM = 12; pickDateY--; }
    renderDatePicker();
  },
  'dp-next': function(){
    if(pickDateMode === 'month'){ pickDateY++; }
    else if(++pickDateM > 12){ pickDateM = 1; pickDateY++; }
    renderDatePicker();
  },
  'dp-toggle': function(){
    pickDateMode = pickDateMode === 'month' ? 'day' : 'month';
    renderDatePicker();
  },
  'dp-month': function(el){
    pickDateM = +el.dataset.v;
    pickDateMode = 'day';
    renderDatePicker();
  },
  'dp-day': function(el){
    pickDateD = +el.dataset.v;
    renderDatePicker();
  },
  'dp-today': function(){
    var t = todayStr().split('-');
    pickDateY = +t[0]; pickDateM = +t[1]; pickDateD = +t[2];
    pickDateMode = 'day';
    renderDatePicker();
  },
  'pick-date-ok': function(){
    var val = pickDateVal();
    var cb = pickDateCb;
    closePickSheet();
    if(typeof cb === 'function') cb(val);
  },

  /* ---- 档案：地区选择（单字段，省 → 市联动） ---- */
  'pick-region': function(){
    openRegionPicker($('#fProvince').value, $('#fCity').value, function(pv, c){
      $('#fProvince').value = pv || '';
      $('#fCity').value = c || '';
      $('#fRegion').value = regionText(pv, c);
    });
  },

  /* ---- 地区选择器内部 ---- */
  'pick-prov': function(el){
    pickProvince = el.dataset.v || '';
    pickCity = '';
    pickRegionPhase = 'city';
    var list = REGION_CITIES[pickProvince] || [];
    /* 直辖市/只有一个城市时直接选中，减少一步 */
    if(list.length === 1){ pickCity = list[0]; }
    renderRegionPicker();
  },
  'pick-city-sel': function(el){
    pickCity = el.dataset.v || '';
    renderRegionPicker();
  },
  'pick-back': function(){
    pickRegionPhase = 'province';
    renderRegionPicker();
  },
  'pick-region-ok': function(){
    var pv = pickProvince, c = pickCity, cb = pickRegionCb;
    closePickSheet();
    if(typeof cb === 'function') cb(pv, c);
  },
  /* ---- 产检表单：检查项目选择（单选卡片，复用二级弹层） ---- */
  'pick-exam-type': function(el){
    openExamTypePicker(el.dataset.type || '', function(key){
      el.dataset.type = key;
      el.value = examTypeText(key);
      rebuildExamItems(key);
    });
  },
  'pick-etype-sel': function(el){
    var key = el.dataset.v;
    var cb = pickExamCb;
    closePickSheet();
    if(typeof cb === 'function') cb(key);
  },
  'close-pick-sheet': function(){
    closePickSheet();
  },

  /* ---- 指标页：分段切换 ---- */
  'pane': function(el){
    var wasMetrics = (currentTab === 'metrics');
    metricPane = el.dataset.pane || 'lab';
    currentTab = 'metrics';
    render();
    if(!wasMetrics) window.scrollTo({ top: 0, behavior: 'smooth' });
  },
  'goto-weight': function(){
    metricPane = 'weight';
    currentTab = 'metrics';
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },
  /* ---- 关键指标：切换指标（只重绘页面，保持当前滚动位置） ---- */
  'key-metric': function(el){
    keyMetricK = el.dataset.v || 'hb';
    render();
  },

  /* ---- 体重 ---- */
  'add-weight': function(){
    openWeightForm(null);
  },
  'save-weight': function(){
    if(typeof sheetSubmit === 'function' && sheetSubmit() !== false) closeSheet();
  },
  'edit-weight': function(el){
    var id = el.dataset.id;
    var w = null;
    for(var i = 0; i < state.weights.length; i++){
      if(state.weights[i].id === id){ w = state.weights[i]; break; }
    }
    if(w) openWeightForm(w);
  },
  'del-weight': function(el){
    var wid = el.dataset.id;
    confirmSheet('删除体重记录', '删除后无法恢复，确定删除这条体重记录吗？', '删除', function(){
      state.weights = state.weights.filter(function(w){ return w.id !== wid; });
      saveState(); render(); toast('已删除');
    }, true);
  },

  /* ---- 血值 ---- */
  'add-lab': function(){
    openLabForm(null);
  },
  'save-lab': function(){
    if(typeof sheetSubmit === 'function' && sheetSubmit() !== false) closeSheet();
  },
  'edit-lab': function(el){
    var id = el.dataset.id;
    var l = null;
    for(var i = 0; i < state.labs.length; i++){ if(state.labs[i].id === id){ l = state.labs[i]; break; } }
    if(l) openLabForm(l);
  },
  'del-lab': function(el){
    var lid = el.dataset.id;
    confirmSheet('删除血值记录', '删除后无法恢复，确定删除这条血值记录吗？', '删除', function(){
      state.labs = state.labs.filter(function(l){ return l.id !== lid; });
      saveState(); render(); toast('已删除');
    }, true);
  },

  /* ---- 产检 ---- */
  'add-exam': function(){
    openExamForm(null, null);
  },
  'add-exam-type': function(el){
    openExamForm(null, el.dataset.type);
  },

  /* ---- 录入效率：模板 / 批量归档 / 再记一条 / 沿用上次数值 ---- */
  'exam-tpl-open': function(){
    openExamTplPicker();
  },
  'exam-tpl-apply': function(el){
    applyExamTplAction(el.dataset.kind, el.dataset.id);
  },
  'exam-tpl-save-open': function(){
    openExamTplSave();
  },
  'exam-tpl-save': function(){
    saveExamTplFromForm();
  },
  'exam-tpl-del': function(el){
    deleteExamTpl(el.dataset.id);
  },
  'archive-open': function(){
    openArchiveSheet();
  },
  'archive-pick': function(){
    $('#archiveInput').click();
  },
  'archive-type': function(el){
    var idx = +el.dataset.idx;
    var s = archiveShots[idx];
    if(!s) return;
    openExamTypePicker(s.type, function(key){
      s.type = key;
      renderArchiveList();
    });
  },
  'archive-del': function(el){
    archiveShots.splice(+el.dataset.idx, 1);
    renderArchiveList();
  },
  'archive-save': function(){
    saveArchive();
  },
  'copy-exam': function(el){
    var rec = null;
    for(var i = 0; i < state.exams.length; i++){
      if(state.exams[i].id === el.dataset.id){ rec = state.exams[i]; break; }
    }
    closeSheet();
    if(rec) setTimeout(function(){ openExamForm(null, null, null, rec); }, 140);
  },
  'lab-fill-last': function(){
    var last = lastLab();
    if(!last) return;
    $('#labHcg').value = num(last.hcg) ? num(last.hcg) : '';
    $('#labProg').value = num(last.prog) ? num(last.prog) : '';
    toast('已填入上次数值，请核对');
  },
  'weight-fill-last': function(){
    var last = lastWeight();
    if(!last) return;
    $('#wKg').value = num(last.kg) ? num(last.kg) : '';
    toast('已填入上次数值，请核对');
  },
  'save-exam': function(){
    if(typeof sheetSubmit === 'function' && sheetSubmit() !== false) closeSheet();
  },
  'edit-exam': function(el){
    var id = el.dataset.id;
    var ex = null;
    for(var i = 0; i < state.exams.length; i++){ if(state.exams[i].id === id){ ex = state.exams[i]; break; } }
    closeSheet();
    if(ex) setTimeout(function(){ openExamForm(ex, null); }, 130);
  },
  'view-exam': function(el){
    openExamDetail(el.dataset.id);
  },
  'del-exam': function(el){
    var eid = el.dataset.id;
    confirmSheet('删除产检记录',
      '删除后无法恢复，这条记录的报告照片也会一并移除，确定吗？',
      '删除',
      function(){
        state.exams = state.exams.filter(function(x){ return x.id !== eid; });
        setFollowUp(eid, null);
        saveState(); render(); toast('已删除');
      },
      true,
      /* 取消时回到刚才那条记录详情 */
      function(){ setTimeout(function(){ openExamDetail(eid); }, 220); });
  },

  /* ---- 产检报告照片 ---- */
  'pick-shot': function(){
    $('#shotInput').click();
  },
  'take-shot': function(){
    $('#camInput').click();
  },
  'del-shot': function(el){
    var i = parseInt(el.dataset.idx, 10);
    if(!isNaN(i)) tempImages.splice(i, 1);
    renderShotList();
  },
  'open-shot': function(el){
    var ex = findExam(el.dataset.exam);
    if(ex && ex.images && ex.images.length){
      openLightbox(ex.images, parseInt(el.dataset.idx, 10) || 0);
    }
  },
  'close-lightbox': function(){
    closeLightbox();
  },
  'lb-prev': function(){
    if(lbIdx > 0){ lbIdx--; showLightbox(); }
  },
  'lb-next': function(){
    if(lbIdx < lbList.length - 1){ lbIdx++; showLightbox(); }
  },

  /* ---- 产检指标项行 ---- */
  'add-item': function(){
    var box = $('#itemRows');
    if(!box) return;
    var tmp = document.createElement('div');
    tmp.innerHTML = itemRowHtml({ n:'', v:'', u:'' });
    box.appendChild(tmp.firstChild);
  },
  'del-item': function(el){
    var row = el.closest('.item-row');
    if(row) row.remove();
  },
  'clear-fu-date': function(){
    var inp = $('#exFuDate');
    if(inp) inp.value = '';
  },

  /* ---- 导入导出 ---- */
  'export-json': function(){
    openExportChoice();
  },
  'export-json-light': function(){
    closeSheet();
    setTimeout(function(){ exportJson(false); }, 180);
  },
  'export-json-full': function(){
    closeSheet();
    /* 等弹层收起动画走完再干重活，否则关闭会卡在半路 */
    setTimeout(function(){ exportJsonFull(); }, 180);
  },
  'export-csv': function(){
    exportCsv();
  },
  'export-photos': function(){
    var st = photoStats();
    if(!st.count){ toast('还没有报告照片'); return; }
    if(!window.AndroidBridge || typeof window.AndroidBridge.exportPhotos !== 'function'){
      toast('此功能需要在安卓 App 中使用');
      return;
    }
    confirmSheet('导出报告照片',
      '把 ' + st.count + ' 张报告照片写入系统相册「好孕日记」，已在相册里的会自动跳过。',
      '开始导出', function(){
        toast('正在导出…');
        /* 导出是同步 IO，先让 toast 画出来 */
        setTimeout(function(){
          var r = null;
          try{ r = JSON.parse(window.AndroidBridge.exportPhotos()); }catch(err){}
          if(!r){ toast('导出失败，请重试'); return; }
          if(!r.total){ toast('没有可导出的照片文件'); return; }
          var msg = '已导出 ' + r.ok + ' 张到相册';
          if(r.skip) msg += '，相册已有 ' + r.skip + ' 张';
          if(r.fail) msg += '，失败 ' + r.fail + ' 张';
          toast(msg);
        }, 80);
      });
  },
  'import-json': function(){
    $('#fileInput').click();
  },
  'import-ok': function(){
    doImport();
  },

  /* ---- 体积 / 自动备份 / 换机引导 ---- */
  'auto-restore': function(el){
    restoreAutoBackup(el.dataset.name);
  },
  'switch-phone': function(){
    openSwitchPhone();
  },
  'switch-phone-export': function(){
    closeSheet();
    setTimeout(function(){ exportJsonFull(); }, 180);
  },
  'switch-phone-import': function(){
    closeSheet();
    setTimeout(function(){ $('#fileInput').click(); }, 180);
  },

  /* ---- 设置：清空 ---- */
  'clear-all': function(){
    confirmSheet('清空数据',
      '会删除所有血值、体重、产检记录、补剂打卡、待产包勾选、身体感受与报告照片，且无法恢复。医院信息、档案与自定义补剂/待产包条目会保留。建议先导出备份。',
      '确认清空', function(){
        state.labs = [];
        state.weights = [];
        state.exams = [];
        state.followUps = {};
        state.supplements.days = {};
        state.deliveryBag.checked = {};
        replaceLogsState([]);
        saveState();
        render();
        toast('数据已清空');
      }, true);
  },

  /* ---- 二次确认弹层：确定 ---- */
  'confirm-yes': function(){
    var cb = confirmCb;
    confirmCb = null;
    confirmCancelCb = null;
    closeSheet();
    if(typeof cb === 'function') cb();
  },

  /* ---- 待产页分段 ---- */
  'birth-pane': function(el){
    birthPane = el.dataset.pane || 'dad';
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  /* ---- 医院信息卡（待产页第三分段 / 首页入口） ---- */
  'goto-hospital': function(){
    birthPane = 'hospital';
    currentTab = 'birth';
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },
  'edit-hospital': function(){
    openHospitalForm();
  },
  'save-hospital': function(){
    if(typeof sheetSubmit === 'function' && sheetSubmit() !== false) closeSheet();
  },

  /* ---- 爸爸清单 ---- */
  'toggle-dad': function(el){
    var key = el.dataset.id;
    if(state.dadTasks[key]) delete state.dadTasks[key];
    else state.dadTasks[key] = true;
    saveState();
    render();
  },
  'reset-dad': function(){
    openSheet(
      '重置清单',
      '<p style="font-size:14px;color:var(--ink2);line-height:1.7;margin:2px 0 0">确定清空全部勾选，重新开始吗？此操作不可恢复。</p>',
      '<button class="btn btn-danger btn-block" data-act="sheet-submit">确定重置</button>'
    );
    sheetSubmit = function(){
      state.dadTasks = {};
      saveState();
      closeSheet();
      render();
      toast('已重置');
    };
  },

  /* ---- 示例数据 ---- */
  'load-demo': function(){
    loadDemo();
  }
};

/* ---- 统一的点击分发：认领 data-act，查表执行 ---- */
document.addEventListener('click', function(e){
  /* 长按触发后，手指抬起时 WebView 会补发一次 click（常落在刚弹出的遮罩上），直接忽略 */
  if(lpFiredAt && Date.now() - lpFiredAt < 450){ lpFiredAt = 0; return; }
  var el = e.target.closest('[data-act]');
  if(!el) return;
  var fn = ACTS[el.dataset.act];
  if(typeof fn === 'function') fn(el, e);
});

$('#fileInput').addEventListener('change', function(e){
  var f = e.target.files && e.target.files[0];
  if(f) importJson(f);
  e.target.value = '';
});

/* 选图 / 拍照 */
$('#shotInput').addEventListener('change', function(e){
  handleShotFiles(e.target.files);
  e.target.value = '';
});
$('#camInput').addEventListener('change', function(e){
  handleShotFiles(e.target.files);
  e.target.value = '';
});

/* 批量归档选图：不走表单的 tempImages，单独一串 */
$('#archiveInput').addEventListener('change', function(e){
  handleArchiveFiles(e.target.files);
  e.target.value = '';
});

/* 点空白处关闭大图 */
$('#lightbox').addEventListener('click', function(e){
  if(e.target === this) closeLightbox();
});

/* 键盘：Esc 关闭弹层 / 左右切换大图 */
document.addEventListener('keydown', function(e){
  if(e.key === 'Escape'){
    if($('#lightbox').classList.contains('on')) closeLightbox();
    else closeSheet();
  }else if($('#lightbox').classList.contains('on')){
    if(e.key === 'ArrowLeft' && lbIdx > 0){ lbIdx--; showLightbox(); }
    if(e.key === 'ArrowRight' && lbIdx < lbList.length - 1){ lbIdx++; showLightbox(); }
  }
});

/* ==================================================================
   15. 启动
   ================================================================== */
applyFontLevel();
render();

/* 图表交互在渲染后延迟绑定（此时 canvas 已插入 DOM） */
var _origRender = render;
render = function(){
  _origRender();
  if(currentTab === 'metrics'){
    setTimeout(function(){
      if(metricPane === 'weight') bindWeightChartEvents();
      else bindChartEvents();
    }, 60);
  }
};

/* 首屏稳定后再检查自动备份：满足 7 天且本机有记录才静默补一份 */
maybeAutoBackup();

})();
