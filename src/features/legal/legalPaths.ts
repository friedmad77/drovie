/**
 * Public, sign-in-free routes (PLX-246). App.tsx renders them before the auth gate, and
 * AuthContext's redirect-to-login skips them. Kept apart from legalDocuments.ts so the
 * auth code doesn't pull the documents' text in with it.
 */
export const isLegalPath = (pathname: string): boolean => /^\/legal(\/|$)/.test(pathname);
