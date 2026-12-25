// Single place for account-status rules. Accounts are suspended, never deleted.

export type AccountStatus = 'active' | 'suspended';
export type SuspendedBy = 'user' | 'admin';

export interface AccountState {
  status: AccountStatus;
  suspendedBy: SuspendedBy | null;
  onboardingCompleted: boolean;
}

export const ACTIVE_STATE: AccountState = {
  status: 'active',
  suspendedBy: null,
  onboardingCompleted: false,
};

export function isSuspended(state: AccountState): boolean {
  return state.status === 'suspended';
}

/** Only a suspension the user chose themselves can be undone by the user. */
export function canReactivate(state: AccountState): boolean {
  return state.status === 'suspended' && state.suspendedBy === 'user';
}

/** Admin-suspended accounts are not allowed to hold a session at all. */
export function isLoginBlocked(state: AccountState): boolean {
  return state.status === 'suspended' && state.suspendedBy !== 'user';
}
