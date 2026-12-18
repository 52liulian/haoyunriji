package com.liulian.haoyun;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;

/**
 * 桌面组件的共享数据层：一次读库算出所有尺寸组件需要的字段。
 *
 * 设计要点：
 * 1. 四个尺寸（4×2 孕周 / 4×1 精简 / 2×2 今日 / 4×2 宝宝喂养）共用同一份计算，避免各自重写口径；
 * 2. 孕周、进度、阶段、下次产检的判定规则与页面 src 一一对应，改口径时两边同时改；
 * 3. 只读本应用私有的 haoyun.db，不联网、不需要任何权限。
 */
final class WidgetData {

    /** 数据库名，与 MainActivity.AndroidBridge.DB_NAME 保持一致 */
    private static final String DB_NAME = "haoyun.db";
    private static final long DAY_MS = 86400000L;
    /** 孕期总天数（LMP 起算），与页面 getEdd() 的 +280 天一致 */
    static final int PREGNANCY_DAYS = 280;
    /** 待产包预设项数，与 src/38-views-birth.js 的 BAG_CATS 预设条数一致 */
    private static final int PRESET_BAG_TOTAL = 27;

    /**
     * 产检计划：与页面 src/32-data-exam.js 的 PLAN 完全一致（天数区间，按 LMP 起算）。
     * 顺序即优先级，nextExam 取第一个「未完成且没超过建议期」的项。
     */
    private static final String[][] PLAN = {
            {"us1", "42", "63"},
            {"nt", "77", "97"},
            {"tang", "105", "140"},
            {"struct", "140", "168"},
            {"ogtt", "168", "196"},
            {"nst", "224", "280"},
            {"gbs", "245", "259"}
    };

    /** 检查项 key → 中文名，与页面 EXAM_TYPES 的 label 一致 */
    private static final Map<String, String> TYPE_LABEL = new HashMap<String, String>();

    /**
     * 0–6 个月疫苗计划：与页面 src/37-data-baby.js 的 BABY_VACCINES 完全一致。
     * 每行 { key, 名称, 剂次, 建议月龄 }，顺序即接种顺序。
     */
    private static final String[][] VACCINES = {
            {"hepb1", "乙肝疫苗", "第 1 剂", "0"},
            {"bcg", "卡介苗", "第 1 剂", "0"},
            {"hepb2", "乙肝疫苗", "第 2 剂", "1"},
            {"ipv1", "脊灰灭活疫苗", "第 1 剂", "2"},
            {"ipv2", "脊灰灭活疫苗", "第 2 剂", "3"},
            {"dtap1", "百白破疫苗", "第 1 剂", "3"},
            {"bopv3", "脊灰减毒活疫苗", "第 3 剂", "4"},
            {"dtap2", "百白破疫苗", "第 2 剂", "4"},
            {"dtap3", "百白破疫苗", "第 3 剂", "5"},
            {"hepb3", "乙肝疫苗", "第 3 剂", "6"},
            {"mpsv1", "A 群流脑多糖疫苗", "第 1 剂", "6"}
    };
    static {
        TYPE_LABEL.put("us1", "早孕B超");
        TYPE_LABEL.put("nt", "NT 检查");
        TYPE_LABEL.put("tang", "唐氏筛查");
        TYPE_LABEL.put("nipt", "无创 DNA");
        TYPE_LABEL.put("amnio", "羊水穿刺");
        TYPE_LABEL.put("struct", "大排畸B超");
        TYPE_LABEL.put("ogtt", "糖耐量试验");
        TYPE_LABEL.put("routine", "血尿常规");
        TYPE_LABEL.put("thyroid", "甲功 / 肝肾功能");
        TYPE_LABEL.put("nst", "胎心监护 NST");
        TYPE_LABEL.put("us2", "孕晚期B超");
        TYPE_LABEL.put("gbs", "B 族链球菌");
        TYPE_LABEL.put("other", "其他检查");
    }

    /** 有档案时 days >= 0；无档案时 days = -1，各组件显示空态 */
    int days = -1;
    /** 距预产期天数，可为负（已过预产期） */
    long toEdd = 0;
    /** 预产期 'YYYY-MM-DD' */
    String edd = "";
    /** 孕期进度百分比 0–100 */
    int pct = 0;
    /** 孕期阶段：孕早期 / 孕中期 / 孕晚期 */
    String stage = "";
    /** 下次产检名称，如「NT 检查」；无待做项时为空 */
    String nextExam = "";
    /** 下次产检时间提示，如「现在可做」「约 2 周后」 */
    String nextExamWhen = "";
    /** 下次产检的建议日期区间，如「11-26 ~ 12-10」 */
    String examWindow = "";
    /** 待产包：已备项数 / 总项数 */
    int bagDone = 0;
    int bagTotal = 0;
    /** 今日补剂：已打卡项数 / 清单总项数 */
    int suppDone = 0;
    int suppTotal = 0;
    /** 最新体重（kg，两位小数去尾）与较孕前增重；无数据时为空 */
    String weight = "";
    String weightGain = "";

    /** 是否填过宝宝出生日期；false 时喂养组件显示空态 */
    boolean hasBaby = false;
    /** 宝宝昵称，可为空；组件顶部胶囊优先显示它 */
    String babyName = "";
    /** 出生第几天（出生当天为 0），与页面 babyAgeDays() 同口径 */
    int babyDays = -1;
    /** 今日喂养汇总：次数 / 母乳分钟 / 瓶喂与配方奶量（ml） */
    int feedCount = 0;
    int feedBreastMin = 0;
    int feedBottleMl = 0;
    /** 今日睡眠分钟与大小便次数 */
    int sleepMin = 0;
    int diaperCount = 0;
    /** 最近一次喂养：时间文案（今天 08:30 / 昨天 21:30 / 12月16日 21:30）、内容与距现在多久 */
    String lastFeedWhen = "";
    String lastFeedDesc = "";
    String lastFeedAgo = "";

    /** 下次疫苗：名称、剂次、建议接种日期（yyyy-MM-dd）、距建议日期的文案 */
    String nextVaccineName = "";
    String nextVaccineDose = "";
    String nextVaccineDate = "";
    String nextVaccineWhen = "";
    /** 疫苗计划完成数 / 计划总数 */
    int vaccineDone = 0;
    int vaccineTotal = 0;

    /** 末次月经对应的 UTC 午夜毫秒，用于把产检计划天数换算成日期 */
    private long lmpMs = Long.MIN_VALUE;

    /** 是否有可用孕期档案 */
    boolean hasProfile() {
        return days >= 0;
    }

    /** 孕周文本：24 周 4 天 → 24 / 4 分开返回，供布局用不同字号 */
    int weekNum() {
        return days < 0 ? 0 : days / 7;
    }

    int dayNum() {
        return days < 0 ? 0 : days % 7;
    }

    /**
     * 读库并算出所有组件需要的字段。
     * 任何异常都吞掉，返回空态数据，保证桌面组件不会因数据问题崩溃。
     *
     * @param context 应用上下文
     * @return 计算好的快照，永不为 null
     */
    static WidgetData load(Context context) {
        WidgetData d = new WidgetData();
        SQLiteDatabase db = null;
        try {
            db = context.openOrCreateDatabase(DB_NAME, Context.MODE_PRIVATE, null);
            ensureTables(db);
            readProfile(db, d);
            if (d.hasProfile()) {
                readNextExam(db, d);
            }
            readWeights(db, d);
            readSupplements(db, d);
            readDeliveryBag(db, d);
            readBaby(db, d);
        } catch (Exception ignored) {
            /* 读库失败：保持空态 */
        } finally {
            if (db != null) {
                db.close();
            }
        }
        return d;
    }

    /** 建表兜底：组件可能在 App 首次启动前就被添加到桌面 */
    private static void ensureTables(SQLiteDatabase db) {
        try {
            db.execSQL("CREATE TABLE IF NOT EXISTS profile ("
                    + "id INTEGER PRIMARY KEY CHECK(id=1), "
                    + "name TEXT, lmp TEXT, edd TEXT, height TEXT, preWeight TEXT, "
                    + "province TEXT, city TEXT)");
            db.execSQL("CREATE TABLE IF NOT EXISTS exams ("
                    + "seq INTEGER, id TEXT PRIMARY KEY, date TEXT, type TEXT, hospital TEXT, "
                    + "result TEXT, fee TEXT, feeType TEXT, note TEXT, created INTEGER)");
            db.execSQL("CREATE TABLE IF NOT EXISTS weights ("
                    + "seq INTEGER, id TEXT PRIMARY KEY, date TEXT, kg TEXT, note TEXT, "
                    + "created INTEGER)");
            db.execSQL("CREATE TABLE IF NOT EXISTS misc (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
            /* 出生后记录（二期）：喂养组件要在 App 首次启动前也能读到空表不报错 */
            db.execSQL("CREATE TABLE IF NOT EXISTS baby_profile ("
                    + "id INTEGER PRIMARY KEY CHECK(id=1), nickname TEXT, birthDate TEXT)");
            db.execSQL("CREATE TABLE IF NOT EXISTS baby_records ("
                    + "seq INTEGER, id TEXT PRIMARY KEY, kind TEXT, date TEXT, time TEXT, "
                    + "payload TEXT, created INTEGER)");

        } catch (Exception ignored) {
            /* 建表失败不阻断，后续查询异常由外层兜底 */
        }
    }

    /** 读档案：算孕周、预产期、进度、阶段 */
    private static void readProfile(SQLiteDatabase db, WidgetData d) {
        Cursor c = null;
        try {
            c = db.rawQuery("SELECT lmp,edd FROM profile WHERE id=1", null);
            if (c == null || !c.moveToFirst()) {
                return;
            }
            String lmp = c.getString(0);
            String edd = c.getString(1);
            long lmpMs = parseUtcMidnight(lmp);
            if (lmpMs == Long.MIN_VALUE) {
                return;
            }
            long todayMs = todayLocalDateUtcMidnight();
            long days = Math.round((todayMs - lmpMs) / (double) DAY_MS);
            if (days < 0) {
                return;
            }
            long eddMs = parseUtcMidnight(edd);
            if (eddMs == Long.MIN_VALUE) {
                eddMs = lmpMs + (long) PREGNANCY_DAYS * DAY_MS;
            }
            d.days = (int) days;
            d.lmpMs = lmpMs;
            d.toEdd = Math.round((eddMs - todayMs) / (double) DAY_MS);
            d.edd = (edd != null && !edd.isEmpty()) ? edd.trim() : formatUtcDate(eddMs);
            d.pct = (int) Math.max(0, Math.min(100,
                    Math.round(days * 100.0 / PREGNANCY_DAYS)));
            d.stage = stageName(d.days);
        } catch (Exception ignored) {
            /* 保持空态 */
        } finally {
            if (c != null) {
                c.close();
            }
        }
    }

    /** 下次产检：与页面 nextPlanItem() 同口径 */
    private static void readNextExam(SQLiteDatabase db, WidgetData d) {
        Set<String> done = new HashSet<String>();
        Cursor c = null;
        try {
            c = db.rawQuery("SELECT type FROM exams", null);
            while (c != null && c.moveToNext()) {
                String t = c.getString(0);
                if (t != null) {
                    done.add(t);
                }
            }
        } catch (Exception ignored) {
            /* 当作没有任何已完成项 */
        } finally {
            if (c != null) {
                c.close();
            }
        }
        for (int i = 0; i < PLAN.length; i++) {
            String key = PLAN[i][0];
            int from = Integer.parseInt(PLAN[i][1]);
            int to = Integer.parseInt(PLAN[i][2]);
            if (done.contains(key)) {
                continue;
            }
            if (d.days > to) {
                continue;
            }
            String label = TYPE_LABEL.get(key);
            d.nextExam = label == null ? "产检" : label;
            if (d.days >= from) {
                d.nextExamWhen = "现在可做";
            } else {
                int wait = (int) Math.ceil((from - d.days) / 7.0);
                d.nextExamWhen = "约 " + wait + " 周后";
            }
            /* 建议日期区间：LMP + from 天 ~ LMP + to 天，页面口径同样按天数区间 */
            if (d.lmpMs != Long.MIN_VALUE) {
                d.examWindow = formatMonthDay(d.lmpMs + (long) from * DAY_MS)
                        + " ~ " + formatMonthDay(d.lmpMs + (long) to * DAY_MS);
            }
            return;
        }
    }

    /**
     * 待产包进度：misc.deliveryBag = {checked:{id:true}, custom:[{id,name,cat}]}。
     * 总项数 = 预设项数 + 自定义项数；预设固定 27 项（与 src/38-views-birth.js 的 BAG_CATS 一致），
     * 若后续调整预设条数，需同步这里的常量。
     */
    private static void readDeliveryBag(SQLiteDatabase db, WidgetData d) {
        Cursor c = null;
        try {
            c = db.rawQuery("SELECT v FROM misc WHERE k='deliveryBag'", null);
            int custom = 0;
            int done = 0;
            if (c != null && c.moveToFirst()) {
                JSONObject o = new JSONObject(c.getString(0));
                JSONObject checked = o.optJSONObject("checked");
                if (checked != null) {
                    done = checked.length();
                }
                JSONArray arr = o.optJSONArray("custom");
                if (arr != null) {
                    custom = arr.length();
                }
            }
            d.bagTotal = PRESET_BAG_TOTAL + custom;
            d.bagDone = Math.min(done, d.bagTotal);
        } catch (Exception ignored) {
            /* 无待产包数据：保持 0 / 预设总数 */
        } finally {
            if (c != null) {
                c.close();
            }
        }
    }

    /** 最新体重与较孕前增重 */
    private static void readWeights(SQLiteDatabase db, WidgetData d) {
        Cursor c = null;
        String preWeight = "";
        try {
            c = db.rawQuery("SELECT preWeight FROM profile WHERE id=1", null);
            if (c != null && c.moveToFirst()) {
                preWeight = c.getString(0) == null ? "" : c.getString(0).trim();
            }
            c.close();
            c = null;
            c = db.rawQuery("SELECT kg FROM weights WHERE kg IS NOT NULL AND kg<>'' "
                    + "ORDER BY date DESC, created DESC LIMIT 1", null);
            if (c != null && c.moveToFirst()) {
                String kg = c.getString(0);
                double latest = Double.parseDouble(kg);
                d.weight = trimNum(latest);
                double pre = 0;
                boolean hasPre = false;
                try {
                    pre = Double.parseDouble(preWeight);
                    hasPre = pre > 0;
                } catch (Exception ignored) {
                    hasPre = false;
                }
                if (hasPre) {
                    double gain = latest - pre;
                    d.weightGain = (gain >= 0 ? "+" : "") + trimNum(gain);
                }
            }
        } catch (Exception ignored) {
            /* 无体重数据或解析失败：保持空 */
        } finally {
            if (c != null) {
                c.close();
            }
        }
    }

    /** 今日补剂打卡进度：misc.supplements = {items:[{id,name}], days:{'YYYY-MM-DD':[id]}} */
    private static void readSupplements(SQLiteDatabase db, WidgetData d) {
        Cursor c = null;
        try {
            c = db.rawQuery("SELECT v FROM misc WHERE k='supplements'", null);
            if (c == null || !c.moveToFirst()) {
                return;
            }
            JSONObject o = new JSONObject(c.getString(0));
            JSONArray items = o.optJSONArray("items");
            if (items == null) {
                return;
            }
            Set<String> ids = new HashSet<String>();
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.optJSONObject(i);
                if (it != null && it.optString("id").length() > 0) {
                    ids.add(it.optString("id"));
                }
            }
            d.suppTotal = ids.size();
            JSONObject days = o.optJSONObject("days");
            if (days == null) {
                return;
            }
            JSONArray today = days.optJSONArray(todayStr());
            if (today == null) {
                return;
            }
            int hit = 0;
            for (int i = 0; i < today.length(); i++) {
                if (ids.contains(today.optString(i))) {
                    hit++;
                }
            }
            d.suppDone = hit;
        } catch (Exception ignored) {
            /* JSON 结构异常：当作没有补剂清单 */
        } finally {
            if (c != null) {
                c.close();
            }
        }
    }

    /**
     * 宝宝喂养期数据：出生第几天、今日喂养 / 睡眠 / 大小便汇总、最近一次喂养。
     * 口径与页面 src/31-baby-state.js 的 babyDayStat() 与 babyRecordSummary() 保持一致。
     *
     * @param db 已打开的数据库
     * @param d  待填充的数据快照
     */
    private static void readBaby(SQLiteDatabase db, WidgetData d) {
        String birth = "";
        Cursor c = null;
        try {
            c = db.rawQuery("SELECT nickname,birthDate FROM baby_profile WHERE id=1", null);
            if (c != null && c.moveToFirst()) {
                String nick = c.getString(0);
                d.babyName = nick == null ? "" : nick.trim();
                birth = c.getString(1) == null ? "" : c.getString(1).trim();
            }
        } catch (Exception ignored) {
            /* 没建档：保持空态 */
        } finally {
            if (c != null) {
                c.close();
                c = null;
            }
        }
        long birthMs = parseUtcMidnight(birth);
        if (birthMs == Long.MIN_VALUE) {
            return;
        }
        long days = Math.round((todayLocalDateUtcMidnight() - birthMs) / (double) DAY_MS);
        if (days < 0) {
            return;
        }
        d.hasBaby = true;
        d.babyDays = (int) days;

        /* 今日汇总 */
        try {
            c = db.rawQuery("SELECT kind,payload FROM baby_records WHERE date=?",
                    new String[]{todayStr()});
            while (c != null && c.moveToNext()) {
                String kind = c.getString(0);
                if (kind == null) {
                    continue;
                }
                JSONObject p = jsonOf(c.getString(1));
                if ("feed".equals(kind)) {
                    d.feedCount++;
                    String way = p.optString("way", "");
                    if ("bottle".equals(way) || "formula".equals(way)) {
                        d.feedBottleMl += (int) Math.round(optNum(p, "ml"));
                    } else {
                        d.feedBreastMin += (int) Math.round(optNum(p, "minutes"));
                    }
                } else if ("sleep".equals(kind)) {
                    d.sleepMin += sleepMinutes(p);
                } else if ("diaper".equals(kind)) {
                    d.diaperCount += diaperCount(p);
                }
            }
        } catch (Exception ignored) {
            /* 汇总失败：保持 0 */
        } finally {
            if (c != null) {
                c.close();
                c = null;
            }
        }

        /* 最近一次喂养：有 time 的排前面，同日按时间倒序 */
        try {
            c = db.rawQuery("SELECT date,time,payload FROM baby_records WHERE kind='feed' "
                    + "ORDER BY date DESC, time DESC, created DESC LIMIT 1", null);
            if (c != null && c.moveToFirst()) {
                String date = c.getString(0) == null ? "" : c.getString(0).trim();
                String time = c.getString(1) == null ? "" : c.getString(1).trim();
                JSONObject p = jsonOf(c.getString(2));
                d.lastFeedWhen = feedWhenText(date, time);
                d.lastFeedDesc = feedDescText(p);
                d.lastFeedAgo = feedAgoText(date, time);
            }
        } catch (Exception ignored) {
            /* 没有喂养记录：保持空 */
        } finally {
            if (c != null) {
                c.close();
            }
        }

        readVaccine(db, d, birth);
    }

    /**
     * 读疫苗计划进度：按计划顺序取第一剂未记录的，用出生日期 + 建议月龄推算建议接种日期。
     *
     * @param db    只读数据库
     * @param d     数据快照，写入下次疫苗与完成数
     * @param birth 出生日期（yyyy-MM-dd）
     */
    private static void readVaccine(SQLiteDatabase db, WidgetData d, String birth) {
        Set<String> done = new HashSet<String>();
        Cursor c = null;
        try {
            c = db.rawQuery("SELECT payload FROM baby_records WHERE kind='vaccine'", null);
            while (c != null && c.moveToNext()) {
                String key = jsonOf(c.getString(0)).optString("key", "");
                if (key.length() > 0) {
                    done.add(key);
                }
            }
        } catch (Exception ignored) {
            /* 读不到就当没记录，仍然显示第一剂 */
        } finally {
            if (c != null) {
                c.close();
            }
        }

        d.vaccineTotal = VACCINES.length;
        int count = 0;
        String[] next = null;
        for (int i = 0; i < VACCINES.length; i++) {
            if (done.contains(VACCINES[i][0])) {
                count++;
            } else if (next == null) {
                next = VACCINES[i];
            }
        }
        d.vaccineDone = count;
        if (next == null) {
            d.nextVaccineName = "疫苗计划已全部完成";
            d.nextVaccineDose = "";
            d.nextVaccineDate = "";
            d.nextVaccineWhen = "";
            return;
        }

        d.nextVaccineName = next[1];
        d.nextVaccineDose = next[2];
        long birthMs = parseUtcMidnight(birth);
        if (birthMs == Long.MIN_VALUE) {
            return;
        }
        long due = addMonthsUtc(birthMs, Integer.parseInt(next[3]));
        d.nextVaccineDate = formatUtcDate(due);
        long diff = Math.round((due - todayLocalDateUtcMidnight()) / (double) DAY_MS);
        if (diff > 0) {
            d.nextVaccineWhen = "还有 " + diff + " 天";
        } else if (diff == 0) {
            d.nextVaccineWhen = "今天可以接种";
        } else {
            d.nextVaccineWhen = "已晚 " + (-diff) + " 天";
        }
    }

    /**
     * 在 UTC 日期上加月数，返回新的 UTC 午夜毫秒。
     *
     * @param ms     起始 UTC 午夜毫秒
     * @param months 要加的月数，0 表示原样
     * @return 加完后的 UTC 午夜毫秒
     */
    private static long addMonthsUtc(long ms, int months) {
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        cal.setTimeInMillis(ms);
        cal.add(Calendar.MONTH, months);
        cal.set(Calendar.HOUR_OF_DAY, 0);
        cal.set(Calendar.MINUTE, 0);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        return cal.getTimeInMillis();
    }

    /** 解析 payload；空或非法时返回空对象，避免各处判空 */
    private static JSONObject jsonOf(String s) {
        try {
            if (s != null && s.length() > 0) {
                return new JSONObject(s);
            }
        } catch (Exception ignored) {
            /* 结构异常按空对象处理 */
        }
        return new JSONObject();
    }

    /** 取 JSON 里的数值字段，缺失或非法按 0 */
    private static double optNum(JSONObject o, String key) {
        if (o == null) {
            return 0;
        }
        try {
            return Double.parseDouble(o.optString(key, "").trim());
        } catch (Exception e) {
            return 0;
        }
    }

    /**
     * 睡眠时长（分钟）：起止时间都在时按差值算，跨零点补一天；缺一端记 0。
     *
     * @param p 记录 payload
     * @return 分钟数
     */
    private static int sleepMinutes(JSONObject p) {
        Integer s = parseHm(p == null ? "" : p.optString("start", ""));
        Integer e = parseHm(p == null ? "" : p.optString("end", ""));
        if (s == null || e == null || s.intValue() == e.intValue()) {
            return 0;
        }
        int diff = e.intValue() - s.intValue();
        if (diff < 0) {
            diff += 1440;
        }
        return diff;
    }

    /**
     * 一条大小便记录折算的次数：小便 + 大便；旧记录只有 count 时回退到它。
     *
     * @param p 记录 payload
     * @return 次数，最少按 1 计
     */
    private static int diaperCount(JSONObject p) {
        if (p == null) {
            return 1;
        }
        int n = (int) Math.round(optNum(p, "pee") + optNum(p, "poop"));
        if (n > 0) {
            return n;
        }
        int old = (int) Math.round(optNum(p, "count"));
        return old > 0 ? old : 1;
    }

    /** 'HH:mm' → 当天分钟数；非法返回 null */
    private static Integer parseHm(String s) {
        try {
            String[] p = s.trim().split(":");
            if (p.length != 2) {
                return null;
            }
            int h = Integer.parseInt(p[0].trim());
            int m = Integer.parseInt(p[1].trim());
            if (h < 0 || h > 23 || m < 0 || m > 59) {
                return null;
            }
            return Integer.valueOf(h * 60 + m);
        } catch (Exception e) {
            return null;
        }
    }

    /** 最近一次喂养的时间文案：今天 08:30 / 昨天 21:30 / 12月16日 21:30 */
    private static String feedWhenText(String date, String time) {
        String day;
        if (todayStr().equals(date)) {
            day = "今天";
        } else if (yesterdayStr().equals(date)) {
            day = "昨天";
        } else {
            day = fmtCn(date);
        }
        return time.isEmpty() ? day : (day + " " + time);
    }

    /** 最近一次喂养的内容：母乳 15 分钟 / 瓶喂 90 ml / 配方奶 90 ml */
    private static String feedDescText(JSONObject p) {
        String way = p.optString("way", "");
        if ("bottle".equals(way) || "formula".equals(way)) {
            int ml = (int) Math.round(optNum(p, "ml"));
            String label = "formula".equals(way) ? "配方奶" : "瓶喂";
            return ml > 0 ? (label + " " + ml + " ml") : label;
        }
        int min = (int) Math.round(optNum(p, "minutes"));
        return min > 0 ? ("母乳 " + min + " 分钟") : "母乳";
    }

    /** 距上次喂养多久：刚刚 / N 分钟前 / N 小时 M 分前 / N 天前；没填时间时留空 */
    private static String feedAgoText(String date, String time) {
        Integer hm = parseHm(time);
        if (hm == null) {
            return "";
        }
        long dayStart = parseUtcMidnight(date);
        if (dayStart == Long.MIN_VALUE) {
            return "";
        }
        /* 记录时间是本地时区的「日期 + 时分」，换算成本地毫秒后与当前时间相减 */
        Calendar cal = Calendar.getInstance();
        cal.setTimeInMillis(dayStart);
        Calendar local = Calendar.getInstance();
        local.clear();
        local.set(cal.get(Calendar.YEAR), cal.get(Calendar.MONTH), cal.get(Calendar.DAY_OF_MONTH),
                hm.intValue() / 60, hm.intValue() % 60);
        long min = Math.round((System.currentTimeMillis() - local.getTimeInMillis()) / 60000.0);
        if (min <= 0) {
            return "刚刚";
        }
        if (min < 60) {
            return min + " 分钟前";
        }
        if (min < 1440) {
            long h = min / 60;
            long rest = min % 60;
            return h + " 小时" + (rest > 0 ? " " + rest + " 分" : "") + "前";
        }
        return (min / 1440) + " 天前";
    }

    /** 昨天的 'YYYY-MM-DD'（本地时区） */
    private static String yesterdayStr() {
        Calendar now = Calendar.getInstance();
        now.add(Calendar.DAY_OF_MONTH, -1);
        return now.get(Calendar.YEAR) + "-" + pad(now.get(Calendar.MONTH) + 1)
                + "-" + pad(now.get(Calendar.DAY_OF_MONTH));
    }

    /** 'YYYY-MM-DD' → 中文短日期，如 '12月16日'；非法时原样返回 */
    private static String fmtCn(String s) {
        try {
            String[] p = s.split("-");
            if (p.length != 3) {
                return s;
            }
            return Integer.parseInt(p[1]) + "月" + Integer.parseInt(p[2]) + "日";
        } catch (Exception e) {
            return s;
        }
    }

    /** 分钟数 → 「8 小时 20 分」；0 分钟返回空串 */
    static String fmtMinutes(int m) {
        if (m <= 0) {
            return "";
        }
        int h = m / 60;
        int rest = m % 60;
        if (h == 0) {
            return rest + " 分钟";
        }
        return h + " 小时" + (rest > 0 ? " " + rest + " 分" : "");
    }

    /**
     * 桌面是否已添加任意尺寸的本应用组件。
     * 各尺寸分别查询，任一存在即视为「已添加」。
     *
     * @param context 应用上下文
     * @return true 表示桌面上至少有一个本应用组件
     */
    static boolean isAnyPinned(Context context) {
        try {
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            Class<?>[] all = {HaoyunWidgetProvider.class,
                    HaoyunCompactWidgetProvider.class, HaoyunTodayWidgetProvider.class,
                    BabyWidgetProvider.class, BabyMiniWidgetProvider.class};

            for (int i = 0; i < all.length; i++) {
                int[] ids = manager.getAppWidgetIds(new ComponentName(context, all[i]));
                if (ids != null && ids.length > 0) {
                    return true;
                }
            }
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * 刷新全部尺寸的桌面组件。
     * App 内每次写库成功后由 MainActivity 调用，实现「改了就变」。
     *
     * @param context 任意应用上下文
     */
    static void refreshAll(Context context) {
        if (context == null) {
            return;
        }
        try {
            AppWidgetManager manager = AppWidgetManager.getInstance(context);
            WidgetData data = load(context);
            update(manager, context, HaoyunWidgetProvider.class, data);
            update(manager, context, HaoyunCompactWidgetProvider.class, data);
            update(manager, context, HaoyunTodayWidgetProvider.class, data);
            update(manager, context, BabyWidgetProvider.class, data);
            update(manager, context, BabyMiniWidgetProvider.class, data);
        } catch (Exception ignored) {
            /* 组件刷新失败不影响主流程 */
        }
    }

    private static void update(AppWidgetManager manager, Context context,
                               Class<?> provider, WidgetData data) {
        try {
            ComponentName cn = new ComponentName(context, provider);
            int[] ids = manager.getAppWidgetIds(cn);
            if (ids == null || ids.length == 0) {
                return;
            }
            if (provider == HaoyunWidgetProvider.class) {
                /* 4×2 的轮播页状态按实例保存，必须逐个构建 */
                for (int i = 0; i < ids.length; i++) {
                    manager.updateAppWidget(ids[i],
                            HaoyunWidgetProvider.build(context, data, ids[i]));
                }
                return;
            }
            if (provider == BabyWidgetProvider.class) {
                /* 宝宝 4×2 也有两页轮播，同样按实例构建 */
                for (int i = 0; i < ids.length; i++) {
                    manager.updateAppWidget(ids[i],
                            BabyWidgetProvider.build(context, data, ids[i]));
                }
                return;
            }
            android.widget.RemoteViews rv;
            if (provider == HaoyunCompactWidgetProvider.class) {
                rv = HaoyunCompactWidgetProvider.build(context, data);
            } else if (provider == BabyMiniWidgetProvider.class) {
                rv = BabyMiniWidgetProvider.build(context, data);
            } else {
                rv = HaoyunTodayWidgetProvider.build(context, data);
            }
            manager.updateAppWidget(ids, rv);
        } catch (Exception ignored) {
            /* 单个组件刷新失败不影响其它 */
        }
    }

    /**
     * 构造点击组件打开 App 的 PendingIntent。
     *
     * @param context 应用上下文
     * @param tab     目标 Tab（home / metrics / exams / timeline），空则停在概览
     * @param reqCode 不同点击区域用不同 requestCode，避免 PendingIntent 互相覆盖
     * @return 可 setOnClickPendingIntent 的 PendingIntent
     */
    static PendingIntent launchIntent(Context context, String tab, int reqCode) {
        return launchIntent(context, tab, null, reqCode);
    }

    /**
     * 构造点击组件打开 App 的 PendingIntent（可带页面内快捷动作）。
     *
     * @param context 应用上下文
     * @param tab     目标 Tab，空则停在概览
     * @param action  页面内快捷动作：add-weight（体重录入）/ supp（补剂打卡）/ null
     * @param reqCode 不同点击区域用不同 requestCode，避免 PendingIntent 互相覆盖
     * @return 可 setOnClickPendingIntent 的 PendingIntent
     */
    static PendingIntent launchIntent(Context context, String tab, String action, int reqCode) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (tab != null && tab.length() > 0) {
            intent.putExtra(MainActivity.EXTRA_TAB, tab);
        }
        if (action != null && action.length() > 0) {
            intent.putExtra(MainActivity.EXTRA_ACTION, action);
        }
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getActivity(context, reqCode, intent, flags);
    }

    /**
     * 构造「打开宝宝页」的 PendingIntent：带 page=baby，可再带宝宝页内的快捷动作。
     *
     * @param context 应用上下文
     * @param action  宝宝页动作：add-feed（喂养录入）/ null
     * @param reqCode 不同点击区域用不同 requestCode，避免互相覆盖
     * @return 可 setOnClickPendingIntent 的 PendingIntent
     */
    static PendingIntent launchBabyIntent(Context context, String action, int reqCode) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        intent.putExtra(MainActivity.EXTRA_PAGE, "baby");
        intent.putExtra(MainActivity.EXTRA_TAB, "today");
        if (action != null && action.length() > 0) {
            intent.putExtra(MainActivity.EXTRA_ACTION, action);
        }
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getActivity(context, reqCode, intent, flags);
    }

    /**
     * 构造「打开宝宝页并停到指定 Tab」的 PendingIntent。
     *
     * @param context 应用上下文
     * @param tab     宝宝页 Tab：today / trend / vaccine / timeline
     * @param reqCode 不同点击区域用不同 requestCode，避免 PendingIntent 互相覆盖
     * @return 可 setOnClickPendingIntent 的 PendingIntent
     */
    static PendingIntent launchBabyTab(Context context, String tab, int reqCode) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        intent.putExtra(MainActivity.EXTRA_PAGE, "baby");
        intent.putExtra(MainActivity.EXTRA_TAB, tab);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getActivity(context, reqCode, intent, flags);
    }

    /** 孕期阶段名称，阈值与页面 stageOf() 一致 */
    private static String stageName(int days) {
        if (days < 98) {
            return "孕早期";
        }
        if (days < 196) {
            return "孕中期";
        }
        return "孕晚期";
    }

    /** 'YYYY-MM-DD' → 该日 UTC 午夜的毫秒数；非法返回 Long.MIN_VALUE */
    private static long parseUtcMidnight(String s) {
        try {
            if (s == null) {
                return Long.MIN_VALUE;
            }
            String[] p = s.trim().split("-");
            if (p.length != 3) {
                return Long.MIN_VALUE;
            }
            Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
            cal.clear();
            cal.set(Integer.parseInt(p[0]), Integer.parseInt(p[1]) - 1, Integer.parseInt(p[2]));
            return cal.getTimeInMillis();
        } catch (Exception e) {
            return Long.MIN_VALUE;
        }
    }

    /** 今天（本地时区）的日历日期 → 对应 UTC 午夜毫秒，等价页面 d2n(todayStr()) */
    private static long todayLocalDateUtcMidnight() {
        Calendar now = Calendar.getInstance();
        int y = now.get(Calendar.YEAR);
        int m = now.get(Calendar.MONTH);
        int day = now.get(Calendar.DAY_OF_MONTH);
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        cal.clear();
        cal.set(y, m, day);
        return cal.getTimeInMillis();
    }

    /** 今天的 'YYYY-MM-DD'（本地时区），与页面 todayStr() 一致 */
    static String todayStr() {
        Calendar now = Calendar.getInstance();
        return now.get(Calendar.YEAR) + "-" + pad(now.get(Calendar.MONTH) + 1)
                + "-" + pad(now.get(Calendar.DAY_OF_MONTH));
    }

    /** 今天的中文日期，如 '12月15日'，与页面 fmtCN(todayStr()) 一致 */
    static String todayCn() {
        Calendar now = Calendar.getInstance();
        return (now.get(Calendar.MONTH) + 1) + "月" + now.get(Calendar.DAY_OF_MONTH) + "日";
    }

    /** UTC 毫秒 → 'MM-dd'，用于产检建议日期区间 */
    private static String formatMonthDay(long ms) {
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        cal.setTimeInMillis(ms);
        return pad(cal.get(Calendar.MONTH) + 1) + "-" + pad(cal.get(Calendar.DAY_OF_MONTH));
    }

    /** UTC 毫秒 → 'YYYY-MM-DD' */
    private static String formatUtcDate(long ms) {
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        cal.setTimeInMillis(ms);
        return cal.get(Calendar.YEAR) + "-" + pad(cal.get(Calendar.MONTH) + 1)
                + "-" + pad(cal.get(Calendar.DAY_OF_MONTH));
    }

    /** 数字保留一位小数并去掉多余的 .0，用于体重与增重 */
    private static String trimNum(double v) {
        String s = String.format(java.util.Locale.US, "%.1f", v);
        if (s.endsWith(".0")) {
            s = s.substring(0, s.length() - 2);
        }
        return s;
    }

    private static String pad(int n) {
        return n < 10 ? "0" + n : String.valueOf(n);
    }

    private WidgetData() {
    }
}
