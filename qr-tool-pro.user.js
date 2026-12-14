// ==UserScript==
// @name         QR Tool Pro (Tạo & Quét mã QR)
// @namespace    https://qr-tool-pro.local/
// @version      2.1.0
// @description  Tạo và quét mã QR 100% cục bộ (offline) trên mọi trang web: link dài V1-V15, Wi-Fi, vCard, màu & logo, PNG/SVG, dán ảnh Ctrl+V, kéo thả, Webcam, lịch sử và Dark Mode.
// @author       QR Tool Pro
// @match        *://*/*
// @grant        GM_registerMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-end
// @noframes
// ==/UserScript==

(() => {
  'use strict';

  // Tránh khởi tạo trùng lặp
  if (window.__QR_TOOL_PRO_LOADED__) return;
  window.__QR_TOOL_PRO_LOADED__ = true;

  // =========================================================================
  // 1. BỘ TẠO MÃ QR THUẦN JS CỤC BỘ (Version 1-15, ECC L & H, Canvas + SVG)
  // =========================================================================
  const SimpleQR = (() => {
    const EXP = new Uint8Array(512);
    const LOG = new Uint8Array(256);
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];

    const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

    function rsEncode(data, ecLen) {
      let gen = [1];
      for (let i = 0; i < ecLen; i++) {
        const next = new Array(gen.length + 1).fill(0);
        for (let j = 0; j < gen.length; j++) {
          next[j] ^= gen[j];
          next[j + 1] ^= mul(gen[j], EXP[i]);
        }
        gen = next;
      }
      const res = new Uint8Array(data.length + ecLen);
      res.set(data);
      for (let i = 0; i < data.length; i++) {
        const factor = res[i];
        if (factor !== 0) {
          for (let j = 0; j < gen.length; j++) {
            res[i + j] ^= mul(gen[j], factor);
          }
        }
      }
      return res.slice(data.length);
    }

    const ALIGN_POS = {
      1: [],
      2: [6, 18],
      3: [6, 22],
      4: [6, 26],
      5: [6, 30],
      6: [6, 34],
      7: [6, 22, 38],
      8: [6, 24, 42],
      9: [6, 26, 46],
      10: [6, 28, 50],
      11: [6, 30, 54],
      12: [6, 32, 58],
      13: [6, 34, 62],
      14: [6, 26, 46, 66],
      15: [6, 26, 48, 70]
    };

    const EC_TABLE = {
      L: {
        1:  [7,  [[1, 19]]],
        2:  [10, [[1, 34]]],
        3:  [15, [[1, 55]]],
        4:  [20, [[1, 80]]],
        5:  [26, [[1, 108]]],
        6:  [18, [[2, 68]]],
        7:  [20, [[2, 78]]],
        8:  [24, [[2, 97]]],
        9:  [30, [[2, 116]]],
        10: [18, [[2, 68], [2, 69]]],
        11: [20, [[4, 81]]],
        12: [24, [[2, 92], [2, 93]]],
        13: [26, [[4, 107]]],
        14: [30, [[3, 115], [1, 116]]],
        15: [22, [[5, 87], [1, 88]]]
      },
      H: {
        1:  [17, [[1, 9]]],
        2:  [28, [[1, 16]]],
        3:  [22, [[2, 13]]],
        4:  [16, [[4, 9]]],
        5:  [22, [[2, 11], [2, 12]]],
        6:  [28, [[4, 15]]],
        7:  [26, [[4, 13], [1, 14]]],
        8:  [26, [[4, 14], [2, 15]]],
        9:  [24, [[4, 12], [4, 13]]],
        10: [28, [[6, 15], [2, 16]]],
        11: [24, [[3, 12], [8, 13]]],
        12: [28, [[7, 14], [4, 15]]],
        13: [22, [[12, 11], [4, 12]]],
        14: [24, [[11, 12], [5, 13]]],
        15: [24, [[11, 12], [7, 13]]]
      }
    };

    function bchVersion(ver) {
      let rem = ver << 12;
      for (let i = 5; i >= 0; i--) {
        if (rem & (1 << (i + 12))) rem ^= 0x1f25 << i;
      }
      return (ver << 12) | rem;
    }

    function createMatrix(text, eccLevel = 'L') {
      const level = eccLevel === 'H' ? 'H' : 'L';
      const bytes = new TextEncoder().encode(text);

      let ver = -1;
      let totalDataCap = 0;
      for (let v = 1; v <= 15; v++) {
        const groups = EC_TABLE[level][v][1];
        const cap = groups.reduce((acc, [cnt, dc]) => acc + cnt * dc, 0);
        const headerBytes = v <= 9 ? 2 : 3;
        if (bytes.length + headerBytes <= cap) {
          ver = v;
          totalDataCap = cap;
          break;
        }
      }
      if (ver === -1) {
        throw new Error(level === 'H' ? 'Nội dung quá dài khi chèn logo (tối đa ~220 ký tự).' : 'Nội dung quá dài (tối đa ~520 byte).');
      }

      const size = 4 * ver + 17;
      const [ecLen, groups] = EC_TABLE[level][ver];

      const bits = [];
      const pushBits = (val, len) => {
        for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
      };
      pushBits(0b0100, 4);
      pushBits(bytes.length, ver <= 9 ? 8 : 16);
      for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);
      pushBits(0, Math.min(4, totalDataCap * 8 - bits.length));
      while (bits.length % 8 !== 0) bits.push(0);

      const data = new Uint8Array(totalDataCap);
      for (let i = 0; i < bits.length / 8; i++) {
        let byte = 0;
        for (let b = 0; b < 8; b++) byte = (byte << 1) | bits[i * 8 + b];
        data[i] = byte;
      }
      const padBytes = [0xec, 0x11];
      for (let i = bits.length / 8, p = 0; i < totalDataCap; i++, p++) {
        data[i] = padBytes[p % 2];
      }

      const blocks = [];
      let offset = 0;
      for (const [cnt, dc] of groups) {
        for (let i = 0; i < cnt; i++) {
          const slice = data.slice(offset, offset + dc);
          offset += dc;
          blocks.push({ data: slice, ec: rsEncode(slice, ecLen) });
        }
      }

      const interleaved = [];
      const maxDc = Math.max(...blocks.map((b) => b.data.length));
      for (let i = 0; i < maxDc; i++) {
        for (const blk of blocks) {
          if (i < blk.data.length) interleaved.push(blk.data[i]);
        }
      }
      for (let i = 0; i < ecLen; i++) {
        for (const blk of blocks) interleaved.push(blk.ec[i]);
      }
      const fullBytes = new Uint8Array(interleaved);

      const mat = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
      const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

      const setMod = (r, c, val, func = true) => {
        if (r >= 0 && r < size && c >= 0 && c < size) {
          mat[r][c] = val ? 1 : 0;
          if (func) isFunc[r][c] = 1;
        }
      };

      const drawFinder = (r0, c0) => {
        for (let r = -1; r <= 7; r++) {
          for (let c = -1; c <= 7; c++) {
            const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
            const dark =
              inOuter &&
              (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
            setMod(r0 + r, c0 + c, dark);
          }
        }
      };
      drawFinder(0, 0);
      drawFinder(0, size - 7);
      drawFinder(size - 7, 0);

      for (let i = 8; i < size - 8; i++) {
        setMod(6, i, i % 2 === 0);
        setMod(i, 6, i % 2 === 0);
      }

      const aPos = ALIGN_POS[ver];
      for (let i = 0; i < aPos.length; i++) {
        for (let j = 0; j < aPos.length; j++) {
          const cr = aPos[i], cc = aPos[j];
          if ((cr === 6 && cc === 6) || (cr === 6 && cc === size - 7) || (cr === size - 7 && cc === 6)) continue;
          for (let dr = -2; dr <= 2; dr++) {
            for (let dc = -2; dc <= 2; dc++) {
              setMod(cr + dr, cc + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
            }
          }
        }
      }

      setMod(size - 8, 8, true);

      for (let i = 0; i < 9; i++) {
        isFunc[8][i] = 1;
        isFunc[i][8] = 1;
      }
      for (let i = 0; i < 8; i++) {
        isFunc[8][size - 1 - i] = 1;
        isFunc[size - 1 - i][8] = 1;
      }

      if (ver >= 7) {
        const vBits = bchVersion(ver);
        for (let i = 0; i < 18; i++) {
          const bit = (vBits >> i) & 1;
          const r = Math.floor(i / 3);
          const c = size - 11 + (i % 3);
          setMod(r, c, bit);
          setMod(c, r, bit);
        }
      }

      let bitIdx = 0;
      const totalBits = fullBytes.length * 8;
      let upward = true;

      for (let col = size - 1; col >= 1; col -= 2) {
        if (col === 6) col--;
        for (let i = 0; i < size; i++) {
          const r = upward ? size - 1 - i : i;
          for (let dx = 0; dx < 2; dx++) {
            const c = col - dx;
            if (!isFunc[r][c]) {
              let bit = 0;
              if (bitIdx < totalBits) {
                bit = (fullBytes[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
                bitIdx++;
              }
              if ((r + c) % 2 === 0) bit ^= 1;
              mat[r][c] = bit;
            }
          }
        }
        upward = !upward;
      }

      const fmt = level === 'H' ? 0x1689 : 0x77c4;
      const fmtBit = (i) => (fmt >> i) & 1;
      for (let i = 0; i <= 5; i++) mat[8][i] = fmtBit(14 - i);
      mat[8][7] = fmtBit(8);
      mat[8][8] = fmtBit(7);
      mat[7][8] = fmtBit(6);
      for (let i = 0; i <= 5; i++) mat[5 - i][8] = fmtBit(5 - i);
      for (let i = 0; i < 8; i++) mat[8][size - 1 - i] = fmtBit(i);
      for (let i = 0; i < 7; i++) mat[size - 1 - i][8] = fmtBit(14 - i);

      return mat;
    }

    function sanitizeHexColor(color, fallback) {
      return typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color) ? color : fallback;
    }

    function renderToCanvas(canvas, text, options = {}) {
      const fg = sanitizeHexColor(options.fgColor, '#000000');
      const bg = sanitizeHexColor(options.bgColor, '#ffffff');
      const logoImg = options.logoImg || null;
      const ecc = logoImg ? 'H' : (options.ecc || 'L');

      const mat = createMatrix(text, ecc);
      const quiet = 4;
      const modules = mat.length + quiet * 2;
      const targetPx = options.targetSize || 240;
      const scale = Math.max(3, Math.floor(targetPx / modules));
      const total = modules * scale;

      canvas.width = total;
      canvas.height = total;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, total, total);
      ctx.fillStyle = fg;
      for (let r = 0; r < mat.length; r++) {
        for (let c = 0; c < mat.length; c++) {
          if (mat[r][c]) {
            ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
          }
        }
      }

      if (logoImg) {
        const logoSize = Math.floor(total * 0.2);
        const pad = Math.max(4, Math.floor(logoSize * 0.12));
        const lx = Math.floor((total - logoSize) / 2);
        const ly = Math.floor((total - logoSize) / 2);
        ctx.fillStyle = bg;
        ctx.fillRect(lx - pad, ly - pad, logoSize + pad * 2, logoSize + pad * 2);
        ctx.drawImage(logoImg, lx, ly, logoSize, logoSize);
      }

      return mat;
    }

    function renderToSvgString(text, options = {}) {
      const fg = sanitizeHexColor(options.fgColor, '#000000');
      const bg = sanitizeHexColor(options.bgColor, '#ffffff');
      const ecc = options.hasLogo ? 'H' : (options.ecc || 'L');
      const mat = createMatrix(text, ecc);
      const quiet = 4;
      const total = mat.length + quiet * 2;

      const parts = [];
      for (let r = 0; r < mat.length; r++) {
        for (let c = 0; c < mat.length; c++) {
          if (mat[r][c]) {
            parts.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
          }
        }
      }

      return (
        `<?xml version="1.0" encoding="UTF-8"?>` +
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="512" height="512" shape-rendering="crispEdges">` +
        `<rect width="${total}" height="${total}" fill="${bg}"/>` +
        `<path d="${parts.join('')}" fill="${fg}"/>` +
        `</svg>`
      );
    }

    return { renderToCanvas, renderToSvgString };
  })();

  // =========================================================================
  // 2. BỘ GIẢI MÃ QR THUẦN JS CỤC BỘ (Version 1-15 + hỗ trợ QR nền tối)
  // =========================================================================
  const SimpleQRScanner = (() => {
    const EXP = new Uint8Array(512);
    const LOG = new Uint8Array(256);
    let gx = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = gx;
      LOG[gx] = i;
      gx = (gx << 1) ^ (gx & 0x80 ? 0x11d : 0);
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];

    const gfMul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
    const gfDiv = (a, b) => (a === 0 ? 0 : EXP[(LOG[a] - LOG[b] + 255) % 255]);

    const FORMAT_CODES = new Uint16Array(32);
    for (let d = 0; d < 32; d++) {
      let rem = d << 10;
      for (let i = 4; i >= 0; i--) {
        if (rem & (1 << (i + 10))) rem ^= 0x537 << i;
      }
      FORMAT_CODES[d] = ((d << 10) | rem) ^ 0x5412;
    }

    const ALIGN_POS = {
      1: [],
      2: [6, 18],
      3: [6, 22],
      4: [6, 26],
      5: [6, 30],
      6: [6, 34],
      7: [6, 22, 38],
      8: [6, 24, 42],
      9: [6, 26, 46],
      10: [6, 28, 50],
      11: [6, 30, 54],
      12: [6, 32, 58],
      13: [6, 34, 62],
      14: [6, 26, 46, 66],
      15: [6, 26, 48, 70]
    };

    const EC_TABLE = {
      1:  { 1: [7,  [[1, 19]]], 0: [10, [[1, 16]]], 3: [13, [[1, 13]]], 2: [17, [[1, 9]]] },
      2:  { 1: [10, [[1, 34]]], 0: [16, [[1, 28]]], 3: [22, [[1, 22]]], 2: [28, [[1, 16]]] },
      3:  { 1: [15, [[1, 55]]], 0: [26, [[1, 44]]], 3: [18, [[2, 17]]], 2: [22, [[2, 13]]] },
      4:  { 1: [20, [[1, 80]]], 0: [18, [[2, 32]]], 3: [26, [[2, 24]]], 2: [16, [[4, 9]]] },
      5:  { 1: [26, [[1, 108]]], 0: [24, [[2, 43]]], 3: [18, [[2, 15], [2, 16]]], 2: [22, [[2, 11], [2, 12]]] },
      6:  { 1: [18, [[2, 68]]], 0: [16, [[4, 27]]], 3: [24, [[4, 19]]], 2: [28, [[4, 15]]] },
      7:  { 1: [20, [[2, 78]]], 0: [18, [[4, 31]]], 3: [18, [[2, 14], [4, 15]]], 2: [26, [[4, 13], [1, 14]]] },
      8:  { 1: [24, [[2, 97]]], 0: [22, [[2, 38], [2, 39]]], 3: [22, [[4, 18], [2, 19]]], 2: [26, [[4, 14], [2, 15]]] },
      9:  { 1: [30, [[2, 116]]], 0: [22, [[3, 36], [2, 37]]], 3: [20, [[4, 16], [4, 17]]], 2: [24, [[4, 12], [4, 13]]] },
      10: { 1: [18, [[2, 68], [2, 69]]], 0: [26, [[4, 43], [1, 44]]], 3: [24, [[6, 19], [2, 20]]], 2: [28, [[6, 15], [2, 16]]] },
      11: { 1: [20, [[4, 81]]], 0: [30, [[1, 50], [4, 51]]], 3: [28, [[4, 22], [4, 23]]], 2: [24, [[3, 12], [8, 13]]] },
      12: { 1: [24, [[2, 92], [2, 93]]], 0: [22, [[6, 36], [2, 37]]], 3: [26, [[4, 20], [6, 21]]], 2: [28, [[7, 14], [4, 15]]] },
      13: { 1: [26, [[4, 107]]], 0: [22, [[8, 37], [1, 38]]], 3: [24, [[8, 20], [4, 21]]], 2: [22, [[12, 11], [4, 12]]] },
      14: { 1: [30, [[3, 115], [1, 116]]], 0: [24, [[4, 40], [5, 41]]], 3: [20, [[11, 16], [5, 17]]], 2: [24, [[11, 12], [5, 13]]] },
      15: { 1: [22, [[5, 87], [1, 88]]], 0: [24, [[5, 41], [5, 42]]], 3: [30, [[5, 24], [7, 25]]], 2: [24, [[11, 12], [7, 13]]] }
    };

    const ALPHANUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

    function popcount(n) {
      let c = 0;
      while (n) { c += n & 1; n >>= 1; }
      return c;
    }

    function rsDecode(codewords, ecLen) {
      const cw = Array.from(codewords);
      const n = cw.length;
      const synd = new Uint8Array(ecLen);
      let hasErr = false;
      for (let i = 0; i < ecLen; i++) {
        let val = 0;
        for (let j = 0; j < n; j++) val = gfMul(val, EXP[i]) ^ cw[j];
        synd[i] = val;
        if (val !== 0) hasErr = true;
      }
      if (!hasErr) return cw.slice(0, n - ecLen);

      let C = [1], B = [1], L = 0, m = 1, b = 1;
      for (let r = 0; r < ecLen; r++) {
        let d = synd[r];
        for (let i = 1; i <= L; i++) d ^= gfMul(C[i], synd[r - i]);
        if (d === 0) {
          m++;
        } else {
          const T = C.slice();
          const coef = gfDiv(d, b);
          while (C.length < B.length + m) C.push(0);
          for (let i = 0; i < B.length; i++) C[i + m] ^= gfMul(coef, B[i]);
          if (2 * L <= r) {
            L = r + 1 - L;
            B = T;
            b = d;
            m = 1;
          } else {
            m++;
          }
        }
      }
      if (L > (ecLen >> 1)) return null;

      const errPos = [];
      for (let pos = 0; pos < n; pos++) {
        const invX = EXP[(255 - pos) % 255];
        let val = 0, p = 1;
        for (let i = 0; i < C.length; i++) {
          val ^= gfMul(C[i], p);
          p = gfMul(p, invX);
        }
        if (val === 0) errPos.push(pos);
      }
      if (errPos.length !== L) return null;

      const omega = new Uint8Array(ecLen);
      for (let i = 0; i < ecLen; i++) {
        let s = 0;
        const lim = Math.min(i + 1, C.length);
        for (let j = 0; j < lim; j++) s ^= gfMul(C[j], synd[i - j]);
        omega[i] = s;
      }

      for (let k = 0; k < errPos.length; k++) {
        const pos = errPos[k];
        const invX = EXP[(255 - pos) % 255];
        const xk = EXP[pos % 255];
        let num = 0, p = 1;
        for (let i = 0; i < ecLen; i++) {
          num ^= gfMul(omega[i], p);
          p = gfMul(p, invX);
        }
        let den = 0;
        p = 1;
        const invX2 = gfMul(invX, invX);
        for (let i = 1; i < C.length; i += 2) {
          den ^= gfMul(C[i], p);
          p = gfMul(p, invX2);
        }
        if (den === 0) return null;
        cw[n - 1 - pos] ^= gfMul(xk, gfDiv(num, den));
      }
      return cw.slice(0, n - ecLen);
    }

    function toGray(rgba, w, h) {
      const gray = new Uint8Array(w * h);
      for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
        gray[i] = (77 * rgba[p] + 150 * rgba[p + 1] + 29 * rgba[p + 2]) >> 8;
      }
      return gray;
    }

    function binarizeGlobal(gray, thresh = 128, invert = false) {
      const bin = new Uint8Array(gray.length);
      for (let i = 0; i < gray.length; i++) {
        const dark = gray[i] < thresh;
        bin[i] = (invert ? !dark : dark) ? 1 : 0;
      }
      return bin;
    }

    function binarizeAdaptive(gray, w, h, invert = false) {
      const block = Math.max(8, Math.floor(Math.min(w, h) / 10));
      const bxCount = Math.ceil(w / block);
      const byCount = Math.ceil(h / block);
      const mins = new Uint8Array(bxCount * byCount);
      const maxs = new Uint8Array(bxCount * byCount);

      for (let by = 0; by < byCount; by++) {
        const y0 = by * block, y1 = Math.min(h, y0 + block);
        for (let bx = 0; bx < bxCount; bx++) {
          const x0 = bx * block, x1 = Math.min(w, x0 + block);
          let mn = 255, mx = 0;
          for (let y = y0; y < y1; y++) {
            const row = y * w;
            for (let x = x0; x < x1; x++) {
              const v = gray[row + x];
              if (v < mn) mn = v;
              if (v > mx) mx = v;
            }
          }
          mins[by * bxCount + bx] = mn;
          maxs[by * bxCount + bx] = mx;
        }
      }

      const bin = new Uint8Array(w * h);
      for (let by = 0; by < byCount; by++) {
        const y0 = by * block, y1 = Math.min(h, y0 + block);
        for (let bx = 0; bx < bxCount; bx++) {
          const x0 = bx * block, x1 = Math.min(w, x0 + block);
          let mn = 255, mx = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const ny = Math.max(0, Math.min(byCount - 1, by + dy));
            for (let dx = -1; dx <= 1; dx++) {
              const nx = Math.max(0, Math.min(bxCount - 1, bx + dx));
              const idx = ny * bxCount + nx;
              if (mins[idx] < mn) mn = mins[idx];
              if (maxs[idx] > mx) mx = maxs[idx];
            }
          }
          const thr = mx - mn > 24 ? (mn + mx) >> 1 : 128;
          for (let y = y0; y < y1; y++) {
            const row = y * w;
            for (let x = x0; x < x1; x++) {
              const dark = gray[row + x] < thr;
              bin[row + x] = (invert ? !dark : dark) ? 1 : 0;
            }
          }
        }
      }
      return bin;
    }

    function checkRatio(c) {
      const total = c[0] + c[1] + c[2] + c[3] + c[4];
      if (total < 7) return false;
      const unit = total / 7;
      const maxVar = unit * 0.6;
      return (
        Math.abs(c[0] - unit) < maxVar &&
        Math.abs(c[1] - unit) < maxVar &&
        Math.abs(c[2] - 3 * unit) < 3 * maxVar &&
        Math.abs(c[3] - unit) < maxVar &&
        Math.abs(c[4] - unit) < maxVar
      );
    }

    function crossCheckVert(bin, w, h, cx, startY, origTotal) {
      const c = [0, 0, 0, 0, 0];
      let y = startY;
      while (y >= 0 && bin[y * w + cx] === 1) { c[2]++; y--; }
      if (y < 0) return null;
      while (y >= 0 && bin[y * w + cx] === 0 && c[1] <= origTotal) { c[1]++; y--; }
      if (y < 0 || c[1] > origTotal) return null;
      while (y >= 0 && bin[y * w + cx] === 1 && c[0] <= origTotal) { c[0]++; y--; }
      if (c[0] > origTotal) return null;

      y = startY + 1;
      while (y < h && bin[y * w + cx] === 1) { c[2]++; y++; }
      if (y >= h) return null;
      while (y < h && bin[y * w + cx] === 0 && c[3] <= origTotal) { c[3]++; y++; }
      if (y >= h || c[3] > origTotal) return null;
      while (y < h && bin[y * w + cx] === 1 && c[4] <= origTotal) { c[4]++; y++; }
      if (c[4] > origTotal) return null;

      const total = c[0] + c[1] + c[2] + c[3] + c[4];
      if (Math.abs(total - origTotal) > origTotal * 0.5 || !checkRatio(c)) return null;
      return { center: y - c[4] - c[3] - c[2] / 2, total };
    }

    function crossCheckHoriz(bin, w, startX, cy, origTotal) {
      const c = [0, 0, 0, 0, 0];
      const row = cy * w;
      let x = startX;
      while (x >= 0 && bin[row + x] === 1) { c[2]++; x--; }
      if (x < 0) return null;
      while (x >= 0 && bin[row + x] === 0 && c[1] <= origTotal) { c[1]++; x--; }
      if (x < 0 || c[1] > origTotal) return null;
      while (x >= 0 && bin[row + x] === 1 && c[0] <= origTotal) { c[0]++; x--; }
      if (c[0] > origTotal) return null;

      x = startX + 1;
      while (x < w && bin[row + x] === 1) { c[2]++; x++; }
      if (x >= w) return null;
      while (x < w && bin[row + x] === 0 && c[3] <= origTotal) { c[3]++; x++; }
      if (x >= w || c[3] > origTotal) return null;
      while (x < w && bin[row + x] === 1 && c[4] <= origTotal) { c[4]++; x++; }
      if (c[4] > origTotal) return null;

      const total = c[0] + c[1] + c[2] + c[3] + c[4];
      if (Math.abs(total - origTotal) > origTotal * 0.5 || !checkRatio(c)) return null;
      return { center: x - c[4] - c[3] - c[2] / 2, total };
    }

    function findFinders(bin, w, h) {
      const clusters = [];
      const step = h > 500 ? 2 : 1;

      for (let y = 0; y < h; y += step) {
        const row = y * w;
        const c = [0, 0, 0, 0, 0];
        let state = 0;

        for (let x = 0; x < w; x++) {
          const dark = bin[row + x] === 1;
          if (dark) {
            if (state % 2 === 1) state++;
            c[state]++;
          } else {
            if (state % 2 === 0) {
              if (state === 4) {
                if (checkRatio(c)) {
                  const total = c[0] + c[1] + c[2] + c[3] + c[4];
                  const estCx = x - c[4] - c[3] - c[2] / 2;
                  const vRes = crossCheckVert(bin, w, h, Math.round(estCx), y, total);
                  if (vRes) {
                    const hRes = crossCheckHoriz(bin, w, Math.round(estCx), Math.round(vRes.center), vRes.total);
                    if (hRes) {
                      const modSize = (vRes.total + hRes.total) / 14;
                      let merged = false;
                      for (let k = 0; k < clusters.length; k++) {
                        const cl = clusters[k];
                        if (
                          Math.abs(cl.x - hRes.center) < modSize * 3.5 &&
                          Math.abs(cl.y - vRes.center) < modSize * 3.5 &&
                          Math.abs(cl.modSize - modSize) < Math.max(2, modSize * 0.5)
                        ) {
                          const n = cl.count + 1;
                          cl.x = (cl.x * cl.count + hRes.center) / n;
                          cl.y = (cl.y * cl.count + vRes.center) / n;
                          cl.modSize = (cl.modSize * cl.count + modSize) / n;
                          cl.count = n;
                          merged = true;
                          break;
                        }
                      }
                      if (!merged) {
                        clusters.push({ x: hRes.center, y: vRes.center, modSize, count: 1 });
                      }
                    }
                  }
                }
                c[0] = c[2]; c[1] = c[3]; c[2] = c[4]; c[3] = 1; c[4] = 0;
                state = 3;
              } else {
                state++;
                c[state]++;
              }
            } else {
              c[state]++;
            }
          }
        }
      }

      clusters.sort((a, b) => b.count - a.count);
      return clusters.slice(0, 15);
    }

    function dist(a, b) {
      return Math.hypot(a.x - b.x, a.y - b.y);
    }

    function findTriplets(clusters) {
      const res = [];
      const n = clusters.length;
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          for (let k = j + 1; k < n; k++) {
            const pts = [clusters[i], clusters[j], clusters[k]];
            const maxM = Math.max(pts[0].modSize, pts[1].modSize, pts[2].modSize);
            const minM = Math.min(pts[0].modSize, pts[1].modSize, pts[2].modSize);
            if (maxM / minM > 1.5) continue;

            const d01 = dist(pts[0], pts[1]);
            const d12 = dist(pts[1], pts[2]);
            const d02 = dist(pts[0], pts[2]);
            let tl, p1, p2, s1, s2, hyp;
            if (d12 >= d01 && d12 >= d02) {
              tl = pts[0]; p1 = pts[1]; p2 = pts[2]; s1 = d01; s2 = d02; hyp = d12;
            } else if (d02 >= d01 && d02 >= d12) {
              tl = pts[1]; p1 = pts[0]; p2 = pts[2]; s1 = d01; s2 = d12; hyp = d02;
            } else {
              tl = pts[2]; p1 = pts[0]; p2 = pts[1]; s1 = d02; s2 = d12; hyp = d01;
            }

            if (s1 < 10 || s2 < 10) continue;
            const legRatio = Math.max(s1, s2) / Math.min(s1, s2);
            const hypRatio = hyp / ((s1 + s2) / 2);
            if (legRatio > 1.35 || Math.abs(hypRatio - Math.SQRT2) > 0.35) continue;

            const cross = (p1.x - tl.x) * (p2.y - tl.y) - (p1.y - tl.y) * (p2.x - tl.x);
            const tr = cross > 0 ? p1 : p2;
            const bl = cross > 0 ? p2 : p1;
            const score = Math.abs(legRatio - 1) + Math.abs(hypRatio - Math.SQRT2);
            res.push({ tl, tr, bl, score });
          }
        }
      }
      res.sort((a, b) => a.score - b.score);
      return res;
    }

    function decodeFormat(bits) {
      let bestD = -1, bestDist = 4;
      for (let d = 0; d < 32; d++) {
        const dVal = popcount(bits ^ FORMAT_CODES[d]);
        if (dVal < bestDist) {
          bestDist = dVal;
          bestD = d;
        }
      }
      return bestD >= 0 ? { ecc: bestD >> 3, mask: bestD & 7, dist: bestDist } : null;
    }

    function unmaskBit(mask, r, c) {
      switch (mask) {
        case 0: return (r + c) % 2 === 0;
        case 1: return r % 2 === 0;
        case 2: return c % 3 === 0;
        case 3: return (r + c) % 3 === 0;
        case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
        case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
        case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
        case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
        default: return false;
      }
    }

    function buildFuncMask(ver, size) {
      const isFunc = Array.from({ length: size }, () => new Uint8Array(size));
      for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) isFunc[r][c] = 1;
      for (let r = 0; r < 9; r++) for (let c = size - 8; c < size; c++) isFunc[r][c] = 1;
      for (let r = size - 8; r < size; r++) for (let c = 0; c < 9; c++) isFunc[r][c] = 1;
      for (let i = 0; i < size; i++) { isFunc[6][i] = 1; isFunc[i][6] = 1; }

      const pos = ALIGN_POS[ver];
      for (let i = 0; i < pos.length; i++) {
        for (let j = 0; j < pos.length; j++) {
          const r = pos[i], c = pos[j];
          if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
          for (let dr = -2; dr <= 2; dr++) {
            for (let dc = -2; dc <= 2; dc++) isFunc[r + dr][c + dc] = 1;
          }
        }
      }

      if (ver >= 7) {
        for (let r = 0; r < 6; r++) {
          for (let c = size - 11; c < size - 8; c++) {
            isFunc[r][c] = 1;
            isFunc[c][r] = 1;
          }
        }
      }
      return isFunc;
    }

    function decodeBitStream(bytes, ver) {
      let bitPos = 0;
      const totalBits = bytes.length * 8;
      const readBits = (n) => {
        if (bitPos + n > totalBits) return -1;
        let val = 0;
        for (let i = 0; i < n; i++) {
          const b = (bytes[bitPos >> 3] >> (7 - (bitPos & 7))) & 1;
          val = (val << 1) | b;
          bitPos++;
        }
        return val;
      };

      const outBytes = [];
      const textParts = [];
      const flushBytes = () => {
        if (outBytes.length > 0) {
          try {
            textParts.push(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(outBytes)));
          } catch {
            textParts.push(new TextDecoder('iso-8859-1').decode(new Uint8Array(outBytes)));
          }
          outBytes.length = 0;
        }
      };

      const numBits = ver <= 9 ? 10 : 12;
      const alphaBits = ver <= 9 ? 9 : 11;
      const byteBits = ver <= 9 ? 8 : 16;

      while (bitPos + 4 <= totalBits) {
        const mode = readBits(4);
        if (mode === 0) break;
        if (mode === 1) {
          flushBytes();
          let count = readBits(numBits);
          if (count < 0) return null;
          while (count >= 3) {
            const v = readBits(10);
            if (v < 0 || v > 999) return null;
            textParts.push(String(v).padStart(3, '0'));
            count -= 3;
          }
          if (count === 2) {
            const v = readBits(7);
            if (v < 0 || v > 99) return null;
            textParts.push(String(v).padStart(2, '0'));
          } else if (count === 1) {
            const v = readBits(4);
            if (v < 0 || v > 9) return null;
            textParts.push(String(v));
          }
        } else if (mode === 2) {
          flushBytes();
          let count = readBits(alphaBits);
          if (count < 0) return null;
          while (count >= 2) {
            const v = readBits(11);
            if (v < 0 || v >= 45 * 45) return null;
            textParts.push(ALPHANUM[Math.floor(v / 45)] + ALPHANUM[v % 45]);
            count -= 2;
          }
          if (count === 1) {
            const v = readBits(6);
            if (v < 0 || v >= 45) return null;
            textParts.push(ALPHANUM[v]);
          }
        } else if (mode === 4) {
          const count = readBits(byteBits);
          if (count < 0) return null;
          for (let i = 0; i < count; i++) {
            const b = readBits(8);
            if (b < 0) return null;
            outBytes.push(b);
          }
        } else if (mode === 7) {
          const b1 = readBits(8);
          if (b1 < 0) return null;
          if ((b1 & 0x80) !== 0) {
            if ((b1 & 0xc0) === 0x80) readBits(8);
            else readBits(16);
          }
        } else {
          return null;
        }
      }
      flushBytes();
      const result = textParts.join('');
      return result.length > 0 ? result : null;
    }

    function tryDecodeMatrix(mat, ver) {
      const size = 4 * ver + 17;

      let f1 = 0;
      for (let i = 0; i <= 5; i++) f1 = (f1 << 1) | mat[8][i];
      f1 = (f1 << 1) | mat[8][7];
      f1 = (f1 << 1) | mat[8][8];
      f1 = (f1 << 1) | mat[7][8];
      for (let i = 5; i >= 0; i--) f1 = (f1 << 1) | mat[i][8];

      let f2 = 0;
      for (let i = 0; i < 7; i++) f2 = (f2 << 1) | mat[size - 1 - i][8];
      for (let i = 7; i >= 0; i--) f2 = (f2 << 1) | mat[8][size - 1 - i];

      const dec1 = decodeFormat(f1);
      const dec2 = decodeFormat(f2);
      const fmt = dec1 && (!dec2 || dec1.dist <= dec2.dist) ? dec1 : dec2;
      if (!fmt) return null;

      const ecSpec = EC_TABLE[ver]?.[fmt.ecc];
      if (!ecSpec) return null;

      const isFunc = buildFuncMask(ver, size);
      const rawBytes = [];
      let curByte = 0, bitCount = 0;
      let upward = true;

      for (let col = size - 1; col >= 1; col -= 2) {
        if (col === 6) col--;
        for (let i = 0; i < size; i++) {
          const r = upward ? size - 1 - i : i;
          for (let dx = 0; dx < 2; dx++) {
            const c = col - dx;
            if (!isFunc[r][c]) {
              let bit = mat[r][c];
              if (unmaskBit(fmt.mask, r, c)) bit ^= 1;
              curByte = (curByte << 1) | bit;
              bitCount++;
              if (bitCount === 8) {
                rawBytes.push(curByte);
                curByte = 0;
                bitCount = 0;
              }
            }
          }
        }
        upward = !upward;
      }

      const [ecLen, groups] = ecSpec;
      const blocks = [];
      for (const [cnt, dc] of groups) {
        for (let i = 0; i < cnt; i++) {
          blocks.push({ data: new Uint8Array(dc), ec: new Uint8Array(ecLen) });
        }
      }

      const maxDc = Math.max(...blocks.map((b) => b.data.length));
      let idx = 0;
      for (let i = 0; i < maxDc; i++) {
        for (const blk of blocks) {
          if (i < blk.data.length) blk.data[i] = rawBytes[idx++];
        }
      }
      for (let i = 0; i < ecLen; i++) {
        for (const blk of blocks) {
          blk.ec[i] = rawBytes[idx++];
        }
      }

      const allData = [];
      for (const blk of blocks) {
        const cw = new Uint8Array(blk.data.length + ecLen);
        cw.set(blk.data);
        cw.set(blk.ec, blk.data.length);
        const fixed = rsDecode(cw, ecLen);
        if (!fixed) return null;
        for (let i = 0; i < fixed.length; i++) allData.push(fixed[i]);
      }

      return decodeBitStream(allData, ver);
    }

    function sampleAndDecode(bin, w, h, trip) {
      const { tl, tr, bl } = trip;
      const modSize = (tl.modSize + tr.modSize + bl.modSize) / 3;
      const avgDist = (dist(tl, tr) + dist(tl, bl)) / 2;
      const estDim = Math.round(avgDist / modSize) + 7;
      const estVer = Math.max(1, Math.min(15, Math.round((estDim - 17) / 4)));

      const candidateVers = [estVer];
      if (estVer > 1) candidateVers.push(estVer - 1);
      if (estVer < 15) candidateVers.push(estVer + 1);

      for (const ver of candidateVers) {
        const dim = 4 * ver + 17;
        const span = dim - 7;
        const mat = Array.from({ length: dim }, () => new Uint8Array(dim));

        for (let r = 0; r < dim; r++) {
          const vr = (r - 3) / span;
          for (let c = 0; c < dim; c++) {
            const vc = (c - 3) / span;
            const fx = Math.round(tl.x + vc * (tr.x - tl.x) + vr * (bl.x - tl.x));
            const fy = Math.round(tl.y + vc * (tr.y - tl.y) + vr * (bl.y - tl.y));
            if (fx >= 0 && fx < w && fy >= 0 && fy < h) {
              mat[r][c] = bin[fy * w + fx];
            }
          }
        }

        const decoded = tryDecodeMatrix(mat, ver);
        if (decoded !== null) return decoded;
      }
      return null;
    }

    function scanImageData(imageData) {
      const { data, width: w, height: h } = imageData;
      const gray = toGray(data, w, h);

      // Thử cả mã QR thường và mã QR nền tối (inverted)
      const passes = [
        () => binarizeGlobal(gray, 128, false),
        () => binarizeAdaptive(gray, w, h, false),
        () => binarizeGlobal(gray, 128, true),
        () => binarizeAdaptive(gray, w, h, true)
      ];

      for (const makeBin of passes) {
        const bin = makeBin();
        const clusters = findFinders(bin, w, h);
        if (clusters.length < 3) continue;
        const triplets = findTriplets(clusters);
        for (let i = 0; i < Math.min(triplets.length, 6); i++) {
          const res = sampleAndDecode(bin, w, h, triplets[i]);
          if (res !== null) return res;
        }
      }
      return null;
    }

    return { scanImageData };
  })();

  // =========================================================================
  // 3. GIAO DIỆN SHADOW DOM (CÁCH LY CSS + CHỐNG XSS + DARK MODE TỰ ĐỘNG)
  // =========================================================================
  const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
  const MAX_IMAGE_DIM = 4096;
  const MAX_SCAN_DIM = 1400; // Thu nhỏ ảnh 4K khi quét để mượt giao diện
  const MAX_HISTORY = 20;
  const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
  const SHORTENER_HOSTS = new Set([
    'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'rb.gy',
    'is.gd', 's.id', 'shorturl.at', 'cutt.ly', 'ow.ly', 'rebrand.ly'
  ]);

  const host = document.createElement('div');
  host.id = '__qr_tool_pro_host__';
  host.style.cssText = 'position:fixed;bottom:18px;right:18px;z-index:2147483646;font-size:14px;';
  // [SECURITY] Closed Shadow DOM ngăn script của trang web đọc dữ liệu trong QR Tool
  const shadow = host.attachShadow({ mode: 'closed' });

  const styleEl = document.createElement('style');
  styleEl.textContent = `
    :host {
      --bg: #ffffff;
      --bg-soft: #f3f4f6;
      --text: #1f2937;
      --text-muted: #6b7280;
      --border: #d1d5db;
      --border-soft: #e5e7eb;
      --primary: #1d4ed8;
      --secondary: #0ea5e9;
      --success: #10b981;
      --dark: #334155;
      --danger: #dc2626;
      --warn-bg: #fef3c7;
      --warn-text: #92400e;
      --badge-bg: #dbeafe;
      --badge-text: #1e40af;
      --shadow: 0 12px 32px rgba(15, 23, 42, 0.22);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    @media (prefers-color-scheme: dark) {
      :host {
        --bg: #0f172a;
        --bg-soft: #1e293b;
        --text: #f1f5f9;
        --text-muted: #94a3b8;
        --border: #334155;
        --border-soft: #1e293b;
        --warn-bg: #451a03;
        --warn-text: #fde68a;
        --badge-bg: #1e3a8a;
        --badge-text: #bfdbfe;
        --shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
      }
    }
    * { box-sizing: border-box; }
    .hidden { display: none !important; }

    .fab {
      width: 44px;
      height: 44px;
      border-radius: 12px;
      border: none;
      background: linear-gradient(135deg, #1d4ed8, #06b6d4);
      color: #ffffff;
      font-weight: 700;
      font-size: 13px;
      cursor: pointer;
      box-shadow: 0 6px 18px rgba(29, 78, 216, 0.35);
      display: flex;
      align-items: center;
      justify-content: center;
      transition: transform 0.15s ease;
    }
    .fab:hover { transform: scale(1.06); }

    .panel-wrap {
      width: 310px;
      background: var(--bg);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 12px;
      box-shadow: var(--shadow);
      padding: 10px;
      margin-bottom: 10px;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 8px;
    }
    .title {
      font-weight: 700;
      font-size: 13.5px;
      letter-spacing: -0.2px;
    }
    .close-btn {
      width: 24px;
      height: 24px;
      border-radius: 6px;
      border: none;
      background: var(--bg-soft);
      color: var(--text-muted);
      cursor: pointer;
      font-size: 15px;
      line-height: 1;
      padding: 0;
    }
    .close-btn:hover { color: var(--text); }

    .tabs {
      display: flex;
      gap: 5px;
      margin-bottom: 10px;
    }
    .tabs button {
      flex: 1;
      padding: 7px 4px;
      border: 1px solid var(--border);
      background: var(--bg-soft);
      color: var(--text);
      cursor: pointer;
      border-radius: 6px;
      font-weight: 600;
      font-size: 12px;
    }
    .tabs button.active {
      background: var(--primary);
      color: #ffffff;
      border-color: var(--primary);
    }

    input[type="text"],
    input[type="password"],
    select {
      width: 100%;
      padding: 7px 9px;
      margin-bottom: 7px;
      border: 1px solid var(--border);
      border-radius: 6px;
      font-size: 13px;
      outline: none;
      background: var(--bg);
      color: var(--text);
    }
    input:focus, select:focus { border-color: var(--primary); }

    .btn, .file-btn, .logo-btn {
      display: block;
      width: 100%;
      padding: 8px;
      margin-bottom: 7px;
      background: var(--primary);
      color: #ffffff;
      border: none;
      border-radius: 6px;
      cursor: pointer;
      text-align: center;
      font-size: 12.5px;
      font-weight: 500;
    }
    .btn:hover, .file-btn:hover, .logo-btn:hover { opacity: 0.92; }
    .btn-secondary { background: var(--secondary); }
    .btn-success { background: var(--success); }
    .btn-dark { background: var(--dark); }
    .btn-danger { background: var(--danger); }
    .btn-ghost {
      background: var(--bg-soft);
      color: var(--text);
      border: 1px solid var(--border);
      width: auto;
      padding: 5px 9px;
      margin-bottom: 0;
      font-size: 12px;
    }

    .row { display: flex; gap: 6px; align-items: center; }
    .row > .btn, .row > .file-btn { flex: 1; margin-bottom: 0; }
    .row > select { width: 105px; flex: 0 0 105px; }
    .row > input { flex: 1; }

    .customize-bar {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 8px;
    }
    .color-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 8px;
      border: 1px solid var(--border);
      border-radius: 6px;
      font-size: 12px;
      cursor: pointer;
      background: var(--bg-soft);
    }
    .color-pill input[type="color"] {
      border: none;
      width: 22px;
      height: 20px;
      padding: 0;
      background: transparent;
      cursor: pointer;
    }
    .logo-btn {
      width: auto;
      padding: 6px 10px;
      margin-bottom: 0;
      background: #475569;
      font-size: 12px;
    }

    #qrcode {
      display: flex;
      justify-content: center;
      margin: 6px 0 9px;
      color: var(--danger);
      font-size: 12px;
      text-align: center;
    }
    #qrcode canvas {
      max-width: 220px;
      height: auto;
      border-radius: 6px;
      background: #ffffff;
    }

    .dropzone {
      border: 1.5px dashed var(--border);
      border-radius: 8px;
      padding: 12px 8px;
      text-align: center;
      font-size: 12px;
      color: var(--text-muted);
      margin-bottom: 8px;
      transition: border-color 0.15s, background 0.15s;
    }
    .dropzone.dragover {
      border-color: var(--primary);
      background: var(--bg-soft);
      color: var(--text);
    }

    #webcam-box { margin: 6px 0 8px; }
    #webcam-video {
      width: 100%;
      border-radius: 6px;
      background: #000000;
      display: block;
      margin-bottom: 6px;
    }

    #scan-result {
      margin-top: 8px;
      padding: 8px;
      background: var(--bg-soft);
      border-radius: 6px;
      word-break: break-all;
      font-size: 12.5px;
    }
    .domain-badge {
      display: inline-block;
      font-size: 11px;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 999px;
      background: var(--badge-bg);
      color: var(--badge-text);
      margin-bottom: 5px;
    }
    .security-note {
      margin-top: 6px;
      padding: 5px 7px;
      border-radius: 5px;
      background: var(--warn-bg);
      font-size: 11.5px;
      color: var(--warn-text);
    }
    .result-actions { display: flex; gap: 6px; margin-top: 8px; }
    .result-actions .btn { margin-bottom: 0; padding: 6px; font-size: 12px; }

    .history-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 6px;
      font-size: 12px;
      color: var(--text-muted);
    }
    #history-list {
      max-height: 250px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .history-item {
      padding: 7px 8px;
      background: var(--bg-soft);
      border: 1px solid var(--border-soft);
      border-radius: 6px;
      font-size: 12px;
    }
    .history-meta {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 4px;
      color: var(--text-muted);
    }
    .history-tag {
      font-size: 10.5px;
      font-weight: 600;
      padding: 1px 6px;
      border-radius: 4px;
      background: var(--badge-bg);
      color: var(--badge-text);
    }
    .history-text { word-break: break-all; margin-bottom: 6px; }
    .history-actions { display: flex; gap: 5px; }
    .history-actions .btn { margin-bottom: 0; padding: 4px 7px; font-size: 11px; }
  `;
  shadow.appendChild(styleEl);

  // Hàm tạo phần tử an toàn (zero HTML string parsing)
  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'className') node.className = v;
      else if (k === 'text') node.textContent = v;
      else node.setAttribute(k, v);
    }
    for (const child of children) {
      if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else if (child) node.appendChild(child);
    }
    return node;
  }

  function makeSelect(id, options) {
    return el(
      'select',
      { id },
      options.map(([val, label]) => el('option', { value: val, text: label }))
    );
  }

  // Xây dựng DOM cho Panel
  const panelWrap = el('div', { className: 'panel-wrap hidden' });

  const closeBtn = el('button', { className: 'close-btn', type: 'button', title: 'Đóng (Alt+Q)', text: '×' });
  const header = el('div', { className: 'header' }, [
    el('span', { className: 'title', text: 'QR Tool Pro' }),
    closeBtn
  ]);

  const tabGen = el('button', { type: 'button', className: 'active', text: 'Tạo QR' });
  const tabScan = el('button', { type: 'button', text: 'Quét QR' });
  const tabHistory = el('button', { type: 'button', text: 'Lịch sử' });
  const tabsBar = el('div', { className: 'tabs' }, [tabGen, tabScan, tabHistory]);

  // --- PANEL TẠO QR ---
  const qrTemplate = makeSelect('qr-template', [
    ['text', 'Link / Văn bản'],
    ['wifi', 'Wi-Fi'],
    ['contact', 'Email / SĐT'],
    ['vcard', 'Danh thiếp (vCard)']
  ]);

  const qrInput = el('input', { type: 'text', maxlength: '520', placeholder: 'Nhập link hoặc văn bản...' });
  const tplText = el('div', {}, [qrInput]);

  const wifiSsid = el('input', { type: 'text', maxlength: '64', placeholder: 'Tên Wi-Fi (SSID)' });
  const wifiPass = el('input', { type: 'password', maxlength: '64', placeholder: 'Mật khẩu' });
  const wifiSec = makeSelect('wifi-sec', [['WPA', 'WPA/WPA2'], ['WEP', 'WEP'], ['nopass', 'Không MK']]);
  const tplWifi = el('div', { className: 'hidden' }, [wifiSsid, el('div', { className: 'row' }, [wifiPass, wifiSec])]);

  const contactType = makeSelect('contact-type', [['tel', 'SĐT'], ['mailto', 'Email']]);
  const contactVal = el('input', { type: 'text', maxlength: '120', placeholder: '0901234567 hoặc email...' });
  const tplContact = el('div', { className: 'hidden' }, [el('div', { className: 'row' }, [contactType, contactVal])]);

  const vcName = el('input', { type: 'text', maxlength: '60', placeholder: 'Họ và tên' });
  const vcPhone = el('input', { type: 'text', maxlength: '30', placeholder: 'Số điện thoại' });
  const vcEmail = el('input', { type: 'text', maxlength: '80', placeholder: 'Email (tùy chọn)' });
  const tplVcard = el('div', { className: 'hidden' }, [vcName, vcPhone, vcEmail]);

  const qrColor = el('input', { type: 'color', value: '#000000' });
  const qrLogoInput = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: '' });
  const btnClearLogo = el('button', { type: 'button', className: 'btn btn-ghost hidden', text: 'Bỏ logo' });
  const customizeBar = el('div', { className: 'customize-bar' }, [
    el('label', { className: 'color-pill' }, [el('span', { text: 'Màu' }), qrColor]),
    el('label', { className: 'logo-btn' }, ['Logo', qrLogoInput]),
    btnClearLogo
  ]);

  const qrcodeBox = el('div', { id: 'qrcode' });
  const btnCopyImg = el('button', { type: 'button', className: 'btn', text: 'Chép ảnh' });
  const btnDownloadPng = el('button', { type: 'button', className: 'btn btn-secondary', text: 'PNG' });
  const btnDownloadSvg = el('button', { type: 'button', className: 'btn btn-dark', text: 'SVG' });
  const genActions = el('div', { className: 'row hidden' }, [btnCopyImg, btnDownloadPng, btnDownloadSvg]);

  const panelGen = el('div', {}, [
    qrTemplate, tplText, tplWifi, tplContact, tplVcard, customizeBar, qrcodeBox, genActions
  ]);

  // --- PANEL QUÉT QR ---
  const dropzone = el('div', { className: 'dropzone', text: 'Kéo thả ảnh vào đây hoặc nhấn Ctrl + V' });
  const btnPaste = el('button', { type: 'button', className: 'btn btn-secondary', text: 'Dán ảnh' });
  const qrFileInput = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: '' });
  const fileLabel = el('label', { className: 'file-btn btn-success' }, ['Chọn ảnh', qrFileInput]);
  const btnWebcam = el('button', { type: 'button', className: 'btn btn-dark', text: 'Quét bằng Webcam' });

  const webcamVideo = el('video', { id: 'webcam-video', autoplay: '', playsinline: '', muted: '' });
  const btnStopWebcam = el('button', { type: 'button', className: 'btn btn-danger', text: 'Tắt Webcam' });
  const webcamBox = el('div', { id: 'webcam-box', className: 'hidden' }, [webcamVideo, btnStopWebcam]);

  const scanResult = el('div', { id: 'scan-result', className: 'hidden' });
  const scanRow = el('div', { className: 'row' }, [btnPaste, fileLabel]);
  scanRow.style.marginBottom = '7px';
  const panelScan = el('div', { className: 'hidden' }, [dropzone, scanRow, btnWebcam, webcamBox, scanResult]);

  // --- PANEL LỊCH SỬ ---
  const historySearch = el('input', { type: 'text', placeholder: 'Tìm trong lịch sử...' });
  const historyCount = el('span', { text: '0 mục' });
  const btnClearHistory = el('button', { type: 'button', className: 'btn btn-ghost', text: 'Xóa tất cả' });
  const historyHead = el('div', { className: 'history-head' }, [historyCount, btnClearHistory]);
  const historyList = el('div', { id: 'history-list' });
  const panelHistory = el('div', { className: 'hidden' }, [historySearch, historyHead, historyList]);

  const hiddenCanvas = el('canvas', { className: 'hidden' });

  panelWrap.append(header, tabsBar, panelGen, panelScan, panelHistory, hiddenCanvas);

  // Nút nổi bật/tắt
  const fab = el('button', { className: 'fab', type: 'button', title: 'QR Tool Pro (Alt+Q)', text: 'QR' });

  shadow.append(panelWrap, fab);
  document.documentElement.appendChild(host);

  // =========================================================================
  // 4. LOGIC ỨNG DỤNG & BẢO MẬT
  // =========================================================================
  let isOpen = false;
  let currentLogoImg = null;
  let currentPayload = '';
  let webcamStream = null;
  let webcamTimer = null;

  const tplGroups = {
    text: tplText,
    wifi: tplWifi,
    contact: tplContact,
    vcard: tplVcard
  };

  function setFabVisibility(visible) {
    fab.classList.toggle('hidden', !visible);
    GM_setValue('showFab', visible);
  }
  setFabVisibility(GM_getValue('showFab', true));

  function openPanel(mode = 'gen', prefillText = null) {
    isOpen = true;
    panelWrap.classList.remove('hidden');
    switchTab(mode);
    if (typeof prefillText === 'string' && prefillText.trim()) {
      qrTemplate.value = 'text';
      updateTemplateVisibility();
      qrInput.value = prefillText.trim().slice(0, 520);
      updateQR();
    } else if (mode === 'gen' && !qrInput.value.trim()) {
      const sel = window.getSelection ? window.getSelection().toString().trim() : '';
      qrInput.value = (sel || window.location.href).slice(0, 520);
      updateQR();
    }
  }

  function closePanel() {
    isOpen = false;
    stopWebcam();
    panelWrap.classList.add('hidden');
  }

  function togglePanel() {
    if (isOpen) closePanel();
    else openPanel('gen');
  }

  fab.addEventListener('click', togglePanel);
  closeBtn.addEventListener('click', closePanel);

  function switchTab(mode) {
    if (mode !== 'scan') stopWebcam();
    tabGen.classList.toggle('active', mode === 'gen');
    tabScan.classList.toggle('active', mode === 'scan');
    tabHistory.classList.toggle('active', mode === 'history');
    panelGen.classList.toggle('hidden', mode !== 'gen');
    panelScan.classList.toggle('hidden', mode !== 'scan');
    panelHistory.classList.toggle('hidden', mode !== 'history');
    if (mode === 'history') renderHistory();
  }

  tabGen.addEventListener('click', () => switchTab('gen'));
  tabScan.addEventListener('click', () => switchTab('scan'));
  tabHistory.addEventListener('click', () => switchTab('history'));

  // Phím tắt Alt + Q để bật/tắt nhanh, Esc để đóng
  window.addEventListener('keydown', (e) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'q') {
      e.preventDefault();
      togglePanel();
    } else if (e.key === 'Escape' && isOpen) {
      closePanel();
    }
  });

  // Menu Tampermonkey
  GM_registerMenuCommand('Mở / Đóng QR Tool (Alt+Q)', togglePanel);
  GM_registerMenuCommand('Tạo QR cho trang này', () => openPanel('gen', window.location.href));
  GM_registerMenuCommand('Tạo QR cho chữ đang chọn', () => {
    const sel = window.getSelection ? window.getSelection().toString().trim() : '';
    openPanel('gen', sel || window.location.href);
  });
  GM_registerMenuCommand('Hiện / Ẩn nút nổi QR', () => {
    setFabVisibility(fab.classList.contains('hidden'));
  });

  // --- LỊCH SỬ (lưu cô lập trong Tampermonkey GM_storage, không dùng localStorage trang web) ---
  function getHistory() {
    const raw = GM_getValue('qrHistory', []);
    return Array.isArray(raw) ? raw : [];
  }

  function addHistory(kind, text) {
    const clean = typeof text === 'string' ? text.trim() : '';
    if (!clean) return;
    const list = getHistory().filter((item) => !(item.kind === kind && item.text === clean));
    list.unshift({ kind, text: clean, ts: Date.now() });
    GM_setValue('qrHistory', list.slice(0, MAX_HISTORY));
  }

  function renderHistory() {
    historyList.replaceChildren();
    const query = historySearch.value.trim().toLowerCase();
    const fullList = getHistory();
    const list = query
      ? fullList.filter((item) => typeof item.text === 'string' && item.text.toLowerCase().includes(query))
      : fullList;

    historyCount.textContent = `${list.length} mục`;

    if (list.length === 0) {
      historyList.appendChild(el('div', { className: 'history-item', text: 'Chưa có lịch sử.' }));
      return;
    }

    list.forEach((item) => {
      const btnCopy = el('button', { type: 'button', className: 'btn', text: 'Chép' });
      btnCopy.addEventListener('click', () => {
        navigator.clipboard.writeText(item.text).then(() => {
          btnCopy.textContent = 'Đã chép';
          setTimeout(() => { btnCopy.textContent = 'Chép'; }, 1000);
        });
      });

      const btnUse = el('button', { type: 'button', className: 'btn btn-secondary', text: 'Tạo QR' });
      btnUse.addEventListener('click', () => openPanel('gen', item.text));

      const btnDel = el('button', { type: 'button', className: 'btn btn-ghost', text: 'Xóa' });
      btnDel.addEventListener('click', () => {
        const updated = getHistory().filter((x) => !(x.ts === item.ts && x.text === item.text));
        GM_setValue('qrHistory', updated);
        renderHistory();
      });

      const card = el('div', { className: 'history-item' }, [
        el('div', { className: 'history-meta' }, [
          el('span', { className: 'history-tag', text: item.kind === 'scan' ? 'Quét' : 'Tạo' }),
          el('span', { text: new Date(item.ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) })
        ]),
        el('div', { className: 'history-text', text: item.text }),
        el('div', { className: 'history-actions' }, [btnCopy, btnUse, btnDel])
      ]);
      historyList.appendChild(card);
    });
  }

  historySearch.addEventListener('input', renderHistory);
  btnClearHistory.addEventListener('click', () => {
    GM_setValue('qrHistory', []);
    renderHistory();
  });

  // --- TẠO MÃ QR ---
  function escapeWifi(val) {
    return String(val || '').replace(/([\\;,:"])/g, '\\$1');
  }

  function buildTemplatePayload() {
    const mode = qrTemplate.value;
    if (mode === 'text') return qrInput.value.trim();
    if (mode === 'wifi') {
      const ssid = wifiSsid.value.trim();
      if (!ssid) return '';
      const sec = wifiSec.value;
      const pass = sec === 'nopass' ? '' : wifiPass.value;
      return `WIFI:T:${sec};S:${escapeWifi(ssid)};P:${escapeWifi(pass)};;`;
    }
    if (mode === 'contact') {
      const val = contactVal.value.trim();
      if (!val) return '';
      return contactType.value === 'tel' ? `tel:${val}` : `mailto:${val}`;
    }
    if (mode === 'vcard') {
      const name = vcName.value.trim();
      const phone = vcPhone.value.trim();
      const email = vcEmail.value.trim();
      if (!name && !phone && !email) return '';
      const lines = ['BEGIN:VCARD', 'VERSION:3.0'];
      if (name) lines.push(`FN:${name}`);
      if (phone) lines.push(`TEL:${phone}`);
      if (email) lines.push(`EMAIL:${email}`);
      lines.push('END:VCARD');
      return lines.join('\n');
    }
    return '';
  }

  function updateTemplateVisibility() {
    const mode = qrTemplate.value;
    Object.entries(tplGroups).forEach(([k, node]) => node.classList.toggle('hidden', k !== mode));
  }

  qrTemplate.addEventListener('change', () => {
    updateTemplateVisibility();
    updateQR();
  });

  [qrInput, wifiSsid, wifiPass, wifiSec, contactType, contactVal, vcName, vcPhone, vcEmail, qrColor].forEach((node) => {
    node.addEventListener('input', updateQR);
  });

  function updateQR() {
    qrcodeBox.replaceChildren();
    const payload = buildTemplatePayload();
    currentPayload = payload;
    if (!payload) {
      genActions.classList.add('hidden');
      return;
    }

    const canvas = document.createElement('canvas');
    try {
      SimpleQR.renderToCanvas(canvas, payload, {
        fgColor: qrColor.value,
        bgColor: '#ffffff',
        logoImg: currentLogoImg,
        targetSize: 220
      });
      qrcodeBox.appendChild(canvas);
      genActions.classList.remove('hidden');
    } catch (err) {
      qrcodeBox.textContent = err instanceof Error ? err.message : 'Không thể tạo mã QR.';
      genActions.classList.add('hidden');
    }
  }

  qrLogoInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!ALLOWED_MIME_TYPES.has(file.type) || file.size > 2 * 1024 * 1024) {
      qrcodeBox.textContent = 'Logo phải là PNG/JPG/WebP dưới 2MB.';
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result !== 'string') return;
      const img = new Image();
      img.onload = () => {
        currentLogoImg = img;
        btnClearLogo.classList.remove('hidden');
        updateQR();
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });

  btnClearLogo.addEventListener('click', () => {
    currentLogoImg = null;
    btnClearLogo.classList.add('hidden');
    updateQR();
  });

  btnCopyImg.addEventListener('click', () => {
    const canvas = qrcodeBox.querySelector('canvas');
    if (!canvas) return;
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        addHistory('gen', currentPayload);
        btnCopyImg.textContent = 'Đã chép!';
        setTimeout(() => { btnCopyImg.textContent = 'Chép ảnh'; }, 1200);
      } catch {
        btnCopyImg.textContent = 'Lỗi chép';
        setTimeout(() => { btnCopyImg.textContent = 'Chép ảnh'; }, 1200);
      }
    }, 'image/png');
  });

  btnDownloadPng.addEventListener('click', () => {
    const canvas = qrcodeBox.querySelector('canvas');
    if (!canvas) return;
    addHistory('gen', currentPayload);
    const link = document.createElement('a');
    link.download = 'qrcode.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
  });

  btnDownloadSvg.addEventListener('click', () => {
    if (!currentPayload) return;
    try {
      const svgText = SimpleQR.renderToSvgString(currentPayload, {
        fgColor: qrColor.value,
        bgColor: '#ffffff',
        hasLogo: Boolean(currentLogoImg)
      });
      addHistory('gen', currentPayload);
      const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.download = 'qrcode.svg';
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      qrcodeBox.textContent = 'Không thể xuất SVG.';
    }
  });

  // --- QUÉT MÃ QR & KIỂM DUYỆT AN TOÀN ---
  function showScanMessage(msg) {
    scanResult.classList.remove('hidden');
    scanResult.replaceChildren();
    scanResult.textContent = msg;
  }

  function parseUrlInfo(text) {
    try {
      const parsed = new URL(text);
      const hostName = parsed.hostname.toLowerCase();
      return {
        host: hostName,
        isHttps: parsed.protocol === 'https:',
        isShortener: SHORTENER_HOSTS.has(hostName)
      };
    } catch {
      return null;
    }
  }

  function showScanResult(rawText) {
    const safeText = typeof rawText === 'string' ? rawText : '';
    addHistory('scan', safeText);

    scanResult.classList.remove('hidden');
    scanResult.replaceChildren();

    const urlInfo = parseUrlInfo(safeText);
    if (urlInfo && urlInfo.host) {
      scanResult.appendChild(el('div', { className: 'domain-badge', text: urlInfo.host }));
    }

    scanResult.appendChild(el('div', { text: safeText }));

    if (urlInfo && urlInfo.isShortener) {
      scanResult.appendChild(
        el('div', { className: 'security-note', text: 'Cảnh báo: Link rút gọn — kiểm tra kỹ trước khi mở.' })
      );
    } else if (urlInfo && !urlInfo.isHttps) {
      scanResult.appendChild(
        el('div', { className: 'security-note', text: 'Liên kết không dùng HTTPS — đã tắt nút mở trực tiếp.' })
      );
    }

    const actions = el('div', { className: 'result-actions' });
    const copyBtn = el('button', { type: 'button', className: 'btn', text: 'Sao chép' });
    copyBtn.addEventListener('click', () => {
      navigator.clipboard.writeText(safeText).then(() => {
        copyBtn.textContent = 'Đã chép!';
        setTimeout(() => { copyBtn.textContent = 'Sao chép'; }, 1200);
      });
    });
    actions.appendChild(copyBtn);

    // [SECURITY] Chỉ mở link https:// và luôn dùng noopener,noreferrer
    if (urlInfo && urlInfo.isHttps) {
      const openBtn = el('button', { type: 'button', className: 'btn btn-success', text: 'Mở HTTPS' });
      openBtn.addEventListener('click', () => {
        window.open(safeText, '_blank', 'noopener,noreferrer');
      });
      actions.appendChild(openBtn);
    }

    scanResult.appendChild(actions);
  }

  async function detectFromCanvas(canvas) {
    if ('BarcodeDetector' in window) {
      try {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        const barcodes = await detector.detect(canvas);
        if (barcodes.length > 0 && typeof barcodes[0].rawValue === 'string') {
          return barcodes[0].rawValue;
        }
      } catch {
        // Fallback sang SimpleQRScanner cục bộ
      }
    }
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return SimpleQRScanner.scanImageData(imageData);
  }

  function decodeImage(dataUrl) {
    showScanMessage('Đang quét...');
    const img = new Image();
    img.onload = async () => {
      if (img.width > MAX_IMAGE_DIM || img.height > MAX_IMAGE_DIM) {
        showScanMessage('Ảnh quá lớn (tối đa 4096px).');
        return;
      }

      try {
        // Thu nhỏ ảnh lớn xuống tối đa 1400px để tránh khựng UI
        const ratio = Math.min(1, MAX_SCAN_DIM / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * ratio));
        const h = Math.max(1, Math.round(img.height * ratio));
        hiddenCanvas.width = w;
        hiddenCanvas.height = h;
        const ctx = hiddenCanvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, w, h);

        const decoded = await detectFromCanvas(hiddenCanvas);
        if (decoded !== null) showScanResult(decoded);
        else showScanMessage('Không tìm thấy mã QR.');
      } catch {
        showScanMessage('Không đọc được ảnh.');
      }
    };
    img.onerror = () => showScanMessage('Tệp ảnh không hợp lệ.');
    img.src = dataUrl;
  }

  function validateAndDecodeBlob(blob) {
    if (!(blob instanceof Blob)) {
      showScanMessage('Dữ liệu ảnh không hợp lệ.');
      return;
    }
    if (blob.type && !ALLOWED_MIME_TYPES.has(blob.type)) {
      showScanMessage('Chỉ hỗ trợ ảnh PNG, JPG hoặc WebP.');
      return;
    }
    if (blob.size > MAX_IMAGE_BYTES) {
      showScanMessage('Ảnh vượt quá giới hạn 10MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') decodeImage(ev.target.result);
    };
    reader.onerror = () => showScanMessage('Lỗi đọc tệp ảnh.');
    reader.readAsDataURL(blob);
  }

  // Nút Dán ảnh
  btnPaste.addEventListener('click', async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => ALLOWED_MIME_TYPES.has(t));
        if (imgType) {
          const blob = await item.getType(imgType);
          validateAndDecodeBlob(blob);
          return;
        }
      }
      showScanMessage('Clipboard chưa có ảnh PNG/JPG/WebP.');
    } catch {
      showScanMessage('Hãy nhấn Ctrl + V để dán ảnh.');
    }
  });

  // Chọn file ảnh
  qrFileInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) validateAndDecodeBlob(file);
    e.target.value = '';
  });

  // Kéo thả ảnh (Drag & Drop)
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) validateAndDecodeBlob(file);
  });

  // Dán ảnh bằng Ctrl + V khi panel đang mở
  window.addEventListener('paste', (e) => {
    if (!isOpen) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (ALLOWED_MIME_TYPES.has(item.type)) {
        const file = item.getAsFile();
        if (!file) return;
        switchTab('scan');
        validateAndDecodeBlob(file);
        break;
      }
    }
  });

  // --- QUÉT BẰNG WEBCAM ---
  function stopWebcam() {
    if (webcamTimer) {
      clearInterval(webcamTimer);
      webcamTimer = null;
    }
    if (webcamStream) {
      webcamStream.getTracks().forEach((t) => t.stop());
      webcamStream = null;
    }
    webcamVideo.srcObject = null;
    webcamBox.classList.add('hidden');
  }

  async function startWebcam() {
    stopWebcam();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showScanMessage('Trình duyệt không hỗ trợ Webcam (yêu cầu trang HTTPS).');
      return;
    }
    try {
      webcamStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false
      });
      webcamVideo.srcObject = webcamStream;
      webcamBox.classList.remove('hidden');
      showScanMessage('Đưa mã QR vào trước camera...');

      const ctx = hiddenCanvas.getContext('2d', { willReadFrequently: true });
      webcamTimer = setInterval(async () => {
        if (webcamVideo.readyState < 2 || webcamVideo.videoWidth === 0) return;
        hiddenCanvas.width = webcamVideo.videoWidth;
        hiddenCanvas.height = webcamVideo.videoHeight;
        ctx.drawImage(webcamVideo, 0, 0);
        try {
          const decoded = await detectFromCanvas(hiddenCanvas);
          if (decoded !== null) {
            stopWebcam();
            showScanResult(decoded);
          }
        } catch {
          // Tiếp tục quét frame kế tiếp
        }
      }, 280);
    } catch {
      showScanMessage('Không mở được Webcam (hãy cấp quyền camera trên trang HTTPS).');
    }
  }

  btnWebcam.addEventListener('click', startWebcam);
  btnStopWebcam.addEventListener('click', stopWebcam);
})();
