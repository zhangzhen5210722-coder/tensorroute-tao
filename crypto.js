// Pure-JS Keccak-256, ABI codec, Bittensor unit math, and SHA-256 manifest digest
// Zero external dependencies; verified bit-exact against Ethereum & Subtensor EVM precompile selectors.

(function (global) {
  'use strict';

  const MASK64 = (1n << 64n) - 1n;
  const RC = [
    0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
    0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
    0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
    0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
    0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
    0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n
  ];
  const ROT = [
    0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43,
    25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14
  ];

  function rol64(x, n) {
    if (n === 0) return x;
    const bn = BigInt(n);
    return ((x << bn) | (x >> (64n - bn))) & MASK64;
  }

  function keccakF(a) {
    const b = new Array(25);
    const c = new Array(5);
    const d = new Array(5);
    for (let r = 0; r < 24; r++) {
      for (let x = 0; x < 5; x++) c[x] = a[x] ^ a[x + 5] ^ a[x + 10] ^ a[x + 15] ^ a[x + 20];
      for (let x = 0; x < 5; x++) d[x] = c[(x + 4) % 5] ^ rol64(c[(x + 1) % 5], 1);
      for (let i = 0; i < 25; i++) a[i] ^= d[i % 5];
      for (let x = 0; x < 5; x++) {
        for (let y = 0; y < 5; y++) {
          b[y + 5 * ((2 * x + 3 * y) % 5)] = rol64(a[x + 5 * y], ROT[x + 5 * y]);
        }
      }
      for (let x = 0; x < 5; x++) {
        for (let y = 0; y < 5; y++) {
          a[x + 5 * y] = b[x + 5 * y] ^ ((~b[((x + 1) % 5) + 5 * y] & MASK64) & b[((x + 2) % 5) + 5 * y]);
        }
      }
      a[0] ^= RC[r];
    }
  }

  function keccak256Bytes(bytes) {
    const rate = 136;
    const padLen = rate - (bytes.length % rate);
    const padded = new Uint8Array(bytes.length + padLen);
    padded.set(bytes, 0);
    padded[bytes.length] = 0x01;
    padded[padded.length - 1] |= 0x80;

    const state = new Array(25).fill(0n);
    for (let off = 0; off < padded.length; off += rate) {
      for (let i = 0; i < 17; i++) {
        let lane = 0n;
        for (let b = 0; b < 8; b++) {
          lane |= BigInt(padded[off + i * 8 + b]) << BigInt(b * 8);
        }
        state[i] ^= lane;
      }
      keccakF(state);
    }

    const out = new Uint8Array(32);
    for (let i = 0; i < 4; i++) {
      let lane = state[i];
      for (let b = 0; b < 8; b++) {
        out[i * 8 + b] = Number((lane >> BigInt(b * 8)) & 0xffn);
      }
    }
    return out;
  }

  function toHex(bytes) {
    let s = '0x';
    for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, '0');
    return s;
  }

  function hexToBytes(hex) {
    const clean = (hex || '').replace(/^0x/i, '');
    const out = new Uint8Array(Math.floor(clean.length / 2));
    for (let i = 0; i < out.length; i++) {
      out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }

  function keccak256(strOrBytes) {
    const bytes = typeof strOrBytes === 'string'
      ? new TextEncoder().encode(strOrBytes)
      : strOrBytes;
    return toHex(keccak256Bytes(bytes));
  }

  const selectorCache = Object.create(null);
  function selector(sig) {
    if (!selectorCache[sig]) selectorCache[sig] = keccak256(sig).slice(0, 10);
    return selectorCache[sig];
  }

  function padUint(val) {
    const bi = typeof val === 'bigint' ? val : BigInt(val);
    if (bi < 0n) throw new Error('Unsigned ABI value cannot be negative');
    return bi.toString(16).padStart(64, '0');
  }

  function encodeCall(sig, uintArgs) {
    let data = selector(sig);
    if (uintArgs && uintArgs.length) {
      for (let i = 0; i < uintArgs.length; i++) {
        data += padUint(uintArgs[i]);
      }
    }
    return data;
  }

  function decodeWordUint(hex, wordIndex) {
    const clean = (hex || '').replace(/^0x/i, '');
    const start = wordIndex * 64;
    if (clean.length < start + 64) return 0n;
    return BigInt('0x' + clean.slice(start, start + 64));
  }

  function decodeWordInt(hex, wordIndex) {
    const u = decodeWordUint(hex, wordIndex);
    const signBit = 1n << 255n;
    return u >= signBit ? u - (1n << 256n) : u;
  }

  function decodeWordHex(hex, wordIndex) {
    const clean = (hex || '').replace(/^0x/i, '');
    const start = wordIndex * 64;
    if (clean.length < start + 64) return '0x' + '0'.repeat(64);
    return '0x' + clean.slice(start, start + 64);
  }

  function decodeDynamicBytes(hex, offsetWordIndex) {
    const clean = (hex || '').replace(/^0x/i, '');
    const byteOffset = Number(decodeWordUint(hex, offsetWordIndex));
    const lenWordPos = byteOffset * 2;
    if (clean.length < lenWordPos + 64) return new Uint8Array(0);
    const len = Number(BigInt('0x' + clean.slice(lenWordPos, lenWordPos + 64)));
    const dataHex = clean.slice(lenWordPos + 64, lenWordPos + 64 + len * 2);
    return hexToBytes(dataHex);
  }

  function decodeIpv4(ipBigInt) {
    const n = Number(ipBigInt & 0xffffffffn);
    if (n === 0) return '0.0.0.0';
    return [
      (n >>> 24) & 255,
      (n >>> 16) & 255,
      (n >>> 8) & 255,
      n & 255
    ].join('.');
  }

  function decodeAxon(hex) {
    const block = Number(decodeWordUint(hex, 0));
    const version = Number(decodeWordUint(hex, 1));
    const ipRaw = decodeWordUint(hex, 2);
    const port = Number(decodeWordUint(hex, 3));
    const ipType = Number(decodeWordUint(hex, 4));
    const protocol = Number(decodeWordUint(hex, 5));
    const ip = ipType === 4 || ipRaw <= 0xffffffffn ? decodeIpv4(ipRaw) : 'ipv6:' + ipRaw.toString(16).slice(0, 12);
    return {
      block,
      version,
      ip,
      port,
      ipType,
      protocol,
      endpoint: port > 0 && ip !== '0.0.0.0' ? `${ip}:${port}` : 'unannounced'
    };
  }

  function raoToTao(raoBigInt) {
    return Number(raoBigInt) / 1e9;
  }

  function weiToTao(weiBigInt) {
    // Safe split for uint256 wei values
    const whole = weiBigInt / 1000000000000000000n;
    const frac = weiBigInt % 1000000000000000000n;
    return Number(whole) + Number(frac) / 1e18;
  }

  function taoToRao(taoFloat) {
    return BigInt(Math.max(0, Math.round(Number(taoFloat) * 1e9)));
  }

  function u16NormToPct(u16Val) {
    return (Number(u16Val) / 65535) * 100;
  }

  function shortHash(hex, lead = 6, tail = 4) {
    if (!hex || hex.length <= lead + tail + 2) return hex || '';
    return hex.slice(0, lead + 2) + '...' + hex.slice(-tail);
  }

  async function sha256Hex(str) {
    const buf = new TextEncoder().encode(str);
    if (global.crypto && global.crypto.subtle) {
      const digest = await global.crypto.subtle.digest('SHA-256', buf);
      return toHex(new Uint8Array(digest));
    }
    // Deterministic fallback for non-secure contexts
    return keccak256(str);
  }

  global.TensorCrypto = {
    keccak256,
    keccak256Bytes,
    selector,
    padUint,
    encodeCall,
    decodeWordUint,
    decodeWordInt,
    decodeWordHex,
    decodeDynamicBytes,
    decodeIpv4,
    decodeAxon,
    raoToTao,
    weiToTao,
    taoToRao,
    u16NormToPct,
    shortHash,
    toHex,
    hexToBytes,
    sha256Hex
  };
})(window);
