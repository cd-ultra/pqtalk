#ifndef PQTALK_OQS_RAND_H
#define PQTALK_OQS_RAND_H
#include <stddef.h>
#include <stdint.h>
// Provided by JavaScript (crypto.getRandomValues), imported as env.randombytes.
__attribute__((import_module("env"), import_name("randombytes"))) void OQS_randombytes(uint8_t *out, size_t n);
#endif
