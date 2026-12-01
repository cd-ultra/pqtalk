// Minimal stand-in for liboqs <oqs/sha3.h>: just the incremental SHA3/SHAKE calls the HQC reference
// code uses, backed by keccak.c. Verified end to end by the HQC known-answer test (test/hqc.test.js).
#ifndef PQTALK_OQS_SHA3_H
#define PQTALK_OQS_SHA3_H
#include <stddef.h>
#include <stdint.h>
typedef struct { uint64_t s[25]; size_t pos; size_t rate; uint8_t pad; } pqt_keccak;
typedef struct { pqt_keccak ctx[1]; } OQS_SHA3_shake256_inc_ctx;
typedef struct { pqt_keccak ctx[1]; } OQS_SHA3_sha3_256_inc_ctx;
typedef struct { pqt_keccak ctx[1]; } OQS_SHA3_sha3_512_inc_ctx;
void OQS_SHA3_shake256_inc_init(OQS_SHA3_shake256_inc_ctx *s);
void OQS_SHA3_shake256_inc_absorb(OQS_SHA3_shake256_inc_ctx *s, const uint8_t *in, size_t n);
void OQS_SHA3_shake256_inc_finalize(OQS_SHA3_shake256_inc_ctx *s);
void OQS_SHA3_shake256_inc_squeeze(uint8_t *out, size_t n, OQS_SHA3_shake256_inc_ctx *s);
void OQS_SHA3_shake256_inc_ctx_release(OQS_SHA3_shake256_inc_ctx *s);
void OQS_SHA3_sha3_256_inc_init(OQS_SHA3_sha3_256_inc_ctx *s);
void OQS_SHA3_sha3_256_inc_absorb(OQS_SHA3_sha3_256_inc_ctx *s, const uint8_t *in, size_t n);
void OQS_SHA3_sha3_256_inc_finalize(uint8_t *out, OQS_SHA3_sha3_256_inc_ctx *s);
void OQS_SHA3_sha3_256_inc_ctx_release(OQS_SHA3_sha3_256_inc_ctx *s);
void OQS_SHA3_sha3_512_inc_init(OQS_SHA3_sha3_512_inc_ctx *s);
void OQS_SHA3_sha3_512_inc_absorb(OQS_SHA3_sha3_512_inc_ctx *s, const uint8_t *in, size_t n);
void OQS_SHA3_sha3_512_inc_finalize(uint8_t *out, OQS_SHA3_sha3_512_inc_ctx *s);
void OQS_SHA3_sha3_512_inc_ctx_release(OQS_SHA3_sha3_512_inc_ctx *s);
#endif
