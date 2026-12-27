/* =========================================================================
 * portal-verify.js —— 密码认证 → 你的放行接口，其余原版请求全部本地存根
 *
 * 做法：不动 vendor 任何代码，只用 jQuery 的 ajaxPrefilter 换掉请求出口
 *   · ../login.php  →  config.verify.url（可跨域），字段名按 config.fields 重排，
 *                      并附带透明代理注入的终端 ip / mac / 原始网址
 *   · 其它接口       →  config.stub 命中就本地立刻应答（不发网络请求）
 *   · 后端返回       →  config.reply 规则翻译成原版结构 {success,msg,action,location,pop}
 *
 * 调试：?portaldebug=1 ；PORTAL.selfTest() 测你的接口通不通（CORS / https / 可达性）
 * ========================================================================= */
(function (window, document) {
    'use strict';
    var CFG = window.PORTAL = window.PORTAL || {};
    var conf = CFG.config || {};

    function cfg(p, d) {
        var c = conf, s = String(p).split('.');
        for (var i = 0; i < s.length && c != null; i++) c = c[s[i]];
        return (c === undefined || c === null || c === '') ? d : c;
    }
    var LOGS = CFG.log = [];
    function log(k, m) {
        LOGS.push([Date.now(), k, m]);
        if (LOGS.length > 200) LOGS.shift();
        if (cfg('debug')) console.log('[portal·' + k + '] ' + m);
    }

    /* -------------------------------------------------------- URL 参数 */
    function q(name) {
        var m = new RegExp('[?&]' + name + '=([^&#]*)').exec(location.search);
        return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : '';
    }
    /* 没带 tabs 就只显示密码认证（原版 initTabs 要求非空） */
    (function ensureTabs() {
        if (q('tabs')) return;
        var u = location.href, sep = u.indexOf('?') < 0 ? '?' : '&';
        try { history.replaceState(null, '', u + sep + 'tabs=' + encodeURIComponent(cfg('tabs', 'pwd'))); } catch (e) { }
    })();

    function macOf(v) {
        if (!v) return '';
        var hex = String(v).replace(/[^0-9a-f]/gi, '').toLowerCase(), st = cfg('client.macStyle', 'dash');
        if (hex.length !== 12) return String(v).toLowerCase();
        var p = hex.match(/../g) || [];
        return st === 'colon' ? p.join(':') : st === 'raw' ? hex : p.join('-');
    }
    function client() {
        return {
            ip: cfg('client.ip', '') || q(cfg('client.ipParam', 'ip')),
            mac: macOf(cfg('client.mac', '') || q(cfg('client.macParam', 'mac'))),
            url: q(cfg('client.urlParam', 'url'))
        };
    }
    function absPath(u) {
        try { return new URL(String(u || ''), location.href).pathname; } catch (e) { return String(u || ''); }
    }
    function isVerify(u) {
        var v = cfg('verify.url', '');
        if (!v) return false;
        try { var a = new URL(v, location.href); return a.pathname === absPath(u) && (a.origin === location.origin || a.origin === absOrigin(u)); } catch (e) { return false; }
    }
    function absOrigin(u) { try { return new URL(String(u), location.href).origin; } catch (e) { return ''; } }

    /* --------------------------------------------- 请求体字段重排 + 口令 */
    function rawPassword(mode) {
        /* rc4:false 时从输入框拿明文（原版在发出前已把 pwd 混淆掉） */
        var el = document.getElementById(mode === 'sms' ? 'sms_pwd' : 'password_pwd');
        return el ? el.value : '';
    }
    function modeOf(data) {
        var o = String(data.opr || '');
        return /sms/i.test(o) ? 'sms' : 'pwd';
    }
    function buildBody(data) {
        var F = cfg('fields', {}) || {}, c = client(), mode = modeOf(data), out = {};
        var rc4 = cfg('rc4.enabled', true) !== false;
        var user = data.userName || data.une || data.smsune || '';
        var pass = rc4 ? (data.pwd || data.smspass || '') : (rawPassword(mode) || data.pwd || data.smspass || '');
        out[F.user || 'userName'] = user;
        out[F.pass || 'pwd'] = pass;
        if (rc4) out[F.key || 'auth_tag'] = data.auth_tag || '';
        out[F.mode || 'mode'] = mode;
        out[F.ip || 'client_ip'] = c.ip;
        out[F.mac || 'client_mac'] = c.mac;
        out[F.url || 'origin_url'] = c.url;
        out[F.remember || 'remember'] = data.rememberPwd === '1' ? 1 : 0;
        var g = cfg('verify.grantSeconds', 0);
        if (g) out[F.grant || 'grant_seconds'] = g;
        return out;
    }
    function encode(o) {
        return Object.keys(o).map(function (k) {
            return encodeURIComponent(k) + '=' + encodeURIComponent(o[k] == null ? '' : o[k]);
        }).join('&');
    }

    /* ----------------------------------------------- 你的返回 → 原版结构 */
    function pick(o, names, d) {
        for (var i = 0; i < names.length; i++) if (o && o[names[i]] !== undefined && o[names[i]] !== null && o[names[i]] !== '') return o[names[i]];
        return d;
    }
    function toVendor(raw) {
        var j = null;
        try { j = typeof raw === 'object' ? raw : JSON.parse(String(raw)); } catch (e) { }
        if (!j || typeof j !== 'object') return { success: false, msg: cfg('verify.badReplyMessage', '认证服务返回内容无法解析') };
        var okv = pick(j, cfg('reply.ok', ['ok', 'success']), undefined);
        var ok = okv === undefined ? !!j.success : (okv === true || okv === 'true' || okv === 1 || okv === '1');
        var c = client();
        if (!ok) return { success: false, msg: pick(j, cfg('reply.msg', ['msg', 'message']), '用户名或密码错误') };
        var out = { success: true, pop: 0, userName: pick(j, ['userName', 'user', 'username'], '') };
        var loc = pick(j, cfg('reply.redirect', ['location', 'url', 'redirect']), '') || cfg('reply.fallbackRedirect', '') || c.url;
        var after = cfg('reply.after', 'auto');
        if (after === 'stay') { out.action = ''; out.location = ''; out.msg = pick(j, ['welcome', 'hello'], ''); return out; }
        if (after === 'none') { out.action = 'none'; return out; }
        out.action = 'location';
        out.location = /^https?:|^\/\//.test(loc) ? (/^\/\//.test(loc) ? location.protocol + loc : loc) : (loc ? (new URL(loc, location.origin)).href : '');
        return out;
    }

    /* ---------------------------------------------------------- 存根 */
    function stubBody(path) {
        var s = cfg('stub', {}) || {};
        if (s[path] !== undefined) return typeof s[path] === 'string' ? s[path] : JSON.stringify(s[path]);
        for (var k in s) {
            if (k === 'default') continue;
            if (path.indexOf(k.replace(/^\^/, '')) === 0) return typeof s[k] === 'string' ? s[k] : JSON.stringify(s[k]);
        }
        var d = s['default'];
        return d === undefined ? JSON.stringify({ success: false, msg: cfg('ui.disabledMessage', '该认证方式未开放') })
            : (typeof d === 'string' ? d : JSON.stringify(d));
    }
    function fakeTransport(body) {
        return function () {
            return {
                send: function (_, complete) {
                    setTimeout(function () { complete(200, 'success', { text: body }, ''); }, 0);
                },
                abort: function () { }
            };
        };
    }

    /* ------------------------------------------------------ 装到 jQuery 上 */
    function install() {
        var $ = window.jQuery;
        if (!$) { log('error', '没找到 jQuery，网络层未生效'); return false; }

        $.ajaxPrefilter(function (options, orig, jqXHR) {
            var path = absPath(options.url);
            if (!isVerify(options.url)) {
                if (/^https?:\/\/([^/]+)/i.test(options.url) && absOrigin(options.url) !== location.origin && absOrigin(options.url) !== absOrigin(cfg('verify.url', location.href))) return;
                log('stub', (options.type || 'GET') + ' ' + path + ' → 本地应答');
                options.transport = fakeTransport(stubBody(path));
                options.async = true;
                return;
            }
            var body = buildBody(options.data || {});
            options.url = cfg('verify.url');
            options.type = cfg('verify.method', 'POST');
            options.dataType = cfg('verify.dataType', 'text');
            options.timeout = Number(cfg('verify.timeoutMs', 15000)) || 0;
            options.cache = false;
            options.crossDomain = new URL(options.url, location.href).origin !== location.origin;
            if (options.crossDomain && cfg('verify.withCredentials', false)) options.xhrFields = { withCredentials: true };

            var asJson = cfg('verify.body', 'form') === 'json';
            if (asJson) {
                options.contentType = 'application/json; charset=UTF-8';   /* 会触发预检，后端要处理 OPTIONS */
                options.data = JSON.stringify(body);
                options.processData = true;
            } else if (cfg('verify.body') === 'query') {
                options.type = 'GET';
                options.data = body;
                options.processData = true;
            } else {
                options.contentType = 'application/x-www-form-urlencoded; charset=UTF-8';
                options.data = encode(body);
                options.processData = false;
            }

            var _filter = options.dataFilter;
            options.dataFilter = function (text, type) {
                if (_filter) text = _filter.call(this, text, type);
                var v = toVendor(text);
                log('ok', options.url + ' → ' + (v.success ? '通过' : '拒绝: ' + v.msg));
                return JSON.stringify(v);
            };
            var _err = options.error;
            options.error = function (xhr, st) {
                log('error', '验证请求失败：' + (xhr.status || st) + (st === 'error' && !navigator.onLine ? '（离线）' : '') +
                    '。检查 verify.url 是否 https、后端是否允许本域名 CORS');
                if (_err) _err.apply(this, arguments);
            };
            log('net', (options.type || 'POST') + ' ' + options.url + '  字段: ' + Object.keys(body).join(','));
        });
        log('init', '网络层已接管 · verify.url = ' + (cfg('verify.url', '') || '(未配置)'));
        return true;
    }

    /* --------------------------------------------------------- UI 取舍 */
    function tidy() {
        if (cfg('ui.hideUnusedLinks', true) === false) return;
        ['.jump-qrcode_account-link', '#mode_password .rememberPwd a'].forEach(function (s) {
            document.querySelectorAll(s).forEach(function (el) { el.style.display = 'none'; });
        });
        var dl = document.querySelector('a[href$="Dkeyauth.exe"]');
        if (dl && dl.closest('li')) dl.closest('li').style.display = 'none';
        var cli = document.querySelector('.tool.client');
        if (cli) cli.style.display = 'none';
        var flux = document.getElementById('flux');
        if (flux && flux.closest('li') && !cfg('ui.showFlux', false)) flux.closest('li').style.display = 'none';
    }

    /* ------------------------------------------------------- 自检 / API */
    CFG.client = client;
    CFG.payload = function (user, pass) {
        return buildBody({ opr: 'pwdLogin', userName: user || '', pwd: pass || '', auth_tag: String(Date.now()), rememberPwd: '1' });
    };
    /** 打一次你的接口，验证 CORS/https/可达性（用假账号） */
    CFG.selfTest = function (user, pass) {
        var $ = window.jQuery, out = { verify: cfg('verify.url'), cross: absOrigin(cfg('verify.url', location.href)) !== location.origin, client: client() };
        return new Promise(function (res) {
            $.ajax({
                url: cfg('verify.url'), type: 'POST',
                data: 'userName=' + encodeURIComponent(user || '__probe__') + '&pwd=x&' + encode(buildBody({ opr: 'pwdLogin', userName: '__probe__' })),
                dataType: 'text', timeout: 8000,
                success: function (t) { out.status = 200; out.raw = String(t).slice(0, 200); out.mapped = toVendor(t); out.hint = '接口通了'; res(out); },
                error: function (x, s2) {
                    out.status = x.status; out.hint = x.status === 0
                        ? '被浏览器挡了：verify.url 必须是 https 且后端要回 Access-Control-Allow-Origin'
                        : 'HTTP ' + x.status + ' ' + s2;
                    res(out);
                }
            });
        }).then(function (o) { console.log('[portal] selfTest', o); return o; });
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { install(); tidy(); });
    else { install(); tidy(); }
})(window, window.document);
