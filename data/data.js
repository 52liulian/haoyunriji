'use strict';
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

/* ==================================================================
   数据：孩子出生后记录（0–6 个月）静态表
   —— 只列枚举与计划，不写任何结论性文案。
   ================================================================== */

/* 喂养方式三选一：母乳按分钟、瓶喂与配方按 ml，两边不互算 */
var BABY_FEED_WAYS = [
  { k: 'breast',  label: '母乳',   unit: 'min', hint: '记录时长（分钟）' },
  { k: 'bottle',  label: '瓶喂',   unit: 'ml',  hint: '记录奶量（ml）' },
  { k: 'formula', label: '配方奶', unit: 'ml',  hint: '记录奶量（ml）' }
];

/* 母乳侧别：可留空 */
var BABY_BREAST_SIDES = ['双侧', '左侧', '右侧'];

/* 大小便分类 */
var BABY_DIAPER_KINDS = ['小便', '大便', '大小便'];

/* 大便性状：可留空 */
var BABY_STOOL_TYPES = ['糊状', '偏稀', '偏干', '奶瓣', '泡沫', '其他'];

/* 黄疸经皮测量部位：可留空 */
var BABY_JAUNDICE_SITES = ['额头', '脸颊', '胸口', '其他'];

/* 0–6 个月国家免疫规划疫苗：at 为建议月龄，用于推算建议接种日期 */
var BABY_VACCINES = [
  { key: 'hepb1', name: '乙肝疫苗',         dose: '第 1 剂', at: 0, atText: '出生时' },
  { key: 'bcg',   name: '卡介苗',           dose: '第 1 剂', at: 0, atText: '出生时' },
  { key: 'hepb2', name: '乙肝疫苗',         dose: '第 2 剂', at: 1, atText: '1 月龄' },
  { key: 'ipv1',  name: '脊灰灭活疫苗',     dose: '第 1 剂', at: 2, atText: '2 月龄' },
  { key: 'ipv2',  name: '脊灰灭活疫苗',     dose: '第 2 剂', at: 3, atText: '3 月龄' },
  { key: 'dtap1', name: '百白破疫苗',       dose: '第 1 剂', at: 3, atText: '3 月龄' },
  { key: 'bopv3', name: '脊灰减毒活疫苗',   dose: '第 3 剂', at: 4, atText: '4 月龄' },
  { key: 'dtap2', name: '百白破疫苗',       dose: '第 2 剂', at: 4, atText: '4 月龄' },
  { key: 'dtap3', name: '百白破疫苗',       dose: '第 3 剂', at: 5, atText: '5 月龄' },
  { key: 'hepb3', name: '乙肝疫苗',         dose: '第 3 剂', at: 6, atText: '6 月龄' },
  { key: 'mpsv1', name: 'A 群流脑多糖疫苗', dose: '第 1 剂', at: 6, atText: '6 月龄' }
];

