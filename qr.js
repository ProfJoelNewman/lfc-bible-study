/* ==========================================================================
   Minimal Zero-Dependency ISO/IEC 18004 QR Code SVG Generator (Versions 1-10, ECC M)
   Generates crisp offline SVG QR codes for any portal URL.
   ========================================================================== */
(function (global) {
  "use strict";

  // Version tables for ECC Level M: [totalDataBytes, blocks: [[count, dataPerBlock, ecPerBlock], ...], alignCoords]
  const VERSIONS = [
    null,
    { cap: 16, blocks: [[1, 16, 10]], align: [] },
    { cap: 28, blocks: [[1, 28, 16]], align: [6, 18] },
    { cap: 44, blocks: [[1, 44, 26]], align: [6, 22] },
    { cap: 64, blocks: [[2, 32, 18]], align: [6, 26] },
    { cap: 86, blocks: [[2, 43, 24]], align: [6, 30] },
    { cap: 108, blocks: [[4, 27, 16]], align: [6, 34] },
    { cap: 124, blocks: [[4, 31, 18]], align: [6, 22, 38] },
    { cap: 154, blocks: [[2, 38, 22], [2, 39, 22]], align: [6, 24, 42] },
    { cap: 182, blocks: [[3, 36, 22], [2, 37, 22]], align: [6, 26, 46] },
    { cap: 216, blocks: [[4, 43, 26], [1, 44, 26]], align: [6, 28, 50] }
  ];

  // GF(256) arithmetic with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11D;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const rem = new Uint8Array(ecCount);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      for (let j = 0; j < ecCount - 1; j++) rem[j] = rem[j + 1];
      rem[ecCount - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecCount; j++) {
          rem[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return rem;
  }

  function toUtf8Bytes(str) {
    if (typeof TextEncoder !== "undefined") {
      return Array.from(new TextEncoder().encode(str));
    }
    const out = [];
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c < 128) out.push(c);
      else out.push(63);
    }
    return out;
  }

  function pickVersion(byteLen) {
    for (let v = 1; v <= 10; v++) {
      const countBits = v <= 9 ? 8 : 16;
      const totalBits = 4 + countBits + byteLen * 8;
      if (Math.ceil(totalBits / 8) <= VERSIONS[v].cap) return v;
    }
    throw new Error("URL too long for QR V1-10");
  }

  function buildCodewords(bytes, version) {
    const spec = VERSIONS[version];
    const bits = [];
    function pushBits(val, len) {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    }

    // Byte mode indicator (0100)
    pushBits(0b0100, 4);
    pushBits(bytes.length, version <= 9 ? 8 : 16);
    for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

    const maxBits = spec.cap * 8;
    const termLen = Math.min(4, maxBits - bits.length);
    pushBits(0, termLen);
    while (bits.length % 8 !== 0) bits.push(0);

    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      data.push(b);
    }

    const padBytes = [0xEC, 0x11];
    let padIdx = 0;
    while (data.length < spec.cap) {
      data.push(padBytes[padIdx]);
      padIdx ^= 1;
    }

    // Split into RS blocks & interleave
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (const [count, dLen, ecLen] of spec.blocks) {
      for (let c = 0; c < count; c++) {
        const slice = data.slice(offset, offset + dLen);
        offset += dLen;
        dataBlocks.push(slice);
        ecBlocks.push(rsEncode(slice, ecLen));
      }
    }

    const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
    const ecLen = ecBlocks[0].length;
    const result = [];
    for (let i = 0; i < maxDataLen; i++) {
      for (const blk of dataBlocks) {
        if (i < blk.length) result.push(blk[i]);
      }
    }
    for (let i = 0; i < ecLen; i++) {
      for (const ec of ecBlocks) result.push(ec[i]);
    }
    return result;
  }

  function bchFormat(ecBits, mask) {
    const data = (ecBits << 3) | mask;
    let d = data << 10;
    for (let i = 4; i >= 0; i--) {
      if ((d >>> (i + 10)) & 1) d ^= 0x537 << i;
    }
    return ((data << 10) | d) ^ 0x5412;
  }

  function bchVersion(version) {
    let d = version << 12;
    for (let i = 5; i >= 0; i--) {
      if ((d >>> (i + 12)) & 1) d ^= 0x1F25 << i;
    }
    return (version << 12) | d;
  }

  function buildMatrix(version, codewords) {
    const size = version * 4 + 17;
    const grid = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    function setFunc(r, c, val) {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      grid[r][c] = val ? 1 : 0;
      isFunc[r][c] = 1;
    }

    // Finder patterns + separators
    function drawFinder(top, left) {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = top + dr;
          const c = left + dc;
          if (r < 0 || c < 0 || r >= size || c >= size) continue;
          const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          setFunc(r, c, inBox && (onBorder || inCore));
        }
      }
    }
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setFunc(6, i, i % 2 === 0);
      setFunc(i, 6, i % 2 === 0);
    }

    // Alignment patterns
    const coords = VERSIONS[version].align;
    for (const r of coords) {
      for (const c of coords) {
        if (isFunc[r][c]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dist = Math.max(Math.abs(dr), Math.abs(dc));
            setFunc(r + dr, c + dc, dist !== 1);
          }
        }
      }
    }

    // Dark module + reserve format areas
    setFunc(size - 8, 8, 1);
    for (let i = 0; i < 9; i++) {
      if (i !== 6) {
        isFunc[8][i] = 1;
        isFunc[i][8] = 1;
      }
    }
    for (let i = 0; i < 8; i++) {
      isFunc[8][size - 1 - i] = 1;
      isFunc[size - 1 - i][8] = 1;
    }

    // Version info for v >= 7
    if (version >= 7) {
      const vbits = bchVersion(version);
      for (let i = 0; i < 18; i++) {
        const bit = (vbits >>> i) & 1;
        const r = Math.floor(i / 3);
        const c = size - 11 + (i % 3);
        setFunc(r, c, bit);
        setFunc(c, r, bit);
      }
    }

    // Place data bits (2-column zigzag from bottom-right)
    let bitIdx = 0;
    const totalDataBits = codewords.length * 8;
    let upward = true;
    for (let col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col = 5;
      for (let step = 0; step < size; step++) {
        const row = upward ? size - 1 - step : step;
        for (let dx = 0; dx < 2; dx++) {
          const c = col - dx;
          if (!isFunc[row][c]) {
            let bit = 0;
            if (bitIdx < totalDataBits) {
              bit = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
              bitIdx++;
            }
            grid[row][c] = bit;
          }
        }
      }
      upward = !upward;
    }

    // Evaluate all 8 mask patterns
    const maskFns = [
      (r, c) => (r + c) % 2 === 0,
      (r) => r % 2 === 0,
      (_r, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
      (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    ];

    function applyFormat(mat, mask) {
      // ECC M = 00
      const fmt = bchFormat(0b00, mask);
      for (let i = 0; i <= 5; i++) mat[8][i] = (fmt >>> (14 - i)) & 1;
      mat[8][7] = (fmt >>> 8) & 1;
      mat[8][8] = (fmt >>> 7) & 1;
      mat[7][8] = (fmt >>> 6) & 1;
      for (let i = 9; i < 15; i++) mat[14 - i][8] = (fmt >>> (14 - i)) & 1;

      for (let i = 0; i < 8; i++) mat[8][size - 1 - i] = (fmt >>> i) & 1;
      for (let i = 0; i < 7; i++) mat[size - 1 - i][8] = (fmt >>> (14 - i)) & 1;
    }

    function penalty(mat) {
      let score = 0;
      // N1: runs of 5+
      for (let r = 0; r < size; r++) {
        let runR = 1, runC = 1;
        for (let i = 1; i < size; i++) {
          if (mat[r][i] === mat[r][i - 1]) runR++;
          else { if (runR >= 5) score += runR - 2; runR = 1; }
          if (mat[i][r] === mat[i - 1][r]) runC++;
          else { if (runC >= 5) score += runC - 2; runC = 1; }
        }
        if (runR >= 5) score += runR - 2;
        if (runC >= 5) score += runC - 2;
      }
      // N2: 2x2 blocks
      for (let r = 0; r < size - 1; r++) {
        for (let c = 0; c < size - 1; c++) {
          const v = mat[r][c];
          if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) score += 3;
        }
      }
      // N4: dark ratio
      let dark = 0;
      for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) dark += mat[r][c];
      const pct = (dark * 100) / (size * size);
      score += Math.floor(Math.abs(pct - 50) / 5) * 10;
      return score;
    }

    let bestMat = null;
    let bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
      const mat = grid.map((row) => Uint8Array.from(row));
      const fn = maskFns[m];
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (!isFunc[r][c] && fn(r, c)) mat[r][c] ^= 1;
        }
      }
      applyFormat(mat, m);
      const sc = penalty(mat);
      if (sc < bestScore) {
        bestScore = sc;
        bestMat = mat;
      }
    }
    return bestMat;
  }

  function renderSvg(text, options) {
    const opts = options || {};
    const fg = opts.fg || "#171A21";
    const bg = opts.bg || "#FFFFFF";
    const quiet = typeof opts.quiet === "number" ? opts.quiet : 3;

    const bytes = toUtf8Bytes(text);
    const version = pickVersion(bytes.length);
    const codewords = buildCodewords(bytes, version);
    const mat = buildMatrix(version, codewords);
    const n = mat.length;
    const total = n + quiet * 2;

    let path = "";
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (mat[r][c]) {
          path += `M${c + quiet},${r + quiet}h1v1h-1z`;
        }
      }
    }

    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" role="img" aria-label="QR Code for ${text.replace(/"/g, "&quot;")}">` +
      `<rect width="${total}" height="${total}" fill="${bg}"/>` +
      `<path d="${path}" fill="${fg}"/>` +
      `</svg>`
    );
  }

  global.LFCQR = { renderSvg };
})(window);
