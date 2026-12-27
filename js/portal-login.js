/* =========================================================================
 * portal-login.js —— 上网认证系统 · Pages 版前端 XHR 层（只用密码认证）
 *
 * 要做的事只有一件：把界面上"登录"发出的那个请求，改到你指定的主机，
 * 并带上终端身份（IP / MAC / 原始网址），你后端确认后按 MAC 放行；
 * 其它原版接口（心跳、扫码轮询、证书探测、终端上报…）一律本地存根，不发网络请求。
 *
 * 实现说明：这页带的是厂商改过的 jQuery（jQuery.fn.jquery === 'sangfor_jquery'），
 * 它不认 options.transport / ajaxTransport，但一定会调用 options.xhr()。
 * 所以本层用自定义 xhr 工厂接管收发，任何 jQuery 变体都通用。
 *
 * 界面（DOM/CSS/图片/交互）没有任何改动。
 * ========================================================================= */
(function (window, document) {
    'use strict';
    var P = window.PORTAL = window.PORTAL || {};
    var C = P.config || {};

    function cfg(path, dflt) {
        var v = C, seg = String(path).split('.');
        for (var i = 0; i < seg.length && v != null; i++) v = v[seg[i]];
        return (v === undefined || v === null || v === '') ? dflt : v;
    }
    var LOG = P.log = [];
    function log(kind, msg) {
        LOG.push({ t: Date.now(), kind: kind, msg: msg });
        if (LOG.length > 200) LOG.shift();
        if (cfg('debug')) console.log('[portal·' + kind + '] ' + msg);
    }
    function q(name) {
        var m = new RegExp('[?&]' + name + '=([^&#]*)').exec(location.search);
        return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : '';
    }
    function each(a, f) { Array.prototype.forEach.call(a || [], f); }
    function encode(o) {
        return Object.keys(o).map(function (k) {
            return encodeURIComponent(k) + '=' + encodeURIComponent(o[k] == null ? '' : o[k]);
        }).join('&');
    }
    function parse(str) {
        var o = {};
        String(str || '').split('&').forEach(function (kv) {
            if (!kv) return;
            var i = kv.indexOf('=');
            try { o[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent((kv.slice(i + 1) || '').replace(/\+/g, ' ')); }
            catch (e) { }
        });
        return o;
    }
    /* data 可能是对象，也可能已被 jQuery 拼成 querystring */
    function asObj(d) { return !d ? {} : (typeof d === 'object' ? d : parse(d)); }

    /* URL 没带 tabs 时只显示密码认证 */
    (function ensureParams() {
        var add = [];
        if (!q('tabs')) add.push('tabs=' + encodeURIComponent(cfg('tabs', 'pwd')));
        if (add.length) {
            try { history.replaceState(null, '', location.href + (location.href.indexOf('?') < 0 ? '?' : '&') + add.join('&')); } catch (e) { }
        }
    })();

    /* ------------------------------------------------------- 终端身份 */
    function macNorm(v) {
        if (!v) return '';
        var s = String(v), hex = s.replace(/[^0-9a-f]/gi, '').toLowerCase(), st = cfg('client.macStyle', 'dash');
        if (hex.length !== 12) return s.toLowerCase();
        var p = hex.match(/../g) || [];
        return st === 'colon' ? p.join(':') : st === 'raw' ? hex : p.join('-');
    }
    function client() {
        return {
            ip: cfg('client.ip', '') || q(cfg('client.ipParam', 'ip')),
            mac: macNorm(cfg('client.mac', '') || q(cfg('client.macParam', 'mac'))),
            url: q(cfg('client.urlParam', 'url'))
        };
    }
    P.client = client;

    /* ----------------------------------------------- 请求体 + 返回映射 */
    function payload(data) {
        var d = asObj(data), mode = /sms/i.test(String(d.opr || '')) ? 'sms' : 'pwd';
        var F = cfg('fields', {}) || {}, c = client();
        var rc4 = cfg('verify.password', 'plain') === 'rc4';
        var box = document.getElementById(mode === 'sms' ? 'sms_pwd' : 'password_pwd');
        var b = {};
        b[F.user || 'user'] = d.userName || d.une || d.smsune || '';
        b[F.pass || 'pass'] = (!rc4 && box && box.value) ? box.value : (d.pwd || d.smspass || '');
        if (rc4) b[F.key || 'auth_tag'] = d.auth_tag || '';
        b[F.mode || 'mode'] = mode;
        b[F.ip || 'client_ip'] = c.ip;
        b[F.mac || 'client_mac'] = c.mac;
        b[F.url || 'origin_url'] = c.url;
        b[F.remember || 'remember'] = d.rememberPwd === '1' ? 1 : 0;
        var g = Number(cfg('verify.grantSeconds', 0)) || 0;
        if (g) b[F.grant || 'grant_seconds'] = g;
        var ex = cfg('verify.extra', {}) || {};          /* 固定附加字段，例如 {'psk':'xxx'} */
        for (var k in ex) b[k] = ex[k];
        return b;
    }
    P.payload = function (u, p) { return payload({ opr: 'pwdLogin', userName: u || '', pwd: p || '' }); };

    function pick(o, names, d) {
        for (var i = 0; i < names.length; i++) if (o && o[names[i]] != null && o[names[i]] !== '') return o[names[i]];
        return d;
    }
    /** 你后端的返回 → 原版结构 {success,msg,action,location,pop} */
    function toVendor(raw, status) {
        var j = null;
        try { j = typeof raw === 'object' ? raw : JSON.parse(String(raw)); } catch (e) { }
        if (!j || typeof j !== 'object') {
            return { success: false, msg: status === 200 ? '认证服务返回内容无法解析' : '认证服务异常（HTTP ' + status + '）' };
        }
        var okv = pick(j, cfg('reply.ok', ['ok', 'success']), undefined);
        var ok = okv === undefined ? !!j.success : (okv === true || okv === 'true' || okv === 1 || okv === '1');
        if (!ok) return { success: false, msg: pick(j, cfg('reply.msg', ['msg', 'message', 'error']), '用户名或密码错误') };
        var out = { success: true, pop: 0, userName: pick(j, ['userName', 'user', 'username'], '') };
        var after = cfg('reply.after', 'auto');
        if (after === 'none' || after === 'stay') return out;
        var loc = pick(j, cfg('reply.redirect', ['redirect', 'location']), '') || cfg('reply.fallbackRedirect', '') || client().url;
        out.action = loc ? 'location' : 'logout';         /* 没有落地页就走原版“已认证/注销”页 */
        if (loc) out.location = /^https?:/i.test(loc) ? loc : new URL(loc, location.origin).href;
        return out;
    }
    P.toVendor = toVendor;

    /* ---------------------------------------------------- 假 XHR（存根） */
    function FakeXHR() {
        this.readyState = 0; this.status = 0; this.statusText = ''; this.responseText = '';
        this.responseXML = null; this.upload = null; this.timeout = 0; this.withCredentials = false;
        this.onreadystatechange = this.onload = this.onerror = this.onabort = this.ontimeout = null;
    }
    FakeXHR.prototype = {
        open: function () { },
        setRequestHeader: function () { },
        overrideMimeType: function () { },
        getAllResponseHeaders: function () { return 'content-type: text/plain\r\n'; },
        getResponseHeader: function (n) { return String(n).toLowerCase() === 'content-type' ? 'text/plain' : null; },
        abort: function () { clearTimeout(this.$t); },
        send: function () {
            var self = this;
            self.$t = setTimeout(function () {
                self.readyState = 4; self.status = self.__s || 200; self.statusText = 'OK';
                self.responseText = self.__b || '';
                fire(self);
            }, 0);
        }
    };
    function stubXHR(text) {
        return function () { var x = new FakeXHR(); x.__b = String(text == null ? '' : text); x.__s = 200; return x; };
    }
    function fire(xhr) {
        each(['onreadystatechange', 'onload', 'onloadend'], function (h) {
            if (typeof xhr[h] === 'function') { try { xhr[h](); } catch (e) { log('error', '回调异常 ' + h); } }
        });
    }

    /* 原版逻辑自己 json_decode；厂商 jQuery 有时会先解析成对象，这里两种都吃 */
    function patchJsonDecode() {
        var decode = function (v) {
            if (v && typeof v === 'object') return v;
            if (typeof v !== 'string') return null;
            var t = String(v).trim();
            if (t.charAt(0) !== '{' && t.charAt(0) !== '[') return null;
            try { return JSON.parse(t); } catch (e) { return null; }
        };
        try { window.json_decode = decode; window.parsingJSON = decode; } catch (e) { }
    }

    /* ---------------------------------------------------------- 装管道 */
    function destUrl() {
        var d = String(cfg('verify.url', '') || '');
        if (d) return d;
        if (/^(127\.|localhost|\[?::1)/.test(location.hostname)) {         /* 仅本机预览兜底，线上不会命中 */
            log('warn', 'verify.url 未配置，本机预览改用 dev/preview.mjs 的 /__api/verify');
            return '/__api/verify';
        }
        return '';
    }
    function stubFor(path) {
        var s = cfg('stub', {}) || {};
        for (var k in s) if (k !== 'default' && path.indexOf(k) >= 0) return s[k];
        if (/handler_checkjump/.test(path)) return '0';                     /* 让原版直接走 openHref */
        if (/passwordstrength/.test(path)) return '3';
        if (/out\.htm|sms_ack/.test(path)) return '';
        if (s['default'] != null) return s['default'];
        return JSON.stringify({ success: false, msg: cfg('ui.unsupported', '该认证方式未开放') });
    }

    function install() {
        var $ = window.jQuery;
        if (!$) { log('error', '未加载 jQuery'); return false; }
        var dest = destUrl(), match = cfg('verify.match', ['login.php']);

        $.ajaxPrefilter(function (options) {
            var path;
            try { path = new URL(String(options.url || ''), location.href).pathname; } catch (e) { path = String(options.url || ''); }

            var isVerify = match.some(function (m) { return path.indexOf(m) >= 0; });
            if (!isVerify) {
                options.xhr = stubXHR(stubFor(path));
                options.dataType = 'text';
                log('stub', path + ' → 本地应答（未发请求）');
                return;
            }
            if (!dest) {
                options.xhr = stubXHR(JSON.stringify({ success: false, msg: '未配置 PORTAL.config.verify.url' }));
                options.dataType = 'text';
                log('error', 'verify.url 未配置');
                return;
            }
            var d = asObj(options.data), ops = cfg('verify.ops', ['pwdLogin']);
            if (ops.indexOf(String(d.opr || '')) < 0) {
                options.xhr = stubXHR(JSON.stringify({ success: false, msg: cfg('ui.unsupported', '该认证方式未开放') }));
                options.dataType = 'text';
                log('stub', 'opr=' + (d.opr || '?') + ' 不在 verify.ops 白名单 → 本地应答');
                return;
            }
            var style = cfg('verify.body', 'form'), body = payload(d);
            options.url = dest;
            options.type = style === 'query' ? 'GET' : cfg('verify.method', 'POST');
            /* jQuery 在跑 prefilter 之前就把 dataType 转成了 s.dataTypes，改 dataType 没用，必须改数组：
               否则厂商 jQuery 会按 application/json 先把响应解析成对象，而原版 json_decode(对象) 会抛异常 → 报“登录出错” */
            options.dataType = 'text';
            options.dataTypes = ['text'];
            options.cache = false;
            options.timeout = Number(cfg('verify.timeoutMs', 15000)) || 0;
            options.xhrFields = { withCredentials: !!cfg('verify.withCredentials', false) };
            if (style === 'json') { options.contentType = 'application/json; charset=UTF-8'; options.data = JSON.stringify(body); }
            else if (style === 'query') { options.data = body; }
            else { options.contentType = 'application/x-www-form-urlencoded; charset=UTF-8'; options.data = encode(body); options.processData = false; }

            options.dataFilter = function (text) {
                var v = toVendor(text, 200);
                log('auth', v.success ? ('放行' + (v.location ? ' → ' + v.location : '')) : ('拒绝：' + v.msg));
                return JSON.stringify(v);
            };
            var err0 = options.error;
            options.error = function (x, st) {
                log('error', dest + ' 请求失败（' + (x && x.status || st) + '）：verify.url 需 https 且后端允许 ' + location.origin + ' 跨域');
                if (err0) err0.apply(this, arguments);
            };
            log('auth', options.type + ' ' + dest + '  字段: ' + Object.keys(body).join(','));
        });
        log('init', '已接管 XHR · verify.url = ' + (dest || '（未配置）') + ' · 终端 = ' + (client().mac || client().ip || '未知'));
        return true;
    }

    /* 只做密码认证时收起用不到的入口（不想要就 ui.hideUnusedLinks:false） */
    function tidy() {
        if (cfg('ui.hideUnusedLinks', true) === false) return;
        each(document.querySelectorAll('.jump-qrcode_account-link, .tool.client, .head .tool li.download'), function (el) { el.style.display = 'none'; });
        each(document.querySelectorAll('#mode_password .rememberPwd a, .head .tool li a'), function (a) {
            if (/忘记密码|修改密码|流量信息|客户端/.test(a.textContent || '')) a.style.display = 'none';
        });
    }

    /* 自检：直接打你的接口，确认 https/CORS/返回格式（不走 jQuery，免被本层接管） */
    P.selfTest = function (user, pass) {
        var dest = destUrl(), body = P.payload(user || '__probe__', pass || 'x');
        var out = { verifyUrl: dest, cross: !/^\//.test(dest) && dest.indexOf(location.origin) !== 0, client: client(), sent: body };
        return new Promise(function (res) {
            var x = new window.XMLHttpRequest();
            x.open('POST', dest, true);
            x.timeout = 8000;
            x.setRequestHeader('Content-Type', 'application/x-www-form-urlencoded; charset=UTF-8');
            x.onload = function () { out.status = x.status; out.raw = String(x.responseText).slice(0, 200); out.mapped = toVendor(x.responseText, x.status); out.hint = '接口通了'; res(out); };
            x.onerror = function () { out.status = 0; out.hint = '不通：需要 https + 后端回 Access-Control-Allow-Origin: ' + location.origin + '（允许 POST 与 Content-Type）'; res(out); };
            x.ontimeout = function () { out.status = -1; out.hint = '超时'; res(out); };
            x.send(encode(body));
        }).then(function (o) { console.log('[portal] selfTest →', o); return o; });
    };

    function afterDom() { patchJsonDecode(); tidy(); }
    install();                                   /* prefilter 要趁早，vendor 的请求可能在 parse 期就发出 */
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', afterDom);
    else afterDom();
    P.repatch = patchJsonDecode;                 /* 若再被覆盖，手动调一下 */
})(window, window.document);
