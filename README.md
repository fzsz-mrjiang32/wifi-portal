# 上网认证系统 · Pages 版（只做密码认证）

界面、样式、脚本全部沿用你导出的原版文件，**没有改一个像素**；只把"点登录时发出的那个请求"改到你指定的主机。
后端确认账号后按终端 MAC 放行，页面按原版逻辑跳回终端本来要访问的网址。

```
终端连 Wi-Fi → 你的透明代理 302 到 https://xxx.pages.dev/?ip=..&mac=..&url=..
              → 门户页（原版界面）POST 你的 verify.url （带 ip / mac / 原始网址）
              → 你的后端校验 → 写放行表（按 MAC）→ 返回 {ok:true}
              → 前端跳回 url，代理此时已放行
```

## 只有 1 个必填项

`js/portal.config.js`：

```js
verify: {
    url: 'https://auth.你的域名/wifi/verify'   // ← 就这一行。必须 https
}
```

其余都是可选的对应关系（字段名、返回字段、成功后怎么跳）：

| 配置 | 作用 | 默认 |
| --- | --- | --- |
| `verify.url` | 你的放行接口；可跨域，也可写同源 `/verify` | 必填 |
| `verify.body` | `form`(默认，不触发预检) / `json` / `query` | form |
| `verify.password` | `plain`=传明文口令（靠 HTTPS）；`rc4`=沿用原版混淆、附 `auth_tag` 由你解密 | plain |
| `verify.ops` | 哪些 `opr` 允许打到你后端，其余界面一律提示"未开放"且不发请求 | `['pwdLogin']` |
| `verify.grantSeconds` | >0 时把期望放行时长一起发过去，方便后端写 TTL | 0 |
| `verify.withCredentials` | 需要带你认证域的 cookie 时开（后端须回具体 Origin + Allow-Credentials） | false |
| `fields` | 发出去的字段名，随便改成你后端的命名 | user/pass/… |
| `reply.ok` | 你的返回里哪些字段表示通过（`{ok:true}` 或 `{success:true}` 都认） | `['ok','success']` |
| `reply.msg` | 失败提示取哪个字段，界面红条原样显示 | `['msg','message','error']` |
| `reply.redirect` | 成功后跳哪儿；没有就用代理传的 `?url=`，再没有就走原版"已认证"页 | `['redirect','location']` |
| `client.*` | 终端身份的参数名（`?ip= &mac= &url=`）；也可以在这里写死 | ip/mac/url |
| `ui.hideUnusedLinks` | 收起用不到的入口（下载客户端、流量查询、忘记/修改密码、微信快捷登录） | true |
| `stub` | 需要额外改道的原版接口（默认全部本地存根） | `{}` |

## 你后端会收到什么

```
POST /wifi/verify
Content-Type: application/x-www-form-urlencoded

userName=andrew&password=P%40ssw0rd123&mode=pwd
&client_ip=192.168.1.66&client_mac=a4-b1-c2-33-44-55
&origin_url=http%3A%2F%2Fneverssl.com%2F&remember=0
```

⚠️ 放行只认 `client_mac`（或你自己校验 `client_ip`）——**别用连接的源 IP**，那是 Cloudflare 边缘。
终端身份来自你的代理：把它知道的 IP/MAC/原始网址拼到跳转 URL 上即可，参数名可改 `client.*`。

返回体（`Content-Type: application/json` 或纯文本 JSON 都行）：

```json
{ "ok": true }                                  // 放行，按 ?url= 跳回原网址
{ "ok": true, "redirect": "https://..." }       // 放行并指定落地页
{ "ok": false, "msg": "密码错误，还可试 3 次" }  // 拒绝，原样显示在输入框上方
```

## 部署

```bash
# 1) 本地先看效果（自带假接口 /__api/verify：andrew / P@ssw0rd123）
node dev/preview.mjs --verbose
open http://127.0.0.1:3000/

# 2) 上线
npx wrangler pages deploy . --project-name=wifi-portal
```

Pages 上不需要同源代理函数，因为请求直接发到你自己的 `verify.url`；但你的后端必须放 CORS：

```
Access-Control-Allow-Origin:  https://你的子域.pages.dev     ← 不能用 * （带了 credential 时）
Access-Control-Allow-Methods: POST, GET, OPTIONS
Access-Control-Allow-Headers: content-type
Access-Control-Max-Age: 600
```

（`verify.body:'form'` 是"简单请求"，正常不会发预检；只有改成 `json` 或加自定义头才需要后端处理 `OPTIONS`。）

## 原版其它接口怎么办

一律不发网络请求，由 `js/portal-login.js` 本地存根：`/httpscert/handler_checkjump`→`0`、`/passwordstrength`→`3`、
`/out.htm`(心跳)、`/terminal_info`、`/ac_portal/qcode_test.html`(扫码轮询)、`/staff_auth/*`、`/ac_portal/get_auth_url` 等。
需要真发出去就在 `stub` / `verify.ops` 里开；`PORTAL.log` 里能看到每条是被存根还是被转发。

## 调试

- URL 加 `&portaldebug=1` → 控制台打印每条改写（`[portal·auth]` / `[portal·stub]` / `[portal·error]`）。
- `PORTAL.selfTest()` → 直接打一次你的接口，返回状态与解释（CORS／https 问题会明确指出）。
- `PORTAL.payload('user','pass')` → 看将要发送的字段。
- `PORTAL.rewrite('/ac_portal/login.php')` → 看某条路径最终落到哪。

## 安全须知（公网放登录框）

1. `verify.url` 用有效证书的 HTTPS；口令要么明文走 TLS（`password:'plain'`），要么留 `rc4`。原版 RC4 只是防明文，别当加密看。
2. 后端必须做失败次数限制／账号锁定——`*.pages.dev` 是公开地址，任何人都能提交。
3. 建议加防滥用：代理在 302 时附一个短时效 `nonce`（可放进 `verify.extra`），后端校验它才放行，防别人拿别人 MAC 顶包。
4. 只开你用的认证方式：URL 不带 `tabs` 时自动只显示密码认证。

## 目录

```
docs/screenshots/            Chromium 实测截图（登录 / 密码错误 / 放行跳转 / 未开放提示）
ac_portal/default/pc.html      原版门户主文档（只改了资源路径 + 注入 2 个脚本）
ac_portal/share/**             原版 CSS / 图片（含快照缺失、按原尺寸重绘的图标）
js/portal.config.js        ★ 配置
js/portal-login.js         ★ 前端 XHR 层（约 270 行，无第三方依赖）
js/*.js                    原版脚本（jQuery、logic_new、ui-default-pc、tripledes、pcauth、qrcode…）未修改
dev/preview.mjs                本地预览 + 假放行接口（打印收到的字段，照它写后端就行）
index.html / _headers / _redirects / robots.txt
```

## 提交与部署
```bash
git init -b main && git add -A && git commit -m "上网认证系统：静态门户 + 可配置放行接口"
npx wrangler pages deploy . --project-name=wifi-portal
```

本地验证过的行为：正确口令 → 按 `?url=` 跳回原网址；错误口令 → 输入框上方显示你返回的 `msg`，不跳转；
未开放认证方式 → 提示"该认证方式未开放"，不发请求；原版其余接口 → 全部本地存根，页面 0 个 404、0 个报错。
