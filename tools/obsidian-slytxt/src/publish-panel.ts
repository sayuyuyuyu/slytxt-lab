/**
 * 公開直前の入力パネル（#905）。
 *
 * ノート画面には何も出さない。公開したいときだけこのパネルを開き、実値が
 * 入った状態から本人が確認して押す。値の事前入力は panelValues が行う。
 * タグはカンマ区切りにせずチップで扱い、カテゴリは選択制にする。
 * サムネイルはラベルと文字付きの操作で示す（#917）。アイコンだけにしない。
 */
import { App, Modal } from "obsidian";
import type { PanelValues } from "./lib/note-properties";
import { PUBLISH_CATEGORIES, type PublishCategory } from "./lib/slug";

export type PublishPanelOptions = {
  /** 本文に出てくる画像の参照（出現順、重複なし）。 */
  bodyImages: string[];
  /** 参照を、パネルの中で表示できる URL にする（Vault 内ならローカルの URL）。 */
  previewCover: (source: string) => string;
  /** 端末から画像を選んでアップロードし、公開 URL を返す。失敗したら空文字。 */
  uploadCover: () => Promise<string>;
  /** 入力が確定したときに呼ぶ。 */
  submit: (values: PanelValues) => void;
};

/** 画像の参照から、選択肢に出す名前を探す。 */
function coverName(source: string): string {
  const name = source.split(/[\\/]/).pop() ?? source;
  return name || source;
}

export class PublishPanel extends Modal {
  private values: PanelValues;
  private tagInputEl!: HTMLInputElement;
  private tagsEl!: HTMLElement;
  private coverEl!: HTMLImageElement;
  private coverEmptyEl!: HTMLElement;
  private coverStateEl!: HTMLElement;
  private coverSelectEl!: HTMLSelectElement;
  private coverUploadEl!: HTMLButtonElement;

  constructor(
    app: App,
    initial: PanelValues,
    private readonly options: PublishPanelOptions
  ) {
    super(app);
    this.values = { ...initial, tags: [...initial.tags] };
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("slytxt-panel");
    contentEl.empty();
    // モーダルの見出しを入れて、右上の × と本文の位置関係をそろえる。
    this.titleEl.setText("公開");

    const title = this.field("タイトル", "title");
    const titleInput = title.wrap.createEl("input", {
      type: "text",
      cls: "slytxt-panel__title",
      attr: { id: "slytxt-field-title" }
    });
    titleInput.value = this.values.title;
    titleInput.addEventListener("input", () => (this.values.title = titleInput.value));

    const description = this.field("説明", "description");
    const descriptionInput = description.wrap.createEl("textarea", {
      cls: "slytxt-panel__description",
      attr: { id: "slytxt-field-description" }
    });
    descriptionInput.value = this.values.description;
    descriptionInput.rows = 3;
    descriptionInput.addEventListener(
      "input",
      () => (this.values.description = descriptionInput.value)
    );

    // カテゴリは選択制（自由入力にしない）。
    const categoryField = this.field("カテゴリ", "category");
    const category = categoryField.wrap.createEl("select", {
      cls: "dropdown",
      attr: { id: "slytxt-field-category" }
    });
    for (const value of PUBLISH_CATEGORIES) {
      const option = category.createEl("option", { text: value });
      option.value = value;
      if (value === this.values.category) option.selected = true;
    }
    category.addEventListener("change", () => {
      this.values.category = category.value as PublishCategory;
    });

    // サムネイル: 項目名、いまの状態、プレビュー、選ぶ操作（#917）。
    const cover = this.field("サムネイル", "cover");
    this.coverStateEl = cover.head.createSpan({ cls: "slytxt-panel__cover-state" });
    this.coverEl = cover.wrap.createEl("img", { cls: "slytxt-panel__thumb" });
    this.coverEmptyEl = cover.wrap.createDiv({
      cls: "slytxt-panel__thumb slytxt-panel__thumb--empty"
    });
    const coverControls = cover.wrap.createDiv({ cls: "slytxt-panel__cover-controls" });
    this.coverSelectEl = coverControls.createEl("select", {
      cls: "dropdown",
      attr: { id: "slytxt-field-cover", "aria-label": "サムネイル" }
    });
    this.coverSelectEl.addEventListener("change", () =>
      this.applyCoverChoice(this.coverSelectEl.value)
    );
    this.coverUploadEl = coverControls.createEl("button", { text: "画像をアップロード" });
    this.coverUploadEl.type = "button";
    this.coverUploadEl.addEventListener("click", async () => {
      this.coverUploadEl.disabled = true;
      try {
        const url = await this.options.uploadCover();
        if (url) {
          this.values.cover = url;
          this.values.coverMode = "set";
          this.renderCover();
        }
      } finally {
        this.coverUploadEl.disabled = false;
      }
    });

    // タグ: 項目名 + チップ + 入力（Enter か入力欄を離れたら確定）。
    const tags = this.field("タグ", "tags");
    this.tagsEl = tags.wrap.createDiv({ cls: "slytxt-panel__tags" });
    this.tagInputEl = tags.wrap.createEl("input", {
      type: "text",
      cls: "slytxt-panel__tag-input",
      attr: { id: "slytxt-field-tags" }
    });
    this.tagInputEl.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      this.flushTagInput();
    });
    // iPhone では Enter での確定が分かりにくい。入力欄を離れた時点でも確定する。
    this.tagInputEl.addEventListener("blur", () => this.flushTagInput());

    // 操作は最後に置き、スクロールしても見えるよう下端に貼り付ける。
    const actions = contentEl.createDiv({ cls: "modal-button-container slytxt-panel__actions" });
    const cancel = actions.createEl("button", { text: "キャンセル" });
    cancel.type = "button";
    cancel.addEventListener("click", () => this.close());
    const publish = actions.createEl("button", { text: "公開", cls: "mod-cta" });
    publish.type = "button";
    publish.addEventListener("click", () => {
      // Enter を押していない入力も、公開する前にタグとして取り込む。
      this.flushTagInput();
      this.options.submit({ ...this.values, tags: [...this.values.tags] });
      this.close();
    });

    this.renderCover();
    this.renderTags();
  }

  /** 項目名を付けた入力欄の入れ物。項目名は本人の指示（2026-12-02）で表示する。 */
  private field(label: string, id: string): { wrap: HTMLElement; head: HTMLElement } {
    const wrap = this.contentEl.createDiv({ cls: "slytxt-panel__field" });
    const head = wrap.createDiv({ cls: "slytxt-panel__field-head" });
    const name = head.createEl("label", { cls: "slytxt-panel__label", text: label });
    name.setAttr("for", `slytxt-field-${id}`);
    return { wrap, head };
  }

  onClose(): void {
    this.contentEl.empty();
  }

  /** 入力欄に残っているタグを取り込んで空にする。 */
  private flushTagInput(): void {
    const raw = this.tagInputEl.value;
    if (!raw.trim()) return;
    this.addTag(raw);
    this.tagInputEl.value = "";
  }

  private addTag(raw: string): void {
    const tag = raw.trim().replace(/^#/, "");
    if (!tag || this.values.tags.includes(tag) || this.values.tags.length >= 10) return;
    this.values.tags.push(tag);
    this.renderTags();
  }

  private renderTags(): void {
    this.tagsEl.empty();
    for (const tag of this.values.tags) {
      const chip = this.tagsEl.createSpan({ cls: "slytxt-panel__tag", text: `#${tag}` });
      const remove = chip.createSpan({ cls: "slytxt-panel__tag-remove", text: "×" });
      remove.addEventListener("click", () => {
        this.values.tags = this.values.tags.filter((item) => item !== tag);
        this.renderTags();
      });
    }
  }

  private renderCover(): void {
    const source = this.coverSource();
    const preview = source
      ? /^https?:\/\//.test(source)
        ? source
        : this.options.previewCover(source)
      : "";
    this.coverEl.toggleAttribute("hidden", !preview);
    this.coverEmptyEl.toggleAttribute("hidden", Boolean(preview));
    if (preview) this.coverEl.src = preview;
    this.coverStateEl.setText(this.coverStateText(source));
    this.renderCoverSelect();
  }

  /** いま選んでいる画像の参照。無ければ空文字。 */
  private coverSource(): string {
    if (this.values.coverMode === "set") return this.values.cover;
    if (this.values.coverMode === "auto") return this.options.bodyImages[0] ?? "";
    return "";
  }

  private coverStateText(source: string): string {
    if (this.values.coverMode === "none") return "なし（サムネイルを付けない）";
    if (this.values.coverMode === "auto") return "本文の先頭の画像";
    return source ? coverName(source) : "なし（サムネイルを付けない）";
  }

  /** 選択肢は「本文の先頭の画像」「なし」「本文の画像」の順に並べ直す。 */
  private renderCoverSelect(): void {
    const select = this.coverSelectEl;
    select.empty();
    const add = (value: string, text: string): HTMLOptionElement => {
      const option = select.createEl("option", { text });
      option.value = value;
      return option;
    };
    add("auto", "本文の先頭の画像");
    add("none", "なし");
    this.options.bodyImages.forEach((source, index) => {
      add(`body:${index}`, `${index + 1}. ${coverName(source)}`);
    });
    const uploaded = this.values.coverMode === "set" && !this.options.bodyImages.includes(this.values.cover);
    if (uploaded) add("uploaded", "アップロードした画像");
    select.value = this.coverChoiceValue(uploaded);
  }

  private coverChoiceValue(uploaded: boolean): string {
    if (this.values.coverMode === "auto") return "auto";
    if (this.values.coverMode === "none") return "none";
    if (uploaded) return "uploaded";
    const index = this.options.bodyImages.indexOf(this.values.cover);
    return index === -1 ? "auto" : `body:${index}`;
  }

  /** 選択肢の値から、カバーの決め方を入れ替える。 */
  private applyCoverChoice(value: string): void {
    if (value === "auto") {
      this.values.coverMode = "auto";
      this.values.cover = "";
    } else if (value === "none") {
      this.values.coverMode = "none";
      this.values.cover = "";
    } else if (value.startsWith("body:")) {
      const source = this.options.bodyImages[Number(value.slice("body:".length))];
      if (!source) return;
      this.values.coverMode = "set";
      this.values.cover = source;
    } else {
      return;
    }
    this.renderCover();
  }
}
