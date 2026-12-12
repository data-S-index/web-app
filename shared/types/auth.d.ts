// auth.d.ts
declare module "#auth-utils" {
  interface User {
    id: string;

    login: string;
    givenName: string;
    familyName: string;
    admin?: boolean;
  }

  interface UserSession {
    userSessionField: string;
  }

  interface SecureSessionData {
    passwordFingerprint: string;
  }
}

export {};
