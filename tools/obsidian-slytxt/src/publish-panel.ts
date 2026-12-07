import { App, Modal } from "obsidian";
import type { PanelValues } from "./lib/note-properties";
import { PUBLISH_CATEGORIES, type PublishCategory } from "./lib/slug";

export type PublishPanelOptions = {

  bodyImages: string[];

  previewCover: (source: string) => string;

  uploadCover: () => Promise<string>;

  submit: (values: PanelValues) => void;
};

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

    const tags = this.field("タグ", "tags");
    this.tagsEl = tags.wrap.createDiv({ cls: "slytxt-panel__tags" });
    this.tagInputEl = tags.wrap.createEl("input", {
      type: "text",
      cls: "slytxt-panel__tag-input",
      attr: { id: "slytxt-field-tags" }
    });
    this.tagInputEl.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      this.flushTagInput();
    });

    this.tagInputEl.addEventListener("blur", () => this.flushTagInput());

    const actions = contentEl.createDiv({ cls: "modal-button-container slytxt-panel__actions" });
    const cancel = actions.createEl("button", { text: "キャンセル" });
    cancel.type = "button";
    cancel.addEventListener("click", () => this.close());
    const publish = actions.createEl("button", { text: "公開", cls: "mod-cta" });
    publish.type = "button";
    publish.addEventListener("click", () => {

      this.flushTagInput();
      this.options.submit({ ...this.values, tags: [...this.values.tags] });
      this.close();
    });

    this.renderCover();
    this.renderTags();
  }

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

  private flushTagInput(): void {
    const raw = this.tagInputEl.value;
    if (!raw.trim()) return;
    this.addTag(raw);
    this.tagInputEl.value = "";
  }

  private addTag(raw: string): void {
    let added = false;
    for (const part of raw.split(/[,、]/)) {
      const tag = part.trim().replace(/^#/, "");
      if (!tag || this.values.tags.includes(tag) || this.values.tags.length >= 10) continue;
      this.values.tags.push(tag);
      added = true;
    }
    if (added) this.renderTags();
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
