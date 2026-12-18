package com.liulian.haoyun;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * WebView 壳活动：加载打包在 assets 中的单文件应用（好孕日记）。
 *
 * 在 v1.0.0 基础上新增：
 * 1. 原生备份导出：JS 调 AndroidBridge.saveFile()，弹出系统「另存为」，
 *    把 JSON / CSV 写入用户选择的位置（SAF，无需存储权限）；
 * 2. 导入备份：实现 onShowFileChooser，让页面的 <input type="file">
 *    能唤起系统文件选择器，FileReader 正常读取所选备份文件；
 * 3. JS 对话框支持：实现 onJsAlert / onJsConfirm，
 *    导入前「覆盖确认」等 confirm() 弹窗才能正常出现；
 * 4. 清单声明旧版读写存储权限（API 32 及以下生效，SAF 本身免权限）；
 * 5. 数据层改用 SQLite：kv 表存整份 JSON，突破 localStorage 容量上限，
 *    首次升级自动迁移旧 localStorage 数据；JSON 导入导出保持不变；
 * 6. v1.4.0：profile 增加 province / city 两列（老库用 ALTER TABLE 就地补列），
 *    新增 misc 键值表存放爸爸行动清单勾选、出生办理指南选择等零散状态。
 * 7. 照片旁路：load() 对已落盘照片只回传文件名 + 缩略图，原图由页面按需 readPhoto()；
 *    新增 savePhoto() 让页面在添加照片时单张落盘。save(json) 不再反复搬运照片 base64。
 * 8. v1.7.5：新增 storageUsage() 统计照片 / 数据库 / 自动备份体积；autoBackup() 在私有
 *    backups 目录写每周轻量快照（只留最近 4 份），listBackups() / readBackup() 供设置页恢复。
 * 9. v1.7.6：misc 新增 examTpl 键（检查项自定义模板，页面传数组、原生包一层 {"list":[...]}）。
 */
public class MainActivity extends Activity {

    /** 系统另存为请求码 */
    private static final int REQ_SAVE_FILE = 1001;
    /** 系统选择文件请求码（导入备份用） */
    private static final int REQ_PICK_FILE = 1002;
    /** 相册读取权限请求码 */
    private static final int REQ_READ_PERMISSION = 1003;

    private WebView webView;

    /** 待写入的导出数据（文件名 / base64 内容 / MIME 类型） */
    private String pendingSaveName;
    private String pendingSaveB64;
    private String pendingSaveMime;

    /**
     * 文件选择回调（onShowFileChooser 挂起时持有）。
     * 用 static 是因为部分机型（如红米 HyperOS）调起相册时 Activity 会被重建，
     * 普通成员字段会随旧实例丢失，导致选完照片后 onActivityResult 里取不到回调，
     * 结果无处回传，页面表现为「点确定后什么都没有」。
     */
    private static ValueCallback<Uri[]> pendingFileCallback;

    /** 桌面组件点击时带的 Tab 参数名（home / metrics / exams / timeline） */
    static final String EXTRA_TAB = "tab";

    /** 桌面组件点击时指定要打开的页面（baby 表示直接进宝宝页） */
    static final String EXTRA_PAGE = "page";

    /** 桌面组件点击时带的页面内快捷动作参数名（supp / add-weight） */
    static final String EXTRA_ACTION = "action";

    /** 待应用的 Tab：页面尚未加载完时先存着，由 onPageFinished 补应用 */
    private String pendingTab;

    /** 待应用的快捷动作：与 pendingTab 同机制，页面就绪后再执行 */
    private String pendingAction;

    /** 待切换的页面：宝宝喂养组件点击时要求直接进宝宝页 */
    private String pendingPage;

    /** 原生桥引用：onNewIntent 里切页要用它判断是否真的填过出生日期 */
    private AndroidBridge bridge;

    /**
     * 从启动 Intent 里取出组件点击的目标 Tab。
     *
     * @param intent 启动本 Activity 的 Intent，可为 null
     * @return Tab 名；没有或非法时返回 null
     */
    private String readTabExtra(Intent intent) {
        if (intent == null) {
            return null;
        }
        String tab = intent.getStringExtra(EXTRA_TAB);
        if (tab == null) {
            return null;
        }
        if ("home".equals(tab) || "metrics".equals(tab)
                || "exams".equals(tab) || "timeline".equals(tab)
                || "birth".equals(tab) || "today".equals(tab)
                || "trend".equals(tab) || "vaccine".equals(tab)) {
            return tab;
        }
        return null;
    }

    /**
     * 从启动 Intent 里取出要打开的页面。
     *
     * @param intent 启动本 Activity 的 Intent，可为 null
     * @return "baby" 或 null（其它页面不额外指定）
     */
    private String readPageExtra(Intent intent) {
        if (intent == null) {
            return null;
        }
        return "baby".equals(intent.getStringExtra(EXTRA_PAGE)) ? "baby" : null;
    }

    /**
     * 把组件要求的目标页面落地：已在宝宝页就只补 Tab，还在孕期页则整页切过去。
     * 没填过出生日期时不切（宝宝页只有一张引导卡），退回当前页。
     *
     * @return true 表示已经发起整页加载，Tab 与动作要等 onPageFinished 再补
     */
    private boolean applyPendingPage() {
        if (!"baby".equals(pendingPage)) {
            return false;
        }
        pendingPage = null;
        if (webView == null || bridge == null) {
            return false;
        }
        String url = webView.getUrl();
        if (url != null && url.contains("baby.html")) {
            return false;
        }
        if (!"baby".equals(bridge.startPage()) && !bridge.hasBabyBirth()) {
            return false;
        }
        webView.loadUrl("file:///android_asset/baby.html");
        return true;
    }

    /**
     * 把待应用的 Tab 交给页面（调用页面暴露的 window.__openTab）。
     * 页面可能尚未就绪（Activity 重建后 WebView 恢复状态不会触发 onPageFinished），
     * 因此按返回结果判断是否成功，失败就延时重试，最多 8 次。
     */
    private void applyPendingTab() {
        applyPendingTab(0);
    }

    private void applyPendingTab(final int attempt) {
        if (pendingTab == null || webView == null) {
            return;
        }
        final String tab = pendingTab;
        webView.post(new Runnable() {
            @Override
            public void run() {
                if (webView == null) {
                    return;
                }
                webView.evaluateJavascript(
                        "(function(){if(!window.__openTab)return 'no';window.__openTab('"
                                + tab + "');return 'ok';})()",
                        new ValueCallback<String>() {
                            @Override
                            public void onReceiveValue(String v) {
                                if (v != null && v.contains("ok")) {
                                    pendingTab = null;
                                } else if (attempt < 8 && webView != null) {
                                    webView.postDelayed(new Runnable() {
                                        @Override
                                        public void run() {
                                            applyPendingTab(attempt + 1);
                                        }
                                    }, 350);
                                } else {
                                    pendingTab = null;
                                }
                            }
                        });
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        /* Activity 已在前台时点桌面组件：先切页面（宝宝喂养组件），再切 Tab，最后执行快捷动作 */
        setIntent(intent);
        pendingPage = readPageExtra(intent);
        pendingTab = readTabExtra(intent);
        pendingAction = readActionExtra(intent);
        if (pendingPage != null && applyPendingPage()) {
            return;   /* 整页切换后由 onPageFinished 补 Tab 与动作 */
        }
        applyPendingTab();
        applyPendingAction();
    }

    /**
     * 从启动 Intent 里取出组件点击的页面内快捷动作。
     *
     * @param intent 启动本 Activity 的 Intent，可为 null
     * @return 动作名；没有或不在白名单内时返回 null
     */
    private String readActionExtra(Intent intent) {
        if (intent == null) {
            return null;
        }
        String action = intent.getStringExtra(EXTRA_ACTION);
        if ("supp".equals(action) || "add-weight".equals(action) || "bag".equals(action)
                || "add-feed".equals(action)) {
            return action;
        }
        return null;
    }

    /**
     * 把待执行的快捷动作交给页面（调用页面暴露的 window.__openAction）。
     * 需在 Tab 切换之后执行，让弹层落在正确的页面上；同样带就绪重试。
     */
    private void applyPendingAction() {
        applyPendingAction(0);
    }

    private void applyPendingAction(final int attempt) {
        if (pendingAction == null || webView == null) {
            return;
        }
        final String action = pendingAction;
        webView.post(new Runnable() {
            @Override
            public void run() {
                if (webView == null) {
                    return;
                }
                webView.evaluateJavascript(
                        "(function(){if(!window.__openAction)return 'no';"
                                + "window.__openAction('" + action + "');return 'ok';})()",
                        new ValueCallback<String>() {
                            @Override
                            public void onReceiveValue(String v) {
                                if (v != null && v.contains("ok")) {
                                    pendingAction = null;
                                } else if (attempt < 8 && webView != null) {
                                    webView.postDelayed(new Runnable() {
                                        @Override
                                        public void run() {
                                            applyPendingAction(attempt + 1);
                                        }
                                    }, 350);
                                } else {
                                    pendingAction = null;
                                }
                            }
                        });
            }
        });
    }

    @Override
    @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // 创建 WebView 并完成基础配置
        webView = new WebView(this);
        setContentView(webView);

        // 状态栏颜色与应用主题色一致（#fbf7f6），文字用深色
        Window window = getWindow();
        window.setStatusBarColor(Color.parseColor("#fbf7f6"));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);          // 应用逻辑全部由 JS 驱动
        settings.setDomStorageEnabled(true);          // 启用 localStorage 持久化
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);         // 允许读取用户选择的文件
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setTextZoom(100);                    // 固定字号，避免系统缩放打乱布局
        settings.setSupportZoom(false);               // 禁止双指缩放，保持记录页布局稳定
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);

        // 页面链接都在本 WebView 内打开；tel: / sms: / mailto: 交给系统处理（医院信息卡的拨号）
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return openExternalScheme(url);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return openExternalScheme(request == null ? null : request.getUrl().toString());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                /* 页面就绪后补上组件带过来的目标页面 / Tab（冷启动场景） */
                applyPendingPage();
                applyPendingTab();
                applyPendingAction();
            }
        });

        // 文件选择器 + JS 弹窗支持
        webView.setWebChromeClient(new ChromeClient());

        // 注册原生桥：页面用它触发「另存为」导出备份
        bridge = new AndroidBridge();
        webView.addJavascriptInterface(bridge, "AndroidBridge");

        webView.setBackgroundColor(Color.parseColor("#fbf7f6"));

        // 仅在无历史状态时加载入口；有状态时交给 onRestoreInstanceState 恢复，
        // 避免 Activity 重建时重复 loadUrl 把正在编辑的页面冲掉。
        // 冷启动按「上次停留页」直接加载对应 html：不允许先渲染孕期页再用 JS 跳转，会闪屏。
        // 宝宝喂养组件点击时带 page=baby，填过出生日期就直接进宝宝页。
        if (savedInstanceState == null) {
            String startPage = bridge.startPage();
            if ("baby".equals(readPageExtra(getIntent())) && bridge.hasBabyBirth()) {
                startPage = "baby";
            }
            webView.loadUrl("file:///android_asset/"
                    + ("baby".equals(startPage) ? "baby.html" : "index.html"));
        }

        // 桌面组件点击带来的目标页面 / Tab，页面加载完成后由 onPageFinished 应用
        pendingTab = readTabExtra(getIntent());
        pendingAction = readActionExtra(getIntent());

        // 启动时申请相册读取权限（小米等国产 ROM 对侧载应用默认不授权）
        requestReadPermission();
    }

    /**
     * 把 tel: / sms: / mailto: 等系统协议交给系统应用处理。
     * tel: 已授予 CALL_PHONE 时直接拨出（急诊场景少一步），未授予或拨出失败时回退 ACTION_DIAL 拨号盘。
     *
     * @param url WebView 即将加载的地址
     * @return true 表示已转交系统，WebView 不再尝试加载
     */
    private boolean openExternalScheme(String url) {
        if (url == null || url.isEmpty()) {
            return false;
        }
        String lower = url.toLowerCase();
        if (lower.startsWith("tel:")) {
            boolean canCall = checkSelfPermission("android.permission.CALL_PHONE")
                    == PackageManager.PERMISSION_GRANTED;
            if (canCall) {
                try {
                    startActivity(new Intent(Intent.ACTION_CALL, Uri.parse(url)));
                    return true;
                } catch (Exception ignored) {
                    /* 无通话能力或被系统拦截，走下面的拨号盘 */
                }
            }
            try {
                startActivity(new Intent(Intent.ACTION_DIAL, Uri.parse(url)));
            } catch (Exception ignored) {
                /* 设备没有拨号组件时静默失败，页面上的号码仍可长按复制 */
            }
            return true;
        }
        if (lower.startsWith("sms:") || lower.startsWith("smsto:")) {
            try {
                startActivity(new Intent(Intent.ACTION_DIAL, Uri.parse(url)));
            } catch (Exception ignored) {
                /* 设备没有拨号组件时静默失败 */
            }
            return true;
        }
        if (lower.startsWith("mailto:")) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (Exception ignored) {
                /* 没有邮件客户端时忽略 */
            }
            return true;
        }
        return false;
    }

    /**
     * 启动时按系统版本一次性申请运行期权限：相册 / 存储、拨打电话、通知。
     * 集中在这里申请，后续接定时提醒时页面侧直接用，无需再改申请逻辑。
     * 已授予的权限自动跳过；全部已授予时不弹任何框。
     */
    private void requestReadPermission() {
        java.util.ArrayList<String> ask = new java.util.ArrayList<String>();
        java.util.ArrayList<String> need = new java.util.ArrayList<String>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            need.add("android.permission.READ_MEDIA_IMAGES");
            need.add("android.permission.POST_NOTIFICATIONS");
        } else {
            need.add("android.permission.READ_EXTERNAL_STORAGE");
            if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P) {
                need.add("android.permission.WRITE_EXTERNAL_STORAGE");
            }
        }
        need.add("android.permission.CALL_PHONE");
        for (int i = 0; i < need.size(); i++) {
            String p = need.get(i);
            if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) {
                ask.add(p);
            }
        }
        if (!ask.isEmpty()) {
            requestPermissions(ask.toArray(new String[ask.size()]), REQ_READ_PERMISSION);
        }
    }

    /** 权限申请结果：按权限分别给出可理解的提示，避免用户困惑功能为何不可用 */
    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions,
                                           int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_READ_PERMISSION) {
            return;
        }
        for (int i = 0; i < permissions.length && i < grantResults.length; i++) {
            if (grantResults[i] == PackageManager.PERMISSION_GRANTED) {
                continue;
            }
            String p = permissions[i];
            if (p.endsWith("READ_MEDIA_IMAGES") || p.endsWith("READ_EXTERNAL_STORAGE")) {
                Toast.makeText(this, "未获得相册权限，从相册添加照片可能失败，请在系统设置中授权",
                        Toast.LENGTH_LONG).show();
            } else if (p.endsWith("CALL_PHONE")) {
                Toast.makeText(this, "未获得拨号权限，点急诊电话将打开拨号盘，需手动按拨出",
                        Toast.LENGTH_LONG).show();
            } else if (p.endsWith("POST_NOTIFICATIONS")) {
                Toast.makeText(this, "未开启通知权限，后续的检查提醒不会弹出",
                        Toast.LENGTH_LONG).show();
            }
        }
    }

    /**
     * 数据写入后刷新全部桌面组件，让桌面尽快反映新数据。
     * 失败静默：widget 刷新不影响主流程。
     */
    private void refreshWidget() {
        try {
            WidgetData.refreshAll(this);
        } catch (Exception ignored) {
            /* 忽略 */
        }
    }

    /**
     * 回传桌面组件状态给页面。
     * 从桌面（手动添加 / 删除组件）返回 App 时触发，刷新设置页入口的「已添加/未添加」标签。
     */
    private void notifyWidgetStatus() {
        if (webView == null) {
            return;
        }
        final boolean pinned = WidgetData.isAnyPinned(this);
        webView.post(new Runnable() {
            @Override
            public void run() {
                if (webView == null) {
                    return;
                }
                webView.evaluateJavascript(
                        "window.__onWidgetStatus && window.__onWidgetStatus("
                                + pinned + ")", null);
            }
        });
    }

    /* ==================== 原生桥 ==================== */

    /**
     * 暴露给页面 JS 的原生能力。
     * saveFile：把内容转 base64 传过来，弹出系统「另存为」，写入用户选择的文件。
     */
    private class AndroidBridge {

        /** SQLite 数据库名：按实体拆表存储 */
        private static final String DB_NAME = "haoyun.db";

        /** 建表：档案单行 + 三类记录 + 产检子项/照片表 + 杂项；kv 保留用于旧版兼容 */
        private SQLiteDatabase openDb() {
            SQLiteDatabase db = openOrCreateDatabase(DB_NAME, MODE_PRIVATE, null);
            db.execSQL("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
            db.execSQL("CREATE TABLE IF NOT EXISTS profile ("
                    + "id INTEGER PRIMARY KEY CHECK(id=1), "
                    + "name TEXT, lmp TEXT, edd TEXT, height TEXT, preWeight TEXT, "
                    + "province TEXT, city TEXT)");
            db.execSQL("CREATE TABLE IF NOT EXISTS labs ("
                    + "seq INTEGER, id TEXT PRIMARY KEY, date TEXT, hcg TEXT, prog TEXT, "
                    + "note TEXT, created INTEGER)");
            db.execSQL("CREATE TABLE IF NOT EXISTS weights ("
                    + "seq INTEGER, id TEXT PRIMARY KEY, date TEXT, kg TEXT, note TEXT, "
                    + "created INTEGER)");
            db.execSQL("CREATE TABLE IF NOT EXISTS exams ("
                    + "seq INTEGER, id TEXT PRIMARY KEY, date TEXT, type TEXT, hospital TEXT, "
                    + "result TEXT, fee TEXT, feeType TEXT, note TEXT, created INTEGER)");
            db.execSQL("CREATE TABLE IF NOT EXISTS exam_items ("
                    + "exam_id TEXT, seq INTEGER, n TEXT, v TEXT, u TEXT, "
                    + "PRIMARY KEY(exam_id, seq))");
            db.execSQL("CREATE TABLE IF NOT EXISTS exam_images ("
                    + "exam_id TEXT, seq INTEGER, data TEXT, thumb TEXT, w INTEGER, h INTEGER, "
                    + "PRIMARY KEY(exam_id, seq))");
            /* 杂项键值：爸爸行动清单勾选、出生办理指南选择等零散状态，值为 JSON 片段 */
            db.execSQL("CREATE TABLE IF NOT EXISTS misc (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
            /* 出生后记录（二期）：宝贝档案单行（昵称 + 出生日期），records 另表按条存 */
            db.execSQL("CREATE TABLE IF NOT EXISTS baby_profile ("
                    + "id INTEGER PRIMARY KEY CHECK(id=1), nickname TEXT, birthDate TEXT)");
            db.execSQL("CREATE TABLE IF NOT EXISTS baby_records ("
                    + "seq INTEGER, id TEXT PRIMARY KEY, kind TEXT, date TEXT, time TEXT, "
                    + "payload TEXT, created INTEGER)");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_baby_records_date "
                    + "ON baby_records(date, kind)");
            /* 高频流水：身体感受等，按条增量读写，不参与整份 state 重写 */
            db.execSQL("CREATE TABLE IF NOT EXISTS logs ("
                    + "id TEXT PRIMARY KEY, kind TEXT NOT NULL, date TEXT NOT NULL, "
                    + "minute INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL DEFAULT '{}', "
                    + "created INTEGER NOT NULL DEFAULT 0)");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_logs_kind_date ON logs(kind, date)");

            /* v1.4.0 起 profile 多了省市两列：老库 CREATE IF NOT EXISTS 不会补列，需显式补 */
            ensureColumn(db, "profile", "province", "TEXT");
            ensureColumn(db, "profile", "city", "TEXT");
            /* v1.5.1 起 exams 多了费用两列：金额与自费/医保标记 */
            ensureColumn(db, "exams", "fee", "TEXT");
            ensureColumn(db, "exams", "feeType", "TEXT");
            return db;
        }

        /** 表里没有该列时补上（SQLite 无 ADD COLUMN IF NOT EXISTS，先查 PRAGMA） */
        private void ensureColumn(SQLiteDatabase db, String table, String column, String type) {
            Cursor c = null;
            boolean exists = false;
            try {
                c = db.rawQuery("PRAGMA table_info(" + table + ")", null);
                if (c != null) {
                    int nameIdx = c.getColumnIndex("name");
                    while (c.moveToNext()) {
                        if (column.equalsIgnoreCase(c.getString(nameIdx))) {
                            exists = true;
                            break;
                        }
                    }
                }
            } finally {
                if (c != null) {
                    c.close();
                }
            }
            if (!exists) {
                try {
                    db.execSQL("ALTER TABLE " + table + " ADD COLUMN " + column + " " + type);
                } catch (Exception ignored) {
                    /* 并发或权限异常时忽略：下一轮读写会按空值处理，不阻断主流程 */
                }
            }
        }

        /** 照片文件目录（应用私有空间，卸载时由系统清除） */
        private static final String PHOTO_DIR = "photos";

        private File getPhotosDir() {
            File dir = new File(getFilesDir(), PHOTO_DIR);
            if (!dir.exists()) {
                dir.mkdirs();
            }
            return dir;
        }

        /** dataURL 解码为字节 */
        private byte[] decodeDataUrl(String s) {
            if (s == null) {
                return new byte[0];
            }
            int comma = s.indexOf(',');
            if (comma < 0 || !s.regionMatches(true, 0, "data:", 0, 5)) {
                return new byte[0];
            }
            try {
                return Base64.decode(s.substring(comma + 1), Base64.DEFAULT);
            } catch (Exception e) {
                return new byte[0];
            }
        }

        /** dataURL 写入文件并返回文件名；已是文件名则原样返回 */
        private String storePhoto(String value, String filename) {
            if (value == null || value.isEmpty()) {
                return "";
            }
            if (!value.startsWith("data:")) {
                return value;
            }
            byte[] bytes = decodeDataUrl(value);
            if (bytes.length == 0) {
                return "";
            }
            FileOutputStream out = null;
            try {
                out = new FileOutputStream(new File(getPhotosDir(), filename));
                out.write(bytes);
                out.flush();
                return filename;
            } catch (Exception e) {
                return "";
            } finally {
                try { if (out != null) out.close(); } catch (IOException ignored) { }
            }
        }

        /** 文件读回 dataURL；文件缺失返回空串 */
        private String fileToDataUrl(String filename) {
            if (filename == null || filename.isEmpty()) {
                return "";
            }
            File f = new File(getPhotosDir(), filename);
            if (!f.exists()) {
                return "";
            }
            FileInputStream in = null;
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            try {
                in = new FileInputStream(f);
                byte[] chunk = new byte[8192];
                int n;
                while ((n = in.read(chunk)) > 0) {
                    buf.write(chunk, 0, n);
                }
                return "data:image/jpeg;base64," + Base64.encodeToString(buf.toByteArray(), Base64.NO_WRAP);
            } catch (Exception e) {
                return "";
            } finally {
                try { if (in != null) in.close(); } catch (IOException ignored) { }
            }
        }

        /** 照片文件体积（字节）；文件不存在返回 0，供页面统计占用 */
        private long fileSize(String filename) {
            if (filename == null || filename.isEmpty()) {
                return 0L;
            }
            File f = new File(getPhotosDir(), filename);
            return f.exists() ? f.length() : 0L;
        }

        /** 只接受纯文件名，拒绝路径分隔符与 ..，避免读写越出照片目录 */
        private boolean isPlainName(String name) {
            return name != null && !name.isEmpty()
                    && name.indexOf('/') < 0 && name.indexOf('\\') < 0
                    && !name.contains("..");
        }

        /** 生成不会与既有文件冲突的照片基名 */
        private String genPhotoBase() {
            return "p" + System.currentTimeMillis() + "_"
                    + java.util.UUID.randomUUID().toString().replace("-", "").substring(0, 8);
        }

        /**
         * 照片列落盘名：已有文件名则直接沿用（不重写），
         * 否则把 dataURL 写成新文件；两者都不是返回空串。
         *
         * @param existing 已落盘的文件名，可为空
         * @param value    dataURL 或文件名，可为空
         * @param suffix   新文件名后缀（原图 _d.jpg / 缩略图 _t.jpg）
         * @return 数据库应存的文件名，写失败返回空串
         */
        private String resolvePhotoName(String existing, String value, String suffix) {
            if (isPlainName(existing)) {
                return existing;
            }
            if (value == null || value.isEmpty()) {
                return "";
            }
            if (!value.startsWith("data:")) {
                return isPlainName(value) ? value : "";
            }
            return storePhoto(value, genPhotoBase() + suffix);
        }

        /** 删除不再被数据库引用的照片文件 */
        private void cleanupPhotos(java.util.Set<String> keep) {
            File[] files = getPhotosDir().listFiles();
            if (files == null) {
                return;
            }
            for (File f : files) {
                if (f.isFile() && !keep.contains(f.getName())) {
                    f.delete();
                }
            }
        }

        /**
         * 页面按文件名读取原图（全屏查看、完整备份）。
         *
         * @param name 照片文件名，仅接受纯文件名
         * @return dataURL；文件不存在或参数非法返回空串
         */
        @JavascriptInterface
        public String readPhoto(String name) {
            if (!isPlainName(name)) {
                return "";
            }
            return fileToDataUrl(name);
        }

        /**
         * 新增照片落盘：页面把压缩后的 dataURL 传一次，写文件后返回文件名。
         * 返回 {"data":"原图文件名","thumb":"缩略图文件名"}；失败返回空串。
         */
        @JavascriptInterface
        public String savePhoto(String dataUrl, String thumbUrl) {
            try {
                String base = genPhotoBase();
                String dataName = storePhoto(dataUrl, base + "_d.jpg");
                if (dataName.isEmpty()) {
                    return "";
                }
                String thumbName = storePhoto(thumbUrl, base + "_t.jpg");
                JSONObject o = new JSONObject();
                o.put("data", dataName);
                o.put("thumb", thumbName);
                return o.toString();
            } catch (Exception e) {
                return "";
            }
        }

        /* ==================== 数据体积与自动备份 ==================== */

        /** 自动备份目录（应用私有空间，与照片同级，卸载时由系统清除） */
        private static final String BACKUP_DIR = "backups";

        /** 自动备份目录；不存在时创建 */
        private File getBackupsDir() {
            File dir = new File(getFilesDir(), BACKUP_DIR);
            if (!dir.exists()) {
                dir.mkdirs();
            }
            return dir;
        }

        /** 目录里的自动备份文件，按修改时间从新到旧 */
        private List<File> listBackupFiles() {
            List<File> list = new ArrayList<>();
            File[] fs = getBackupsDir().listFiles();
            if (fs != null) {
                for (File f : fs) {
                    if (f.isFile() && f.getName().endsWith(".json")) {
                        list.add(f);
                    }
                }
            }
            java.util.Collections.sort(list, new java.util.Comparator<File>() {
                @Override
                public int compare(File a, File b) {
                    return Long.valueOf(b.lastModified()).compareTo(a.lastModified());
                }
            });
            return list;
        }

        /**
         * 自动备份轮转：只保留最新的 keep 份。
         *
         * @param keep 保留份数
         * @return 实际删掉的文件数
         */
        private int pruneBackups(int keep) {
            List<File> list = listBackupFiles();
            int removed = 0;
            for (int i = keep; i < list.size(); i++) {
                if (list.get(i).delete()) {
                    removed++;
                }
            }
            return removed;
        }

        /**
         * 数据体积统计：照片目录、数据库、自动备份。
         * files 给出每个照片文件的字节数，页面用于算平均体积与展示。
         *
         * @return JSON；异常时返回空串，页面退回内存估算
         */
        @JavascriptInterface
        public String storageUsage() {
            try {
                JSONObject root = new JSONObject();
                JSONObject files = new JSONObject();
                long photos = 0L;
                int photoCount = 0;
                File[] fs = getPhotosDir().listFiles();
                if (fs != null) {
                    for (File f : fs) {
                        if (!f.isFile()) {
                            continue;
                        }
                        photos += f.length();
                        files.put(f.getName(), f.length());
                        /* 只数原图（_d.jpg）：缩略图计入占用，但不单独算一张照片 */
                        if (f.getName().endsWith("_d.jpg")) {
                            photoCount++;
                        }
                    }
                }
                long backups = 0L;
                int backupCount = 0;
                for (File f : listBackupFiles()) {
                    backups += f.length();
                    backupCount++;
                }
                root.put("photoCount", photoCount);
                root.put("photosBytes", photos);
                root.put("files", files);
                root.put("dbBytes", getDatabasePath(DB_NAME).length());
                root.put("backupCount", backupCount);
                root.put("backupBytes", backups);
                return root.toString();
            } catch (Exception e) {
                return "";
            }
        }

        /**
         * 写一份自动备份（轻量 JSON，不含照片），并轮转保留最近 4 份。
         *
         * @param json 页面序列化好的备份内容
         * @return {"ok":true,"name":"auto-xxxx.json","size":n,"removed":n}；失败返回空串
         */
        @JavascriptInterface
        public String autoBackup(String json) {
            if (json == null || json.isEmpty()) {
                return "";
            }
            FileOutputStream out = null;
            try {
                String stamp = new java.text.SimpleDateFormat("yyyyMMdd-HHmm", java.util.Locale.US)
                        .format(new java.util.Date());
                String name = "auto-" + stamp + ".json";
                File f = new File(getBackupsDir(), name);
                out = new FileOutputStream(f);
                out.write(json.getBytes(StandardCharsets.UTF_8));
                out.flush();
                JSONObject o = new JSONObject();
                o.put("ok", true);
                o.put("name", name);
                o.put("size", f.length());
                o.put("removed", pruneBackups(4));
                return o.toString();
            } catch (Exception e) {
                return "";
            } finally {
                try { if (out != null) out.close(); } catch (IOException ignored) { }
            }
        }

        /**
         * 列出自动备份（新到旧）。
         *
         * @return {"items":[{"name","size","time"}]}；异常返回空串
         */
        @JavascriptInterface
        public String listBackups() {
            try {
                JSONArray arr = new JSONArray();
                for (File f : listBackupFiles()) {
                    JSONObject o = new JSONObject();
                    o.put("name", f.getName());
                    o.put("size", f.length());
                    o.put("time", f.lastModified());
                    arr.put(o);
                }
                JSONObject root = new JSONObject();
                root.put("items", arr);
                return root.toString();
            } catch (Exception e) {
                return "";
            }
        }

        /**
         * 读取一份自动备份的文本内容。
         *
         * @param name 备份文件名，只接受纯文件名且必须以 .json 结尾
         * @return 文件内容；非法参数或文件缺失返回空串
         */
        @JavascriptInterface
        public String readBackup(String name) {
            if (!isPlainName(name) || !name.endsWith(".json")) {
                return "";
            }
            File f = new File(getBackupsDir(), name);
            if (!f.exists()) {
                return "";
            }
            FileInputStream in = null;
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            try {
                in = new FileInputStream(f);
                byte[] chunk = new byte[8192];
                int n;
                while ((n = in.read(chunk)) > 0) {
                    buf.write(chunk, 0, n);
                }
                return new String(buf.toByteArray(), StandardCharsets.UTF_8);
            } catch (Exception e) {
                return "";
            } finally {
                try { if (in != null) in.close(); } catch (IOException ignored) { }
            }
        }

        /**
         * 批量导出报告照片到系统相册（MediaStore）。
         * Android 10（Q）及以上用 RELATIVE_PATH + IS_PENDING，不需要存储权限；
         * 更低版本靠 DISPLAY_NAME 直插，依赖清单里已有的 WRITE_EXTERNAL_STORAGE。
         * 相册里同名文件直接跳过，重复点不会出重复照片。
         *
         * @return JSON：{"total":待导出,"ok":成功,"skip":已存在,"fail":失败}
         */
        @JavascriptInterface
        public String exportPhotos() {
            int total = 0, ok = 0, skip = 0, fail = 0;
            SQLiteDatabase db = null;
            Cursor c = null;
            try {
                db = openDb();
                List<String> names = new ArrayList<>();
                c = db.rawQuery("SELECT DISTINCT data FROM exam_images WHERE data IS NOT NULL AND data <> ''", null);
                if (c != null) {
                    while (c.moveToNext()) {
                        String n = c.getString(0);
                        /* 旧库里直接存 dataURL 的行没有对应文件，跳过 */
                        if (n != null && !n.isEmpty() && !n.startsWith("data:") && isPlainName(n)) {
                            names.add(n);
                        }
                    }
                }
                File dir = getPhotosDir();
                for (String n : names) {
                    File f = new File(dir, n);
                    if (!f.exists()) {
                        continue;
                    }
                    total++;
                    if (alreadyInGallery(n)) {
                        skip++;
                        continue;
                    }
                    if (saveToGallery(f)) {
                        ok++;
                    } else {
                        fail++;
                    }
                }
            } catch (Exception e) {
                fail++;
            } finally {
                if (c != null) {
                    c.close();
                }
                if (db != null) {
                    db.close();
                }
            }
            return "{\"total\":" + total + ",\"ok\":" + ok
                    + ",\"skip\":" + skip + ",\"fail\":" + fail + "}";
        }

        /** 相册里是否已有同名文件（按 DISPLAY_NAME 判断，避免重复导出） */
        private boolean alreadyInGallery(String displayName) {
            Cursor c = null;
            try {
                c = getContentResolver().query(
                        MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                        new String[]{MediaStore.MediaColumns._ID},
                        MediaStore.MediaColumns.DISPLAY_NAME + "=?",
                        new String[]{displayName}, null);
                return c != null && c.moveToFirst();
            } catch (Exception e) {
                return false;
            } finally {
                if (c != null) {
                    c.close();
                }
            }
        }

        /** 单张照片写入系统相册；成功返回 true */
        private boolean saveToGallery(File src) {
            OutputStream os = null;
            FileInputStream fis = null;
            Uri uri = null;
            try {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.MediaColumns.DISPLAY_NAME, src.getName());
                cv.put(MediaStore.MediaColumns.MIME_TYPE, "image/jpeg");
                boolean pending = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q;
                if (pending) {
                    cv.put(MediaStore.MediaColumns.RELATIVE_PATH,
                            Environment.DIRECTORY_PICTURES + "/好孕日记");
                    cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
                }
                uri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) {
                    return false;
                }
                os = getContentResolver().openOutputStream(uri);
                if (os == null) {
                    return false;
                }
                fis = new FileInputStream(src);
                byte[] buf = new byte[8192];
                int len;
                while ((len = fis.read(buf)) > 0) {
                    os.write(buf, 0, len);
                }
                os.flush();
                if (pending) {
                    ContentValues done = new ContentValues();
                    done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    getContentResolver().update(uri, done, null, null);
                }
                return true;
            } catch (Exception e) {
                /* 失败时清掉占位记录，避免相册里出现打不开的图 */
                if (uri != null) {
                    try {
                        getContentResolver().delete(uri, null, null);
                    } catch (Exception ignored) {
                    }
                }
                return false;
            } finally {
                try {
                    if (fis != null) {
                        fis.close();
                    }
                } catch (Exception ignored) {
                }
                try {
                    if (os != null) {
                        os.close();
                    }
                } catch (Exception ignored) {
                }
            }
        }

        /**
         * 调整页面字号：页面把三档换算成百分比传进来，原生用 textZoom 统一缩放。
         * 只影响文字大小，不改变布局逻辑；越界值收敛到 85%–130%。
         *
         * @param percent 缩放百分比，如 92 / 100 / 112
         */
        @JavascriptInterface
        public void setTextZoom(final int percent) {
            final int p = Math.max(85, Math.min(130, percent));
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (webView != null) {
                        webView.getSettings().setTextZoom(p);
                    }
                }
            });
        }

        /** 读取全部数据组装为 JSON；首次升级迁移旧 kv 数据；完全无数据返回空串 */
        @JavascriptInterface
        public String load() {
            SQLiteDatabase db = null;
            try {
                db = openDb();
                JSONObject root = readAll(db);
                if (!hasStoredData(db, root) && hasKvData(db)) {
                    String legacy = readKv(db);
                    if (legacy != null && !legacy.isEmpty()) {
                        writeAll(db, new JSONObject(legacy));
                        return legacy;
                    }
                }
                return hasStoredData(db, root) ? root.toString() : "";
            } catch (Exception e) {
                return "";
            } finally {
                if (db != null) {
                    db.close();
                }
            }
        }

        /** 解析 JSON 拆入多表；事务保证一致性 */
        @JavascriptInterface
        public boolean save(String json) {
            if (json == null) {
                return false;
            }
            SQLiteDatabase db = null;
            try {
                db = openDb();
                writeAll(db, new JSONObject(json));
                refreshWidget();
                return true;
            } catch (Exception e) {
                return false;
            } finally {
                if (db != null) {
                    db.close();
                }
            }
        }

        /* ==================== 冷启动页面 ==================== */

        /**
         * 冷启动该进哪一页（页面侧 getStartPage() 与 MainActivity 启动都用它）。
         * 只有「上次停在宝宝页」且「确实填过出生日期」才进 baby.html，
         * 否则回到孕期页，避免宝宝页只剩一张空引导卡。
         *
         * @return "baby" 或 "index"
         */
        public String startPage() {
            SQLiteDatabase db = null;
            try {
                db = openDb();
                JSONObject sp = readMisc(db, "startPage");
                if (!"baby".equals(sp.optString("v", "index"))) {
                    return "index";
                }
                boolean hasBirth = false;
                Cursor c = db.rawQuery("SELECT birthDate FROM baby_profile WHERE id=1", null);
                if (c != null) {
                    if (c.moveToFirst() && c.getString(0) != null && !c.getString(0).isEmpty()) {
                        hasBirth = true;
                    }
                    c.close();
                }
                if (!hasBirth) {
                    /* 旧测试包：出生日期只在 misc.baby 里 */
                    hasBirth = !readMisc(db, "baby").optString("birthDate", "").isEmpty();
                }
                return hasBirth ? "baby" : "index";
            } catch (Exception e) {
                return "index";
            } finally {
                if (db != null) {
                    db.close();
                }
            }
        }

        /**
         * 是否填过宝宝出生日期。
         * 桌面喂养组件点击时用它判断能不能直接进宝宝页。
         *
         * @return 填过且不为空返回 true
         */
        @JavascriptInterface
        public boolean hasBabyBirth() {
            SQLiteDatabase db = null;
            Cursor c = null;
            try {
                db = openDb();
                c = db.rawQuery("SELECT birthDate FROM baby_profile WHERE id=1", null);
                if (c != null && c.moveToFirst() && c.getString(0) != null
                        && !c.getString(0).isEmpty()) {
                    return true;
                }
                /* 旧测试包：出生日期只在 misc.baby 里 */
                return !readMisc(db, "baby").optString("birthDate", "").isEmpty();
            } catch (Exception e) {
                return false;
            } finally {
                if (c != null) {
                    c.close();
                }
                if (db != null) {
                    db.close();
                }
            }
        }

        /**
         * 页面切换时记录「下次冷启动进哪一页」。
         *
         * @param page "baby" 或 "index"
         * @return 写入成功返回 true
         */
        @JavascriptInterface
        public boolean setStartPage(String page) {
            SQLiteDatabase db = null;
            try {
                db = openDb();
                JSONObject o = new JSONObject();
                o.put("v", "baby".equals(page) ? "baby" : "index");
                writeMisc(db, "startPage", o);
                return true;
            } catch (Exception e) {
                return false;
            } finally {
                if (db != null) {
                    db.close();
                }
            }
        }

        /* ==================== 桌面组件桥 ==================== */

        /** 桌面组件是否已添加到桌面（三种尺寸任一存在即算，以系统查询为准） */
        @JavascriptInterface
        public boolean isWidgetPinned() {
            return WidgetData.isAnyPinned(MainActivity.this);
        }

        /* ==================== 高频流水：logs 增量接口 ==================== */

        /**
         * 追加一条流水（身体感受等）。
         * 同 id 重复提交按覆盖处理，页面重试不会产生重复行。
         *
         * @param json 单条记录 {id,kind,date,minute,payload,created}
         * @return 写入成功返回 true
         */
        @JavascriptInterface
        public boolean appendLog(String json) {
            return writeLog(json);
        }

        /**
         * 按 id 覆盖一条流水；记录不存在时插入。
         * 用于编辑已有记录。
         *
         * @param json 完整记录 {id,kind,date,minute,payload,created}
         * @return 写入成功返回 true
         */
        @JavascriptInterface
        public boolean updateLog(String json) {
            return writeLog(json);
        }

        /**
         * 按 id 删除一条流水。
         *
         * @param id 记录 id
         * @return 确实删掉一行返回 true
         */
        @JavascriptInterface
        public boolean deleteLog(String id) {
            if (id == null || id.isEmpty()) {
                return false;
            }
            SQLiteDatabase db = null;
            try {
                db = openDb();
                boolean deleted = db.delete("logs", "id=?", new String[]{id}) > 0;
                if (deleted) {
                    refreshWidget();
                }
                return deleted;
            } catch (Exception e) {
                return false;
            } finally {
                if (db != null) {
                    db.close();
                }
            }
        }

        /**
         * 整表替换流水，用于导入备份与清空数据。
         *
         * @param jsonArray 记录数组；null / 空串视为清空
         * @return 实际写入条数；解析或写入失败返回 -1
         */
        @JavascriptInterface
        public int replaceLogs(String jsonArray) {
            SQLiteDatabase db = null;
            try {
                JSONArray arr = new JSONArray(
                        (jsonArray == null || jsonArray.isEmpty()) ? "[]" : jsonArray);
                db = openDb();
                db.beginTransaction();
                try {
                    db.execSQL("DELETE FROM logs");
                    int count = 0;
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject o = arr.optJSONObject(i);
                        if (o != null && !o.optString("id", "").isEmpty()) {
                            db.insertWithOnConflict("logs", null, logValues(o),
                                    SQLiteDatabase.CONFLICT_REPLACE);
                            count++;
                        }
                    }
                    db.setTransactionSuccessful();
                    refreshWidget();
                    return count;
                } finally {
                    db.endTransaction();
                }
            } catch (Exception e) {
                return -1;
            } finally {
                if (db != null) {
                    db.close();
                }
            }
        }

        /**
         * 单条写入（插入或覆盖）的公共实现。
         *
         * @param json 记录 JSON，id 为空视为非法
         * @return 写入成功返回 true
         */
        private boolean writeLog(String json) {
            if (json == null || json.isEmpty()) {
                return false;
            }
            SQLiteDatabase db = null;
            try {
                JSONObject o = new JSONObject(json);
                if (o.optString("id", "").isEmpty()) {
                    return false;
                }
                db = openDb();
                db.insertWithOnConflict("logs", null, logValues(o), SQLiteDatabase.CONFLICT_REPLACE);
                refreshWidget();
                return true;
            } catch (Exception e) {
                return false;
            } finally {
                if (db != null) {
                    db.close();
                }
            }
        }

        /**
         * 把页面记录转换成 logs 表行；payload 存 JSON 文本，created 缺省补当前时间。
         *
         * @param o 页面传入的记录对象
         * @return 可直接 insert 的列值
         */
        private ContentValues logValues(JSONObject o) {
            ContentValues cv = new ContentValues();
            cv.put("id", o.optString("id", ""));
            cv.put("kind", o.optString("kind", ""));
            cv.put("date", o.optString("date", ""));
            cv.put("minute", o.optInt("minute", 0));
            JSONObject payload = o.optJSONObject("payload");
            cv.put("payload", payload == null ? "{}" : payload.toString());
            long created = o.optLong("created", 0L);
            cv.put("created", created > 0 ? created : System.currentTimeMillis());
            return cv;
        }

        /**
         * 解析 logs.payload 文本；脏数据按空对象处理，避免单条拖垮整份读取。
         *
         * @param text 数据库中的 payload 文本
         * @return 解析后的对象，失败返回空对象
         */
        private JSONObject parsePayload(String text) {
            if (text == null || text.isEmpty()) {
                return new JSONObject();
            }
            try {
                return new JSONObject(text);
            } catch (Exception e) {
                return new JSONObject();
            }
        }

        /* ==================== 内部：JSON 与多表互转 ==================== */

        /** 从各表读出并组装为页面所需的 state 结构 */
        private JSONObject readAll(SQLiteDatabase db) throws Exception {
            JSONObject root = new JSONObject();

            JSONObject profile = new JSONObject();
            Cursor c = db.rawQuery(
                    "SELECT name,lmp,edd,height,preWeight,province,city FROM profile WHERE id=1", null);
            if (c != null) {
                if (c.moveToFirst()) {
                    /* 老库补列后新字段为 NULL，统一按空串回给页面，避免 JSONObject 存 null */
                    profile.put("name", str(c, 0));
                    profile.put("lmp", str(c, 1));
                    profile.put("edd", str(c, 2));
                    profile.put("height", str(c, 3));
                    profile.put("preWeight", str(c, 4));
                    profile.put("province", str(c, 5));
                    profile.put("city", str(c, 6));
                }
                c.close();
            }
            root.put("profile", profile);

            JSONArray labs = new JSONArray();
            c = db.rawQuery("SELECT id,date,hcg,prog,note,created FROM labs ORDER BY seq", null);
            if (c != null) {
                while (c.moveToNext()) {
                    JSONObject o = new JSONObject();
                    o.put("id", c.getString(0));
                    o.put("date", c.getString(1));
                    o.put("hcg", c.getString(2));
                    o.put("prog", c.getString(3));
                    o.put("note", c.getString(4));
                    o.put("created", c.getLong(5));
                    labs.put(o);
                }
                c.close();
            }
            root.put("labs", labs);

            JSONArray weights = new JSONArray();
            c = db.rawQuery("SELECT id,date,kg,note,created FROM weights ORDER BY seq", null);
            if (c != null) {
                while (c.moveToNext()) {
                    JSONObject o = new JSONObject();
                    o.put("id", c.getString(0));
                    o.put("date", c.getString(1));
                    o.put("kg", c.getString(2));
                    o.put("note", c.getString(3));
                    o.put("created", c.getLong(4));
                    weights.put(o);
                }
                c.close();
            }
            root.put("weights", weights);

            JSONArray exams = new JSONArray();
            c = db.rawQuery("SELECT id,date,type,hospital,result,fee,feeType,note,created FROM exams ORDER BY seq", null);
            if (c != null) {
                while (c.moveToNext()) {
                    JSONObject o = new JSONObject();
                    String examId = c.getString(0);
                    o.put("id", examId);
                    o.put("date", c.getString(1));
                    o.put("type", c.getString(2));
                    o.put("hospital", c.getString(3));
                    o.put("result", c.getString(4));
                    o.put("fee", c.getString(5));
                    o.put("feeType", c.getString(6));
                    o.put("note", c.getString(7));
                    o.put("created", c.getLong(8));

                    JSONArray items = new JSONArray();
                    Cursor ci = db.rawQuery("SELECT n,v,u FROM exam_items WHERE exam_id=? ORDER BY seq",
                            new String[]{examId});
                    if (ci != null) {
                        while (ci.moveToNext()) {
                            JSONObject it = new JSONObject();
                            it.put("n", ci.getString(0));
                            it.put("v", ci.getString(1));
                            it.put("u", ci.getString(2));
                            items.put(it);
                        }
                        ci.close();
                    }
                    o.put("items", items);

                    JSONArray images = new JSONArray();
                    Cursor cm = db.rawQuery("SELECT data,thumb,w,h FROM exam_images WHERE exam_id=? ORDER BY seq",
                            new String[]{examId});
                    if (cm != null) {
                        while (cm.moveToNext()) {
                            JSONObject im = new JSONObject();
                            String dataVal = cm.getString(0);
                            String thumbVal = cm.getString(1);
                            if (dataVal != null && !dataVal.isEmpty() && !dataVal.startsWith("data:")) {
                                /* 新版存文件名：只回传文件名 + 缩略图，原图由页面按需 readPhoto() */
                                im.put("name", dataVal);
                                im.put("thumbName", thumbVal == null ? "" : thumbVal);
                                im.put("thumb", fileToDataUrl(thumbVal));
                                im.put("size", fileSize(dataVal));
                            } else {
                                /* 旧库直接存 dataURL：原样回传，下次保存时由 writeAll 落成文件 */
                                im.put("data", dataVal == null ? "" : dataVal);
                                im.put("thumb", (thumbVal != null && thumbVal.startsWith("data:"))
                                        ? thumbVal : fileToDataUrl(thumbVal));
                            }
                            im.put("w", cm.getInt(2));
                            im.put("h", cm.getInt(3));
                            images.put(im);
                        }
                        cm.close();
                    }
                    o.put("images", images);
                    exams.put(o);
                }
                c.close();
            }
            root.put("exams", exams);

            /* v1.4.0 新增状态：爸爸清单勾选、出生指南选择，整体以 JSON 片段存在 misc 表 */
            root.put("dadTasks", readMisc(db, "dadTasks"));
            /* v1.9.0 test16：爸爸清单自建分类与项目 */
            root.put("dadExtra", readMisc(db, "dadExtra"));
            root.put("birthGuide", readMisc(db, "birthGuide"));
            /* v1.5.0 新增状态：补剂打卡（清单 + 按天勾选）、医院信息卡、待产包勾选 */
            root.put("supplements", readMisc(db, "supplements"));
            root.put("hospitalCard", readMisc(db, "hospitalCard"));
            root.put("deliveryBag", readMisc(db, "deliveryBag"));
            /* v1.7.3 新增状态：产检「下次复查」，按产检 id 存的映射 */
            root.put("followUps", readMisc(db, "followUps"));
            /* v1.5.1：备份新鲜度，记录最后一次导出时间戳 */
            root.put("backupMeta", readMisc(db, "backupMeta"));
            /* v1.7.6：检查项自定义模板。页面侧是数组，misc 只存对象，所以包一层 list */
            JSONArray tplList = readMisc(db, "examTpl").optJSONArray("list");
            root.put("examTpl", tplList == null ? new JSONArray() : tplList);

            /* v1.9.0：宝贝档案（昵称 / 出生日期）单行 + 出生后六类记录，各自一张表 */
            JSONObject baby = new JSONObject();
            boolean hasBabyRow = false;
            Cursor cb = db.rawQuery("SELECT nickname,birthDate FROM baby_profile WHERE id=1", null);
            if (cb != null) {
                if (cb.moveToFirst()) {
                    hasBabyRow = true;
                    baby.put("nickname", str(cb, 0));
                    baby.put("birthDate", str(cb, 1));
                }
                cb.close();
            }

            JSONArray babyRecords = new JSONArray();
            Cursor cr = db.rawQuery(
                    "SELECT id,kind,date,time,payload,created FROM baby_records ORDER BY seq", null);
            if (cr != null) {
                while (cr.moveToNext()) {
                    JSONObject o = new JSONObject();
                    o.put("id", cr.getString(0));
                    o.put("kind", cr.getString(1));
                    o.put("date", cr.getString(2));
                    o.put("time", cr.getString(3) == null ? "" : cr.getString(3));
                    o.put("payload", parsePayload(cr.getString(4)));
                    o.put("created", cr.getLong(5));
                    babyRecords.put(o);
                }
                cr.close();
            }

            if (!hasBabyRow && babyRecords.length() == 0) {
                /* 老库（v1.9.0 测试包）把整份 baby 存在 misc.baby，这里兜底读出，
                   下次保存会自动迁进两张新表 */
                JSONObject legacyBaby = readMisc(db, "baby");
                root.put("baby", legacyBaby.length() > 0 ? legacyBaby : baby);
            } else {
                baby.put("records", babyRecords);
                root.put("baby", baby);
            }

            /* 高频流水：按日期、分钟、创建时间排序，页面按数组直接使用 */
            JSONArray logs = new JSONArray();
            c = db.rawQuery(
                    "SELECT id,kind,date,minute,payload,created FROM logs ORDER BY date, minute, created", null);
            if (c != null) {
                while (c.moveToNext()) {
                    JSONObject o = new JSONObject();
                    o.put("id", c.getString(0));
                    o.put("kind", c.getString(1));
                    o.put("date", c.getString(2));
                    o.put("minute", c.getInt(3));
                    o.put("payload", parsePayload(c.getString(4)));
                    o.put("created", c.getLong(5));
                    logs.put(o);
                }
                c.close();
            }
            root.put("logs", logs);
            return root;
        }

        /** 读取可空文本列：NULL 一律转空串，避免写进 JSON 时变成 null */
        private String str(Cursor c, int index) {
            String v = c.getString(index);
            return v == null ? "" : v;
        }

        /** 从 misc 读一个 JSON 对象；不存在或解析失败返回空对象 */        private JSONObject readMisc(SQLiteDatabase db, String key) {
            Cursor c = null;
            try {
                c = db.rawQuery("SELECT v FROM misc WHERE k=?", new String[]{key});
                if (c != null && c.moveToFirst()) {
                    String v = c.getString(0);
                    if (v != null && !v.isEmpty()) {
                        return new JSONObject(v);
                    }
                }
            } catch (Exception ignored) {
                /* 脏数据当作空对象，避免整份读取失败 */
            } finally {
                if (c != null) {
                    c.close();
                }
            }
            return new JSONObject();
        }

        /** 事务内清空各表再逐条写入，保持数组原有顺序 */
        private void writeAll(SQLiteDatabase db, JSONObject root) throws Exception {
            final java.util.Set<String> keepFiles = new java.util.HashSet<String>();
            db.beginTransaction();
            try {
                /* 冷启动页面是本机偏好，不属于页面 state：先读出，整表清空后再写回 */
                JSONObject keepStartPage = readMisc(db, "startPage");
                db.execSQL("DELETE FROM kv");
                db.execSQL("DELETE FROM profile");
                db.execSQL("DELETE FROM labs");
                db.execSQL("DELETE FROM weights");
                db.execSQL("DELETE FROM exams");
                db.execSQL("DELETE FROM exam_items");
                db.execSQL("DELETE FROM exam_images");
                db.execSQL("DELETE FROM misc");
                db.execSQL("DELETE FROM baby_profile");
                db.execSQL("DELETE FROM baby_records");
                if (keepStartPage.length() > 0) {
                    writeMisc(db, "startPage", keepStartPage);
                }

                JSONObject p = root.optJSONObject("profile");
                ContentValues pv = new ContentValues();
                pv.put("id", 1);
                pv.put("name", p == null ? "" : p.optString("name", ""));
                pv.put("lmp", p == null ? "" : p.optString("lmp", ""));
                pv.put("edd", p == null ? "" : p.optString("edd", ""));
                pv.put("height", p == null ? "" : p.optString("height", ""));
                pv.put("preWeight", p == null ? "" : p.optString("preWeight", ""));
                pv.put("province", p == null ? "" : p.optString("province", ""));
                pv.put("city", p == null ? "" : p.optString("city", ""));
                db.insertWithOnConflict("profile", null, pv, SQLiteDatabase.CONFLICT_REPLACE);

                writeMisc(db, "dadTasks", root.optJSONObject("dadTasks"));
                writeMisc(db, "dadExtra", root.optJSONObject("dadExtra"));
                writeMisc(db, "birthGuide", root.optJSONObject("birthGuide"));
                writeMisc(db, "supplements", root.optJSONObject("supplements"));
                writeMisc(db, "hospitalCard", root.optJSONObject("hospitalCard"));
                writeMisc(db, "deliveryBag", root.optJSONObject("deliveryBag"));
                writeMisc(db, "followUps", root.optJSONObject("followUps"));
                writeMisc(db, "backupMeta", root.optJSONObject("backupMeta"));
                /* v1.7.6：检查项模板，与 readAll 对应的 list 包装 */
                JSONObject tplWrap = new JSONObject();
                JSONArray tplArr = root.optJSONArray("examTpl");
                tplWrap.put("list", tplArr == null ? new JSONArray() : tplArr);
                writeMisc(db, "examTpl", tplWrap);
                /* v1.9.0：宝贝档案单行 + 出生后记录逐条写入，清空时两表都删空（已在上方 DELETE） */
                JSONObject baby = root.optJSONObject("baby");
                ContentValues bv = new ContentValues();
                bv.put("id", 1);
                bv.put("nickname", baby == null ? "" : baby.optString("nickname", ""));
                bv.put("birthDate", baby == null ? "" : baby.optString("birthDate", ""));
                db.insertWithOnConflict("baby_profile", null, bv, SQLiteDatabase.CONFLICT_REPLACE);

                JSONArray babyRecords = baby == null ? null : baby.optJSONArray("records");
                if (babyRecords != null) {
                    for (int i = 0; i < babyRecords.length(); i++) {
                        JSONObject r = babyRecords.optJSONObject(i);
                        if (r == null) {
                            continue;
                        }
                        JSONObject rp = r.optJSONObject("payload");
                        ContentValues rv = new ContentValues();
                        rv.put("seq", i);
                        rv.put("id", r.optString("id", ""));
                        rv.put("kind", r.optString("kind", ""));
                        rv.put("date", r.optString("date", ""));
                        rv.put("time", r.optString("time", ""));
                        rv.put("payload", rp == null ? "{}" : rp.toString());
                        rv.put("created", r.optLong("created", 0L));
                        db.insertWithOnConflict("baby_records", null, rv,
                                SQLiteDatabase.CONFLICT_REPLACE);
                    }
                }

                JSONArray labs = root.optJSONArray("labs");
                if (labs != null) {
                    for (int i = 0; i < labs.length(); i++) {
                        JSONObject o = labs.getJSONObject(i);
                        ContentValues cv = new ContentValues();
                        cv.put("seq", i);
                        cv.put("id", o.optString("id", ""));
                        cv.put("date", o.optString("date", ""));
                        cv.put("hcg", o.optString("hcg", ""));
                        cv.put("prog", o.optString("prog", ""));
                        cv.put("note", o.optString("note", ""));
                        cv.put("created", o.optLong("created", 0L));
                        db.insertWithOnConflict("labs", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
                    }
                }

                JSONArray weights = root.optJSONArray("weights");
                if (weights != null) {
                    for (int i = 0; i < weights.length(); i++) {
                        JSONObject o = weights.getJSONObject(i);
                        ContentValues cv = new ContentValues();
                        cv.put("seq", i);
                        cv.put("id", o.optString("id", ""));
                        cv.put("date", o.optString("date", ""));
                        cv.put("kg", o.optString("kg", ""));
                        cv.put("note", o.optString("note", ""));
                        cv.put("created", o.optLong("created", 0L));
                        db.insertWithOnConflict("weights", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
                    }
                }

                JSONArray exams = root.optJSONArray("exams");
                if (exams != null) {
                    for (int i = 0; i < exams.length(); i++) {
                        JSONObject o = exams.getJSONObject(i);
                        String examId = o.optString("id", "");
                        ContentValues cv = new ContentValues();
                        cv.put("seq", i);
                        cv.put("id", examId);
                        cv.put("date", o.optString("date", ""));
                        cv.put("type", o.optString("type", ""));
                        cv.put("hospital", o.optString("hospital", ""));
                        cv.put("result", o.optString("result", ""));
                        cv.put("fee", o.optString("fee", ""));
                        cv.put("feeType", o.optString("feeType", ""));
                        cv.put("note", o.optString("note", ""));
                        cv.put("created", o.optLong("created", 0L));
                        db.insertWithOnConflict("exams", null, cv, SQLiteDatabase.CONFLICT_REPLACE);

                        JSONArray items = o.optJSONArray("items");
                        if (items != null) {
                            for (int j = 0; j < items.length(); j++) {
                                JSONObject it = items.getJSONObject(j);
                                ContentValues icv = new ContentValues();
                                icv.put("exam_id", examId);
                                icv.put("seq", j);
                                icv.put("n", it.optString("n", ""));
                                icv.put("v", it.optString("v", ""));
                                icv.put("u", it.optString("u", ""));
                                db.insertWithOnConflict("exam_items", null, icv,
                                        SQLiteDatabase.CONFLICT_REPLACE);
                            }
                        }

                        JSONArray images = o.optJSONArray("images");
                        if (images != null) {
                            for (int j = 0; j < images.length(); j++) {
                                JSONObject im = images.getJSONObject(j);
                                /* 已落盘的照片只带文件名，不再重复解码写盘；旧格式 / 新加图才写 */
                                String dataName = resolvePhotoName(
                                        im.optString("name", ""), im.optString("data", ""), "_d.jpg");
                                String thumbName = resolvePhotoName(
                                        im.optString("thumbName", ""), im.optString("thumb", ""), "_t.jpg");
                                if (!dataName.isEmpty()) {
                                    keepFiles.add(dataName);
                                }
                                if (!thumbName.isEmpty()) {
                                    keepFiles.add(thumbName);
                                }
                                ContentValues mcv = new ContentValues();
                                mcv.put("exam_id", examId);
                                mcv.put("seq", j);
                                mcv.put("data", dataName);
                                mcv.put("thumb", thumbName);
                                mcv.put("w", im.optInt("w", 0));
                                mcv.put("h", im.optInt("h", 0));
                                db.insertWithOnConflict("exam_images", null, mcv,
                                        SQLiteDatabase.CONFLICT_REPLACE);
                            }
                        }
                    }
                }
                db.setTransactionSuccessful();
            } finally {
                db.endTransaction();
            }
            /* 事务提交后再清理无引用文件，避免中途失败把照片删掉 */
            cleanupPhotos(keepFiles);
        }

        /** 写一个 JSON 对象到 misc；空对象也照写，保证清空能被记住 */
        private void writeMisc(SQLiteDatabase db, String key, JSONObject value) {
            ContentValues cv = new ContentValues();
            cv.put("k", key);
            cv.put("v", value == null ? "{}" : value.toString());
            db.insertWithOnConflict("misc", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
        }

        /** 是否已有存储记录：profile 行存在即算，避免删空后旧数据复活 */
        private boolean hasStoredData(SQLiteDatabase db, JSONObject root) {
            Cursor c = db.rawQuery("SELECT COUNT(*) FROM profile WHERE id=1", null);
            boolean hasProfile = false;
            if (c != null) {
                if (c.moveToFirst()) {
                    hasProfile = c.getInt(0) > 0;
                }
                c.close();
            }
            if (hasProfile) {
                return true;
            }
            return nonEmpty(root, "labs") || nonEmpty(root, "weights") || nonEmpty(root, "exams")
                    || nonEmpty(root, "logs");
        }

        private boolean nonEmpty(JSONObject root, String key) {
            JSONArray a = root.optJSONArray(key);
            return a != null && a.length() > 0;
        }

        /** 旧版单表 kv 是否还有数据（用于平滑迁移） */
        private boolean hasKvData(SQLiteDatabase db) {
            Cursor c = db.rawQuery("SELECT COUNT(*) FROM kv WHERE k='state'", null);
            boolean has = false;
            if (c != null) {
                if (c.moveToFirst()) {
                    has = c.getInt(0) > 0;
                }
                c.close();
            }
            return has;
        }

        private String readKv(SQLiteDatabase db) {
            Cursor c = db.rawQuery("SELECT v FROM kv WHERE k='state'", null);
            String v = "";
            if (c != null) {
                if (c.moveToFirst()) {
                    v = c.getString(0);
                }
                c.close();
            }
            return v == null ? "" : v;
        }

        @JavascriptInterface
        public void saveFile(String filename, String base64Content, String mime) {
            // 保存前先清掉上一次未完成的请求，避免错乱
            pendingSaveName  = (filename == null || filename.isEmpty()) ? "backup.json" : filename;
            pendingSaveB64   = base64Content == null ? "" : base64Content;
            pendingSaveMime  = (mime == null || mime.isEmpty()) ? "application/octet-stream" : mime;

            // 另存为意图：由用户选择保存位置；文件名作为默认建议名
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(pendingSaveMime);
            intent.putExtra(Intent.EXTRA_TITLE, pendingSaveName);

            try {
                startActivityForResult(intent, REQ_SAVE_FILE);
            } catch (Exception e) {
                // 设备不支持 ACTION_CREATE_DOCUMENT 时回调失败
                notifySaveResult(false);
            }
        }
    }

    /** 通知页面保存结果（JS 侧用 window.__onNativeSaveDone 接收） */
    private void notifySaveResult(final boolean ok) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                String js = "window.__onNativeSaveDone && window.__onNativeSaveDone(" + ok + ")";
                webView.evaluateJavascript(js, null);
            }
        });
    }

    /* ==================== ChromeClient：文件选择 + JS 弹窗 ==================== */

    private class ChromeClient extends WebChromeClient {

        /**
         * 页面 <input type="file"> 点击时唤起系统文件选择器。
         * 兼容红米 HyperOS：不直接用 params.createIntent()（部分 ROM 上多选参数缺失、
         * 返回的 Uri 无读取权限），改为手动构造 GET_CONTENT 并声明多选与持久授权。
         */
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                         FileChooserParams params) {
            if (pendingFileCallback != null) {
                pendingFileCallback.onReceiveValue(null);
            }
            pendingFileCallback = callback;

            // 保留系统默认 intent：拍照(capture)场景能正确调起相机，不被破坏
            Intent intent = params.createIntent();
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                    | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);

            boolean capture = params.isCaptureEnabled();
            boolean multiple = params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
            if (multiple) {
                // 相册多选：部分 ROM 的默认 intent 不带此参数，显式补上
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            }

            try {
                // 拍照直达相机；相册与文件导入走应用选择框，兼容国产 ROM 默认选择器
                if (capture) {
                    startActivityForResult(intent, REQ_PICK_FILE);
                } else {
                    startActivityForResult(Intent.createChooser(intent, "选择图片"), REQ_PICK_FILE);
                }
            } catch (Exception e) {
                pendingFileCallback = null;
                return false;
            }
            return true;
        }

        /** 页面 alert()：用系统对话框呈现 */
        @Override
        public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
            // 注：javac 直编模式下不支持 lambda，统一用匿名内部类
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton("确定", new AlertOk(result))
                    .setOnCancelListener(new Cancel(result))
                    .show();
            return true;
        }

        /** 页面 confirm()：导入覆盖确认等场景依赖此弹窗 */
        @Override
        public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(message)
                    .setPositiveButton("确定", new AlertOk(result))
                    .setNegativeButton("取消", new Cancel(result))
                    .setOnCancelListener(new Cancel(result))
                    .show();
            return true;
        }
    }

    /** JS 弹窗「确定」按钮：关闭并返回 true */
    private static class AlertOk implements android.content.DialogInterface.OnClickListener {
        private final JsResult result;
        AlertOk(JsResult result) { this.result = result; }
        @Override
        public void onClick(android.content.DialogInterface d, int which) { result.confirm(); }
    }

    /** JS 弹窗「取消」按钮（同时支持点击取消与对话框关闭取消）：返回 false */
    private static class Cancel implements android.content.DialogInterface.OnCancelListener,
            android.content.DialogInterface.OnClickListener {
        private final JsResult result;
        Cancel(JsResult result) { this.result = result; }
        @Override
        public void onCancel(android.content.DialogInterface d) { result.cancel(); }
        @Override
        public void onClick(android.content.DialogInterface d, int which) { result.cancel(); }
    }

    /* ==================== Activity 结果处理 ==================== */

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode == REQ_SAVE_FILE) {
            // 用户取消或未选择位置：直接回调失败并清空待写数据
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                pendingSaveName = pendingSaveB64 = pendingSaveMime = null;
                notifySaveResult(false);
                return;
            }
            writeFile(data.getData());
            return;
        }

        if (requestCode == REQ_PICK_FILE) {
            if (pendingFileCallback != null) {
                Uri[] result = parsePickedUris(resultCode, data);
                pendingFileCallback.onReceiveValue(result);
                pendingFileCallback = null;
            }
        }
    }

    /**
     * 手动解析文件选择结果，兼容国产 ROM 的多选返回。
     * 单选走 data.getData()，多选走 data.getClipData()；
     * 两者都可能为空（用户取消），此时回传 null 让页面 change 事件不触发。
     */
    private Uri[] parsePickedUris(int resultCode, Intent data) {
        if (resultCode != RESULT_OK || data == null) {
            return null;
        }
        java.util.List<Uri> uris = new java.util.ArrayList<Uri>();

        ClipData clip = data.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri u = clip.getItemAt(i).getUri();
                if (u != null) {
                    uris.add(u);
                }
            }
        } else {
            Uri single = data.getData();
            if (single != null) {
                uris.add(single);
            }
        }

        if (uris.isEmpty()) {
            return null;
        }

        // 逐个主动授予读权限，确保 WebView 的 FileReader 能读取 content Uri
        for (Uri u : uris) {
            try {
                getContentResolver().takePersistableUriPermission(
                        u, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception ignored) {
                // 部分 Uri 不支持持久授权，忽略即可，临时授权仍在
            }
        }
        return uris.toArray(new Uri[0]);
    }

    /** 把待保存的 base64 内容解码后写入用户选择的 Uri */
    private void writeFile(Uri uri) {
        boolean ok = false;
        OutputStream out = null;
        try {
            byte[] bytes = Base64.decode(pendingSaveB64, Base64.DEFAULT);
            out = getContentResolver().openOutputStream(uri);
            if (out != null) {
                out.write(bytes);
                out.flush();
                ok = true;
            }
        } catch (Exception e) {
            ok = false;
        } finally {
            try { if (out != null) out.close(); } catch (IOException ignored) { }
            pendingSaveName = pendingSaveB64 = pendingSaveMime = null;
        }
        notifySaveResult(ok);
        if (ok) {
            Toast.makeText(this, "文件已保存", Toast.LENGTH_SHORT).show();
        } else {
            Toast.makeText(this, "保存失败", Toast.LENGTH_SHORT).show();
        }
    }

    /* ==================== 生命周期 ==================== */

    @Override
    protected void onResume() {
        super.onResume();
        // 从桌面 pin 确认框 / 外部返回时，把最新组件状态推给页面，刷新入口标签
        notifyWidgetStatus();
        /* Activity 重建 / 页面恢复后补应用组件点击带来的 Tab 与快捷动作 */
        applyPendingTab();
        applyPendingAction();
    }

    @Override
    public void onBackPressed() {
        // 页面内存在历史记录时先回退网页，否则退出应用
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    /**
     * Activity 因相机/相册等外部意图被系统重建时，保存 WebView 状态。
     * 这样即使个别机型忽略了 configChanges，页面也不会重新 loadUrl，
     * 正在编辑中的表单和已选照片得以保留。
     */
    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            Bundle state = new Bundle();
            webView.saveState(state);
            outState.putBundle("webview_state", state);
        }
    }

    @Override
    protected void onRestoreInstanceState(Bundle savedInstanceState) {
        super.onRestoreInstanceState(savedInstanceState);
        // 有保存的 WebView 状态时恢复它，避免 onCreate 里的 loadUrl 覆盖
        Bundle state = savedInstanceState.getBundle("webview_state");
        if (webView != null && state != null) {
            webView.restoreState(state);
        }
    }

    @Override
    protected void onDestroy() {
        // 释放 WebView 资源，避免内存泄漏
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
