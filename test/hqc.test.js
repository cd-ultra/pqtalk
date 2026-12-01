import test from 'node:test';
import assert from 'node:assert/strict';
import { shake256 } from '@noble/hashes/sha3.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { loadHqc, hqc3, _setRandom } from '../src/crypto/hqc.js';

// liboqs 0.16.0 tests/KATs/kem/kats.json → "HQC-3".all: sha256 of the full 100-vector KAT file that
// liboqs's kat_kem prints. Reproducing it byte for byte proves our wasm build matches upstream.
const HQC3_KAT_ALL = 'afe6382bfec5426317ca6c986731433fafb95bc08cc6d0b273c3736fcd8b3205';

// liboqs's HQC KAT PRNG: SHAKE256(entropy || [personalization] || 0x00), squeezed.
const prng = () => {
  let st;
  return {
    seed(e) { st = shake256.create({}); st.update(e); st.update(new Uint8Array([0])); },
    read: (n) => st.xof(n),
    save: () => st.clone(),
    restore(s) { st = s; },
  };
};

test('HQC-3 wasm matches the liboqs known-answer tests (all 100 vectors)', async () => {
  await loadHqc();
  const k = hqc3(), p = prng();
  p.seed(Uint8Array.from({ length: 48 }, (_, i) => i));
  _setRandom((n) => p.read(n));
  const hex = (b) => bytesToHex(b).toUpperCase();
  let out = '';
  try {
    for (let count = 0; count < 100; count++) {
      const seed = p.read(48);
      out += `count = ${count}\nseed = ${hex(seed)}\n`;
      const saved = p.save();
      p.seed(seed);
      const { publicKey, secretKey } = k.keygen();
      out += `pk = ${hex(publicKey)}\nsk = ${hex(secretKey)}\n`;
      const { cipherText, sharedSecret } = k.encapsulate(publicKey);
      out += `ct = ${hex(cipherText)}\nss = ${hex(sharedSecret)}\n`;
      if (count !== 99) out += '\n';
      assert.deepEqual(k.decapsulate(cipherText, secretKey), sharedSecret);
      p.restore(saved);
    }
  } finally { _setRandom(null); }
  assert.equal(bytesToHex(sha256(new TextEncoder().encode(out))), HQC3_KAT_ALL);
});

test('HQC-3 with real randomness: roundtrip, sizes, implicit rejection', async () => {
  await loadHqc();
  const k = hqc3();
  assert.deepEqual(k.lengths, { publicKey: 4514, secretKey: 4602, cipherText: 8978, sharedSecret: 32 });
  const a = k.keygen(), b = k.keygen();
  assert.notDeepEqual(a.publicKey, b.publicKey);
  const { cipherText, sharedSecret } = k.encapsulate(a.publicKey);
  assert.deepEqual(k.decapsulate(cipherText, a.secretKey), sharedSecret);
  const bad = cipherText.slice(); bad[100] ^= 1;
  assert.notDeepEqual(k.decapsulate(bad, a.secretKey), sharedSecret);
  assert.notDeepEqual(k.decapsulate(cipherText, b.secretKey), sharedSecret);
});
