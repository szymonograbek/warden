export type LoginSummary = { id: string; name: string; username: string; has_code: boolean; asks_password: boolean };
export type PasskeySite = { rp_id: string; origin: string; related_origins?: string };
export type PasskeySummary = { id: string; credential_id: string; name: string; username: string; asks_password: boolean };
export type SecondStep = { step: 'authenticator' | 'email' | 'yubikey' | 'unsupported'; address?: string };
export type LoginSecrets = { username: string; password: string; code?: string; code_seconds_left?: number };
export type SaveOffer = { offer: 'none' } | { offer: 'new' } | { offer: 'update'; login: LoginSummary };
export type Status = { signed_in: boolean; unlocked: boolean; server?: string; email?: string; items?: number; unreadable?: number };
export type Assertion = { credential_id: string; authenticator_data: string; signature: string; user_handle: string; client_data: string };
export type Attestation = { credential_id: string; attestation_object: string; authenticator_data: string; public_key: string; client_data: string };

type Done = { done: true };
type Place = { address: string; top: string };
type MasterPassword = { master_password?: string };

/** Each command of `apps/bridge`, as `[what it takes, what it answers]`. */
export type Commands = {
  status: [object, Status];
  load: [{ account: string }, Done];
  sign_in: [{ server: string; email: string; password: string; code?: string; step?: string }, Done | { second_steps: SecondStep[] }];
  unlock: [{ password: string }, Done];
  unlock_with_key: [{ key: string }, Done];
  key: [object, { key: string }];
  browser_link: [object, { link: string }];
  lock: [object, Done];
  sync: [object, Done];
  logins: [Place, { logins: LoginSummary[] }];
  search: [{ text: string }, { logins: LoginSummary[] }];
  fill: [{ id: string; chosen?: boolean } & Place & MasterPassword, LoginSecrets];
  generate_password: [{ length: number }, { password: string }];
  save_offer: [{ username: string; password: string; old_password?: string } & Place, SaveOffer];
  save_login: [({ id: string } | { address: string; name?: string }) & { username: string; password: string } & MasterPassword, Done];
  passkeys: [PasskeySite & { allowed: string[] }, { passkeys: PasskeySummary[] }];
  use_passkey: [PasskeySite & { challenge: string; credential_id: string; user_verified: boolean } & MasterPassword, Assertion];
  make_passkey: [
    PasskeySite & { rp_name: string; challenge: string; user_handle: string; username: string; display_name: string; allowed: string[]; user_verified: boolean; id?: string } & MasterPassword,
    Attestation,
  ];
};
