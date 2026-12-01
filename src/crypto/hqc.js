// HQC-3 (NIST's code-based backup KEM, forthcoming FIPS 207) via a small WebAssembly build of the
// reference implementation in liboqs (see vendor/hqc/build.sh). Loaded lazily: only chats that turn
// on the HQC layer pay for the ~30 KB module.
//
// The API mirrors @noble/post-quantum's ML-KEM objects (keygen / encapsulate / decapsulate) so the
// suite layer in kem.js can treat both the same way. Call `await loadHqc()` once before use.

let mod = null, loading = null, rng = null;

const defaultRng = (n) => crypto.getRandomValues(new Uint8Array(n));

async function instantiate() {
  const { default: b64 } = await import('./hqc3-wasm.js');
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const { instance } = await WebAssembly.instantiate(bin, {
    env: {
      randombytes(ptr, n) {
        const out = new Uint8Array(instance.exports.memory.buffer, ptr, n);
        // getRandomValues caps a call at 64 KiB; HQC only ever asks for a few dozen bytes.
        out.set((rng ?? defaultRng)(n));
      },
    },
  });
  const x = instance.exports;
  const [PK, SK, CT, SS] = [0, 1, 2, 3].map((i) => x.sizes(i));
  const view = (off, len) => new Uint8Array(x.memory.buffer, x.buf() + off, len);
  const pk = () => view(0, PK), sk = () => view(PK, SK), ct = () => view(PK + SK, CT), ss = () => view(PK + SK + CT, SS);
  const done = (r) => { x.wipe(); return r; };
  return {
    lengths: { publicKey: PK, secretKey: SK, cipherText: CT, sharedSecret: SS },
    keygen() {
      if (x.keypair() !== 0) throw new Error('HQC keygen failed');
      return done({ publicKey: pk().slice(), secretKey: sk().slice() });
    },
    encapsulate(publicKey) {
      if (publicKey.length !== PK) throw new Error('bad HQC public key');
      pk().set(publicKey);
      if (x.encaps() !== 0) throw new Error('HQC encapsulation failed');
      return done({ cipherText: ct().slice(), sharedSecret: ss().slice() });
    },
    decapsulate(cipherText, secretKey) {
      if (cipherText.length !== CT || secretKey.length !== SK) throw new Error('bad HQC ciphertext or key');
      ct().set(cipherText); sk().set(secretKey);
      // Like ML-KEM, a bad ciphertext decapsulates to an unrelated pseudorandom secret (implicit rejection).
      x.decaps();
      return done(ss().slice());
    },
  };
}

/** Load the module (idempotent). */
export function loadHqc() { return (loading ??= instantiate().then((m) => (mod = m))); }

/** The loaded HQC-3 object, or throws if loadHqc() hasn't finished. */
export function hqc3() { if (!mod) throw new Error('HQC not loaded'); return mod; }

/** Tests only: route HQC's randomness through a deterministic generator (null restores the default). */
export function _setRandom(fn) { rng = fn; }
