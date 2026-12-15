// ==UserScript==
// @name         ĐĂNG KÍ MÔN
// @namespace    http://tampermonkey.net/
// @version      1.2.0
// @description  Tìm nhanh học phần theo danh sách và tự động tích ô chọn ở bảng đăng ký
// @author       Converted from ĐĂNG KÍ MÔN Extension
// @match        *://*/*
// @run-at       document-idle
// @grant        GM_registerMenuCommand
// ==/UserScript==

(() => {
  'use strict';

  const UI_ID = "__bulk_find_position__";
  const FAB_ID = UI_ID + "_fab";
  const STYLE_ID = UI_ID + "_style";
  const FRAME_KEY = "__BFP_FRAME__";

  function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function isIgnored(node) {
    const el = node.parentElement;
    if (!el) return true;
    if (el.closest(`#${UI_ID}, #${FAB_ID}`)) return true;
    if (el.closest("script,style,noscript,textarea,input,select,option,button,svg,canvas")) return true;
    return false;
  }

  function getTextNodes(doc) {
    const nodes = [];
    if (!doc || !doc.body) return nodes;
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      if (!isIgnored(n) && (n.nodeValue || "").trim()) nodes.push(n);
    }
    return nodes;
  }

  function scanFrame(queries, caseSensitive, wholeWord) {
    const doc = window.document;
    if (!doc || !doc.body) return [];
    const nodes = getTextNodes(doc);
    const result = [];

    const qList = queries || [];
    const flags = caseSensitive ? "g" : "gi";

    for (let qi = 0; qi < qList.length; qi++) {
      const q = qList[qi];
      if (!q) continue;
      const boundary = wholeWord ? "\\b" : "";
      const re = new RegExp(boundary + escapeRegExp(q) + boundary, flags);

      for (const node of nodes) {
        const text = node.nodeValue || "";
        let m;
        while ((m = re.exec(text)) !== null) {
          if (!m[0]) {
            re.lastIndex++;
            continue;
          }
          const range = new Range();
          range.setStart(node, m.index);
          range.setEnd(node, m.index + m[0].length);
          result.push({
            range,
            text: m[0],
            query: q,
            queryIndex: qi,
            frame: window.self
          });
        }
        re.lastIndex = 0;
      }
    }
    return result;
  }

  function activateFrame(m, scroll) {
    try {
      const HighlightCtor = window.Highlight || globalThis.Highlight;
      if (HighlightCtor && window.CSS && window.CSS.highlights) {
        const h = new HighlightCtor(m.range);
        window.CSS.highlights.set("__bfp_active__", h);
      }
      if (scroll) {
        m.range.startContainer.parentElement?.scrollIntoView({
          behavior: "smooth",
          block: "center",
          inline: "nearest"
        });
      }
    } catch {}
  }

  // Dùng window.self !== window.top để tránh lỗi Proxy sandbox của Tampermonkey/Violentmonkey
  if (window.self !== window.top) {
    window.self[FRAME_KEY] = {
      scan: (queries, caseSensitive, wholeWord) => scanFrame(queries, caseSensitive, wholeWord),
      activate: (m, scroll) => activateFrame(m, scroll)
    };
    return;
  }

  function getFrames(win = window.self, out = []) {
    out.push(win);
    for (let i = 0; i < win.frames.length; i++) {
      try {
        void win.frames[i].document;
        getFrames(win.frames[i], out);
      } catch {}
    }
    return out;
  }

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "className") node.className = v;
      else if (k === "textContent") node.textContent = v;
      else node.setAttribute(k, v);
    }
    for (const child of children) {
      if (typeof child === "string") node.appendChild(document.createTextNode(child));
      else if (child) node.appendChild(child);
    }
    return node;
  }

  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      #${FAB_ID}{
        position:fixed;top:14px;right:14px;z-index:2147483646;
        background:#5b5ff0;color:#fff;border:1px solid rgba(255,255,255,.25);
        border-radius:999px;padding:7px 14px;font:700 12px/1.2 Arial,sans-serif;
        box-shadow:0 6px 20px rgba(0,0,0,.35);cursor:pointer;user-select:none;
        opacity:.88;transition:opacity .15s,transform .15s
      }
      #${FAB_ID}:hover{opacity:1;transform:translateY(-1px)}
      #${UI_ID}{
        position:fixed;top:18px;right:18px;z-index:2147483647;
        width:360px;max-width:calc(100vw - 36px);
        background:rgba(20,20,24,.97);color:#fff;
        border:1px solid rgba(255,255,255,.16);border-radius:14px;
        box-shadow:0 12px 40px rgba(0,0,0,.4);
        font:13px/1.4 Arial,sans-serif;overflow:hidden;
        backdrop-filter:blur(12px)
      }
      #${UI_ID} *{box-sizing:border-box}
      #${UI_ID} .head{
        display:flex;align-items:center;justify-content:space-between;
        padding:10px 12px;cursor:move;user-select:none;
        border-bottom:1px solid rgba(255,255,255,.1)
      }
      #${UI_ID} .title{font-weight:700}
      #${UI_ID} .close{border:0;background:transparent;color:#aaa;font-size:20px;cursor:pointer;line-height:1}
      #${UI_ID} .body{padding:12px}
      #${UI_ID} textarea{
        width:100%;min-height:100px;resize:vertical;background:#111216;color:#fff;
        border:1px solid #383a43;border-radius:9px;padding:9px;outline:none;font:13px/1.4 Arial,sans-serif
      }
      #${UI_ID} .opts{display:flex;gap:12px;margin:9px 0;color:#bbb;flex-wrap:wrap}
      #${UI_ID} .opts label{display:inline-flex;align-items:center;gap:4px;cursor:pointer}
      #${UI_ID} button{
        border:1px solid #454750;background:#292b32;color:#fff;border-radius:8px;
        padding:7px 11px;cursor:pointer;font:13px/1.2 Arial,sans-serif
      }
      #${UI_ID} button:hover{background:#363944}
      #${UI_ID} .primary{background:#5b5ff0;border-color:#6d71ff;width:100%;font-weight:700}
      #${UI_ID} .nav{display:grid;grid-template-columns:1fr 1fr 1fr;gap:7px;margin-top:9px}
      #${UI_ID} .nav button{padding:9px 5px}
      #${UI_ID} .counter{text-align:center;align-self:center;color:#ddd}
      #${UI_ID} .status{margin-top:9px;padding:7px 8px;border-radius:7px;background:#15161a;color:#aaa;min-height:31px}
      #${UI_ID} .results{margin-top:9px;max-height:180px;overflow:auto;border:1px solid #30323a;border-radius:8px}
      #${UI_ID} .result{padding:7px 9px;cursor:pointer;border-bottom:1px solid #292b31;color:#ccc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #${UI_ID} .result.active{background:#3c3f70;color:#fff}
      ::highlight(__bfp_all__){background:#ffcc33;color:#000}
      ::highlight(__bfp_active__){background:#ff5a36;color:#fff}
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function showFab() {
    ensureStyles();
    if (document.getElementById(FAB_ID) || document.getElementById(UI_ID)) return;
    if (!document.body) return;
    const fab = el("button", {
      id: FAB_ID,
      type: "button",
      title: "Mở bảng ĐĂNG KÍ MÔN (Alt + M)",
      textContent: "ĐK Môn"
    });
    fab.addEventListener("click", () => openPanel());
    document.body.appendChild(fab);
  }

  function hideFab() {
    document.getElementById(FAB_ID)?.remove();
  }

  function togglePanel() {
    const old = document.getElementById(UI_ID);
    if (old) {
      window.__bfpCleanup?.();
      return;
    }
    openPanel();
  }

  function openPanel() {
    if (document.getElementById(UI_ID)) return;
    if (!document.body) return;

    ensureStyles();
    hideFab();

    let allMatches = [];
    let current = -1;

    // Tạo DOM thuần bằng createElement để không bị chặn bởi CSP Trusted Types
    const closeBtn = el("button", { className: "close", type: "button", textContent: "×" });
    const head = el("div", { className: "head" }, [
      el("div", { className: "title", textContent: "ĐĂNG KÍ MÔN" }),
      closeBtn
    ]);

    const textarea = el("textarea", {
      className: "queries",
      placeholder: "Nhập từ khóa, mỗi dòng một từ..."
    });

    const caseCb = el("input", { type: "checkbox", className: "case" });
    const wordCb = el("input", { type: "checkbox", className: "word" });
    const autoCb = el("input", { type: "checkbox", className: "autocheck" });
    autoCb.checked = true;

    const opts = el("div", { className: "opts" }, [
      el("label", {}, [caseCb, " Phân biệt hoa/thường"]),
      el("label", {}, [wordCb, " Nguyên từ"]),
      el("label", {}, [autoCb, " Tự tích ô ở bảng đăng ký"])
    ]);

    const startBtn = el("button", { className: "primary start", type: "button", textContent: "Bắt đầu tìm" });
    const prevBtn = el("button", { className: "prev", type: "button", textContent: "← Lùi" });
    const counterDiv = el("div", { className: "counter", textContent: "0 / 0" });
    const nextBtn = el("button", { className: "next", type: "button", textContent: "Tiến →" });
    const nav = el("div", { className: "nav" }, [prevBtn, counterDiv, nextBtn]);

    const statusDiv = el("div", { className: "status", textContent: "Chưa tìm kiếm." });
    const resultsDiv = el("div", { className: "results" });

    const body = el("div", { className: "body" }, [
      textarea,
      opts,
      startBtn,
      nav,
      statusDiv,
      resultsDiv
    ]);

    const panel = el("div", { id: UI_ID }, [head, body]);
    document.body.appendChild(panel);

    function getHeaderCells(table) {
      const headRow = table.querySelector("thead tr") || table.querySelector("tr");
      if (!headRow) return [];
      return Array.from(headRow.querySelectorAll(":scope > th, :scope > td"));
    }

    function getTargetRow(m) {
      const elNode = m.range.startContainer.parentElement;
      const row = elNode?.closest("tr,[role='row']");
      if (!row) return null;

      const table = row.closest("table");
      if (!table) return null;

      const headers = getHeaderCells(table);
      if (!headers.length) return null;

      const headerTexts = headers.map((c) => (c.innerText || c.textContent || "").trim());

      const maHpIndex = headerTexts.findIndex((t) => /^Mã\s*HP$/i.test(t));
      const chonIndex = headerTexts.findIndex((t) => /^Chọn$/i.test(t));
      const tenHocPhanIndex = headerTexts.findIndex((t) => /^Tên\s*học\s*phần$/i.test(t));
      const tenLopIndex = headerTexts.findIndex((t) => /^Tên\s*lớp\s*HP$/i.test(t));
      const soTcIndex = headerTexts.findIndex((t) => /^Số\s*TC$/i.test(t));

      if (
        maHpIndex < 0 ||
        chonIndex < 0 ||
        tenHocPhanIndex < 0 ||
        tenLopIndex < 0 ||
        soTcIndex < 0
      ) {
        return null;
      }

      if (chonIndex !== soTcIndex + 1) return null;

      const cells = Array.from(row.querySelectorAll(":scope > td, :scope > th"));
      if (cells.length <= Math.max(maHpIndex, chonIndex)) return null;

      const matchCell = cells.findIndex((cell) => cell.contains(elNode));
      if (matchCell !== maHpIndex && matchCell !== tenLopIndex) return null;

      const targetCell = cells[chonIndex];
      if (!targetCell) return null;

      const cb = targetCell.querySelector("input[type='checkbox'],[role='checkbox']");
      if (!cb) return null;

      return { row, cb };
    }

    function clearHighlights() {
      for (const win of getFrames()) {
        try {
          win.CSS?.highlights?.delete("__bfp_all__");
          win.CSS?.highlights?.delete("__bfp_active__");
        } catch {}
      }
    }

    function clearActiveHighlights() {
      for (const win of getFrames()) {
        try {
          win.CSS?.highlights?.delete("__bfp_active__");
        } catch {}
      }
    }

    function render() {
      resultsDiv.replaceChildren();
      allMatches.forEach((m, i) => {
        const item = el("div", {
          className: "result" + (i === current ? " active" : ""),
          textContent: `${i + 1}. ${m.text}`,
          title: m.text
        });
        item.addEventListener("click", () => activate(i, true));
        resultsDiv.appendChild(item);
      });
    }

    function activate(idx, scroll) {
      if (!allMatches.length) return;
      current = ((idx % allMatches.length) + allMatches.length) % allMatches.length;
      counterDiv.textContent = `${current + 1} / ${allMatches.length}`;

      clearActiveHighlights();
      const m = allMatches[current];
      try {
        if (m.frame === window.self) {
          activateFrame(m, scroll);
        } else {
          m.frame[FRAME_KEY]?.activate?.(m, scroll);
        }
      } catch {}

      const items = resultsDiv.querySelectorAll(".result");
      items.forEach((node, i) => {
        node.classList.toggle("active", i === current);
        if (i === current) {
          node.scrollIntoView({ block: "nearest" });
        }
      });
    }

    function checkAllMatches() {
      if (!autoCb.checked) return { checked: 0, failed: 0 };

      const seen = new Set();
      let checked = 0;
      let failed = 0;

      for (const m of allMatches) {
        try {
          const target = getTargetRow(m);
          if (!target || seen.has(target.row)) continue;
          seen.add(target.row);

          const cb = target.cb;
          if (cb.tagName === "INPUT") {
            if (!cb.checked && !cb.disabled) {
              cb.click();
              cb.dispatchEvent(new Event("change", { bubbles: true }));
            }
            if (cb.checked) checked++;
            else failed++;
          } else {
            if (cb.getAttribute("aria-checked") !== "true") cb.click();
            checked++;
          }
        } catch {
          failed++;
        }
      }
      return { checked, failed };
    }

    async function search() {
      clearHighlights();
      allMatches = [];

      const queries = textarea.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      const caseSensitive = caseCb.checked;
      const wholeWord = wordCb.checked;

      const frames = getFrames();
      for (const win of frames) {
        try {
          const result =
            win === window.self
              ? scanFrame(queries, caseSensitive, wholeWord)
              : win[FRAME_KEY]?.scan?.(queries, caseSensitive, wholeWord);
          if (result) allMatches.push(...result);
        } catch {}
      }

      allMatches.sort((a, b) => {
        try {
          if (a.frame === b.frame) {
            const ar = a.range.getBoundingClientRect();
            const br = b.range.getBoundingClientRect();
            return (window.scrollY + ar.top) - (window.scrollY + br.top) || ar.left - br.left;
          }
        } catch {}
        return a.queryIndex - b.queryIndex;
      });

      if (!allMatches.length) {
        current = -1;
        counterDiv.textContent = "0 / 0";
        statusDiv.textContent = "Không tìm thấy kết quả.";
        resultsDiv.replaceChildren();
        return;
      }

      current = 0;
      const grouped = new Map();
      for (const m of allMatches) {
        if (!grouped.has(m.frame)) grouped.set(m.frame, []);
        grouped.get(m.frame).push(m.range);
      }
      for (const [win, ranges] of grouped) {
        try {
          const HighlightCtor = win.Highlight || globalThis.Highlight;
          if (HighlightCtor && win.CSS?.highlights) {
            win.CSS.highlights.set("__bfp_all__", new HighlightCtor(...ranges));
          }
        } catch {}
      }

      const tick = checkAllMatches();

      render();
      activate(0, false);

      if (autoCb.checked) {
        statusDiv.textContent =
          `Đã tìm ${allMatches.length} vị trí • Đã tích ${tick.checked} ô` +
          (tick.failed ? ` • ${tick.failed} dòng không có ô chọn` : "");
      } else {
        statusDiv.textContent = `Đã tìm ${allMatches.length} vị trí.`;
      }
    }

    // Kéo thả khung panel
    let drag = false, sx = 0, sy = 0, sl = 0, st = 0;

    const onMouseDown = (e) => {
      if (e.target.closest("button")) return;
      drag = true;
      sx = e.clientX;
      sy = e.clientY;
      const r = panel.getBoundingClientRect();
      sl = r.left;
      st = r.top;
      panel.style.left = sl + "px";
      panel.style.top = st + "px";
      panel.style.right = "auto";
    };
    const onMouseMove = (e) => {
      if (!drag) return;
      panel.style.left = (sl + e.clientX - sx) + "px";
      panel.style.top = (st + e.clientY - sy) + "px";
    };
    const onMouseUp = () => {
      drag = false;
    };

    head.addEventListener("mousedown", onMouseDown);
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);

    function cleanup() {
      clearHighlights();
      head.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
      panel.remove();
      delete window.__bfpCleanup;
      showFab();
    }
    window.__bfpCleanup = cleanup;

    startBtn.addEventListener("click", search);
    nextBtn.addEventListener("click", () => activate(current + 1, true));
    prevBtn.addEventListener("click", () => activate(current - 1, true));
    closeBtn.addEventListener("click", cleanup);

    textarea.focus();
  }

  // Đăng ký menu Tampermonkey / Violentmonkey
  if (typeof GM_registerMenuCommand === "function") {
    GM_registerMenuCommand("Mở / Đóng ĐĂNG KÍ MÔN (Alt + M)", togglePanel);
  }

  // Bắt phím tắt Alt + M ở capture phase để tránh bị trang web chặn
  window.addEventListener("keydown", (e) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.code === "KeyM" || e.key.toLowerCase() === "m")) {
      e.preventDefault();
      e.stopPropagation();
      togglePanel();
    }
  }, true);

  // Hiển thị nút bấm nhanh "ĐK Môn" trên trang để mở bằng chuột dễ dàng
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", showFab);
  } else {
    showFab();
  }
})();
