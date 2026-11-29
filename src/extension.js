"use strict";

const fs = require("fs");
const path = require("path");
const vscode = require("vscode");

const { getImageInfo, isImagePath } = require("./imageInfo");
const { ImageInfoCache } = require("./infoCache");
const { localize } = require("./l10n");
const { renderImageInfo, renderMessage } = require("./panel");

const VIEW_ID = "imageInfo.view";

function activate(context) {
  const controller = new ImageInfoController();
  context.subscriptions.push(controller);
  controller.start();
}

class ImageInfoController {
  constructor() {
    this.cache = new ImageInfoCache();
    this.disposed = false;
    this.loadingTimer = undefined;
    this.provider = new ImageInfoViewProvider(() => {
      void this.refresh();
    });
    this.queued = false;
    this.request = 0;
    this.retryTimer = undefined;
    this.subscriptions = [];
    this.uri = undefined;
    this.uriKey = undefined;
    this.watchTimer = undefined;
    this.watcher = undefined;
  }

  start() {
    this.subscriptions.push(
      vscode.window.registerWebviewViewProvider(VIEW_ID, this.provider),
      vscode.window.tabGroups.onDidChangeTabs(() => {
        this.queueEditorsChanged();
      }),
      vscode.window.tabGroups.onDidChangeTabGroups(() => {
        this.queueEditorsChanged();
      }),
      vscode.window.onDidChangeActiveTextEditor(() => {
        this.queueEditorsChanged();
      }),
      vscode.workspace.onDidSaveTextDocument((document) => {
        if (this.uri && document.uri.toString() === this.uri.toString()) {
          void this.refresh();
        }
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration("imageInfo.autoShow")) {
          this.queueEditorsChanged();
        }
        if (event.affectsConfiguration("imageInfo.showUncompressedSize")) {
          void this.refresh();
        }
      }),
      vscode.commands.registerCommand("imageInfo.show", () => this.show()),
    );
    return this.onEditorsChanged();
  }

  dispose() {
    this.disposed = true;
    this.cache.clear();
    clearTimeout(this.loadingTimer);
    clearTimeout(this.retryTimer);
    clearTimeout(this.watchTimer);
    this.watcher?.dispose();
    for (const subscription of this.subscriptions) {
      subscription.dispose();
    }
  }

  queueEditorsChanged() {
    if (this.disposed || this.queued) {
      return;
    }
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      if (!this.disposed) {
        void this.onEditorsChanged();
      }
    });
  }

  async show() {
    await revealView();
    await this.refresh({ force: true });
  }

  async onEditorsChanged() {
    const uri = activeImageUri();
    const next = uri?.toString();
    const changed = next !== this.uriKey;
    this.uri = uri;
    this.uriKey = next;
    if (changed) {
      this.watch(uri);
    }
    const shouldReveal = Boolean(next && changed && autoShow());
    if (shouldReveal) {
      await revealView();
      this.scheduleRevealRetry();
    }
    await this.refresh();
  }

  scheduleRevealRetry() {
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      if (!this.disposed && this.uri && autoShow() && !this.provider.view) {
        void revealView();
      }
    }, 300);
  }

  async refresh(options = {}) {
    this.request += 1;
    const { request } = this;
    clearTimeout(this.loadingTimer);
    const { uri } = this;
    if (!uri) {
      this.provider.setHtml(
        renderMessage(localize("Open an image to see information about it.")),
      );
      return;
    }
    if (!options.force && !this.provider.view && !autoShow()) {
      return;
    }

    this.loadingTimer = setTimeout(() => {
      if (request === this.request) {
        this.provider.setHtml(renderMessage(localize("Reading image info…")));
      }
    }, 100);

    try {
      const info = await this.readInfo(uri, options.force);
      if (request !== this.request) {
        return;
      }
      clearTimeout(this.loadingTimer);
      const location = vscode.workspace.asRelativePath(uri, false);
      const previewSrc = info.svgText
        ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(info.svgText)}`
        : null;
      this.provider.setHtml(
        renderImageInfo(info, location, {
          previewSrc,
          showUncompressedSize: showUncompressedSize(),
        }),
      );
    } catch (error) {
      if (request !== this.request) {
        return;
      }
      clearTimeout(this.loadingTimer);
      this.provider.setHtml(renderMessage(readErrorMessage(error)));
    }
  }

  /*
   * Tab events fire often, for example when any editor becomes dirty, and
   * people switch back and forth between image tabs, so recent results are
   * reused until the file's size or timestamps change.
   */
  async readInfo(uri, force) {
    const stats = await fs.promises.stat(uri.fsPath);
    const key = uri.toString();
    const cached = force ? undefined : this.cache.get(key, stats);
    if (cached) {
      // Other programs can read the file without invalidating the cached info.
      return { ...cached, lastRead: stats.atime };
    }
    const info = await getImageInfo(uri.fsPath, stats);
    this.cache.set(key, stats, info);
    return info;
  }

  watch(uri) {
    clearTimeout(this.watchTimer);
    this.watcher?.dispose();
    this.watcher = undefined;
    if (!uri) {
      return;
    }
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(
        vscode.Uri.file(path.dirname(uri.fsPath)),
        globEscape(path.basename(uri.fsPath)),
      ),
    );
    const onChange = () => {
      clearTimeout(this.watchTimer);
      this.watchTimer = setTimeout(() => {
        void this.refresh();
      }, 100);
    };
    watcher.onDidChange(onChange);
    watcher.onDidCreate(onChange);
    watcher.onDidDelete(onChange);
    this.watcher = watcher;
  }
}

function autoShow() {
  return (
    vscode.workspace.getConfiguration("imageInfo").get("autoShow") !== false
  );
}

function showUncompressedSize() {
  return (
    vscode.workspace
      .getConfiguration("imageInfo")
      .get("showUncompressedSize") === true
  );
}

class ImageInfoViewProvider {
  constructor(onVisible) {
    this.html = renderMessage(
      localize("Open an image to see information about it."),
    );
    this.onVisible = onVisible;
    this.view = undefined;
  }

  resolveWebviewView(webviewView) {
    this.view = webviewView;
    webviewView.webview.options = { enableScripts: false };
    webviewView.webview.html = this.html;
    webviewView.onDidDispose(() => {
      this.view = undefined;
    });
    webviewView.onDidChangeVisibility(() => {
      if (webviewView.visible) {
        this.onVisible();
      }
    });
    this.onVisible();
  }

  setHtml(html) {
    // Assigning the same HTML still reloads the webview, which flickers.
    if (html === this.html) {
      return;
    }
    this.html = html;
    if (this.view) {
      this.view.webview.html = html;
    }
  }
}

async function revealView() {
  try {
    await vscode.commands.executeCommand(`${VIEW_ID}.open`, {
      preserveFocus: true,
    });
  } catch {
    try {
      await vscode.commands.executeCommand(`${VIEW_ID}.focus`, {
        preserveFocus: true,
      });
    } catch {
      // The view commands are unavailable while VS Code is still starting.
    }
  }
}

function activeImageUri() {
  const tabUri = uriFromTab(vscode.window.tabGroups.activeTabGroup.activeTab);
  if (isImageUri(tabUri)) {
    return tabUri;
  }
  const editorUri = vscode.window.activeTextEditor?.document.uri;
  if (isImageUri(editorUri)) {
    return editorUri;
  }
  return undefined;
}

function uriFromTab(tab) {
  const input = tab?.input;
  if (!input || typeof input !== "object" || !("uri" in input)) {
    return undefined;
  }
  return input.uri instanceof vscode.Uri ? input.uri : undefined;
}

function isImageUri(uri) {
  return uri?.scheme === "file" && isImagePath(uri.fsPath);
}

function readErrorMessage(error) {
  const code = error && typeof error === "object" ? error.code : undefined;
  if (code === "ENOENT" || code === "ENOTDIR") {
    return localize("The file could not be found.");
  }
  if (code === "EACCES" || code === "EPERM") {
    return localize("The file could not be read.");
  }
  if (code === "ENOTFILE") {
    return localize("Image info is only available for files.");
  }
  return localize("The image could not be read.");
}

function globEscape(value) {
  return value.replaceAll(/[\\*?[\]{}]/gu, "\\$&");
}

module.exports = {
  activate,
};
