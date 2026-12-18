'use strict';
/* ==================================================================
   二期 · 孩子出生后记录：状态查询与周期计算
   —— 所有展示只陈述事实与数值，不下结论、不做提醒。
   ================================================================== */

var BABY_KINDS = ['feed', 'sleep', 'diaper', 'jaundice', 'growth', 'vaccine'];

var BABY_KIND_LABELS = {
  feed: '喂养', sleep: '睡眠', diaper: '大小便',
  jaundice: '黄疸', growth: '身长体重', vaccine: '疫苗'
};

/* 时间线圆点配色：沿用孕期页的 dot 语言，新增 blue / plum 两色 */
var BABY_KIND_DOTS = {
  feed: 'mint', sleep: 'blue', diaper: 'amber',
  jaundice: 'plum', growth: 'mint', vaccine: 'felt'
};

/**
 * 是否为真实存在的公历日期（YYYY-MM-DD，且回读一致）。
 * 借用 d2n/n2d 的 UTC 换算，2 月 30 日这类日期会因回读不一致被判为非法。
 *
 * @param {string} s 待校验字符串
 * @returns {boolean} 合法返回 true
 */
function isDateStr(s){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
  var n = d2n(s);
  if(isNaN(n)) return false;
  return n2d(n) === String(s);
}

/**
 * 日期按自然月偏移，月末自动收敛到目标月最后一天。
 * 例：2026-08-31 + 6 个月 → 2027-02-28。
 *
 * @param {string} s 起始日期 YYYY-MM-DD
 * @param {number} n 偏移月数
 * @returns {string} 目标日期 YYYY-MM-DD；入参非法时返回空串
 */
function addMonths(s, n){
  if(!isDateStr(s)) return '';
  var p = String(s).split('-').map(Number);
  var total = (p[1] - 1) + n;
  var y = p[0] + Math.floor(total / 12);
  var m = ((total % 12) + 12) % 12;
  var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  var d = Math.min(p[2], last);
  return y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
}

/** 已设置的出生日期；未设置或无效应返回空串 */
function babyBirthDate(){
  var b = state.baby && state.baby.birthDate;
  return isDateStr(b) ? b : '';
}

/** 宝贝昵称；未设置返回空串 */
function babyNickname(){
  var n = state.baby && state.baby.nickname;
  return n ? String(n) : '';
}

/**
 * 出生日期是否有效：真实日期且不晚于今天。
 * 设置完成状态完全由它派生，不额外存标志位。
 *
 * @returns {boolean} 有效返回 true
 */
function babyBirthValid(){
  var b = state.baby && state.baby.birthDate;
  if(!isDateStr(b)) return false;
  return b <= todayStr();
}

/**
 * 记录周期：出生当天起，到满 6 个月对应日的前一天止。
 * 满 6 个月对应日当天起视为「超过 6 个月」。
 *
 * @returns {Object|null} {birth, end, days, over}；未设置出生日期时返回 null
 */
function babyPeriod(){
  var birth = babyBirthDate();
  if(!birth) return null;
  var end = n2d(d2n(addMonths(birth, 6)) - DAY);
  var today = todayStr();
  return {
    birth: birth,
    end: end,
    days: Math.round((d2n(today) - d2n(birth)) / DAY),
    over: today > end
  };
}

/**
 * 某天是出生后第几天。
 *
 * @param {string} dateStr 目标日期
 * @returns {number|null} 天数；出生日期未设置时返回 null
 */
function babyAgeDays(dateStr){
  var birth = babyBirthDate();
  if(!birth) return null;
  return Math.round((d2n(dateStr || todayStr()) - d2n(birth)) / DAY);
}

/**
 * 自然月龄文案：满 1 个月当日才显示 1 个月，满 6 个月当天起显示「6 个月以上」。
 *
 * @param {string} dateStr 目标日期
 * @returns {string} 形如「3 个月」「0 个月」「6 个月以上」
 */
function babyMonthText(dateStr){
  var birth = babyBirthDate();
  if(!birth) return '';
  var d = dateStr || todayStr();
  if(d < birth) return '出生前';
  var m = 0;
  while(m < 24 && addMonths(birth, m + 1) <= d) m++;
  return m >= 6 ? '6 个月以上' : (m + ' 个月');
}

/**
 * 时间线里的一行日期说明：月日 + 出生第几天。
 *
 * @param {string} dateStr 目标日期
 * @returns {string} 形如「12月5日 · 出生第 42 天」
 */
function babyAgeText(dateStr){
  var days = babyAgeDays(dateStr);
  if(days === null) return fmtCN(dateStr);
  return fmtCN(dateStr) + ' · 出生第 ' + days + ' 天';
}

/* ---------------- 记录读写 ---------------- */

/** 全部出生后记录（原数组，勿直接改结构） */
function babyRecords(){
  return (state.baby && Array.isArray(state.baby.records)) ? state.baby.records : [];
}

/** 倒序记录：日期 → 时间 → 创建时间 */
function babySorted(){
  return babyRecords().slice().sort(function(a, b){
    var c = String(b.date).localeCompare(String(a.date));
    if(c !== 0) return c;
    var t = String(b.time || '').localeCompare(String(a.time || ''));
    if(t !== 0) return t;
    return (b.created || 0) - (a.created || 0);
  });
}

/** 某类记录（倒序） */
function babyOfKind(kind){
  return babySorted().filter(function(r){ return r.kind === kind; });
}

/** 某一天的记录（倒序） */
function babyRecordsOn(dateStr){
  return babySorted().filter(function(r){ return r.date === dateStr; });
}

/** 按 id 找一条记录，找不到返回 null */
function babyFind(id){
  var arr = babyRecords();
  for(var i = 0; i < arr.length; i++){ if(arr[i].id === id) return arr[i]; }
  return null;
}

/**
 * 新增一条记录并立即落库。
 *
 * @param {string} kind 记录类型（BABY_KINDS 之一）
 * @param {string} date 记录日期 YYYY-MM-DD
 * @param {string} time 记录时间 HH:MM，可空
 * @param {Object} payload 该类型的字段
 * @returns {Object} 新记录
 */
function babyAddRecord(kind, date, time, payload){
  var rec = {
    id: uid(),
    kind: kind,
    date: date,
    time: time || '',
    payload: payload || {},
    created: Date.now()
  };
  state.baby.records.push(rec);
  saveState();
  return rec;
}

/**
 * 覆盖一条已有记录（按 id 匹配）并落库。
 *
 * @param {Object} rec 已合并新字段的记录
 * @returns {boolean} 是否更新成功
 */
function babyPatchRecord(rec){
  var arr = babyRecords();
  for(var i = 0; i < arr.length; i++){
    if(arr[i].id === rec.id){ arr[i] = rec; saveState(); return true; }
  }
  return false;
}

/**
 * 删除一条记录并落库。
 *
 * @param {string} id 记录 id
 * @returns {boolean} 是否删除成功
 */
function babyRemoveRecord(id){
  var arr = babyRecords();
  for(var i = 0; i < arr.length; i++){
    if(arr[i].id === id){
      arr.splice(i, 1);
      saveState();
      return true;
    }
  }
  return false;
}

/* ---------------- 时值与汇总 ---------------- */

/**
 * 'HH:MM' 转当天分钟数。
 *
 * @param {string} v 时间字符串
 * @returns {number|null} 分钟数；非法返回 null
 */
function babyHM(v){
  if(!/^\d{1,2}:\d{2}$/.test(String(v || ''))) return null;
  var p = String(v).split(':');
  var h = +p[0], m = +p[1];
  if(h > 23 || m > 59) return null;
  return h * 60 + m;
}

/**
 * 睡眠时长（分钟）：跨零点按开始日归档，结束早于开始视为跨天。
 * 只填开始不填结束视为「未记完」，按 0 计。
 *
 * @param {Object} p 睡眠 payload {start, end}
 * @returns {number} 分钟数
 */
function babySleepMinutes(p){
  if(!p) return 0;
  var s = babyHM(p.start), e = babyHM(p.end);
  if(s === null || e === null || s === e) return 0;
  var d = e - s;
  if(d < 0) d += 1440;
  return d;
}

/**
 * 分钟转「N 小时 M 分」。
 *
 * @param {number} min 分钟数
 * @returns {string} 展示文案
 */
function babyFmtMinutes(min){
  var m = Math.round(num(min));
  if(!m) return '0 分钟';
  var h = Math.floor(m / 60), rest = m % 60;
  if(!h) return rest + ' 分钟';
  return h + ' 小时' + (rest ? ' ' + rest + ' 分' : '');
}

/**
 * 一条大小便记录折算的总次数：新结构按小便 + 大便相加，旧结构回退到 count。
 *
 * @param {Object} p 记录 payload
 * @returns {number} 次数
 */
function babyDiaperCount(p){
  if(!p) return 1;
  var n = num(p.pee) + num(p.poop);
  if(n) return n;
  return num(p.count) || 1;
}

/**
 * 某天的汇总：喂养次数、母乳分钟、瓶喂+配方奶量、睡眠分钟、大小便次数。
 *
 * @param {string} dateStr 目标日期
 * @returns {Object} {feed, breastMin, bottleMl, sleepMin, diaper, jaundice}
 */
function babyDayStat(dateStr){
  var out = { feed: 0, breastMin: 0, bottleMl: 0, sleepMin: 0, diaper: 0, jaundice: 0 };
  babyRecordsOn(dateStr).forEach(function(r){
    var p = r.payload || {};
    if(r.kind === 'feed'){
      out.feed++;
      if(p.way === 'bottle' || p.way === 'formula') out.bottleMl += num(p.ml);
      else out.breastMin += num(p.minutes);
    }else if(r.kind === 'sleep'){
      out.sleepMin += babySleepMinutes(p);
    }else if(r.kind === 'diaper'){
      out.diaper += babyDiaperCount(p);
    }else if(r.kind === 'jaundice'){
      out.jaundice++;
    }
  });
  return out;
}

/**
 * 某类记录最近一条（倒序第一条），没有则返回 null。
 *
 * @param {string} kind 记录类型
 * @returns {Object|null} 记录对象
 */
function babyLatest(kind){
  var list = babyOfKind(kind);
  return list.length ? list[0] : null;
}

/* ---------------- 记录文案 ---------------- */

/** 喂养方式的中文名 */
function babyFeedWayLabel(k){
  for(var i = 0; i < BABY_FEED_WAYS.length; i++){
    if(BABY_FEED_WAYS[i].k === k) return BABY_FEED_WAYS[i].label;
  }
  return '喂养';
}

/**
 * 记录标题：类型名（喂养带方式）。
 *
 * @param {Object} r 记录对象
 * @returns {string} 标题文案
 */
function babyRecordTitle(r){
  var p = r.payload || {};
  if(r.kind === 'feed') return '喂养 · ' + babyFeedWayLabel(p.way);
  return BABY_KIND_LABELS[r.kind] || '记录';
}

/**
 * 记录一行摘要：只写数值与内容，不写判断。
 *
 * @param {Object} r 记录对象
 * @returns {string} 摘要文案
 */
function babyRecordSummary(r){
  var p = r.payload || {};
  if(r.kind === 'feed'){
    if(p.way === 'bottle' || p.way === 'formula'){
      return babyFeedWayLabel(p.way) + ' ' + (num(p.ml) ? num(p.ml) + ' ml' : '奶量未记');
    }
    var t = num(p.minutes) ? num(p.minutes) + ' 分钟' : '时长未记';
    return '母乳 ' + t + (p.side ? ' · ' + p.side : '');
  }
  if(r.kind === 'sleep'){
    var dur = babySleepMinutes(p);
    var span = (p.start || '--:--') + '–' + (p.end || '--:--');
    return span + (dur ? ' · ' + babyFmtMinutes(dur) : ' · 时长未记');
  }
  if(r.kind === 'diaper'){
    /* 小便 / 大便各自有次数，各成一段；旧记录只有 count 时回退成「分类 N 次」 */
    var seg = [];
    if(num(p.pee)) seg.push('小便 ' + num(p.pee) + ' 次');
    if(num(p.poop)) seg.push('大便 ' + num(p.poop) + ' 次');
    if(!seg.length) seg.push((p.kind || '大小便') + ' ' + (num(p.count) || 1) + ' 次');
    return seg.join(' · ') + (p.stool ? ' · ' + p.stool : '');
  }
  if(r.kind === 'jaundice'){
    var v = num(p.value);
    return (v ? v + ' mg/dL' : '数值未记') + (p.site ? ' · ' + p.site : '');
  }
  if(r.kind === 'growth'){
    var parts = [];
    if(num(p.kg)) parts.push('体重 ' + num(p.kg) + ' kg');
    if(num(p.cm)) parts.push('身长 ' + num(p.cm) + ' cm');
    return parts.length ? parts.join(' · ') : '数值未记';
  }
  if(r.kind === 'vaccine'){
    return (p.name || '疫苗') + (p.dose ? ' ' + p.dose : '');
  }
  return '';
}

/**
 * 关键词匹配文本：类型、摘要、备注、日期都参与匹配。
 *
 * @param {Object} r 记录对象
 * @returns {string} 小写文本
 */
function babySearchText(r){
  var p = r.payload || {};
  return [
    BABY_KIND_LABELS[r.kind] || '',
    babyRecordTitle(r),
    babyRecordSummary(r),
    p.note || '',
    r.date || ''
  ].join(' ').toLowerCase();
}

/* ---------------- 疫苗计划 ---------------- */

/**
 * 疫苗计划行：建议日期按出生日期 + 月龄推算，已完成取第一条同 key 的记录。
 *
 * @returns {Array<Object>} [{v, due, rec}]
 */
function babyVaccineRows(){
  var birth = babyBirthDate();
  var done = babyOfKind('vaccine');
  return BABY_VACCINES.map(function(v){
    var rec = null;
    for(var i = 0; i < done.length; i++){
      if(done[i].payload && done[i].payload.key === v.key){ rec = done[i]; break; }
    }
    return { v: v, due: birth ? addMonths(birth, v.at) : '', rec: rec };
  });
}

/**
 * 建议日期的相对说法（只述天数，不判断早晚）。
 *
 * @param {string} dateStr 建议日期
 * @returns {string} 形如「还有 12 天」「就是今天」「已过 5 天」
 */
function babyDueText(dateStr){
  if(!isDateStr(dateStr)) return '';
  var d = Math.round((d2n(dateStr) - d2n(todayStr())) / DAY);
  if(d === 0) return '就是今天';
  if(d > 0) return '还有 ' + d + ' 天';
  return '已过 ' + (-d) + ' 天';
}

/**
 * 导出出生后记录为 CSV 表格。
 * 列：类型 / 日期 / 出生天数 / 时间 / 内容 / 备注，按日期倒序；空内容导出空串。
 *
 * @returns {void}
 */
function exportBabyCsv(){
  var list = babySorted();
  if(!list.length){ toast('还没有出生后记录'); return; }

  var rows = [['类型', '日期', '出生天数', '时间', '内容', '备注']];
  list.forEach(function(r){
    var days = babyAgeDays(r.date);
    rows.push([
      BABY_KIND_LABELS[r.kind] || r.kind,
      r.date,
      days === null ? '' : days,
      r.time || '',
      babyRecordSummary(r),
      (r.payload && r.payload.note) || ''
    ]);
  });

  var csv = rows.map(function(cols){
    return cols.map(function(c){
      return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"';
    }).join(',');
  }).join('\r\n');

  if(!download('好孕日记-出生后记录-' + todayStr() + '.csv', csv, 'text/csv;charset=utf-8')){
    toast('表格已导出');
  }
}

/* ==================================================================
   二期 · 出生后记录：四个 Tab 的视图渲染
   —— 页面只呈现记录与数值，不出现「正常 / 异常」这类判断。
   ================================================================== */

var babyTab = 'today';        /* today | trend | vaccine | timeline | settings */
var babyTlFilter = 'all';     /* all | feed | sleep | diaper | jaundice | growth | vaccine */
var babyTlQuery = '';
var babyTlDay = '';           /* 按日视图选中日期，空串表示全部日期 */
var babyTlMonths = 2;         /* 时间线首屏展开的月份数 */
var babyChartHits = [];       /* 趋势图柱子的命中区间，用于点图下钻 */

/**
 * 空态卡片：与孕期页同款结构（孕期页的 emptyCard 在另一个产物里，这里自带一份）。
 *
 * @param {Object} o {title, desc, action:{label, act}}
 * @returns {string} HTML
 */
function babyEmptyCard(o){
  var a = (o && o.action) || null;
  return '<div class="card"><div class="empty"><div class="ico">◌</div>'
    +  '<p>' + esc((o && o.title) || '') + (o && o.desc ? '<br>' + esc(o.desc) : '') + '</p>'
    +  (a
        ? '<button class="btn btn-ghost" data-act="' + esc(a.act) + '">' + esc(a.label) + '</button>'
        : '')
    +  '</div></div>';
}

/**
 * 整页重绘：按 babyTab 渲染 main，并同步 Tab 高亮。
 *
 * @returns {void}
 */
function babyRender(){
  var main = $('#main');
  if(!main) return;
  var html;
  if(babyTab === 'trend')         html = babyViewTrend();
  else if(babyTab === 'vaccine')  html = babyViewVaccine();
  else if(babyTab === 'timeline') html = babyViewTimeline();
  else if(babyTab === 'settings') html = babyViewSettings();
  else                            html = babyViewToday();

  main.innerHTML = html;
  babyUpdateTabs();

  if(babyTab === 'trend') requestAnimationFrame(babyDrawTrends);
}

/**
 * Tab 高亮同步；停留在设置页时隐藏齿轮，避免重复入口。
 *
 * @returns {void}
 */
function babyUpdateTabs(){
  $$('#tabbar button').forEach(function(b){
    b.classList.toggle('active', b.dataset.tab === babyTab);
  });
  var gear = $('#topGear');
  if(gear) gear.classList.toggle('hidden', babyTab === 'settings');
}

/* ---------------- 未设置出生信息 ---------------- */

/**
 * 未设置出生日期时的引导卡：页面其它内容都不显示，避免出现 0 值假数据。
 *
 * @returns {string} HTML
 */
function babySetupCard(){
  return '<div class="hero hero-empty" style="margin-top:6px">'
       +   '<h2>先填写孩子出生日期</h2>'
       +   '<p>填好后按出生天数记录喂养、睡眠、大小便、黄疸、身长体重与疫苗</p>'
       +   '<button class="btn btn-primary" data-act="edit-birth">填写出生日期</button>'
       + '</div>'
       + '<p class="placeholder-note" style="margin-top:16px;text-align:center">'
       +   '出生日期只用来算天数与月龄，随时可以改。</p>';
}

/* ---------------- 今天 ---------------- */

/**
 * 今天 Tab：日龄、周期提示、今日摘要、最近测量、最近记录。
 *
 * @returns {string} HTML
 */
function babyViewToday(){
  if(!babyBirthValid()) return babySetupCard();

  var p = babyPeriod();
  var today = todayStr();
  var s = babyDayStat(today);
  var total = babyRecords().length;
  var pct = p.days <= 0 ? 0 : clamp(p.days / Math.max(1, Math.round((d2n(p.end) - d2n(p.birth)) / DAY) + 1) * 100, 0, 100);

  var html = '<div class="hero">'
           +   '<div class="hero-top">'
           +     '<span class="pill">' + (p.over ? '记录期已结束' : '出生第 ' + p.days + ' 天') + '</span>'
           +     '<span class="hero-date">' + fmtCN(today) + '</span>'
           +   '</div>'
           +   '<div class="hero-week"><b>' + Math.max(0, p.days) + '</b> 天</div>'
           /* 孩子已经出生，头部只留月龄和出生日期，不再提周期 / 预产期 */
           +   '<div class="hero-meta">' + babyMonthText(today) + ' · ' + p.birth + ' 出生</div>'
           +   '<div class="hero-bar"><i style="width:' + pct.toFixed(1) + '%"></i></div>'
           +   '<div class="hero-foot"><span>宝宝成长</span><span>' + Math.round(pct) + '%</span></div>'
           + '</div>';

  if(p.over){
    html += '<div class="card" style="margin-top:12px">'
         +   '<div class="item"><span class="dot gray"></span>'
         +     '<div class="item-main"><div class="item-title"><b>出生已超过 6 个月</b></div>'
         +       '<div class="item-sub">记录期已结束，不再提供新增记录入口；已有记录仍可查看、编辑与删除。</div>'
         +     '</div></div></div>';
  }

  /* --- 今日摘要 --- */
  html += '<div class="sec-title"><h3>今日摘要</h3>'
       +   '<button class="link" data-act="btab" data-tab="timeline">时间线 ›</button></div>';

  if(!babyRecordsOn(today).length){
    html += babyEmptyCard({
      title: '今天还没有记录',
      desc: '点下面的加号，记一条喂养或睡眠',
      action: p.over ? null : { label: '记第一条', act: 'bquick-add' }
    });
  }else{
    html += '<div class="card"><div class="mini-grid three">'
         +    '<div class="mini"><span>喂养</span><b>' + s.feed + '</b>'
         +      '<small>母乳 ' + s.breastMin + ' 分 · 奶瓶 ' + s.bottleMl + ' ml</small></div>'
         +    '<div class="mini"><span>睡眠</span><b>' + (s.sleepMin ? (s.sleepMin / 60).toFixed(1).replace(/\.0$/, '') : '0') + '</b>'
         +      '<small>小时</small></div>'
         +    '<div class="mini"><span>大小便</span><b>' + s.diaper + '</b>'
         +      '<small>次</small></div>'
         +  '</div></div>';
  }

  /* --- 最近测量：只给数值与日期 --- */
  var jaun = babyLatest('jaundice');
  var grow = babyLatest('growth');
  if(jaun || grow){
    html += '<div class="sec-title"><h3>最近测量</h3>'
         +   '<button class="link" data-act="btab" data-tab="trend">趋势 ›</button></div>';
    html += '<div class="card"><div class="list">';
    if(jaun){
      html += '<div class="item">'
           +   '<span class="dot plum"></span>'
           +   '<div class="item-main"><div class="item-title"><b>黄疸经皮值</b></div>'
           +     '<div class="item-sub">' + (num(jaun.payload.value) ? num(jaun.payload.value) + ' mg/dL' : '数值未记')
           +       ' · ' + fmtCN(jaun.date) + (jaun.payload.site ? ' · ' + esc(jaun.payload.site) : '') + '</div>'
           +   '</div></div>';
    }
    if(grow){
      var gs = [];
      if(num(grow.payload.kg)) gs.push('体重 ' + num(grow.payload.kg) + ' kg');
      if(num(grow.payload.cm)) gs.push('身长 ' + num(grow.payload.cm) + ' cm');
      html += '<div class="item" style="margin-top:' + (jaun ? '12px' : '0') + '">'
           +   '<span class="dot mint"></span>'
           +   '<div class="item-main"><div class="item-title"><b>身长体重</b></div>'
           +     '<div class="item-sub">' + gs.join(' · ') + ' · ' + fmtCN(grow.date) + '</div>'
           +   '</div></div>';
    }
    html += '</div></div>';
  }

  /* --- 最近记录 --- */
  var recent = babySorted().slice(0, 3);
  if(recent.length){
    html += '<div class="sec-title"><h3>最近记录</h3>'
         +   '<button class="link" data-act="btab" data-tab="timeline">全部 ' + total + ' 条 ›</button></div>';
    html += '<div class="card"><div class="list">';
    recent.forEach(function(r){
      html += babyRowHtml(r);
    });
    html += '</div></div>';
  }

  html += '<p class="placeholder-note" style="margin-top:14px">这里只记录与呈现数值，不作判断。'
       +   '喂养量、睡眠时长与黄疸数值是否合适，请以医生意见为准。</p>';
  return html;
}

/**
 * 一行记录（圆点 + 标题 + 摘要）：今天页与时间线共用。
 *
 * @param {Object} r 记录对象
 * @returns {string} HTML
 */
function babyRowHtml(r){
  return '<div class="item">'
       +   '<span class="dot ' + (BABY_KIND_DOTS[r.kind] || 'gray') + '"></span>'
       +   '<div class="item-main">'
       +     '<div class="item-title"><b>' + esc(babyRecordTitle(r)) + '</b></div>'
       +     '<div class="item-sub">' + esc(babyRecordSummary(r)) + '</div>'
       +   '</div>'
       + '</div>';
}

/* ---------------- 趋势 ---------------- */

/**
 * 近 n 天的日期数组（升序，含今天）。
 *
 * @param {number} n 天数
 * @returns {Array<string>} YYYY-MM-DD 列表
 */
function babyLastDays(n){
  var out = [];
  var base = d2n(todayStr());
  for(var i = n - 1; i >= 0; i--) out.push(n2d(base - i * DAY));
  return out;
}

/**
 * 趋势 Tab：喂养次数、睡眠时长两条曲线 + 最近测量列表。
 *
 * @returns {string} HTML
 */
function babyViewTrend(){
  if(!babyBirthValid()) return babySetupCard();

  var html = '<div class="sec-title"><h3>近 14 天</h3>'
           +   '<span style="font-size:12px;color:var(--ink3)">点柱子看当天记录</span></div>';

  html += '<div class="card btrend">'
       +   '<div class="btrend-head"><b>喂养次数</b><span>次 / 天</span></div>'
       +   '<canvas class="btrend-canvas" id="babyFeedChart"></canvas>'
       + '</div>';

  html += '<div class="card btrend" style="margin-top:10px">'
       +   '<div class="btrend-head"><b>睡眠时长</b><span>小时 / 天</span></div>'
       +   '<canvas class="btrend-canvas" id="babySleepChart"></canvas>'
       + '</div>';

  /* --- 最近测量：黄疸、身长体重只做数值与差值 --- */
  var jauns = babyOfKind('jaundice');
  var grows = babyOfKind('growth');

  html += '<div class="sec-title"><h3>最近测量</h3></div>';
  if(!jauns.length && !grows.length){
    html += babyEmptyCard({
      title: '还没有测量记录',
      desc: '黄疸与身长体重记一次就会显示在这里',
      action: { label: '记录测量', act: 'bquick-add' }
    });
  }else{
    html += '<div class="card"><div class="list">';
    if(jauns.length){
      var j0 = jauns[0], j1 = jauns[1];
      var jv = num(j0.payload.value);
      var jd = (j1 && jv && num(j1.payload.value)) ? (jv - num(j1.payload.value)) : null;
      html += '<div class="item bmeasure">'
           +   '<span class="dot plum"></span>'
           +   '<div class="item-main">'
           +     '<div class="item-title"><b>黄疸经皮值</b>'
           +       '<span class="badge mute">' + fmtCN(j0.date) + '</span></div>'
           +     '<div class="item-sub">' + (jv ? jv + ' mg/dL' : '数值未记')
           +       (j0.payload.site ? ' · ' + esc(j0.payload.site) : '') + '</div>'
           +     (jd === null ? '' : '<div class="item-note">较上次 ' + (jd >= 0 ? '+' : '') + jd.toFixed(1) + ' mg/dL</div>')
           +   '</div></div>';
    }
    if(grows.length){
      var g0 = grows[0], g1 = grows[1];
      var kg = num(g0.payload.kg), cm = num(g0.payload.cm);
      var dkg = (g1 && kg && num(g1.payload.kg)) ? +(kg - num(g1.payload.kg)).toFixed(2) : null;
      var dcm = (g1 && cm && num(g1.payload.cm)) ? +(cm - num(g1.payload.cm)).toFixed(1) : null;
      html += '<div class="item' + (jauns.length ? ' bmeasure-next' : '') + '">'
           +   '<span class="dot mint"></span>'
           +   '<div class="item-main">'
           +     '<div class="item-title"><b>身长体重</b>'
           +       '<span class="badge mute">' + fmtCN(g0.date) + '</span></div>'
           +     '<div class="item-sub">'
           +       (kg ? '体重 ' + kg + ' kg' : '体重未记') + ' · '
           +       (cm ? '身长 ' + cm + ' cm' : '身长未记') + '</div>'
           +     ((dkg === null && dcm === null) ? ''
                    : '<div class="item-note">较上次 '
                      + (dkg === null ? '' : (dkg >= 0 ? '+' : '') + dkg + ' kg')
                      + (dkg !== null && dcm !== null ? ' / ' : '')
                      + (dcm === null ? '' : (dcm >= 0 ? '+' : '') + dcm + ' cm')
                      + '</div>')
           +   '</div></div>';
    }
    html += '</div></div>';
  }

  /* --- 其余两类：只列条目，不做折线 --- */
  html += '<p class="placeholder-note" style="margin-top:14px">'
       +   '黄疸与身长体重不做趋势线，只显示数值与差值；大小便与疫苗在时间线里查看。'
       +   '曲线只按天汇总记录，不作判断。</p>';
  return html;
}

/**
 * 绘制近 14 天柱状图（喂养次数 / 睡眠小时）。
 *
 * @param {string} id canvas 元素 id
 * @param {string} kind feed 或 sleep
 * @returns {void}
 */
function babyDrawBars(id, kind){
  var cv = document.getElementById(id);
  if(!cv) return;
  var box = cv.parentNode;
  var W = Math.max(240, (box ? box.clientWidth : 300) - 24);
  var H = 150;
  var dpr = Math.min(window.devicePixelRatio || 1, 2);

  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  cv.style.width = W + 'px';
  cv.style.height = H + 'px';

  var ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  var days = babyLastDays(14);
  var vals = days.map(function(d){
    var st = babyDayStat(d);
    return kind === 'feed' ? st.feed : +(st.sleepMin / 60).toFixed(2);
  });
  var max = Math.max.apply(null, vals);
  if(!max){
    ctx.fillStyle = '#b3aab5';
    ctx.font = '12px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('近 14 天还没有' + (kind === 'feed' ? '喂养' : '睡眠') + '记录', W / 2, H / 2);
    return;
  }

  var L = 30, R = 8, T = 12, B = 22;
  var plotW = W - L - R;
  var plotH = H - T - B;
  var step = plotW / vals.length;
  var barW = Math.max(5, Math.min(16, step * 0.56));
  var color = kind === 'feed' ? '#5f9e88' : '#7d9fc7';

  var top = max <= 4 ? Math.ceil(max) : Math.ceil(max * 1.15);
  ctx.strokeStyle = '#f2eaeb';
  ctx.lineWidth = 1;
  for(var g = 0; g <= 2; g++){
    var y = T + plotH * g / 2;
    ctx.beginPath();
    ctx.moveTo(L, y + 0.5);
    ctx.lineTo(L + plotW, y + 0.5);
    ctx.stroke();

    ctx.fillStyle = '#b7adb5';
    ctx.font = '10px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.round(top * (1 - g / 2))), L - 6, y);
  }

  var today = todayStr();
  days.forEach(function(d, i){
    var x = L + step * i + (step - barW) / 2;
    var v = vals[i];
    var h = v ? Math.max(2, v / top * plotH) : 0;
    if(h){
      ctx.fillStyle = d === today ? color : color + 'cc';
      var r = Math.min(4, barW / 2);
      var y2 = T + plotH - h;
      ctx.beginPath();
      if(ctx.roundRect){
        ctx.roundRect(x, y2, barW, h, [r, r, 0, 0]);
      }else{
        ctx.rect(x, y2, barW, h);
      }
      ctx.fill();
    }
    babyChartHits.push({ id: id, x0: L + step * i, x1: L + step * (i + 1), date: d });

    if(i % 3 === 0 || i === vals.length - 1){
      var p = d.split('-');
      ctx.fillStyle = '#b7adb5';
      ctx.font = '10px -apple-system, "PingFang SC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText((+p[1]) + '/' + (+p[2]), L + step * i + step / 2, T + plotH + 6);
    }
  });
}

/**
 * 两张趋势图一起重绘，并重置柱子命中区间。
 *
 * @returns {void}
 */
function babyDrawTrends(){
  babyChartHits = [];
  babyDrawBars('babyFeedChart', 'feed');
  babyDrawBars('babySleepChart', 'sleep');
}

/* ---------------- 疫苗 ---------------- */

/**
 * 疫苗 Tab：0–6 个月计划 + 已完成记录（只列日期与剂次，不判断是否该打）。
 *
 * @returns {string} HTML
 */
function babyViewVaccine(){
  if(!babyBirthValid()) return babySetupCard();

  var rows = babyVaccineRows();
  var done = rows.filter(function(r){ return !!r.rec; }).length;
  var p = babyPeriod();

  var html = '<div class="sec-title"><h3>0–6 个月疫苗计划</h3>'
           +   '<span style="font-size:12px;color:var(--ink3)">已完成 ' + done + ' / ' + rows.length + ' 剂</span></div>';

  html += '<div class="card">'
       +   '<div class="hero-bar" style="background:var(--mint-soft)"><i style="width:'
       +      (rows.length ? Math.round(done / rows.length * 100) : 0) + '%;background:var(--mint)"></i></div>'
       +   '<p class="placeholder-note" style="margin-top:10px">计划日期按出生日期与月龄推算，只作参考；'
       +      '实际接种时间与剂次请以接种门诊安排为准。</p>'
       + '</div>';

  var groups = [];
  var cur = null;
  rows.forEach(function(row){
    if(!cur || cur.at !== row.v.at){
      cur = { at: row.v.at, text: row.v.atText, items: [] };
      groups.push(cur);
    }
    cur.items.push(row);
  });

  groups.forEach(function(g){
    html += '<div class="tl-month"><b>' + esc(g.text) + '</b><span>'
         +  g.items.filter(function(r){ return !!r.rec; }).length + ' / ' + g.items.length + ' 剂</span></div>';
    html += '<div class="card" style="padding-top:6px;padding-bottom:6px"><div class="list">';
    g.items.forEach(function(row){
      var v = row.v, rec = row.rec;
      html += '<div class="item" style="padding:9px 0">'
           +   '<span class="dot ' + (rec ? 'mint' : 'gray') + '"></span>'
           +   '<div class="item-main">'
           +     '<div class="item-title"><b>' + esc(v.name) + '</b>'
           +       '<span class="badge ' + (rec ? 'ok' : 'mute') + '">'
           +         (rec ? '已完成' : '未记录') + '</span></div>'
           +     '<div class="item-sub">' + esc(v.dose) + ' · '
           +       (rec ? ('接种 ' + rec.date)
                      : (row.due ? ('建议 ' + row.due + ' · ' + babyDueText(row.due)) : '建议日期待出生日期'))
           +     '</div>'
           +     (rec && rec.payload.note ? '<div class="item-note">' + esc(rec.payload.note) + '</div>' : '')
           +   '</div>'
           +   '<div class="item-ops">'
           +     (rec
                    ? '<button class="icon-btn" data-act="btl-open" data-id="' + esc(rec.id) + '" title="操作">⋯</button>'
                    : (p && p.over
                        ? '<span style="font-size:11px;color:var(--ink3)">周期已结束</span>'
                        : '<button class="icon-btn" data-act="vaccine-add" data-key="' + esc(v.key) + '" title="记录">＋</button>'))
           +   '</div>'
           + '</div>';
    });
    html += '</div></div>';
  });

  html += '<p class="placeholder-note" style="margin-top:14px">'
       +   '本页只记录接种情况，不含接种建议与补种方案；是否有禁忌、间隔多久，请咨询接种门诊。</p>';
  return html;
}

/* ---------------- 时间线 ---------------- */

/**
 * 按类型、按日与关键词过滤记录。
 *
 * @param {Array} list 记录数组
 * @returns {Array} 过滤后的记录
 */
function babyTlFiltered(list){
  var q = babyTlQuery.trim().toLowerCase();
  return list.filter(function(r){
    if(babyTlFilter !== 'all' && r.kind !== babyTlFilter) return false;
    if(babyTlDay && r.date !== babyTlDay) return false;
    if(q && babySearchText(r).indexOf(q) < 0) return false;
    return true;
  });
}

/** 顶部计数文案：有筛选或关键词时说「筛出」 */
function babyTlCountText(n){
  return (babyTlFilter === 'all' && !babyTlQuery.trim() && !babyTlDay)
    ? ('共 ' + n + ' 条') : ('筛出 ' + n + ' 条');
}

/**
 * 一条时间线记录（长按可编辑/删除，结构与孕期时间线一致）。
 *
 * @param {Object} r 记录对象
 * @returns {string} HTML
 */
function babyTlItemHtml(r){
  var days = babyAgeDays(r.date);
  return '<div class="tl-item ' + (BABY_KIND_DOTS[r.kind] || '') + '"'
       +   ' data-kind="' + esc(r.kind) + '" data-id="' + esc(r.id) + '">'
       +   '<div class="tl-date">' + fmtCN(r.date)
       +     (r.time ? ' ' + esc(r.time) : '')
       +     (days === null ? '' : ' · 出生第 ' + days + ' 天') + '</div>'
       +   '<div class="tl-card">'
       +     '<div class="tl-head"><b>' + esc(babyRecordTitle(r)) + '</b></div>'
       +     '<div class="tl-meta">' + esc(babyRecordSummary(r)) + '</div>'
       +     (r.payload && r.payload.note ? '<div class="tl-note">' + esc(r.payload.note) + '</div>' : '')
       +   '</div>'
       + '</div>';
}

/**
 * 时间线列表主体：按月分组，首屏只展开最近两个月。
 *
 * @returns {string} HTML
 */
function babyTlListHtml(){
  var all = babySorted();
  var list = babyTlFiltered(all);

  if(!list.length){
    if(!all.length){
      return babyEmptyCard({
        title: '时间线还是空的',
        desc: '从加号记一条喂养、睡眠或大小便',
        action: { label: '记一条', act: 'bquick-add' }
      });
    }
    return babyEmptyCard({
      title: '没有匹配的记录',
      desc: '换个关键词，或切回「全部」',
      action: { label: '清除筛选', act: 'btl-reset' }
    });
  }

  var groups = [], cur = null;
  list.forEach(function(r){
    var mk = String(r.date).slice(0, 7);
    if(!cur || cur.key !== mk){ cur = { key: mk, items: [] }; groups.push(cur); }
    cur.items.push(r);
  });

  var collapsed = (babyTlFilter === 'all' && !babyTlQuery.trim() && !babyTlDay);
  var limit = collapsed ? Math.min(groups.length, babyTlMonths) : groups.length;
  var shown = groups.slice(0, limit);

  var html = '', shownCount = 0;
  shown.forEach(function(g){
    shownCount += g.items.length;
    var p = g.key.split('-');
    html += '<div class="tl-month"><b>' + p[0] + ' 年 ' + (+p[1]) + ' 月</b>'
         +  '<span>' + g.items.length + ' 条</span></div>'
         +  '<div class="tl">' + g.items.map(babyTlItemHtml).join('') + '</div>';
  });

  var rest = list.length - shownCount;
  if(rest > 0){
    html += '<button class="tl-more" data-act="btl-more">'
         +  '<b>展开更多</b>'
         +  '<span>还有 ' + rest + ' 条 · ' + (groups.length - limit) + ' 个月</span>'
         + '</button>';
  }
  html += '<div class="tl-hint">长按任意记录，可编辑、删除或按这天再记一条</div>';
  return html;
}

/** 只重绘列表与计数（筛选、搜索时不丢输入焦点） */
function babyRenderTlList(){
  var box = $('#babyTlList');
  if(box) box.innerHTML = babyTlListHtml();
  var cnt = $('#babyTlCount');
  if(cnt) cnt.textContent = babyTlCountText(babyTlFiltered(babySorted()).length);
}

/**
 * 时间线 Tab：类型 chip + 关键词搜索 + 按日查看 + 分组列表。
 *
 * @returns {string} HTML
 */
function babyViewTimeline(){
  if(!babyBirthValid()) return babySetupCard();

  var all = babySorted();
  var counts = { all: all.length };
  BABY_KINDS.forEach(function(k){ counts[k] = 0; });
  all.forEach(function(r){ counts[r.kind] = (counts[r.kind] || 0) + 1; });

  var html = '<div class="sec-title"><h3>出生后时间线</h3>'
           +   '<span id="babyTlCount" style="font-size:12px;color:var(--ink3)">'
           +   babyTlCountText(babyTlFiltered(all).length) + '</span></div>';

  if(!all.length) return html + babyTlListHtml();

  html += '<div class="tl-filter">';
  html += '<button class="tl-chip' + (babyTlFilter === 'all' ? ' on' : '') + '"'
        + ' data-act="btl-filter" data-v="all">全部<i>' + counts.all + '</i></button>';
  BABY_KINDS.forEach(function(k){
    html += '<button class="tl-chip' + (babyTlFilter === k ? ' on' : '') + '"'
          + ' data-act="btl-filter" data-v="' + k + '">' + BABY_KIND_LABELS[k]
          + '<i>' + counts[k] + '</i></button>';
  });
  html += '</div>';

  html += '<div class="tl-search-wrap">'
       +   '<span class="tl-search-ico">'
       +     '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="7"></circle><path d="M20 20l-4.6-4.6"></path></svg>'
       +   '</span>'
       +   '<input class="tl-search" id="babySearch" type="text" inputmode="search"'
       +     ' autocomplete="off" placeholder="搜索备注、奶量、时长、数值" value="' + esc(babyTlQuery) + '">'
       +   (babyTlQuery ? '<button class="tl-search-clear" data-act="btl-clear" aria-label="清空关键词">✕</button>' : '')
       + '</div>';

  /* 按日查看：未选日期时只给一个入口，选中后给前后一天与「全部日期」 */
  html += '<div class="bday-nav">';
  if(babyTlDay){
    html += '<button class="btn btn-ghost btn-mini" data-act="btl-day-prev">‹ 前一天</button>'
         +  '<button class="btn btn-ghost btn-mini" data-act="btl-day-pick">' + fmtCN(babyTlDay)
         +    ' · 出生第 ' + babyAgeDays(babyTlDay) + ' 天</button>'
         +  '<button class="btn btn-ghost btn-mini" data-act="btl-day-next">后一天 ›</button>'
         +  '<button class="btn btn-ghost btn-mini" data-act="btl-day-clear">全部日期</button>';
  }else{
    html += '<span style="font-size:12px;color:var(--ink3)">全部日期</span>'
         +  '<button class="btn btn-ghost btn-mini" data-act="btl-day-pick">按日期查看 ›</button>';
  }
  html += '</div>';

  html += '<div id="babyTlList">' + babyTlListHtml() + '</div>';
  return html;
}

/* ---------------- 设置 ---------------- */

/**
 * 设置 Tab：出生信息、记录统计、切回孕期页。
 *
 * @returns {string} HTML
 */
function babyViewSettings(){
  var p = babyPeriod();
  var html = '';

  html += '<div class="sec-title" style="align-items:center"><h3>宝贝档案</h3>'
       +   '<button class="btn btn-ghost btn-mini" data-act="edit-birth">'
       +     (p ? '修改' : '去设置') + '</button></div>';

  html += '<div class="card">'
       +   '<div class="set-row"><span class="k">昵称</span><span class="v">'
       +     (babyNickname() ? esc(babyNickname()) : '未设置') + '</span></div>'
       +   '<div class="set-row"><span class="k">出生日期</span><span class="v">'
       +     (p ? p.birth : '未设置') + '</span></div>'
       +   '<div class="set-row"><span class="k">日龄</span><span class="v">'
       +     (p ? Math.max(0, p.days) + ' 天' : '—') + '</span></div>'
       +   '<div class="set-row"><span class="k">月龄</span><span class="v">'
       +     (p ? babyMonthText(todayStr()) : '—') + '</span></div>'
       +   '<div class="set-row"><span class="k">记录周期</span><span class="v">'
       +     (p ? (p.birth + ' 至 ' + p.end) : '—') + '</span></div>'
       + '</div>';

  /* 备份相关数值：记录卡里的「上次备份」与上面的提醒共用 */
  var lastExportAt = (state.backupMeta && +state.backupMeta.lastExportAt) || 0;
  var babyCount = babyRecords().length;
  var sinceDays = lastExportAt ? Math.floor((Date.now() - lastExportAt) / DAY) : -1;

  /* 备份新鲜度：有记录且从未导出 / 距上次超 30 天时温和提醒 */
  if(babyCount > 0 && (!lastExportAt || sinceDays >= 30)){
    html += '<div class="card nudge">'
         +   '<b>' + (lastExportAt ? '距上次备份已 ' + sinceDays + ' 天' : '还没有导出过备份') + '</b>'
         +   '<p>出生后记录只存在这台设备上，换机、清理或误删都可能丢失，建议现在导出一份。</p>'
         +   '<button class="btn btn-primary btn-block" data-act="export-json">立即备份</button>'
         + '</div>';
  }

  /* 记录 + 备份同在一个卡片里：统计行 → 上次备份 → 四个入口 → 说明 */
  html += '<div class="sec-title"><h3>记录</h3></div>';
  html += '<div class="card">';
  BABY_KINDS.forEach(function(k){
    html += '<div class="set-row"><span class="k">' + BABY_KIND_LABELS[k] + '</span>'
         +  '<span class="v">' + babyOfKind(k).length + ' 条</span></div>';
  });
  html += '<div class="set-row"><span class="k">合计</span><span class="v">'
       +  babyCount + ' 条</span></div>';
  html += '<div class="set-row"><span class="k">上次备份</span><span class="v">'
       +  (lastExportAt ? new Date(lastExportAt).toLocaleDateString('zh-CN') : '从未导出') + '</span></div>';
  /* 数据库与自动备份：与孕期页同一套体积统计，浏览器里取不到真实值就提示去 App 看 */
  var usage = storageUsage();
  html += '<div class="set-row"><span class="k">数据库</span><span class="v">'
       +  (usage.estimate ? '需在 App 内查看' : fmtSize(usage.dbBytes)) + '</span></div>';
  html += '<div class="set-row"><span class="k">自动备份</span><span class="v">'
       +  (usage.estimate ? '需在 App 内查看' : usage.backupCount + ' 份 · ' + fmtSize(usage.backupBytes))
       +  '</span></div>';
  html += '<div class="set-actions" style="margin-top:14px">'
       +  '<button class="btn btn-ghost" data-act="export-json">导出备份</button>'
       +  '<button class="btn btn-ghost" data-act="import-json">导入备份</button>'
       +  '<button class="btn btn-ghost" data-act="export-csv">导出表格</button>'
       +  '<button class="btn btn-danger" data-act="clear-baby">清空数据</button>'
       + '</div>';
  html += '<button class="btn btn-ghost btn-block" style="margin-top:10px" data-act="switch-phone">换新手机 · 搬家步骤</button>';
  html += '<p class="placeholder-note" style="margin-top:10px">'
       +  '点「导出备份」会让你选：轻量备份只含文字与指标，换机搬家才连报告照片一起打包。'
       +  '备份一份含两页全部数据，导入时一起恢复。'
       +  '「清空数据」在这里只清出生日期与出生后记录，孕期数据不受影响。</p>';
  html += '</div>';

  html += '<div class="sec-title"><h3>页面</h3></div>';
  html += '<div class="card">'
       +   '<button class="btn btn-ghost btn-block" data-act="goto-pregnancy">切换回孕期页面</button>'
       +   '<p class="placeholder-note" style="margin-top:10px">'
       +     '两个页面共用同一份数据，切换不会丢记录；补剂、待产包与身体感受仍在孕期页面里。</p>'
       + '</div>';

  /* 自动备份：与孕期页同一套原生接口，每周一份只含文字与指标的轻量快照 */
  html += '<div class="sec-title"><h3>自动备份</h3></div>';
  html += '<div class="card">';
  var autoList = listAutoBackups();
  if(!autoBackupBridge()){
    html += '<p class="placeholder-note">自动备份在安卓 App 内生效：距上次自动备份满 7 天、打开 App 时自动存一份只含文字与指标的快照（不含报告原图），孕期与宝贝的数据一起存。</p>';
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

  /* 显示：字号三档，与孕期页共用同一档偏好，只存本机不进备份 */
  html += '<div class="sec-title"><h3>显示</h3></div>';
  html += '<div class="card">'
       +   '<div class="set-row"><span class="k">字号</span><span class="v">' + FONT_LABELS[fontLevel] + '</span></div>'
       +   '<div class="seg-tabs" style="margin-top:12px">'
       +     FONT_LABELS.map(function(lbl, i){
               return '<button data-act="set-font" data-v="' + i + '" class="' + (i === fontLevel ? 'active' : '') + '">' + lbl + '</button>';
             }).join('')
       +   '</div>'
       +   '<p class="placeholder-note" style="margin-top:10px">调大后正文、卡片和表单一起放大；两个页面共用同一档字号，偏好只存本机，不会写进备份。</p>'
       + '</div>';

  html += '<p class="placeholder-note" style="margin-top:16px">'
       +   '出生后记录只保存在这台设备上，不会上传到任何服务器。'
       +   '换手机或清理数据前，先在上面「记录」里导出备份。<br><br>'
       +   '本工具用于个人记录，喂养与健康问题请以医生意见为准。</p>';

  html += '<div style="text-align:center;padding:26px 0 8px;font-size:11.5px;color:var(--ink3)">宝宝日记 · 出生后记录</div>';
  return html;
}

/* ==================================================================
   二期 · 出生后记录：表单（出生信息 + 六类记录）
   —— 表单没有必填项（出生日期除外），留空也能保存。
   ================================================================== */

/** 当前时间 'HH:MM' */
function babyNowTime(){
  var d = new Date();
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

/**
 * 日期字段：只读输入框，点击走公共日期选择器。
 *
 * @param {string} id 输入框 id
 * @param {string} value 初始值
 * @param {string} label 标题，默认「记录日期」
 * @returns {string} HTML
 */
function babyDateField(id, value, label){
  return '<div class="field"><label class="req">' + esc(label || '记录日期') + '</label>'
       +   '<input class="input pick-field" id="' + id + '" readonly placeholder="点击选择日期"'
       +     ' value="' + esc(value || '') + '" data-act="pick-date" data-target="' + id + '"></div>';
}

/**
 * 时间字段：type=time，浏览器与 WebView 都是原生选择。
 *
 * @param {string} id 输入框 id
 * @param {string} value 初始值 HH:MM
 * @param {string} label 标题
 * @returns {string} HTML
 */
function babyTimeField(id, value, label){
  return '<div class="field"><label>' + esc(label || '记录时间') + '</label>'
       +   '<input class="input" id="' + id + '" type="time" value="' + esc(value || '') + '"></div>';
}

/**
 * 备注字段。
 *
 * @param {string} id 输入框 id
 * @param {string} value 初始值
 * @param {string} ph placeholder 文案
 * @returns {string} HTML
 */
function babyNoteField(id, value, ph){
  return '<div class="field"><label>备注</label>'
       +   '<textarea id="' + id + '" placeholder="' + esc(ph || '可不填') + '">' + esc(value || '') + '</textarea></div>';
}

/** 表单底部：取消 + 保存 */
function babyFormFoot(okText){
  return '<div style="display:flex;gap:10px">'
       +   '<button class="btn btn-ghost" style="flex:1" data-act="close-bsheet">取消</button>'
       +   '<button class="btn btn-primary" style="flex:1" data-act="bform-save">' + esc(okText || '保存') + '</button>'
       + '</div>';
}

/**
 * 单选胶囊组（性状、部位、侧别等）。
 *
 * @param {string} id 容器 id，读选中值时用
 * @param {Array<string>} list 选项
 * @param {string} cur 当前选中项
 * @param {string} act 点击动作名
 * @returns {string} HTML
 */
function babyChips(id, list, cur, act){
  return '<div class="bchips" id="' + id + '">'
       +   list.map(function(v){
             return '<button type="button" class="bchip' + (v === cur ? ' on' : '') + '"'
                  + ' data-act="' + act + '" data-v="' + esc(v) + '">' + esc(v) + '</button>';
           }).join('')
       + '</div>';
}

/** 读胶囊组当前选中值，没有选中返回空串 */
function babyChipValue(id){
  var box = document.getElementById(id);
  if(!box) return '';
  var on = $('.bchip.on', box);
  return on ? on.dataset.v : '';
}

/* ---------------- 出生信息 ---------------- */

/**
 * 设置 / 修改孩子出生日期。
 * 校验：非空、真实日期、不晚于今天；保存后不跳转，只刷新当前页。
 *
 * @returns {void}
 */
function openBirthForm(){
  var cur = babyBirthDate();
  /* 昵称还没填时，先从孕期昵称里取「妈」字前的字符（小满妈妈 → 小满）作为默认值 */
  var nick = babyNickname() || babyNickFromProfile();
  var body = '<div class="field"><label>昵称（选填）</label>'
           +   '<input class="input" id="bNickname" maxlength="10" placeholder="如 小宝"'
           +     ' value="' + esc(nick) + '"></div>'
           + babyDateField('bBirthDate', cur, '出生日期')
           + '<p class="hint" style="margin-top:2px">出生日期必填，用来算日龄与月龄，改日期不会改动已记录的内容；'
           +   '昵称已按孕期昵称自动带出，可不填或自行修改，填了会显示在首页与设置里。</p>';

  openSheet('宝贝档案', body, babyFormFoot('保存'));

  sheetSubmit = function(){
    var v = $('#bBirthDate').value;
    if(!v){ toast('请选择出生日期'); return false; }
    if(!isDateStr(v)){ toast('请输入有效的出生日期'); return false; }
    if(v > todayStr()){ toast('出生日期不能晚于今天'); return false; }

    var first = !babyBirthDate();
    state.baby.nickname = ($('#bNickname').value || '').trim().slice(0, 10);
    state.baby.birthDate = v;
    saveState();
    if(first) babyTab = 'today';
    babyRender();
    toast(first ? '已保存宝贝档案' : '已更新宝贝档案');
    return true;
  };
}

/* ---------------- 喂养 ---------------- */

/**
 * 喂养记录表单：方式三选一，母乳记时长、瓶喂与配方记奶量，切换方式清空另一侧数值。
 *
 * @param {Object|null} rec 编辑时传入原记录，新建传 null
 * @param {string} [presetDate] 新建时预填日期
 * @returns {void}
 */
function openFeedForm(rec, presetDate){
  var isEdit = !!rec;
  var p = rec ? (rec.payload || {}) : {};
  var way = p.way || 'breast';

  var waySeg = '<div class="seg-tabs" id="feedWay">'
    + BABY_FEED_WAYS.map(function(w){
        return '<button type="button" data-act="feed-way" data-v="' + w.k + '"'
             + (w.k === way ? ' class="active"' : '') + '>' + w.label + '</button>';
      }).join('')
    + '</div>';

  var breastBox = '<div id="feedBreastBox"' + (way === 'breast' ? '' : ' style="display:none"') + '>'
    + '<div class="field"><label>母乳时长（分钟）</label>'
    +   '<input class="input" id="feedMin" type="number" inputmode="numeric" step="1" min="1" max="120"'
    +     ' placeholder="如 15" value="' + (num(p.minutes) ? num(p.minutes) : '') + '"></div>'
    + '<div class="field"><label>侧别</label>' + babyChips('feedSide', BABY_BREAST_SIDES, p.side || '', 'feed-side') + '</div>'
    + '</div>';

  var mlBox = '<div id="feedMlBox"' + (way === 'breast' ? ' style="display:none"' : '') + '>'
    + '<div class="field"><label>奶量（ml）</label>'
    +   '<input class="input" id="feedMl" type="number" inputmode="numeric" step="1" min="1" max="500"'
    +     ' placeholder="如 120" value="' + (num(p.ml) ? num(p.ml) : '') + '"></div>'
    + '</div>';

  var body = '<div class="field"><label>方式</label>' + waySeg + '</div>'
    + breastBox + mlBox
    + babyDateField('feedDate', rec ? rec.date : (presetDate || todayStr()))
    + babyTimeField('feedTime', rec ? (rec.time || '') : babyNowTime())
    + babyNoteField('feedNote', p.note, '如：夜里那次 / 吃奶较快')
    + '<p class="hint">母乳按分钟、瓶喂与配方按 ml 记录，两者不互相换算。</p>';

  openSheet(isEdit ? '编辑喂养记录' : '记录喂养', body, babyFormFoot(isEdit ? '保存修改' : '保存'));

  sheetSubmit = function(){
    var w = $('#feedWay .active');
    var selWay = w ? w.dataset.v : 'breast';
    var date = $('#feedDate').value;
    if(!date){ toast('请选择记录日期'); return false; }

    var payload = { way: selWay, note: $('#feedNote').value.trim() };
    if(selWay === 'breast'){
      var min = $('#feedMin').value.trim();
      if(min && (num(min) < 1 || num(min) > 120)){ toast('母乳时长请填 1–120 分钟'); return false; }
      payload.minutes = min ? num(min) : '';
      payload.side = babyChipValue('feedSide');
    }else{
      var ml = $('#feedMl').value.trim();
      if(ml && (num(ml) < 1 || num(ml) > 500)){ toast('奶量请填 1–500 ml'); return false; }
      payload.ml = ml ? num(ml) : '';
    }

    var time = $('#feedTime').value || '';
    if(isEdit){
      rec.date = date;
      rec.time = time;
      rec.payload = payload;
      babyPatchRecord(rec);
    }else{
      babyAddRecord('feed', date, time, payload);
    }
    babyRender();
    toast(isEdit ? '已更新' : '已记录喂养');
    return true;
  };
}

/* ---------------- 睡眠 ---------------- */

/**
 * 睡眠记录表单：只记起止时间，跨零点按开始日归档。
 *
 * @param {Object|null} rec 编辑时传入原记录
 * @param {string} [presetDate] 新建时预填日期
 * @returns {void}
 */
function openSleepForm(rec, presetDate){
  var isEdit = !!rec;
  var p = rec ? (rec.payload || {}) : {};

  var body = babyDateField('sleepDate', rec ? rec.date : (presetDate || todayStr()), '睡眠日期')
    + '<div class="field"><label>开始时间</label>'
    +   '<input class="input" id="sleepStart" type="time" value="' + esc(p.start || '') + '"></div>'
    + '<div class="field"><label>结束时间</label>'
    +   '<input class="input" id="sleepEnd" type="time" value="' + esc(p.end || '') + '"></div>'
    + babyNoteField('sleepNote', p.note, '如：夜里醒了两次')
    + '<p class="hint">结束时间早于开始时间时，按跨零点计算；只填开始时间时，时长显示为未记。</p>';

  openSheet(isEdit ? '编辑睡眠记录' : '记录睡眠', body, babyFormFoot(isEdit ? '保存修改' : '保存'));

  sheetSubmit = function(){
    var date = $('#sleepDate').value;
    if(!date){ toast('请选择睡眠日期'); return false; }
    var start = $('#sleepStart').value || '';
    var end = $('#sleepEnd').value || '';
    if(start && end && start === end){ toast('结束时间与开始时间相同，请检查'); return false; }

    var payload = { start: start, end: end, note: $('#sleepNote').value.trim() };
    if(isEdit){
      rec.date = date;
      rec.payload = payload;
      babyPatchRecord(rec);
    }else{
      babyAddRecord('sleep', date, start, payload);
    }
    babyRender();
    toast(isEdit ? '已更新' : '已记录睡眠');
    return true;
  };
}

/* ---------------- 大小便 ---------------- */

/**
 * 大小便记录表单：分类、次数、性状。
 *
 * @param {Object|null} rec 编辑时传入原记录
 * @param {string} [presetDate] 新建时预填日期
 * @returns {void}
 */
function openDiaperForm(rec, presetDate){
  var isEdit = !!rec;
  var p = rec ? (rec.payload || {}) : {};
  var kind = p.kind || '大小便';

  /* 旧记录只有 count，按分类回填到小便 / 大便两栏 */
  var pee = p.pee != null ? num(p.pee) : (kind === '大便' ? 0 : (num(p.count) || 1));
  var poop = p.poop != null ? num(p.poop) : (kind === '小便' ? 0 : (num(p.count) || 1));

  var kindSeg = '<div class="seg-tabs" id="diaperKind">'
    + BABY_DIAPER_KINDS.map(function(k){
        return '<button type="button" data-act="diaper-kind" data-v="' + esc(k) + '"'
             + (k === kind ? ' class="active"' : '') + '>' + esc(k) + '</button>';
      }).join('')
    + '</div>';

  var body = '<div class="field"><label>分类</label>' + kindSeg + '</div>'
    /* 小便：只填次数 */
    + '<div id="peeBox"' + (kind === '大便' ? ' style="display:none"' : '') + '>'
    +   '<div class="field"><label>小便次数</label>'
    +     '<input class="input" id="diaperPee" type="number" inputmode="numeric" step="1" min="1" max="20"'
    +       ' value="' + (pee ? pee : 1) + '"></div>'
    + '</div>'
    /* 大便：次数 + 性状 */
    + '<div id="poopBox"' + (kind === '小便' ? ' style="display:none"' : '') + '>'
    +   '<div class="field"><label>大便次数</label>'
    +     '<input class="input" id="diaperPoop" type="number" inputmode="numeric" step="1" min="1" max="20"'
    +       ' value="' + (poop ? poop : 1) + '"></div>'
    +   '<div class="field"><label>大便性状</label>'
    +     babyChips('diaperStool', BABY_STOOL_TYPES, p.stool || '', 'diaper-stool') + '</div>'
    + '</div>'
    + babyDateField('diaperDate', rec ? rec.date : (presetDate || todayStr()))
    + babyTimeField('diaperTime', rec ? (rec.time || '') : babyNowTime())
    + babyNoteField('diaperNote', p.note, '如：颜色、量少')
    + '<p class="hint">选「小便」只填小便次数，选「大便」只填大便次数与性状；'
    +   '选「大小便」时两栏分别填，时间线里合成一条。只记录次数与性状，不作判断。</p>';

  openSheet(isEdit ? '编辑大小便记录' : '记录大小便', body, babyFormFoot(isEdit ? '保存修改' : '保存'));

  sheetSubmit = function(){
    var date = $('#diaperDate').value;
    if(!date){ toast('请选择记录日期'); return false; }
    var sel = $('#diaperKind .active');
    var k = sel ? sel.dataset.v : '大小便';

    var peeV = k === '大便' ? 0 : num($('#diaperPee').value.trim());
    var poopV = k === '小便' ? 0 : num($('#diaperPoop').value.trim());
    if(k !== '大便' && (peeV < 1 || peeV > 20)){ toast('小便次数请填 1–20'); return false; }
    if(k !== '小便' && (poopV < 1 || poopV > 20)){ toast('大便次数请填 1–20'); return false; }

    var payload = {
      kind: k,
      pee: peeV,
      poop: poopV,
      stool: k === '小便' ? '' : babyChipValue('diaperStool'),
      note: $('#diaperNote').value.trim()
    };
    var time = $('#diaperTime').value || '';
    if(isEdit){
      rec.date = date;
      rec.time = time;
      rec.payload = payload;
      babyPatchRecord(rec);
    }else{
      babyAddRecord('diaper', date, time, payload);
    }
    babyRender();
    toast(isEdit ? '已更新' : '已记录');
    return true;
  };
}

/* ---------------- 黄疸 ---------------- */

/**
 * 黄疸记录表单：经皮值与测量部位；不写任何参考范围。
 *
 * @param {Object|null} rec 编辑时传入原记录
 * @param {string} [presetDate] 新建时预填日期
 * @returns {void}
 */
function openJaundiceForm(rec, presetDate){
  var isEdit = !!rec;
  var p = rec ? (rec.payload || {}) : {};

  var body = '<div class="field"><label>经皮值（mg/dL）</label>'
    +   '<input class="input" id="jaunValue" type="number" inputmode="decimal" step="0.1" min="0" max="50"'
    +     ' placeholder="如 8.6" value="' + (num(p.value) ? num(p.value) : '') + '"></div>'
    + '<div class="field"><label>测量部位</label>' + babyChips('jaunSite', BABY_JAUNDICE_SITES, p.site || '', 'jaun-site') + '</div>'
    + babyDateField('jaunDate', rec ? rec.date : (presetDate || todayStr()), '测量日期')
    + babyTimeField('jaunTime', rec ? (rec.time || '') : babyNowTime(), '测量时间')
    + babyNoteField('jaunNote', p.note, '如：医院测的 / 家用仪器')
    + '<p class="hint">这里只存测量数值与部位，不判断高低。数值是否需要处理，请以医生意见为准。</p>';

  openSheet(isEdit ? '编辑黄疸记录' : '记录黄疸', body, babyFormFoot(isEdit ? '保存修改' : '保存'));

  sheetSubmit = function(){
    var date = $('#jaunDate').value;
    if(!date){ toast('请选择测量日期'); return false; }
    var v = $('#jaunValue').value.trim();
    if(v && (num(v) <= 0 || num(v) > 50)){ toast('请输入 0–50 之间的数值'); return false; }

    var payload = {
      value: v ? num(v) : '',
      site: babyChipValue('jaunSite'),
      note: $('#jaunNote').value.trim()
    };
    var time = $('#jaunTime').value || '';
    if(isEdit){
      rec.date = date;
      rec.time = time;
      rec.payload = payload;
      babyPatchRecord(rec);
    }else{
      babyAddRecord('jaundice', date, time, payload);
    }
    babyRender();
    toast(isEdit ? '已更新' : '已记录');
    return true;
  };
}

/* ---------------- 身长体重 ---------------- */

/**
 * 身长体重表单：同一次测量存一条，两项可只填其一（都空不保存）。
 *
 * @param {Object|null} rec 编辑时传入原记录
 * @param {string} [presetDate] 新建时预填日期
 * @returns {void}
 */
function openGrowthForm(rec, presetDate){
  var isEdit = !!rec;
  var p = rec ? (rec.payload || {}) : {};

  var body = '<div class="field"><label>体重（kg）</label>'
    +   '<input class="input" id="growKg" type="number" inputmode="decimal" step="0.01" min="0.5" max="50"'
    +     ' placeholder="如 5.8" value="' + (num(p.kg) ? num(p.kg) : '') + '"></div>'
    + '<div class="field"><label>身长（cm）</label>'
    +   '<input class="input" id="growCm" type="number" inputmode="decimal" step="0.1" min="20" max="120"'
    +     ' placeholder="如 60.5" value="' + (num(p.cm) ? num(p.cm) : '') + '"></div>'
    + babyDateField('growDate', rec ? rec.date : (presetDate || todayStr()), '测量日期')
    + babyTimeField('growTime', rec ? (rec.time || '') : babyNowTime(), '测量时间')
    + babyNoteField('growNote', p.note, '如：儿保门诊测的')
    + '<p class="hint">同一次测量存成一条，只填体重或只填身长也可以。</p>';

  openSheet(isEdit ? '编辑身长体重' : '记录身长体重', body, babyFormFoot(isEdit ? '保存修改' : '保存'));

  sheetSubmit = function(){
    var date = $('#growDate').value;
    if(!date){ toast('请选择测量日期'); return false; }
    var kg = $('#growKg').value.trim();
    var cm = $('#growCm').value.trim();
    if(!kg && !cm){ toast('体重与身长至少填一项'); return false; }
    if(kg && (num(kg) < 0.5 || num(kg) > 50)){ toast('体重请填 0.5–50 kg'); return false; }
    if(cm && (num(cm) < 20 || num(cm) > 120)){ toast('身长请填 20–120 cm'); return false; }

    var payload = {
      kg: kg ? num(kg) : '',
      cm: cm ? num(cm) : '',
      note: $('#growNote').value.trim()
    };
    var time = $('#growTime').value || '';
    if(isEdit){
      rec.date = date;
      rec.time = time;
      rec.payload = payload;
      babyPatchRecord(rec);
    }else{
      babyAddRecord('growth', date, time, payload);
    }
    babyRender();
    toast(isEdit ? '已更新' : '已记录');
    return true;
  };
}

/* ---------------- 疫苗 ---------------- */

/**
 * 疫苗记录表单：剂次名称 + 接种日期。
 *
 * @param {string} [presetKey] 从疫苗计划进入时的计划 key
 * @param {Object|null} [rec] 编辑时传入原记录
 * @returns {void}
 */
function openVaccineForm(presetKey, rec){
  var isEdit = !!rec;
  var p = rec ? (rec.payload || {}) : {};
  var plan = null;
  var key = presetKey || p.key || '';
  for(var i = 0; i < BABY_VACCINES.length; i++){
    if(BABY_VACCINES[i].key === key){ plan = BABY_VACCINES[i]; break; }
  }

  var name = p.name || (plan ? plan.name : '');
  var dose = p.dose || (plan ? plan.dose : '');

  var body = '<div class="field"><label class="req">剂次名称</label>'
    +   '<input class="input pick-field" id="vacName" maxlength="20" readonly'
    +     ' placeholder="点击选择疫苗" value="' + esc(name) + '" data-act="pick-vaccine"></div>'
    + '<div class="field"><label>第几剂</label>'
    +   '<input class="input pick-field" id="vacDose" maxlength="12" readonly'
    +     ' placeholder="点击选择剂次" value="' + esc(dose) + '" data-act="pick-dose"></div>'
    + babyDateField('vacDate', rec ? rec.date : todayStr(), '接种日期')
    + babyNoteField('vacNote', p.note, '如：社区卫生服务中心 / 接种部位')
    + '<p class="hint">剂次从计划里点选；计划外的疫苗选「其他疫苗」后手动填名称。'
    +   '这里只记录接种情况，是否有禁忌与补种安排请咨询接种门诊。</p>';

  openSheet(isEdit ? '编辑疫苗记录' : '记录疫苗', body, babyFormFoot(isEdit ? '保存修改' : '保存'));

  sheetSubmit = function(){
    var nm = $('#vacName').value.trim();
    var date = $('#vacDate').value;
    if(!nm){ toast('请选择或填写疫苗名称'); return false; }
    if(!date){ toast('请选择接种日期'); return false; }

    var doseText = $('#vacDose').value.trim();
    var payload = {
      /* 计划内疫苗沿用原 key；换了名称或手动填写时按「名称 + 剂次」重新对上计划 */
      key: (plan && plan.name === nm) ? key : babyVaccineKey(nm, doseText),
      name: nm,
      dose: doseText,
      note: $('#vacNote').value.trim()
    };
    if(isEdit){
      rec.date = date;
      rec.payload = payload;
      babyPatchRecord(rec);
    }else{
      babyAddRecord('vaccine', date, '', payload);
    }
    babyRender();
    toast(isEdit ? '已更新' : '已记录疫苗');
    return true;
  };
}

/* ---------------- 疫苗点选弹层（和检查项目同一套交互） ---------------- */

/** 弹层当前回调：选中后回填输入框 */
var babyPickCb = null;

/**
 * 计划内疫苗名称清单（去重，保持计划里第一次出现的顺序）。
 *
 * @returns {Array<string>} 疫苗名
 */
function babyVaccineNames(){
  var out = [];
  BABY_VACCINES.forEach(function(v){
    if(out.indexOf(v.name) < 0) out.push(v.name);
  });
  return out;
}

/**
 * 按「名称 + 剂次」对上计划里的 key，让疫苗页能把这一行标成已完成。
 *
 * @param {string} name 疫苗名
 * @param {string} dose 剂次文案，如「第 2 剂」
 * @returns {string} 计划 key；对不上返回空串
 */
function babyVaccineKey(name, dose){
  for(var i = 0; i < BABY_VACCINES.length; i++){
    var v = BABY_VACCINES[i];
    if(v.name === name && (!dose || v.dose === dose)) return v.key;
  }
  return '';
}

/**
 * 剂次名称选择弹层：列出 0–6 个月计划内的疫苗，另给「其他疫苗」手动填写。
 *
 * @param {string} current 当前值
 * @param {Function} onPick 选中回调，收到疫苗名或 '__other__'
 * @returns {void}
 */
function openVaccineNamePicker(current, onPick){
  babyPickCb = onPick;
  var names = babyVaccineNames();

  var html = '<div class="pick-sec">共 ' + names.length + ' 种，另可手动填写计划外疫苗</div>'
           + '<div class="opt-list">';
  names.forEach(function(name){
    var on = name === current;
    var months = BABY_VACCINES.filter(function(v){ return v.name === name; })
      .map(function(v){ return v.atText; });
    html += '<button class="opt-card' + (on ? ' primary' : '') + '"'
         +   ' data-act="pick-item-sel" data-v="' + esc(name) + '">'
         +   '<span class="dot' + (on ? '' : ' gray') + '"></span>'
         +   '<span class="opt-main"><b>' + esc(name) + '</b>'
         +     '<span class="opt-sub">计划 ' + months.join(' / ') + '</span></span>'
         +   (on ? '<span class="opt-go">✓</span>' : '')
         + '</button>';
  });
  html += '<button class="opt-card" data-act="pick-item-sel" data-v="__other__">'
       +   '<span class="dot gray"></span>'
       +   '<span class="opt-main"><b>其他疫苗</b>'
       +     '<span class="opt-sub">计划外疫苗，选完自己填名称</span></span>'
       + '</button>';
  html += '</div>';

  setPick(html, '<button class="btn btn-ghost btn-block" data-act="close-bpick">取消</button>');
  showPick('选择疫苗');
  $('#pickBody').scrollTop = 0;
}

/**
 * 剂次选择弹层：第 1–4 剂。
 *
 * @param {string} current 当前值
 * @param {Function} onPick 选中回调
 * @returns {void}
 */
function openVaccineDosePicker(current, onPick){
  babyPickCb = onPick;
  var list = ['第 1 剂', '第 2 剂', '第 3 剂', '第 4 剂'];

  var html = '<div class="pick-sec">选择这一针是第几剂</div><div class="opt-list">';
  list.forEach(function(d){
    var on = d === current;
    html += '<button class="opt-card' + (on ? ' primary' : '') + '"'
         +   ' data-act="pick-item-sel" data-v="' + esc(d) + '">'
         +   '<span class="dot' + (on ? '' : ' gray') + '"></span>'
         +   '<span class="opt-main"><b>' + esc(d) + '</b></span>'
         +   (on ? '<span class="opt-go">✓</span>' : '')
         + '</button>';
  });
  html += '</div>';

  setPick(html, '<button class="btn btn-ghost btn-block" data-act="close-bpick">取消</button>');
  showPick('选择剂次');
  $('#pickBody').scrollTop = 0;
}

/* ---------------- 长按操作面板 ---------------- */

/**
 * 长按一条记录：编辑、按这天再记一条、删除。
 * 疫苗不提供「按这天再记一条」，避免同日重复新建。
 *
 * @param {string} id 记录 id
 * @returns {void}
 */
function openBabyActions(id){
  var r = babyFind(id);
  if(!r) return;

  var canDup = r.kind !== 'vaccine';
  var body = '<div class="opt-info"><b>' + esc(babyRecordTitle(r)) + '</b>'
           +   '<span>' + esc(babyAgeText(r.date)) + (r.time ? ' ' + esc(r.time) : '') + '</span>'
           + '</div>'
           + '<div class="opt-list">'
           +   '<button class="opt-card" data-act="btl-edit" data-id="' + esc(r.id) + '">'
           +     '<span class="dot"></span><span class="opt-main"><b>编辑这条记录</b>'
           +       '<span class="opt-sub">修改日期、时间与数值</span></span>'
           +     '<span class="opt-go">›</span>'
           +   '</button>'
           +   (canDup
             ? '<button class="opt-card" data-act="btl-dup" data-id="' + esc(r.id) + '">'
             +   '<span class="dot mint"></span><span class="opt-main"><b>按这天再记一条</b>'
             +     '<span class="opt-sub">沿用 ' + esc(fmtCN(r.date)) + ' 作为日期，内容留空重填</span></span>'
             +   '<span class="opt-go">›</span>'
             + '</button>'
             : '')
           +   '<button class="opt-card" data-act="btl-del" data-id="' + esc(r.id) + '">'
           +     '<span class="dot" style="background:var(--danger)"></span><span class="opt-main"><b>删除这条记录</b>'
           +       '<span class="opt-sub">删除后无法恢复</span></span>'
           +     '<span class="opt-go">›</span>'
           +   '</button>'
           + '</div>';

  openSheet('记录操作', body,
    '<button class="btn btn-ghost btn-block" data-act="close-bsheet">取消</button>');
}

/**
 * 按类型打开对应表单。
 *
 * @param {Object} rec 原记录（复制时用于取类型与日期）
 * @param {boolean} asCopy true 表示按原日期新建一条
 * @returns {void}
 */
function openBabyFormByRecord(rec, asCopy){
  if(!rec) return;
  if(asCopy){
    if(rec.kind === 'feed')         openFeedForm(null, rec.date);
    else if(rec.kind === 'sleep')   openSleepForm(null, rec.date);
    else if(rec.kind === 'diaper')  openDiaperForm(null, rec.date);
    else if(rec.kind === 'jaundice')openJaundiceForm(null, rec.date);
    else if(rec.kind === 'growth')  openGrowthForm(null, rec.date);
    return;
  }
  if(rec.kind === 'feed')          openFeedForm(rec);
  else if(rec.kind === 'sleep')    openSleepForm(rec);
  else if(rec.kind === 'diaper')   openDiaperForm(rec);
  else if(rec.kind === 'jaundice') openJaundiceForm(rec);
  else if(rec.kind === 'growth')   openGrowthForm(rec);
  else if(rec.kind === 'vaccine')  openVaccineForm('', rec);
}

/* ==================================================================
   二期 · 出生后记录：事件委托、长按操作与启动
   —— 宝宝页与孕期页各自一张动作表，互不影响。
   ================================================================== */

/**
 * 快速记录面板：固定六项，不含孕期页的补剂 / 待产包 / 身体感受。
 *
 * @returns {void}
 */
function openBabyQuickSheet(){
  var p = babyPeriod();
  if(p && p.over){ toast('出生已超过 6 个月，记录周期已结束'); return; }
  if(!babyBirthValid()){ openBirthForm(); return; }

  var items = [
    { v: 'feed',     label: '喂养',     sub: '母乳 · 瓶喂 · 配方', color: 'var(--mint)' },
    { v: 'sleep',    label: '睡眠',     sub: '开始 · 结束',       color: '#7d9fc7' },
    { v: 'diaper',   label: '大小便',   sub: '次数 · 性状',       color: '#e0a04a' },
    { v: 'jaundice', label: '黄疸',     sub: '经皮值 · 部位',     color: '#b48ec9' },
    { v: 'growth',   label: '身长体重', sub: '体重 · 身长',       color: 'var(--mint)' },
    { v: 'vaccine',  label: '疫苗',     sub: '剂次 · 日期',       color: '#8b8fd6' }
  ];
  var body = '<div class="quick-grid">' + items.map(function(it){
    return '<button class="quick-item" data-act="bquick-pick" data-v="' + it.v + '">'
      +  '<span class="dot" style="background:' + it.color + '"></span>'
      +  '<span class="qm"><b>' + it.label + '</b><small>' + it.sub + '</small></span>'
      +  '</button>';
  }).join('') + '</div>';

  openSheet('快速记录', body,
    '<button class="btn btn-ghost btn-block" data-act="close-bsheet">取消</button>');
}

/**
 * 供原生层切换宝宝页 Tab：桌面组件点击后由 MainActivity 通过 evaluateJavascript 调用。
 * 两页各自加载一份脚本，这里的 __openTab 只认宝宝页自己的 Tab。
 *
 * @param {string} tab today / trend / vaccine / timeline / settings
 * @returns {void}
 */
window.__openTab = function(tab){
  if(!tab) return;
  if(tab !== 'today' && tab !== 'trend' && tab !== 'vaccine'
     && tab !== 'timeline' && tab !== 'settings') return;
  if(typeof closeSheet === 'function') closeSheet();
  babyTab = tab;
  babyRender();
  savePageState('baby', { tab: babyTab, scrollY: 0 });
  window.scrollTo(0, 0);
};

/**
 * 供原生层执行宝宝页内的快捷动作：桌面喂养组件点「今日喂养」区直接开录入表单。
 *
 * @param {string} action add-feed（喂养录入）
 * @returns {void}
 */
window.__openAction = function(action){
  if(action !== 'add-feed') return;
  var p = babyPeriod();
  if(p && p.over){ toast('出生已超过 6 个月，记录周期已结束'); return; }
  if(!babyBirthValid()){ openBirthForm(); return; }
  if(typeof closeSheet === 'function') closeSheet();
  openFeedForm(null);
};

/* ---- 动作映射表：键即 data-act 的取值 ---- */
var BABY_ACTS = {

  /* ---- Tab 与快速记录 ---- */
  'btab': function(el){
    babyTab = el.dataset.tab || 'today';
    babyRender();
    /* 切 Tab 立即落盘：force-stop 冷启动时不会触发 pagehide，只能靠这里记住 */
    savePageState('baby', { tab: babyTab, scrollY: 0 });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },
  'bquick-add': function(){
    openBabyQuickSheet();
  },
  'bquick-pick': function(el){
    var v = el.dataset.v;
    if(v === 'feed')          openFeedForm(null);
    else if(v === 'sleep')    openSleepForm(null);
    else if(v === 'diaper')   openDiaperForm(null);
    else if(v === 'jaundice') openJaundiceForm(null);
    else if(v === 'growth')   openGrowthForm(null);
    else if(v === 'vaccine')  openVaccineForm();
    else toast('该功能正在开发中');
  },

  /* ---- 出生信息 ---- */
  'edit-birth': function(){
    closeSheet();
    setTimeout(openBirthForm, 140);
  },

  /* ---- 弹层通用 ---- */
  'close-bsheet': function(){
    closeSheet();
  },
  'confirm-yes': function(){
    var cb = confirmCb;
    confirmCb = null;
    confirmCancelCb = null;
    closeSheet();
    if(typeof cb === 'function') cb();
  },
  'bform-save': function(){
    if(typeof sheetSubmit === 'function' && sheetSubmit() !== false) closeSheet();
  },

  /* ---- 表单内选择：喂养方式 / 侧别 / 性状 / 部位 ---- */
  'feed-way': function(el){
    var v = el.dataset.v || 'breast';
    $$('#feedWay button').forEach(function(b){
      b.classList.toggle('active', b.dataset.v === v);
    });
    var breast = $('#feedBreastBox'), ml = $('#feedMlBox');
    if(breast) breast.style.display = (v === 'breast') ? '' : 'none';
    if(ml) ml.style.display = (v === 'breast') ? 'none' : '';
  },
  'feed-side': function(el){
    var box = el.parentNode;
    $$('.bchip', box).forEach(function(b){ b.classList.toggle('on', b === el); });
  },
  'diaper-kind': function(el){
    var box = el.parentNode;
    $$('button', box).forEach(function(b){ b.classList.toggle('active', b === el); });
    /* 小便只留小便次数；大便只留大便次数与性状；大小便两栏都显示 */
    var k = el.dataset.v || '大小便';
    var pee = $('#peeBox'), poop = $('#poopBox');
    if(pee) pee.style.display = (k === '大便') ? 'none' : '';
    if(poop) poop.style.display = (k === '小便') ? 'none' : '';
  },
  'diaper-stool': function(el){
    var box = el.parentNode;
    $$('.bchip', box).forEach(function(b){ b.classList.toggle('on', b === el); });
  },
  'jaun-site': function(el){
    var box = el.parentNode;
    $$('.bchip', box).forEach(function(b){ b.classList.toggle('on', b === el); });
  },

  /* ---- 日期选择（走公共日历弹层） ---- */
  'pick-date': function(el){
    var tgt = el.dataset.target;
    if(!tgt) return;
    var inp = document.getElementById(tgt);
    if(!inp) return;
    openDatePicker(inp.value, function(v){ inp.value = v; });
  },
  'dp-prev-year': function(){ pickDateY--; renderDatePicker(); },
  'dp-next-year': function(){ pickDateY++; renderDatePicker(); },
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
  'close-bpick': function(){
    closePickSheet();
  },

  /* ---- 时间线：筛选 / 搜索 / 展开 / 按日 ---- */
  'btl-filter': function(el){
    babyTlFilter = el.dataset.v || 'all';
    babyTlMonths = 2;
    $$('.tl-chip').forEach(function(b){
      b.classList.toggle('on', b.dataset.v === babyTlFilter);
    });
    babyRenderTlList();
    savePageState('baby', { tlFilter: babyTlFilter, tlDay: babyTlDay });
  },
  'btl-clear': function(){
    babyTlQuery = '';
    babyTlMonths = 2;
    savePageState('baby', { tlQuery: '' });
    var inp = $('#babySearch');
    if(inp) inp.value = '';
    var wrap = $('.tl-search-wrap');
    if(wrap){ var c = $('.tl-search-clear', wrap); if(c) c.remove(); }
    babyRenderTlList();
    if(inp) inp.focus();
  },
  'btl-reset': function(){
    babyTlFilter = 'all';
    babyTlQuery = '';
    babyTlDay = '';
    babyTlMonths = 2;
    babyRender();
    savePageState('baby', { tlFilter: 'all', tlQuery: '', tlDay: '' });
  },
  'btl-more': function(){
    babyTlMonths += 3;
    babyRenderTlList();
  },
  'btl-day-pick': function(){
    openDatePicker(babyTlDay || todayStr(), function(v){
      babyTlDay = v;
      babyRender();
      savePageState('baby', { tlDay: babyTlDay });
    });
  },
  'btl-day-prev': function(){
    babyShiftDay(-1);
    savePageState('baby', { tlDay: babyTlDay });
  },
  'btl-day-next': function(){
    babyShiftDay(1);
    savePageState('baby', { tlDay: babyTlDay });
  },
  'btl-day-clear': function(){
    babyTlDay = '';
    babyRender();
    savePageState('baby', { tlDay: '' });
  },

  /* ---- 长按面板 ---- */
  'btl-open': function(el){
    openBabyActions(el.dataset.id);
  },
  'btl-edit': function(el){
    var rec = babyFind(el.dataset.id);
    closeSheet();
    if(rec) setTimeout(function(){ openBabyFormByRecord(rec, false); }, 140);
  },
  'btl-dup': function(el){
    var rec = babyFind(el.dataset.id);
    closeSheet();
    if(rec) setTimeout(function(){ openBabyFormByRecord(rec, true); }, 140);
  },
  'btl-del': function(el){
    var id = el.dataset.id;
    var rec = babyFind(id);
    if(!rec) return;
    confirmSheet('删除' + babyRecordTitle(rec) + '记录',
      '「' + esc(babyRecordSummary(rec)) + '」删除后无法恢复，确定吗？',
      '删除', function(){
        if(babyRemoveRecord(id)){
          babyRender();
          toast('已删除');
        }
      }, true);
  },

  /* ---- 疫苗计划：记录某一剂 ---- */
  'vaccine-add': function(el){
    openVaccineForm(el.dataset.key || '');
  },
  /* ---- 疫苗表单：剂次名称 / 剂次都点选（和检查项目同一套弹层） ---- */
  'pick-vaccine': function(el){
    openVaccineNamePicker(el.value, function(v){
      if(v === '__other__'){
        el.value = '';
        el.removeAttribute('readonly');
        el.focus();
        return;
      }
      el.value = v;
      el.setAttribute('readonly', 'readonly');
    });
  },
  'pick-dose': function(el){
    openVaccineDosePicker(el.value, function(v){ el.value = v; });
  },
  'pick-item-sel': function(el){
    var v = el.dataset.v;
    var cb = babyPickCb;
    babyPickCb = null;
    closePickSheet();
    if(typeof cb === 'function') cb(v);
  },

  /* ---- 数据：导出 / 导入 / 清空（备份函数在公共层，两页共用） ---- */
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
  'import-json': function(){
    var inp = $('#fileInput');
    if(inp) inp.click();
  },
  'export-csv': function(){
    exportBabyCsv();
  },
  /* 换机搬家与自动备份：直接用公共层的三步引导与恢复流程 */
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
  'auto-restore': function(el){
    restoreAutoBackup(el.dataset.name);
  },
  'clear-baby': function(){
    confirmSheet('清空宝贝数据',
      '会删除出生日期与全部出生后记录（喂养 / 睡眠 / 大小便 / 黄疸 / 身长体重 / 疫苗），且无法恢复；孕期数据不受影响。建议先导出备份。',
      '确认清空', function(){
        state.baby = normalizeBaby(null);
        babyTab = 'today';
        saveState();
        babyRender();
        toast('宝贝数据已清空');
      }, true);
  },
  /* 公共备份弹层里自带 data-act="close-sheet"，在宝宝页别名到同一个关闭函数 */
  'close-sheet': function(){
    closeSheet();
  },
  /* 字号三档：与孕期页同一个偏好，切换后重绘当前页 */
  'set-font': function(el){
    setFontLevel(parseInt(el.dataset.v, 10));
  },

  /* ---- 页面切换 ---- */
  'goto-pregnancy': function(){
    /* 记住下次冷启动回到孕期页，再替换式跳转 */
    setStartPage('index');
    location.replace('index.html');
  }
};

/* ---- 统一的点击分发 ---- */
document.addEventListener('click', function(e){
  if(baLpFiredAt && Date.now() - baLpFiredAt < 450){ baLpFiredAt = 0; return; }
  var el = e.target.closest ? e.target.closest('[data-act]') : null;
  if(!el) return;
  var fn = BABY_ACTS[el.dataset.act];
  if(typeof fn === 'function') fn(el, e);
});

/* ---- 时间线关键词：只重绘列表，输入框不丢焦点 ---- */
document.addEventListener('input', function(e){
  if(!e.target || e.target.id !== 'babySearch') return;
  babyTlQuery = e.target.value;
  babyTlMonths = 2;
  babyRenderTlList();
  savePageState('baby', { tlQuery: babyTlQuery });

  var wrap = e.target.parentNode;
  if(!wrap) return;
  var clearBtn = $('.tl-search-clear', wrap);
  if(babyTlQuery && !clearBtn){
    var b = document.createElement('button');
    b.className = 'tl-search-clear';
    b.setAttribute('data-act', 'btl-clear');
    b.setAttribute('aria-label', '清空关键词');
    b.textContent = '✕';
    wrap.appendChild(b);
  }else if(!babyTlQuery && clearBtn){
    clearBtn.remove();
  }
});

/* ---- 按日视图：前后挪一天，限定在出生日与今天之间 ---- */
/**
 * 按日视图的日期平移。
 *
 * @param {number} delta 天数（可为负）
 * @returns {void}
 */
function babyShiftDay(delta){
  var base = babyTlDay || todayStr();
  var next = n2d(d2n(base) + delta * DAY);
  var birth = babyBirthDate();
  if(birth && next < birth) next = birth;
  if(next > todayStr()) next = todayStr();
  babyTlDay = next;
  babyRender();
}

/* ---- 趋势图：点柱子下钻到当天时间线 ---- */
document.addEventListener('click', function(e){
  var cv = e.target;
  if(!cv || cv.tagName !== 'CANVAS' || !cv.classList.contains('btrend-canvas')) return;
  var rect = cv.getBoundingClientRect();
  var x = e.clientX - rect.left;
  var hit = null;
  for(var i = 0; i < babyChartHits.length; i++){
    var h = babyChartHits[i];
    if(h.id === cv.id && x >= h.x0 && x < h.x1){ hit = h; break; }
  }
  if(!hit) return;
  babyTab = 'timeline';
  babyTlFilter = 'all';
  babyTlQuery = '';
  babyTlDay = hit.date;
  babyRender();
  window.scrollTo(0, 0);
});

/* ---- 长按记录：编辑 / 按这天再记一条 / 删除 ---- */
var baLpTimer = null, baLpFrom = null, baLpNode = null, baLpTouchAt = 0, baLpFiredAt = 0;

/** 开始长按计时：460ms 内没有移动即触发 */
function baLpStart(node, x, y){
  var el = (node && node.closest) ? node.closest('.tl-item[data-kind]') : null;
  if(!el) return;
  baLpCancel();
  baLpNode = el;
  baLpFrom = { x: x, y: y };
  el.classList.add('pressing');
  baLpTimer = setTimeout(function(){
    var id = el.dataset.id;
    baLpTimer = null; baLpFrom = null; baLpNode = null;
    baLpFiredAt = Date.now();
    el.classList.remove('pressing');
    if(navigator.vibrate){ try{ navigator.vibrate(14); }catch(err){} }
    if(id) openBabyActions(id);
  }, 460);
}

/** 移动超过 9px 视为滚动，取消长按 */
function baLpMove(x, y){
  if(!baLpFrom) return;
  if(Math.abs(x - baLpFrom.x) > 9 || Math.abs(y - baLpFrom.y) > 9) baLpCancel();
}

/** 取消长按计时与按压态 */
function baLpCancel(){
  if(baLpTimer){ clearTimeout(baLpTimer); baLpTimer = null; }
  if(baLpNode){ baLpNode.classList.remove('pressing'); baLpNode = null; }
  baLpFrom = null;
}

document.addEventListener('touchstart', function(e){
  baLpTouchAt = Date.now();
  var t = e.touches && e.touches[0];
  if(t) baLpStart(e.target, t.clientX, t.clientY);
}, { passive: true });
document.addEventListener('touchmove', function(e){
  var t = e.touches && e.touches[0];
  if(t) baLpMove(t.clientX, t.clientY);
}, { passive: true });
document.addEventListener('touchend', baLpCancel, { passive: true });
document.addEventListener('touchcancel', baLpCancel, { passive: true });

document.addEventListener('mousedown', function(e){
  if(e.button !== 0) return;
  if(Date.now() - baLpTouchAt < 900) return;   /* 触屏后补发的鼠标事件忽略 */
  baLpStart(e.target, e.clientX, e.clientY);
});
document.addEventListener('mousemove', function(e){ baLpMove(e.clientX, e.clientY); });
document.addEventListener('mouseup', baLpCancel);
window.addEventListener('scroll', baLpCancel, true);

document.addEventListener('contextmenu', function(e){
  if(e.target && e.target.closest && e.target.closest('.tl-item[data-kind]')) e.preventDefault();
});
document.addEventListener('selectstart', function(e){
  if(e.target && e.target.closest && e.target.closest('.tl-item[data-kind]')) e.preventDefault();
});

/* ---- 导入备份：选文件后走公共导入流程 ---- */
var babyFileInput = $('#fileInput');
if(babyFileInput){
  babyFileInput.addEventListener('change', function(e){
    var f = e.target.files && e.target.files[0];
    if(f) importJson(f);
    e.target.value = '';
  });
}

/* ---- 启动 ---- */
/* 恢复上次停留的 Tab / 筛选 / 搜索词（本机界面状态，不进备份） */
var _bbState = loadPageState('baby');
if(_bbState.tab === 'today' || _bbState.tab === 'trend' || _bbState.tab === 'vaccine'
   || _bbState.tab === 'timeline' || _bbState.tab === 'settings'){
  babyTab = _bbState.tab;
}
if(typeof _bbState.tlFilter === 'string') babyTlFilter = _bbState.tlFilter;
if(typeof _bbState.tlQuery === 'string')  babyTlQuery  = _bbState.tlQuery;
if(typeof _bbState.tlDay === 'string')    babyTlDay    = _bbState.tlDay;
/* 没有出生日期时宝宝页只有引导卡，设置页 / 时间线没有意义，统一回今天 */
if(!babyBirthDate()){ babyTab = 'today'; }

applyFontLevel();
babyRender();

if(+_bbState.scrollY > 0 && babyBirthDate()){
  setTimeout(function(){ window.scrollTo(0, +_bbState.scrollY || 0); }, 90);
}

bindPageState('baby', function(){
  return {
    tab: babyTab,
    tlFilter: babyTlFilter,
    tlQuery: babyTlQuery,
    tlDay: babyTlDay,
    scrollY: Math.round(window.scrollY || 0)
  };
});

