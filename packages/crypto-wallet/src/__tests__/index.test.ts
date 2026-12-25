import { describe, expect, it, vi } from 'vitest';
import * as api from '../index';

// The node runner cannot host Privy's browser SDK. Loading the real package
// during coverage pulls a large client bundle and, under the monorepo's
// parallel CI run, exceeds Vitest's 5s timeout. This smoke check only needs
// our wrappers to export as functions.
vi.mock('@privy-io/react-auth', () => ({
  PrivyProvider: ({ children }: { children?: unknown }) => children ?? null,
  usePrivy: () => ({}),
  useSendTransaction: () => ({ sendTransaction: async () => ({ hash: '0x' }) }),
  useWallets: () => ({ wallets: [], ready: true }),
}));

describe('crypto-wallet entry point', () => {
  it('re-exports the documented public API', () => {
    for (const name of [
      'summarizeWallets',
      'chainName',
      'shortenAddress',
      'explorerAddressUrl',
      'getWalletAwareTools',
      'generateEthereumTools',
      'generateCommonEthereumTools',
      'generateWalletTools',
      'generateBlockchainQueryTools',
      'EthereumMCPClient',
      'getEthereumMCPClient',
      'resetEthereumMCPClient',
      'toolConfigs',
      'toolConfigMap',
      'validateSend',
      'parseChainId',
    ]) {
      expect(api, name).toHaveProperty(name);
    }
  });
});

describe('client entry points', () => {
  it('privy exports the provider and embedded wallet components', async () => {
    const privy = await import('../privy');
    expect(typeof privy.PrivyWalletProvider).toBe('function');
    expect(typeof privy.EmbeddedWallet).toBe('function');
  });

  it('components exports WalletInfo', async () => {
    const components = await import('../components');
    expect(typeof components.WalletInfo).toBe('function');
  });
});
