import { expect, test } from "@playwright/test";

const SITE_URL = "http://127.0.0.1:4321";

test("site: トップページに記事とフィードの見出しが出る", async ({ page }) => {
  await page.goto(`${SITE_URL}/`);
  await expect(page.getByRole("heading", { name: "Articles" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Feed" })).toBeVisible();
});

test("site: 記事ページで Spotify 埋め込みが描画される", async ({ page }) => {
  await page.goto(`${SITE_URL}/articles/comic/e2e-embed/`);
  await expect(page.getByRole("heading", { name: "埋め込みテスト" })).toBeVisible();
  await expect(
    page.locator(
      'iframe[src*="open.spotify.com/embed/track/5oCptG3RbPTbXKFpVjUgmw"]'
    )
  ).toHaveCount(1);
});

test("site: 外部リンクはファビコン付きのインライン表示になり、カードとは別扱い", async ({ page }) => {
  await page.goto(`${SITE_URL}/articles/comic/e2e-embed/`);
  const inline = page.locator('a.external-link[href="https://example.com/e2e-link"]');
  await expect(inline).toBeVisible();
  await expect(inline).toHaveCSS("text-decoration-style", "dotted");
  const icon = await inline.evaluate((el) => getComputedStyle(el, "::before").backgroundImage);
  expect(icon).toContain("https://www.google.com/s2/favicons?domain=example.com");

  const card = page.locator(".article-body a.link-card");
  await expect(card).toHaveCount(1);
  await expect(card).not.toHaveClass(/external-link/);
});

test("site: メニューが開閉でき、リンクで遷移できる（iOS のフォーカス喪失でも閉じる）", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 900, "PC 幅はハンバーガーを使わない");
  await page.goto(`${SITE_URL}/`);
  const button = page.locator("[data-menu-button]");
  const menu = page.locator("[data-menu]");

  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(menu).toBeVisible();





  await page.evaluate(() => {
    document.activeElement?.dispatchEvent(
      new FocusEvent("focusout", { bubbles: true, relatedTarget: null })
    );
  });
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeHidden();

  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  const firstLink = menu.locator("a").first();
  const href = await firstLink.getAttribute("href");
  await firstLink.click();
  await expect(page).toHaveURL(new RegExp(`${href.replaceAll("/", "\\/")}$`));
});

test("site: メニューは Esc で閉じてボタンへフォーカスが戻る", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 900, "PC 幅はハンバーガーを使わない");
  await page.goto(`${SITE_URL}/`);
  const button = page.locator("[data-menu-button]");
  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(button).toBeFocused();
});

test("site: PC 幅では主要ナビがヘッダーに並ぶ", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 900, "モバイル幅はハンバーガー");
  await page.goto(`${SITE_URL}/`);
  const nav = page.locator('#site-menu nav[aria-label="Main"]');
  await expect(nav).toBeVisible();
  await expect(nav.getByRole("link", { name: "Articles" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Feed" })).toBeVisible();
  await expect(page.locator("[data-menu-button]")).toBeHidden();
});

test("site: PC 幅のカテゴリはクリックで開いたまま固定できる", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 900, "PC 幅でだけ確認する");
  await page.goto(`${SITE_URL}/`);
  const sub = page.locator("#site-menu-sub-articles");
  const toggle = page.locator("[data-menu-toggle]");
  const link = page.locator('#site-menu nav[aria-label="Main"]').getByRole("link", { name: "Articles" });


  await link.hover();
  await expect(sub).toBeVisible();
  await page.mouse.move(900, 500);
  await expect(sub).toBeHidden();


  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.mouse.move(900, 500);
  await expect(sub).toBeVisible();


  await page.keyboard.press("Escape");
  await expect(sub).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();
});

test("site: 幅を変えてもナビの出し方が戻る", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 900, "PC 幅でだけ確認する");
  await page.goto(`${SITE_URL}/`);
  const menu = page.locator("[data-menu]");
  const button = page.locator("[data-menu-button]");
  await expect(menu).toBeVisible();
  await page.setViewportSize({ width: 500, height: 700 });
  await expect(button).toBeVisible();
  await expect(menu).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 700 });
  await expect(menu).toBeVisible();
  await expect(button).toBeHidden();
});

test("site: 幅をまたがない resize ではメニューの開閉状態が変わらない", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 900, "モバイル幅でだけ確認する");
  await page.goto(`${SITE_URL}/`);
  const button = page.locator("[data-menu-button]");
  const menu = page.locator("[data-menu]");

  await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(menu).toBeVisible();



  const size = page.viewportSize();
  await page.setViewportSize({ width: size.width, height: size.height - 80 });
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(menu).toBeVisible();


  await page.evaluate(() => window.dispatchEvent(new Event("resize")));
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(menu).toBeVisible();
});


async function expectPath(page, href) {
  const expected = new URL(href, SITE_URL).pathname;
  await expect.poll(() => new URL(page.url()).pathname).toBe(expected);
}

test("site: 記事一覧のカードは余白を押しても記事へ遷移する", async ({ page }) => {
  await page.goto(`${SITE_URL}/`);
  const card = page.locator(".entry-card").first();
  await expect(card).toBeVisible();
  const href = await card.locator(".entry-card__title a").getAttribute("href");


  const box = await card.boundingBox();
  await page.mouse.click(box.x + 6, box.y + 6);
  await expectPath(page, href);
});

test("site: Projects のカードは余白を押しても詳細へ遷移する", async ({ page }) => {
  await page.goto(`${SITE_URL}/projects/`);
  const card = page.locator(".project-card").first();
  await expect(card).toBeVisible();
  const href = await card.locator(".project-card__title a").getAttribute("href");


  const box = await card.boundingBox();
  await page.mouse.click(box.x + 6, box.y + 6);
  await expectPath(page, href);
});

test("site: Projects のカード内のタグはカードのリンクではなくタグへ遷移する", async ({ page }) => {
  await page.goto(`${SITE_URL}/projects/`);
  const tag = page.locator(".project-card .tag").first();
  await expect(tag).toBeVisible();
  const href = await tag.getAttribute("href");
  await tag.click();
  await expectPath(page, href);
});

test("site: カード内のタグはカードのリンクではなくタグへ遷移する", async ({ page }) => {
  await page.goto(`${SITE_URL}/`);
  const tag = page.locator(".entry-card .tag").first();
  await expect(tag).toBeVisible();
  const href = await tag.getAttribute("href");
  await tag.click();
  await expectPath(page, href);
});

test("site: skip-link は普段隠れていて、キーボードの Tab でだけ出る", async ({ page }) => {
  await page.goto(`${SITE_URL}/`);
  const skip = page.locator(".skip-link");
  const isOffscreen = async () => (await skip.boundingBox()).y + (await skip.boundingBox()).height <= 0;

  expect(await isOffscreen()).toBe(true);


  await page.evaluate(() => document.querySelector(".skip-link").focus());
  expect(await isOffscreen()).toBe(true);


  await page.goto(`${SITE_URL}/`);
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  expect(await isOffscreen()).toBe(false);
  await page.keyboard.press("Enter");
  await expect.poll(() => new URL(page.url()).hash).toBe("#main-content");
});

test("site: ヘッダーの検索はページ遷移なしで開き、Esc で閉じる", async ({ page }) => {
  await page.goto(`${SITE_URL}/`);
  const dialog = page.locator("[data-search-overlay]");
  await expect(dialog).toBeHidden();

  const open = page.locator("[data-search-open]").first();
  await expect(open).toHaveAttribute("aria-expanded", "false");
  await open.click();
  await expect(dialog).toBeVisible();
  await expect(open).toHaveAttribute("aria-expanded", "true");
  await expect(open).toHaveAttribute("aria-controls", "search-panel");
  await expect(open).toHaveAttribute("aria-label", "Search");
  await expect(dialog).toHaveAttribute("role", "dialog");
  await expect(dialog).toHaveAttribute("aria-label", "Search");


  const input = dialog.locator(".pagefind-ui__search-input");
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("placeholder", "Search");
  await expect(dialog.locator(".pagefind-ui__form")).toHaveAttribute("aria-label", "Search");
  await input.fill("スタイル比較");
  await expect(dialog.locator(".pagefind-ui__result").first()).toBeVisible();
  await expect(dialog.locator(".pagefind-ui__search-clear")).toHaveText("Clear");


  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toHaveAttribute("aria-expanded", "false");
  await expect(open).toBeFocused();
});

test("site: 検索の読み込みに失敗したらパネル内に出して、そこから再試行できる", async ({ page }) => {
  await page.route("**/pagefind/pagefind-ui.js", (route) => route.abort());
  await page.goto(`${SITE_URL}/`);

  const dialog = page.locator("[data-search-overlay]");
  const error = page.locator("[data-search-error]");
  await page.locator("[data-search-open]").first().click();


  await expect(dialog).toBeVisible();
  await expect(error).toBeVisible();


  await page.unroute("**/pagefind/pagefind-ui.js");
  await page.locator("[data-search-retry]").click();
  await expect(error).toBeHidden();
  await expect(dialog.locator(".pagefind-ui__search-input")).toBeFocused();
});

test("site: 検索ページは廃止されている", async ({ page }) => {
  const response = await page.goto(`${SITE_URL}/search/`);
  expect(response.status()).toBe(404);
});

test("site: いいねで数が増え、二重送信しない", async ({ page }) => {
  let count = 3;
  let liked = false;
  let posts = 0;
  await page.route("**/api/likes**", async (route) => {
    if (route.request().method() === "POST") {
      posts += 1;
      if (!liked) {
        liked = true;
        count += 1;
      }
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ count, liked })
    });
  });

  await page.goto(`${SITE_URL}/articles/comic/e2e-embed/`);
  const button = page.locator("[data-like-button]");
  await expect(button.locator("[data-like-count]")).toHaveText("3");
  await button.click();
  await expect(button.locator("[data-like-count]")).toHaveText("4");
  await expect(button).toBeDisabled();
  expect(posts).toBe(1);

  await page.reload();
  await expect(button.locator("[data-like-count]")).toHaveText("4");
  await expect(button).toBeDisabled();
});

test("site: 記事0件のカテゴリではタグ絞り込みを出さない", async ({ page }) => {

  await page.goto(`${SITE_URL}/articles/tech/`);
  await expect(page.locator(".empty-state")).toBeVisible();
  await expect(page.locator("[data-tag-filter]")).toHaveCount(0);


  await page.goto(`${SITE_URL}/articles/comic/`);
  await expect(page.locator("[data-tag-filter]")).toBeVisible();
});

test("site: 記事一覧のタグで絞り込め、URL に残る", async ({ page }) => {
  await page.goto(`${SITE_URL}/articles/`);
  const chips = page.locator("[data-tag-filter] [data-tag-chip]");
  await expect(page.locator("[data-tag-filter]")).toHaveAttribute("aria-label", "Filter by tag");
  await expect(page.locator(".tag-filter__note")).toHaveCount(0);
  await expect(chips.first()).toBeVisible();
  const cards = page.locator("[data-tag-entry]");
  const total = await cards.count();
  expect(total).toBeGreaterThan(1);


  const cardTags = await cards.evaluateAll((els) => els.map((el) => (el.dataset.tags ?? "").split(" ")));
  let index = -1;
  let expected = 0;
  for (let i = 1; i < (await chips.count()); i += 1) {
    const slug = await chips.nth(i).getAttribute("data-tag-chip");
    const matches = cardTags.filter((tags) => tags.includes(slug)).length;
    if (matches > 0 && matches < total) {
      index = i;
      expected = matches;
      break;
    }
  }
  test.skip(index < 0, "この一覧には、一部のカードにだけ付くタグが無い");


  const chip = chips.nth(index);
  const tag = await chip.getAttribute("data-tag-chip");
  await chip.click();
  await expect.poll(() => new URL(page.url()).searchParams.get("tag")).toBe(tag);
  const visible = page.locator("[data-tag-entry]:not([hidden])");
  const shown = await visible.count();

  expect(shown).toBe(expected);
  for (const card of await visible.all()) {
    expect((await card.getAttribute("data-tags")).split(" ")).toContain(tag);
  }


  await chips.first().click();
  await expect(page.locator("[data-tag-entry]:not([hidden])")).toHaveCount(total);
  await expect.poll(() => new URL(page.url()).searchParams.get("tag")).toBeNull();
});

test.describe("site: JavaScript 無効", () => {
  test.use({ javaScriptEnabled: false });

  test("site: タグ絞り込みが JavaScript 前提であることを noscript で案内する", async ({ page }) => {
    await page.goto(`${SITE_URL}/articles/`);
    await expect(page.locator(".tag-filter__note")).toBeVisible();
    await expect(page.locator("[data-tag-filter] [data-tag-chip]").first()).toBeVisible();
  });

  test("site: JavaScript 無効ならいいねのボタンを出さない", async ({ page }) => {
    await page.goto(`${SITE_URL}/articles/comic/e2e-embed/`);
    await expect(page.locator("[data-like-button]")).toBeHidden();
  });

  test("site: JavaScript 無効でも成人向け記事の注意文と本文を読める", async ({ page }) => {
    await page.goto(`${SITE_URL}/articles/misc/e2e-adult/`);
    await expect(page.locator("noscript .adult-gate")).toBeVisible();
    await expect(page.locator("[data-adult-content]")).toBeVisible();
  });
});

test("site: 印刷時はタグ絞り込みを出さない", async ({ page }) => {
  await page.goto(`${SITE_URL}/articles/`);
  const filter = page.locator("[data-tag-filter]");
  const empty = page.locator("[data-tag-empty]");
  await expect(filter).toBeVisible();


  await empty.evaluate((el) => el.removeAttribute("hidden"));
  await expect(empty).toBeVisible();

  await page.emulateMedia({ media: "print" });
  await expect(filter).toBeHidden();
  await expect(empty).toBeHidden();

  await page.emulateMedia({ media: "screen" });
  await expect(filter).toBeVisible();
});

test("site: カードのタグはタグ専用ページではなく絞り込んだ一覧へ行く", async ({ page }) => {
  await page.goto(`${SITE_URL}/`);
  const tag = page.locator(".entry-card .tag").first();
  const href = await tag.getAttribute("href");
  const url = new URL(href, SITE_URL);
  expect(url.pathname).toBe("/articles/");
  expect(url.searchParams.get("tag")).toBeTruthy();
  await tag.click();
  await expect.poll(() => new URL(page.url()).searchParams.get("tag")).toBe(
    url.searchParams.get("tag"),
  );
});

test("site: タグ専用ページは廃止されている", async ({ page }) => {
  for (const path of ["/tags/", "/tags/漫画/"]) {
    const response = await page.goto(`${SITE_URL}${path}`);
    expect(response.status(), path).toBe(404);
  }
});

test("site: 404 の検索ボタンからも検索を開ける", async ({ page }) => {
  await page.goto(`${SITE_URL}/404.html`);
  const dialog = page.locator("[data-search-overlay]");
  const trigger = page.locator("[data-search-open]").last();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.click();
  await expect(dialog).toBeVisible();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await expect(dialog.locator(".pagefind-ui__search-input")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
});

test("site: カテゴリ別一覧のタグはそのカテゴリの記事だけに出て、初期選択は「すべて」", async ({ page }) => {
  await page.goto(`${SITE_URL}/articles/comic/`);
  const chips = page.locator("[data-tag-filter] [data-tag-chip]");
  await expect(chips.first()).toHaveAttribute("aria-current", "true");
  const cardTags = new Set(
    (await page.locator("[data-tag-entry]").evaluateAll((els) => els.flatMap((el) => (el.dataset.tags ?? "").split(" "))))
      .filter(Boolean)
  );
  const chipSlugs = (await chips.evaluateAll((els) => els.map((el) => el.dataset.tagChip ?? ""))).filter(Boolean);
  expect(chipSlugs.length).toBeGreaterThan(0);
  for (const slug of chipSlugs) {
    expect(cardTags.has(slug), `カテゴリ外のタグ ${slug} が混ざっている`).toBe(true);
  }
});

test("site: 検索パネルを開いたままモバイルメニューと重ならず、幅を広げると開閉状態が戻る", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 900, "モバイル幅でだけ確認する");
  await page.goto(`${SITE_URL}/`);
  const header = page.locator("[data-site-header]");
  const menuButton = page.locator("[data-menu-button]");
  const menu = page.locator("[data-menu]");
  const searchButton = page.locator("[data-search-open]").first();
  const searchPanel = page.locator("[data-search-overlay]");

  await menuButton.click();
  await expect(menu).toBeVisible();
  await searchButton.click();
  await expect(searchPanel).toBeVisible();
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");

  await menuButton.click();
  await expect(menu).toBeVisible();
  await expect(searchPanel).toBeHidden();

  await page.setViewportSize({ width: 1280, height: 700 });
  await expect(menuButton).toHaveAttribute("aria-expanded", "false");
  await expect(header).toHaveAttribute("data-open", "false");
});

test("site: テーマ切替で light クラス・localStorage・theme-color が同期する", async ({ page }) => {
  await page.goto(`${SITE_URL}/`);
  const toggle = page.locator("[data-theme-toggle]");
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(page.locator("html")).toHaveClass(/light/);
  expect(await page.evaluate(() => localStorage.getItem("theme"))).toBe("light");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#f2f2f2");

  await page.reload();
  await expect(page.locator("html")).toHaveClass(/light/);
  await toggle.click();
  await expect(page.locator("html")).not.toHaveClass(/light/);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#1f2d40");
});

test("site: 成人向け記事は同意ボタンで解除され、再読み込み後も保持される", async ({ page }) => {
  await page.goto(`${SITE_URL}/articles/misc/e2e-adult/`);
  const gate = page.locator("[data-adult-gate]");
  const body = page.locator("[data-adult-content]");
  await expect(gate).toBeVisible();
  await expect(body).toBeHidden();

  await page.locator("[data-adult-accept]").click();
  await expect(gate).toBeHidden();
  await expect(body).toBeVisible();

  await page.reload();
  await expect(gate).toBeHidden();
  await expect(body).toBeVisible();
});
