const {test} = require("node:test");
const assert = require("node:assert/strict");
const {EventEmitter} = require("node:events");
const fs = require("node:fs");
const vm = require("node:vm");

function fixture() {
    let toolbar, page, html;
    class Contents extends EventEmitter {
        setWindowOpenHandler() {}
        isDestroyed() { return false; }
        close() { this.closed = true; }
        async loadURL() {}
    }
    class BrowserWindow extends EventEmitter {
        webContents = toolbar = new Contents();
        contentView = {addChildView() {}};
        getContentSize() { return [980, 780]; }
        async loadURL(url) { html = decodeURIComponent(url); }
        isDestroyed() { return false; }
        destroy() { this.webContents.close(); }
    }
    class WebContentsView {
        constructor({webPreferences}) {
            page = this.webContents = new Contents();
            page.session = webPreferences.session;
        }
        setBounds() {}
    }
    const session = {
        fromPartition: name => ({name, setPermissionRequestHandler() {}, setPermissionCheckHandler() {}}),
    };
    const context = {module: {}, require: () => ({BrowserWindow, WebContentsView, session})};
    vm.runInNewContext(fs.readFileSync(require.resolve("../ai4all-login"), "utf8"), context);
    return model => {
        const result = context.module.exports(null, {model, hint: "", done: "Done"});
        return {toolbar, page, html, result};
    };
}

for (const model of ["Kakao", "SKT", "KT"]) {
    test(model + " keeps its own persistent partition and allows cancellation before login", async () => {
        const open = fixture();
        for (const action of ["close", "page", "toolbar"]) {
            const dialog = open(model);
            assert.equal(dialog.page.session.name, "persist:ai4all-login-" + model);
            const event = {preventDefault() { this.prevented = true; }};
            if (action === "close") {
                const [, url] = dialog.html.match(/class="close" href="([^"]+)"/);
                dialog.toolbar.emit("will-navigate", event, url);
            } else {
                dialog[action].emit("before-input-event", event, {type: "keyDown", key: "Escape"});
            }
            assert.ok(event.prevented);
            assert.equal(await dialog.result, null);
            assert.ok(dialog.page.closed && dialog.toolbar.closed);
        }
    });
}
