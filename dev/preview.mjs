#!/usr/bin/env node
/* =========================================================================
 * dev/preview.mjs —— 本地预览（零依赖）
 *   · 静态站点（界面 = 网关原版）
 *   · 自带一个假验证接口 /__api/verify，用来在本地看清算什么、回什么
 *   · 打印前端发来的全部字段与头部（你照这个写后端就行）
 *
 * node dev/preview.mjs [--port 3000] [--reject "密码错误"]
 * 打开 http://127.0.0.1:3000/  （js/portal.config.js 里 verify.url 先填 '/__api/verify'）
 * ========================================================================= */
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const PORT = Number(arg('port', 3000));
const REJECT = arg('reject', '');                    /* 传了就一直返回失败，方便看错误提示 */
const ACCOUNTS = { admin: 'admin123', andrew: 'P@ssw0rd123' };

const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.gif': 'image/gif',
    '.jpg': 'image/jpeg', '.json': 'application/json; charset=utf-8', '.ico': 'image/x-icon'
};

function cors(req, res) {
    const o = req.headers.origin;
    if (o) {
        res.setHeader('access-control-allow-origin', o);
        res.setHeader('access-control-allow-credentials', 'true');
        res.setHeader('vary', 'Origin');
    }
}

const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');

    /* ---------------------------------------------- 假验证接口（照这个写后端） */
    if (u.pathname === '/__api/verify') {
        if (req.method === 'OPTIONS') {
            res.setHeader('access-control-allow-methods', 'POST, GET, OPTIONS');
            res.setHeader('access-control-allow-headers', 'content-type');
            res.setHeader('access-control-max-age', '600');
            cors(req, res); res.writeHead(204); return res.end();
        }
        const cs = [];
        for await (const c of req) cs.push(c);
        const raw = Buffer.concat(cs).toString('utf8');
        const f = new URLSearchParams(raw || u.search);
        console.log('\n── 收到验证请求 ─────────────────────────');
        console.log(' 字段:', JSON.stringify(Object.fromEntries(f), null, 0));
        console.log(' 头: origin=%s  mac=%s  ip=%s  ua=%s', req.headers.origin || '-', req.headers['x-client-mac'] || f.get('client_mac') || '-', req.headers['x-client-ip'] || f.get('client_ip') || '-', String(req.headers['user-agent'] || '').slice(0, 48));
        const user = f.get('user') || f.get('userName') || f.get('username') || '';
        const pass = f.get('password') || f.get('pass') || f.get('pwd') || '';
        const ok = !REJECT && ACCOUNTS[user] && ACCOUNTS[user] === pass;
        console.log(' →', ok ? '放行 ' + user : '拒绝（' + (REJECT || '账号或密码不正确') + '）');
        console.log(' 提示：后端拿 client_mac 去代理里放行，把 client_mac/grant 记进日志');
        cors(req, res);
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(JSON.stringify(ok
            ? { ok: true, redirect: f.get('origin_url') || '/__api/done', user: user }
            : { ok: false, msg: REJECT || '账号或密码不正确' }));
    }
    if (u.pathname === '/__api/done') {
        cors(req, res);
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end('<h2>✅ 已放行（这是假落地页，代表你终端本来要访问的网址）</h2><p><a href="/">回认证页</a></p>');
    }

    /* ------------------------------------------------------------ 静态文件 */
    let p = decodeURIComponent(u.pathname);
    if (p === '/' || p === '') p = '/index.html';
    const file = path.join(ROOT, path.normalize(p).replace(/^(\.\.[\/\\])+/, ''));
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end('forbidden'); }
    try {
        const s = await stat(file);
        const buf = await readFile(s.isDirectory() ? path.join(file, 'index.html') : file);
        res.writeHead(200, {
            'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
            /* 本地调试一律不缓存，改了 JS 刷新就生效（图片放宽） */
            'cache-control': /\.(png|jpe?g|gif|ico)$/i.test(file) ? 'public, max-age=300' : 'no-store'
        });
        res.end(buf);
    } catch (e) {
        console.log('404', req.method, p, '| mode=' + (req.headers['sec-fetch-mode'] || '-'), '| dest=' + (req.headers['sec-fetch-dest'] || '-'), '| ct=' + (req.headers['content-type'] || '-'));
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('404 ' + p);
    }
});

server.listen(PORT, () => {
    console.log('上网认证系统 · 本地预览  http://127.0.0.1:' + PORT + '/');
    console.log('假验证接口 /__api/verify  可用账号：' + Object.keys(ACCOUNTS).map(k => k + '/' + ACCOUNTS[k]).join('  '));
    console.log('记得先在 js/portal.config.js 里把 verify.url 填成 "/__api/verify"\n');
});
