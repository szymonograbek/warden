#import "warden.h"
#import <LocalAuthentication/LocalAuthentication.h>
#import <Security/Security.h>

enum { KEY_MISSING = -1, KEY_REFUSED = -2 };

static NSMutableDictionary *key_query(void) {
    NSMutableDictionary *query = [@{
        (id)kSecClass : (id)kSecClassGenericPassword,
        (id)kSecAttrService : @"com.ograbek.warden.vault-key",
        (id)kSecAttrAccount : @"vault",
        (id)kSecUseDataProtectionKeychain : @YES,
    } mutableCopy];
    NSString *group = build_value(@"WardenKeychainGroup");
    if (group) query[(id)kSecAttrAccessGroup] = group;
    return query;
}

void warden_key_forget(void) { SecItemDelete((__bridge CFDictionaryRef)key_query()); }

int32_t warden_key_keep(const uint8_t *key, size_t length) {
    warden_key_forget();
    if (![[LAContext new] canEvaluatePolicy:LAPolicyDeviceOwnerAuthenticationWithBiometrics error:nil]) return KEY_MISSING;
    SecAccessControlRef access = SecAccessControlCreateWithFlags(NULL, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, kSecAccessControlBiometryCurrentSet, NULL);
    if (!access) return KEY_MISSING;
    NSMutableDictionary *item = key_query();
    item[(id)kSecAttrAccessControl] = (__bridge_transfer id)access;
    item[(id)kSecValueData] = [NSData dataWithBytes:key length:length];
    return SecItemAdd((__bridge CFDictionaryRef)item, NULL) == errSecSuccess ? 0 : KEY_MISSING;
}

/// Returns the key's length. Blocks until the person answers, so it runs off the main thread.
int32_t warden_key_release(const uint8_t *reason, size_t reason_length, uint8_t *out, size_t room) {
    LAContext *context = [LAContext new];
    context.localizedFallbackTitle = @"";
    dispatch_semaphore_t answered = dispatch_semaphore_create(0);
    __block bool allowed = false;
    [context evaluatePolicy:LAPolicyDeviceOwnerAuthenticationWithBiometrics localizedReason:take_text(reason, reason_length) reply:^(BOOL success, NSError *error) {
        allowed = success;
        dispatch_semaphore_signal(answered);
    }];
    dispatch_semaphore_wait(answered, DISPATCH_TIME_FOREVER);
    if (!allowed) return KEY_REFUSED;
    NSMutableDictionary *query = key_query();
    query[(id)kSecReturnData] = @YES;
    query[(id)kSecUseAuthenticationContext] = context;
    CFTypeRef found = NULL;
    OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &found);
    NSData *key = (__bridge_transfer NSData *)found;
    if (status == errSecUserCanceled || status == errSecAuthFailed) return KEY_REFUSED;
    if (status != errSecSuccess || key.length > room) return KEY_MISSING;
    memcpy(out, key.bytes, key.length);
    return (int32_t)key.length;
}

/// 1 for Touch ID and 2 for Face ID, when one can open the key kept here. 0 otherwise.
uint32_t warden_biometrics(void) {
    LAContext *context = [LAContext new];
    if (![context canEvaluatePolicy:LAPolicyDeviceOwnerAuthenticationWithBiometrics error:nil]) return 0;
    uint32_t kind = context.biometryType == LABiometryTypeFaceID ? 2 : 1;
    LAContext *silent = [LAContext new];
    silent.interactionNotAllowed = YES;
    NSMutableDictionary *query = key_query();
    query[(id)kSecUseAuthenticationContext] = silent;
    OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, NULL);
    return status == errSecSuccess || status == errSecInteractionNotAllowed ? kind : 0;
}
