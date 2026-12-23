import { PASSKEY_CALL, type PasskeyAnswer, type PasskeyCall, type PasskeyCreate, type PasskeyGet } from '../shared/messages.ts';
import type { Assertion, Attestation } from '../commands.ts';

const ES256 = -7;

const bytesOf = (source: BufferSource): Uint8Array => (ArrayBuffer.isView(source) ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength) : new Uint8Array(source));

const toBase64url = (source: BufferSource): string => btoa(Array.from(bytesOf(source), (byte) => String.fromCharCode(byte)).join('')).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

function fromBase64url(text: string): ArrayBuffer {
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function callWarden(call: PasskeyCall): MessagePort {
  const { port1, port2 } = new MessageChannel();
  postMessage({ kind: PASSKEY_CALL, call }, location.origin, [port2]);
  return port1;
}

/** Rejects with the page's own reason when it aborts, as the browser would. */
function answerFrom(port: MessagePort, signal: AbortSignal | undefined): Promise<PasskeyAnswer> {
  const { promise, resolve, reject } = Promise.withResolvers<PasskeyAnswer>();
  const abort = (): void => {
    port.postMessage('cancel');
    reject(signal?.reason);
  };
  signal?.addEventListener('abort', abort, { once: true });
  port.onmessage = ({ data }: MessageEvent<PasskeyAnswer>) => {
    signal?.removeEventListener('abort', abort);
    port.close();
    resolve(data);
  };
  return promise;
}

function dressed<Shape extends object>(prototype: Shape, properties: Record<string, unknown>): Shape {
  const object: Shape = Object.create(prototype);
  for (const [name, value] of Object.entries(properties)) Object.defineProperty(object, name, { value, enumerable: true, configurable: true });
  return object;
}

type Parts = { id: string; response: AuthenticatorResponse; json: Record<string, unknown>; extensions: AuthenticationExtensionsClientOutputs };

function credential({ id, response, json, extensions }: Parts): PublicKeyCredential {
  return dressed(PublicKeyCredential.prototype, {
    id,
    rawId: fromBase64url(id),
    type: 'public-key',
    authenticatorAttachment: 'platform',
    response,
    getClientExtensionResults: () => ({ ...extensions }),
    toJSON: () => ({ id, rawId: id, type: 'public-key', authenticatorAttachment: 'platform', clientExtensionResults: { ...extensions }, response: json }),
  });
}

function assertionCredential(made: Assertion): PublicKeyCredential {
  const response = dressed(AuthenticatorAssertionResponse.prototype, {
    clientDataJSON: fromBase64url(made.client_data),
    authenticatorData: fromBase64url(made.authenticator_data),
    signature: fromBase64url(made.signature),
    userHandle: fromBase64url(made.user_handle),
  });
  const json = { clientDataJSON: made.client_data, authenticatorData: made.authenticator_data, signature: made.signature, userHandle: made.user_handle };
  return credential({ id: made.credential_id, response, json, extensions: {} });
}

function attestationCredential(made: Attestation, wantsProperties: boolean): PublicKeyCredential {
  const transports = ['hybrid', 'internal'];
  const response = dressed(AuthenticatorAttestationResponse.prototype, {
    clientDataJSON: fromBase64url(made.client_data),
    attestationObject: fromBase64url(made.attestation_object),
    getAuthenticatorData: () => fromBase64url(made.authenticator_data),
    getPublicKey: () => fromBase64url(made.public_key),
    getPublicKeyAlgorithm: () => ES256,
    getTransports: () => [...transports],
  });
  const json = {
    clientDataJSON: made.client_data, attestationObject: made.attestation_object, authenticatorData: made.authenticator_data,
    publicKey: made.public_key, publicKeyAlgorithm: ES256, transports,
  };
  return credential({ id: made.credential_id, response, json, extensions: wantsProperties ? { credProps: { rk: true } } : {} });
}

function getRequest(options: PublicKeyCredentialRequestOptions): PasskeyGet {
  return { rpId: options.rpId ?? location.hostname, challenge: toBase64url(options.challenge), allowed: (options.allowCredentials ?? []).map((allowed) => toBase64url(allowed.id)) };
}

function createRequest(options: PublicKeyCredentialCreationOptions): PasskeyCreate {
  const { rp, user } = options;
  return {
    rpId: rp.id ?? location.hostname, rpName: rp.name || (rp.id ?? location.hostname), challenge: toBase64url(options.challenge), userHandle: toBase64url(user.id),
    username: user.name, displayName: user.displayName, excluded: (options.excludeCredentials ?? []).map((excluded) => toBase64url(excluded.id)),
  };
}

function canMake(options: PublicKeyCredentialCreationOptions): boolean {
  const kinds = options.pubKeyCredParams;
  const takesOurKey = kinds.length === 0 || kinds.some((kind) => kind.alg === ES256);
  return takesOurKey && options.authenticatorSelection?.authenticatorAttachment !== 'cross-platform';
}

/** Runs beside the browser's own suggestions. Whichever a person picks first ends the other. */
async function getInMenu(nativeGet: () => CredentialsContainer['get'], container: CredentialsContainer, options: CredentialRequestOptions, request: PasskeyGet): Promise<Credential | null> {
  const native = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, native.signal]) : native.signal;
  const port = callWarden({ kind: 'get_in_menu', request });
  const fromWarden = answerFrom(port, options.signal).then((answer) => (answer.kind === 'assertion' ? assertionCredential(answer.value) : new Promise<never>(() => undefined)));
  const fromBrowser = nativeGet().call(container, { ...options, signal });
  try {
    return await Promise.race([fromWarden, fromBrowser]);
  } finally {
    fromBrowser.catch(() => undefined);
    fromWarden.catch(() => undefined);
    native.abort();
    port.postMessage('cancel');
  }
}

function replaceMethod<Owner extends object>(owner: Owner, name: keyof Owner & string, value: (...values: never[]) => unknown): void {
  Object.defineProperty(owner, name, { value, writable: true, enumerable: true, configurable: true });
}

function install(): void {
  const nativeGet = CredentialsContainer.prototype.get;
  const nativeCreate = CredentialsContainer.prototype.create;

  replaceMethod(CredentialsContainer.prototype, 'get', {
    async get(this: CredentialsContainer, options?: CredentialRequestOptions): Promise<Credential | null> {
      const publicKey = options?.publicKey;
      if (!options || !publicKey?.challenge || options.signal?.aborted) return nativeGet.call(this, options);
      const request = getRequest(publicKey);
      if (options.mediation === 'conditional') return getInMenu(() => nativeGet, this, options, request);
      if (options.mediation === 'silent') return nativeGet.call(this, options);
      const answer = await answerFrom(callWarden({ kind: 'get', request }), options.signal);
      return answer.kind === 'assertion' ? assertionCredential(answer.value) : nativeGet.call(this, options);
    },
  }.get);

  replaceMethod(CredentialsContainer.prototype, 'create', {
    async create(this: CredentialsContainer, options?: CredentialCreationOptions): Promise<Credential | null> {
      const publicKey = options?.publicKey;
      const isAutomatic = options !== undefined && 'mediation' in options && options.mediation === 'conditional';
      if (!options || !publicKey?.challenge || !publicKey.user || !publicKey.rp || !publicKey.pubKeyCredParams || options.signal?.aborted || isAutomatic || !canMake(publicKey)) return nativeCreate.call(this, options);
      const answer = await answerFrom(callWarden({ kind: 'create', request: createRequest(publicKey) }), options.signal);
      if (answer.kind === 'attestation') return attestationCredential(answer.value, publicKey.extensions?.credProps === true);
      if (answer.kind === 'already_saved') throw new DOMException('The user attempted to register an authenticator that contains one of the credentials already registered with the relying party.', 'InvalidStateError');
      return nativeCreate.call(this, options);
    },
  }.create);

  const wardenCanAnswer = (): Promise<boolean> => {
    const { promise, resolve } = Promise.withResolvers<boolean>();
    callWarden({ kind: 'available' }).onmessage = ({ data }: MessageEvent<boolean>) => resolve(data);
    return promise;
  };
  const orWarden = (native: () => Promise<boolean>) => async (): Promise<boolean> => (await wardenCanAnswer()) || native();
  replaceMethod(PublicKeyCredential, 'isUserVerifyingPlatformAuthenticatorAvailable', orWarden(PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable.bind(PublicKeyCredential)));
  replaceMethod(PublicKeyCredential, 'isConditionalMediationAvailable', orWarden(PublicKeyCredential.isConditionalMediationAvailable.bind(PublicKeyCredential)));
}

if (isSecureContext && 'PublicKeyCredential' in window) install();
