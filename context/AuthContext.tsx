import React, { createContext, useState, useMemo, useCallback, useEffect } from 'react';
import { User as SupabaseUser } from '@supabase/supabase-js';
import { User, UserProfile } from '../types';
import { supabase, TABLES } from '../services/supabaseClient';

interface AuthContextType {
  isAuthenticated: boolean;
  login: (email: string, pass: string) => Promise<void>;
  signup: (email: string, pass: string) => Promise<void>;
  logout: () => void;
  user: User | null;
  upgradeToPremium: () => void;
  updateProfile: (profile: UserProfile) => Promise<void>;
  loading: boolean;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const isAuthenticated = !!user;

  // Initialize auth state
  useEffect(() => {
    const initializeAuth = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          await loadUserProfile(session.user);
        }
      } catch (error) {
        console.error('Error initializing auth:', error);
      } finally {
        setLoading(false);
      }
    };

    initializeAuth();

    // Listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === 'SIGNED_IN' && session?.user) {
        await loadUserProfile(session.user);
      } else if (event === 'SIGNED_OUT') {
        setUser(null);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const loadUserProfile = async (supabaseUser: SupabaseUser) => {
    try {
      // Get or create user profile
      const { data: profile, error } = await supabase
        .from(TABLES.USER_PROFILES)
        .select('*')
        .eq('user_id', supabaseUser.id)
        .single();

      if (error && error.code !== 'PGRST116') { // PGRST116 = no rows returned
        throw error;
      }

      if (!profile) {
        // Create new profile
        const { data: newProfile, error: insertError } = await supabase
          .from(TABLES.USER_PROFILES)
          .insert({
            user_id: supabaseUser.id,
            subscription_status: 'free',
            profile_completed: false
          })
          .select()
          .single();

        if (insertError) throw insertError;

        setUser({
          email: supabaseUser.email || '',
          subscriptionStatus: 'free',
          profileCompleted: false
        });
      } else {
        // Load existing profile
        const userProfile: UserProfile | undefined = profile.first_name ? {
          firstName: profile.first_name,
          lastName: profile.last_name,
          dateOfBirth: profile.date_of_birth,
          profilePicture: profile.profile_picture,
          bio: profile.bio,
          location: profile.location,
          interests: profile.interests || []
        } : undefined;

        setUser({
          email: supabaseUser.email || '',
          subscriptionStatus: profile.subscription_status as 'free' | 'premium',
          profile: userProfile,
          profileCompleted: profile.profile_completed
        });
      }
    } catch (error) {
      console.error('Error loading user profile:', error);
      setUser({
        email: supabaseUser.email || '',
        subscriptionStatus: 'free',
        profileCompleted: false
      });
    }
  };

  const login = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password
    });

    if (error) {
      throw new Error(error.message);
    }
  }, []);

  const signup = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signUp({
      email,
      password
    });

    if (error) {
      throw new Error(error.message);
    }
  }, []);

  const logout = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    if (error) {
      console.error('Error logging out:', error);
    }
    setUser(null);
  }, []);

  const upgradeToPremium = useCallback(async () => {
    if (!user) return;

    try {
      const { data: { user: supabaseUser } } = await supabase.auth.getUser();
      if (!supabaseUser) throw new Error('No authenticated user');

      const { error } = await supabase
        .from(TABLES.USER_PROFILES)
        .update({ subscription_status: 'premium' })
        .eq('user_id', supabaseUser.id);

      if (error) throw error;

      setUser(currentUser => currentUser ? {
        ...currentUser,
        subscriptionStatus: 'premium'
      } : null);
    } catch (error) {
      console.error('Error upgrading to premium:', error);
      throw error;
    }
  }, [user]);

  const updateProfile = useCallback(async (profile: UserProfile) => {
    if (!user) return;

    try {
      const { data: { user: supabaseUser } } = await supabase.auth.getUser();
      if (!supabaseUser) throw new Error('No authenticated user');

      const { error } = await supabase
        .from(TABLES.USER_PROFILES)
        .update({
          first_name: profile.firstName,
          last_name: profile.lastName,
          date_of_birth: profile.dateOfBirth,
          profile_picture: profile.profilePicture,
          bio: profile.bio,
          location: profile.location,
          interests: profile.interests,
          profile_completed: true
        })
        .eq('user_id', supabaseUser.id);

      if (error) throw error;

      setUser(currentUser => currentUser ? {
        ...currentUser,
        profile,
        profileCompleted: true
      } : null);
    } catch (error) {
      console.error('Error updating profile:', error);
      throw error;
    }
  }, [user]);

  const value = useMemo(() => ({
    isAuthenticated,
    user,
    login,
    signup,
    logout,
    upgradeToPremium,
    updateProfile,
    loading,
  }), [isAuthenticated, user, login, signup, logout, upgradeToPremium, updateProfile, loading]);

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};