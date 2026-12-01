import { App, Modal } from "obsidian";
import type { ShareTarget } from "./lib/share.ts";

export type PublishResult = ShareTarget & {
  prNumber: number;
  prUrl: string;
  autoMerge: boolean;
};

/**
 * 公開の完了表示（#936）。note と同じく「公開しました」と記事 URL を主役にし、
 * PR への導線は下に小さく置く。反映待ちの説明は書かない（マージが失敗した
 * ときだけ Notice で知らせる）。
 */
export class PublishResultModal extends Modal {
  private readonly result: PublishResult;

  constructor(app: App, result: PublishResult) {
    super(app);
    this.result = result;
  }

  onOpen(): void {
    const { contentEl, result } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: "公開しました" });

    // 記事 URL を主役にする。押すとブラウザで開く。
    const url = contentEl.createEl("button", {
      cls: "slytxt-result__url",
      text: result.articleUrl
    });
    url.type = "button";
    url.addEventListener("click", () => window.open(result.articleUrl, "_blank"));

    const actions = contentEl.createDiv({ cls: "modal-button-container" });
    const share = actions.createEl("button", { text: "X に投稿", cls: "mod-cta" });
    share.type = "button";
    share.addEventListener("click", () => window.open(result.xUrl, "_blank"));
    const close = actions.createEl("button", { text: "閉じる" });
    close.type = "button";
    close.addEventListener("click", () => this.close());

    const meta = contentEl.createEl("p", { cls: "slytxt-result__meta" });
    if (result.autoMerge) {
      const pr = meta.createEl("a", { text: `PR #${result.prNumber}`, href: result.prUrl });
      pr.addEventListener("click", (event) => {
        event.preventDefault();
        window.open(result.prUrl, "_blank");
      });
    } else {
      meta.setText(`PR #${result.prNumber} は GitHub でマージしてください。`);
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
