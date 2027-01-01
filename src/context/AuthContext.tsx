import { onAuthStateChanged, type User } from 'firebase/auth';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { auth, signInWithGoogle, signOutUser, testConnection } from '../lib/firebase';
import { billingRepo } from '../services/repositories';
import type { AppUser } from '../types/domain';

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  appUser: AppUser | null;
  authError: string | null;
  isAdmin: boolean;
  canEdit: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [appUser, setAppUser] = useState<AppUser | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthError(null);
      if (!user) {
        setAppUser(null);
        setAuthReady(true);
        return;
      }
      try {
        const profile = await billingRepo.ensureUserProfile({
          uid: user.uid,
          email: user.email || '',
          displayName: user.displayName || user.email || 'Team Member',
          photoURL: user.photoURL || '',
        });
        setAppUser(profile);
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Unable to load user profile');
        setAppUser(null);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  const signIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed');
    }
  };

  const signOut = async () => {
    await signOutUser();
    setAppUser(null);
  };

  const refreshProfile = async () => {
    if (!firebaseUser) return;
    const profile = await billingRepo.ensureUserProfile({
      uid: firebaseUser.uid,
      email: firebaseUser.email || '',
      displayName: firebaseUser.displayName || firebaseUser.email || 'Team Member',
      photoURL: firebaseUser.photoURL || '',
    });
    setAppUser(profile);
  };

  const isAdmin = appUser?.role === 'Admin' && appUser.active;
  const canEdit =
    Boolean(appUser?.active) && (appUser?.role === 'Admin' || appUser?.role === 'Accountant');

  return (
    <AuthContext.Provider
      value={{
        authReady,
        firebaseUser,
        appUser,
        authError,
        isAdmin,
        canEdit,
        signIn,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
