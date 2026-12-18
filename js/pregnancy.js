'use strict';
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
  /* 填过出生日期就按「已出生」处理：孕期不再记录，也不再算孕周 / 预产期倒数 */
  var born = babyIsBorn();
  var html = '';

  /* --- Hero --- */
  if(born){
    /* 已出生：阶段换成「宝宝已出生」，孕周与进度照旧保留，
       预产期一栏换成「昵称 · 出生日期 出生」，孕周卡片入口换成宝宝页 */
    var bornNick = (state.baby && state.baby.nickname) || '宝宝';
    html += '<div class="hero">'
         +   '<div class="hero-top">'
         +     '<span class="pill">已出生</span>'
         +     '<span class="hero-date">' + fmtCN(today) + '</span>'
         +   '</div>'
         +   '<div class="hero-week">' + (g ? '<b>' + g.w + '</b> 周 <b>' + g.d + '</b> 天' : '—') + '</div>'
         +   '<div class="hero-meta">' + esc(bornNick) + ' · ' + state.baby.birthDate + ' 出生</div>'
         +   '<button class="hero-card-btn" data-act="goto-baby">进入宝宝页 ›</button>'
         + '</div>';
  }else if(!g){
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

  /* --- 快捷操作：宝宝已出生后整块隐藏（新增记录会被冻结拦截） --- */
  if(!born){
    html += '<div class="quick">'
         +   '<button class="qbtn" data-act="add-lab">'
         +     '<span class="qi">＋</span><b>记录 HCG / 孕酮</b><small>输入抽血结果，自动画趋势</small>'
         +   '</button>'
         +   '<button class="qbtn alt" data-act="add-exam">'
         +     '<span class="qi">＋</span><b>新增产检记录</b><small>B超、NT、糖耐等各类检查</small>'
         +   '</button>'
         + '</div>';
  }

  /* --- 爸爸行动清单 / 医院信息：孕中期（11 周）起才显示，更早用不上；
     宝宝出生后这两块也随之隐藏，页面只留已出生状态与历史记录 --- */
  if(!born && g && g.w >= 11){
    var dadSt = dadStats();
    var dadProgress = dadSt.done ? (dadSt.done + '/' + dadSt.total) : '待开始';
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

    /* 医院信息入口：孕晚期半夜出发前最常翻的一张卡 */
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
  }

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
/** 待产包全部分类：内置 + 自建，未排序过的按内置顺序在前 */
function bagCatsAll(){
  var all = [];
  BAG_CATS.forEach(function(c){ all.push({ k: c.k, name: c.name, builtin: true }); });
  (state.deliveryBag.cats || []).forEach(function(c){ all.push({ k: c.k, name: c.name, builtin: false }); });
  return all;
}

/**
 * 按分类键取分类原始信息（含改名后的显示名）。
 *
 * @param {string} k 分类键
 * @returns {Object|null} { k, name, builtin }；不存在返回 null
 */
function bagCatRaw(k){
  var hit = null;
  BAG_CATS.forEach(function(c){ if(c.k === k) hit = { k: k, name: c.name, builtin: true }; });
  (state.deliveryBag.cats || []).forEach(function(c){
    if(c.k === k) hit = { k: k, name: c.name, builtin: false };
  });
  if(hit && state.deliveryBag.catNames[k]) hit.name = state.deliveryBag.catNames[k];
  return hit;
}

/** 待产包可见分类：按自定义顺序排列，应用改名并过滤已删除的内置分类 */
function bagCatList(){
  var all = bagCatsAll();
  var byKey = {};
  all.forEach(function(c){ byKey[c.k] = c; });
  var seq = [];
  normOrder(state.deliveryBag.catOrder).forEach(function(k){ if(byKey[k]) seq.push(byKey[k]); });
  all.forEach(function(c){ if(seq.indexOf(c) < 0) seq.push(c); });
  var out = [];
  seq.forEach(function(c){
    if(state.deliveryBag.hiddenCats[c.k]) return;
    out.push({ k: c.k, name: state.deliveryBag.catNames[c.k] || c.name, builtin: c.builtin });
  });
  return out;
}

/**
 * 按条目 id 取原始信息（含改名 / 内容 / 徽章的覆盖值，可能属于已隐藏分类）。
 *
 * @param {string} id 条目 id
 * @returns {Object|null} { id, name, cat, custom, content, badge }；不存在返回 null
 */
function bagItemRaw(id){
  var hit = null;
  BAG_PRESETS.forEach(function(it){
    if(it.id === id) hit = { id: id, name: it.name, cat: it.cat, custom: false, content: '', badge: null };
  });
  (state.deliveryBag.custom || []).forEach(function(it){
    if(it.id === id){
      hit = {
        id: id, name: it.name, cat: it.cat, custom: true,
        content: it.content || '',
        badge: it.badge ? normBadgeOne(it.badge) : null
      };
    }
  });
  if(!hit) return null;
  var db = state.deliveryBag;
  if(db.itemNames[id]) hit.name = db.itemNames[id];
  if((db.itemDetails || {})[id]) hit.content = db.itemDetails[id];
  if((db.itemBadges || {})[id]) hit.badge = db.itemBadges[id];
  return hit;
}

/** 某个分类下的可见条目：按自定义顺序排列，应用改名 / 内容 / 徽章并过滤已删除的内置条目 */
function bagListFor(cat){
  var all = [];
  BAG_PRESETS.forEach(function(it){
    if(it.cat === cat) all.push({ id: it.id, name: it.name, cat: cat, custom: false, content: '', badge: null });
  });
  (state.deliveryBag.custom || []).forEach(function(it){
    if(it.cat === cat){
      all.push({
        id: it.id, name: it.name, cat: cat, custom: true,
        content: it.content || '',
        badge: it.badge ? normBadgeOne(it.badge) : null
      });
    }
  });
  var byId = {};
  all.forEach(function(it){ byId[it.id] = it; });
  var seq = [];
  normOrder((state.deliveryBag.itemOrder || {})[cat]).forEach(function(id){ if(byId[id]) seq.push(byId[id]); });
  all.forEach(function(it){ if(seq.indexOf(it) < 0) seq.push(it); });
  var names = state.deliveryBag.itemNames || {};
  var details = state.deliveryBag.itemDetails || {};
  var badges = state.deliveryBag.itemBadges || {};
  var out = [];
  seq.forEach(function(it){
    if(state.deliveryBag.hiddenItems[it.id]) return;
    out.push({
      id: it.id,
      name: names[it.id] || it.name,
      cat: it.cat,
      custom: it.custom,
      content: details[it.id] || it.content,
      badge: badges[it.id] || it.badge
    });
  });
  return out;
}

/** 清单是否处于编辑态：全局一个开关，切 Tab / 切分段时复位 */
var listEdit = false;
/** 编辑态里是否动过顺序 / 内容：点「完成」或离开编辑态时统一落库 */
var listDirty = false;

/**
 * 退出清单编辑态：有未保存的改动就统一落库一次（拖动只在内存里改顺序）。
 *
 * @returns {void}
 */
function exitListEdit(){
  if(!listEdit && !listDirty) return;
  listEdit = false;
  if(listDirty){
    saveState();
    listDirty = false;
  }
}

/**
 * 进度卡右下角的两个胶囊按钮：重置（浅色）+ 编辑 / 完成（主色）。
 *
 * @param {string} resetAct 重置动作名
 * @param {boolean} edit 当前是否在编辑态
 * @returns {string} 胶囊按钮组 HTML
 */
function progActs(resetAct, edit){
  return '<span class="prog-acts">'
    +   '<button class="cap cap-ghost" data-act="' + resetAct + '">重置</button>'
    +   '<button class="cap cap-main" data-act="list-edit">' + (edit ? '完成' : '编辑') + '</button>'
    + '</span>';
}

/**
 * 条目徽章 HTML：文案为空时不出徽章，样式沿用 .badge 的类名。
 *
 * @param {Object|null} b { text, tone }
 * @returns {string} 可直接插入的 span；无徽章返回空串
 */
function badgeHtml(b){
  if(!b || !b.text) return '';
  var tone = BADGE_KEYS.indexOf(b.tone) >= 0 ? b.tone : 'mute';
  return '<span class="badge ' + tone + '">' + esc(b.text) + '</span>';
}

/** 待产包整体进度：只统计可见分类下的可见条目 */
function bagProgress(){
  var total = 0, done = 0;
  bagCatList().forEach(function(c){
    bagListFor(c.k).forEach(function(it){
      total++;
      if(state.deliveryBag.checked[it.id]) done++;
    });
  });
  return { total: total, done: done };
}

/**
 * 待产包分段：总进度（右下角胶囊「重置 / 编辑」）+ 按分类的可勾选清单。
 * 平时列表只显示勾选框；点「编辑」后出现分类与条目的改 / 删 / 拖动排序，勾选框隐藏。
 * 分类与条目都支持改名、删除、拖拽排序，勾选与自定义内容统一存在 misc.deliveryBag。
 * 宝宝已出生后只读：不渲染入口与操作按钮。
 *
 * @returns {string} 可直接插入页面的 HTML
 */
function viewDeliveryBag(){
  var st = bagProgress();
  var pct = st.total ? Math.round(st.done / st.total * 100) : 0;
  var ro = babyIsBorn();
  var edit = listEdit && !ro;
  var html = '<div class="sec-title"><h3>待产包</h3>'
           +   (edit ? '<span class="title-acts">'
                    +   '<button class="link" data-act="bag-add">＋ 项目</button>'
                    +   '<button class="link" data-act="bag-add-cat">＋ 分类</button>'
                    + '</span>' : '')
           + '</div>'
           + '<div class="card" style="margin-bottom:12px">'
           +   '<div style="display:flex;align-items:baseline;justify-content:space-between;margin-bottom:8px">'
           +     '<b style="font-size:14px">已备 ' + st.done + ' / ' + st.total + '</b>'
           +     '<span style="font-size:12px;color:var(--ink3)">' + pct + '%</span>'
           +   '</div>'
           +   '<div class="hero-bar" style="background:var(--brand-soft)"><i style="width:' + pct + '%;background:var(--brand)"></i></div>'
           +   '<div class="prog-foot">'
           +     '<span class="hint" style="margin:0">清单按常见医院要求整理，可按本院规定增删；入院前当对照表逐项核对一遍。</span>'
           +     (ro ? '' : progActs('reset-bag', edit))
           +   '</div>'
           + '</div>';

  var cats = bagCatList();
  if(!cats.length){
    return html + emptyCard({
      title: '还没有待产包分类',
      desc: edit ? '点上面的「＋ 分类」新建一个，再把要带的东西逐项加进去'
                  : '点进度卡上的「编辑」，就能新建分类并逐项添加',
      action: ro ? null : (edit ? { label: '新建分类', act: 'bag-add-cat' } : { label: '编辑清单', act: 'list-edit' })
    });
  }

  html += '<div class="cat-wrap" data-drag-scope="bag-cats">';
  cats.forEach(function(c){
    var list = bagListFor(c.k);
    var hit = list.filter(function(it){ return state.deliveryBag.checked[it.id]; }).length;
    html += '<section class="cat-group" data-drag="1" data-mod="bag" data-kind="cat" data-key="' + esc(c.k) + '">'
         +  '<div class="bag-cat">'
         +    '<span class="cat-left"><b>' + esc(c.name) + '</b><small>' + hit + ' / ' + list.length + '</small></span>'
         +    (edit ? '<span class="cat-ops">'
                    +   '<button class="icon-btn" data-act="bag-cat-edit" data-k="' + esc(c.k) + '" title="重命名分类">改</button>'
                    +   '<button class="icon-btn" data-act="bag-cat-del" data-k="' + esc(c.k) + '" title="删除分类">删</button>'
                    +   '<span class="drag-h" data-act="drag-h" data-drag-h title="拖动排序">☰</span>'
                    + '</span>' : '')
         +  '</div>'
         +  '<div class="card" style="margin-bottom:12px;padding-top:6px;padding-bottom:6px">'
         +    '<div class="list" data-drag-scope="bag-items" data-group="' + esc(c.k) + '">';
    if(!list.length){
      html += '<div class="empty" style="padding:16px 0"><p>这个分类下还没有物品'
           +  (edit ? '，点上面的「＋ 项目」添加' : '，点「编辑」后可以添加') + '</p></div>';
    }
    list.forEach(function(it){
      var on = !!state.deliveryBag.checked[it.id];
      html += '<div class="item" data-drag="1" data-mod="bag" data-kind="item" data-key="' + esc(it.id) + '"'
        +     ' data-group="' + esc(c.k) + '"'
        +     (edit ? ' style="cursor:default"' : ' data-act="bag-toggle" data-id="' + esc(it.id) + '" style="cursor:pointer"') + '>'
        +     '<span class="dot ' + (on ? 'mint' : 'gray') + '" style="margin-top:5px"></span>'
        +     '<div class="item-main">'
        +       '<div class="item-title"><b style="'
        +         (on ? 'color:var(--ink3);text-decoration:line-through' : '') + '">' + esc(it.name) + '</b>'
        +         badgeHtml(it.badge) + '</div>'
        +       (it.content ? '<div class="item-sub">' + esc(it.content) + '</div>' : '')
        +     '</div>'
        +     '<div class="item-ops">'
        +       (edit ? '<button class="icon-btn" data-act="bag-item-edit" data-id="' + esc(it.id) + '" title="编辑">改</button>'
                 + '<button class="icon-btn" data-act="bag-item-del" data-id="' + esc(it.id) + '" title="删除">删</button>'
                 + '<span class="drag-h" data-act="drag-h" data-drag-h title="拖动排序">☰</span>'
                 : '<span class="ck' + (on ? ' on' : '') + '" aria-hidden="true"></span>')
        +     '</div>'
        +   '</div>';
    });
    html += '</div></div></section>';
  });
  html += '</div>';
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

/* ---------------- 爸爸行动清单 ---------------- */
/**
 * 按分类键取分类原始信息（含改名后的显示名）。分类键即内置阶段名或自建分类名。
 *
 * @param {string} key 分类键
 * @returns {Object|null} { key, name, builtin }；不存在返回 null
 */
function dadStageRaw(key){
  var hit = null;
  var extra = state.dadExtra || {};
  DAD_TASKS.forEach(function(t){ if(t.stage === key) hit = { key: key, name: key, builtin: true }; });
  if(!hit && (extra.stages || []).indexOf(key) >= 0) hit = { key: key, name: key, builtin: false };
  if(!hit){
    (extra.items || []).forEach(function(it){ if(it.stage === key) hit = { key: key, name: key, builtin: false }; });
  }
  if(hit && (extra.stageNames || {})[key]) hit.name = extra.stageNames[key];
  return hit;
}

/** 爸爸清单可见分类：按自定义顺序排列，应用改名并过滤已删除的内置分类 */
function dadStageItems(){
  var extra = state.dadExtra || {};
  var all = [];
  var seen = {};
  DAD_TASKS.forEach(function(t){
    if(seen[t.stage]) return;
    seen[t.stage] = true;
    all.push({ key: t.stage, name: t.stage, builtin: true });
  });
  (extra.stages || []).forEach(function(s){
    if(seen[s]) return;
    seen[s] = true;
    all.push({ key: s, name: s, builtin: false });
  });
  (extra.items || []).forEach(function(it){
    if(seen[it.stage]) return;
    seen[it.stage] = true;
    all.push({ key: it.stage, name: it.stage, builtin: false });
  });

  var byKey = {};
  all.forEach(function(c){ byKey[c.key] = c; });
  var seq = [];
  normOrder(extra.stageOrder).forEach(function(k){ if(byKey[k]) seq.push(byKey[k]); });
  all.forEach(function(c){ if(seq.indexOf(c) < 0) seq.push(c); });

  var out = [];
  seq.forEach(function(c){
    if((extra.hiddenStages || {})[c.key]) return;
    out.push({ key: c.key, name: (extra.stageNames || {})[c.key] || c.name, builtin: c.builtin });
  });
  return out;
}

/**
 * 按项目 id 取原始信息（含改名 / 内容 / 徽章的覆盖值，可能属于已隐藏分类）。
 *
 * @param {string} id 项目 id
 * @returns {Object|null} { id, title, stage, custom, detail, badge }；不存在返回 null
 */
function dadItemRaw(id){
  var hit = null;
  DAD_TASKS.forEach(function(t){
    if(t.id === id){
      hit = {
        id: id, title: t.title, stage: t.stage, custom: false, detail: t.detail,
        badge: { text: t.tag, tone: dadTagTone(t.tag) }
      };
    }
  });
  ((state.dadExtra && state.dadExtra.items) || []).forEach(function(it){
    if(it.id === id){
      hit = {
        id: id, title: it.title, stage: it.stage, custom: true, detail: it.detail || '',
        badge: normBadgeOne(it.badge) || { text: '自建', tone: 'mute' }
      };
    }
  });
  if(!hit) return null;
  var ex = state.dadExtra || {};
  if((ex.itemNames || {})[id]) hit.title = ex.itemNames[id];
  if((ex.itemDetails || {})[id]) hit.detail = ex.itemDetails[id];
  if((ex.itemBadges || {})[id]) hit.badge = ex.itemBadges[id];
  return hit;
}

/**
 * 内置徽章的默认配色：优先 → 红，流程 → 蓝，其余 → 灰（与历史样式一致）。
 *
 * @param {string} tag 徽章文案
 * @returns {string} .badge 的类名
 */
function dadTagTone(tag){
  if(tag === '优先') return 'bad';
  if(tag === '流程') return 'now';
  return 'mute';
}

/** 某分类下的可见项目：按自定义顺序排列，应用改名 / 内容 / 徽章并过滤已删除的内置项目 */
function dadListFor(stage){
  var all = [];
  DAD_TASKS.forEach(function(t){
    if(t.stage === stage){
      all.push({ id: t.id, title: t.title, detail: t.detail, custom: false, badge: { text: t.tag, tone: dadTagTone(t.tag) } });
    }
  });
  ((state.dadExtra && state.dadExtra.items) || []).forEach(function(it){
    if(it.stage === stage){
      all.push({
        id: it.id, title: it.title, detail: it.detail || '', custom: true,
        badge: normBadgeOne(it.badge) || { text: '自建', tone: 'mute' }
      });
    }
  });

  var byId = {};
  all.forEach(function(t){ byId[t.id] = t; });
  var ex = state.dadExtra || {};
  var seq = [];
  normOrder((ex.itemOrder || {})[stage]).forEach(function(id){ if(byId[id]) seq.push(byId[id]); });
  all.forEach(function(t){ if(seq.indexOf(t) < 0) seq.push(t); });

  var names = ex.itemNames || {};
  var details = ex.itemDetails || {};
  var badges = ex.itemBadges || {};
  var hidden = ex.hiddenItems || {};
  var out = [];
  seq.forEach(function(t){
    if(hidden[t.id]) return;
    out.push({
      id: t.id,
      title: names[t.id] || t.title,
      detail: details[t.id] || t.detail,
      custom: t.custom,
      badge: badges[t.id] || t.badge
    });
  });
  return out;
}

/** 爸爸清单进度：只统计可见分类下的可见项目 */
function dadStats(){
  var total = 0, done = 0;
  dadStageItems().forEach(function(g){
    dadListFor(g.key).forEach(function(t){
      total++;
      if(state.dadTasks[t.id]) done++;
    });
  });
  return { total: total, done: done };
}

/**
 * 爸爸行动清单：完成进度（右下角胶囊「重置 / 编辑」）+ 按分类分组的勾选清单。
 * 平时列表只显示勾选框；点「编辑」后出现分类与项目的改 / 删 / 拖动排序，勾选框隐藏。
 * 分类与项目都支持改名、删除、拖拽排序，自定义内容存在 misc.dadExtra，随整份 state 落库。
 * 宝宝已出生后只读：不渲染入口与操作按钮。
 *
 * @returns {string} 可直接插入页面的 HTML
 */
function viewDadTasks(){
  var st = dadStats();
  var done = st.done;
  var total = st.total;
  var pct = total ? Math.round(done / total * 100) : 0;
  var ro = babyIsBorn();
  var edit = listEdit && !ro;

  var html = '<div class="sec-title"><h3>清单</h3>'
    + (edit ? '<span class="title-acts">'
             +   '<button class="link" data-act="dad-add-item">＋ 项目</button>'
             +   '<button class="link" data-act="dad-add-stage">＋ 分类</button>'
             + '</span>' : '')
    + '</div>'
    + '<div class="card" style="margin-bottom:14px">'
    + '<div style="display:flex;align-items:baseline;justify-content:space-between;margin-bottom:8px">'
    +   '<b style="font-size:14px">完成进度</b>'
    +   '<span style="font-size:13px;color:var(--mint)">已办 ' + done + ' / ' + total + ' · ' + pct + '%</span>'
    + '</div>'
    + '<div class="hero-bar" style="background:var(--mint-soft)"><i style="width:' + pct + '%;background:var(--mint)"></i></div>'
    + '<div class="prog-foot">'
    +   '<span class="hint" style="margin:0">待产到出生后，陪产爸爸逐条对照</span>'
    +   (ro ? '' : progActs('reset-dad', edit))
    + '</div>'
    + '</div>';

  var stages = dadStageItems();
  if(!stages.length){
    return html + emptyCard({
      title: '还没有清单分类',
      desc: edit ? '点上面的「＋ 分类」新建一个，再把要做的事逐项加进去'
                  : '点进度卡上的「编辑」，就能新建分类并逐项添加',
      action: ro ? null : (edit ? { label: '新建分类', act: 'dad-add-stage' } : { label: '编辑清单', act: 'list-edit' })
    });
  }

  html += '<div class="cat-wrap" data-drag-scope="dad-stages">';
  stages.forEach(function(g){
    var list = dadListFor(g.key);
    var hit = list.filter(function(t){ return state.dadTasks[t.id]; }).length;
    html += '<section class="cat-group" data-drag="1" data-mod="dad" data-kind="stage" data-key="' + esc(g.key) + '">'
         +  '<div class="bag-cat">'
         +    '<span class="cat-left"><b>' + esc(g.name) + '</b><small>' + hit + ' / ' + list.length + '</small></span>'
         +    (edit ? '<span class="cat-ops">'
                    +   '<button class="icon-btn" data-act="dad-stage-edit" data-stage="' + esc(g.key) + '" title="重命名分类">改</button>'
                    +   '<button class="icon-btn" data-act="dad-stage-del" data-stage="' + esc(g.key) + '" title="删除分类">删</button>'
                    +   '<span class="drag-h" data-act="drag-h" data-drag-h title="拖动排序">☰</span>'
                    + '</span>' : '')
         +  '</div>'
         +  '<div class="card" style="margin-bottom:12px;padding-top:6px;padding-bottom:6px">'
         +    '<div class="list" data-drag-scope="dad-items" data-group="' + esc(g.key) + '">';
    if(!list.length){
      html += '<div class="empty" style="padding:16px 0"><p>这个分类下还没有项目'
           +  (edit ? '，点上面的「＋ 项目」添加' : '，点「编辑」后可以添加') + '</p></div>';
    }
    list.forEach(function(t){
      var checked = !!state.dadTasks[t.id];
      html += '<div class="item" data-drag="1" data-mod="dad" data-kind="item" data-key="' + esc(t.id) + '"'
        +     ' data-group="' + esc(g.key) + '"'
        +     (edit ? ' style="cursor:default"' : ' data-act="toggle-dad" data-id="' + esc(t.id) + '" style="cursor:pointer"') + '>'
        +   '<span class="dot ' + (checked ? 'mint' : 'gray') + '" style="margin-top:5px"></span>'
        +   '<div class="item-main">'
        +     '<div class="item-title"><b style="' + (checked ? 'color:var(--ink3);text-decoration:line-through' : '') + '">' + esc(t.title) + '</b>'
        +       badgeHtml(t.badge) + '</div>'
        +     (t.detail ? '<div class="item-sub">' + esc(t.detail) + '</div>' : '')
        +   '</div>'
        +   '<div class="item-ops">'
        +     (edit ? '<button class="icon-btn" data-act="dad-item-edit" data-id="' + esc(t.id) + '" title="编辑">改</button>'
                 + '<button class="icon-btn" data-act="dad-item-del" data-id="' + esc(t.id) + '" title="删除">删</button>'
                 + '<span class="drag-h" data-act="drag-h" data-drag-h title="拖动排序">☰</span>'
                 : '<span class="ck' + (checked ? ' on' : '') + '" aria-hidden="true"></span>')
        +   '</div>'
        + '</div>';
    });
    html += '</div></div></section>';
  });
  html += '</div>';
  html += '<p class="placeholder-note">内容初稿，逐条复核后定稿。医学与安全提示以医生和专业机构意见为准。'
       +  '自建的分类与项目、改名与拖动后的顺序都会一起进备份。</p>';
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
  /* 已出生：孕期结束，不再按当前孕周高亮产检时间表 */
  var g = babyIsBorn() ? null : gestAge(todayStr());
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
/* 按日查看：选中某一天后只看这天，空串表示全部日期 */
var tlDay = '';

/** 顶部计数文案：有筛选、关键词或按日时说“筛出”，否则说“共” */
function tlCountText(n){
  return (tlFilter === 'all' && !tlQuery.trim() && !tlDay) ? ('共 ' + n + ' 条') : ('筛出 ' + n + ' 条');
}

/** 按类型、按日与关键词过滤事件（关键词匹配医院、备注、指标名、数值） */
function tlFiltered(evs){
  var q = tlQuery.trim().toLowerCase();
  return evs.filter(function(ev){
    if(tlFilter !== 'all' && ev.kind !== tlFilter) return false;
    if(tlDay && ev.date !== tlDay) return false;
    if(!q) return true;
    return String(ev.text || '').toLowerCase().indexOf(q) >= 0;
  });
}

/**
 * 按日视图前后翻一天：限制在今天与最早一条记录之间，避免翻进空白日期。
 *
 * @param {number} delta 位移天数：-1 前一天 / 1 后一天
 * @returns {void}
 */
function tlShiftDay(delta){
  var evs = allEvents();
  var base = tlDay || todayStr();
  var next = n2d(d2n(base) + delta * DAY);
  var today = todayStr();
  var first = evs.length ? String(evs[evs.length - 1].date) : today;
  if(next > today) next = today;
  if(next < first) next = first;
  tlDay = next;
  render();
  savePageState('index', { tlDay: tlDay });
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

  /* 首屏只渲染最近两个月；筛选、搜索或按日查看时结果集通常已经很小，直接全渲染，
     避免出现「明明搜到了却看不见」的错觉。 */
  var collapsed = (tlFilter === 'all' && !tlQuery.trim() && !tlDay);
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

  /* 按日查看：未选日期时只给一个入口，选中后给前后一天与「全部日期」 */
  html += '<div class="bday-nav">';
  if(tlDay){
    html += '<button class="btn btn-ghost btn-mini" data-act="tl-day-prev">‹ 前一天</button>'
         +  '<button class="btn btn-ghost btn-mini" data-act="tl-day-pick">' + fmtCN(tlDay)
         +    ' · ' + fmtWeek(gestAge(tlDay)) + '</button>'
         +  '<button class="btn btn-ghost btn-mini" data-act="tl-day-next">后一天 ›</button>'
         +  '<button class="btn btn-ghost btn-mini" data-act="tl-day-clear">全部日期</button>';
  }else{
    html += '<span style="font-size:12px;color:var(--ink3)">全部日期</span>'
         +  '<button class="btn btn-ghost btn-mini" data-act="tl-day-pick">按日查看 ›</button>';
  }
  html += '</div>';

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
  /* 「再记一条」等于新增：宝宝已出生时先拦下，长按面板保持原样 */
  if(asCopy && blockPregWrite()) return;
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
       /* 宝宝出生后，出生信息也一并记进孕期档案，和孕周、预产期放在同一张卡里 */
       +   (babyIsBorn()
            ? '<div class="set-row"><span class="k">宝宝昵称</span><span class="v">'
              + ((state.baby.nickname ? esc(state.baby.nickname) : '未设置')) + '</span></div>'
              + '<div class="set-row"><span class="k">出生日期</span><span class="v">'
              + state.baby.birthDate + '</span></div>'
              + '<div class="set-row"><span class="k">孕期状态</span><span class="v">宝宝已出生</span></div>'
            : '')
       +   '<div class="set-row"><span class="k">身高 / 孕前体重</span><span class="v">'
       +      ((p.height ? p.height + ' cm' : '—') + ' / ' + (p.preWeight ? p.preWeight + ' kg' : '—')) + '</span></div>'
       +   '<div class="set-row"><span class="k">所在地区</span><span class="v">'
       +      (regionText(p.province, p.city) ? esc(regionText(p.province, p.city)) : '未填写') + '</span></div>'
       + '</div>';

  /* 备份新鲜度：从没导出过、或距上次导出超过 30 天时温和提醒（有记录才提示）
     提醒卡放在「数据」标题上方，与下面的统计卡分开，避免挤在标题和卡片之间 */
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

  html += '<div class="sec-title"><h3>数据</h3></div>';
  /* 体积统计走原生 stat：照片目录（原图 + 缩略图）、数据库、自动备份分列显示 */
  var usage = storageUsage();
  var imgCount = usage.photoCount;
  var imgSize = fmtSize(usage.photosBytes);
  var avgSize = imgCount ? fmtSize(Math.round(usage.photosBytes / imgCount)) : '—';
  var feeSum = feeSummary();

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

  /* --- 宝贝档案（二期）：孕 37 周起才显示，避免宝宝没出生就把孕期切成已出生；
     已填过出生日期的始终保留入口。数据与宝贝页共用同一份 state，页面在 baby.html --- */
  var babyBirth = (state.baby && state.baby.birthDate) || '';
  var babyNick = (state.baby && state.baby.nickname) || '';
  var babyCount = (state.baby && state.baby.records) ? state.baby.records.length : 0;
  var showBabyProfile = !!(g && g.w >= 37) || !!babyBirth;

  if(showBabyProfile){
    html += '<div class="sec-title" style="align-items:center"><h3>宝贝档案</h3></div>';
    html += '<div class="card">'
         +   '<div class="set-row"><span class="k">昵称</span><span class="v">'
         +     (babyNick ? esc(babyNick) : '未设置') + '</span></div>'
         +   '<div class="set-row"><span class="k">出生日期</span><span class="v">'
         +     (babyBirth || '未设置') + '</span></div>'
         +   '<div class="set-row"><span class="k">出生后记录</span><span class="v">'
         +     (babyCount ? babyCount + ' 条' : '暂无') + '</span></div>'
         +   '<button class="btn btn-ghost btn-block" style="margin-top:12px" data-act="set-baby-birth">'
         +     (babyBirth ? '修改宝贝档案' : '设置宝贝档案') + '</button>'
         +   '<button class="btn btn-ghost btn-block" style="margin-top:10px" data-act="goto-baby">'
         +     '进入出生后记录</button>'
         +   '<p class="placeholder-note" style="margin-top:10px">'
         +     '孕 37 周起这里才会出现，用来记宝宝出生后的信息；昵称选填、出生日期必填，两页都能改；'
         +     '出生后记录（喂养、睡眠、大小便、黄疸、身长体重、疫苗）在单独的页面，与孕期数据共用同一份备份。</p>'
         + '</div>';
  }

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
           +  '<p class="placeholder-note" style="margin-top:4px">还可以再加另外四种：<b>精简孕周（4×1）</b>只占一行，<b>今日打卡（2×2）</b>显示补剂打卡与体重变化，<b>宝宝喂养（4×2 / 2×2）</b>显示今日喂养次数与上次喂养。</p>';
    }else{
      html += '<div class="set-row"><span class="k">桌面组件</span><span class="v">未添加</span></div>'
           +  '<p class="placeholder-note" style="margin-top:6px">长按桌面空白处 → 点「小部件 / 小组件」→ 找到「好孕日记 / 宝宝日记」，五种尺寸按需拖到桌面：</p>'
           +  '<p class="placeholder-note" style="margin-top:4px">· <b>孕周（4×2）</b>孕周、距预产期与进度，点右上角日期切换下次产检 / 待产包<br>'
           +  '· <b>精简孕周（4×1）</b>只占一行，看孕周与进度<br>'
           +  '· <b>今日打卡（2×2）</b>补剂打卡与体重变化<br>'
           +  '· <b>宝宝喂养（4×2）</b>今日喂养次数、母乳时长与奶量、上次喂养距今多久<br>'
           +  '· <b>宝宝喂养（2×2）</b>只占一格，看今日喂养次数与上次喂养</p>'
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

/* 事件流缓存：缓存本体与失效函数放在公共层（30-core.js），
   因为 saveState 在宝宝页也会调用，不能依赖本产物里的定义。
   注意：调用方一律只读，不要就地 sort / splice 返回的数组。 */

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

  /* 台账：按日期倒序（最近的排最上面，与指标明细、指标记录页一致）；
     超过上限保留最近 30 条，更早的折叠成一行说明。
     费用合计按全部记录累计，不随展示条数变化。 */
  var feeTotal = 0;
  examsDesc.forEach(function(e){ feeTotal += num(e.fee) || 0; });
  var shown = examsDesc.slice(0, ES_MAX_EXAMS);
  var hidden = examsDesc.length - shown.length;
  var exams = shown.map(function(e){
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
 * 逻辑高上限保护：超 6000 px 时先砍照片区，再从尾部（最旧）截断台账，最后合并最旧的指标组。
 * 目的只有一个——不让过大的画布把 toDataURL 拖死或抛错。
 * @param {Object} d 模型（就地修改）
 * @returns {void}
 */
function esFitHeight(d){
  while(esMeasure(d) > ES_MAX_H && d.photos.length) d.photos.pop();
  while(esMeasure(d) > ES_MAX_H && d.exams.length > 1){
    d.exams.pop();          /* 台账是倒序，尾部即最旧的一条 */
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

  /* 未备清单：按分类当前顺序，最多 12 条 */
  var pending = [];
  bagCatList().forEach(function(c){
    bagListFor(c.k).forEach(function(it){
      if(!state.deliveryBag.checked[it.id]) pending.push(it.name);
    });
  });
  var pendingTotal = pending.length;
  if(pending.length > BS_MAX_PENDING) pending = pending.slice(0, BS_MAX_PENDING);

  var cats = bagCatList().map(function(c){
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
   9.6 表单：待产包 / 爸爸清单的自定义、编辑与徽章
   ================================================================== */
/** 待产包新增时的分类键（弹层内交互用） */
var bagCat = 'doc';
/** 项目表单里当前选中的徽章样式（弹层内交互用，不落库） */
var itemTone = 'mute';

/**
 * 徽章样式选择器：五个颜色 chip，选中的样式即时生效。
 *
 * @returns {string} 可选样式按钮组 HTML
 */
function badgeToneSeg(){
  var seg = '<div class="bag-seg">';
  BADGE_TONES.forEach(function(t){
    seg += '<button type="button" data-act="badge-tone" data-v="' + t.v + '"'
        +  ' class="badge-pick' + (t.v === itemTone ? ' on' : '') + '">'
        +  '<span class="badge ' + t.v + '">' + t.label + '</span></button>';
  });
  return seg + '</div>';
}

/**
 * 通用改名弹层：分类的重命名 / 新建共用，点保存立即落库（实时生效）。
 *
 * @param {string} title 弹层标题
 * @param {string} label 输入框标题
 * @param {string} value 当前名称，新建时传空串
 * @param {number} max 允许的最大长度
 * @param {Function} onSave 写入数据的回调，返回 false 表示校验未通过、不关闭弹层
 * @returns {void}
 */
function openRenameForm(title, label, value, max, onSave){
  var body = '<div class="field"><label class="req">' + esc(label) + '</label>'
    +   '<input class="input" id="renameInput" maxlength="' + max + '" value="' + esc(value) + '"'
    +     ' placeholder="输入新的名称"></div>'
    + '<p class="hint">保存后立即生效，并随其他数据一起落库。</p>';

  openSheet(title, body,
    '<button class="btn btn-primary btn-block" data-act="save-rename">保存</button>');

  sheetSubmit = function(){
    var v = $('#renameInput').value.trim();
    if(!v){ toast('名称不能为空'); return false; }
    if(onSave(v) === false) return false;
    saveState();
    render();
    toast('已保存');
    return true;
  };
}

/**
 * 待产包物品表单：新增与修改共用。
 * 配置项统一为「名称 / 内容 / 徽章文案 / 徽章样式」，新增时再多一个分类选择。
 *
 * @param {string} [id] 传 id 为修改，不传为新增
 * @returns {void}
 */
function openBagItemForm(id){
  var cur = id ? bagItemRaw(id) : null;
  if(id && !cur) return;

  var cats = bagCatList();
  if(!id && !cats.length){ toast('请先新建一个分类'); return; }

  itemTone = (cur && cur.badge && cur.badge.tone) || 'mute';
  bagCat = cur ? cur.cat : cats[0].k;

  var seg = '';
  if(!id){
    seg = '<div class="bag-seg">';
    cats.forEach(function(c){
      seg += '<button type="button" data-act="bag-cat" data-v="' + esc(c.k) + '" class="'
          +  (c.k === bagCat ? 'on' : '') + '">' + esc(c.name) + '</button>';
    });
    seg += '</div>';
  }

  var body = ''
    + '<div class="field"><label class="req">项目名称</label>'
    +   '<input class="input" id="itemName" maxlength="20" value="' + esc(cur ? cur.name : '') + '"'
    +     ' placeholder="如：吸奶器"></div>'
    + '<div class="field"><label>项目内容（选填）</label>'
    +   '<input class="input" id="itemContent" maxlength="80" value="' + esc(cur ? cur.content : '') + '"'
    +     ' placeholder="如：电动双边，记得带充电线"></div>'
    + (id ? '' : '<div class="field"><label>放到哪个分类</label>' + seg + '</div>')
    + '<div class="field"><label>徽章文案（选填）</label>'
    +   '<input class="input" id="itemBadge" maxlength="6"'
    +     ' value="' + esc(cur && cur.badge ? cur.badge.text : '') + '" placeholder="如：必备"></div>'
    + '<div class="field"><label>徽章样式</label>' + badgeToneSeg() + '</div>'
    + '<p class="hint">徽章显示在名称右侧，留空就不显示；保存后立即落库。</p>';

  openSheet(id ? '修改待产包物品' : '添加待产包物品', body,
    '<button class="btn btn-primary btn-block" data-act="save-bag">保存</button>');

  sheetSubmit = function(){
    var name = $('#itemName').value.trim();
    if(!name){ toast('请输入项目名称'); return false; }
    var content = $('#itemContent').value.trim();
    var badgeText = $('#itemBadge').value.trim();
    var badge = badgeText ? { text: badgeText, tone: itemTone } : null;
    var db = state.deliveryBag;

    var dup = false;
    bagListFor(id ? cur.cat : bagCat).forEach(function(it){
      if(it.id !== id && it.name === name) dup = true;
    });
    if(dup){ toast('清单里已经有这一项了'); return false; }

    if(!id){
      db.custom.push({ id: 'bag-custom-' + uid(), name: name, cat: bagCat, content: content, badge: badge });
    }else if(cur.custom){
      db.custom.forEach(function(it){
        if(it.id !== id) return;
        it.name = name;
        it.content = content;
        it.badge = badge;
      });
    }else{
      /* 内置条目只存覆盖值，原预设数据不动 */
      db.itemNames[id] = name;
      if(content) db.itemDetails[id] = content;
      else delete db.itemDetails[id];
      if(badge) db.itemBadges[id] = badge;
      else delete db.itemBadges[id];
    }
    saveState();
    render();
    toast('已保存');
    return true;
  };
}

/**
 * 新建待产包分类：只填分类名，建好后可在该分类下添加条目。
 *
 * @returns {void}
 */
function openBagCatForm(){
  openRenameForm('新建待产包分类', '分类名称', '', 12, function(v){
    var dup = false;
    bagCatsAll().forEach(function(c){ if(c.name === v) dup = true; });
    if(dup){ toast('已经有这个分类了'); return false; }
    state.deliveryBag.cats.push({ k: 'bag-cat-' + uid(), name: v });
  });
}

/**
 * 重命名待产包分类：内置分类只存改名覆盖，自建分类直接改名字。
 *
 * @param {string} k 分类键
 * @returns {void}
 */
function openBagCatEditForm(k){
  var c = bagCatRaw(k);
  if(!c) return;
  openRenameForm('重命名分类', '分类名称', c.name, 12, function(v){
    var dup = false;
    bagCatsAll().forEach(function(x){ if(x.k !== k && x.name === v) dup = true; });
    if(dup){ toast('已经有这个分类了'); return false; }
    if(c.builtin) state.deliveryBag.catNames[k] = v;
    else state.deliveryBag.cats.forEach(function(x){ if(x.k === k) x.name = v; });
  });
}

/* ---------------- 爸爸清单：分类与项目 ---------------- */
/** 添加项目时选中的分类键（弹层内交互用） */
var dadStagePick = '';

/**
 * 爸爸清单项目表单：新增与修改共用。
 * 配置项统一为「名称 / 内容 / 徽章文案 / 徽章样式」，新增时再多一个分类选择。
 *
 * @param {string} [id] 传 id 为修改，不传为新增
 * @returns {void}
 */
function openDadItemForm(id){
  var cur = id ? dadItemRaw(id) : null;
  if(id && !cur) return;

  var stages = dadStageItems();
  if(!id && !stages.length){ toast('请先新建一个分类'); return; }

  itemTone = (cur && cur.badge && cur.badge.tone) || 'mute';
  dadStagePick = cur ? cur.stage : stages[0].key;

  var seg = '';
  if(!id){
    seg = '<div class="bag-seg">';
    stages.forEach(function(g){
      seg += '<button type="button" data-act="dad-stage-pick" data-v="' + esc(g.key) + '"'
          +  ' class="' + (g.key === dadStagePick ? 'on' : '') + '">' + esc(g.name) + '</button>';
    });
    seg += '</div>';
  }

  var body = ''
    + '<div class="field"><label class="req">项目名称</label>'
    +   '<input class="input" id="itemName" maxlength="40" value="' + esc(cur ? cur.title : '') + '"'
    +     ' placeholder="如：记住产房在几楼"></div>'
    + '<div class="field"><label>项目内容（选填）</label>'
    +   '<input class="input" id="itemContent" maxlength="80" value="' + esc(cur ? cur.detail : '') + '"'
    +     ' placeholder="如：产房在 3 楼东侧，进电梯左转"></div>'
    + (id ? '' : '<div class="field"><label>放到哪个分类</label>' + seg + '</div>')
    + '<div class="field"><label>徽章文案（选填）</label>'
    +   '<input class="input" id="itemBadge" maxlength="6"'
    +     ' value="' + esc(cur && cur.badge ? cur.badge.text : '') + '" placeholder="如：优先"></div>'
    + '<div class="field"><label>徽章样式</label>' + badgeToneSeg() + '</div>'
    + '<p class="hint">徽章显示在名称右侧，留空就不显示；保存后立即落库，内置项目只存覆盖值。</p>';

  openSheet(id ? '修改清单项目' : '添加爸爸清单项目', body,
    '<button class="btn btn-primary btn-block" data-act="save-dad-item">保存</button>');

  sheetSubmit = function(){
    var title = $('#itemName').value.trim();
    if(!title){ toast('请输入项目名称'); return false; }
    var detail = $('#itemContent').value.trim();
    var badgeText = $('#itemBadge').value.trim();
    var badge = badgeText ? { text: badgeText, tone: itemTone } : null;

    var dup = false;
    dadListFor(id ? cur.stage : dadStagePick).forEach(function(it){
      if(it.id !== id && it.title === title) dup = true;
    });
    if(dup){ toast('这个分类里已经有这一项了'); return false; }

    if(!state.dadExtra) state.dadExtra = normalizeDadExtra(null);
    var ex = state.dadExtra;

    if(!id){
      ex.items.push({ id: 'dad-custom-' + uid(), title: title, stage: dadStagePick, detail: detail, badge: badge });
    }else if(cur.custom){
      ex.items.forEach(function(it){
        if(it.id !== id) return;
        it.title = title;
        it.detail = detail;
        it.badge = badge;
      });
    }else{
      ex.itemNames[id] = title;
      if(detail) ex.itemDetails[id] = detail;
      else delete ex.itemDetails[id];
      if(badge) ex.itemBadges[id] = badge;
      else delete ex.itemBadges[id];
    }
    saveState();
    render();
    toast('已保存');
    return true;
  };
}

/**
 * 新建爸爸清单分类：只填一个分类名，建好后可在该分类下添加项目。
 *
 * @returns {void}
 */
function openDadStageForm(){
  openRenameForm('新建爸爸清单分类', '分类名称', '', 12, function(v){
    var dup = false;
    dadStageItems().forEach(function(g){ if(g.name === v) dup = true; });
    if(dup){ toast('已经有这个分类了'); return false; }
    if(!state.dadExtra) state.dadExtra = normalizeDadExtra(null);
    state.dadExtra.stages.push(v);
  });
}

/**
 * 重命名爸爸清单分类：内置分类只存改名覆盖；
 * 自建分类的键就是名称，改名时把项目、排序一起迁到新键。
 *
 * @param {string} key 分类键
 * @returns {void}
 */
function openDadStageEditForm(key){
  var g = dadStageRaw(key);
  if(!g) return;
  openRenameForm('重命名分类', '分类名称', g.name, 12, function(v){
    var dup = false;
    dadStageItems().forEach(function(x){ if(x.key !== key && x.name === v) dup = true; });
    if(dup){ toast('已经有这个分类了'); return false; }
    var ex = state.dadExtra || (state.dadExtra = normalizeDadExtra(null));
    if(g.builtin){
      ex.stageNames[key] = v;
      return;
    }
    ex.stages = (ex.stages || []).map(function(s){ return s === key ? v : s; });
    ex.items.forEach(function(it){ if(it.stage === key) it.stage = v; });
    ex.stageOrder = (ex.stageOrder || []).map(function(s){ return s === key ? v : s; });
    if(ex.itemOrder[key]){
      ex.itemOrder[v] = ex.itemOrder[key];
      delete ex.itemOrder[key];
    }
    delete ex.stageNames[key];
  });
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
  /* 宝宝已出生：身体感受整体冻结，新建与编辑都不再放行 */
  if(blockPregWrite(exist ? PREG_FROZEN_TIP : '')) return;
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

    /* 宝宝已出生：身体感受整体冻结，提交前同样拦一次 */
    if(blockPregWrite(exist ? PREG_FROZEN_TIP : '')) return false;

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
  /* 宝宝已出生：孕期记录整体冻结，新建与编辑都不再放行 */
  if(blockPregWrite(isEdit ? PREG_FROZEN_TIP : '')) return;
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
    /* 提交前再挡一次：冻结后新建与编辑都不允许落库 */
    if(blockPregWrite(isEdit ? PREG_FROZEN_TIP : '')) return false;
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
  /* 宝宝已出生：孕期记录整体冻结，新建与编辑都不再放行 */
  if(blockPregWrite(isEdit ? PREG_FROZEN_TIP : '')) return;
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
    /* 提交前再挡一次：冻结后新建与编辑都不允许落库 */
    if(blockPregWrite(isEdit ? PREG_FROZEN_TIP : '')) return false;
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
  /* 宝宝已出生：孕期记录整体冻结，新建、编辑与「再记一条」都不再放行 */
  if(blockPregWrite(isEdit ? PREG_FROZEN_TIP : '')) return;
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
    /* 提交前再挡一次：冻结后新建与编辑都不允许落库 */
    if(blockPregWrite(isEdit ? PREG_FROZEN_TIP : '')) return false;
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
/* 归一化函数 normalizeExamTemplates 放在公共层（30-core.js），因为 loadState 要用到它 */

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
  /* 批量归档每张照片都会生成一条产检记录：宝宝已出生时同样不再放行 */
  if(blockPregWrite()) return;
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
  if(blockPregWrite()) return;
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
   14. 事件委托
   ================================================================== */
/* ---- 时间线：关键词输入（只重绘列表，输入框不丢焦点） ---- */
document.addEventListener('input', function(e){
  if(!e.target || e.target.id !== 'tlSearch') return;
  tlQuery = e.target.value;
  tlMonthsShown = 2;
  savePageState('index', { tlQuery: tlQuery });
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
    exitListEdit();            /* 换页即退出清单编辑态，有改动先落库 */
    render();
    /* 切 Tab 立即落盘：force-stop 冷启动时不会触发 pagehide，只能靠这里记住 */
    savePageState('index', { tab: currentTab, birthPane: birthPane, scrollY: 0 });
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
      exitListEdit();
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    else toast('该功能正在开发中');
  },

  /* ---- 待产包：勾选 / 添加 / 分类 / 改名 / 删除 / 重置 ---- */
  'bag-toggle': function(el){
    /* 宝宝已出生：待产包清单只读 */
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    var id = el.dataset.id;
    if(!id) return;
    var checked = state.deliveryBag.checked;
    if(checked[id]) delete checked[id];
    else checked[id] = true;
    saveState();
    render();
  },
  'bag-add': function(){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    openBagItemForm();
  },
  /* 进度卡上的编辑 / 完成开关：编辑态才出分类与项目的改 / 删 / 拖动排序 */
  'list-edit': function(){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    if(listEdit){
      /* 点「完成」：把编辑期间改过的顺序一次性落库，再重绘 */
      listEdit = false;
      if(listDirty){ saveState(); listDirty = false; }
      render();
      toast('已保存');
      return;
    }
    listEdit = true;
    render();
  },
  'bag-add-cat': function(){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    openBagCatForm();
  },
  'bag-cat': function(el){
    bagCat = el.dataset.v || 'doc';
    $$('.bag-seg button', $('#sheetBody')).forEach(function(b){
      b.classList.toggle('on', b.dataset.v === bagCat);
    });
  },
  'badge-tone': function(el){
    itemTone = el.dataset.v || 'mute';
    $$('.badge-pick', $('#sheetBody')).forEach(function(b){
      b.classList.toggle('on', b.dataset.v === itemTone);
    });
  },
  'save-bag': function(){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    if(typeof sheetSubmit === 'function' && sheetSubmit() !== false) closeSheet();
  },
  'bag-cat-edit': function(el){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    openBagCatEditForm(el.dataset.k || '');
  },
  'bag-item-edit': function(el){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    openBagItemForm(el.dataset.id || '');
  },
  'bag-cat-del': function(el){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    var k = el.dataset.k || '';
    var c = bagCatRaw(k);
    if(!c) return;
    var list = bagListFor(k);
    confirmSheet('删除待产包分类',
      '「' + esc(c.name) + '」分类' + (list.length ? '和其中的 ' + list.length + ' 个物品' : '') + '会一起移除，且无法恢复。',
      '删除', function(){
        var db = state.deliveryBag;
        if(c.builtin) db.hiddenCats[k] = true;
        else db.cats = (db.cats || []).filter(function(x){ return x.k !== k; });
        db.custom = (db.custom || []).filter(function(x){ return x.cat !== k; });
        BAG_PRESETS.forEach(function(it){ if(it.cat === k) delete db.checked[it.id]; });
        list.forEach(function(it){ delete db.checked[it.id]; });
        db.catOrder = (db.catOrder || []).filter(function(x){ return x !== k; });
        delete db.itemOrder[k];
        delete db.catNames[k];
        saveState();
        render();
        toast('已删除分类');
      }, true);
  },
  'bag-item-del': function(el){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    var id = el.dataset.id || '';
    var it = bagItemRaw(id);
    if(!it) return;
    confirmSheet('删除待产包物品',
      '「' + esc(it.name) + '」会从清单里移除，且无法恢复。',
      '删除', function(){
        var db = state.deliveryBag;
        if(it.custom) db.custom = (db.custom || []).filter(function(x){ return x.id !== id; });
        else db.hiddenItems[id] = true;
        delete db.checked[id];
        Object.keys(db.itemOrder || {}).forEach(function(c){
          db.itemOrder[c] = db.itemOrder[c].filter(function(x){ return x !== id; });
          if(!db.itemOrder[c].length) delete db.itemOrder[c];
        });
        saveState();
        render();
        toast('已删除');
      }, true);
  },
  'reset-bag': function(){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    confirmSheet('重置待产包',
      '会清空全部勾选、自定义物品与分类、改名和拖动排序，回到最初的内置清单，且无法恢复。',
      '确定重置', function(){
        state.deliveryBag = normalizeDeliveryBag(null);
        listDirty = false;
        saveState();
        render();
        toast('已重置');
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
    /* 宝宝已出生：补剂打卡整体冻结，新增与取消都不再放行 */
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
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
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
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
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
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
    savePageState('index', { tlFilter: tlFilter });
  },
  'tl-clear': function(){
    tlQuery = '';
    savePageState('index', { tlQuery: '' });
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
    /* 空态里的一键重置：清关键词、按日与类型筛选，回到「全部」 */
    tlFilter = 'all';
    tlQuery = '';
    tlDay = '';
    tlMonthsShown = 2;
    var inp = $('#tlSearch');
    if(inp) inp.value = '';
    $$('.tl-chip').forEach(function(b){
      b.classList.toggle('on', b.dataset.v === 'all');
    });
    render();
    savePageState('index', { tlFilter: 'all', tlQuery: '', tlDay: '' });
  },
  /* 按日查看：选日期 / 前后一天 / 回到全部日期 */
  'tl-day-pick': function(){
    openDatePicker(tlDay || todayStr(), function(v){
      tlDay = v;
      render();
      savePageState('index', { tlDay: tlDay });
    });
  },
  'tl-day-prev': function(){ tlShiftDay(-1); },
  'tl-day-next': function(){ tlShiftDay(1); },
  'tl-day-clear': function(){
    tlDay = '';
    render();
    savePageState('index', { tlDay: '' });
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
    /* 宝宝已出生：孕期档案只读 */
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    closeSheet();
    setTimeout(openProfileForm, 120);
  },
  'save-profile': function(){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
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
    savePageState('index', { tab: 'metrics', metricPane: metricPane });
    if(!wasMetrics) window.scrollTo({ top: 0, behavior: 'smooth' });
  },
  'goto-weight': function(){
    metricPane = 'weight';
    currentTab = 'metrics';
    render();
    savePageState('index', { tab: 'metrics', metricPane: 'weight' });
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
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    openExamTplSave();
  },
  'exam-tpl-save': function(){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    saveExamTplFromForm();
  },
  'exam-tpl-del': function(el){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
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

  /* ---- 设置：清空（孕期数据 + 宝贝档案一起清） ---- */
  'clear-all': function(){
    confirmSheet('清空数据',
      '会完整清除本机上的孕期数据：档案（昵称 / 末次月经 / 预产期 / 身高体重 / 地区）、血值、体重、产检记录与报告照片、下次复查、补剂打卡、待产包、身体感受、爸爸清单、医院信息与检查项模板；'
      + '同时清除宝贝档案与出生后记录（出生日期、喂养、睡眠、大小便、黄疸、身长体重、疫苗），且无法恢复。建议先导出备份。',
      '确认清空', function(){
        state.profile = { name:'', lmp:'', edd:'', height:'', preWeight:'', province:'', city:'' };
        state.labs = [];
        state.weights = [];
        state.exams = [];
        state.followUps = {};
        state.dadTasks = {};
        state.dadExtra = normalizeDadExtra(null);
        state.birthGuide = {};
        state.examTpl = [];
        /* 补剂、待产包、医院卡回到首次使用时的空状态 */
        state.supplements = normalizeSupplements(null);
        state.deliveryBag = normalizeDeliveryBag(null);
        state.hospitalCard = normalizeHospitalCard(null);
        /* 宝贝档案：出生日期与六类流水一并清空 */
        state.baby = normalizeBaby(null);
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
    exitListEdit();            /* 换分段即退出清单编辑态，有改动先落库 */
    render();
    savePageState('index', { birthPane: birthPane });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  /* ---- 医院信息卡（待产页第三分段 / 首页入口） ---- */
  'goto-hospital': function(){
    birthPane = 'hospital';
    currentTab = 'birth';
    render();
    savePageState('index', { tab: 'birth', birthPane: 'hospital' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },
  'edit-hospital': function(){
    /* 宝宝已出生：医院信息只读 */
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    openHospitalForm();
  },
  'save-hospital': function(){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    if(typeof sheetSubmit === 'function' && sheetSubmit() !== false) closeSheet();
  },

  /* ---- 爸爸清单 ---- */
  'toggle-dad': function(el){
    /* 宝宝已出生：爸爸清单只读 */
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    var key = el.dataset.id;
    if(state.dadTasks[key]) delete state.dadTasks[key];
    else state.dadTasks[key] = true;
    saveState();
    render();
  },
  'dad-add-item': function(){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    openDadItemForm();
  },  'dad-add-stage': function(){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    openDadStageForm();
  },
  'dad-stage-pick': function(el){
    dadStagePick = el.dataset.v || dadStagePick;
    var box = el.parentNode;
    $$('button', box).forEach(function(b){ b.classList.toggle('on', b === el); });
  },
  'save-dad-item': function(){
    if(typeof sheetSubmit === 'function' && sheetSubmit() !== false) closeSheet();
  },
  'save-dad-stage': function(){
    if(typeof sheetSubmit === 'function' && sheetSubmit() !== false) closeSheet();
  },
  /* 改名 / 新建分类共用同一个保存动作 */
  'save-rename': function(){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    if(typeof sheetSubmit === 'function' && sheetSubmit() !== false) closeSheet();
  },
  /* 拖拽把手的占位动作：点一下不勾选，只用于起手拖动 */
  'drag-h': function(){},
  'dad-item-edit': function(el){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    openDadItemForm(el.dataset.id || '');
  },
  'dad-item-del': function(el){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    var id = el.dataset.id || '';
    var target = dadItemRaw(id);
    if(!target) return;
    confirmSheet('删除清单项目',
      '「' + esc(target.title) + '」会从清单里移除，且无法恢复。',
      '删除', function(){
        var ex = state.dadExtra;
        if(target.custom) ex.items = (ex.items || []).filter(function(it){ return it.id !== id; });
        else ex.hiddenItems[id] = true;
        delete state.dadTasks[id];
        Object.keys(ex.itemOrder || {}).forEach(function(stage){
          ex.itemOrder[stage] = ex.itemOrder[stage].filter(function(x){ return x !== id; });
          if(!ex.itemOrder[stage].length) delete ex.itemOrder[stage];
        });
        saveState();
        render();
        toast('已删除');
      }, true);
  },
  'dad-stage-edit': function(el){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    openDadStageEditForm(el.dataset.stage || '');
  },
  'dad-stage-del': function(el){
    if(blockPregWrite(PREG_FROZEN_TIP)) return;
    var stage = el.dataset.stage || '';
    var g = dadStageRaw(stage);
    if(!g) return;
    var list = dadListFor(stage);
    confirmSheet('删除清单分类',
      '「' + esc(g.name) + '」分类' + (list.length ? '和其中的 ' + list.length + ' 个项目' : '') + '会一起移除，且无法恢复。',
      '删除', function(){
        var ex = state.dadExtra;
        if(g.builtin){
          ex.hiddenStages[stage] = true;
        }else{
          ex.stages = (ex.stages || []).filter(function(s){ return s !== stage; });
          ex.items = (ex.items || []).filter(function(it){ return it.stage !== stage; });
        }
        list.forEach(function(it){ delete state.dadTasks[it.id]; });
        ex.stageOrder = (ex.stageOrder || []).filter(function(s){ return s !== stage; });
        delete ex.itemOrder[stage];
        delete ex.stageNames[stage];
        saveState();
        render();
        toast('已删除分类');
      }, true);
  },
  'reset-dad': function(){
    openSheet(
      '重置清单',
      '<p style="font-size:14px;color:var(--ink2);line-height:1.7;margin:2px 0 0">确定清空全部勾选，重新开始吗？此操作不可恢复。</p>',
      '<button class="btn btn-danger btn-block" data-act="sheet-submit">确定重置</button>'
    );
    sheetSubmit = function(){
      state.dadTasks = {};
      listDirty = false;
      saveState();
      closeSheet();
      render();
      toast('已重置');
    };
  },

  /* ---- 出生后记录（二期）：切到独立页面，替换式跳转不堆历史栈 ---- */
  'goto-baby': function(){
    /* 没填出生日期就不放行：宝贝页没有出生天数与周期，进去也是空页 */
    var birth = (state.baby && state.baby.birthDate) || '';
    if(!/^\d{4}-\d{2}-\d{2}$/.test(birth)){
      toast('请先设置宝贝出生日期');
      return;
    }
    /* 从孕期页进来一律落「今天」：上一次在宝宝页停在设置 / 趋势也不沿用 */
    savePageState('baby', { tab: 'today', scrollY: 0 });
    /* 记住下次冷启动直接进宝宝页，再替换式跳转 */
    setStartPage('baby');
    location.replace('baby.html');
  },
  /* 孕期页也能直接填写 / 修改宝贝档案（昵称选填、出生日期必填），与宝贝页共用同一份 state */
  'set-baby-birth': function(){
    var cur  = (state.baby && state.baby.birthDate) || '';
    /* 昵称还没填时，先从孕期昵称里取「妈」字前的字符（小满妈妈 → 小满）作为默认值 */
    var nick = (state.baby && state.baby.nickname) || babyNickFromProfile();
    var body = '<div class="field"><label>昵称（选填）</label>'
             +   '<input class="input" id="pbNickname" maxlength="10" placeholder="如 小宝"'
             +     ' value="' + esc(nick) + '"></div>'
             +   '<div class="field"><label class="req">出生日期</label>'
             +     '<input class="input pick-field" id="pbBirthDate" readonly placeholder="点击选择日期"'
             +       ' value="' + esc(cur) + '" data-act="pick-date" data-target="pbBirthDate"></div>'
             +   '<p class="hint" style="margin-top:2px">出生日期必填，用来算日龄与月龄；'
             +     '昵称已按孕期昵称自动带出，可不填或自行修改。'
             +     '<b>宝宝还没出生请先不要填</b>：保存即视为已出生，孕期会转为只读。</p>';

    openSheet('宝贝档案', body,
      '<button class="btn btn-primary btn-block" data-act="save-baby-profile">保存</button>');
  },
  /* 保存孕期页的宝贝档案表单：日期为空或晚于今天都不放行；
     首次填写等于把孕期切成「已出生」，先让用户二次确认 */
  'save-baby-profile': function(){
    var v = $('#pbBirthDate').value;
    if(!v){ toast('请选择出生日期'); return; }
    if(v > todayStr()){ toast('出生日期不能晚于今天'); return; }
    var nick = ($('#pbNickname').value || '').trim().slice(0, 10);

    var commit = function(){
      if(!state.baby) state.baby = normalizeBaby(null);
      state.baby.nickname = nick;
      state.baby.birthDate = v;
      saveState();
      closeSheet();
      render();
      toast('已保存宝贝档案');
    };

    if(!babyIsBorn()){
      confirmSheet('确认宝宝已出生',
        '保存后孕期会切换为「宝宝已出生」：孕期数据冻结、不能再新增孕期记录，首页也会变成已出生状态。'
        + '只有宝宝真的出生后再填。',
        '确认已出生', commit);
      return;
    }
    commit();
  },

  /* ---- 示例数据 ---- */
  'load-demo': function(){
    loadDemo();
  },
  'demo-load': function(el){
    var mode = el.dataset.mode === 'baby' ? 'baby' : 'preg';
    closeSheet();
    /* 已有宝贝档案时先确认：载入示例会替换原有出生日期与出生后记录 */
    if(mode === 'baby' && babyIsBorn()){
      setTimeout(function(){
        confirmSheet('替换宝贝档案', '当前已有宝贝档案与出生后记录，载入示例会替换它们，确定吗？', '替换', function(){
          demoApply('baby');
        });
      }, 160);
      return;
    }
    setTimeout(function(){ demoApply(mode); }, 160);
  }
};

/* ==================================================================
   14.1 清单拖拽排序
   —— 待产包 / 爸爸清单的分类与条目都可上下拖动换序。
      触屏与鼠标统一走指针事件自行实现，不使用 HTML5 原生 draggable：
      拖动过程中把整行直接搬进目标槽位（DOM 顺序即结果），松手后按顺序落库。
   ================================================================== */
var dgTarget = null;     /* { el, scope, active, startX, startY } 当前拖拽候选 / 进行中的行 */
var dgTouchAt = 0;       /* 最近一次触屏时间，用于忽略浏览器补发的鼠标事件 */
var dgJustEnded = 0;     /* 拖拽结束时间，用于吞掉紧跟着的那次 click */

/**
 * 命中拖拽把手：只有把手能起手拖动，避免点选条目时误触换序。
 *
 * @param {Element} node 事件目标
 * @returns {Element|null} 可拖拽的行元素；没命中返回 null
 */
function dgRowOf(node){
  if(!node || !node.closest) return null;
  var h = node.closest('[data-drag-h]');
  if(!h) return null;
  return h.closest('[data-drag]');
}

/**
 * 同一容器内可拖拽的行（容器即 data-drag-scope 元素，行是它的直接子元素）。
 *
 * @param {Element} scope 拖拽容器
 * @returns {Array<Element>} 行元素数组，顺序即当前展示顺序
 */
function dgRows(scope){
  var out = [];
  if(!scope) return out;
  var kids = scope.children;
  for(var i = 0; i < kids.length; i++){
    if(kids[i].hasAttribute('data-drag')) out.push(kids[i]);
  }
  return out;
}

/**
 * 准备拖拽：记下起手位置，移动超过阈值后才真正开始拖。
 *
 * @param {Element} row 被按住的行
 * @param {number} x 指针横坐标
 * @param {number} y 指针纵坐标
 * @returns {void}
 */
function dgPrepare(row, x, y){
  dgTarget = null;
  if(!row) return;
  /* 宝宝已出生：孕期数据冻结，清单一律只读 */
  if(blockPregWrite(PREG_FROZEN_TIP)) return;
  var scope = row.parentNode;
  if(!scope || !scope.hasAttribute('data-drag-scope')) return;
  dgTarget = { el: row, scope: scope, active: false, startX: x, startY: y };
}

/**
 * 真正进入拖动：加高亮样式并锁住页面滚动与文本选择。
 *
 * @returns {void}
 */
function dgActivate(){
  if(!dgTarget) return;
  dgTarget.active = true;
  dgTarget.el.classList.add('dragging');
  document.body.classList.add('dg-on');
}

/**
 * 按指针位置把行搬到目标槽位：越过某行中线就换到它前面，落到末尾则追加。
 *
 * @param {number} y 指针纵坐标
 * @returns {void}
 */
function dgMoveTo(y){
  if(!dgTarget || !dgTarget.active) return;
  var el = dgTarget.el;
  var rows = dgRows(dgTarget.scope).filter(function(n){ return n !== el; });
  var next = null;
  for(var i = 0; i < rows.length; i++){
    var r = rows[i].getBoundingClientRect();
    if(y < r.top + r.height / 2){ next = rows[i]; break; }
  }
  if(next){
    if(el.nextSibling !== next) dgTarget.scope.insertBefore(el, next);
  }else if(dgTarget.scope.lastElementChild !== el){
    dgTarget.scope.appendChild(el);
  }
}

/**
 * 松手落库：按容器里的实际顺序写回排序字段并保存。
 *
 * @param {boolean} save 是否写回数据；取消传 false，只还原样式
 * @returns {void}
 */
function dgEnd(save){
  var t = dgTarget;
  dgTarget = null;
  if(!t) return;
  t.el.classList.remove('dragging');
  document.body.classList.remove('dg-on');
  if(!t.active) return;
  dgJustEnded = Date.now();
  if(!save) return;

  var keys = dgRows(t.scope).map(function(n){ return n.getAttribute('data-key') || ''; })
    .filter(function(k){ return !!k; });
  if(dgApplyOrder(t.el.getAttribute('data-mod'), t.el.getAttribute('data-kind'),
      t.el.getAttribute('data-group'), keys) === false) return;
  /* 拖动只改内存里的顺序，不立即重绘；点「完成」（或离开编辑态）时整体落库一次 */
  listDirty = true;
  toast('顺序已调整，点「完成」保存');
}

/**
 * 把新的顺序写回对应的数据字段。
 *
 * @param {string} mod 模块：'bag' | 'dad'
 * @param {string} kind 层级：'cat' / 'stage' 为分类，'item' 为条目
 * @param {string|null} group 条目所属分类键（分类层级忽略）
 * @param {Array<string>} keys 新的顺序（分类键或条目 id）
 * @returns {boolean} 写入成功返回 true
 */
function dgApplyOrder(mod, kind, group, keys){
  if(!keys.length) return false;
  if(mod === 'bag'){
    var db = state.deliveryBag;
    if(kind === 'cat') db.catOrder = keys.slice();
    else if(group) db.itemOrder[group] = keys.slice();
    else return false;
    return true;
  }
  if(mod === 'dad'){
    var ex = state.dadExtra;
    if(kind === 'stage') ex.stageOrder = keys.slice();
    else if(group) ex.itemOrder[group] = keys.slice();
    else return false;
    return true;
  }
  return false;
}

/* 触屏：把手按下 → 移动过阈值后开始拖动 → 松手落库 */
document.addEventListener('touchstart', function(e){
  dgTouchAt = Date.now();
  var t = e.touches && e.touches[0];
  if(!t) return;
  var row = dgRowOf(e.target);
  if(row) dgPrepare(row, t.clientX, t.clientY);
}, { passive: true });

document.addEventListener('touchmove', function(e){
  if(!dgTarget) return;
  var t = e.touches && e.touches[0];
  if(!t) return;
  if(!dgTarget.active){
    if(Math.abs(t.clientX - dgTarget.startX) < 6 && Math.abs(t.clientY - dgTarget.startY) < 6) return;
    dgActivate();
  }
  e.preventDefault();          /* 拖动中不让页面跟着滚动 */
  dgMoveTo(t.clientY);
}, { passive: false });

document.addEventListener('touchend', function(){ dgEnd(true); }, { passive: true });
document.addEventListener('touchcancel', function(){ dgEnd(false); }, { passive: true });

/* 鼠标：与触屏同一套逻辑，桌面预览与调试时使用 */
document.addEventListener('mousedown', function(e){
  if(e.button !== 0) return;
  if(Date.now() - dgTouchAt < 900) return;   /* 触屏后浏览器补发的鼠标事件，忽略 */
  var row = dgRowOf(e.target);
  if(row) dgPrepare(row, e.clientX, e.clientY);
});
document.addEventListener('mousemove', function(e){
  if(!dgTarget) return;
  if(!dgTarget.active){
    if(Math.abs(e.clientX - dgTarget.startX) < 4 && Math.abs(e.clientY - dgTarget.startY) < 4) return;
    dgActivate();
  }
  e.preventDefault();
  dgMoveTo(e.clientY);
});
document.addEventListener('mouseup', function(){ dgEnd(true); });

/* ---- 统一的点击分发：认领 data-act，查表执行 ---- */
document.addEventListener('click', function(e){
  /* 长按触发后，手指抬起时 WebView 会补发一次 click（常落在刚弹出的遮罩上），直接忽略 */
  if(lpFiredAt && Date.now() - lpFiredAt < 450){ lpFiredAt = 0; return; }
  /* 拖拽刚结束同理：吞掉这次 click，避免顺带把条目勾上 */
  if(dgJustEnded && Date.now() - dgJustEnded < 450){ dgJustEnded = 0; return; }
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
/* 恢复上次停留的 Tab / 分段 / 筛选 / 搜索词（本机界面状态，不进备份） */
var _pgState = loadPageState('index');
if(_pgState.tab === 'home' || _pgState.tab === 'metrics' || _pgState.tab === 'exams'
   || _pgState.tab === 'timeline' || _pgState.tab === 'birth' || _pgState.tab === 'settings'){
  currentTab = _pgState.tab;
}
if(typeof _pgState.metricPane === 'string') metricPane = _pgState.metricPane;
if(typeof _pgState.birthPane === 'string')  birthPane  = _pgState.birthPane;
if(typeof _pgState.tlFilter === 'string')  tlFilter   = _pgState.tlFilter;
if(typeof _pgState.tlQuery === 'string')   tlQuery    = _pgState.tlQuery;
if(typeof _pgState.tlDay === 'string')     tlDay      = _pgState.tlDay;

applyFontLevel();
render();

/* 首帧稳定后再回到上次的滚动位置 */
if(+_pgState.scrollY > 0){
  setTimeout(function(){ window.scrollTo(0, +_pgState.scrollY || 0); }, 90);
}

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

/* 滚动停止 / 切页 / 页面隐藏时记录当前界面状态 */
bindPageState('index', function(){
  return {
    tab: currentTab,
    metricPane: metricPane,
    birthPane: birthPane,
    tlFilter: tlFilter,
    tlQuery: tlQuery,
    tlDay: tlDay,
    scrollY: Math.round(window.scrollY || 0)
  };
});

/* 首屏稳定后再检查自动备份：满足 7 天且本机有记录才静默补一份 */
maybeAutoBackup();

