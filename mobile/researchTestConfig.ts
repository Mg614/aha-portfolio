import type { Session } from './researchFlow';

export const testPrefix = 'aha-research-developer-v1/';
export type TestSelection = { participant: string; sequence: Session['sequence']; quick: boolean; real?: boolean };
export type TestRecord = { selection: TestSelection; session: Session };

export function canResumeTest(session: Session) {
  return session.phase !== 'complete' && session.phase !== 'withdrawn';
}
