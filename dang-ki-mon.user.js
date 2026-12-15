// ==UserScript==
// @name         ĐĂNG KÍ MÔN
// @namespace    http://tampermonkey.net/
// @version      1.1.0
// @description  Mãi đỉnh - Tìm nhanh học phần theo danh sách và tự động tích ô chọn ở bảng đăng ký
// @author       Converted from ĐĂNG KÍ MÔN Extension
// @match        *://*/*
// @grant        GM_registerMenuCommand
// ==/UserScript==

(() => {
  'use strict';

  const UI_ID = "__bulk_find_position__";
  const STYLE_ID = UI_ID + "_style";
  const FRAME_KEY = "__BFP_FRAME__";

  function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function isIgnored(node) {
    const el = node.parentElement;
    if (!el) return true;
    if (el.closest(`#${UI_ID}`)) return true;
    if (el.closest("script,style,noscript,textarea,input,select,option,button,svg,canvas")) return true;
    return false;
  }

  function getTextNodes(doc) {
    const nodes = [];
    if (!doc.body) return nodes;
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      if (!isIgnored(n) && (n.nodeValue || "").trim()) nodes.push(n);
    }
    return nodes;
  }

  function scanFrame(queries, caseSensitive, wholeWord) {
    const doc = window.document;
    if (!doc.body) return [];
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
            frame: window
          });
        }
        re.lastIndex = 0;
      }
    }
    return result;
  }

  function activateFrame(m, scroll) {
    try {
      if (typeof Highlight !== "undefined" && CSS.highlights) {
        const h = new Highlight(m.range);
        CSS.highlights.set("__bfp_active__", h);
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

  // Nếu đang ở iframe con, chỉ đăng ký API để frame cha gọi sang
  if (window.top !== window) {
    window[FRAME_KEY] = {
      scan: (queries, caseSensitive, wholeWord) => scanFrame(queries, caseSensitive, wholeWord),
      activate: (m, scroll) => activateFrame(m, scroll)
    };
    return;
  }

  function getFrames(win = window.top, out = []) {
    out.push(win);
    for (let i = 0; i < win.frames.length; i++) {
      try {
        // Kiểm tra quyền truy cập same-origin
        void win.frames[i].document;
        getFrames(win.frames[i], out);
      } catch {}
    }
    return out;
  }

  function togglePanel() {
    const old = document.getElementById(UI_ID);
    if (old) {
      window.__bfpCleanup?.();
      return;
    }
    mountPanel();
  }

  function mountPanel() {
    let allMatches = [];
    let current = -1;

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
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
      #${UI_ID} .close{border:0;background:transparent;color:#aaa;font-size:20px;cursor:pointer}
      #${UI_ID} .body{padding:12px}
      #${UI_ID} textarea{
        width:100%;min-height:100px;resize:vertical;background:#111216;color:#fff;
        border:1px solid #383a43;border-radius:9px;padding:9px;outline:none
      }
      #${UI_ID} .opts{display:flex;gap:12px;margin:9px 0;color:#bbb;flex-wrap:wrap}
      #${UI_ID} button{
        border:1px solid #454750;background:#292b32;color:#fff;border-radius:8px;
        padding:7px 11px;cursor:pointer
      }
      #${UI_ID} button:hover{background:#363944}
      #${UI_ID} .primary{background:#5b5ff0;border-color:#6d71ff}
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
    document.documentElement.appendChild(style);

    const panel = document.createElement("div");
    panel.id = UI_ID;
    panel.innerHTML = `
      <div class="head"><div class="title">ĐĂNG KÍ MÔN</div><button class="close">×</button></div>
      <div class="body">
        <textarea class="queries" placeholder="Nhập từ khóa, mỗi dòng một từ..."></textarea>
        <div class="opts">
          <label><input type="checkbox" class="case"> Phân biệt hoa/thường</label>
          <label><input type="checkbox" class="word"> Nguyên từ</label>
          <label><input type="checkbox" class="autocheck" checked> Tự tích ô ở bảng đăng ký</label>
        </div>
        <button class="primary start">Bắt đầu tìm</button>
        <div class="nav">
          <button class="prev">← Lùi</button>
          <div class="counter">0 / 0</div>
          <button class="next">Tiến →</button>
        </div>
        <div class="status">Chưa tìm kiếm.</div>
        <div class="results"></div>
      </div>`;
    document.body.appendChild(panel);

    const $ = (s) => panel.querySelector(s);

    function getHeaderCells(table) {
      const headRow = table.querySelector("thead tr") || table.querySelector("tr");
      if (!headRow) return [];
      return Array.from(headRow.querySelectorAll(":scope > th, :scope > td"));
    }

    function getTargetRow(m) {
      const el = m.range.startContainer.parentElement;
      const row = el?.closest("tr,[role='row']");
      if (!row) return null;

      const table = row.closest("table");
      if (!table) return null;

      const headers = getHeaderCells(table);
      if (!headers.length) return null;

      const headerTexts = headers.map((c) => (c.innerText || c.textContent || "").trim());

      // Chỉ tích ở bảng đăng ký có đủ các cột: Mã HP | Tên học phần | Tên lớp HP | Số TC | Chọn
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

      const matchCell = cells.findIndex((cell) => cell.contains(el));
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
      const list = $(".results");
      list.innerHTML = "";
      allMatches.forEach((m, i) => {
        const item = document.createElement("div");
        item.className = "result" + (i === current ? " active" : "");
        item.textContent = `${i + 1}. ${m.text}`;
        item.title = m.text;
        item.onclick = () => activate(i, true);
        list.appendChild(item);
      });
    }

    function activate(idx, scroll) {
      if (!allMatches.length) return;
      current = ((idx % allMatches.length) + allMatches.length) % allMatches.length;
      $(".counter").textContent = `${current + 1} / ${allMatches.length}`;

      clearActiveHighlights();
      const m = allMatches[current];
      try {
        if (m.frame === window) {
          activateFrame(m, scroll);
        } else {
          m.frame[FRAME_KEY]?.activate?.(m, scroll);
        }
      } catch {}

      const items = panel.querySelectorAll(".result");
      items.forEach((el, i) => {
        el.classList.toggle("active", i === current);
        if (i === current) {
          el.scrollIntoView({ block: "nearest" });
        }
      });
    }

    function checkAllMatches() {
      if (!$(".autocheck")?.checked) return { checked: 0, failed: 0 };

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

      const queries = $(".queries").value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      const caseSensitive = $(".case").checked;
      const wholeWord = $(".word").checked;

      const frames = getFrames();
      for (const win of frames) {
        try {
          const result =
            win === window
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
        $(".counter").textContent = "0 / 0";
        $(".status").textContent = "Không tìm thấy kết quả.";
        $(".results").innerHTML = "";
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
          if (win.Highlight && win.CSS?.highlights) {
            win.CSS.highlights.set("__bfp_all__", new win.Highlight(...ranges));
          }
        } catch {}
      }

      const tick = checkAllMatches();

      render();
      activate(0, false);

      if ($(".autocheck")?.checked) {
        $(".status").textContent =
          `Đã tìm ${allMatches.length} vị trí • Đã tích ${tick.checked} ô` +
          (tick.failed ? ` • ${tick.failed} dòng không có ô chọn` : "");
      } else {
        $(".status").textContent = `Đã tìm ${allMatches.length} vị trí.`;
      }
    }

    // Kéo thả khung panel
    const head = $(".head");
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
      style.remove();
      panel.remove();
      delete window.__bfpCleanup;
    }
    window.__bfpCleanup = cleanup;

    $(".start").onclick = search;
    $(".next").onclick = () => activate(current + 1, true);
    $(".prev").onclick = () => activate(current - 1, true);
    $(".close").onclick = cleanup;

    $(".queries").focus();
  }

  // Mở/đóng từ menu Tampermonkey / Violentmonkey
  if (typeof GM_registerMenuCommand === "function") {
    GM_registerMenuCommand("Mở / Đóng ĐĂNG KÍ MÔN (Alt + M)", togglePanel);
  }

  // Mở/đóng nhanh bằng phím tắt Alt + M
  document.addEventListener("keydown", (e) => {
    if (e.altKey && !e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "m") {
      e.preventDefault();
      togglePanel();
    }
  });
})();
