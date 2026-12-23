#pragma once
#import <Foundation/Foundation.h>
#include <stdbool.h>
#include <stdint.h>

/// Copies the text when it fits and returns its length either way.
static inline uint64_t give_text(NSString *text, uint8_t *out, size_t room) {
    NSData *bytes = [text ?: @"" dataUsingEncoding:NSUTF8StringEncoding];
    if (out && bytes.length <= room) memcpy(out, bytes.bytes, bytes.length);
    return bytes.length;
}

static inline NSString *take_text(const uint8_t *bytes, size_t length) {
    return [[NSString alloc] initWithBytes:bytes length:length encoding:NSUTF8StringEncoding] ?: @"";
}

bool warden_is_debug(void);

/// A value the build puts in Info.plist, or nil when this build is signed without it.
static inline NSString *build_value(NSString *key) {
    NSString *value = [NSBundle.mainBundle objectForInfoDictionaryKey:key];
    return value.length > 0 ? value : nil;
}
