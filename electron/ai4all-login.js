const {BrowserWindow, WebContentsView, session} = require("electron");

const providers = new Map([
    ["Kakao", {title: "Kakao", origin: "https://ai4all.kakao.com", home: "/#menu/settings",
        endpoint: "/api/v1/users/me", hosts: /(^|\.)kakao\.com$/}],
    ["KT", {title: "KT EeumCube", origin: "https://eeumcube.daum.net", home: "/moai?w=ai",
        loginUrl: "https://logins.daum.net/accounts/loginform.do",
        endpoint: "/ai/moai/stream", hosts: /(^|\.)(daum\.net|kakao\.com)$/}],
    ["SKT", {title: "SKT A. all", origin: "https://all.adot.ai", home: "/modu/home",
        endpoint: "/api/v1/conversations", hosts: /(^|\.)(adot\.ai|skt-id\.co\.kr|tworld\.co\.kr|kakao\.com)$/}],
]);
const cancelUrl = "https://vyact.invalid/cancel";
const finishUrl = "https://vyact.invalid/finish";
const preferences = {sandbox: true, contextIsolation: true, nodeIntegration: false};
let active = false;

function protect(contents, hosts) {
    const allowed = url => {
        const {protocol, hostname} = new URL(url);
        return protocol === "https:" && hosts.test(hostname);
    };
    for (const event of ["will-navigate", "will-redirect"]) {
        contents.on(event, (e, url) => {
            if (!allowed(url)) e.preventDefault();
        });
    }
    contents.setWindowOpenHandler(({url}) => allowed(url)
        ? {action: "allow", overrideBrowserWindowOptions: {webPreferences: {...preferences, session: contents.session}}}
        : {action: "deny"});
    contents.on("did-create-window", child => protect(child.webContents, hosts));
}

async function readLoginValue(isolated, model, url) {
    if (model === "Kakao") {
        const response = await isolated.fetch(url, {
            credentials: "include", redirect: "error", cache: "no-store",
            headers: {Accept: "application/json"}, signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw new Error("Kakao login failed");
        const token = (await response.json())?.accessToken;
        return typeof token === "string" && !/[\r\n]/.test(token) ? token.trim() : "";
    }
    const cookies = await isolated.cookies.get({url});
    return cookies.map(c => c.name + "=" + c.value).join("; ");
}

async function login(parent, {model, hint, done}) {
    if (!providers.has(model)) throw new Error("Unsupported provider");
    const {origin, home, loginUrl, endpoint, title, hosts} = providers.get(model);
    if (active) throw new Error("Login already open");
    active = true;
    let win, page;
    try {
        // Keep the login independent of both the app and the general browser.
        const isolated = session.fromPartition("persist:ai4all-login-" + model);
        isolated.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
        isolated.setPermissionCheckHandler(() => false);
        win = new BrowserWindow({parent, modal: true, width: 980, height: 780, minWidth: 520,
            minHeight: 420, autoHideMenuBar: true, title, webPreferences: preferences});
        page = new WebContentsView({webPreferences: {...preferences, session: isolated}});
        protect(page.webContents, hosts);
        win.contentView.addChildView(page);
        const resize = () => {
            const [width, height] = win.getContentSize();
            page.setBounds({x: 0, y: 56, width, height: Math.max(0, height - 56)});
        };
        resize();
        win.on("resize", resize);
        // Only the local toolbar can confirm. The remote page has no IPC bridge.
        const escape = text => String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;");
        const bar = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
            <style>body{margin:0;background:#222;color:white;font:14px system-ui;display:flex;align-items:center;
            justify-content:space-between;padding:0 16px;height:56px;gap:12px}
            span{flex:1;max-height:48px;overflow:auto}
            a{background:#c87959;color:white;text-decoration:none;border-radius:8px;padding:8px 16px;white-space:nowrap}
            .close{background:transparent;font-size:24px;line-height:24px;padding:6px 10px}
            .close:hover{background:#444}</style>
            <span>${escape(hint)}</span><a href="${finishUrl}">${escape(done)}</a>
            <a class="close" href="${cancelUrl}" aria-label="Close (Esc)" title="Esc">×</a>`;
        return await new Promise((resolve, reject) => {
            const cancel = () => resolve(null);
            win.once("closed", cancel);
            for (const contents of [win.webContents, page.webContents]) {
                contents.on("before-input-event", (event, input) => {
                    if (input.type === "keyDown" && input.key === "Escape" && !input.isComposing) {
                        event.preventDefault();
                        cancel();
                    }
                });
            }
            win.webContents.on("will-navigate", (event, url) => {
                event.preventDefault();
                if (url === cancelUrl) return cancel();
                if (url !== finishUrl || page.webContents.isLoadingMainFrame() ||
                    !page.webContents.getURL().startsWith(origin + "/")) return;
                readLoginValue(isolated, model, origin + endpoint).then(value => {
                    if (value) resolve(value);
                    else reject(new Error("No session"));
                }, reject);
            });
            win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(bar)).catch(reject);
            const start = new URL(loginUrl ?? home, origin);
            if (loginUrl) start.searchParams.set("url", origin + home);
            page.webContents.loadURL(start.href).catch(error => {
                if (error.code !== "ERR_ABORTED") reject(error);
            });
        });
    } finally {
        active = false;
        if (page && !page.webContents.isDestroyed()) page.webContents.close();
        if (win && !win.isDestroyed()) win.destroy();
    }
}

module.exports = login;
