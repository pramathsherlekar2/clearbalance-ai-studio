/**
 * ClearBalance Firestore Security Rules Verification Spec
 * Verifies the "Dirty Dozen" adversarial payloads against the Eight Pillars invariants.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expectedOutcome: 'PERMISSION_DENIED';
  description: string;
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Cross-tenant profile read',
    collectionPath: 'users/userA',
    operation: 'get',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'User B cannot read User A PII profile.',
  },
  {
    id: 2,
    name: 'Cross-tenant transaction list',
    collectionPath: 'users/userA/transactions',
    operation: 'list',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'User B cannot list User A transactions.',
  },
  {
    id: 3,
    name: 'Unverified email write',
    collectionPath: 'users/userA',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Authenticated user with email_verified=false cannot create profile.',
    payload: { userId: 'userA', displayName: 'Test', email: 'test@example.com' },
  },
  {
    id: 4,
    name: 'Shadow field injection on profile create',
    collectionPath: 'users/userA',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Unexpected field isAdmin=true rejected by hasOnly gate.',
    payload: { userId: 'userA', isAdmin: true },
  },
  {
    id: 5,
    name: 'Shadow field injection on goal update',
    collectionPath: 'users/userA/goals/goal1',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Unexpected field bonusMultiplier rejected by affectedKeys().hasOnly.',
    payload: { bonusMultiplier: 99 },
  },
  {
    id: 6,
    name: 'Identity spoofing in transaction payload',
    collectionPath: 'users/userA/transactions/tx1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'userId in payload must match request.auth.uid.',
    payload: { userId: 'userB', merchant: 'Swiggy', amount: 450 },
  },
  {
    id: 7,
    name: 'Immutable createdAt mutation',
    collectionPath: 'users/userA/transactions/tx1',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'createdAt cannot change on update.',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
  },
  {
    id: 8,
    name: 'Backdated timestamp forgery on create',
    collectionPath: 'users/userA/goals/goal1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'createdAt must equal request.time server timestamp.',
    payload: { userId: 'userA', createdAt: '2020-01-01T00:00:00Z' },
  },
  {
    id: 9,
    name: 'Path ID poisoning',
    collectionPath: 'users/userA/transactions/bad$id..poison',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Document IDs not matching ^[a-zA-Z0-9_-]+$ are rejected.',
  },
  {
    id: 10,
    name: 'Oversized string DoS',
    collectionPath: 'users/userA/transactions/tx1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Merchant string > 120 chars is rejected.',
    payload: { userId: 'userA', merchant: 'A'.repeat(250), amount: 100 },
  },
  {
    id: 11,
    name: 'Invalid enum or negative amount',
    collectionPath: 'users/userA/transactions/tx1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Negative transaction amount or invalid category rejected.',
    payload: { userId: 'userA', merchant: 'Store', amount: -100, type: 'invalid' },
  },
  {
    id: 12,
    name: 'Terminal state bypass on completed goal',
    collectionPath: 'users/userA/goals/goalDone',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    description: 'Completed goals cannot be mutated back to behind/on_track.',
    payload: { status: 'on_track', savedAmount: 0 },
  },
];
