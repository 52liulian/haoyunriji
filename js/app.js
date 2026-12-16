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

