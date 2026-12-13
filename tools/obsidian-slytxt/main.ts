import { MarkdownView, Notice, Plugin, TFile, requestUrl, type Editor } from "obsidian";
import { EmbedModal } from "./src/embed-modal";
import { PublishResultModal } from "./src/publish-result-modal";
import { PublishPanel } from "./src/publish-panel";
import { publishNote, readPublishOutcome, type GitHubRequest, type GitHubResponse, type PublishOutcome } from "./src/lib/github";
import { classifyEmbedUrl, embedInsertion, embedLabel } from "./src/lib/embed";
import { MAX_COVER_BYTES, MediaError, uploadCover, type MediaRequest } from "./src/lib/media";
import { extractExtras, splitFrontmatter } from "./src/lib/frontmatter";
import { panelValues, type PanelValues } from "./src/lib/note-properties";
import { bodyImageSources, firstImageSource, preparePublish } from "./src/lib/publish-plan";
import { PublishError } from "./src/lib/github";
import { todayInTokyo } from "./src/lib/slug";
import { shareTarget } from "./src/lib/share";
import { DEFAULT_SETTINGS, SlytxtSettingTab, type SlytxtSettings } from "./src/settings";

export default class SlytxtPublishPlugin extends Plugin {
  settings: SlytxtSettings = DEFAULT_SETTINGS;

  async onload(): Promise<void> {
    await this.loadSettings();
    this.addSettingTab(new SlytxtSettingTab(this.app, this));

    this.addCommand({
      id: "publish-pull-request",
      name: "PR を作る（公開）",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "md") return false;
        if (!checking) void this.openPublishPanel(file);
        return true;
      }
    });

    this.addCommand({
      id: "upload-cover",
      name: "カバー画像をアップロード",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "md") return false;
        if (!checking) {
          void this.uploadCoverFor(file).catch((error: unknown) => {
            new Notice(error instanceof Error ? error.message : String(error), 12000);
          });
        }
        return true;
      }
    });

    this.addCommand({
      id: "insert-embed",
      name: "埋め込み URL を挿入",
      editorCallback: (editor) => {
        this.openEmbedModal(editor);
      }
    });
    this.addCommand({
      id: "insert-image",
      name: "画像をアップロードして挿入",
      editorCallback: (editor) => {
        void this.insertUploadedImage(editor);
      }
    });

    this.addRibbonIcon("send", "PR を作る（公開）", () => {
      const file = this.app.workspace.getActiveFile();
      if (!file || file.extension !== "md") {
        new Notice("Markdown ファイルを開いてから押してください。");
        return;
      }
      void this.openPublishPanel(file);
    });

    this.addRibbonIcon("image", "画像をアップロードして挿入", () => {
      const view = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (!view) {
        new Notice("ノートを開いてから押してください。");
        return;
      }
      void this.insertUploadedImage(view.editor);
    });


    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor) => {
        menu.addItem((item) => {
          item
            .setTitle("画像をアップロードして挿入")
            .setIcon("image")
            .onClick(() => {
              void this.insertUploadedImage(editor);
            });
        });
        menu.addItem((item) => {
          item
            .setTitle("埋め込み URL を挿入")
            .setIcon("link")
            .onClick(() => {
              this.openEmbedModal(editor);
            });
        });
      })
    );

    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (!(file instanceof TFile) || file.extension !== "md") return;
        menu.addItem((item) => {
          item
            .setTitle("PR を作る（公開）")
            .setIcon("send")
            .onClick(() => {
              void this.openPublishPanel(file);
            });
        });
      })
    );
  }

  async loadSettings(): Promise<void> {
    const stored = (await this.loadData()) as Partial<SlytxtSettings> | null;
    this.settings = { ...DEFAULT_SETTINGS, ...(stored ?? {}) };
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  private async openPublishPanel(file: TFile): Promise<void> {
    if (!this.settings.token) {
      new Notice("設定で GitHub トークンを登録してください。");
      return;
    }
    const raw = await this.app.vault.read(file);
    const { body } = splitFrontmatter(raw);
    const cache = this.app.metadataCache.getFileCache(file);
    const initial = panelValues({
      frontmatter: cache?.frontmatter ?? null,
      body,
      inlineTags: (cache?.tags ?? []).map((tag) => tag.tag.replace(/^#/, "")),
      defaultCategory: this.settings.defaultCategory
    });
    new PublishPanel(this.app, initial, {
      bodyImages: bodyImageSources(body),
      previewCover: (source) => this.coverPreviewUrl(file, source),
      uploadCover: () => this.pickAndUploadCoverForPanel(),
      submit: (values) => {
        void this.publish(file, values);
      }
    }).open();
  }

  private resolveVaultImage(file: TFile, source: string): TFile | null {
    const direct = this.app.metadataCache.getFirstLinkpathDest(source, file.path);
    if (direct) return direct;
    try {
      const decoded = decodeURIComponent(source);
      if (decoded !== source) {
        return this.app.metadataCache.getFirstLinkpathDest(decoded, file.path);
      }
    } catch {
    }
    return null;
  }

  private coverPreviewUrl(file: TFile, source: string): string {
    if (/^https?:\/\//.test(source)) return source;
    const target = this.resolveVaultImage(file, source);
    return target ? this.app.vault.getResourcePath(target) : "";
  }

  private async pickAndUploadCoverForPanel(): Promise<string> {
    try {
      return await this.pickAndUploadCover();
    } catch (error) {
      new Notice(error instanceof Error ? error.message : String(error), 12000);
      return "";
    }
  }

  private async insertUploadedImage(editor: Editor): Promise<void> {
    try {
      if (!this.settings.uploadToken) {
        throw new MediaError("設定でアップロード用トークンを登録してください。");
      }
      const picked = await pickImageFile();
      if (!picked) return;
      new Notice("画像をアップロードしています…");
      const url = await uploadCover(
        this.mediaRequest(),
        this.settings.uploadToken,
        picked.bytes,
        picked.mime,
        crypto.randomUUID()
      );
      editor.replaceSelection(`![](${url})`);
      new Notice("画像を挿入しました。");
    } catch (error) {
      new Notice(error instanceof Error ? error.message : String(error), 12000);
    }
  }

  private openEmbedModal(editor: Editor): void {
    new EmbedModal(this.app, (url) => {
      const info = classifyEmbedUrl(url);
      if (!info) {
        new Notice("URL として読めませんでした。");
        return;
      }
      editor.replaceSelection(embedInsertion(info.url));
      new Notice(`${embedLabel(info)}として挿入しました。`);
    }).open();
  }

  private async pickAndUploadCover(): Promise<string> {
    if (!this.settings.uploadToken) {
      throw new MediaError("設定でアップロード用トークンを登録してください。");
    }
    const picked = await pickImageFile();
    if (!picked) throw new MediaError("画像が選ばれませんでした。");
    new Notice("カバー画像をアップロードしています…");
    return uploadCover(
      this.mediaRequest(),
      this.settings.uploadToken,
      picked.bytes,
      picked.mime,
      crypto.randomUUID()
    );
  }

  private async uploadCoverFor(file: TFile): Promise<string> {
    const url = await this.pickAndUploadCover();
    await this.app.fileManager.processFrontMatter(file, (front) => {
      front.cover = url;
    });
    new Notice(`カバーを設定しました: ${url}`, 8000);
    return url;
  }

  private async resolveAutoCover(file: TFile, bodyText: string): Promise<string> {
    const source = firstImageSource(bodyText);
    return source ? this.resolveCoverSource(file, source, false) : "";
  }

  private async resolveCoverSource(file: TFile, source: string, notifyOnFailure: boolean): Promise<string> {
    if (!source) return "";
    if (/^https?:\/\//.test(source)) return source;
    if (!this.settings.uploadToken) {
      if (notifyOnFailure) {
        new Notice("カバー画像のアップロードにはアップロード用トークンが必要です。カバーなしで公開します。", 10000);
      }
      return "";
    }
    try {
      const target = this.resolveVaultImage(file, source);
      if (!target) {
        if (notifyOnFailure) new Notice("指定したカバー画像が見つからないためカバーなしで公開します。", 10000);
        return "";
      }
      const ext = target.extension.toLowerCase();
      const mime = Object.hasOwn(MIME_BY_EXTENSION, ext) ? MIME_BY_EXTENSION[ext] : undefined;
      if (!mime) {
        if (notifyOnFailure) new Notice("未対応の画像形式のためカバーなしで公開します。", 10000);
        return "";
      }
      const bytes = await this.app.vault.readBinary(target);
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_COVER_BYTES) {
        if (notifyOnFailure) new Notice("カバー画像のサイズが範囲外のためカバーなしで公開します。", 10000);
        return "";
      }
      return await uploadCover(
        this.mediaRequest(),
        this.settings.uploadToken,
        bytes,
        mime,
        crypto.randomUUID()
      );
    } catch (error) {
      if (notifyOnFailure) {
        const message = error instanceof Error ? error.message : String(error);
        new Notice(`カバー画像をアップロードできませんでした（カバーなしで公開します）: ${message}`, 10000);
      }
      return "";
    }
  }

  private async publish(file: TFile, values: PanelValues): Promise<void> {
    try {
      const raw = await this.app.vault.read(file);
      const { frontmatter, body: bodyText } = splitFrontmatter(raw);
      const cover =
        values.coverMode === "set"
          ? await this.resolveCoverSource(file, values.cover, true)
          : values.coverMode === "auto"
            ? await this.resolveAutoCover(file, bodyText)
            : "";
      const cache = this.app.metadataCache.getFileCache(file);
      const payload = preparePublish(
        {
          name: file.basename,
          category: values.category,
          title: values.title,
          description: values.description,
          tags: values.tags,
          ...(cover ? { cover } : {}),
          published: cache?.frontmatter?.published != null ? String(cache.frontmatter.published) : undefined,
          updated: cache?.frontmatter?.updated != null ? String(cache.frontmatter.updated) : undefined,
          extras: extractExtras(frontmatter),
          body: bodyText
        },
        todayInTokyo()
      );

      new Notice("PR を作成しています…");
      const result = await publishNote(this.request(), this.settings, {
        category: payload.category,
        slug: payload.slug,
        title: payload.title,
        content: payload.content
      });

      try {
        await this.app.fileManager.processFrontMatter(file, (front) => {
          front.published = payload.frontmatter.published;
          if (payload.frontmatter.updated) front.updated = payload.frontmatter.updated;
        });
        if (this.settings.defaultCategory !== values.category) {
          this.settings.defaultCategory = values.category;
          await this.saveSettings();
        }
      } catch (localError) {
        const message = localError instanceof Error ? localError.message : String(localError);
        new Notice(`PR は作成されましたがローカル設定の保存に失敗しました: ${message}`, 12000);
      }

      const share = shareTarget(payload.category, payload.slug, payload.frontmatter.title);
      new PublishResultModal(this.app, {
        prNumber: result.prNumber,
        prUrl: result.prUrl,
        autoMerge: result.autoMerge,
        ...share
      }).open();
      if (result.autoMerge) this.watchPublish(result.prNumber);
    } catch (error) {
      const message =
        error instanceof PublishError || error instanceof Error
          ? error.message
          : String(error);
      new Notice(`公開に失敗しました: ${message}`, 12000);
    }
  }

  private watchPublish(prNumber: number): void {
    if (!prNumber) return;
    let tries = 0;
    const timer = this.registerInterval(
      window.setInterval(async () => {
        tries += 1;
        if (tries > 20) {
          window.clearInterval(timer);
          return;
        }
        let outcome: PublishOutcome;
        try {
          outcome = await readPublishOutcome(this.request(), this.settings, prNumber);
        } catch {
          return;
        }
        if (outcome.state === "pending") return;
        window.clearInterval(timer);
        if (outcome.state === "failed") {
          new Notice(`公開できませんでした: ${outcome.reason}`, 15000);
        }
      }, 30_000)
    );
  }

  private request(): GitHubRequest {
    return async ({ url, method, headers, body }): Promise<GitHubResponse> => {
      const response = await requestUrl({
        url,
        method,
        headers,
        ...(body === undefined ? {} : { body }),
        throw: false
      });
      let json: unknown = null;
      try {
        json = response.json;
      } catch {
        json = null;
      }
      return { status: response.status, json, text: response.text };
    };
  }

  private mediaRequest(): MediaRequest {
    return async ({ url, method, headers, body }) => {
      const response = await requestUrl({ url, method, headers, body, throw: false });
      let json: unknown = null;
      try {
        json = response.json;
      } catch {
        json = null;
      }
      return { status: response.status, json, text: response.text };
    };
  }
}

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp"
};

function mimeFromFile(file: File): string {
  if (file.type) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return (Object.hasOwn(MIME_BY_EXTENSION, ext) ? MIME_BY_EXTENSION[ext] : undefined) ?? "image/jpeg";
}

function pickImageFile(): Promise<{ bytes: ArrayBuffer; mime: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.style.position = "fixed";
    input.style.left = "-9999px";
    input.style.top = "0";
    input.setAttribute("aria-hidden", "true");
    document.body.appendChild(input);

    const done = (value: { bytes: ArrayBuffer; mime: string } | null) => {
      input.remove();
      resolve(value);
    };

    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) {
        done(null);
        return;
      }
      void file
        .arrayBuffer()
        .then((bytes) => done({ bytes, mime: mimeFromFile(file) }))
        .catch(() => done(null));
    });
    input.addEventListener("cancel", () => done(null));
    input.click();
  });
}
