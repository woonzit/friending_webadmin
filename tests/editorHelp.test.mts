import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createTranslator} from "next-intl";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {clientMessagePaths, pickClientMessages} from "../lib/clientMessageScopes.ts";
import {helpSections, placementLinks} from "../lib/editorHelp.ts";

const topics = Object.values(helpSections).flat();
for (const locale of ["en", "hu"]) {
  const full = JSON.parse(readFileSync(new URL("../messages/" + locale + ".json", import.meta.url), "utf8"));
  const messages = pickClientMessages(full, clientMessagePaths("editor"));
  const t = createTranslator({locale, messages, namespace: "editor.guide", onError: error => { throw error; }});

  test(locale + " editor help covers every topic once and renders all steps from the standalone locale", () => {
    const indexed = Object.keys(full.editor.guide).filter(key => full.editor.guide[key]?.title);
    assert.deepEqual([...topics].sort(), indexed.sort());
    assert.equal(new Set(topics).size, topics.length);
    for (const section of Object.keys(helpSections)) assert.ok(t("sections." + section).trim());
    for (const key of topics) {
      const title = t(key + ".title");
      assert.ok(title.trim() && t("open", {topic: title}).includes(title));
      for (const part of ["first", "second", "third", "tip"]) {
        const path = key + "." + part;
        if (part === "tip" && !t.has(path)) continue;
        const html = renderToStaticMarkup(createElement("div", null, t.rich(path, {
          b: words => createElement("strong", null, words),
        })));
        assert.ok(html.replace(/<[^>]*>/g, "").trim(), path);
      }
    }
  });

  test(locale + " editor help names the actual approval and withdrawal controls and distinguishes both destinations", () => {
    const guide = full.editor.guide;
    assert.ok(guide.publish.second.includes(full.editor.publishBoth));
    assert.ok(guide.withdraw.first.includes(full.editor.withdraw));
    assert.ok(guide.featured.first.includes(full.editor.featured));
    for (const page of ["home", "news"] as const) {
      assert.equal(t("pages." + page), full.editor[page === "home" ? "home" : "room"]);
      assert.ok(t("visit", {page: t("pages." + page)}).includes(t("pages." + page)));
      assert.ok(t("examples." + page).trim());
      assert.equal(new URL(placementLinks[page]).origin, "https://friending.com");
    }
    assert.equal(new URL(placementLinks.home).hash, "#friending-newsroom");
    assert.equal(new URL(placementLinks.news).pathname, "/blog/");
  });
}
