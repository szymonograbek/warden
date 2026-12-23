#import "warden.h"

static NSString *const REPLY = @"warden.reply";

static NSURLSession *session(void) {
    static NSURLSession *made;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        NSURLSessionConfiguration *plain = NSURLSessionConfiguration.ephemeralSessionConfiguration;
        plain.HTTPCookieStorage = nil;
        plain.URLCache = nil;
        plain.timeoutIntervalForRequest = 30;
        made = [NSURLSession sessionWithConfiguration:plain];
    });
    return made;
}

/// Waits for the answer and returns its status, or 0 with the reason as the reply. Headers are
/// lines of name and value in turn.
uint32_t warden_request(const uint8_t *method, size_t method_length, const uint8_t *url, size_t url_length, const uint8_t *headers, size_t headers_length, const uint8_t *body, size_t body_length) {
    NSURL *address = [NSURL URLWithString:take_text(url, url_length)];
    NSMutableDictionary *kept = NSThread.currentThread.threadDictionary;
    kept[REPLY] = @"The server's address is not valid.";
    if (!address) return 0;
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:address];
    request.HTTPMethod = take_text(method, method_length);
    if (body_length > 0) request.HTTPBody = [NSData dataWithBytes:body length:body_length];
    NSArray<NSString *> *lines = [take_text(headers, headers_length) componentsSeparatedByString:@"\n"];
    for (NSUInteger i = 0; i + 1 < lines.count; i += 2) [request setValue:lines[i + 1] forHTTPHeaderField:lines[i]];
    dispatch_semaphore_t answered = dispatch_semaphore_create(0);
    __block uint32_t status = 0;
    __block NSString *reply = nil;
    [[session() dataTaskWithRequest:request completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        reply = error ? error.localizedDescription : take_text(data.bytes, data.length);
        if (!error) status = (uint32_t)((NSHTTPURLResponse *)response).statusCode;
        dispatch_semaphore_signal(answered);
    }] resume];
    dispatch_semaphore_wait(answered, DISPATCH_TIME_FOREVER);
    kept[REPLY] = reply;
    return status;
}

uint64_t warden_reply_text(uint8_t *out, size_t room) {
    NSMutableDictionary *kept = NSThread.currentThread.threadDictionary;
    uint64_t length = give_text(kept[REPLY], out, room);
    if (out && length <= room && length > 0) [kept removeObjectForKey:REPLY];
    return length;
}
