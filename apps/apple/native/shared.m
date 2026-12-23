#import "warden.h"

bool warden_is_debug(void) { return [build_value(@"WardenConfiguration") isEqualToString:@"Debug"]; }

/// The folder shared with the AutoFill extension, or the app's own when the build has no app group.
uint64_t warden_folder(uint8_t *out, size_t room) {
    NSString *group = build_value(@"WardenAppGroup");
    NSURL *shared = group ? [NSFileManager.defaultManager containerURLForSecurityApplicationGroupIdentifier:group] : nil;
    NSURL *own = [NSFileManager.defaultManager URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask].firstObject;
    return give_text([(shared ?: own) URLByAppendingPathComponent:@"Warden"].path, out, room);
}
