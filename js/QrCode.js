/**
 * QrCode.js
 * Lightweight self-contained pure-JS QR code generator (Byte Mode, EC Level L).
 * Renders crisp, scannable QR codes onto a <canvas> element with zero external deps.
 */

const QR_CAPACITIES_L = [0, 17, 32, 53, 78, 106, 134, 154, 192, 230, 271];
const QR_TOTAL_CODEWORDS = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
const QR_EC_PER_BLOCK = [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18];
const QR_BLOCKS = [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4];
const QR_ALIGN_POS = [
  [], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
  [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
];

export function drawQrCodeToCanvas(canvas, text) {
  const ctx = canvas.getContext('2d');
  const bytes = new TextEncoder().encode(text);

  let version = 1;
  while (version < QR_CAPACITIES_L.length && bytes.length > QR_CAPACITIES_L[version]) {
    version++;
  }
  if (version >= QR_CAPACITIES_L.length) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#111111';
    ctx.font = '12px monospace';
    ctx.fillText('URL too long for QR', 12, canvas.height / 2);
    return;
  }

  const matrix = buildQrMatrix(bytes, version);
  const n = matrix.length;
  const quiet = 2;
  const total = n + quiet * 2;
  const scale = Math.floor(canvas.width / total);
  const offset = Math.floor((canvas.width - n * scale) / 2);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000000';

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) {
        ctx.fillRect(offset + c * scale, offset + r * scale, scale, scale);
      }
    }
  }
}

function buildQrMatrix(bytes, version) {
  const size = version * 4 + 17;
  const grid = Array.from({ length: size }, () => Array(size).fill(null));
  const reserved = Array.from({ length: size }, () => Array(size).fill(false));

  const placeFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        grid[r][c] = inOuter && (onBorder || inCore);
        reserved[r][c] = true;
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i++) {
    const bit = i % 2 === 0;
    grid[6][i] = bit;
    reserved[6][i] = true;
    grid[i][6] = bit;
    reserved[i][6] = true;
  }

  const align = QR_ALIGN_POS[version];
  for (const ar of align) {
    for (const ac of align) {
      if (reserved[ar][ac]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const val = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
          grid[ar + dr][ac + dc] = val;
          reserved[ar + dr][ac + dc] = true;
        }
      }
    }
  }

  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8][i] = true;
      reserved[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][size - 1 - i] = true;
    reserved[size - 1 - i][8] = true;
  }
  grid[size - 8][8] = true;
  reserved[size - 8][8] = true;

  if (version >= 7) {
    const verBits = getVersionInfoBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = ((verBits >> i) & 1) === 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      grid[r][c] = bit;
      reserved[r][c] = true;
      grid[c][r] = bit;
      reserved[c][r] = true;
    }
  }

  const codewords = encodeQrCodewords(bytes, version);
  let bitIdx = 0;
  let up = true;

  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < size; i++) {
      const r = up ? size - 1 - i : i;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (reserved[r][c]) continue;
        const byteVal = codewords[bitIdx >> 3] ?? 0;
        const bit = ((byteVal >> (7 - (bitIdx & 7))) & 1) === 1;
        grid[r][c] = ((r + c) % 2 === 0) ? !bit : bit;
        bitIdx++;
      }
    }
    up = !up;
  }

  const fmt = 0b111011111000100;
  for (let i = 0; i < 15; i++) {
    const bit = ((fmt >> (14 - i)) & 1) === 1;
    if (i < 6) grid[8][i] = bit;
    else if (i < 8) grid[8][i + 1] = bit;
    else grid[8][size - 15 + i] = bit;

    if (i < 8) grid[size - 1 - i][8] = bit;
    else if (i < 9) grid[7][8] = bit;
    else grid[14 - i][8] = bit;
  }

  return grid;
}

function encodeQrCodewords(bytes, version) {
  const totalCw = QR_TOTAL_CODEWORDS[version];
  const ecPerBlock = QR_EC_PER_BLOCK[version];
  const blocks = QR_BLOCKS[version];
  const dataCwTotal = totalCw - ecPerBlock * blocks;

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  pushBits(0b0100, 4);
  pushBits(bytes.length, version >= 10 ? 16 : 8);
  for (const b of bytes) pushBits(b, 8);

  const maxBits = dataCwTotal * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    dataBytes.push(v);
  }
  const pads = [0xec, 0x11];
  let p = 0;
  while (dataBytes.length < dataCwTotal) {
    dataBytes.push(pads[p++ % 2]);
  }

  const shortBlockLen = Math.floor(dataCwTotal / blocks);
  const extraBlocks = dataCwTotal % blocks;
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;

  for (let b = 0; b < blocks; b++) {
    const len = shortBlockLen + (b >= blocks - extraBlocks ? 1 : 0);
    const slice = dataBytes.slice(offset, offset + len);
    offset += len;
    dataBlocks.push(slice);
    ecBlocks.push(computeRsEc(slice, ecPerBlock));
  }

  const result = [];
  const maxBlockLen = shortBlockLen + (extraBlocks > 0 ? 1 : 0);
  for (let i = 0; i < maxBlockLen; i++) {
    for (let b = 0; b < blocks; b++) {
      if (i < dataBlocks[b].length) result.push(dataBlocks[b][i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (let b = 0; b < blocks; b++) {
      result.push(ecBlocks[b][i]);
    }
  }
  return result;
}

function computeRsEc(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const msg = new Uint8Array(data.length + ecLen);
  msg.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = msg[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        msg[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return Array.from(msg.slice(data.length));
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    poly = polyMul(poly, [1, gfPow(2, i)]);
  }
  return poly;
}

function polyMul(a, b) {
  const res = new Array(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      res[i + j] ^= gfMul(a[i], b[j]);
    }
  }
  return res;
}

function gfMul(x, y) {
  let r = 0;
  while (y > 0) {
    if (y & 1) r ^= x;
    x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
    y >>= 1;
  }
  return r;
}

function gfPow(base, exp) {
  let r = 1;
  for (let i = 0; i < exp; i++) r = gfMul(r, base);
  return r;
}

function getVersionInfoBits(ver) {
  let d = ver << 12;
  const g = 0b1111100100101;
  for (let i = 17; i >= 12; i--) {
    if ((d >> i) & 1) d ^= g << (i - 12);
  }
  return (ver << 12) | d;
}
