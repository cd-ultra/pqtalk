// Post-quantum KEM suites. Every public key, secret key and ciphertext starts with a one-byte suite
// tag, so a key says what it is and either suite can be used anywhere a KEM is used (PQXDH prekeys,
// the Double Ratchet's KEM braid, voice-room handshakes and re-keys).
//
//   1  ML-KEM-1024                    (FIPS 203, lattice)  ← default
//   2  ML-KEM-1024 + HQC-3            (adds a code-based KEM, forthcoming FIPS 207)
//
// Suite 2 is a hedge: if structured lattices (Module-LWE) ever fall, HQC still protects the secret.
// The two shared secrets are combined with SHA3-256 over both secrets and both ciphertexts, the
// standard combiner that stays IND-CCA secure as long as either KEM is.
//
// Every key exchange in PQTalk also mixes in X25519, so suite 1 is already "X25519 + ML-KEM-1024"
// and suite 2 is "X25519 + ML-KEM-1024 + HQC-3".
import { ml_kem1024 } from '@noble/post-quantum/ml-kem.js';
import { sha3_256 } from '@noble/hashes/sha3.js';
import { concatBytes, utf8 } from './prim.js';
import { loadHqc, hqc3 } from './hqc.js';

export const ML_KEM = 1;
export const ML_KEM_HQC = 2;

/** Suite used for new keys unless a chat asks for more. Flip to ML_KEM_HQC to make HQC the default. */
export const DEFAULT_SUITE = ML_KEM;

const ML = ml_kem1024;
const mlLen = { pk: 1568, sk: 3168, ct: 1568 };
const hqLen = { pk: 4514, sk: 4602, ct: 8978 };

export const SUITE_NAMES = { [ML_KEM]: 'ML-KEM-1024', [ML_KEM_HQC]: 'ML-KEM-1024 + HQC-3' };
const sizes = {
  [ML_KEM]: { pk: 1 + mlLen.pk, sk: 1 + mlLen.sk, ct: 1 + mlLen.ct },
  [ML_KEM_HQC]: { pk: 1 + mlLen.pk + hqLen.pk, sk: 1 + mlLen.sk + hqLen.sk, ct: 1 + mlLen.ct + hqLen.ct },
};

/** Make sure everything a suite needs is loaded (HQC is a lazily loaded wasm module). */
export async function ready() { await loadHqc(); }

export const isSuite = (s) => s === ML_KEM || s === ML_KEM_HQC;
const tagged = (s, ...parts) => concatBytes(new Uint8Array([s]), ...parts);

function parse(bytes, kind) {
  const s = bytes?.[0];
  if (!isSuite(s) || bytes.length !== sizes[s][kind]) throw new Error(`bad KEM ${kind === 'pk' ? 'public key' : kind === 'ct' ? 'ciphertext' : 'secret key'}`);
  const m = mlLen[kind];
  return { s, ml: bytes.subarray(1, 1 + m), hq: s === ML_KEM_HQC ? bytes.subarray(1 + m) : null };
}

/** Validate a peer's public key (throws if malformed). Returns its suite. */
export const checkPublicKey = (pk) => parse(pk, 'pk').s;
export const checkCiphertext = (ct) => parse(ct, 'ct').s;

const combine = (s, ssMl, ssHq, ctMl, ctHq) =>
  sha3_256(concatBytes(utf8('pqtalk-kem-v3'), new Uint8Array([s]), ssMl, ssHq, ctMl, ctHq));

export function keygen(suite = DEFAULT_SUITE) {
  if (!isSuite(suite)) throw new Error('unknown KEM suite');
  const a = ML.keygen();
  if (suite === ML_KEM) return { publicKey: tagged(suite, a.publicKey), secretKey: tagged(suite, a.secretKey) };
  const b = hqc3().keygen();
  return { publicKey: tagged(suite, a.publicKey, b.publicKey), secretKey: tagged(suite, a.secretKey, b.secretKey) };
}

export function encapsulate(publicKey) {
  const { s, ml, hq } = parse(publicKey, 'pk');
  const a = ML.encapsulate(ml);
  if (s === ML_KEM) return { cipherText: tagged(s, a.cipherText), sharedSecret: combine(s, a.sharedSecret, new Uint8Array(0), a.cipherText, new Uint8Array(0)) };
  const b = hqc3().encapsulate(hq);
  return { cipherText: tagged(s, a.cipherText, b.cipherText), sharedSecret: combine(s, a.sharedSecret, b.sharedSecret, a.cipherText, b.cipherText) };
}

export function decapsulate(cipherText, secretKey) {
  const c = parse(cipherText, 'ct'), k = parse(secretKey, 'sk');
  if (c.s !== k.s) throw new Error('KEM suite mismatch');
  const a = ML.decapsulate(c.ml, k.ml);
  if (c.s === ML_KEM) return combine(c.s, a, new Uint8Array(0), c.ml, new Uint8Array(0));
  const b = hqc3().decapsulate(c.hq, k.hq);
  return combine(c.s, a, b, c.ml, c.hq);
}
