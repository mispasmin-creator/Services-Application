import { create } from 'zustand';
import { persist } from 'zustand/middleware';

const useAuthStore = create(
  persist(
    (set) => ({
      user: null,
      isLoggedIn: false,
      login: (userData) => set({ user: userData, isLoggedIn: true }),
      logout: async () => {
        try {
          await fetch('/api/manage-users', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'logout' }),
            signal: AbortSignal.timeout(3000),
          });
        } catch {
          // The local session can still end if the server is unreachable.
        } finally {
          set({ user: null, isLoggedIn: false });
        }
      },
    }),
    {
      name: 'auth-storage', // Unique key for localStorage
    }
  )
);

export default useAuthStore;
