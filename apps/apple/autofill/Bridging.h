#import "warden.h"

uint64_t warden_open(const uint8_t *platform, size_t platform_length, const uint8_t *name, size_t name_length, const uint8_t *id, size_t id_length);
uint32_t warden_call(uint64_t handle, uint64_t now_ms, const uint8_t *request, size_t length);
bool warden_reply(uint64_t handle, uint8_t *out, size_t room);

uint64_t warden_folder(uint8_t *out, size_t room);
int32_t warden_key_release(const uint8_t *reason, size_t reason_length, uint8_t *out, size_t room);
uint32_t warden_biometrics(void);
void warden_save_identities(const uint8_t *json, size_t length);
