// Keccak-f[1600] sponge (FIPS 202) + the libc bits a freestanding wasm build needs.
#include <stddef.h>
#include <stdint.h>
#include "oqs/sha3.h"

int printf(const char *fmt, ...) { (void)fmt; return 0; }
void *memcpy(void *d, const void *s, size_t n) { uint8_t *a = d; const uint8_t *b = s; while (n--) *a++ = *b++; return d; }
void *memmove(void *d, const void *s, size_t n) {
  uint8_t *a = d; const uint8_t *b = s;
  if (a < b) while (n--) *a++ = *b++; else { a += n; b += n; while (n--) *--a = *--b; }
  return d;
}
void *memset(void *d, int c, size_t n) { uint8_t *a = d; while (n--) *a++ = (uint8_t)c; return d; }
int memcmp(const void *x, const void *y, size_t n) {
  const uint8_t *a = x, *b = y; for (; n; n--, a++, b++) if (*a != *b) return *a - *b; return 0;
}

static const uint64_t RC[24] = {
  0x0000000000000001ULL, 0x0000000000008082ULL, 0x800000000000808aULL, 0x8000000080008000ULL,
  0x000000000000808bULL, 0x0000000080000001ULL, 0x8000000080008081ULL, 0x8000000000008009ULL,
  0x000000000000008aULL, 0x0000000000000088ULL, 0x0000000080008009ULL, 0x000000008000000aULL,
  0x000000008000808bULL, 0x800000000000008bULL, 0x8000000000008089ULL, 0x8000000000008003ULL,
  0x8000000000008002ULL, 0x8000000000000080ULL, 0x000000000000800aULL, 0x800000008000000aULL,
  0x8000000080008081ULL, 0x8000000000008080ULL, 0x0000000080000001ULL, 0x8000000080008008ULL };
static const unsigned ROT[25] = { 0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14 };
#define ROL(x, n) ((n) ? (((x) << (n)) | ((x) >> (64 - (n)))) : (x))

static void f1600(uint64_t *A) {
  uint64_t B[25], C[5], D[5];
  for (int r = 0; r < 24; r++) {
    for (int x = 0; x < 5; x++) C[x] = A[x] ^ A[x + 5] ^ A[x + 10] ^ A[x + 15] ^ A[x + 20];
    for (int x = 0; x < 5; x++) D[x] = C[(x + 4) % 5] ^ ROL(C[(x + 1) % 5], 1);
    for (int i = 0; i < 25; i++) A[i] ^= D[i % 5];
    for (int x = 0; x < 5; x++) for (int y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = ROL(A[x + 5 * y], ROT[x + 5 * y]);
    for (int x = 0; x < 5; x++) for (int y = 0; y < 5; y++) A[x + 5 * y] = B[x + 5 * y] ^ (~B[(x + 1) % 5 + 5 * y] & B[(x + 2) % 5 + 5 * y]);
    A[0] ^= RC[r];
  }
}
static void xor_byte(pqt_keccak *k, size_t i, uint8_t b) { k->s[i / 8] ^= (uint64_t)b << (8 * (i % 8)); }
static uint8_t get_byte(const pqt_keccak *k, size_t i) { return (uint8_t)(k->s[i / 8] >> (8 * (i % 8))); }
static void k_init(pqt_keccak *k, size_t rate, uint8_t pad) { memset(k, 0, sizeof *k); k->rate = rate; k->pad = pad; }
static void k_absorb(pqt_keccak *k, const uint8_t *in, size_t n) {
  while (n--) { xor_byte(k, k->pos++, *in++); if (k->pos == k->rate) { f1600(k->s); k->pos = 0; } }
}
static void k_finalize(pqt_keccak *k) {
  xor_byte(k, k->pos, k->pad); xor_byte(k, k->rate - 1, 0x80); f1600(k->s); k->pos = 0;
}
static void k_squeeze(pqt_keccak *k, uint8_t *out, size_t n) {
  while (n--) { if (k->pos == k->rate) { f1600(k->s); k->pos = 0; } *out++ = get_byte(k, k->pos++); }
}
static void k_wipe(pqt_keccak *k) { volatile uint8_t *p = (volatile uint8_t *)k; for (size_t i = 0; i < sizeof *k; i++) p[i] = 0; }

void OQS_SHA3_shake256_inc_init(OQS_SHA3_shake256_inc_ctx *s) { k_init(s->ctx, 136, 0x1f); }
void OQS_SHA3_shake256_inc_absorb(OQS_SHA3_shake256_inc_ctx *s, const uint8_t *in, size_t n) { k_absorb(s->ctx, in, n); }
void OQS_SHA3_shake256_inc_finalize(OQS_SHA3_shake256_inc_ctx *s) { k_finalize(s->ctx); }
void OQS_SHA3_shake256_inc_squeeze(uint8_t *out, size_t n, OQS_SHA3_shake256_inc_ctx *s) { k_squeeze(s->ctx, out, n); }
void OQS_SHA3_shake256_inc_ctx_release(OQS_SHA3_shake256_inc_ctx *s) { k_wipe(s->ctx); }
void OQS_SHA3_sha3_256_inc_init(OQS_SHA3_sha3_256_inc_ctx *s) { k_init(s->ctx, 136, 0x06); }
void OQS_SHA3_sha3_256_inc_absorb(OQS_SHA3_sha3_256_inc_ctx *s, const uint8_t *in, size_t n) { k_absorb(s->ctx, in, n); }
void OQS_SHA3_sha3_256_inc_finalize(uint8_t *out, OQS_SHA3_sha3_256_inc_ctx *s) { k_finalize(s->ctx); k_squeeze(s->ctx, out, 32); }
void OQS_SHA3_sha3_256_inc_ctx_release(OQS_SHA3_sha3_256_inc_ctx *s) { k_wipe(s->ctx); }
void OQS_SHA3_sha3_512_inc_init(OQS_SHA3_sha3_512_inc_ctx *s) { k_init(s->ctx, 72, 0x06); }
void OQS_SHA3_sha3_512_inc_absorb(OQS_SHA3_sha3_512_inc_ctx *s, const uint8_t *in, size_t n) { k_absorb(s->ctx, in, n); }
void OQS_SHA3_sha3_512_inc_finalize(uint8_t *out, OQS_SHA3_sha3_512_inc_ctx *s) { k_finalize(s->ctx); k_squeeze(s->ctx, out, 64); }
void OQS_SHA3_sha3_512_inc_ctx_release(OQS_SHA3_sha3_512_inc_ctx *s) { k_wipe(s->ctx); }

// --- exports: a fixed scratch area so JS can pass buffers without a malloc ---
#include "api.h"
static uint8_t BUF[CRYPTO_PUBLICKEYBYTES + CRYPTO_SECRETKEYBYTES + CRYPTO_CIPHERTEXTBYTES + CRYPTO_BYTES];
__attribute__((export_name("buf"))) uint8_t *pqt_buf(void) { return BUF; }
__attribute__((export_name("sizes"))) uint32_t pqt_sizes(uint32_t i) {
  const uint32_t s[4] = { CRYPTO_PUBLICKEYBYTES, CRYPTO_SECRETKEYBYTES, CRYPTO_CIPHERTEXTBYTES, CRYPTO_BYTES }; return s[i & 3];
}
// Layout: [pk | sk | ct | ss]
#define PK BUF
#define SK (BUF + CRYPTO_PUBLICKEYBYTES)
#define CT (SK + CRYPTO_SECRETKEYBYTES)
#define SS (CT + CRYPTO_CIPHERTEXTBYTES)
__attribute__((export_name("keypair"))) int pqt_keypair(void) { return crypto_kem_keypair(PK, SK); }
__attribute__((export_name("encaps"))) int pqt_encaps(void) { return crypto_kem_enc(CT, SS, PK); }
__attribute__((export_name("decaps"))) int pqt_decaps(void) { return crypto_kem_dec(SS, CT, SK); }
__attribute__((export_name("wipe"))) void pqt_wipe(void) { volatile uint8_t *p = BUF; for (size_t i = 0; i < sizeof BUF; i++) p[i] = 0; }
