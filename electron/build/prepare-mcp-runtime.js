const {execFileSync} = require("node:child_process");
const {createHash} = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const NODE_VERSION = fs.readFileSync(path.resolve(__dirname, "..", "..", ".nvmrc"), "utf8").trim();
const UV_VERSION = "0.13.14";
const targets = {
    darwin: {arch: "arm64", node: "darwin-arm64", uv: "aarch64-apple-darwin"},
    win32: {arch: "x64", node: "win-x64", uv: "x86_64-pc-windows-msvc"},
    linux: {arch: "x64", node: "linux-x64", uv: "x86_64-unknown-linux-gnu"},
};

function download(url, destination) {
    execFileSync(process.platform === "win32" ? "curl.exe" : "curl", [
        "--fail", "--silent", "--show-error", "--location", "--retry", "3",
        "--connect-timeout", "30", "--max-time", "300", "--output", destination, url,
    ], {stdio: "inherit"});
}

function extractVerified(directory, url, filename, checksumUrl) {
    const checksumPath = path.join(directory, filename + ".sha256");
    const archivePath = path.join(directory, filename);
    download(checksumUrl, checksumPath);
    const checksum = fs.readFileSync(checksumPath, "utf8").trim().split(/\r?\n/)
        .map(line => line.trim().split(/\s+/))
        .find(fields => fields.length === 1 || fields[1]?.replace(/^\*/, "") === filename)?.[0];
    if (!/^[a-f0-9]{64}$/i.test(checksum || "")) {
        throw new Error(`Missing SHA-256 for ${filename}`);
    }
    download(url, archivePath);
    if (createHash("sha256").update(fs.readFileSync(archivePath)).digest("hex") !== checksum.toLowerCase()) {
        throw new Error(`SHA-256 mismatch for ${filename}`);
    }
    const extracted = fs.mkdtempSync(path.join(directory, "extract-"));
    if (filename.endsWith(".zip") && process.platform !== "win32") {
        execFileSync("unzip", ["-q", archivePath, "-d", extracted]);
    } else {
        execFileSync("tar", ["-xf", archivePath, "-C", extracted]);
    }
    return extracted;
}

function prepareRuntime(platform, output) {
    const target = targets[platform];
    if (!target) throw new Error(`Unsupported MCP runtime platform: ${platform}`);
    const windows = platform === "win32";
    const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "vyact-mcp-runtime-"));
    try {
        const nodeBase = `https://nodejs.org/dist/v${NODE_VERSION}`;
        const nodeRoot = `node-v${NODE_VERSION}-${target.node}`;
        const nodeArchive = nodeRoot + (windows ? ".zip" : ".tar.gz");
        const node = path.join(extractVerified(
            temporary, `${nodeBase}/${nodeArchive}`, nodeArchive, `${nodeBase}/SHASUMS256.txt`,
        ), nodeRoot);

        const uvBase = `https://github.com/astral-sh/uv/releases/download/${UV_VERSION}`;
        const uvRoot = `uv-${target.uv}`;
        const uvArchive = uvRoot + (windows ? ".zip" : ".tar.gz");
        const uv = extractVerified(temporary, `${uvBase}/${uvArchive}`, uvArchive, `${uvBase}/${uvArchive}.sha256`);

        fs.rmSync(output, {force: true, recursive: true});
        const nodeFiles = windows
            ? ["node.exe", "npm", "npm.cmd", "npx", "npx.cmd", "node_modules/npm", "LICENSE"]
            : ["bin/node", "bin/npm", "bin/npx", "lib/node_modules/npm", "LICENSE"];
        for (const file of nodeFiles) {
            fs.cpSync(path.join(node, file), path.join(output, "node", file), {
                recursive: true, verbatimSymlinks: true,
            });
        }
        const uvDir = fs.existsSync(path.join(uv, uvRoot)) ? path.join(uv, uvRoot) : uv;
        for (const command of ["uv", "uvx"]) {
            const executable = command + (windows ? ".exe" : "");
            fs.cpSync(path.join(uvDir, executable), path.join(output, "uv", executable));
        }
        for (const license of ["LICENSE-APACHE", "LICENSE-MIT"]) {
            download(`https://raw.githubusercontent.com/astral-sh/uv/${UV_VERSION}/${license}`,
                path.join(output, "uv", license));
        }
    } finally {
        fs.rmSync(temporary, {force: true, recursive: true});
    }
}

module.exports = function beforePack({electronPlatformName, arch, packager}) {
    const {Arch} = require("builder-util");
    const target = targets[electronPlatformName];
    if (!target || Arch[arch] !== target.arch) {
        throw new Error(`Unsupported MCP runtime target: ${electronPlatformName}-${Arch[arch]}`);
    }
    prepareRuntime(electronPlatformName, path.join(packager.projectDir, "mcp-runtime"));
};

if (require.main === module) {
    prepareRuntime(process.argv[2], process.argv[3]);
}
