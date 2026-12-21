const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecCount) {
  let poly = [1];
  for (let i = 0; i < ecCount; i++) {
    const factor = [1, GF_EXP[i]];
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      for (let k = 0; k < factor.length; k++) {
        next[j + k] ^= gfMul(poly[j], factor[k]);
      }
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(data.length + ecCount);
  res.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 1; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

// Versions 1..5 at EC Level L (single Reed-Solomon block, 8-bit byte count)
const QR_VERSIONS = [
  { version: 1, size: 21, dataBytes: 19, ecBytes: 7, maxPayload: 17, align: [] },
  { version: 2, size: 25, dataBytes: 34, ecBytes: 10, maxPayload: 32, align: [6, 18] },
  { version: 3, size: 29, dataBytes: 55, ecBytes: 15, maxPayload: 53, align: [6, 22] },
  { version: 4, size: 33, dataBytes: 80, ecBytes: 20, maxPayload: 78, align: [6, 26] },
  { version: 5, size: 37, dataBytes: 108, ecBytes: 26, maxPayload: 106, align: [6, 30] },
];

function chooseVersion(byteLen) {
  return QR_VERSIONS.find((v) => byteLen <= v.maxPayload) || QR_VERSIONS[QR_VERSIONS.length - 1];
}

function encodeDataCodewords(bytes, cfg) {
  const usable = bytes.slice(0, cfg.maxPayload);
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(usable.length, 8);
  for (const b of usable) {
    pushBits(b, 8);
  }

  const maxBits = cfg.dataBytes * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j++) val = (val << 1) | bits[i + j];
    codewords.push(val);
  }

  const pad = [0xec, 0x11];
  let padIdx = 0;
  while (codewords.length < cfg.dataBytes) {
    codewords.push(pad[padIdx % 2]);
    padIdx++;
  }

  const dataArr = Uint8Array.from(codewords);
  const ecArr = rsRemainder(dataArr, cfg.ecBytes);
  const full = new Uint8Array(dataArr.length + ecArr.length);
  full.set(dataArr);
  full.set(ecArr, dataArr.length);
  return full;
}

function createMatrix(size) {
  return Array.from({ length: size }, () => new Int8Array(size).fill(-1));
}

function placeFinder(modules, reserved, row, col) {
  const n = modules.length;
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      const rr = row + r;
      const cc = col + c;
      if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
      const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
      const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
      const isCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      modules[rr][cc] = inOuter && (isBorder || isCenter) ? 1 : 0;
      reserved[rr][cc] = 1;
    }
  }
}

function placeAlignment(modules, reserved, centerR, centerC) {
  for (let r = -2; r <= 2; r++) {
    for (let c = -2; c <= 2; c++) {
      const rr = centerR + r;
      const cc = centerC + c;
      if (reserved[rr][cc]) return;
    }
  }
  for (let r = -2; r <= 2; r++) {
    for (let c = -2; c <= 2; c++) {
      const rr = centerR + r;
      const cc = centerC + c;
      const dark = Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0);
      modules[rr][cc] = dark ? 1 : 0;
      reserved[rr][cc] = 1;
    }
  }
}

function setupFunctionPatterns(cfg) {
  const n = cfg.size;
  const modules = createMatrix(n);
  const reserved = createMatrix(n);
  for (let i = 0; i < n; i++) reserved[i].fill(0);

  placeFinder(modules, reserved, 0, 0);
  placeFinder(modules, reserved, 0, n - 7);
  placeFinder(modules, reserved, n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    const val = i % 2 === 0 ? 1 : 0;
    if (!reserved[6][i]) {
      modules[6][i] = val;
      reserved[6][i] = 1;
    }
    if (!reserved[i][6]) {
      modules[i][6] = val;
      reserved[i][6] = 1;
    }
  }

  // Dark module
  modules[4 * cfg.version + 9][8] = 1;
  reserved[4 * cfg.version + 9][8] = 1;

  // Alignment patterns
  for (const r of cfg.align) {
    for (const c of cfg.align) {
      placeAlignment(modules, reserved, r, c);
    }
  }

  // Reserve format info cells
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8][i] = 1;
      reserved[i][8] = 1;
    }
  }
  for (let i = n - 8; i < n; i++) {
    reserved[8][i] = 1;
    reserved[i][8] = 1;
  }

  return { modules, reserved };
}

function placeCodewords(modules, reserved, codewords) {
  const n = modules.length;
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let dir = -1;

  for (let col = n - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < n; step++) {
      const r = dir === -1 ? n - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (reserved[r][c]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          bit = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        modules[r][c] = bit;
      }
    }
    dir = -dir;
  }
}

function maskCondition(mask, r, c) {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function writeFormatInfo(modules, mask) {
  const n = modules.length;
  const data = (0b01 << 3) | mask; // EC Level L = 01
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
  }
  const fmt = ((data << 10) | rem) ^ 0x5412;

  for (let i = 0; i < 15; i++) {
    const bit = (fmt >> i) & 1;
    if (i < 6) modules[8][i] = bit;
    else if (i < 8) modules[8][i + 1] = bit;
    else modules[8][n - 15 + i] = bit;

    if (i < 8) modules[n - 1 - i][8] = bit;
    else if (i < 9) modules[15 - i][8] = bit;
    else modules[14 - i][8] = bit;
  }
}

function scorePenalty(modules) {
  const n = modules.length;
  let penalty = 0;

  for (let r = 0; r < n; r++) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < n; c++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  for (let c = 0; c < n; c++) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < n; r++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  return penalty;
}

export function generateQrSvg(text) {
  const bytes = new TextEncoder().encode(String(text || 'https://mesgly.artheid.workers.dev'));
  const cfg = chooseVersion(bytes.length);
  const codewords = encodeDataCodewords(bytes, cfg);
  const { modules: base, reserved } = setupFunctionPatterns(cfg);
  placeCodewords(base, reserved, codewords);

  let bestMatrix = null;
  let bestScore = Infinity;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = base.map((row) => Int8Array.from(row));
    for (let r = 0; r < cfg.size; r++) {
      for (let c = 0; c < cfg.size; c++) {
        if (!reserved[r][c] && maskCondition(mask, r, c)) {
          candidate[r][c] ^= 1;
        }
      }
    }
    writeFormatInfo(candidate, mask);
    const score = scorePenalty(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMatrix = candidate;
    }
  }

  const quiet = 2;
  const dim = cfg.size + quiet * 2;
  const rects = [];
  for (let r = 0; r < cfg.size; r++) {
    for (let c = 0; c < cfg.size; c++) {
      if (bestMatrix[r][c] === 1) {
        rects.push(`<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1"/>`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges" role="img" aria-label="QR Code"><rect width="${dim}" height="${dim}" fill="#ffffff"/><g fill="#070709">${rects.join('')}</g></svg>`;
}
