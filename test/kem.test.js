import test from 'node:test';
import assert from 'node:assert/strict';
import * as kem from '../src/crypto/kem.js';
import { makeIdentity } from '../src/crypto/identity.js';
import { newIdentityDH, newSignedPrekeys, newOneTimePrekeys, publicBundle, initiate, respond } from '../src/crypto/pqxdh.js';
import { initAlice, initBob, encrypt, decrypt, setSuite, sessionSuites } from '../src/crypto/ratchet.js';
import { createEphemeral, makeHello, verifyHello, encapsulateTo, decapsulateFrom, deriveRoot } from '../src/crypto/handshake.js';
import { PairSession } from '../src/crypto/session.js';
import { randomBytes, bytesToHex } from '../src/crypto/prim.js';

await kem.ready();
const { ML_KEM, ML_KEM_HQC } = kem;
const hex = bytesToHex;

test('both suites: roundtrip, tagged sizes, implicit rejection, suite mismatch', () => {
  const want = { [ML_KEM]: [1569, 1569], [ML_KEM_HQC]: [1 + 1568 + 4514, 1 + 1568 + 8978] };
  for (const s of [ML_KEM, ML_KEM_HQC]) {
    const k = kem.keygen(s);
    assert.equal(k.publicKey[0], s);
    assert.equal(k.publicKey.length, want[s][0]);
    const { cipherText, sharedSecret } = kem.encapsulate(k.publicKey);
    assert.equal(cipherText.length, want[s][1]);
    assert.equal(hex(kem.decapsulate(cipherText, k.secretKey)), hex(sharedSecret));
    const bad = cipherText.slice(); bad[bad.length - 5] ^= 1; // in the HQC part for suite 2
    assert.notEqual(hex(kem.decapsulate(bad, k.secretKey)), hex(sharedSecret));
  }
  const a = kem.keygen(ML_KEM), b = kem.keygen(ML_KEM_HQC);
  assert.throws(() => kem.decapsulate(kem.encapsulate(a.publicKey).cipherText, b.secretKey), /mismatch/);
  assert.throws(() => kem.checkPublicKey(a.publicKey.slice(1)), /public key/);
  assert.throws(() => kem.checkPublicKey(new Uint8Array([3, ...a.publicKey.slice(1)])), /public key/);
});

test('suite 2 depends on BOTH halves: corrupting either half of the ciphertext changes the secret', () => {
  const k = kem.keygen(ML_KEM_HQC);
  const { cipherText, sharedSecret } = kem.encapsulate(k.publicKey);
  for (const i of [10, 1569 + 10]) {
    const bad = cipherText.slice(); bad[i] ^= 0x80;
    assert.notEqual(hex(kem.decapsulate(bad, k.secretKey)), hex(sharedSecret));
  }
});

function device(suite) {
  const identity = makeIdentity(randomBytes(32));
  const keys = { ikx: newIdentityDH(identity), ...newSignedPrekeys(identity, Date.now(), suite), opks: newOneTimePrekeys(1, 3) };
  return { identity, keys };
}

for (const bundleSuite of [ML_KEM, ML_KEM_HQC]) {
  test(`PQXDH + ratchet with a suite-${bundleSuite} prekey, then switching the ratchet to HQC mid-session`, () => {
    const A = device(ML_KEM), B = device(bundleSuite), psk = randomBytes(32);
    const them = { ik: Buffer.from(B.identity.pk).toString('base64url'), bundle: publicBundle(B.keys), opk: { id: 1, pub: B.keys.opks[0].pub } };
    const a = initiate({ identity: A.identity, ikx: A.keys.ikx }, them, psk, 'inv');
    const b = respond({ identity: B.identity }, B.keys, { spk: () => B.keys.spk, pqspk: () => B.keys.pqspk, opk: (id) => B.keys.opks.find((o) => o.id === id) }, a.pre, psk);
    assert.equal(hex(a.sk), hex(b.sk));
    let alice = initAlice(a.sk, a.ad, a.theirSpk, a.theirPq), bob = initBob(b.sk, b.ad, B.keys.spk, B.keys.pqspk);
    const send = (st, t) => { const r = encrypt(st, t); return [r.state, r.msg]; };
    const recv = (st, m) => { const r = decrypt(st, m); return [r.state, r.plaintext]; };
    let m, pt;
    [alice, m] = send(alice, 'hi'); [bob, pt] = recv(bob, m); assert.equal(pt, 'hi');
    // Only Alice turns HQC on. After one exchange both live ratchet keys she generates are suite 2,
    // and the HQC secret is in the shared root key, so Bob's keys follow once he turns it on too.
    alice = setSuite(alice, ML_KEM_HQC);
    [bob, m] = send(bob, 'yo'); [alice, pt] = recv(alice, m); assert.equal(pt, 'yo');
    assert.equal(sessionSuites(alice)[0], ML_KEM_HQC);
    [alice, m] = send(alice, 'hqc now'); assert.equal(Buffer.from(m.h.kpk, 'base64url')[0], ML_KEM_HQC);
    [bob, pt] = recv(bob, m); assert.equal(pt, 'hqc now');
    bob = setSuite(bob, ML_KEM_HQC);
    [bob, m] = send(bob, 'me too'); [alice, pt] = recv(alice, m);
    [alice, m] = send(alice, 'both'); [bob, pt] = recv(bob, m); assert.equal(pt, 'both');
    [bob, m] = send(bob, 'ack'); [alice, pt] = recv(alice, m); assert.equal(pt, 'ack'); // Alice now holds Bob's new key
    assert.deepEqual(sessionSuites(alice), [ML_KEM_HQC, ML_KEM_HQC]);
    assert.deepEqual(sessionSuites(bob), [ML_KEM_HQC, ML_KEM_HQC]);
    // Tampering with the HQC part of a header's KEM ciphertext breaks decryption without corrupting state.
    [bob, m] = send(bob, 'x');
    const kct = Buffer.from(m.h.kct, 'base64url'); kct[kct.length - 3] ^= 1;
    assert.throws(() => decrypt(alice, { ...m, h: { ...m.h, kct: kct.toString('base64url') } }));
    [alice, pt] = recv(alice, m); assert.equal(pt, 'x');
    // Switching back off works the same way.
    alice = setSuite(alice, ML_KEM); bob = setSuite(bob, ML_KEM);
    [alice, m] = send(alice, 'a'); [bob] = recv(bob, m); [bob, m] = send(bob, 'b'); [alice] = recv(alice, m);
    [alice, m] = send(alice, 'c'); [bob, pt] = recv(bob, m); assert.equal(pt, 'c');
    [bob, m] = send(bob, 'd'); [alice] = recv(alice, m);
    assert.deepEqual(sessionSuites(alice), [ML_KEM, ML_KEM]);
  });
}

test('voice-room handshake and PQ re-key with mixed suites (one peer on HQC)', () => {
  const roomId = 'r1', psk = randomBytes(32);
  const peer = (id, suite) => { const identity = makeIdentity(randomBytes(32)); const eph = createEphemeral(suite); const hello = makeHello({ roomId, peerId: id, nick: id, identity, eph }); return { id, suite, identity, eph, hello }; };
  const A = peer('a', ML_KEM_HQC), B = peer('b', ML_KEM);
  const hA = verifyHello(roomId, A.hello), hB = verifyHello(roomId, B.hello);
  const eAB = encapsulateTo({ roomId, myId: 'a', myHelloHash: hA.hash, identity: A.identity, peer: hB });
  const eBA = encapsulateTo({ roomId, myId: 'b', myHelloHash: hB.hash, identity: B.identity, peer: hA });
  const dA = decapsulateFrom({ roomId, myId: 'a', myHelloHash: hA.hash, eph: A.eph, peer: hB, msg: eBA.msg });
  const dB = decapsulateFrom({ roomId, myId: 'b', myHelloHash: hB.hash, eph: B.eph, peer: hA, msg: eAB.msg });
  const rA = deriveRoot({ psk, myId: 'a', peerId: 'b', eph: A.eph, peerHello: hB, myHelloHash: hA.hash, myCt: eAB.ct, mySs: eAB.ss, theirCt: dA.ct, theirSs: dA.ss });
  const rB = deriveRoot({ psk, myId: 'b', peerId: 'a', eph: B.eph, peerHello: hA, myHelloHash: hB.hash, myCt: eBA.ct, mySs: eBA.ss, theirCt: dB.ct, theirSs: dB.ss });
  assert.equal(hex(rA.root), hex(rB.root));
  const sA = new PairSession(rA.root, rA.iAmLo, ML_KEM_HQC), sB = new PairSession(rB.root, rB.iAmLo, ML_KEM);
  const [lo, hi] = rA.iAmLo ? [sA, sB] : [sB, sA];
  const rk1 = lo.startRekey(); const { reply, commit } = hi.answerRekey(rk1); commit(); lo.finishRekey(reply);
  assert.equal(hi.decrypt(lo.encrypt({ hi: 1 })).hi, 1);
});
