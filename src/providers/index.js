import { ApiVerificationProvider } from './api.js';
import { CallbackVerificationProvider } from './callback.js';
import { CustomVerificationProvider } from './custom.js';

export function getProviderAdapter(stage, providerConfig = null) {
  const mode = stage?.verification_mode || providerConfig?.adapter_type || 'timed';
  if (mode === 'callback') return new CallbackVerificationProvider(stage, providerConfig);
  if (mode === 'api') return new ApiVerificationProvider(stage, providerConfig);
  return new CustomVerificationProvider(stage, providerConfig);
}
