#import "warden.h"
#import <AuthenticationServices/AuthenticationServices.h>

static NSData *from_base64url(NSString *text) {
    NSString *plain = [[text stringByReplacingOccurrencesOfString:@"-" withString:@"+"] stringByReplacingOccurrencesOfString:@"_" withString:@"/"];
    return [[NSData alloc] initWithBase64EncodedString:[plain stringByPaddingToLength:(plain.length + 3) / 4 * 4 withString:@"=" startingAtIndex:0] options:0] ?: [NSData data];
}

static ASCredentialServiceIdentifier *site_of(NSDictionary *entry) {
    return [[ASCredentialServiceIdentifier alloc] initWithIdentifier:entry[@"site"] type:ASCredentialServiceIdentifierTypeDomain];
}

/// Replaces what the system suggests above the keyboard. `json` is autofill.Identities.
void warden_save_identities(const uint8_t *json, size_t length) {
    NSDictionary *all = [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:json length:length] options:0 error:nil];
    if (!all) return;
    NSMutableArray<id<ASCredentialIdentity>> *identities = [NSMutableArray array];
    for (NSDictionary *entry in all[@"passwords"]) [identities addObject:[[ASPasswordCredentialIdentity alloc] initWithServiceIdentifier:site_of(entry) user:entry[@"username"] recordIdentifier:entry[@"item_id"]]];
    for (NSDictionary *entry in all[@"codes"]) [identities addObject:[[ASOneTimeCodeCredentialIdentity alloc] initWithServiceIdentifier:site_of(entry) label:entry[@"username"] recordIdentifier:entry[@"item_id"]]];
    for (NSDictionary *entry in all[@"passkeys"])
        [identities addObject:[[ASPasskeyCredentialIdentity alloc] initWithRelyingPartyIdentifier:entry[@"rp_id"] userName:entry[@"username"] credentialID:from_base64url(entry[@"credential_id"]) userHandle:from_base64url(entry[@"user_handle"]) recordIdentifier:entry[@"item_id"]]];
    ASCredentialIdentityStore *store = ASCredentialIdentityStore.sharedStore;
    [store getCredentialIdentityStoreStateWithCompletion:^(ASCredentialIdentityStoreState *state) {
        if (state.enabled) [store replaceCredentialIdentityEntries:identities completion:nil];
    }];
}
