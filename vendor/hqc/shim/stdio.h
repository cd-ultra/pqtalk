#ifndef PQTALK_STDIO_H
#define PQTALK_STDIO_H
// The reference code has debug print helpers; they are never called, so printf is a no-op.
int printf(const char *fmt, ...);
#endif
