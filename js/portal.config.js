/* =========================================================================
 * portal.config.js —— 只有 1 个必填项：verify.url
 *   界面上的"登录"按钮 → 这条请求发到你指定的主机，后端确认后就放行；其它都不用管。
 * ========================================================================= */
window.PORTAL = {
    config: {
        verify: {
            /* ★ 你的验证/放行接口。必须 https（页面在 pages.dev 上，http 会被浏览器拦）。
               同源相对路径也行，例如 '/verify'。 */
            /* ★ 你的验证/放行接口，例如 'https://auth.company.net/wifi/verify'
               必须是 https —— 页面在 pages.dev 上，http 接口会被浏览器按混合内容拦掉。
               留空时：本机预览自动用 dev/preview.mjs 的 /__api/verify，线上则报“未配置”。 */
            url: '',

            /* 界面发出的哪个请求算“验证”（原版登录接口路径），以及放行的 opr 白名单。
               只做密码认证就保持 ops:['pwdLogin']；要开短信认证加 'smsLogin'。 */
            match: ['login.php'],
            ops: ['pwdLogin'],

            method: 'POST',
            body: 'form',          /* form | json | query  （json 会让后端多处理一次 CORS 预检） */
            password: 'plain',     /* plain = 传明文口令(靠 HTTPS)；rc4 = 沿用原版混淆，后端用 auth_tag 还原 */
            grantSeconds: 0,       /* >0 就把期望的放行时长一起发给后端 */
            timeoutMs: 15000,
            withCredentials: false /* true = 允许携带你那个域的 cookie（后端需回具体 Origin + Allow-Credentials） */
        },

        /* 发给后端的字段名，按你后端的习惯改这里就行 */
        fields: {
            user: 'userName',
            pass: 'password',
            key: 'auth_tag',       /* 仅 password:'rc4' 时带上 */
            mode: 'mode',          /* pwd / sms */
            ip: 'client_ip',
            mac: 'client_mac',
            url: 'origin_url',     /* 终端原本要访问的地址 */
            remember: 'remember'
        },

        /* 你的接口怎么算放行、怎么取提示、成功后跳哪 */
        reply: {
            ok: ['ok', 'success'],                 /* 任一字段为真 = 放行 */
            msg: ['msg', 'message', 'error'],      /* 失败提示 */
            redirect: ['redirect', 'location'],     /* 成功后跳转；没有就用 ?url= 参数 */
            after: 'auto',         /* auto=跳原始网址 / stay=留在本页 / none=什么都不做 */
            fallbackRedirect: ''   /* 写死一个落地页时用 */
        },

        /* 终端身份来源：透明代理 302 到本页时挂在 URL 上，例如
           https://xxx.pages.dev/?ip=192.168.1.66&mac=a4-b1-c2-33-44-55&url=http://neverssl.com/ */
        client: { ipParam: 'ip', macParam: 'mac', urlParam: 'url', macStyle: 'dash', ip: '', mac: '' },

        tabs: 'pwd',              /* URL 没带 tabs 时，只显示密码认证 */
        ui: { hideUnusedLinks: true, unsupported: '该认证方式未开放' },
        stub: {},                 /* 需要额外放行给后端的接口写这里，默认全部本地存根 */
        debug: /[?&]portaldebug=1/.test(location.search)
    }
};
